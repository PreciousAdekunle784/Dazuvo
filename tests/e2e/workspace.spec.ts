import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import { PASSWORD, collectErrors, createUser, linkFrom, service, setPolicy, signIn, uniqueEmail, userWithWorkspace, waitForMail } from './helpers';

test.beforeAll(() => setPolicy({}));

test('onboarding can be left part-way and the workspace still works', async ({ page }) => {
  const errors = collectErrors(page);
  const { id } = await userWithWorkspace(page, 'partial', 'Halfway Co');
  await expect(page.getByRole('heading', { level: 1 })).toContainText('partial');
  // The welcome screen is the greeting, one question and the composer; nothing else.
  await expect(page.getByText('What would you like to work on today?')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Message DAZUVO' })).toHaveAttribute('placeholder', 'Ask DAZUVO anything…');
  await expect(page.getByText(/Workspace setup is on step|Start from your business|Recent work/i)).toHaveCount(0);
  const { data } = await service.from('profiles').select('onboarding_completed_at, onboarding_step').eq('id', id).single();
  expect(data!.onboarding_completed_at).toBeNull();
  // Setup progress lives with the Business Brain, and in the account menu.
  await page.getByLabel('Account menu').click();
  await expect(page.getByRole('link', { name: 'Workspace setup' })).toHaveAttribute('href', '/onboarding');
  await page.goto('/app/brain');
  await expect(page.getByText('Workspace setup is on step 2 of 5.')).toBeVisible();
  // Return to setup later, at the step they reached.
  await page.getByRole('link', { name: 'Continue setup' }).click();
  await expect(page).toHaveURL(/\/onboarding\?step=2/);
  expect(errors).toEqual([]);
});

test('Business Brain: autosave, add offerings, and data survives reloads', async ({ page }) => {
  const { workspaceId } = await userWithWorkspace(page, 'brain', 'Brainy Ltd');
  await page.goto('/app/brain?tab=business');
  await expect(page.locator('form[data-ready]')).toBeVisible();
  await page.fill('#description', 'We roast coffee for independent cafés.');
  // Autosave: no submit button pressed; the value reaches the database on its own.
  await expect
    .poll(async () => (await service.from('business_profiles').select('description').eq('workspace_id', workspaceId).single()).data?.description, { timeout: 10_000 })
    .toBe('We roast coffee for independent cafés.');
  await page.reload();
  await expect(page.locator('#description')).toHaveValue('We roast coffee for independent cafés.');

  await page.goto('/app/brain?tab=offerings');
  await page.getByRole('button', { name: 'Add product or service' }).click();
  await page.fill('#new-name', 'Wholesale beans');
  await page.fill('#new-pricing', 'From £18 / kg');
  await page.getByRole('button', { name: 'Add product or service' }).click();
  await expect(page.getByText('Wholesale beans').first()).toBeVisible();

  // The structured context service returns what was saved, for this workspace only.
  const res = await page.request.get(`/api/workspaces/${workspaceId}/context`);
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body.context.business.description).toBe('We roast coffee for independent cafés.');
  expect(body.context.offerings.map((o: { name: string }) => o.name)).toContain('Wholesale beans');
  expect(body.prompt).toContain('Wholesale beans');
});

test('files upload privately and only members can open them', async ({ page, browser }) => {
  const { workspaceId } = await userWithWorkspace(page, 'files', 'Files Inc');
  await page.goto('/app/assets');
  await page.setInputFiles('input[type=file]', { name: 'moodboard.png', mimeType: 'image/png', buffer: readFileSync('public/brand/dazuvo-logo.png') });
  await expect(page.getByRole('button', { name: 'Upload files' })).toBeEnabled({ timeout: 20_000 });
  await expect(page.getByRole('main').getByText('moodboard.png').first()).toBeVisible();
  const { data: asset } = await service.from('assets').select('storage_path, status, size_bytes').eq('workspace_id', workspaceId).single();
  expect(asset).toMatchObject({ status: 'ready' });
  expect(asset!.storage_path.startsWith(`${workspaceId}/`)).toBe(true);

  // The bucket is private: no public URL works.
  const pub = await page.request.get(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/workspace-files/${asset!.storage_path}`);
  expect(pub.ok()).toBe(false);

  // An outsider can't reach the workspace's data (storage isolation is covered in the database tests).
  const outsider = await browser.newPage();
  const email = uniqueEmail('outsider');
  await createUser(email);
  await signIn(outsider, email);
  await expect(outsider).toHaveURL(/\/onboarding/);
  const res = await outsider.request.get(`/api/workspaces/${workspaceId}/context`);
  expect(res.status()).toBe(404);
  await outsider.close();
});

test('projects: create, view and find them from the command palette', async ({ page }) => {
  await userWithWorkspace(page, 'projects', 'Project Co');
  await page.goto('/app/projects?new=1');
  await page.fill('#p-name', 'Spring launch');
  await page.getByRole('button', { name: 'Create project' }).click();
  await expect(page.getByRole('heading', { name: 'Spring launch' })).toBeVisible();

  await page.goto('/app');
  await page.getByRole('button', { name: /^Search/ }).click();
  const input = page.getByRole('combobox');
  await expect(input).toBeVisible();
  await input.fill('Spring');
  await expect(page.getByRole('option', { name: /Spring launch/ })).toBeVisible();
  await page.getByRole('option', { name: /Spring launch/ }).click();
  await expect(page).toHaveURL(/\/app\/projects\/[0-9a-f-]{36}/);
});

test('planned modules are labelled as not available, with real inputs', async ({ page }) => {
  await userWithWorkspace(page, 'modules', 'Module Co');
  await page.goto('/app/strategy');
  await expect(page.locator('.page-head').getByText('Not available yet')).toBeVisible();
  await expect(page.getByText('Planned for a later phase')).toBeVisible();
  await expect(page.getByText('Business Brain inputs')).toBeVisible();
  await page.goto('/app/not-a-module');
  await expect(page.getByText(/not found|could not be found|404/i).first()).toBeVisible();
});

test('settings: profile changes save and show in the shell', async ({ page }) => {
  await userWithWorkspace(page, 'settings', 'Settings Co');
  await page.goto('/app/profile');
  await expect(page.locator('form[data-ready]').first()).toBeVisible();
  await page.fill('#p-first', 'Grace');
  await page.fill('#p-last', 'Hopper');
  await page.getByRole('button', { name: 'Save profile' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  await page.reload();
  await expect(page.locator('#p-first')).toHaveValue('Grace');
  await expect(page.locator('#p-last')).toHaveValue('Hopper');
  await expect(page.locator('.dz-user__name').first()).toHaveText('Grace Hopper');
  await expect(page.getByTestId('profile-identity')).toContainText('Grace Hopper');
});

test('workspace isolation: one user cannot reach another workspace', async ({ page, browser }) => {
  const a = await userWithWorkspace(page, 'iso-a', 'Alpha');
  const other = await browser.newPage();
  await userWithWorkspace(other, 'iso-b', 'Beta');
  // Switching to a workspace you don't belong to is ignored.
  await other.goto('/app');
  const res = await other.request.get(`/api/workspaces/${a.workspaceId}/context`);
  expect(res.status()).toBe(404);
  await expect(other.getByText('Alpha')).toHaveCount(0);
  await other.close();
});

test.describe('mobile', () => {
  test.use({ viewport: { width: 390, height: 844 } });
  test('the navigation drawer works on a phone and nothing overflows', async ({ page }) => {
    await userWithWorkspace(page, 'mobile', 'Pocket Co');
    await expect(page.locator('.dz > .dz-side')).toBeHidden();
    // Tap again if the first tap landed before the page finished loading its scripts.
    await expect(async () => {
      await page.getByRole('button', { name: 'Open navigation' }).click();
      await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeVisible({ timeout: 1000 });
    }).toPass({ timeout: 15_000 });
    await page.getByRole('dialog', { name: 'Navigation' }).getByRole('link', { name: 'Business Brain' }).click();
    await expect(page).toHaveURL(/\/app\/brain/);
    await expect(page.getByRole('dialog', { name: 'Navigation' })).toBeHidden();
    for (const path of ['/app', '/app/brain', '/app/library', '/app/intelligence', '/app/team']) {
      await page.goto(path);
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
      expect(overflow, path).toBe(false);
    }
  });
});

test('settings: password change re-checks the current password; email change needs both addresses', async ({ page }) => {
  const { email } = await userWithWorkspace(page, 'secure', 'Secure Co');
  await page.goto('/app/settings?tab=security');
  await page.fill('#s-current', 'NotMyPassword1');
  await page.fill('#s-password', 'Brand-new-Passw0rd');
  await page.fill('#s-confirm', 'Brand-new-Passw0rd');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('That password isn’t right.')).toBeVisible();

  await page.fill('#s-current', PASSWORD);
  await page.fill('#s-password', 'Brand-new-Passw0rd');
  await page.fill('#s-confirm', 'Brand-new-Passw0rd');
  await page.getByRole('button', { name: 'Change password' }).click();
  await expect(page.getByText('Password changed. Other devices have been signed out.')).toBeVisible();
  await waitForMail(email, /password was changed/i);

  const next = uniqueEmail('moved');
  await page.goto('/app/profile');
  await page.fill('#s-email', next);
  await page.getByRole('button', { name: 'Change email' }).click();
  await expect(page.getByText(/We’ve sent confirmation links to/)).toBeVisible();
  for (const to of [email, next]) {
    const mail = await waitForMail(to, /new email/i);
    await page.goto(linkFrom(mail.HTML));
    await page.getByRole('button', { name: 'Confirm new email' }).click();
    await expect(page).toHaveURL(/\/app\/profile\?email=(partial|updated)/);
  }
  await expect(page.getByText(`Your email address is now ${next}.`)).toBeVisible();
  const { data } = await service.from('profiles').select('email').eq('email', next).maybeSingle();
  expect(data?.email).toBe(next);

  await page.request.post('/auth/signout');
  await signIn(page, next, 'Brand-new-Passw0rd');
  await expect(page).toHaveURL(/\/app/);
});
