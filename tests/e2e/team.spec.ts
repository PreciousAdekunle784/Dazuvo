import { test, expect } from '@playwright/test';
import { PASSWORD, linkFrom, service, setPolicy, signIn, uniqueEmail, userWithWorkspace, waitForMail } from './helpers';

test.afterAll(() => setPolicy({}));

test('a teammate invited by email registers (even invite-only) and joins the workspace', async ({ page, browser }) => {
  await setPolicy({});
  const owner = await userWithWorkspace(page, 'owner', 'Team Alpha');
  await setPolicy({ mode: 'invite_only' });

  const mate = uniqueEmail('teammate');
  await page.goto('/app/team');
  await page.fill('#invite-email', mate);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  await expect(page.getByText(`Invitation sent to ${mate}.`)).toBeVisible();

  const mail = await waitForMail(mate, /invited you to Team Alpha/);
  const joinLink = linkFrom(mail.HTML, /href="([^"]*\/join\/[^"]*)"/);

  const guest = await browser.newPage();
  await guest.goto(joinLink);
  await expect(guest).toHaveURL(/\/login\?next=%2Fjoin%2F/);
  await guest.getByRole('link', { name: 'Create an account' }).click();
  await expect(guest).toHaveURL(/\/register\?next=/);
  await expect(guest.getByRole('heading', { name: 'Create your account' })).toBeVisible();
  await guest.fill('#fullName', 'Team Mate');
  await guest.fill('#email', mate);
  await guest.fill('#password', PASSWORD);
  await guest.fill('#confirmPassword', PASSWORD);
  await guest.check('input[name=terms]');
  await guest.getByRole('button', { name: 'Create account' }).click();
  await expect(guest).toHaveURL(/\/verify/);

  const confirm = await waitForMail(mate, /confirm your email/i);
  await guest.goto(linkFrom(confirm.HTML));
  await guest.getByRole('button', { name: 'Confirm email' }).click();
  await expect(guest).toHaveURL(/\/join\//);
  await guest.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(guest).toHaveURL(/\/app\?joined=1/);
  await expect(guest.getByText('You’ve joined Team Alpha.')).toBeVisible();

  const { data } = await service.from('workspace_members').select('role, profile:profiles!inner(email)').eq('workspace_id', owner.workspaceId);
  expect(data!.map((m) => (m.profile as unknown as { email: string }).email).sort()).toEqual([owner.email, mate].sort());
  await guest.close();
});

test('an invitation for one address cannot be accepted by another account', async ({ page, browser }) => {
  await setPolicy({});
  await userWithWorkspace(page, 'owner2', 'Team Beta');
  await page.goto('/app/team');
  const intended = uniqueEmail('intended');
  await page.fill('#invite-email', intended);
  await page.getByRole('button', { name: 'Send invitation' }).click();
  const link = linkFrom((await waitForMail(intended, /invited you to Team Beta/)).HTML, /href="([^"]*\/join\/[^"]*)"/);

  const intruder = await browser.newPage();
  await userWithWorkspace(intruder, 'intruder', 'Elsewhere');
  await intruder.goto(link);
  await intruder.getByRole('button', { name: 'Accept invitation' }).click();
  await expect(intruder.getByText('This invitation was sent to a different email address. Sign in with that address to accept it.')).toBeVisible();
  await intruder.close();
  void signIn;
});
