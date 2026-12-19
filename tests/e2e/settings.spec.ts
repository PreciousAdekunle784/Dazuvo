import { test, expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';
import { collectErrors, MODEL, PASSWORD, seedAi, service, setPolicy, signIn, userWithWorkspace } from './helpers';

/*
 * The settings centre: its routes, regional formats, appearance and AI
 * preferences. Replies come from tests/mock-model-server.mjs, which says which
 * reply preferences reached the model (not AI).
 */

test.beforeAll(() => setPolicy({}));
test.beforeEach(() => seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.fast, route_creative: MODEL.fast }));
test.afterAll(() => seedAi());

const saved = (page: Page) => page.getByRole('status').filter({ hasText: /^Saved$/ });

test('every settings, profile and workspace page opens directly, and old links still work', async ({ page }) => {
  const errors = collectErrors(page);
  await userWithWorkspace(page, 'routes', 'Routes Co');

  // The short addresses go to the right place.
  await page.goto('/settings');
  await expect(page).toHaveURL(/\/app\/settings\/general$/);
  await page.goto('/profile');
  await expect(page).toHaveURL(/\/app\/profile$/);
  await page.goto('/workspace');
  await expect(page).toHaveURL(/\/app\/workspace\/overview$/);

  const pages: [string, string][] = [
    ['/app/settings/general', 'General'],
    ['/app/settings/appearance', 'Appearance'],
    ['/app/settings/ai', 'AI preferences'],
    ['/app/settings/notifications', 'Notifications'],
    ['/app/settings/security', 'Security'],
    ['/app/settings/privacy', 'Privacy & data'],
    ['/app/settings/connections', 'Connected apps'],
    ['/app/settings/billing', 'Usage & billing'],
    ['/app/workspace/overview', 'Overview'],
    ['/app/workspace/members', 'Members'],
    ['/app/workspace/api', 'API keys'],
  ];
  for (const [path, link] of pages) {
    const res = await page.goto(path);
    expect(res?.status(), path).toBe(200);
    await expect(page.getByRole('link', { name: link, exact: true }), path).toHaveAttribute('aria-current', 'page');
    await page.reload();
    await expect(page.getByRole('link', { name: link, exact: true }), path).toHaveAttribute('aria-current', 'page');
  }

  // Old addresses redirect, keeping what they carried.
  for (const [from, to] of [
    ['/app/settings?tab=security', /\/app\/settings\/security$/],
    ['/app/settings?tab=usage', /\/app\/settings\/billing$/],
    ['/app/settings?tab=api', /\/app\/workspace\/api$/],
    ['/app/settings?tab=account', /\/app\/profile$/],
    ['/app/team?invite=1', /\/app\/workspace\/members\?invite=1$/],
  ] as const) {
    await page.goto(from);
    await expect(page, from).toHaveURL(to);
  }

  // The account menu reaches all three areas.
  await page.goto('/app');
  await page.locator('summary[aria-label="Account menu"]').first().click();
  for (const name of ['My profile', 'Settings', 'Workspace']) await expect(page.getByRole('link', { name, exact: true })).toBeVisible();
  expect(errors).toEqual([]);
});

test('general settings: timezone and formats save, persist and change how dates are written', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'general', 'Formats Co');
  await page.goto('/app/settings/general');
  await expect(page.locator('form[data-ready]')).toBeVisible();
  await expect(page.getByLabel('Language')).toHaveValue('en');
  await expect(page.getByLabel('Language').locator('option')).toHaveText(['English']);

  // Nothing to save until something changes; then the page says so and warns before leaving.
  await expect(page.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await page.getByLabel('Country or region').selectOption('NG');
  await page.getByLabel('Timezone').selectOption('Pacific/Auckland');
  await page.getByLabel('Date format').selectOption('ymd');
  await page.getByText('12-hour').click();
  await expect(page.getByTestId('date-sample')).toHaveText('2026-03-15');
  await expect(page.getByTestId('time-sample')).toHaveText(/4:30\sAM/);
  await expect(page.getByRole('status').filter({ hasText: 'Unsaved changes' })).toBeVisible();
  let asked = false;
  page.once('dialog', (d) => {
    asked = d.type() === 'beforeunload';
    void d.dismiss();
  });
  await page.getByRole('link', { name: 'Appearance' }).click();
  await expect.poll(() => asked).toBe(true);
  await expect(page).toHaveURL(/\/general$/);

  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(saved(page)).toBeVisible();
  const { data } = await service.from('profiles').select('region, timezone, date_format, time_format, locale').eq('id', id).single();
  expect(data).toEqual({ region: 'NG', timezone: 'Pacific/Auckland', date_format: 'ymd', time_format: '12h', locale: 'en' });

  await page.reload();
  await expect(page.getByLabel('Timezone')).toHaveValue('Pacific/Auckland');
  await expect(page.getByLabel('Date format')).toHaveValue('ymd');

  // Dates elsewhere follow the setting.
  await page.goto('/app/workspace/overview');
  await expect(page.getByTestId('workspace-identity')).toBeVisible();
  await expect(page.locator('.set-row', { hasText: 'Created' }).locator('.set-row__value')).toHaveText(/^\d{4}-\d{2}-\d{2}$/);
  expect(errors).toEqual([]);
});

test('appearance: the theme applies at once, survives a reload and follows the person to another device', async ({ page, browser }) => {
  const errors = collectErrors(page);
  const { id, email } = await userWithWorkspace(page, 'theme', 'Theme Co');
  await page.goto('/app/settings/appearance');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');

  // Click again if the first click landed before the page finished loading its scripts.
  await expect(async () => {
    await page.getByText('Dark', { exact: true }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark', { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(saved(page)).toBeVisible();
  const canvas = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(canvas).not.toBe('rgb(245, 245, 243)');
  // The official reversed logo is shown, and the standard one hidden.
  await expect(page.locator('.dz-side__brand img.brand-on-dark')).toBeVisible();
  await expect(page.locator('.dz-side__brand img.brand-on-light')).toBeHidden();

  await page.getByText('Compact', { exact: true }).click();
  await expect(page.locator('html')).toHaveAttribute('data-density', 'compact');
  await expect(saved(page)).toBeVisible();

  // Rendered dark from the first byte after a reload, and on every page.
  const res = await page.reload();
  expect(await res!.text()).toContain('data-theme="dark"');
  await page.goto('/app');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  const { data } = await service.from('profiles').select('theme, density').eq('id', id).single();
  expect(data).toEqual({ theme: 'dark', density: 'compact' });

  // Another device (no cookie yet) switches to the saved theme once signed in.
  const other = await browser.newContext();
  const p2 = await other.newPage();
  await signIn(p2, email);
  await expect(p2).toHaveURL(/\/app/);
  await expect(p2.locator('html')).toHaveAttribute('data-theme', 'dark');
  await other.close();

  // Match device follows the system setting.
  await page.goto('/app/settings/appearance');
  await expect(async () => {
    await page.getByText('Match device', { exact: true }).first().click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'system', { timeout: 1500 });
  }).toPass({ timeout: 15_000 });
  await expect(saved(page)).toBeVisible();
  await page.emulateMedia({ colorScheme: 'dark' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim())).toBe('#111214');
  await page.emulateMedia({ colorScheme: 'light' });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--canvas').trim())).toBe('#f5f5f3');
  expect(errors).toEqual([]);
});

test('AI preferences: reply style and length reach the model, and the Business Brain default applies to new conversations', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'replystyle', 'Style Co');

  // The defaults add nothing to the model's instructions.
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill('First question');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('Model: mock-fast');
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).not.toContainText('Reply preferences');

  await page.goto('/app/settings/ai');
  await expect(page.locator('form[data-ready]')).toBeVisible();
  await page.getByText('Direct', { exact: true }).click();
  await page.getByText('Short', { exact: true }).click();
  await page.getByLabel('Use the Business Brain by default').uncheck();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(saved(page)).toBeVisible();
  const { data } = await service.from('profiles').select('response_style, response_length, brain_default').eq('id', id).single();
  expect(data).toEqual({ response_style: 'direct', response_length: 'short', brain_default: false });

  // A new conversation starts with the Business Brain off, and the reply follows the preferences.
  await page.goto('/app');
  await expect(page.getByRole('checkbox', { name: 'Use Business Brain' })).not.toBeChecked();
  await page.getByRole('textbox', { name: 'Message DAZUVO' }).fill('Second question');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByRole('article', { name: 'DAZUVO’s reply' }).last()).toContainText('Reply preferences: 2 (short).');
  expect(errors).toEqual([]);
});

test('protected profile fields and invalid values are refused, whatever the request', async ({ page }) => {
  const { id, email } = await userWithWorkspace(page, 'protect', 'Protect Co');
  const client = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  await client.auth.signInWithPassword({ email, password: PASSWORD });

  // Columns only the server writes.
  for (const patch of [{ avatar_path: `avatars/${id}/abcdef.webp` }, { platform_role: 'admin' }, { account_status: 'suspended' }, { email: 'someone@else.test' }]) {
    const { error } = await client.from('profiles').update(patch).eq('id', id);
    expect(error, JSON.stringify(patch)).not.toBeNull();
  }
  // Values outside what DAZUVO supports.
  for (const patch of [{ timezone: 'Mars/Olympus_Mons' }, { theme: 'neon' }, { locale: 'fr' }, { response_style: 'sarcastic' }, { region: 'XX1' }]) {
    const { error } = await client.from('profiles').update(patch).eq('id', id);
    expect(error, JSON.stringify(patch)).not.toBeNull();
  }
  // Someone else's preferences can't be touched.
  const other = await service.from('profiles').select('id').neq('id', id).limit(1).single();
  const { data: changed } = await client.from('profiles').update({ theme: 'dark' }).eq('id', other.data!.id).select('id');
  expect(changed ?? []).toHaveLength(0);

  const { data } = await service.from('profiles').select('avatar_path, platform_role, account_status, timezone, theme').eq('id', id).single();
  expect(data).toEqual({ avatar_path: null, platform_role: 'user', account_status: 'active', timezone: null, theme: 'light' });
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the settings menu scrolls sideways on a phone and nothing overflows', async ({ page }) => {
    await userWithWorkspace(page, 'setmobile', 'Pocket Settings');
    for (const path of ['/app/settings/general', '/app/settings/appearance', '/app/settings/ai', '/app/settings/security', '/app/settings/billing', '/app/profile', '/app/workspace/overview', '/app/workspace/members', '/app/workspace/api']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, path).toBe(false);
    }
    await page.goto('/app/settings/general');
    const nav = page.getByRole('navigation', { name: 'Settings sections' });
    await nav.getByRole('link', { name: 'Usage & billing' }).scrollIntoViewIfNeeded();
    await nav.getByRole('link', { name: 'Usage & billing' }).click();
    await expect(page).toHaveURL(/\/app\/settings\/billing$/);
  });
});
