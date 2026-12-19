import { test, expect, type Page } from '@playwright/test';
import { apiChat, apiWorkspace, chatBody, collectErrors, makeApiKey, seedAi, service, setPolicy, signIn, userWithWorkspace } from './helpers';

/*
 * Billing stage B2: the credit engine, end to end. Every request here costs
 * exactly 5 credits (all weights 0, minimum 5), so the arithmetic is plain.
 * Time passing is simulated by moving the stored window into the past: the
 * reset is decided by the database's clock, never the browser's.
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(async () => {
  await seedAi();
  await service.from('model_usage_weights').update({ per_1k_input: 0, per_1k_output: 0, per_image: 0, per_audio_minute: 0, per_1k_characters: 0, per_video_second: 0, minimum: 5 }).is('model_id', null);
});
test.afterAll(() => seedAi());

const freePlan = async () => (await service.from('subscription_plans').select('id').eq('key', 'free').single()).data!.id as string;
const allow = async (p: { hourly_credits?: number; monthly_credits?: number; purchased_past_hourly?: boolean }) => {
  const { error } = await service.from('usage_policies').update(p).eq('plan_id', await freePlan());
  if (error) throw error;
};
const ledger = async (workspaceId: string) => (await service.from('usage_ledger').select('credits, from_included, from_purchased, uncharged').eq('workspace_id', workspaceId)).data!;
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message DAZUVO' });
async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

test('the hourly allowance holds across the API, refreshes and devices, and comes back after the hour', async ({ page, browser, request }) => {
  const errors = collectErrors(page);
  await allow({ hourly_credits: 12, monthly_credits: 1000 });
  const owner = await userWithWorkspace(page, 'hourly', 'Hourly Co');
  const { key } = await makeApiKey({ userId: owner.id, workspaceId: owner.workspaceId });

  // Two requests fit in 12 credits; the third doesn't.
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  await send(page, 'A question from the dashboard');
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('You wrote', { timeout: 20_000 });
  const refused = await apiChat(request, key, chatBody('test-echo'));
  expect(refused.status()).toBe(429);
  const retryAfter = Number(refused.headers()['retry-after']);
  expect(retryAfter).toBeGreaterThan(3000);
  expect(retryAfter).toBeLessThanOrEqual(3600);
  const err = (await refused.json()).error;
  expect(err).toMatchObject({ type: 'rate_limit_error', code: 'usage_limit_reached', details: { reason: 'hourly', credits: 5 } });
  expect(err.message).toMatch(/^You’ve used this hour’s AI allowance in this workspace\. It resets in \d+ minutes, at \d\d:\d\d UTC\.$/);
  // The dashboard's reply is settled just after it finishes streaming.
  const sessionRow = async () => (await service.from('usage_sessions').select('window_ends_at, used, reserved').eq('user_id', owner.id).single()).data!;
  await expect.poll(async () => { const r = await sessionRow(); return [r.used, r.reserved]; }).toEqual([10, 0]);
  expect(Date.parse(err.details.resets_at)).toBe(Date.parse((await sessionRow()).window_ends_at!));

  // The dashboard refuses too, before the message is saved, with the limit pop-up; a refresh changes nothing.
  const popup = (p: Page) => p.getByRole('dialog').getByRole('heading', { name: 'Your usage limit has been reached' });
  await page.goto('/app');
  await send(page, 'One more question');
  await expect(popup(page)).toBeVisible();
  await page.reload();
  await expect(page.getByTestId('usage-notice')).toContainText('You’ve used this hour’s AI allowance');
  await send(page, 'One more question');
  await expect(popup(page)).toBeVisible();
  // Nor does a second device.
  const other = await (await browser.newContext()).newPage();
  await signIn(other, owner.email);
  await expect(other).toHaveURL(/\/app/);
  await send(other, 'From my phone');
  await expect(popup(other)).toBeVisible();
  await other.context().close();
  expect((await service.from('messages').select('id, conversations!inner(workspace_id)').eq('conversations.workspace_id', owner.workspaceId).in('content', ['One more question', 'From my phone'])).data).toEqual([]);

  // Settings shows where the hour stands.
  await page.goto('/app/settings?tab=usage');
  await expect(page.getByTestId('hourly-credits')).toContainText('10 of 12 used · resets at');

  // An hour later the allowance is back, and the next request starts a new window.
  await service.from('usage_sessions').update({ window_started_at: new Date(Date.now() - 61 * 60_000).toISOString(), window_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('user_id', owner.id);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  const { data: fresh } = await service.from('usage_sessions').select('window_started_at, used').eq('user_id', owner.id).single();
  expect(Date.now() - Date.parse(fresh!.window_started_at!)).toBeLessThan(60_000);
  expect(fresh!.used).toBe(5);

  // Three charges of 5, all from the plan; refused requests cost nothing.
  expect(await ledger(owner.workspaceId)).toEqual(Array(3).fill({ credits: 5, from_included: 5, from_purchased: 0, uncharged: 0 }));
  expect(errors).toEqual([]);
});

test('monthly credits run out; added credits carry on, survive the hour, and can’t be spent twice at once', async ({ browser, request }) => {
  await allow({ hourly_credits: 1000, monthly_credits: 10 });
  const ws = await apiWorkspace('monthly');
  const { key } = await makeApiKey(ws);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  const refused = await apiChat(request, key, chatBody('test-echo'));
  expect(refused.status()).toBe(429);
  const err = (await refused.json()).error;
  expect(err.details.reason).toBe('monthly');
  expect(err.message).toMatch(/^This workspace has used its AI credits for this period\. They renew on \d{1,2} \w+\.$/);

  // An administrator adds 12 credits, with a reason, on the workspace's page.
  const adminPage = await (await browser.newContext()).newPage();
  const admin = await userWithWorkspace(adminPage, 'creditadmin', 'Credit Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', admin.id);
  await adminPage.goto(`/admin/workspaces/${ws.workspaceId}`);
  const form = adminPage.getByRole('form', { name: 'Change credits' });
  await form.getByLabel('Credits', { exact: true }).fill('12');
  await form.getByRole('button', { name: 'Change credits' }).click();
  await expect(form.getByText('Say why, for the audit log.')).toBeVisible();
  await form.getByLabel('Reason').fill('Launch week goodwill');
  await form.getByRole('button', { name: 'Change credits' }).click();
  await expect(form.getByText('12 credits added.')).toBeVisible();
  await adminPage.reload();
  await expect(adminPage.getByTestId('purchased-credits')).toHaveText('12');
  const { data: audit } = await service.from('audit_logs').select('metadata').eq('actor_id', admin.id).eq('action', 'credits.added').single();
  expect(audit!.metadata).toMatchObject({ amount: 12, note: 'Launch week goodwill' });

  // Six requests at once against 12 credits: exactly two can be paid for.
  const results = await Promise.all(Array.from({ length: 6 }, () => apiChat(request, key, chatBody('test-echo'))));
  expect(results.map((r) => r.status()).sort()).toEqual([200, 200, 429, 429, 429, 429]);
  const { data: lots } = await service.from('credit_lots').select('remaining, reserved').eq('workspace_id', ws.workspaceId);
  expect(lots).toEqual([{ remaining: 2, reserved: 0 }]);
  const spent = await ledger(ws.workspaceId);
  expect(spent.reduce((n, l) => n + l.from_purchased, 0)).toBe(10);
  expect(spent.every((l) => l.uncharged === 0)).toBe(true);

  // An hourly reset doesn't touch added credits.
  await service.from('usage_sessions').update({ window_started_at: new Date(Date.now() - 61 * 60_000).toISOString(), window_ends_at: new Date(Date.now() - 60_000).toISOString() }).eq('workspace_id', ws.workspaceId);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(429); // 2 left, 5 needed
  expect((await service.from('credit_lots').select('remaining').eq('workspace_id', ws.workspaceId).single()).data!.remaining).toBe(2);

  // Removing more than is unspent is refused with the real figure.
  await form.getByLabel('Change', { exact: true }).selectOption('remove');
  await form.getByLabel('Credits', { exact: true }).fill('5');
  await form.getByLabel('Reason').fill('Correction');
  await form.getByRole('button', { name: 'Change credits' }).click();
  await expect(form.getByText('This workspace has only 2 unspent credits to remove.')).toBeVisible();
  await adminPage.context().close();
});

test('a failed request gives its credits back', async ({ request }) => {
  await allow({ hourly_credits: 10, monthly_credits: 1000 });
  const ws = await apiWorkspace('failed');
  const { key } = await makeApiKey(ws);
  const failed = await apiChat(request, key, chatBody('test-echo', 'Please [fail]'));
  expect(failed.status()).toBeGreaterThanOrEqual(500);
  const { data: holds } = await service.from('usage_reservations').select('status, charged').eq('workspace_id', ws.workspaceId);
  expect(holds).toEqual([{ status: 'released', charged: null }]);
  expect(await ledger(ws.workspaceId)).toEqual([]);
  const { data: session } = await service.from('usage_sessions').select('used, reserved').eq('user_id', ws.userId).single();
  expect(session).toEqual({ used: 0, reserved: 0 });
  // The whole hour is still there.
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(429);
});

test('administrators set allowances and weights; changes apply at once and are audited', async ({ page, request }) => {
  const errors = collectErrors(page);
  const admin = await userWithWorkspace(page, 'allowadmin', 'Allowance Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', admin.id);
  const { key } = await makeApiKey({ userId: admin.id, workspaceId: admin.workspaceId });
  await page.goto('/admin/billing');

  const free = page.getByRole('form', { name: 'Plan Free' });
  await free.getByLabel('Credits an hour').fill('0');
  await free.getByRole('button', { name: 'Save plan' }).click();
  await expect(free.getByText('Allow at least 1 credit an hour.')).toBeVisible();
  await free.getByLabel('Credits an hour').fill('7');
  await free.getByLabel('Credits a month').fill('500');
  await free.getByRole('button', { name: 'Save plan' }).click();
  await expect(free.getByText('Plan saved. It applies from the next request.')).toBeVisible();
  const { data: policy } = await service.from('usage_policies').select('hourly_credits, monthly_credits, updated_by').eq('plan_id', await freePlan()).single();
  expect(policy).toEqual({ hourly_credits: 7, monthly_credits: 500, updated_by: admin.id });
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(429);

  // Weights: the minimum goes to 1, so two more requests fit in what's left of the hour.
  const weights = page.getByRole('form', { name: 'Default weights' });
  await weights.getByLabel('Least a request costs').fill('1');
  await weights.getByRole('button', { name: 'Save weights' }).click();
  await expect(weights.getByText('Weights saved. They apply from the next request.')).toBeVisible();
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);
  expect((await apiChat(request, key, chatBody('test-echo'))).status()).toBe(200);

  const { data: audit } = await service.from('audit_logs').select('action').eq('actor_id', admin.id).in('action', ['usage_policy.updated', 'usage_weight.updated']);
  expect(new Set(audit!.map((a) => a.action))).toEqual(new Set(['usage_policy.updated', 'usage_weight.updated']));
  expect(errors).toEqual([]);
});
