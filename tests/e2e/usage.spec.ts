import { test, expect } from '@playwright/test';
import { apiChat, apiWorkspace, chatBody, collectErrors, createUser, makeApiKey, MODEL, seedAi, service, setPolicy, signIn, uniqueEmail, userWithWorkspace } from './helpers';

/*
 * Usage and cost accounting, against the mock model servers:
 *   127.0.0.1:4010  DAZUVO's own model server (self-hosted)
 *   127.0.0.1:4012  registered here as an external provider, "Test partner"
 * Every cost below comes from a figure the test entered; nothing is priced otherwise.
 */

const PARTNER = 'http://127.0.0.1:4012/v1';

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative }));
test.afterAll(() => seedAi());

async function partner() {
  const { error } = await service.from('ai_providers').insert({
    id: 'partner',
    label: 'Test partner',
    kind: 'external',
    base_url: PARTNER,
    secret_env: 'DAZUVO_PROVIDER_KEY_MOCK',
    authorised: true,
    data_handling: 'Test server on this machine.',
  });
  if (error) throw error;
  const { error: e2 } = await service.from('model_routes').insert({ model_id: MODEL.fast, provider: 'partner', provider_model_id: 'mock-fast', priority: 0 });
  if (e2) throw e2;
}
const strategy = (routing_strategy: string) => service.from('ai_settings').update({ routing_strategy }).eq('id', true);
const usageOf = async (requestId: string) => {
  await expect.poll(async () => (await service.from('ai_usage').select('id', { count: 'exact', head: true }).eq('request_id', requestId)).count).toBe(1);
  return (await service.from('ai_usage').select('*').eq('request_id', requestId).single()).data!;
};
const chat = async (request: Parameters<typeof apiChat>[0], key: string, model = 'mock-fast') => {
  const res = await apiChat(request, key, chatBody(model));
  expect(res.status()).toBe(200);
  return (await res.json()) as { dazuvo: { request_id: string; served_by: string } };
};

test('each request is metered, and costed only from figures an administrator entered', async ({ request }) => {
  const ws = await apiWorkspace('metered');
  const { key, id: keyId } = await makeApiKey(ws);
  await partner();
  await strategy('provider_first');

  // External, no price entered: metered, but unpriced rather than guessed.
  let body = await chat(request, key);
  expect(body.dazuvo.served_by).toBe('external_provider');
  let usage = await usageOf(body.dazuvo.request_id);
  expect(usage).toMatchObject({
    workspace_id: ws.workspaceId,
    user_id: ws.userId,
    api_key_id: keyId,
    source: 'api',
    kind: 'chat',
    modality: 'text',
    status: 'ok',
    requested_model: 'mock-fast',
    model: 'mock-fast',
    model_ref: MODEL.fast,
    provider: 'partner',
    provider_kind: 'external',
    input_tokens: 42,
    cost_basis: 'unpriced',
    provider_cost_usd: null,
    self_hosted_cost_usd: null,
    price: { missing: 'price' },
  });
  expect(usage.output_tokens).toBeGreaterThan(0);
  expect(usage.processing_ms).toBeGreaterThanOrEqual(0);

  // With the provider's prices: quantities × prices, and the price used is kept with the record.
  const { data: price } = await service.from('ai_prices').insert({ provider_id: 'partner', provider_model_id: 'mock-fast', input_per_mtok: 1000, output_per_mtok: 2000 }).select('id').single();
  body = await chat(request, key);
  usage = await usageOf(body.dazuvo.request_id);
  const expected = (42 * 1000 + usage.output_tokens! * 2000) / 1_000_000;
  expect(usage).toMatchObject({ cost_basis: 'provider_price', self_hosted_cost_usd: null, price: { id: price!.id, unit: 'mtok', input_per_mtok: 1000, output_per_mtok: 2000 } });
  expect(Number(usage.provider_cost_usd)).toBeCloseTo(expected, 8);
  const { data: log } = await service.from('ai_requests').select('cost_estimate, provider_kind').eq('request_id', body.dazuvo.request_id).single();
  expect(Number(log!.cost_estimate)).toBeCloseTo(expected, 8);

  // A later price change doesn't rewrite that record.
  await service.from('ai_prices').update({ input_per_mtok: 1 }).eq('id', price!.id);
  expect(Number((await usageOf(body.dazuvo.request_id)).provider_cost_usd)).toBeCloseTo(expected, 8);

  // DAZUVO's own server without an hourly rate: unpriced.
  await strategy('self_hosted_first');
  body = await chat(request, key);
  expect(body.dazuvo.served_by).toBe('dazuvo');
  usage = await usageOf(body.dazuvo.request_id);
  expect(usage).toMatchObject({ provider: 'dazuvo', provider_kind: 'self_hosted', cost_basis: 'unpriced', price: { missing: 'hourly_rate' } });

  // With one: processing time × rate ÷ requests at once, labelled an estimate.
  await service.from('inference_servers').insert({ provider_id: 'dazuvo', hourly_cost_usd: 3.6, max_concurrency: 2 });
  body = await chat(request, key);
  usage = await usageOf(body.dazuvo.request_id);
  expect(usage).toMatchObject({ cost_basis: 'self_hosted_estimate', provider_cost_usd: null, price: { hourly_cost_usd: 3.6, max_concurrency: 2 } });
  expect(Number(usage.self_hosted_cost_usd)).toBeCloseTo((usage.processing_ms! / 3_600_000) * 3.6 / 2, 8);

  // The development test provider is never billable.
  body = await chat(request, key, 'test-echo');
  expect(await usageOf(body.dazuvo.request_id)).toMatchObject({ provider_kind: 'test', cost_basis: 'not_billable', provider_cost_usd: null, self_hosted_cost_usd: null });

  // A request refused before reaching a model is logged, but used nothing.
  const refused = await apiChat(request, key, chatBody('no-such-model'));
  expect(refused.status()).toBe(404);
  const { count } = await service.from('ai_usage').select('id', { count: 'exact', head: true }).eq('workspace_id', ws.workspaceId);
  expect(count).toBe(5);
});

test('admins enter prices and read usage and costs; changes are audited', async ({ page, request }) => {
  const errors = collectErrors(page);
  const admin = await userWithWorkspace(page, 'priceadmin', 'Priced Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', admin.id);
  await partner();
  await strategy('provider_first');

  await page.goto('/admin/ai/prices');
  await expect(page.getByRole('heading', { name: 'AI prices' })).toBeVisible();
  const item = page.locator('li[aria-label="Test partner: mock-fast"]');
  await expect(item).toContainText('Used by Mock Fast.');
  await expect(item).toContainText('No price entered: its requests are unpriced');
  // A text model is priced in tokens; image, audio and video units aren't offered for it.
  await expect(item.getByLabel('US$ per image')).toHaveCount(0);
  await expect(page.getByRole('row', { name: /DAZUVO model server/ })).toContainText('No hourly rate: its requests are unpriced');

  await item.getByLabel('Input, US$ per million tokens').fill('1000');
  await item.getByLabel('Output, US$ per million tokens').fill('-2');
  await item.getByLabel('Where the price is published').fill('http://example.com/pricing');
  await item.getByRole('button', { name: 'Save price' }).click();
  await expect(item.getByText('Enter an amount from 0 to 100,000, or leave it empty.')).toBeVisible();
  await expect(item.getByText('Use an https:// link to where the price is published, or leave it empty.')).toBeVisible();
  await item.getByLabel('Output, US$ per million tokens').fill('2000');
  await item.getByLabel('Where the price is published').fill('https://example.com/pricing');
  await item.getByRole('button', { name: 'Save price' }).click();
  await expect(item.getByText(/^Price saved\./)).toBeVisible();
  const { data: saved } = await service.from('ai_prices').select('*').eq('provider_id', 'partner').eq('provider_model_id', 'mock-fast').single();
  expect(saved).toMatchObject({ source_url: 'https://example.com/pricing', updated_by: admin.id, per_image: null });
  expect([Number(saved!.input_per_mtok), Number(saved!.output_per_mtok)]).toEqual([1000, 2000]);

  // A priced request through the admin's own workspace, then the usage page.
  const { key } = await makeApiKey({ userId: admin.id, workspaceId: admin.workspaceId });
  const body = await chat(request, key);
  const usage = await usageOf(body.dazuvo.request_id);
  expect(usage.cost_basis).toBe('provider_price');

  // Usage left by other tests would push this workspace out of the page's top 25.
  await service.from('ai_usage').delete().neq('workspace_id', admin.workspaceId);
  await service.from('ai_usage').delete().is('workspace_id', null);
  await page.goto('/admin/ai/usage');
  await expect(page.getByRole('heading', { name: 'AI usage and costs' })).toBeVisible();
  await expect(page.locator('section[aria-labelledby=totals]')).toContainText(/External providers\s*US\$/);
  const byProvider = page.locator('section[aria-labelledby=by-provider]');
  await expect(byProvider.getByRole('row', { name: /Test partner/ })).toContainText('External');
  await expect(page.locator('section[aria-labelledby=by-model]')).toContainText('Mock Fast');
  await expect(page.locator('section[aria-labelledby=by-workspace]').getByRole('link', { name: 'Priced Co' })).toBeVisible();
  await page.getByRole('link', { name: 'Last 7 days' }).click();
  await expect(page).toHaveURL(/period=7d/);
  await expect(page.locator('#totals')).toHaveText('Totals, last 7 days');
  const html = await page.content();
  expect(html).not.toContain('127.0.0.1:4012');
  expect(html).not.toContain('test-key');

  // Removing the price: confirmed, then gone, and new requests are unpriced again.
  await page.goto('/admin/ai/prices');
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove price for Test partner: mock-fast' }).click();
  await expect(page.locator('li[aria-label="Test partner: mock-fast"]')).toContainText('No price entered');
  expect((await service.from('ai_prices').select('id').eq('provider_id', 'partner')).data).toEqual([]);

  const { data: audit } = await service.from('audit_logs').select('action, metadata').eq('actor_id', admin.id).like('action', 'ai_price.%');
  expect(audit!.map((a) => a.action)).toEqual(expect.arrayContaining(['ai_price.created', 'ai_price.deleted']));
  expect(audit!.find((a) => a.action === 'ai_price.created')!.metadata).toMatchObject({ provider: 'partner', model: 'mock-fast', source_url: 'https://example.com/pricing' });
  expect(errors).toEqual([]);
});

test('workspace limits: set by admins, enforced on the API and the dashboard, shown to owners without costs', async ({ page, browser, request }) => {
  await seedAi();
  const errors = collectErrors(page);
  const owner = await userWithWorkspace(page, 'quotaowner', 'Limited Co');

  const adminPage = await (await browser.newContext()).newPage();
  const admin = await userWithWorkspace(adminPage, 'quotaadmin', 'Quota Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', admin.id);
  await adminPage.goto(`/admin/workspaces/${owner.workspaceId}`);
  const limits = adminPage.locator('section[aria-labelledby=ai-limits]');
  await expect(limits).toContainText('Requests this month');
  await limits.getByLabel('AI requests per month').fill('0');
  await limits.getByRole('button', { name: 'Save limits' }).click();
  await expect(limits.getByText('Use a whole number from 1 to 100,000,000, or leave it empty.')).toBeVisible();
  await limits.getByLabel('AI requests per month').fill('2');
  await limits.getByRole('button', { name: 'Save limits' }).click();
  await expect(limits.getByText('Limits saved. They apply from the next request.')).toBeVisible();
  const { data: quota } = await service.from('workspace_quotas').select('*').eq('workspace_id', owner.workspaceId).single();
  expect(quota).toMatchObject({ monthly_requests: 2, monthly_cost_usd: null, updated_by: admin.id });
  const { data: audit } = await service.from('audit_logs').select('metadata').eq('actor_id', admin.id).eq('action', 'workspace_quota.created');
  expect(audit![0]!.metadata).toMatchObject({ workspace: owner.workspaceId, monthly_requests: 2 });

  // Two requests are allowed, one from the dashboard and one through the API.
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill('First question');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('First question', { timeout: 20_000 });
  const { key } = await makeApiKey({ userId: owner.id, workspaceId: owner.workspaceId });
  await chat(request, key, 'test-echo');
  await expect.poll(async () => (await service.from('ai_usage').select('id', { count: 'exact', head: true }).eq('workspace_id', owner.workspaceId)).count).toBe(2);

  // The third is refused, on the API with a code and a retry time...
  const refused = await apiChat(request, key, chatBody('test-echo'));
  expect(refused.status()).toBe(429);
  expect(Number(refused.headers()['retry-after'])).toBeGreaterThan(0);
  const err = (await refused.json()).error;
  expect(err.code).toBe('workspace_quota_exceeded');
  expect(err.message).toMatch(/^This workspace has reached its limit of 2 AI requests a month\. The limit resets on \d{1,2} \w+\.$/);

  // ...and on the dashboard with the same explanation, before the message is saved.
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill('Second question');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.dz-composer').getByRole('alert')).toContainText('This workspace has reached its limit of 2 AI requests a month.');
  await expect(page.getByRole('textbox', { name: 'Message DAZUVO' })).toHaveValue('Second question');
  expect((await service.from('messages').select('id, conversations!inner(workspace_id)').eq('conversations.workspace_id', owner.workspaceId).eq('content', 'Second question')).data).toEqual([]);
  // Refused requests aren't metered.
  expect((await service.from('ai_usage').select('id', { count: 'exact', head: true }).eq('workspace_id', owner.workspaceId)).count).toBe(2);

  // The owner sees quantities and the limit, but not DAZUVO's costs.
  await page.goto('/app/settings?tab=usage');
  const usage = page.locator('section[aria-labelledby=usage]');
  await expect(usage).toContainText(/AI requests\s*2 of 2/);
  await expect(usage).toContainText('This workspace has used its AI requests for this month.');
  await expect(usage.getByRole('row', { name: /Test echo.*Dashboard/ })).toBeVisible();
  await expect(usage.getByRole('row', { name: /Test echo.*API/ })).toBeVisible();
  await expect(usage).not.toContainText('US$');
  await expect(usage).not.toContainText(/cost/i);

  // Removing the limits lets requests through again.
  adminPage.once('dialog', (d) => void d.accept());
  await adminPage.getByRole('button', { name: 'Remove limits' }).click();
  await expect(adminPage.locator('section[aria-labelledby=ai-limits]').getByRole('button', { name: 'Remove limits' })).toHaveCount(0);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  await adminPage.context().close();
  expect(errors).toEqual([]);
});

test('members don’t see the workspace’s usage, and other people can’t read the usage pages', async ({ page }) => {
  const ws = await apiWorkspace('usagemember');
  const email = uniqueEmail('usagemem');
  const memberId = await createUser(email);
  await service.from('workspace_members').insert({ workspace_id: ws.workspaceId, user_id: memberId, role: 'member' });
  await service.from('profiles').update({ current_workspace_id: ws.workspaceId, onboarding_completed_at: new Date().toISOString() }).eq('id', memberId);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/app/);
  await page.goto('/app/settings?tab=usage');
  await expect(page.locator('section[aria-labelledby=usage]')).toContainText('Only workspace owners and admins can see');
  await expect(page.locator('section[aria-labelledby=usage] table')).toHaveCount(0);

  for (const path of ['/admin/ai/usage', '/admin/ai/prices', `/admin/workspaces/${ws.workspaceId}`]) {
    const res = await page.goto(path);
    expect(res!.status(), path).toBe(404);
  }
});
