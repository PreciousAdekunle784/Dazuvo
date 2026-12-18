import { test, expect } from '@playwright/test';
import { createHash, randomBytes } from 'node:crypto';
import { confirmFromEmail, registerThroughUi, service, setPolicy, uniqueEmail, waitForMail } from './helpers';

async function invitation(opts: { maxUses?: number | null; expiresAt?: string | null; revoked?: boolean; cohort?: string } = {}) {
  const token = randomBytes(32).toString('base64url');
  const { error } = await service.from('invitations').insert({
    token_hash: createHash('sha256').update(token).digest('hex'),
    token_hint: token.slice(0, 6),
    max_uses: opts.maxUses === undefined ? 1 : opts.maxUses,
    expires_at: opts.expiresAt ?? null,
    revoked_at: opts.revoked ? new Date().toISOString() : null,
    cohort: opts.cohort ?? null,
  });
  if (error) throw error;
  return token;
}
const activeCount = async () =>
  (await service.from('profiles').select('id', { count: 'exact', head: true }).eq('account_status', 'active').eq('platform_role', 'user')).count ?? 0;

test.afterAll(() => setPolicy({}));

test('open mode: verified sign-ups get straight in', async ({ page }) => {
  await setPolicy({ mode: 'open' });
  const email = uniqueEmail('open');
  await registerThroughUi(page, email);
  await confirmFromEmail(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
});

test('registration paused: the form is replaced, and the API refuses too', async ({ page, request }) => {
  await setPolicy({ registration_enabled: false });
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'Registration is closed' })).toBeVisible();
  const res = await request.post(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/signup`, {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, 'Content-Type': 'application/json' },
    data: { email: uniqueEmail('closed'), password: 'Str0ngPassword!' },
  });
  expect(res.ok()).toBe(false);
});

test('invite-only: no invitation, no sign-up — even through the Auth API', async ({ page, request }) => {
  await setPolicy({ mode: 'invite_only' });
  await page.goto('/register');
  await expect(page.getByRole('heading', { name: 'DAZUVO is invite-only right now' })).toBeVisible();
  await expect(page.locator('#password')).toHaveCount(0);
  const res = await request.post(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/signup`, {
    headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, 'Content-Type': 'application/json' },
    data: { email: uniqueEmail('bypass'), password: 'Str0ngPassword!' },
  });
  expect(res.ok()).toBe(false);
});

test('invite-only: a valid link registers and is then used up', async ({ page }) => {
  await setPolicy({ mode: 'invite_only' });
  const token = await invitation({ maxUses: 1, cohort: 'e2e-cohort' });
  await page.goto(`/invite/${token}`);
  await expect(page).toHaveURL(/\/register\?invite=/);
  await expect(page.getByText('Your invitation is valid. It will be applied to this account.')).toBeVisible();
  const email = uniqueEmail('invited');
  await registerThroughUi(page, email, { query: `&invite=${token}` });
  await confirmFromEmail(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  const { data } = await service.from('profiles').select('cohort, account_status, invitation_id').eq('email', email).single();
  expect(data).toMatchObject({ cohort: 'e2e-cohort', account_status: 'active' });
  expect(data!.invitation_id).not.toBeNull();

  await page.context().clearCookies();
  await page.goto(`/invite/${token}`);
  await expect(page.getByRole('heading', { name: 'This invitation can’t be used' })).toBeVisible();
});

test('invite-only: expired and revoked links are refused', async ({ page }) => {
  await setPolicy({ mode: 'invite_only' });
  for (const token of [await invitation({ expiresAt: new Date(Date.now() - 60_000).toISOString() }), await invitation({ revoked: true })]) {
    await page.goto(`/register?invite=${token}`);
    await expect(page.getByRole('heading', { name: 'This invitation can’t be used' })).toBeVisible();
  }
});

test('controlled: over capacity, verified sign-ups join the waitlist and are emailed', async ({ page }) => {
  await setPolicy({ mode: 'controlled', capacity: await activeCount() });
  const email = uniqueEmail('waitlist');
  await registerThroughUi(page, email);
  await confirmFromEmail(page, email);
  await expect(page).toHaveURL(/\/waitlist/);
  await expect(page.getByRole('heading', { name: 'You’re on the waitlist' })).toBeVisible();
  await waitForMail(email, /waitlist/i);
  // Waitlisted accounts can't reach the workspace.
  await page.goto('/app');
  await expect(page).toHaveURL(/\/waitlist/);
});

test('controlled: an invitation skips the waitlist when capacity is full', async ({ page }) => {
  await setPolicy({ mode: 'controlled', capacity: await activeCount() });
  const token = await invitation();
  const email = uniqueEmail('skip');
  await registerThroughUi(page, email, { query: `&invite=${token}` });
  await confirmFromEmail(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
});

test('controlled: approved domains get in, others wait', async ({ page }) => {
  await setPolicy({ mode: 'controlled', allowed_domains: ['approved.e2e.test'] });
  const good = `ok-${Date.now()}@approved.e2e.test`;
  await registerThroughUi(page, good);
  await confirmFromEmail(page, good);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.context().clearCookies();
  const other = uniqueEmail('elsewhere');
  await registerThroughUi(page, other);
  await confirmFromEmail(page, other);
  await expect(page).toHaveURL(/\/waitlist/);
});

test('controlled without a waitlist: ineligible sign-ups are told why', async ({ page }) => {
  await setPolicy({ mode: 'controlled', allowed_domains: ['approved.e2e.test'], waitlist_enabled: false });
  await registerThroughUi(page, uniqueEmail('turned-away'));
  await expect(page.getByText(/this email domain isn’t on the list/)).toBeVisible();
});
