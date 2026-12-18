import { test, expect } from '@playwright/test';
import { PASSWORD, collectErrors, confirmFromEmail, createUser, linkFrom, mailCount, registerThroughUi, setPolicy, signIn, uniqueEmail, waitForMail } from './helpers';

test.beforeAll(() => setPolicy({}));

test('registration validates input before creating an account', async ({ page }) => {
  await page.goto('/register');
  await page.fill('#fullName', '');
  await page.fill('#email', 'not-an-email');
  await page.fill('#password', 'short');
  await page.fill('#confirmPassword', 'different');
  await page.getByRole('button', { name: 'Create account' }).click();
  await expect(page.getByText('Enter your full name.')).toBeVisible();
  await expect(page.getByText(/Enter a complete email address/)).toBeVisible();
  await expect(page.getByText('Use at least 10 characters.')).toBeVisible();
  await expect(page.getByText('Accept the Terms and Privacy Policy to continue.')).toBeVisible();
  await expect(page).toHaveURL(/\/register/);
});

test('register → verification email → confirm → onboarding', async ({ page }) => {
  const errors = collectErrors(page);
  const email = uniqueEmail('signup');
  await registerThroughUi(page, email, { name: 'Ada Lovelace' });
  await expect(page).toHaveURL(/\/verify/);
  await expect(page.getByText(email)).toBeVisible();

  // Before confirming, sign-in is refused and routed back to verification.
  await signIn(page, email);
  await expect(page).toHaveURL(/\/verify/);

  await confirmFromEmail(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  await expect(page.locator('#fullName')).toHaveValue('Ada Lovelace');
  expect(errors).toEqual([]);
});

test('resend verification sends a fresh link', async ({ page }) => {
  const email = uniqueEmail('resend');
  await registerThroughUi(page, email);
  await expect(page).toHaveURL(/\/verify/);
  await waitForMail(email, /confirm/i);
  await page.waitForTimeout(2000); // Auth enforces a minimum interval between emails to one address.
  await page.fill('#resend-email', email);
  await page.getByRole('button', { name: 'Send a new link' }).click();
  await expect(page.getByText(/a new link is on its way/)).toBeVisible();
  await expect.poll(() => mailCount(email, /confirm/i), { timeout: 15_000 }).toBe(2);
});

test('duplicate registration reveals nothing and notifies the owner', async ({ page }) => {
  const email = uniqueEmail('dupe');
  await createUser(email);
  await registerThroughUi(page, email);
  // Same response as a new sign-up: no account enumeration.
  await expect(page).toHaveURL(/\/verify/);
  await waitForMail(email, /tried to register/i);
});

test('wrong password gives a generic error', async ({ page }) => {
  const email = uniqueEmail('badpw');
  await createUser(email);
  await signIn(page, email, 'WrongPassword1');
  await expect(page.getByText('That email and password don’t match an account. Check them and try again.')).toBeVisible();
  await signIn(page, uniqueEmail('nobody'), 'WrongPassword1');
  await expect(page.getByText('That email and password don’t match an account. Check them and try again.')).toBeVisible();
});

test('sign out ends the session and protects routes again', async ({ page }) => {
  const email = uniqueEmail('logout');
  await createUser(email);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.request.post('/auth/signout');
  await page.goto('/app');
  await expect(page).toHaveURL(/\/login\?next=%2Fapp/);
});

test('signed-out visitors are sent to sign in from protected routes', async ({ page }) => {
  for (const path of ['/app', '/app/brain', '/onboarding', '/admin', '/app/settings']) {
    await page.goto(path);
    await expect(page).toHaveURL(new RegExp(`/login\\?next=${encodeURIComponent(path).replace(/%/g, '%')}`));
  }
  const api = await page.request.get('/api/workspaces/00000000-0000-0000-0000-000000000000/context');
  expect(api.status()).toBe(401);
});

test('forgot password → email → reset → sign in with the new password', async ({ page }) => {
  const email = uniqueEmail('reset');
  await createUser(email);
  await page.goto('/forgot-password');
  await page.fill('#email', email);
  await page.getByRole('button', { name: 'Send reset link' }).click();
  await expect(page.getByText(/we’ve sent a link to reset the password/)).toBeVisible();

  const mail = await waitForMail(email, /reset/i);
  await page.goto(linkFrom(mail.HTML));
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page).toHaveURL(/\/reset-password/);
  const next = 'N3wPassword-for-test';
  await page.fill('#password', next);
  await page.fill('#confirmPassword', next);
  await page.getByRole('button', { name: 'Save new password' }).click();
  await expect(page).toHaveURL(/\/login\?reset=1/);

  await signIn(page, email, PASSWORD);
  await expect(page.getByText('That email and password don’t match an account. Check them and try again.')).toBeVisible();
  await signIn(page, email, next);
  await expect(page).toHaveURL(/\/onboarding/);
});

test('used or invalid email links fail safely', async ({ page }) => {
  const email = uniqueEmail('relink');
  await registerThroughUi(page, email);
  await expect(page).toHaveURL(/\/verify/);
  const link = linkFrom((await waitForMail(email, /confirm/i)).HTML);
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page).toHaveURL(/\/onboarding/);
  await page.request.post('/auth/signout');

  // Reusing the same link no longer works.
  await page.goto(link);
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page).toHaveURL(/error=link/);

  await page.goto('/auth/confirm?token_hash=forged-token-hash&type=email');
  await page.getByRole('button', { name: 'Confirm email' }).click();
  await expect(page).toHaveURL(/error=link/);

  await page.goto('/auth/confirm');
  await expect(page.getByRole('heading', { name: 'This link is incomplete' })).toBeVisible();
});

test('password strength rules are enforced on the server too', async ({ request }) => {
  // A direct Auth API sign-up with a weak password is rejected by Supabase Auth itself.
  const res = await request.post(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/signup`, {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, 'Content-Type': 'application/json' },
    data: { email: uniqueEmail('weak'), password: 'alllowercase' },
  });
  expect(res.status()).toBe(422);
});
