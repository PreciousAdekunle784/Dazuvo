import { test, expect, type Page } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { PASSWORD, confirmFromEmail, createUser, registerThroughUi, service, setPolicy, signIn, uniqueEmail, waitForMail } from './helpers';

async function adminPage(page: Page) {
  const email = uniqueEmail('admin');
  await createUser(email, 'Platform Admin');
  // Provision through the real script, exactly as documented.
  const out = execFileSync('node', ['--experimental-strip-types', '--no-warnings', 'scripts/grant-admin.ts', email], { encoding: 'utf8' });
  expect(out).toContain('is now a platform admin');
  expect(out).not.toContain(process.env.SUPABASE_SECRET_KEY!);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  return email;
}

test.beforeEach(() => setPolicy({}));
test.afterAll(() => setPolicy({}));

test('the admin console is invisible to everyone else', async ({ page }) => {
  const email = uniqueEmail('plain');
  await createUser(email);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  for (const path of ['/admin', '/admin/users', '/admin/registration', '/admin/invitations']) {
    const res = await page.goto(path);
    expect(res?.status()).toBe(404);
  }
});

test('admin: suspend and reactivate an account', async ({ page, browser }) => {
  const target = uniqueEmail('target');
  await createUser(target, 'Target Person');
  await adminPage(page);

  await page.goto(`/admin/users?q=${encodeURIComponent(target)}`);
  await page.getByRole('row', { name: new RegExp(target) }).getByRole('link', { name: 'Manage' }).click();
  await expect(page.getByRole('heading', { name: 'Target Person' })).toBeVisible();
  await page.getByText('Suspend…').click();
  await page.getByLabel(/Reason/).fill('Testing suspension');
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Suspend account' }).click();
  await expect(page.getByText('Account suspended.')).toBeVisible();
  await waitForMail(target, /suspended/i);

  const other = await browser.newPage();
  await signIn(other, target);
  await expect(other).toHaveURL(/\/suspended/);

  await page.goto(`/admin/users?q=${encodeURIComponent(target)}`);
  await page.getByRole('row', { name: new RegExp(target) }).getByRole('button', { name: 'Reactivate' }).click();
  await expect(page.getByText('Access granted.')).toBeVisible();
  await waitForMail(target, /active again/i);
  await signIn(other, target);
  await expect(other).toHaveURL(/\/onboarding/);
  await other.close();

  await page.goto('/admin/audit');
  await expect(page.getByRole('cell', { name: 'Suspended an account' }).first()).toBeVisible();
  // The reason is kept with the event.
  await expect(page.getByText('reason: Testing suspension').first()).toBeVisible();
  await expect(page.getByRole('cell', { name: 'Reactivated an account' }).first()).toBeVisible();
});

test('admin: switch registration mode without a deploy', async ({ page, browser }) => {
  await adminPage(page);
  await page.goto('/admin/registration');
  await page.getByLabel(/Invite-only/).check();
  await page.getByRole('button', { name: 'Save registration settings' }).click();
  await expect(page.getByText(/Registration settings saved/)).toBeVisible();

  const visitor = await browser.newPage();
  await visitor.goto('/register');
  await expect(visitor.getByRole('heading', { name: 'DAZUVO is invite-only right now' })).toBeVisible();

  await page.getByLabel(/Controlled Early Access/).check();
  await page.getByRole('button', { name: 'Save registration settings' }).click();
  await expect.poll(async () => (await service.from('registration_settings').select('mode').single()).data?.mode).toBe('controlled');
  await visitor.goto('/register');
  await expect(visitor.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await visitor.close();
});

test('admin: generated invitation links work once and can be revoked', async ({ page, browser }) => {
  await adminPage(page);
  await setPolicy({ mode: 'invite_only' });
  await page.goto('/admin/invitations');
  await page.fill('#inv-label', 'E2E single');
  await page.getByRole('button', { name: 'Create invitation' }).click();
  const links = page.locator('#new-links');
  await expect(links).toHaveValue(/\/invite\//);
  const link = (await links.inputValue()).trim();

  const visitor = await browser.newPage();
  const email = uniqueEmail('admin-invited');
  await visitor.goto(link);
  await expect(visitor.getByText('Your invitation is valid. It will be applied to this account.')).toBeVisible();
  const token = link.split('/invite/')[1]!;
  await registerThroughUi(visitor, email, { query: `&invite=${token}` });
  await confirmFromEmail(visitor, email);
  await expect(visitor).toHaveURL(/\/onboarding/);
  await visitor.close();

  // Batch of three, then revoke the batch.
  await page.goto('/admin/invitations');
  await page.fill('#inv-count', '3');
  await page.fill('#inv-label', 'E2E batch');
  await page.getByRole('button', { name: 'Create 3 links' }).click();
  await expect.poll(async () => (await page.locator('#new-links').inputValue()).split('\n').filter((l) => l.includes('/invite/')).length).toBe(3);
  const batchLink = (await page.locator('#new-links').inputValue()).split('\n')[0]!.trim();
  const { data: inv } = await service.from('invitations').select('batch_id').eq('label', 'E2E batch').order('created_at', { ascending: false }).limit(1).single();
  await page.goto(`/admin/invitations?batch=${inv!.batch_id}`);
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Revoke whole batch' }).click();
  await expect(page.getByText('Revoked. Those links no longer work.')).toBeVisible();
  const check = await browser.newPage();
  await check.goto(batchLink);
  await expect(check.getByRole('heading', { name: 'This invitation can’t be used' })).toBeVisible();
  await check.close();
});

test('admin: release people from the waitlist', async ({ page, browser }) => {
  const admin = await adminPage(page);
  void admin;
  const cohort = `wave-${Date.now()}`;
  const count = (await service.from('profiles').select('id', { count: 'exact', head: true }).eq('account_status', 'active').eq('platform_role', 'user')).count ?? 0;
  await setPolicy({ mode: 'controlled', capacity: count, default_cohort: cohort });
  const visitor = await browser.newPage();
  const email = uniqueEmail('waiting');
  await registerThroughUi(visitor, email);
  await confirmFromEmail(visitor, email);
  await expect(visitor).toHaveURL(/\/waitlist/);

  await page.goto('/admin/registration');
  await page.fill('#release-count', '1');
  await page.fill('#release-cohort', cohort);
  await page.getByRole('button', { name: 'Release in sign-up order' }).click();
  await expect(page.getByText(/Released 1 person from the waitlist/)).toBeVisible();
  await waitForMail(email, /access is ready/i);
  await visitor.goto('/app');
  await expect(visitor).toHaveURL(/\/onboarding/);
  await visitor.close();
});

test('admin cannot suspend themselves', async ({ page }) => {
  const email = await adminPage(page);
  const { data } = await service.from('profiles').select('id').eq('email', email).single();
  await page.goto(`/admin/users/${data!.id}`);
  await expect(page.getByRole('heading', { name: 'Platform Admin' })).toBeVisible();
  await expect(page.locator('.page-head').getByText('You', { exact: true })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Suspend account' })).toHaveCount(0);
  void PASSWORD;
});
