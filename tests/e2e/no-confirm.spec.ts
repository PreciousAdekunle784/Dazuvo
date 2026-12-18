import { test, expect } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { createUser, mailCount, registerThroughUi, service, setPolicy, signIn, uniqueEmail } from './helpers';

/**
 * Runs only while "Confirm email" is switched off in Supabase Auth
 * (local: auth.email.enable_confirmations = false in supabase/config.jsonc).
 * The other specs cover the normal mode, with confirmation on.
 */
async function confirmationOff() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
  const res = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY! } });
  return ((await res.json()) as { mailer_autoconfirm?: boolean }).mailer_autoconfirm === true;
}

test.beforeAll(async () => {
  test.skip(!(await confirmationOff()), 'Email confirmation is on; these tests need it switched off.');
});
test.beforeEach(() => setPolicy({}));
test.afterAll(() => setPolicy({}));

test('confirmation off: sign-up goes straight to onboarding, with no email', async ({ page }) => {
  const email = uniqueEmail('noconfirm');
  await registerThroughUi(page, email, { name: 'Grace Hopper' });
  await expect(page).toHaveURL(/\/onboarding/);
  await expect(page.locator('#fullName')).toHaveValue('Grace Hopper');
  expect(await mailCount(email, /confirm/i)).toBe(0);

  const { data } = await service.from('profiles').select('account_status, verified_at').eq('email', email).single();
  expect(data?.account_status).toBe('active');
  expect(data?.verified_at).not.toBeNull();
});

test('confirmation off: the registration policy still applies (waitlist when full)', async ({ page }) => {
  await setPolicy({ capacity: 0 });
  const email = uniqueEmail('noconfirm-wait');
  await registerThroughUi(page, email);
  await expect(page).toHaveURL(/\/waitlist/);
});

test('confirmation off: an address that already has an account is sent to sign in', async ({ page }) => {
  const email = uniqueEmail('noconfirm-dup');
  await createUser(email);
  await registerThroughUi(page, email);
  await expect(page).toHaveURL(/\/verify/);
  await expect(page.getByRole('heading', { name: 'Sign in instead' })).toBeVisible();
  await expect(page.getByText('Check your inbox')).toHaveCount(0);
});

test('confirmation off: admins see a warning', async ({ page }) => {
  const email = uniqueEmail('noconfirm-admin');
  await createUser(email, 'Platform Admin');
  execFileSync('node', ['--experimental-strip-types', '--no-warnings', 'scripts/grant-admin.ts', email], { encoding: 'utf8' });
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.goto('/admin');
  await expect(page.getByText('Email confirmation is off.')).toBeVisible();
});
