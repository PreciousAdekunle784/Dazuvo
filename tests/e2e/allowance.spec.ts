import { test, expect, type Page } from '@playwright/test';
import { collectErrors, seedAi, service, userWithWorkspace } from './helpers';

/*
 * Billing stage B3: what people see of their allowance (the composer meter and the limit pop-ups). Every request costs
 * exactly 5 credits (all weights 0, minimum 5). The numbers, the reset times
 * and whether a message would be refused all come from the server; the tests
 * move the stored window to simulate time passing, never the browser's clock.
 */

test.beforeEach(async () => {
  await seedAi();
  await service.from('model_usage_weights').update({ per_1k_input: 0, per_1k_output: 0, per_image: 0, per_audio_minute: 0, per_1k_characters: 0, per_video_second: 0, minimum: 5 }).is('model_id', null);
});
test.afterAll(() => seedAi());

const planId = async (key: 'free' | 'paid') => (await service.from('subscription_plans').select('id').eq('key', key).single()).data!.id as string;
const allow = async (key: 'free' | 'paid', p: { hourly_credits?: number; monthly_credits?: number }) => {
  const { error } = await service.from('usage_policies').update(p).eq('plan_id', await planId(key));
  if (error) throw error;
};
const composer = (page: Page) => page.getByRole('textbox', { name: 'Message DAZUVO' });
async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}
async function sendAndWait(page: Page, text: string) {
  await send(page, text);
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('You wrote', { timeout: 20_000 });
}
const meter = (page: Page) => page.getByTestId('usage-meter');
const dialog = (page: Page) => page.getByRole('dialog');

test('free: the meter follows real usage, the limit pop-up counts down to the server’s reset and checks again at zero', async ({ page }) => {
  const errors = collectErrors(page);
  await allow('free', { hourly_credits: 12, monthly_credits: 1000 });
  const owner = await userWithWorkspace(page, 'usagefree', 'Usage Free Co');

  // Before any request: nothing used, and the hour hasn't started.
  await expect(meter(page)).toHaveAttribute('aria-label', 'AI usage: 0 of 12 credits used this hour. Show usage');
  await meter(page).click();
  await expect(dialog(page).getByRole('heading')).toHaveText('AI usage');
  await expect(dialog(page).getByTestId('usage-hourly')).toHaveText('0 of 12 credits used');
  await expect(dialog(page)).toContainText('The hour starts with your next request');
  await expect(dialog(page).getByTestId('usage-monthly')).toHaveText('0 of 1,000 credits used');
  await dialog(page).getByRole('button', { name: 'Done' }).click();
  await expect(dialog(page)).toBeHidden();

  // Two replies: the meter reads what the server charged.
  await sendAndWait(page, 'First question');
  await expect(meter(page)).toHaveAttribute('aria-label', /5 of 12 credits used this hour/);
  await sendAndWait(page, 'Second question');
  await expect.poll(async () => (await service.from('usage_sessions').select('used').eq('user_id', owner.id).single()).data!.used).toBe(10);

  // 2 credits are left and a message costs 5: the server would refuse it, so the meter and the composer say so before anyone tries.
  await expect(meter(page)).toHaveAttribute('data-tone', 'blocked');
  await expect(meter(page)).toHaveAttribute('aria-label', /^Usage limit reached, resets in (59|60) minutes\. Show usage$/);
  await expect(page.getByTestId('usage-notice')).toContainText('You’ve used this hour’s AI allowance. It resets in');

  // A third message is refused: the free pop-up, in the brief's words, with a real countdown.
  await send(page, 'Third question');
  await expect(dialog(page)).toHaveAttribute('data-mode', 'limit');
  await expect(dialog(page).getByRole('heading')).toHaveText('Your usage limit has been reached');
  await expect(dialog(page)).toContainText('You’ve used your available AI capacity for this session. Your free usage will reset automatically when the countdown ends.');
  const clock = dialog(page).getByTestId('usage-countdown');
  await expect(clock).toHaveText(/^\d{1,2}:\d\d$/);
  const toSeconds = (t: string) => t.split(':').reduce((s, p) => s * 60 + Number(p), 0);
  const { data: s } = await service.from('usage_sessions').select('window_ends_at').eq('user_id', owner.id).single();
  const expected = (Date.parse(s!.window_ends_at!) - Date.now()) / 1000;
  const shown = toSeconds((await clock.textContent())!);
  expect(Math.abs(shown - expected)).toBeLessThan(5);
  await expect.poll(async () => toSeconds((await clock.textContent())!), { timeout: 5000 }).toBeLessThan(shown);
  // Only controls that work: no upgrade or purchase until checkout exists.
  await expect(dialog(page).getByRole('link', { name: 'Plan & usage' })).toBeVisible();
  await expect(dialog(page).getByRole('link', { name: /Upgrade|Buy credits|Extend usage/ })).toHaveCount(0);
  await dialog(page).getByRole('button', { name: 'Wait for the reset' }).click();
  await expect(dialog(page)).toBeHidden();
  // The refused message wasn't saved.
  expect((await service.from('messages').select('id').eq('content', 'Third question')).data).toEqual([]);

  // A refresh changes nothing: the state is the server's.
  await page.reload();
  await expect(page.getByTestId('usage-notice')).toBeVisible();
  await expect(meter(page)).toHaveAttribute('data-tone', 'blocked');

  // The hour ends a few seconds from now. The pop-up counts down, then asks the server, which says the allowance is back.
  await service.from('usage_sessions').update({ window_started_at: new Date(Date.now() - 3595_000).toISOString(), window_ends_at: new Date(Date.now() + 5000).toISOString() }).eq('user_id', owner.id);
  await page.reload();
  await meter(page).click();
  await expect(dialog(page)).toHaveAttribute('data-mode', 'limit');
  await expect(dialog(page).getByRole('heading')).toHaveText('Your allowance is back', { timeout: 15_000 });
  await dialog(page).getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByTestId('usage-notice')).toBeHidden();
  await sendAndWait(page, 'After the reset');
  await expect(meter(page)).toHaveAttribute('aria-label', /5 of 12 credits used this hour/);
  expect(errors).toEqual([]);
});

test('paid: its own pop-up, with the period’s balance and added credits', async ({ page }) => {
  const errors = collectErrors(page);
  await allow('paid', { hourly_credits: 5, monthly_credits: 900 });
  const owner = await userWithWorkspace(page, 'usagepaid', 'Usage Paid Co');
  await service.from('workspace_subscriptions').insert({ workspace_id: owner.workspaceId, plan_id: await planId('paid'), status: 'active', source: 'admin_grant', notes: 'B3 test' });
  await service.from('credit_lots').insert({ workspace_id: owner.workspaceId, source: 'admin_grant', quantity: 3, remaining: 3, note: 'B3 test' });
  await page.reload();

  await sendAndWait(page, 'Only question this hour');
  await send(page, 'One too many');
  await expect(dialog(page).getByRole('heading')).toHaveText('You’ve reached your current usage limit');
  await expect(dialog(page)).toContainText('Your session allowance has been used. It will reset automatically when the countdown ends.');
  await expect(dialog(page).getByTestId('usage-countdown')).toHaveText(/^\d{1,2}:\d\d$/);
  await expect(dialog(page).getByTestId('usage-monthly')).toHaveText('5 of 900 credits used');
  await expect(dialog(page)).toContainText('895 left · renews on');
  await expect(dialog(page).getByTestId('usage-added')).toHaveText('3');
  await expect(dialog(page).getByRole('link', { name: /Buy credits|Extend usage/ })).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toBeHidden();
  expect(errors).toEqual([]);
});

test('mobile: the monthly limit pop-up fits the screen; a reply in progress is never interrupted', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage();
  const errors = collectErrors(page);
  await allow('free', { hourly_credits: 1000, monthly_credits: 6 });
  await userWithWorkspace(page, 'usagemobile', 'Usage Mobile Co');

  // The first reply costs 5 of 6 credits and finishes in full; no pop-up appears while it's written.
  await send(page, 'A question on my phone');
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('You wrote', { timeout: 20_000 });
  await expect(dialog(page)).toHaveCount(0);

  await send(page, 'Another question');
  await expect(dialog(page).getByRole('heading')).toHaveText('Your usage limit has been reached');
  await expect(dialog(page)).toContainText('This workspace has used its free AI credits for this period. They renew automatically when the countdown ends.');
  await expect(dialog(page)).toContainText(/Renews on (\d{1,2} \w+|\w+ \d{1,2})/);
  // Measured once its entrance animation has settled.
  await expect.poll(async () => { const b = (await dialog(page).boundingBox())!; return b.y + b.height; }).toBeLessThanOrEqual(845);
  const box = (await dialog(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  await expect(dialog(page).getByRole('button', { name: 'Wait for the reset' })).toBeInViewport();
  await dialog(page).getByRole('button', { name: 'Wait for the reset' }).tap();
  await expect(dialog(page)).toBeHidden();
  await expect(page.getByTestId('usage-notice')).toContainText('This workspace has used its AI credits for this period. They renew in');
  expect(errors).toEqual([]);
  await context.close();
});
