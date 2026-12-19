import { test, expect } from '@playwright/test';
import { apiChat, apiWorkspace, chatBody, collectErrors, makeApiKey, MODEL, MOCK_SERVERS, mockState, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * DAZUVO's own models on RunPod, against the mock model servers (not AI):
 *   127.0.0.1:4010  the built-in DAZUVO model server, standing in for a RunPod Pod running vLLM
 *   127.0.0.1:4012  answers like a RunPod Serverless endpoint at /v2/<endpoint>/...; its replies say "Server: second"
 * On RunPod, asking a Serverless endpoint for /models starts a GPU worker, so
 * the mock counts those calls and the tests check DAZUVO never makes one.
 */

const SECOND = MOCK_SERVERS[1];
const CRON = 'e2e-only-cron-secret-0123456789abcdef0123';
const ENDPOINT = `${SECOND}/v2/dz-endpoint/openai/v1`;

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative }));
test.afterAll(() => seedAi());

const healthOf = async (provider: string) => (await service.from('provider_health').select('*').eq('provider_id', provider).maybeSingle()).data;
const slotsOf = async (provider: string) => (await service.from('inference_slots').select('id', { count: 'exact', head: true }).eq('provider_id', provider)).count ?? 0;
const modelCalls = async () => (await mockState(SECOND, {})).runpodModelCalls;

async function serverless(opts: { priority?: number } = {}) {
  const { error } = await service.from('ai_providers').insert({
    id: 'runpod-sl',
    label: 'RunPod Serverless',
    kind: 'self_hosted',
    adapter: 'runpod_serverless',
    base_url: ENDPOINT,
    secret_env: 'DAZUVO_PROVIDER_KEY_MOCK',
    authorised: true,
  });
  if (error) throw error;
  const { error: e2 } = await service.from('model_routes').insert({ model_id: MODEL.fast, provider: 'runpod-sl', provider_model_id: 'mock-fast', priority: opts.priority ?? 10 });
  if (e2) throw e2;
}

test('admins add a RunPod Serverless endpoint; checking it reads its jobs without starting a worker', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'runpodadmin', 'RunPod Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
  await page.goto('/admin/ai/providers');
  await page.getByText('Add a provider').click();
  const form = page.locator('details', { hasText: 'Add a provider' });
  await form.getByLabel('Name').fill('RunPod Serverless');
  await form.getByLabel('ID').fill('runpod-sl');
  await form.getByLabel('Runs on').selectOption('self_hosted');
  await form.getByLabel('Server software').selectOption('runpod_serverless');
  await form.getByLabel('Key variable').fill('DAZUVO_PROVIDER_KEY_MOCK');

  // An address that isn't an endpoint's OpenAI address is refused.
  await form.getByLabel('API address').fill(`${SECOND}/v1`);
  await form.getByRole('button', { name: 'Add provider' }).click();
  await expect(form.getByText('Use the endpoint’s OpenAI address: https://api.runpod.ai/v2/<endpoint ID>/openai/v1.')).toBeVisible();
  await form.getByLabel('API address').fill(ENDPOINT);
  await form.getByRole('button', { name: 'Add provider' }).click();
  await expect(page.getByText('RunPod Serverless added.')).toBeVisible();

  await page.reload();
  const row = page.getByTestId('provider').filter({ hasText: 'RunPod Serverless' });
  await expect(row).toContainText('DAZUVO server · RunPod Serverless');
  await mockState(SECOND, { running: 2, waiting: 1 });
  await row.getByRole('button', { name: 'Check RunPod Serverless' }).click();
  await expect(row.getByRole('status')).toHaveText(/^Connected in \d+ ms\. Load: 2 running · 1 waiting\.$/);
  expect(await healthOf('runpod-sl')).toMatchObject({ status: 'healthy', source: 'check', running_requests: 2, waiting_requests: 1, kv_cache_usage: null, models: null });
  expect(await modelCalls()).toBe(0);
  expect(await page.content()).not.toContain('test-key');
  expect(errors).toEqual([]);
});

test('a wrong endpoint or key shows as down, with the reason', async ({ request }) => {
  await serverless();
  await service.from('ai_providers').update({ base_url: `${SECOND}/v2/missing/openai/v1` }).eq('id', 'runpod-sl');
  await request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } });
  expect(await healthOf('runpod-sl')).toMatchObject({ status: 'down', error: 'RunPod has no endpoint at this address. Check the endpoint ID.' });
  expect(await modelCalls()).toBe(0);
});

test('Pod first, Serverless for overflow: the poll records both, and a full Pod hands requests to the endpoint', async ({ request }) => {
  const ws = await apiWorkspace('runpodroute');
  const { key } = await makeApiKey(ws);
  // The built-in server stands in for the Pod (vLLM), with room for one request at a time.
  await service.from('ai_providers').update({ adapter: 'vllm' }).eq('id', 'dazuvo');
  await service.from('inference_servers').insert({ provider_id: 'dazuvo', hosting: 'RunPod Pod', max_concurrency: 1 });
  await serverless();

  // The scheduled poll reads the Pod's metrics and the endpoint's /health, and never the endpoint's /models.
  await mockState(SECOND, { running: 0, waiting: 3 });
  const polled = await (await request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } })).json();
  expect(polled.providers).toEqual(expect.arrayContaining([expect.objectContaining({ id: 'runpod-sl', status: 'healthy', running: 0, waiting: 3 })]));
  expect(await modelCalls()).toBe(0);
  await mockState(SECOND, { waiting: 0 });
  await request.post('/api/internal/inference/poll', { headers: { authorization: `Bearer ${CRON}` } });

  // Quiet: the Pod answers.
  let body = await (await apiChat(request, key, chatBody('mock-fast'))).json();
  expect(body.choices[0].message.content).not.toContain('Server: second');

  // The Pod is busy with a slow reply: the next request goes to the Serverless endpoint.
  const slow = apiChat(request, key, chatBody('mock-fast', 'Take your time [slow]'));
  await expect.poll(() => slotsOf('dazuvo')).toBe(1);
  body = await (await apiChat(request, key, chatBody('mock-fast', 'Overflow'))).json();
  expect(body.choices[0].message.content).toContain('Server: second');
  expect(body.choices[0].message.content).toContain('You said: “Overflow”');
  const { data: log } = await service.from('ai_requests').select('provider, deployment_fallback').eq('request_id', body.dazuvo.request_id).single();
  expect(log).toEqual({ provider: 'runpod-sl', deployment_fallback: true });
  expect((await (await slow).json()).choices[0].message.content).not.toContain('Server: second');
  expect(await modelCalls()).toBe(0);
});
