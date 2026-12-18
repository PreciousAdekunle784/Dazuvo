import { test, expect, type APIRequestContext } from '@playwright/test';
import { createHmac, randomBytes } from 'node:crypto';
import { collectErrors, createUser, MODEL, seedAi, service, setPolicy, signIn, uniqueEmail, userWithWorkspace } from './helpers';

/*
 * DAZUVO's developer API (/v1), run against tests/mock-model-server.mjs: a
 * stand-in for DAZUVO's model server that is not AI and names the model it was
 * asked for, so "Model: mock-…" in a reply proves which model really answered.
 */

// Must match DAZUVO_API_KEY_PEPPER in playwright.config.ts.
const PEPPER = 'e2e-only-pepper-0123456789abcdef0123456789';

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative }));
test.afterAll(() => seedAi());

/** A workspace with an owner, made without the browser. */
async function workspace(tag: string) {
  const userId = await createUser(uniqueEmail(tag));
  const { data: ws, error } = await service.from('workspaces').insert({ name: `${tag} Co`, slug: `${tag}-${randomBytes(4).toString('hex')}`, created_by: userId }).select('id').single();
  if (error) throw error;
  await service.from('workspace_members').insert({ workspace_id: ws.id, user_id: userId, role: 'owner' });
  return { userId, workspaceId: ws.id as string };
}

type KeyOpts = { scopes?: string[]; models?: string[]; rate?: number; quota?: number | null; expiresAt?: string | null };

/** Creates a key directly, as the create_api_key function would, and returns the secret. */
async function makeKey(ws: { userId: string; workspaceId: string }, opts: KeyOpts = {}) {
  const lookup = randomBytes(6).toString('hex');
  const key = `dzv_${lookup}_${randomBytes(20).toString('hex')}`;
  const { data, error } = await service
    .from('api_keys')
    .insert({
      workspace_id: ws.workspaceId,
      name: 'Test key',
      lookup,
      key_hash: createHmac('sha256', PEPPER).update(key).digest('hex'),
      created_by: ws.userId,
      rate_limit_per_minute: opts.rate ?? 60,
      monthly_request_quota: opts.quota ?? null,
      expires_at: opts.expiresAt ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;
  await service.from('api_key_permissions').insert((opts.scopes ?? ['models:read', 'chat']).map((scope) => ({ key_id: data.id, scope })));
  if (opts.models?.length) await service.from('api_key_models').insert(opts.models.map((model_id) => ({ key_id: data.id, model_id })));
  return { key, id: data.id as string };
}

const auth = (key: string) => ({ Authorization: `Bearer ${key}` });
const chatBody = (model: string, text = 'Hello from the API test') => ({ model, messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: text }] });

async function chat(request: APIRequestContext, key: string, body: unknown, headers: Record<string, string> = {}) {
  return request.post('/v1/chat/completions', { headers: { ...auth(key), ...headers }, data: body });
}

/** Reads an SSE response into its JSON events. */
function events(text: string) {
  return text
    .split('\n\n')
    .map((b) => b.trim())
    .filter((b) => b.startsWith('data: '))
    .map((b) => b.slice(6))
    .map((d) => (d === '[DONE]' ? '[DONE]' : JSON.parse(d)));
}

test('an owner creates, uses, rotates and revokes a key from Settings', async ({ page, request }) => {
  const errors = collectErrors(page);
  const { workspaceId } = await userWithWorkspace(page, 'apikeys', 'Keys Co');
  await page.goto('/app/settings?tab=api');
  await expect(page.getByRole('heading', { name: 'API keys' })).toBeVisible();
  await expect(page.getByTestId('api-base')).toHaveText(/\/v1$/);
  await expect(page.getByText('No keys yet.')).toBeVisible();

  // Only switched-on models are offered for the allow-list; the form validates.
  await expect(page.getByRole('checkbox', { name: /Mock Fast/ })).toBeVisible();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Name the key so you can recognise it later.')).toBeVisible();

  await page.getByLabel('Name').fill('Support bot');
  await page.getByRole('checkbox', { name: /Mock Fast/ }).check();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Key created. Copy it now')).toBeVisible();
  const key = await page.getByRole('textbox', { name: 'New API key for Support bot' }).inputValue();
  expect(key).toMatch(/^dzv_[a-z0-9]{12}_[0-9a-f]{40}$/);

  // The database has a fingerprint, never the key.
  const { data: row } = await service.from('api_keys').select('id, key_hash, lookup, expires_at, api_key_models(model_id)').eq('workspace_id', workspaceId).single();
  expect(row!.key_hash).not.toContain(key.split('_')[2]);
  expect(row!.key_hash).toBe(createHmac('sha256', PEPPER).update(key).digest('hex'));
  expect(row!.api_key_models.map((m) => m.model_id)).toEqual([MODEL.fast]);
  expect(row!.expires_at).not.toBeNull();
  const { data: audit } = await service.from('audit_logs').select('action').eq('target_id', row!.id);
  expect(audit!.map((a) => a.action)).toContain('api_key.created');

  // The key works, limited to its one model.
  const models = await request.get('/v1/models', { headers: auth(key) });
  expect(models.status()).toBe(200);
  expect((await models.json()).data.map((m: { id: string }) => m.id)).toEqual(['dazuvo-auto', 'mock-fast']);

  // After a reload the key is listed by its prefix only.
  await page.reload();
  const item = page.getByTestId('api-key');
  await expect(item).toContainText(`dzv_${row!.lookup}_…`);
  await expect(item).toContainText('Only mock-fast');
  await expect(page.getByText(key)).toHaveCount(0);

  // Rotating makes a new key; the old one keeps working during the grace period.
  await item.getByRole('button', { name: 'Rotate' }).click();
  await expect(page.getByText('New key created. The old key keeps working for 24 hours')).toBeVisible();
  const fresh = await page.getByRole('textbox', { name: 'New API key for Support bot' }).inputValue();
  expect(fresh).not.toBe(key);
  expect((await request.get('/v1/models', { headers: auth(key) })).status()).toBe(200);
  expect((await request.get('/v1/models', { headers: auth(fresh) })).status()).toBe(200);
  await page.reload();
  await expect(page.getByTestId('api-key').filter({ hasText: 'Rotated' })).toHaveCount(1);
  const { data: rotated } = await service.from('api_keys').select('rotated_from, api_key_models(model_id)').eq('workspace_id', workspaceId).not('rotated_from', 'is', null).single();
  expect(rotated!.rotated_from).toBe(row!.id);
  expect(rotated!.api_key_models.map((m) => m.model_id)).toEqual([MODEL.fast]);

  // Revoking stops a key at once.
  page.once('dialog', (d) => d.accept());
  await page.getByTestId('api-key').filter({ hasText: 'Active' }).getByRole('button', { name: 'Revoke' }).click();
  await expect(page.getByTestId('api-key').filter({ hasText: 'Revoked' })).toHaveCount(1);
  const revoked = await request.get('/v1/models', { headers: auth(fresh) });
  expect(revoked.status()).toBe(401);
  expect((await revoked.json()).error.code).toBe('api_key_revoked');
  expect(errors).toEqual([]);
});

test('members can’t see or manage keys', async ({ page }) => {
  const owner = await workspace('keyowner');
  await makeKey(owner);
  const email = uniqueEmail('keymember');
  const memberId = await createUser(email);
  await service.from('workspace_members').insert({ workspace_id: owner.workspaceId, user_id: memberId, role: 'member' });
  await service.from('profiles').update({ current_workspace_id: owner.workspaceId, onboarding_completed_at: new Date().toISOString() }).eq('id', memberId);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app/);
  await page.goto('/app/settings?tab=api');
  await expect(page.getByText(/Only workspace owners and admins can see and manage/)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Create key' })).toHaveCount(0);
  await expect(page.getByTestId('api-key')).toHaveCount(0);
});

test('chat completions answer with the model asked for, and are recorded', async ({ request }) => {
  const ws = await workspace('apichat');
  const { key, id } = await makeKey(ws);

  const res = await chat(request, key, { ...chatBody('mock-fast'), temperature: 0.2, max_tokens: 200 });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.object).toBe('chat.completion');
  expect(body.model).toBe('mock-fast');
  expect(body.choices[0].message.role).toBe('assistant');
  expect(body.choices[0].message.content).toContain('Model: mock-fast');
  expect(body.choices[0].message.content).toContain('Hello from the API test');
  expect(body.dazuvo).toMatchObject({ requested_model: 'mock-fast', routing: 'chosen', fallback: false });
  expect(res.headers()['x-request-id']).toBe(body.dazuvo.request_id);
  expect(body.id).toBe(`chatcmpl-${body.dazuvo.request_id}`);

  const { data: log } = await service.from('ai_requests').select('*').eq('request_id', body.dazuvo.request_id).single();
  expect(log).toMatchObject({ source: 'api', api_key_id: id, workspace_id: ws.workspaceId, endpoint: 'chat.completions', requested_model: 'mock-fast', model: 'mock-fast', http_status: 200, status: 'ok' });

  // DAZUVO Auto reports the model it chose.
  const autoRes = await chat(request, key, chatBody('dazuvo-auto', 'Compare these two plans and explain why'));
  const auto = await autoRes.json();
  expect(auto.model).toBe('mock-reasoning');
  expect(auto.choices[0].message.content).toContain('Model: mock-reasoning');
  expect(auto.dazuvo).toMatchObject({ requested_model: 'dazuvo-auto', fallback: false });
  expect(auto.dazuvo.routing).toMatch(/^auto/);
});

test('chat completions stream as server-sent events', async ({ request }) => {
  const ws = await workspace('apistream');
  const { key } = await makeKey(ws);
  const res = await chat(request, key, { ...chatBody('mock-creative'), stream: true });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toContain('text/event-stream');
  const list = events(await res.text());
  expect(list.at(-1)).toBe('[DONE]');
  const chunks = list.filter((e) => e !== '[DONE]');
  expect(chunks[0].choices[0].delta.role).toBe('assistant');
  expect(chunks[0].dazuvo.requested_model).toBe('mock-creative');
  expect(chunks.every((c) => c.object === 'chat.completion.chunk' && c.model === 'mock-creative')).toBe(true);
  const text = chunks.map((c) => c.choices[0]?.delta?.content ?? '').join('');
  expect(text).toContain('Model: mock-creative');
  expect(chunks.some((c) => c.choices[0]?.finish_reason === 'stop')).toBe(true);

  const withKey = await chat(request, key, { ...chatBody('mock-creative'), stream: true }, { 'Idempotency-Key': 'nope' });
  expect(withKey.status()).toBe(400);
  expect((await withKey.json()).error.code).toBe('idempotency_not_supported');
});

test('the API refuses bad keys, missing permissions, unknown models and bad requests clearly', async ({ page, request }) => {
  const ws = await workspace('apierrors');
  const { key } = await makeKey(ws);
  const listOnly = await makeKey(ws, { scopes: ['models:read'] });
  const fastOnly = await makeKey(ws, { models: [MODEL.fast] });
  const expired = await makeKey(ws, { expiresAt: new Date(Date.now() - 60_000).toISOString() });

  const expectError = async (res: Awaited<ReturnType<APIRequestContext['get']>>, status: number, code: string) => {
    expect(res.status()).toBe(status);
    expect(res.headers()['content-type']).toContain('application/json');
    const { error } = (await res.json()) as { error: { code: string; message: string; request_id: string; param?: string } };
    expect(error.code).toBe(code);
    expect(error.request_id).toBe(res.headers()['x-request-id']);
    return error;
  };

  await expectError(await request.get('/v1/models'), 401, 'missing_api_key');
  await expectError(await request.get('/v1/models', { headers: auth('sk-not-ours') }), 401, 'invalid_api_key');
  await expectError(await request.get('/v1/models', { headers: auth(key.slice(0, -1) + (key.endsWith('0') ? '1' : '0')) }), 401, 'invalid_api_key');
  await expectError(await request.get('/v1/models', { headers: auth(expired.key) }), 401, 'api_key_expired');
  await expectError(await chat(request, listOnly.key, chatBody('mock-fast')), 403, 'missing_scope');

  // Unknown, switched-off, unreachable and not-allowed models.
  await expectError(await chat(request, key, chatBody('gpt-imaginary')), 404, 'model_not_found');
  await service.from('ai_models').update({ enabled: false }).eq('id', MODEL.creative);
  await expectError(await chat(request, key, chatBody('mock-creative')), 404, 'model_not_found');
  await expectError(await chat(request, key, chatBody('offline-1')), 503, 'model_unavailable');
  await expectError(await chat(request, fastOnly.key, chatBody('mock-reasoning')), 404, 'model_not_found');
  expect((await (await request.get('/v1/models', { headers: auth(fastOnly.key) })).json()).data.map((m: { id: string }) => m.id)).toEqual(['dazuvo-auto', 'mock-fast']);
  const listed = (await (await request.get('/v1/models', { headers: auth(key) })).json()).data.map((m: { id: string }) => m.id);
  expect(listed).toEqual(['dazuvo-auto', 'test-echo', 'mock-fast', 'mock-reasoning']);

  // Malformed requests say what's wrong.
  const bad = await expectError(await chat(request, key, { model: 'mock-fast', messages: [] }), 400, 'invalid_request');
  expect(bad.param).toBe('messages');
  await expectError(await chat(request, key, { model: 'mock-fast', messages: [{ role: 'user', content: [{ type: 'image_url', image_url: { url: 'http://169.254.169.254/' } }] }] }), 400, 'unsupported_content');
  await expectError(await chat(request, key, { model: 'mock-fast', messages: [{ role: 'system', content: 'x' }] }), 400, 'invalid_request');
  await expectError(await request.post('/v1/chat/completions', { headers: { ...auth(key), 'Content-Type': 'application/json' }, data: Buffer.from('{not json') }), 400, 'invalid_json');
  await expectError(await request.post('/v1/chat/completions', { headers: { ...auth(key), 'Content-Type': 'text/plain' }, data: 'hi' }), 400, 'unsupported_content_type');
  await expectError(await request.get('/v1/images/generations', { headers: auth(key) }), 404, 'not_found');
  await expectError(await request.get('/v1', { headers: auth(key) }), 404, 'not_found');
  const wrongMethod = await expectError(await request.delete('/v1/models', { headers: auth(key) }), 405, 'method_not_allowed');
  expect(wrongMethod.message).toContain('GET');

  // A signed-in browser session is not an API credential.
  await userWithWorkspace(page, 'apicookie');
  await expectError(await page.request.get('/v1/models'), 401, 'missing_api_key');
});

test('per-key rate limits and monthly quotas are enforced', async ({ request }) => {
  const ws = await workspace('apilimits');
  const slow = await makeKey(ws, { rate: 2 });
  expect((await request.get('/v1/models', { headers: auth(slow.key) })).status()).toBe(200);
  expect((await request.get('/v1/models', { headers: auth(slow.key) })).status()).toBe(200);
  const limited = await request.get('/v1/models', { headers: auth(slow.key) });
  expect(limited.status()).toBe(429);
  expect((await limited.json()).error.code).toBe('rate_limited');
  expect(Number(limited.headers()['retry-after'])).toBeGreaterThan(0);

  const capped = await makeKey(ws, { quota: 1 });
  expect((await chat(request, capped.key, chatBody('mock-fast'))).status()).toBe(200);
  const over = await chat(request, capped.key, chatBody('mock-fast'));
  expect(over.status()).toBe(429);
  expect((await over.json()).error.code).toBe('quota_exceeded');
  expect(Number(over.headers()['retry-after'])).toBeGreaterThan(0);
});

test('an Idempotency-Key replays the first result instead of running again', async ({ request }) => {
  const ws = await workspace('apiidem');
  const { key, id } = await makeKey(ws);
  const headers = { 'Idempotency-Key': `order-${Date.now()}` };
  const first = await chat(request, key, chatBody('mock-fast', 'Once only'), headers);
  expect(first.status()).toBe(200);
  const a = await first.json();
  const again = await chat(request, key, chatBody('mock-fast', 'Once only'), headers);
  expect(again.status()).toBe(200);
  expect(again.headers()['idempotent-replayed']).toBe('true');
  expect((await again.json()).id).toBe(a.id);

  const reused = await chat(request, key, chatBody('mock-fast', 'Something else'), headers);
  expect(reused.status()).toBe(422);
  expect((await reused.json()).error.code).toBe('idempotency_key_reused');

  const { count } = await service.from('ai_requests').select('id', { count: 'exact', head: true }).eq('api_key_id', id);
  expect(count).toBe(1);
});
