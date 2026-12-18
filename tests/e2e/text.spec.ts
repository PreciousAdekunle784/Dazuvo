import { test, expect, type Page } from '@playwright/test';
import { apiAuth, apiChat, apiWorkspace, chatBody, collectErrors, makeApiKey, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Text integration (stage 7): the dashboard and the API share one Core text
 * path, and API callers can opt in to their workspace's Business Brain.
 * The mock model server says when a prompt carried Business Brain context, and
 * whose: "Business context: “<business name>”."
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.fast, route_creative: MODEL.fast }));
test.afterAll(() => seedAi());

async function fillBrain(workspaceId: string, name: string) {
  const { error } = await service
    .from('business_profiles')
    .upsert({ workspace_id: workspaceId, business_name: name, description: 'Small-batch sourdough, delivered locally.' }, { onConflict: 'workspace_id' });
  if (error) throw error;
}
const logOf = async (requestId: string) => (await service.from('ai_requests').select('*').eq('request_id', requestId).single()).data!;
const withBrain = (model: string, text = 'Write a one-line tagline.') => ({ ...chatBody(model, text), dazuvo: { business_context: true } });

test('API callers get their own workspace’s Business Brain only when the key and the request both ask', async ({ request }) => {
  const ws = await apiWorkspace('brainapi');
  await fillBrain(ws.workspaceId, 'Acme Test Bakery');
  const { key: plain } = await makeApiKey(ws);
  const { key: allowed } = await makeApiKey(ws, { scopes: ['models:read', 'chat', 'business_context'] });

  // A key without the permission is refused, and nothing reaches a model.
  let res = await apiChat(request, plain, withBrain('mock-fast'));
  expect(res.status()).toBe(403);
  let err = (await res.json()).error;
  expect(err).toMatchObject({ type: 'permission_error', code: 'business_context_not_allowed' });
  expect(await logOf(err.request_id)).toMatchObject({ status: 'error', http_status: 403, provider: 'none' });

  // A typo in DAZUVO's options is an error, not a silent no-op.
  res = await apiChat(request, allowed, { ...chatBody('mock-fast'), dazuvo: { buisness_context: true } });
  expect(res.status()).toBe(400);

  // Allowed, but not asked for: no context.
  let body = await (await apiChat(request, allowed, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Business context');
  expect(body.dazuvo.business_context).toBeUndefined();
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ business_context: false });

  // Allowed and asked for: the workspace's own Business Brain is in the prompt, and the log says so.
  body = await (await apiChat(request, allowed, withBrain('mock-fast'))).json();
  expect(body.choices[0].message.content).toContain('Business context: “Acme Test Bakery”.');
  expect(body.dazuvo).toMatchObject({ business_context: 'included', served_by: 'dazuvo' });
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ business_context: true, status: 'ok', source: 'api' });

  // The caller's own system message is kept alongside it, and Auto works the same way.
  body = await (await apiChat(request, allowed, { model: 'dazuvo-auto', messages: [{ role: 'system', content: 'Answer in French.' }, { role: 'user', content: 'Hello' }], dazuvo: { business_context: true } })).json();
  expect(body.choices[0].message.content).toContain('Business context: “Acme Test Bakery”.');

  // Streamed: the final chunk reports it too.
  const stream = await request.post('/v1/chat/completions', { headers: apiAuth(allowed), data: { ...withBrain('mock-fast'), stream: true } });
  const events = (await stream.text())
    .split('\n\n')
    .filter((b) => b.startsWith('data: ') && b !== 'data: [DONE]')
    .map((b) => JSON.parse(b.slice(6)));
  expect(events.map((e) => e.choices?.[0]?.delta?.content ?? '').join('')).toContain('Business context: “Acme Test Bakery”.');
  expect(events.at(-1).dazuvo).toMatchObject({ business_context: 'included' });

  // Another workspace's key never sees Acme's details; with an empty Business Brain, nothing is added.
  const other = await apiWorkspace('brainother');
  const { key: otherKey } = await makeApiKey(other, { scopes: ['chat', 'business_context'] });
  body = await (await apiChat(request, otherKey, withBrain('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Acme');
  expect(body.choices[0].message.content).not.toContain('Business context');
  expect(body.dazuvo.business_context).toBe('empty');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ business_context: false });
});

test('owners can allow a key to use the Business Brain, only together with chat', async ({ page, request }) => {
  const errors = collectErrors(page);
  const { workspaceId } = await userWithWorkspace(page, 'brainkey', 'Brain Key Co');
  await fillBrain(workspaceId, 'Brain Key Bakery');
  await page.goto('/app/settings?tab=api');

  await page.getByLabel('Name').fill('Website assistant');
  await page.getByRole('checkbox', { name: /Chat completions/ }).uncheck();
  await page.getByRole('checkbox', { name: /Business Brain/ }).check();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Business Brain context needs Chat completions too.')).toBeVisible();

  await page.getByLabel('Name').fill('Website assistant');
  await page.getByRole('checkbox', { name: /Chat completions/ }).check();
  await page.getByRole('checkbox', { name: /Business Brain/ }).check();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Key created. Copy it now')).toBeVisible();
  const key = await page.getByRole('textbox', { name: 'New API key for Website assistant' }).inputValue();
  await page.reload();
  await expect(page.getByText(/Chat completions · Business Brain/)).toBeVisible();

  const body = await (await apiChat(request, key, withBrain('mock-fast'))).json();
  expect(body.choices[0].message.content).toContain('Business context: “Brain Key Bakery”.');
  expect(errors).toEqual([]);
});

async function send(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

test('dashboard replies use the same Core path: Business Brain context is recorded the same way', async ({ page }) => {
  const errors = collectErrors(page);
  const { workspaceId } = await userWithWorkspace(page, 'braindash', 'Brain Dash Co');

  // An empty Business Brain adds nothing.
  await send(page, 'Hello there');
  let reply = page.getByRole('article', { name: 'DAZUVO’s reply' }).last();
  await expect(reply).toContainText('Model: mock-fast');
  await expect(reply).not.toContainText('Business context');
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/);
  const conversationId = page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;

  // Once it's filled in, the next reply is grounded in it.
  await fillBrain(workspaceId, 'Brain Dash Bakery');
  await send(page, 'Suggest a tagline');
  reply = page.getByRole('article', { name: 'DAZUVO’s reply' }).last();
  await expect(reply).toContainText('Business context: “Brain Dash Bakery”.');

  await expect
    .poll(async () => (await service.from('ai_requests').select('business_context, source, status').eq('conversation_id', conversationId).order('created_at')).data)
    .toEqual([
      { business_context: false, source: 'dashboard', status: 'ok' },
      { business_context: true, source: 'dashboard', status: 'ok' },
    ]);
  expect(errors).toEqual([]);
});

test('a reply that arrives empty is shown and recorded as a failure, not a blank answer', async ({ page }) => {
  await userWithWorkspace(page, 'emptyreply', 'Empty Reply Co');
  await send(page, 'Say something [empty]');
  const reply = page.getByRole('article', { name: 'DAZUVO’s reply' }).last();
  await expect(reply).toContainText('The model sent back an empty reply.');
  await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  const conversationId = page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;
  await expect
    .poll(async () => (await service.from('messages').select('status, content').eq('conversation_id', conversationId).eq('role', 'assistant')).data)
    .toEqual([{ status: 'error', content: '' }]);
  await expect
    .poll(async () => (await service.from('ai_requests').select('status').eq('conversation_id', conversationId)).data)
    .toEqual([{ status: 'error' }]);
});
