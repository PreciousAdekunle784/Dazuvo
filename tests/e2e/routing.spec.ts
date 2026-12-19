import { test, expect, type Page } from '@playwright/test';
import { apiChat, apiWorkspace, chatBody, collectErrors, makeApiKey, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Providers, deployments and hybrid routing, against two mock model servers:
 *   127.0.0.1:4010  the built-in "DAZUVO model server"
 *   127.0.0.1:4012  a second instance, registered in the database; its replies say "Server: second"
 *   127.0.0.1:4019  nothing listens here: a server that is down
 * The mock servers are not AI; their replies name the model and server that answered.
 */

const SECOND = 'http://127.0.0.1:4012/v1';
const DEAD = 'http://127.0.0.1:4019/v1';

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative }));
test.afterAll(() => seedAi());

async function provider(id: string, kind: 'self_hosted' | 'external', base_url: string, opts: { authorised?: boolean } = {}) {
  const { error } = await service.from('ai_providers').insert({
    id,
    label: `Test ${id}`,
    kind,
    base_url,
    secret_env: 'DAZUVO_PROVIDER_KEY_MOCK',
    authorised: opts.authorised ?? kind === 'self_hosted',
    data_handling: 'Test server on this machine.',
  });
  if (error) throw error;
}

async function route(modelId: string, providerId: string, providerModelId: string, priority = 10) {
  const { data, error } = await service.from('model_routes').insert({ model_id: modelId, provider: providerId, provider_model_id: providerModelId, priority }).select('id').single();
  if (error) throw error;
  return data.id as string;
}

const settings = (patch: Record<string, unknown>) => service.from('ai_settings').update(patch).eq('id', true);

async function logOf(requestId: string) {
  const { data } = await service.from('ai_requests').select('*').eq('request_id', requestId).single();
  return data!;
}

test('admins register providers and deployments; keys stay in environment variables', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'provadmin', 'Provider Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
  await page.goto('/admin/ai/providers');
  await expect(page.getByRole('heading', { name: 'Providers' })).toBeVisible();

  // Register a self-hosted server. A key variable must be one of DAZUVO's provider-key variables.
  await page.getByText('Add a provider').click();
  const add = page.locator('details', { hasText: 'Add a provider' });
  await add.getByLabel('Name').fill('GPU server (test)');
  await add.getByLabel('ID').fill('gpu-test');
  await add.getByLabel('API address').fill(SECOND);
  await add.getByLabel('Key variable').fill('SUPABASE_SECRET_KEY');
  await add.getByRole('button', { name: 'Add provider' }).click();
  await expect(add.getByText('Use a variable name starting DAZUVO_PROVIDER_KEY_, in capitals.')).toBeVisible();
  await add.getByLabel('Key variable').fill('DAZUVO_PROVIDER_KEY_MOCK');
  await add.getByRole('button', { name: 'Add provider' }).click();
  await expect(add.getByText('GPU server (test) added.')).toBeVisible();

  await page.reload();
  const gpu = page.getByTestId('provider').filter({ hasText: 'GPU server (test)' });
  await expect(gpu).toContainText('Ready');
  await expect(gpu).toContainText('DAZUVO_PROVIDER_KEY_MOCK');
  await gpu.getByRole('button', { name: 'Check GPU server (test)' }).click();
  await expect(gpu.getByRole('status')).toContainText(/Connected in \d+ ms\. Serves: .*mock-fast/);
  await expect(page.locator('main')).not.toContainText('test-key');
  const { data: health } = await service.from('provider_health').select('status, source, models').eq('provider_id', 'gpu-test').single();
  expect(health).toMatchObject({ status: 'healthy', source: 'check' });
  expect(health!.models).toContain('mock-fast');

  // An external provider isn't used until approved, and approval needs a data-handling note.
  await page.getByText('Add a provider').click();
  const ext = page.locator('details', { hasText: 'Add a provider' });
  await ext.getByLabel('Name').fill('Partner cloud');
  await ext.getByLabel('ID').fill('partner');
  await ext.getByLabel('Runs on').selectOption('external');
  await ext.getByLabel('API address').fill(SECOND);
  await ext.getByRole('textbox', { name: 'Data handling' }).fill('');
  await ext.getByLabel(/Approved:/).check();
  await ext.getByRole('button', { name: 'Add provider' }).click();
  await expect(ext.getByText('Before approving an external provider, note how it handles the data DAZUVO sends.')).toBeVisible();
  await ext.getByLabel(/Approved:/).uncheck();
  await ext.getByRole('button', { name: 'Add provider' }).click();
  await expect(ext.getByText('Partner cloud added.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('provider').filter({ hasText: 'Partner cloud' })).toContainText('Awaiting approval');

  // Add a deployment of Mock Fast on the GPU server.
  await page.getByText('Add a deployment').click();
  const dep = page.locator('details', { hasText: 'Add a deployment' });
  await dep.getByLabel('Model', { exact: true }).selectOption({ label: 'Mock Fast' });
  await dep.getByLabel('Provider', { exact: true }).selectOption('gpu-test');
  await dep.getByLabel('Model ID on that provider').fill('mock-fast');
  await dep.getByLabel('Priority').fill('5');
  await dep.getByRole('button', { name: 'Add deployment' }).click();
  await expect(dep.getByText('Deployment added.')).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('deployment')).toContainText('GPU server (test)');

  // Every change is audited.
  const { data: audit } = await service.from('audit_logs').select('action, target_id').in('action', ['ai_provider.created', 'model_route.created']).eq('actor_id', id);
  expect(audit!.map((a) => a.action).sort()).toEqual(['ai_provider.created', 'ai_provider.created', 'model_route.created']);
  expect(errors).toEqual([]);
});

test('the routing strategy decides where requests run; unapproved providers are never used', async ({ request }) => {
  const ws = await apiWorkspace('strategy');
  const { key } = await makeApiKey(ws);
  await provider('partner', 'external', SECOND, { authorised: false });
  const routeId = await route(MODEL.fast, 'partner', 'mock-fast', 0);
  await settings({ routing_strategy: 'provider_first' });

  // Not approved: the request stays on DAZUVO's server even though external providers come first.
  let res = await apiChat(request, key, chatBody('mock-fast'));
  let body = await res.json();
  expect(body.dazuvo).toMatchObject({ served_by: 'dazuvo', deployment_fallback: false });
  expect(body.choices[0].message.content).not.toContain('Server: second');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'dazuvo', provider_kind: 'self_hosted', route_id: null });

  // Approved: provider-first sends it to the external deployment, and says so.
  await service.from('ai_providers').update({ authorised: true }).eq('id', 'partner');
  res = await apiChat(request, key, chatBody('mock-fast'));
  body = await res.json();
  expect(body.model).toBe('mock-fast');
  expect(body.dazuvo).toMatchObject({ served_by: 'external_provider', deployment_fallback: false });
  expect(body.choices[0].message.content).toContain('Model: mock-fast. Server: second.');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'partner', provider_kind: 'external', route_id: routeId, model: 'mock-fast', attempts: 1 });

  // A model can keep its requests on DAZUVO's servers whatever the platform strategy.
  await service.from('ai_models').update({ routing_strategy: 'self_hosted_only' }).eq('id', MODEL.fast);
  body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.dazuvo.served_by).toBe('dazuvo');

  // Self-hosted first: DAZUVO's server, with the external one as the next option.
  await service.from('ai_models').update({ routing_strategy: null }).eq('id', MODEL.fast);
  await settings({ routing_strategy: 'self_hosted_first' });
  body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.dazuvo.served_by).toBe('dazuvo');

  // A model whose only deployment is external is offered only when the strategy allows external providers.
  await service.from('ai_models').update({ provider: 'partner' }).eq('id', MODEL.creative);
  const listed = async () => ((await (await request.get('/v1/models', { headers: { Authorization: `Bearer ${key}` } })).json()).data as { id: string }[]).map((m) => m.id);
  expect(await listed()).toContain('mock-creative');
  await settings({ routing_strategy: 'self_hosted_only' });
  expect(await listed()).not.toContain('mock-creative');
  const refused = await apiChat(request, key, chatBody('mock-creative'));
  expect(refused.status()).toBe(503);
  expect((await refused.json()).error.code).toBe('model_unavailable');
});

test('a deployment that is down fails over to the next one, and the log says so', async ({ request }) => {
  const ws = await apiWorkspace('failover');
  const { key } = await makeApiKey(ws);
  await provider('dead', 'self_hosted', DEAD);
  // Mock Reasoning's primary deployment is on the server that is down; it also runs on DAZUVO's server.
  await service.from('ai_models').update({ provider: 'dead' }).eq('id', MODEL.reasoning);
  const backup = await route(MODEL.reasoning, 'dazuvo', 'mock-reasoning', 10);

  let body = await (await apiChat(request, key, chatBody('mock-reasoning'))).json();
  expect(body.choices[0].message.content).toContain('Model: mock-reasoning');
  expect(body.dazuvo).toMatchObject({ served_by: 'dazuvo', deployment_fallback: true });
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'dazuvo', route_id: backup, deployment_fallback: true, attempts: 2, status: 'ok' });

  // The failure is recorded, so the next request tries the working server first.
  await expect.poll(async () => (await service.from('provider_health').select('status, source').eq('provider_id', 'dead').maybeSingle()).data).toMatchObject({ status: 'down', source: 'request' });
  body = await (await apiChat(request, key, chatBody('mock-reasoning'))).json();
  expect(body.dazuvo.deployment_fallback).toBe(false);
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'dazuvo', attempts: 1 });

  // With failover off, a request that reaches the failed server fails clearly instead of moving.
  await settings({ deployment_failover: false });
  await service.from('provider_health').delete().eq('provider_id', 'dead');
  const res = await apiChat(request, key, chatBody('mock-reasoning'));
  expect(res.status()).toBe(503);
  const { error } = await res.json();
  expect(error.code).toBe('upstream_unavailable');
  expect(await logOf(error.request_id)).toMatchObject({ provider: 'dead', status: 'error', attempts: 1, http_status: 503 });
});

test('a model name the server doesn’t have fails that request without marking the server down', async ({ request }) => {
  const ws = await apiWorkspace('missing');
  const { key } = await makeApiKey(ws);
  await provider('named', 'self_hosted', SECOND);
  await service.from('ai_models').update({ provider: 'named', model_id: 'missing-model' }).eq('id', MODEL.reasoning);

  const res = await apiChat(request, key, chatBody('mock-reasoning'));
  expect(res.status()).toBeGreaterThanOrEqual(400);
  const { error } = await res.json();
  expect(await logOf(error.request_id)).toMatchObject({ provider: 'named', status: 'error' });
  // The server answered, so it isn't recorded as not responding.
  await new Promise((r) => setTimeout(r, 500));
  expect((await service.from('provider_health').select('status').eq('provider_id', 'named').maybeSingle()).data).toBeNull();
});

test('a provider whose usage limit is reached says so, and isn’t marked as not responding', async ({ request }) => {
  const ws = await apiWorkspace('quota');
  const { key } = await makeApiKey(ws);
  await provider('limited', 'self_hosted', SECOND);
  await service.from('ai_models').update({ provider: 'limited', model_id: 'quota-model' }).eq('id', MODEL.reasoning);

  const res = await apiChat(request, key, chatBody('mock-reasoning'));
  expect(res.status()).toBe(503);
  const { error } = await res.json();
  expect(error.code).toBe('upstream_busy');
  expect(await logOf(error.request_id)).toMatchObject({ provider: 'limited', status: 'error', error: expect.stringContaining('usage limit') });
  await new Promise((r) => setTimeout(r, 500));
  expect((await service.from('provider_health').select('status').eq('provider_id', 'limited').maybeSingle()).data).toBeNull();
});

test('dashboard replies use the same routing and failover', async ({ page }) => {
  const errors = collectErrors(page);
  await provider('dead', 'self_hosted', DEAD);
  await service.from('ai_models').update({ provider: 'dead' }).eq('id', MODEL.fast);
  await route(MODEL.fast, 'dazuvo', 'mock-fast', 10);

  await userWithWorkspace(page, 'dashroute', 'Dash Route Co');
  await send(page, 'Hello there');
  const reply = page.getByRole('article', { name: 'DAZUVO’s reply' }).last();
  await expect(reply).toContainText('Model: mock-fast');
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/);
  const conversationId = page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;
  await expect
    .poll(async () => (await service.from('messages').select('provider, model, status').eq('conversation_id', conversationId).eq('role', 'assistant').single()).data)
    .toMatchObject({ provider: 'dazuvo', model: 'mock-fast', status: 'complete' });
  const { data: log } = await service.from('ai_requests').select('provider, deployment_fallback, attempts, source').eq('conversation_id', conversationId).single();
  expect(log).toMatchObject({ provider: 'dazuvo', deployment_fallback: true, attempts: 2, source: 'dashboard' });
  expect(errors).toEqual([]);
});

async function send(page: Page, text: string) {
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}
