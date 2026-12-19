import { test, expect, type Browser } from '@playwright/test';
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { collectErrors, createUser, PASSWORD, service, setPolicy, signIn, uniqueEmail, userWithWorkspace } from './helpers';

/*
 * Phase 4 of the account work: profile picture, signed-in devices, two-step
 * verification, data download, account deletion and notifications. Every check
 * that matters is also made against the server or database directly, not only
 * through the page.
 */

test.beforeAll(() => setPolicy({}));

const userClient = () => createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });

/** RFC 6238 code for a base32 secret, as an authenticator app would show it. */
function totp(secret: string, offset = 0): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
  let bits = '';
  for (const c of secret.replace(/=+$/, '').toUpperCase()) bits += alphabet.indexOf(c).toString(2).padStart(5, '0');
  const key = Buffer.from(bits.match(/.{8}/g)!.map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30000) + offset));
  const h = createHmac('sha1', key).update(counter).digest();
  const o = h[h.length - 1]! & 0xf;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1_000_000).padStart(6, '0');
}

async function newPage(browser: Browser) {
  const ctx = await browser.newContext();
  return ctx.newPage();
}

async function picture(color: string) {
  return sharp({ create: { width: 600, height: 400, channels: 3, background: color } }).png().toBuffer();
}

test('profile picture: checked, resized and served privately', async ({ page, browser }) => {
  const errors = collectErrors(page);
  const me = await userWithWorkspace(page, 'avatar', 'Picture Co');
  await page.goto('/app/profile');
  const editor = page.getByTestId('avatar-editor');
  await expect(editor.getByRole('button', { name: 'Upload picture' })).toBeVisible();

  // Something that isn't a picture, whatever it's called, is refused by the server.
  await page.locator('#avatar-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: Buffer.from('<svg onload=alert(1)>not an image</svg>') });
  await expect(editor.getByRole('status')).toHaveText('Use a JPEG, PNG, WebP or GIF picture.');

  await page.locator('#avatar-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await picture('#82ea0e') });
  await expect(editor.getByRole('status')).toHaveText('Picture updated.');
  const src = await editor.locator('img').getAttribute('src');
  expect(src).toMatch(new RegExp(`^/api/avatar/${me.id}\\?v=[0-9a-f]{24}$`));

  // Stored as a 256px WebP at a server-chosen path, in a private bucket.
  const { data: row } = await service.from('profiles').select('avatar_path').eq('id', me.id).single();
  expect(row!.avatar_path).toMatch(new RegExp(`^avatars/${me.id}/[0-9a-f]{24}\\.webp$`));
  const { data: bucket } = await service.storage.getBucket('profile-media');
  expect(bucket!.public).toBe(false);
  const res = await page.request.get(src!);
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/webp');
  expect(res.headers()['cache-control']).toContain('private');
  const meta = await sharp(await res.body()).metadata();
  expect([meta.format, meta.width, meta.height]).toEqual(['webp', 256, 256]);

  // The account menu shows it too.
  await expect(page.locator('.dz-user__btn img')).toHaveAttribute('src', src!);

  // Signed out: no picture. Someone outside the workspace: no picture either.
  const anon = await browser.newContext();
  expect((await anon.request.get(`http://localhost:3000${src}`)).status()).toBe(401);
  await anon.close();
  const stranger = await newPage(browser);
  await userWithWorkspace(stranger, 'avatar-stranger', 'Elsewhere');
  expect((await stranger.request.get(src!)).status()).toBe(404);
  await stranger.context().close();

  // Replacing it removes the old file; removing it clears the profile.
  const oldPath = row!.avatar_path!;
  await page.locator('#avatar-file').setInputFiles({ name: 'me.jpg', mimeType: 'image/jpeg', buffer: await sharp(await picture('#14161a')).jpeg().toBuffer() });
  await expect(editor.getByRole('status')).toHaveText('Picture updated.');
  const { data: gone } = await service.storage.from('profile-media').list(`avatars/${me.id}`);
  expect(gone!.map((f) => `avatars/${me.id}/${f.name}`)).not.toContain(oldPath);
  expect(gone).toHaveLength(1);
  await editor.getByRole('button', { name: 'Remove' }).click();
  await expect(editor.getByRole('status')).toHaveText('Picture removed.');
  const { data: after } = await service.from('profiles').select('avatar_path').eq('id', me.id).single();
  expect(after!.avatar_path).toBeNull();
  expect((await service.storage.from('profile-media').list(`avatars/${me.id}`)).data).toHaveLength(0);

  // Nobody writes the picture path themselves.
  const client = userClient();
  await client.auth.signInWithPassword({ email: me.email, password: PASSWORD });
  await client.from('profiles').update({ avatar_path: `avatars/${me.id}/aaaaaaaaaaaaaaaaaaaaaaaa.webp` }).eq('id', me.id);
  expect((await service.from('profiles').select('avatar_path').eq('id', me.id).single()).data!.avatar_path).toBeNull();
  expect(errors).toEqual([]);
});

test('devices: listed from Supabase Auth, and one can be signed out from another', async ({ page, browser }) => {
  const me = await userWithWorkspace(page, 'devices', 'Devices Co');
  const other = await newPage(browser);
  await signIn(other, me.email);
  await expect(other).toHaveURL(/\/app/);

  await page.goto('/app/settings/security');
  const list = page.getByTestId('sessions');
  await expect(list.locator('li')).toHaveCount(2);
  await expect(list.locator('li[data-current]')).toContainText('This device');
  await expect(list.locator('li[data-current]').getByRole('button', { name: 'Sign out' })).toHaveCount(0);

  await list.locator('li:not([data-current])').getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByText('That device has been signed out.')).toBeVisible();
  await expect(list.locator('li')).toHaveCount(1);

  // The other browser is out on its next request.
  await other.goto('/app/settings/general');
  await expect(other).toHaveURL(/\/login/);

  // Someone can't sign out another person's session through the database.
  const intruder = userClient();
  const victim = await createUser(uniqueEmail('victim'));
  const vc = userClient();
  const { data: v } = await vc.auth.signInWithPassword({ email: (await service.from('profiles').select('email').eq('id', victim).single()).data!.email, password: PASSWORD });
  const sessionId = JSON.parse(Buffer.from(v.session!.access_token.split('.')[1]!, 'base64url').toString()).session_id as string;
  await intruder.auth.signInWithPassword({ email: me.email, password: PASSWORD });
  const { data: revoked } = await intruder.rpc('revoke_my_session', { p_session: sessionId });
  expect(revoked).toBe(false);
  expect((await vc.auth.getUser()).data.user?.id).toBe(victim);

  // "Sign out other devices" keeps this one.
  await signIn(other, me.email);
  await expect(other).toHaveURL(/\/app/);
  await page.reload();
  await expect(list.locator('li')).toHaveCount(3); // this one, the other browser, the API client above
  page.once('dialog', (d) => d.accept());
  await page.getByRole('button', { name: 'Sign out other devices' }).click();
  await expect(page.getByText('Every other device has been signed out.')).toBeVisible();
  await expect(list.locator('li')).toHaveCount(1);
  await expect(page.getByTestId('security-events')).toContainText('Signed out all other devices');
  await other.context().close();
});

test('two-step verification: set up, required at sign-in, enforced by the database, turned off', async ({ page, browser }) => {
  const errors = collectErrors(page);
  const me = await userWithWorkspace(page, 'mfa', 'Verified Co');
  await page.goto('/app/settings/security');
  await expect(page.getByTestId('mfa-status')).toHaveText('Off');

  await page.getByRole('button', { name: 'Set up two-step verification' }).click();
  await expect(page.getByAltText('QR code for setting up two-step verification')).toBeVisible();
  await page.getByText('Can’t scan? Enter a setup key instead').click();
  const secret = (await page.getByTestId('mfa-secret').textContent())!.trim();
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);

  await page.getByLabel('Enter the 6-digit code it shows').fill('000000' === totp(secret) ? '111111' : '000000');
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText(/That code didn’t match/)).toBeVisible();
  await page.getByLabel('Enter the 6-digit code it shows').fill(totp(secret));
  await page.getByRole('button', { name: 'Turn on' }).click();
  await expect(page.getByText('Two-step verification is on. You’ll be asked for a code each time you sign in.')).toBeVisible();
  await expect(page.getByTestId('mfa-status')).toHaveText('On');
  // This browser verified while turning it on, so it carries on.
  await page.goto('/app');
  await expect(page).toHaveURL(/\/app$/);

  // A new sign-in stops at the code.
  const other = await newPage(browser);
  await signIn(other, me.email);
  await expect(other).toHaveURL(/\/mfa/);
  await other.goto('/app/settings/general');
  await expect(other).toHaveURL(/\/mfa\?next=%2Fapp/);

  await other.getByLabel('6-digit code').fill('123456' === totp(secret) ? '654321' : '123456');
  await other.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(other.getByText(/That code didn’t work/)).toBeVisible();
  await other.getByLabel('6-digit code').fill(totp(secret));
  await other.getByRole('button', { name: 'Verify and continue' }).click();
  await expect(other).toHaveURL(/\/app$/);
  await expect(other.getByText('Verified Co').first()).toBeVisible();

  // The password alone gets nothing from the database, whatever the page does:
  // every row-level rule also asks for the code (public.mfa_satisfied).
  const half = userClient();
  expect((await half.auth.signInWithPassword({ email: me.email, password: PASSWORD })).error).toBeNull();
  expect((await half.from('workspaces').select('id')).data).toEqual([]);
  expect((await half.from('workspace_members').select('workspace_id')).data).toEqual([]);
  expect((await half.from('profiles').select('id, email').eq('id', me.id)).data).toHaveLength(1); // their own name and email only
  expect((await half.rpc('my_sessions')).data).toEqual([]);
  expect((await half.rpc('revoke_my_session', { p_session: '00000000-0000-0000-0000-000000000000' })).error?.message).toContain('not_allowed');

  // Turning it off needs the password.
  await page.goto('/app/settings/security');
  await page.getByRole('button', { name: 'Turn off' }).click();
  await page.locator('#mfa-off-pw').fill('not-my-password');
  await page.getByRole('button', { name: 'Turn off two-step verification' }).click();
  await expect(page.getByText('That password isn’t right.')).toBeVisible();
  await page.locator('#mfa-off-pw').fill(PASSWORD);
  await page.getByRole('button', { name: 'Turn off two-step verification' }).click();
  await expect(page.getByText('Two-step verification is off.')).toBeVisible();
  await expect(page.getByTestId('mfa-status')).toHaveText('Off');
  // Checking the password didn't replace this browser's session.
  await page.goto('/app/settings/security');
  await expect(page.getByTestId('sessions').locator('li[data-current]')).toHaveCount(1);
  const events = page.getByTestId('security-events');
  await expect(events).toContainText('Two-step verification turned on');
  await expect(events).toContainText('Two-step verification turned off');

  const third = await newPage(browser);
  await signIn(third, me.email);
  await expect(third).toHaveURL(/\/app/);
  await other.context().close();
  await third.context().close();
  expect(errors).toEqual([]);
});

test('an administrator can reset two-step verification for someone who lost their phone', async ({ page, browser }) => {
  const person = await userWithWorkspace(page, 'mfa-lost', 'Lost Phone Co');
  const c = userClient();
  await c.auth.signInWithPassword({ email: person.email, password: PASSWORD });
  const { data: f } = await c.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Phone' });
  await c.auth.mfa.challengeAndVerify({ factorId: f!.id, code: totp(f!.totp.secret) });

  const adminPage = await newPage(browser);
  const adminEmail = uniqueEmail('mfa-admin');
  const adminId = await createUser(adminEmail, 'Platform Admin');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', adminId);
  await signIn(adminPage, adminEmail);
  await expect(adminPage).toHaveURL(/\/(app|onboarding)/);
  await adminPage.goto(`/admin/users/${person.id}`);
  await expect(adminPage.getByTestId('admin-mfa')).toHaveText('On');
  adminPage.once('dialog', (d) => d.accept());
  await adminPage.getByRole('button', { name: 'Reset two-step verification' }).click();
  await expect(adminPage.getByText(/Two-step verification was reset/)).toBeVisible();
  await expect(adminPage.getByTestId('admin-mfa')).toHaveText('Off');
  await expect(adminPage.getByText('Two-step verification reset by an administrator')).toBeVisible();

  // Every session they had is gone, and their password alone works again.
  await page.goto('/app/settings/general');
  await expect(page).toHaveURL(/\/login/);
  await signIn(page, person.email);
  await expect(page).toHaveURL(/\/app/);
  await adminPage.context().close();
});

test('data download: your own profile, preferences and conversations, nobody else’s', async ({ page, browser }) => {
  const me = await userWithWorkspace(page, 'export', 'Export Co');
  await service.from('profiles').update({ timezone: 'Africa/Lagos', response_style: 'direct' }).eq('id', me.id);
  const { data: mine } = await service.from('conversations').insert({ workspace_id: me.workspaceId, created_by: me.id, title: 'My plan' }).select('id').single();
  await service.from('messages').insert({ conversation_id: mine!.id, role: 'user', content: 'Draft our launch email' });

  // A teammate's conversation in the same workspace isn't included.
  const mate = await createUser(uniqueEmail('export-mate'));
  await service.from('workspace_members').insert({ workspace_id: me.workspaceId, user_id: mate, role: 'member' });
  await service.from('conversations').insert({ workspace_id: me.workspaceId, created_by: mate, title: 'Teammate secret' });

  await page.goto('/app/settings/privacy');
  const [download] = await Promise.all([page.waitForEvent('download'), page.getByTestId('privacy-export').click()]);
  expect(download.suggestedFilename()).toMatch(/^dazuvo-account-\d{4}-\d{2}-\d{2}\.json$/);
  const data = JSON.parse(await (await import('node:fs/promises')).readFile((await download.path())!, 'utf8'));
  expect(data.format).toBe('dazuvo-account-export');
  expect(data.account).toMatchObject({ id: me.id, email: me.email });
  expect(data.preferences).toMatchObject({ timezone: 'Africa/Lagos', response_style: 'direct' });
  expect(data.workspaces).toEqual([expect.objectContaining({ id: me.workspaceId, name: 'Export Co', role: 'owner' })]);
  expect(data.conversations.map((c: { title: string }) => c.title)).toEqual(['My plan']);
  expect(data.conversations[0].messages[0].content).toBe('Draft our launch email');
  expect(JSON.stringify(data)).not.toContain('Teammate secret');
  expect(JSON.stringify(data)).not.toMatch(/avatar_path|platform_role|password/);

  // Signed out, there's nothing to download.
  const anon = await browser.newContext();
  expect((await anon.request.get('http://localhost:3000/api/account/export')).status()).toBe(401);
  await anon.close();
});

test('account deletion: blocked while others depend on you, then permanent and confirmed', async ({ page, browser }) => {
  // An owner whose workspace has another member is told to hand it over first.
  const owner = await userWithWorkspace(page, 'del-owner', 'Shared Co');
  const mate = await createUser(uniqueEmail('del-mate'));
  await service.from('workspace_members').insert({ workspace_id: owner.workspaceId, user_id: mate, role: 'member' });
  await page.goto('/app/profile');
  await expect(page.getByTestId('deletion-state')).toContainText('You own Shared Co, which 1 other person uses');
  await expect(page.getByRole('button', { name: 'Delete account…' })).toHaveCount(0);

  // Someone on their own deletes their account and their workspace.
  const solo = await newPage(browser);
  const me = await userWithWorkspace(solo, 'del-solo', 'Solo Co');
  await service.from('conversations').insert({ workspace_id: me.workspaceId, created_by: me.id, title: 'Goodbye' });
  await solo.goto('/app/profile');
  await solo.locator('#avatar-file').setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await picture('#336699') });
  await expect(solo.getByTestId('avatar-editor').getByRole('status')).toHaveText('Picture updated.');
  await solo.getByRole('button', { name: 'Delete account…' }).click();
  const form = solo.getByTestId('delete-account');
  await expect(form).toContainText('Solo Co');
  await expect(form.getByRole('button', { name: 'Delete my account permanently' })).toBeDisabled();
  await form.getByLabel('Your password').fill('wrong-password');
  await form.getByLabel('Type DELETE to confirm').fill('DELETE');
  await form.getByRole('button', { name: 'Delete my account permanently' }).click();
  await expect(form.getByText('That password isn’t right.')).toBeVisible();
  // Nothing was deleted by the failed attempt.
  expect((await service.from('workspaces').select('id').eq('id', me.workspaceId)).data).toHaveLength(1);

  await form.getByLabel('Your password').fill(PASSWORD);
  await form.getByRole('button', { name: 'Delete my account permanently' }).click();
  await expect(solo).toHaveURL(/\/login\?deleted=1/);
  await expect(solo.getByText('Your account and the workspaces you owned alone have been deleted.')).toBeVisible();

  const { data: auth } = await service.auth.admin.getUserById(me.id);
  expect(auth.user).toBeNull();
  expect((await service.from('profiles').select('id').eq('id', me.id)).data).toEqual([]);
  expect((await service.from('workspaces').select('id').eq('id', me.workspaceId)).data).toEqual([]);
  expect((await service.from('conversations').select('id').eq('workspace_id', me.workspaceId)).data).toEqual([]);
  expect((await service.storage.from('profile-media').list(`avatars/${me.id}`)).data).toHaveLength(0);
  // Other people's accounts and workspaces are untouched.
  expect((await service.from('workspaces').select('id').eq('id', owner.workspaceId)).data).toHaveLength(1);
  const { data: audit } = await service.from('audit_logs').select('action, actor_id').eq('target_id', me.id).eq('action', 'account.deleted');
  expect(audit).toEqual([{ action: 'account.deleted', actor_id: null }]);

  await signIn(solo, me.email);
  await expect(solo.getByText(/don’t match an account/)).toBeVisible();
  await solo.context().close();
});

test('notifications: required emails are listed, and the usage window setting saves', async ({ page }) => {
  const errors = collectErrors(page);
  const me = await userWithWorkspace(page, 'notify', 'Notify Co');
  await page.goto('/app/settings/notifications');
  await expect(page.getByRole('link', { name: 'Notifications', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('Always sent')).toHaveCount(3);
  await expect(page.locator('form[data-ready]')).toBeVisible();
  const box = page.getByLabel('Show the window');
  await expect(box).toBeChecked();
  await box.uncheck();
  await expect(page.getByText('Unsaved changes')).toBeVisible();
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('status').filter({ hasText: /^Saved$/ })).toBeVisible();
  expect((await service.from('profiles').select('usage_popups').eq('id', me.id).single()).data!.usage_popups).toBe(false);
  await page.reload();
  await expect(page.getByLabel('Show the window')).not.toBeChecked();

  for (const [path, link] of [
    ['/app/settings/privacy', 'Privacy & data'],
    ['/app/settings/connections', 'Connected apps'],
  ]) {
    await page.goto(path);
    await expect(page.getByRole('link', { name: link, exact: true })).toHaveAttribute('aria-current', 'page');
  }
  await expect(page.getByText('No connected apps')).toBeVisible();
  expect(errors).toEqual([]);
});

