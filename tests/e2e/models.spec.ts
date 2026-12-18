import { test, expect, type Page } from '@playwright/test';
import { collectErrors, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Model selection, run against tests/mock-model-server.mjs: a stand-in for
 * DAZUVO's own model server that speaks the same API, is not AI, and echoes the
 * model it was asked for. So every assertion on "Model: mock-…" proves which
 * model the backend actually called.
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi());
test.afterAll(() => seedAi());

const composer = (page: Page) => page.getByRole('textbox', { name: 'Message DAZUVO' });
const replies = (page: Page) => page.getByRole('article', { name: 'DAZUVO’s reply' });
const pickerButton = (page: Page) => page.getByRole('button', { name: /^Model: / });

async function send(page: Page, text: string) {
  await composer(page).fill(text);
  await page.getByRole('button', { name: 'Send message' }).click();
}

async function choose(page: Page, name: string) {
  await pickerButton(page).click();
  await page.getByRole('listbox', { name: 'Models' }).getByRole('option', { name: new RegExp(`^${name}`) }).click();
}

async function conversationId(page: Page) {
  await expect(page).toHaveURL(/\/app\/c\/[0-9a-f-]{36}/, { timeout: 20_000 });
  return page.url().split('/app/c/')[1]!.split(/[?#]/)[0]!;
}

async function lastAssistant(id: string) {
  const { data } = await service
    .from('messages')
    .select('provider, model, model_ref, routing, status')
    .eq('conversation_id', id)
    .eq('role', 'assistant')
    .order('created_at', { ascending: false })
    .limit(1)
    .single();
  return data!;
}

test('the chosen model answers, is remembered for the conversation and becomes the default', async ({ page }) => {
  const errors = collectErrors(page);
  const { id: userId } = await userWithWorkspace(page, 'models', 'Models Co');

  // The picker lists Auto and the enabled models by purpose; unreachable ones are marked, not offered.
  await expect(pickerButton(page)).toHaveAccessibleName('Model: DAZUVO Auto. Change model');
  await pickerButton(page).click();
  const list = page.getByRole('listbox', { name: 'Models' });
  await expect(list.getByRole('group', { name: 'Automatic' }).getByRole('option', { name: /DAZUVO Auto/ })).toHaveAttribute('aria-selected', 'true');
  await expect(list.getByRole('group', { name: 'Creative' }).getByRole('option', { name: /Mock Creative/ })).toBeVisible();
  const offline = list.getByRole('option', { name: /Offline Model/ });
  await expect(offline).toHaveAttribute('aria-disabled', 'true');
  await expect(offline).toContainText('Unavailable right now');
  await offline.dispatchEvent('click');
  await expect(list).toBeVisible(); // still open: nothing was chosen
  await page.keyboard.press('Escape');
  await expect(list).toBeHidden();

  // Choose with the keyboard: down past Auto and Test echo to Mock Fast.
  await pickerButton(page).focus();
  await page.keyboard.press('ArrowDown');
  await expect(page.getByRole('listbox', { name: 'Models' })).toBeFocused();
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('Enter');
  await expect(pickerButton(page)).toHaveAccessibleName('Model: Mock Fast. Change model');
  await expect.poll(async () => (await service.from('profiles').select('preferred_model').eq('id', userId).single()).data?.preferred_model).toBe(MODEL.fast);

  await send(page, 'How are sales this week?');
  const id = await conversationId(page);
  await expect(replies(page).last()).toContainText('Model: mock-fast.', { timeout: 20_000 });
  await expect(replies(page).last().locator('.dz-turn__model')).toHaveText('Mock Fast');
  await expect.poll(() => lastAssistant(id)).toEqual({ provider: 'dazuvo', model: 'mock-fast', model_ref: MODEL.fast, routing: 'chosen', status: 'complete' });
  const { data: convo } = await service.from('conversations').select('model_selection').eq('id', id).single();
  expect(convo!.model_selection).toBe(MODEL.fast);

  // Switch models mid-conversation: the next reply comes from the new one.
  await choose(page, 'Mock Reasoning');
  await send(page, 'And next week?');
  await expect(replies(page).last()).toContainText('Model: mock-reasoning.', { timeout: 20_000 });
  expect((await lastAssistant(id)).model_ref).toBe(MODEL.reasoning);

  // Reloading keeps the conversation's model; a new conversation starts from the new default.
  await page.reload();
  await expect(pickerButton(page)).toHaveAccessibleName('Model: Mock Reasoning. Change model');
  await page.goto('/app');
  await expect(pickerButton(page)).toHaveAccessibleName('Model: Mock Reasoning. Change model');

  // Usage is recorded for administrators, without content.
  const { data: events } = await service.from('ai_requests').select('kind, provider, model, status, input_tokens').eq('conversation_id', id).order('created_at');
  expect(events!.map((e) => e.model)).toEqual(['mock-fast', 'mock-reasoning']);
  expect(events!.every((e) => e.status === 'ok' && e.kind === 'chat' && e.input_tokens === 42)).toBe(true);
  expect(errors).toEqual([]);
});

test('DAZUVO Auto routes by request type and says which model it used', async ({ page }) => {
  await seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative });
  await userWithWorkspace(page, 'auto', 'Auto Co');
  await send(page, 'Write a tagline for our bakery');
  const id = await conversationId(page);
  await expect(replies(page).last()).toContainText('Model: mock-creative.', { timeout: 20_000 });
  await expect(replies(page).last().locator('.dz-turn__model')).toHaveText('Mock Creative · Auto · Creative');
  expect(await lastAssistant(id)).toMatchObject({ model: 'mock-creative', routing: 'auto:creative' });

  await send(page, 'Compare our two suppliers and explain why one is better');
  await expect(replies(page).last()).toContainText('Model: mock-reasoning.', { timeout: 20_000 });
  await send(page, 'What time is it in Lagos?');
  await expect(replies(page).last()).toContainText('Model: mock-fast.', { timeout: 20_000 });
  expect(await lastAssistant(id)).toMatchObject({ model: 'mock-fast', routing: 'auto:fast' });

  // When the assigned model is switched off, Auto falls back and says so.
  await service.from('ai_models').update({ enabled: false }).eq('id', MODEL.creative);
  await send(page, 'Another slogan please');
  await expect(replies(page).last()).toContainText('Model: ', { timeout: 20_000 });
  await expect(replies(page).last().locator('.dz-turn__model')).toContainText('Auto · Creative (fallback)');
  expect((await lastAssistant(id)).routing).toBe('auto:creative:fallback');
});

test('a model that becomes unavailable is never swapped silently', async ({ page }) => {
  await userWithWorkspace(page, 'unavail', 'Unavailable Co');
  await choose(page, 'Mock Creative');
  await send(page, 'First message');
  const id = await conversationId(page);
  await expect(replies(page).last()).toContainText('Model: mock-creative.', { timeout: 20_000 });

  // An administrator switches the model off. The conversation explains and offers a choice.
  await service.from('ai_models').update({ enabled: false }).eq('id', MODEL.creative);
  await page.reload();
  const notice = page.getByRole('status').filter({ hasText: 'isn’t available' });
  await expect(notice).toBeVisible();
  await expect(page.getByRole('button', { name: 'Send message' })).toHaveCount(0);

  // The backend refuses too, even if the interface is bypassed.
  const res = await page.request.post(`/api/conversations/${id}/reply`, { data: {} });
  expect([409, 400]).toContain(res.status());

  await page.getByRole('button', { name: 'Use DAZUVO Auto' }).click();
  await expect(pickerButton(page)).toHaveAccessibleName('Model: DAZUVO Auto. Change model');
  await expect(notice).toBeHidden();
  await send(page, 'Second message');
  await expect(replies(page).last()).toContainText('Model: test-echo', { timeout: 20_000 });
  const { data: convo } = await service.from('conversations').select('model_selection').eq('id', id).single();
  expect(convo!.model_selection).toBe('auto');
});
