import { test, expect, type Page } from '@playwright/test';
import { apiChat, chatBody, collectErrors, makeApiKey, MODEL, resetPlans, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Billing stage B1: what a workspace's plan includes, enforced by the server on
 * the dashboard and the API, and managed by platform administrators.
 * Every test starts from the seeded plans (Free, the default, and Paid, each
 * including everything); seedAi resets them.
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi());
test.afterAll(() => seedAi());

const planId = async (key: string) => (await service.from('subscription_plans').select('id').eq('key', key).single()).data!.id as string;
/** Takes a model off the Free plan, as an administrator would. */
const restrictFree = async (model: string) => {
  const { error } = await service.from('plan_model_entitlements').delete().eq('plan_id', await planId('free')).eq('model_id', model);
  if (error) throw error;
};
const pickerButton = (page: Page) => page.getByRole('button', { name: /^Model: / });

test('a model outside the plan is shown locked, and refused on the dashboard and the API', async ({ page, request }) => {
  const errors = collectErrors(page);
  const owner = await userWithWorkspace(page, 'freeplan', 'Free Plan Co');

  // A conversation on Mock Reasoning, before an administrator takes it off the Free plan.
  await pickerButton(page).click();
  await page.getByRole('listbox', { name: 'Models' }).getByRole('option', { name: /^Mock Reasoning/ }).click();
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill('First question');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/, { timeout: 20_000 });
  const conversation = page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('Model: mock-reasoning.', { timeout: 20_000 });
  await restrictFree(MODEL.reasoning);

  // The conversation explains why it can't continue on that model, and the server refuses it too.
  await page.reload();
  await expect(page.getByRole('status').filter({ hasText: 'Mock Reasoning is included in DAZUVO’s paid plans.' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send message' })).toHaveCount(0);
  const reply = await page.request.post(`/api/conversations/${conversation}/reply`, { data: {} });
  expect(reply.status()).toBe(403);

  // A new conversation starts on Auto rather than the remembered model, and the picker shows it locked.
  await page.goto('/app');
  await expect(pickerButton(page)).toHaveAccessibleName('Model: DAZUVO Auto. Change model');
  await pickerButton(page).click();
  const list = page.getByRole('listbox', { name: 'Models' });
  const locked = list.getByRole('option', { name: /Mock Reasoning/ });
  await expect(locked).toHaveAttribute('aria-disabled', 'true');
  await expect(locked).toContainText('Paid plans');
  await expect(page.getByRole('link', { name: 'See your plan' })).toHaveAttribute('href', '/app/settings?tab=usage');
  await locked.dispatchEvent('click');
  await expect(list).toBeVisible(); // still open: nothing was chosen
  await expect(list.getByRole('option', { name: /Mock Fast/ })).not.toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Escape');

  // The API: GET /v1/models lists only the plan's models; naming another is refused and recorded.
  const { key } = await makeApiKey({ userId: owner.id, workspaceId: owner.workspaceId });
  const models = await request.get('/v1/models', { headers: { Authorization: `Bearer ${key}` } });
  expect(models.status()).toBe(200);
  const ids = ((await models.json()).data as { id: string }[]).map((m) => m.id);
  expect(ids).toContain('mock-fast');
  expect(ids).not.toContain('mock-reasoning');
  const refused = await apiChat(request, key, chatBody('mock-reasoning'));
  expect(refused.status()).toBe(403);
  expect((await refused.json()).error).toMatchObject({ code: 'model_not_in_plan', message: 'Mock Reasoning is included in DAZUVO’s paid plans. Choose another model, or upgrade to use it.' });
  const { data: logged } = await service.from('ai_requests').select('status, error_code').eq('workspace_id', owner.workspaceId).eq('error_code', 'model_not_in_plan');
  expect(logged).toHaveLength(1);
  expect((await apiChat(request, key, chatBody('mock-fast'))).status()).toBe(200);

  // Settings says what the plan includes.
  await page.goto('/app/settings?tab=usage');
  await expect(page.getByTestId('plan-name')).toHaveText('Free');
  const plan = page.locator('section[aria-labelledby=plan]');
  await expect(plan.locator('dt', { hasText: 'Not in this plan' }).locator('xpath=following-sibling::dd')).toHaveText('Mock Reasoning');
  await expect(plan).toContainText('Paid plans can’t be bought in DAZUVO yet');
  expect(errors).toEqual([]);
});

test('a capability outside the plan is refused on the API and switched off on the dashboard', async ({ page, request }) => {
  const free = await planId('free');
  await service.from('plan_feature_entitlements').delete().eq('plan_id', free).in('feature_key', ['image_generation', 'business_brain']);
  const owner = await userWithWorkspace(page, 'nofeature', 'No Feature Co');
  const { key } = await makeApiKey({ userId: owner.id, workspaceId: owner.workspaceId }, { scopes: ['chat', 'images', 'business_context'] });

  const image = await request.post('/v1/images/generations', { headers: { Authorization: `Bearer ${key}` }, data: { model: 'mock-image', prompt: 'A plain blue square' } });
  expect(image.status()).toBe(403);
  expect((await image.json()).error.code).toBe('feature_not_in_plan');
  const brain = await apiChat(request, key, { ...chatBody('test-echo'), dazuvo: { business_context: true } });
  expect(brain.status()).toBe(403);
  expect((await brain.json()).error).toMatchObject({ code: 'feature_not_in_plan', message: expect.stringContaining('Business Brain') });
  // Without it, the same request is fine.
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);

  // The dashboard's Business Brain switch is off and can't be turned on.
  const toggle = page.getByRole('checkbox', { name: 'Use Business Brain' });
  await expect(toggle).toBeDisabled();
  await expect(toggle).not.toBeChecked();
});

test('administrators edit plans and give a workspace a plan; both are audited and take effect at once', async ({ page, browser, request }) => {
  const errors = collectErrors(page);
  await restrictFree(MODEL.creative);
  const owner = await userWithWorkspace(page, 'granted', 'Granted Co');
  const { key } = await makeApiKey({ userId: owner.id, workspaceId: owner.workspaceId });
  expect((await apiChat(request, key, chatBody('mock-creative'))).status()).toBe(403);

  const adminPage = await (await browser.newContext()).newPage();
  const admin = await userWithWorkspace(adminPage, 'planadmin', 'Plan Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', admin.id);

  // The plans page: set the Paid plan's price; a half-entered price is refused and kept as typed.
  await adminPage.goto('/admin/billing');
  const paid = adminPage.getByRole('form', { name: 'Plan Paid' });
  await paid.getByLabel('Price').fill('15000');
  await paid.getByRole('button', { name: 'Save plan' }).click();
  await expect(paid.getByText('Enter the price, its currency and how often it’s charged, or leave all three empty.')).toBeVisible();
  await expect(paid.getByLabel('Price')).toHaveValue('15000');
  await paid.getByLabel('Currency').fill('NGN');
  await paid.getByLabel('Charged').selectOption('month');
  await paid.getByRole('button', { name: 'Save plan' }).click();
  await expect(paid.getByText('Plan saved. It applies from the next request.')).toBeVisible();
  const { data: saved } = await service.from('subscription_plans').select('price_amount, currency, billing_interval, updated_by').eq('key', 'paid').single();
  expect(saved).toMatchObject({ price_amount: 15000, currency: 'NGN', billing_interval: 'month', updated_by: admin.id });

  // Unticking a model on Free applies from the next request.
  const freeForm = adminPage.getByRole('form', { name: 'Plan Free' });
  await freeForm.getByRole('checkbox', { name: /Mock Fast/ }).uncheck();
  await freeForm.getByRole('button', { name: 'Save plan' }).click();
  await expect(freeForm.getByText('Plan saved. It applies from the next request.')).toBeVisible();
  expect((await apiChat(request, key, chatBody('mock-fast'))).status()).toBe(403);

  // Give the workspace the Paid plan from its page.
  await adminPage.goto(`/admin/workspaces/${owner.workspaceId}`);
  await expect(adminPage.getByTestId('current-plan')).toHaveText('Free');
  const grant = adminPage.getByRole('form', { name: 'Give a plan' });
  await grant.getByRole('button', { name: 'Give plan' }).click();
  await expect(grant.getByText('Choose a plan.')).toBeVisible();
  await grant.getByRole('combobox', { name: 'Plan' }).selectOption({ label: 'Paid' });
  await grant.getByLabel('Reason').fill('Pilot customer');
  await grant.getByRole('button', { name: 'Give plan' }).click();
  await expect(grant.getByText('Paid given. It applies from the next request.')).toBeVisible();
  await adminPage.reload();
  await expect(adminPage.getByTestId('current-plan')).toHaveText('Paid');
  expect((await apiChat(request, key, chatBody('mock-creative'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('mock-fast'))).status()).toBe(200);
  await page.goto('/app/settings?tab=usage');
  await expect(page.getByTestId('plan-name')).toHaveText('Paid');

  // The grant is kept with who gave it and why.
  const { data: sub } = await service.from('workspace_subscriptions').select('id, status, source, notes, created_by').eq('workspace_id', owner.workspaceId).single();
  expect(sub).toMatchObject({ status: 'active', source: 'admin_grant', notes: 'Pilot customer', created_by: admin.id });

  // Ending the grant puts the workspace back on Free.
  adminPage.once('dialog', (d) => void d.accept());
  await adminPage.getByRole('button', { name: 'End this plan' }).click();
  await expect(adminPage.getByTestId('current-plan')).toHaveText('Free');
  expect((await apiChat(request, key, chatBody('mock-creative'))).status()).toBe(403);

  const { data: audit } = await service.from('audit_logs').select('action, scope, workspace_id').eq('actor_id', admin.id).or('action.like.subscription_plan.%,action.like.plan_model.%,action.like.workspace_subscription.%');
  const actions = audit!.map((a) => a.action);
  expect(actions).toEqual(expect.arrayContaining(['subscription_plan.updated', 'plan_model.deleted', 'workspace_subscription.created', 'workspace_subscription.updated']));
  expect(audit!.find((a) => a.action === 'workspace_subscription.created')).toMatchObject({ scope: 'workspace', workspace_id: owner.workspaceId });
  expect(errors).toEqual([]);
  await adminPage.context().close();
  await resetPlans();
});

test('ordinary people can’t open the plans page', async ({ page }) => {
  await userWithWorkspace(page, 'notadmin', 'Not Admin Co');
  const res = await page.goto('/admin/billing');
  expect(res!.status()).toBe(404);
  await expect(page.getByRole('form', { name: /^Plan / })).toHaveCount(0);
});
