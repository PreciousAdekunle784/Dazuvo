import { test, expect } from '@playwright/test';
import { apiChat, apiWorkspace, chatBody, collectErrors, makeApiKey, MODEL, MOCK_SERVERS, mockState, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Self-hosted inference servers (stage 6), against the mock model servers, which
 * serve /health and Prometheus /metrics like vLLM (not AI):
 *   127.0.0.1:4010  the built-in "DAZUVO model server"
 *   127.0.0.1:4012  a second server; its replies say "Server: second"
 */

const [PRIMARY, SECOND] = MOCK_SERVERS;
const CRON = 'e2e-only-cron-secret-0123456789abcdef0123';

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative }));
test.afterAll(() => seedAi());

/** The model "Mock Fast" runs on DAZUVO's server (primary) and on a second self-hosted server. */
async function secondServer(opts: { maxConcurrency?: number } = {}) {
  const { error } = await service.from('ai_providers').insert({
    id: 'gpu-two',
    label: 'GPU server two',
    kind: 'self_hosted',
    adapter: 'vllm',
    base_url: `${SECOND}/v1`,
    secret_env: 'DAZUVO_PROVIDER_KEY_MOCK',
    authorised: true,
  });
  if (error) throw error;
  if (opts.maxConcurrency) await service.from('inference_servers').insert({ provider_id: 'gpu-two', max_concurrency: opts.maxConcurrency });
  const { error: e2 } = await service.from('model_routes').insert({ model_id: MODEL.fast, provider: 'gpu-two', provider_model_id: 'mock-fast', priority: 10 });
  if (e2) throw e2;
}

const builtin = (patch: Record<string, unknown>) => service.from('ai_providers').update(patch).eq('id', 'dazuvo');
const slotsOf = async (provider: string) => (await service.from('inference_slots').select('id', { count: 'exact', head: true }).eq('provider_id', provider)).count ?? 0;
const healthOf = async (provider: string) => (await service.from('provider_health').select('*').eq('provider_id', provider).maybeSingle()).data;
const logOf = async (requestId: string) => (await service.from('ai_requests').select('*').eq('request_id', requestId).single()).data!;

test('admins describe a vLLM server, see its load, and secrets stay off the page', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'infadmin', 'Inference Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
  await page.goto('/admin/ai/providers');

  await page.getByText('Edit DAZUVO model server').click();
  const form = page.locator('details', { hasText: 'Edit DAZUVO model server' });
  await form.getByLabel('Server software').selectOption('vllm');
  await form.getByLabel('Hosting').fill('Test hosting');
  await form.getByLabel('Region').fill('eu-test');
  await form.getByLabel(/^GPU/).fill('NVIDIA L40S');
  await form.getByLabel('Number of GPUs').fill('1');
  await form.getByLabel('Most requests at once').fill('2');
  await form.getByLabel('Rental cost (US$ per hour)').fill('0.85');

  // The start limit can't be longer than the whole request; what was typed stays.
  await form.getByLabel('Start time limit (seconds)').fill('90');
  await form.getByRole('button', { name: 'Save provider' }).click();
  await expect(form.getByText('Use no more than the request time limit.')).toBeVisible();
  await expect(form.getByLabel(/^GPU/)).toHaveValue('NVIDIA L40S');
  await form.getByLabel('Start time limit (seconds)').fill('5');
  await form.getByRole('button', { name: 'Save provider' }).click();
  await expect(form.getByText('Provider saved.')).toBeVisible();

  await page.reload();
  const row = page.getByTestId('provider').filter({ hasText: 'DAZUVO model server' });
  await expect(row).toContainText('DAZUVO server · vLLM');
  await expect(row).toContainText('1 × NVIDIA L40S · Test hosting · eu-test · US$0.85/hour as entered');
  await expect(row.getByTestId('slots')).toHaveText('DAZUVO requests in progress: 0 of 2');

  // A check reads the model list and, for vLLM, the server's own load figures.
  await mockState(PRIMARY, { running: 1, waiting: 0, kv: 0.34 });
  await row.getByRole('button', { name: 'Check DAZUVO model server' }).click();
  await expect(row.getByRole('status')).toContainText('Load: 1 running · 0 waiting · KV cache 34% used.');
  await page.reload();
  await expect(page.getByTestId('provider').filter({ hasText: 'DAZUVO model server' }).getByTestId('load')).toContainText('1 running · 0 waiting · KV cache 34% used');

  const html = await page.content();
  expect(html).not.toContain('test-key');
  expect(html).not.toContain('127.0.0.1:4010');

  const { data: saved } = await service.from('inference_servers').select('*').eq('provider_id', 'dazuvo').single();
  expect(saved).toMatchObject({ gpu_type: 'NVIDIA L40S', gpu_count: 1, max_concurrency: 2, region: 'eu-test', hosting: 'Test hosting' });
  expect(Number(saved!.hourly_cost_usd)).toBe(0.85);
  const { data: audit } = await service.from('audit_logs').select('action, metadata').eq('actor_id', id).in('action', ['inference_server.created', 'ai_provider.updated']);
  expect(audit!.map((a) => a.action)).toEqual(expect.arrayContaining(['inference_server.created', 'ai_provider.updated']));
  expect(audit!.find((a) => a.action === 'ai_provider.updated')!.metadata).toMatchObject({ adapter: 'vllm', start_timeout_ms: 5000 });
  expect(errors).toEqual([]);
});

test('the scheduled poll needs its secret and records health and load', async ({ request }) => {
  await builtin({ adapter: 'vllm' });
  await secondServer();
  expect((await request.get('/api/internal/inference/poll')).status()).toBe(401);
  expect((await request.post('/api/internal/inference/poll', { headers: { authorization: 'Bearer not-the-secret' } })).status()).toBe(401);

  await mockState(SECOND, { running: 3, waiting: 2, kv: 0.5 });
  const res = await request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.providers).toEqual(
    expect.arrayContaining([
      expect.objectContaining({ id: 'dazuvo', status: 'healthy', running: 0, waiting: 0 }),
      expect.objectContaining({ id: 'gpu-two', status: 'healthy', running: 3, waiting: 2, kv_cache_usage: 0.5 }),
    ]),
  );
  expect(JSON.stringify(body)).not.toContain('test-key');
  expect(await healthOf('gpu-two')).toMatchObject({ status: 'healthy', source: 'poll', running_requests: 3, waiting_requests: 2, kv_cache_usage: 0.5 });

  // A server whose engine has died is recorded as down, without load figures.
  await mockState(SECOND, { healthy: false });
  const down = await (await request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } })).json();
  expect(down.providers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'gpu-two', status: 'down' })]));
  expect(await healthOf('gpu-two')).toMatchObject({ status: 'down', source: 'poll', running_requests: null, load_at: null });
});

test('a server that reports a queue is tried after one that does not', async ({ request }) => {
  const ws = await apiWorkspace('loadroute');
  const { key } = await makeApiKey(ws);
  await builtin({ adapter: 'vllm' });
  await secondServer();
  const poll = () => request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } });

  // Quiet: the primary deployment answers.
  await poll();
  let body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Server: second');

  // DAZUVO's server reports queued requests: the second server is tried first. That's routing, not failover.
  await mockState(PRIMARY, { waiting: 4 });
  await poll();
  body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).toContain('Server: second');
  expect(body.dazuvo).toMatchObject({ served_by: 'dazuvo', deployment_fallback: false });

  // The queue clears: back to the primary.
  await mockState(PRIMARY, { waiting: 0 });
  await poll();
  body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Server: second');
});

test('a full server is passed over, and every server full means busy', async ({ request }) => {
  const ws = await apiWorkspace('slots');
  const { key } = await makeApiKey(ws);
  await service.from('inference_servers').insert({ provider_id: 'dazuvo', max_concurrency: 1 });
  await secondServer({ maxConcurrency: 1 });

  // A slow reply holds DAZUVO's server's only slot.
  const first = apiChat(request, key, chatBody('mock-fast', 'Take your time [slow]'));
  await expect.poll(() => slotsOf('dazuvo')).toBe(1);

  // The next request goes to the second server without calling the full one.
  const second = apiChat(request, key, chatBody('mock-fast', 'Second request [slow]'));
  await expect.poll(() => slotsOf('gpu-two')).toBe(1);

  // Both full: refused as busy, and nothing was sent to either server.
  const busy = await apiChat(request, key, chatBody('mock-fast'));
  expect(busy.status()).toBe(503);
  expect((await busy.json()).error.code).toBe('upstream_busy');

  const [a, b] = await Promise.all([first, second]);
  const bodyA = await a.json();
  const bodyB = await b.json();
  expect(bodyA.choices[0].message.content).not.toContain('Server: second');
  expect(bodyB.choices[0].message.content).toContain('Server: second');
  expect(bodyB.dazuvo.deployment_fallback).toBe(true);
  expect(await logOf(bodyB.dazuvo.request_id)).toMatchObject({ provider: 'gpu-two', attempts: 1, deployment_fallback: true });

  // Finished requests give their slots back.
  expect(await slotsOf('dazuvo')).toBe(0);
  expect(await slotsOf('gpu-two')).toBe(0);
  const after = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(after.choices[0].message.content).not.toContain('Server: second');
});

test('a server that does not start replying in time hands the request to the next deployment', async ({ request }) => {
  const ws = await apiWorkspace('stall');
  const { key } = await makeApiKey(ws);
  await builtin({ start_timeout_ms: 1500 });
  await secondServer();
  await mockState(PRIMARY, { stallMs: 6000 });

  const started = Date.now();
  const body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(Date.now() - started).toBeLessThan(5500);
  expect(body.choices[0].message.content).toContain('Server: second');
  expect(body.dazuvo.deployment_fallback).toBe(true);
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'gpu-two', attempts: 2, deployment_fallback: true, status: 'ok' });
  await expect.poll(async () => (await healthOf('dazuvo'))?.error ?? '').toContain('didn’t start replying in time');
});

test('the only deployment left is waited for, and isn’t marked as not responding for starting slowly', async ({ request }) => {
  const ws = await apiWorkspace('laststall');
  const { key } = await makeApiKey(ws);
  await builtin({ start_timeout_ms: 1000 });
  await mockState(PRIMARY, { quietMs: 2500 });

  const res = await apiChat(request, key, chatBody('mock-fast'));
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.choices[0].message.content).toContain('Mock model server reply');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'dazuvo', attempts: 1, status: 'ok' });
  expect((await healthOf('dazuvo'))?.status ?? 'healthy').toBe('healthy');
});

test('a model streaming its reasoning has started, so it isn’t abandoned for the next deployment', async ({ request }) => {
  const ws = await apiWorkspace('think');
  const { key } = await makeApiKey(ws);
  await builtin({ start_timeout_ms: 1500 });
  await secondServer();
  await mockState(PRIMARY, { thinkMs: 3000 });

  const body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Server: second');
  expect(body.choices[0].message.content).not.toContain('Mock reasoning');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'dazuvo', attempts: 1, deployment_fallback: false, status: 'ok' });
});

test('a server that answers but is slow to start is passed over without being marked as not responding', async ({ request }) => {
  const ws = await apiWorkspace('slowstart');
  const { key } = await makeApiKey(ws);
  await builtin({ start_timeout_ms: 1000 });
  await secondServer();
  await mockState(PRIMARY, { quietMs: 5000 });

  const body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).toContain('Server: second');
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'gpu-two', attempts: 2, deployment_fallback: true });
  expect((await healthOf('dazuvo'))?.status ?? 'healthy').toBe('healthy');
});

test('the request time limit counts silence, so a long reply that keeps streaming isn’t cut off', async ({ request }) => {
  const ws = await apiWorkspace('longreply');
  const { key } = await makeApiKey(ws);
  // About 40 words at 120 ms each: well over the 2-second limit in total.
  await builtin({ timeout_ms: 2000, start_timeout_ms: 1000 });
  const started = Date.now();
  const res = await apiChat(request, key, chatBody('mock-fast', 'A long answer please [slow]'));
  expect(res.status()).toBe(200);
  expect(Date.now() - started).toBeGreaterThan(2000);
  expect((await res.json()).choices[0].message.content).toContain('This is the second sentence of the reply.');
});
