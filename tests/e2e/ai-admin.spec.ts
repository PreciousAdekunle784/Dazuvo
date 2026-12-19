import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { collectErrors, createUser, MODEL, PASSWORD, seedAi, service, setPolicy, signIn, uniqueEmail, userWithWorkspace } from './helpers';

/*
 * AI & voice preferences for people, and model governance for platform
 * administrators. Every rule here is also enforced by the database, which the
 * last test checks directly with a signed-in person's own credentials.
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi());
test.afterAll(() => seedAi());

async function makeAdmin(page: Page) {
  const { id, email } = await userWithWorkspace(page, 'aiadmin', 'Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
  return { id, email };
}

test('people set their default model, voice and motion; only offered choices are accepted', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'prefs', 'Prefs Co');
  // Old links still land on the right section.
  await page.goto('/app/settings?tab=ai');
  await expect(page).toHaveURL(/\/app\/settings\/ai$/);
  await expect(page.locator('form[data-ready]')).toBeVisible();
  await expect(page.getByRole('link', { name: 'AI preferences' })).toHaveAttribute('aria-current', 'page');

  // Only available models are offered.
  const model = page.getByLabel('Default model');
  await expect(model.locator('option')).toHaveText([/DAZUVO Auto/, 'Test echo (Fast)', 'Mock Fast (Fast)', 'Mock Reasoning (Reasoning)', 'Mock Creative (Creative)']);
  await model.selectOption({ label: 'Mock Creative (Creative)' });
  await page.getByLabel('Voice', { exact: true }).selectOption('slate');
  await page.getByLabel(/Read replies aloud/).uncheck();
  await page.getByLabel(/Send dictated messages straight away/).check();
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();

  // Motion is under Appearance, and applies as it's chosen.
  await page.getByRole('link', { name: 'Appearance' }).click();
  await expect(page).toHaveURL(/\/appearance$/);
  // Click again if the first click landed before the page finished loading its scripts.
  await expect(async () => {
    await page.getByText('Match device', { exact: true }).nth(1).click();
    await page.getByText('Reduce motion', { exact: true }).click();
    await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible({ timeout: 2000 });
  }).toPass({ timeout: 15_000 });

  const { data: p } = await service.from('profiles').select('preferred_model, voice_name, speak_replies, dictation_autosend, voice_auto_end, motion').eq('id', id).single();
  expect(p).toEqual({ preferred_model: MODEL.creative, voice_name: 'slate', speak_replies: false, dictation_autosend: true, voice_auto_end: true, motion: 'reduce' });

  // Reduced motion applies everywhere at once, and new conversations start with the chosen model.
  await page.goto('/app');
  await expect(page.locator('html')).toHaveAttribute('data-motion', 'reduce');
  await expect(page.getByRole('button', { name: /^Model: / })).toHaveAccessibleName('Model: Mock Creative. Change model');
  const intro = await page.locator('.dz-welcome__title').evaluate((el) => getComputedStyle(el).animationName);
  expect(intro).toBe('none');

  // With voice switched off for the platform, its settings aren't shown.
  await seedAi({ dictation_enabled: false, voice_mode_enabled: false });
  await page.goto('/app/settings/ai');
  await expect(page.getByLabel('Default model')).toBeVisible();
  await expect(page.getByLabel('Voice', { exact: true })).toHaveCount(0);
  await expect(page.getByLabel(/Send dictated messages/)).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('the AI admin page is invisible to everyone else', async ({ page }) => {
  await userWithWorkspace(page, 'notadmin', 'Plain Co');
  const res = await page.goto('/admin/ai');
  expect(res?.status()).toBe(404);
});

test('admins register, switch off and route models, and the workspace follows at once', async ({ page, browser }) => {
  const errors = collectErrors(page);
  await makeAdmin(page);
  await page.goto('/admin/ai');
  await expect(page.getByRole('heading', { name: 'AI models' })).toBeVisible();

  // Providers show their state; the built-in server's address and key (environment variables) never appear.
  await page.getByRole('link', { name: 'Providers and deployments' }).click();
  const builtin = page.getByTestId('provider').filter({ hasText: 'DAZUVO model server' });
  await expect(builtin).toContainText('Ready');
  await expect(page.locator('main')).not.toContainText('test-key');
  await expect(builtin).not.toContainText('127.0.0.1');
  await page.getByRole('button', { name: 'Check DAZUVO model server' }).click();
  await expect(page.getByRole('status').filter({ hasText: /Connected in \d+ ms\. Serves:/ })).toContainText('mock-creative');
  await page.getByRole('link', { name: 'Models and routing' }).click();

  // The offline model shows as unavailable: switched on, but its connection doesn't exist.
  await expect(page.getByRole('row', { name: /Offline Model/ })).toContainText('Unavailable');

  // Add a model.
  await page.getByText('Add a model').click();
  const add = page.locator('details', { hasText: 'Add a model' });
  await add.getByLabel('Primary provider').selectOption('dazuvo');
  await add.getByLabel('Model ID on the provider').fill('mock-fast');
  await add.getByLabel('Display name').fill('Mock Fast');
  await add.getByRole('button', { name: 'Add model' }).click();
  await expect(add.getByText('This model is already registered for that provider.')).toBeVisible();
  await add.getByLabel('Model ID on the provider').fill('mock-deep');
  await add.getByLabel('Display name').fill('Mock Deep');
  await add.getByLabel('Category').selectOption('reasoning');
  await add.getByLabel(/Switched on/).check();
  await add.getByRole('button', { name: 'Add model' }).click();
  await expect(add.getByText('Mock Deep added.')).toBeVisible();
  const { data: added } = await service.from('ai_models').select('id, enabled, category').eq('model_id', 'mock-deep').single();
  expect(added).toMatchObject({ enabled: true, category: 'reasoning' });

  // Switch a model off: people stop seeing it immediately.
  await page.reload();
  await page.getByRole('button', { name: 'Switch off Mock Creative' }).click();
  await expect(page.getByRole('button', { name: 'Switch on Mock Creative' })).toBeVisible();
  const person = await browser.newPage();
  await userWithWorkspace(person, 'seesmodels', 'Sees Co');
  await person.getByRole('button', { name: /^Model: / }).click();
  const list = person.getByRole('listbox', { name: 'Models' });
  await expect(list.getByRole('option', { name: /Mock Deep/ })).toBeVisible();
  await expect(list.getByRole('option', { name: /Mock Creative/ })).toHaveCount(0);

  // Routing: send Creative requests to Mock Deep. Auto follows on the next message.
  await page.getByLabel('Creative requests').selectOption({ label: 'Mock Deep' });
  await page.getByRole('button', { name: 'Save routing' }).click();
  await expect(page.getByText('Routing saved.')).toBeVisible();
  await person.keyboard.press('Escape');
  await person.getByRole('textbox', { name: 'Message DAZUVO' }).fill('Write a campaign slogan');
  await person.getByRole('button', { name: 'Send message' }).click();
  await expect(person.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('Model: mock-deep.', { timeout: 20_000 });

  // Remove the added model; its replies keep their record.
  page.once('dialog', (d) => void d.accept());
  await page.getByRole('button', { name: 'Remove Mock Deep' }).click();
  await expect(page.getByRole('row', { name: /Mock Deep/ })).toHaveCount(0);

  // Usage reflects that reply, and every change is in the audit log.
  await page.reload();
  await expect(page.locator('section[aria-labelledby=usage]')).toContainText('mock-deep');
  const { data: audit } = await service.from('audit_logs').select('action').in('action', ['ai_model.created', 'ai_model.updated', 'ai_model.deleted', 'ai_settings.updated']).order('created_at', { ascending: false }).limit(20);
  const actions = new Set(audit!.map((a) => a.action));
  for (const a of ['ai_model.created', 'ai_model.updated', 'ai_model.deleted', 'ai_settings.updated']) expect(actions).toContain(a);
  await person.close();
  expect(errors).toEqual([]);
});

test('admins configure voice services; inconsistent settings are refused', async ({ page }) => {
  await makeAdmin(page);
  await page.goto('/admin/ai');
  const voice = page.locator('section[aria-labelledby=voice]');
  await voice.getByLabel('Text-to-speech model').fill('');
  await voice.getByRole('button', { name: 'Save voice settings' }).click();
  await expect(voice.getByText('Voice mode needs a text-to-speech model and at least one voice.')).toBeVisible();
  await voice.getByLabel('Text-to-speech model').fill('mock-tts');
  await voice.getByLabel('Voices').fill('ember, slate, harbor');
  await voice.getByRole('button', { name: 'Save voice settings' }).click();
  await expect(voice.getByText('Voice settings saved.')).toBeVisible();
  const { data } = await service.from('ai_settings').select('tts_voices').eq('id', true).single();
  expect(data!.tts_voices).toEqual(['ember', 'slate', 'harbor']);

  // Switching dictation off removes the microphone from the composer.
  await voice.getByLabel(/^Voice mode/).uncheck();
  await voice.getByLabel(/^Dictation/).uncheck();
  await voice.getByRole('button', { name: 'Save voice settings' }).click();
  await expect(voice.getByText('Voice settings saved.')).toBeVisible();
  await page.goto('/app');
  await expect(page.getByRole('textbox', { name: 'Message DAZUVO' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Dictate' })).toHaveCount(0);
});

test('the database refuses model and routing changes from people who aren’t admins', async ({ page }) => {
  const email = uniqueEmail('rlsai');
  await createUser(email);
  await signIn(page, email);
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email, password: PASSWORD });

  await client.from('ai_models').update({ enabled: true, model_id: 'hijack' }).eq('id', MODEL.creative);
  const { data: still } = await service.from('ai_models').select('model_id').eq('id', MODEL.creative).single();
  expect(still!.model_id).toBe('mock-creative');
  const insert = await client.from('ai_models').insert({ provider: 'dazuvo', model_id: 'x', slug: 'x-model', display_name: 'X', category: 'fast' });
  expect(insert.error).not.toBeNull();
  await client.from('ai_settings').update({ default_model: MODEL.fast }).eq('id', true);
  const { data: settings } = await service.from('ai_settings').select('default_model').eq('id', true).single();
  expect(settings!.default_model).toBeNull();
  const { data: events } = await client.from('ai_requests').select('id').limit(1);
  expect(events).toEqual([]);
  // A person can't make themselves an admin through their own profile either.
  await client.from('profiles').update({ platform_role: 'admin' }).eq('email', email);
  const { data: me } = await service.from('profiles').select('platform_role').eq('email', email).single();
  expect(me!.platform_role).not.toBe('admin');
});

test('a provider check names registered model IDs the provider doesn’t serve', async ({ page }) => {
  await makeAdmin(page);
  // A model whose ID the provider has retired (or a typo): requests for it fail with “doesn’t offer this model”.
  const { error } = await service.from('ai_models').insert({ provider: 'dazuvo', model_id: 'mock-retired-1', slug: 'mock-retired-1', display_name: 'Retired Model', description: 'Its ID is no longer served.', intended_use: 'Check test', category: 'fast', capabilities: {}, modality: 'text', enabled: true, sort: 50 });
  if (error) throw error;
  await page.goto('/admin/ai/providers');
  const builtin = page.getByTestId('provider').filter({ hasText: 'DAZUVO model server' });
  await builtin.getByRole('button', { name: 'Check DAZUVO model server' }).click();
  await expect(builtin.getByRole('alert')).toContainText('It doesn’t serve this model ID registered for it: mock-retired-1.');
  await expect(builtin.getByRole('alert')).not.toContainText('mock-fast');
});
