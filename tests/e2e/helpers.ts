import { readFileSync, existsSync } from 'node:fs';
import { expect, type Page } from '@playwright/test';
import { createClient } from '@supabase/supabase-js';

// Local-only configuration (gitignored .env.local). Never point these tests at production.
if (existsSync('.env.local')) {
  for (const line of readFileSync('.env.local', 'utf8').split('\n')) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]!] === undefined) process.env[m[1]!] = m[2]!;
  }
}
// Either naming works in .env.local; the specs read the NEXT_PUBLIC_ forms.
process.env.NEXT_PUBLIC_SUPABASE_URL ||= process.env.SUPABASE_URL;
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||= process.env.SUPABASE_PUBLISHABLE_KEY;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL!;
if (!/^http:\/\/(127\.0\.0\.1|localhost)/.test(url)) throw new Error('E2E tests only run against a local Supabase stack.');

export const service = createClient(url, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false, autoRefreshToken: false } });
export const PASSWORD = 'Str0ngPassword!';
const MAILPIT = 'http://127.0.0.1:54324/api/v1';

export const uniqueEmail = (tag: string) => `${tag}-${Date.now()}-${Math.floor(Math.random() * 1e6)}@e2e.test`;

type Policy = Partial<{ mode: 'open' | 'controlled' | 'invite_only'; registration_enabled: boolean; capacity: number | null; allowed_domains: string[]; waitlist_enabled: boolean; default_cohort: string | null }>;
export const DEFAULT_POLICY: Policy = { mode: 'controlled', registration_enabled: true, capacity: null, allowed_domains: [], waitlist_enabled: true, default_cohort: null };

export async function setPolicy(p: Policy) {
  const { error } = await service.from('registration_settings').update({ ...DEFAULT_POLICY, ...p }).eq('id', true);
  if (error) throw error;
}

/** Waits for an email to `to` whose subject matches, and returns it. */
export async function waitForMail(to: string, subject: RegExp) {
  for (let i = 0; i < 40; i++) {
    const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`);
    const body = (await res.json()) as { messages?: { ID: string; Subject: string }[] };
    const hit = body.messages?.find((m) => subject.test(m.Subject));
    if (hit) return (await (await fetch(`${MAILPIT}/message/${hit.ID}`)).json()) as { Subject: string; HTML: string; Text: string };
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`No email matching ${subject} for ${to}`);
}

export async function mailCount(to: string, subject: RegExp) {
  const res = await fetch(`${MAILPIT}/search?query=${encodeURIComponent(`to:"${to}"`)}`);
  const body = (await res.json()) as { messages?: { Subject: string }[] };
  return (body.messages ?? []).filter((m) => subject.test(m.Subject)).length;
}

export function linkFrom(html: string, pattern = /href="([^"]*\/auth\/confirm[^"]*)"/) {
  const m = html.match(pattern);
  if (!m) throw new Error('No link in email');
  return m[1]!.replace(/&amp;/g, '&');
}

/** Creates a verified account directly (skips the policy). For tests that don't exercise sign-up. */
export async function createUser(email: string, name = 'Test Person') {
  const { data, error } = await service.auth.admin.createUser({
    email,
    password: PASSWORD,
    email_confirm: true,
    user_metadata: { full_name: name, terms_version: '2026-12-draft' },
    app_metadata: { dazuvo_provisioned: 'true' },
  });
  if (error) throw error;
  return data.user.id;
}

export async function signIn(page: Page, email: string, password = PASSWORD) {
  await page.goto('/login');
  await page.fill('#email', email);
  await page.fill('#password', password);
  await page.getByRole('button', { name: 'Sign in' }).click();
}

export async function registerThroughUi(page: Page, email: string, opts: { name?: string; query?: string } = {}) {
  await page.goto(`/register?email=${encodeURIComponent(email)}${opts.query ?? ''}`);
  await page.fill('#fullName', opts.name ?? 'Test Person');
  await page.fill('#password', PASSWORD);
  await page.fill('#confirmPassword', PASSWORD);
  await page.check('input[name=terms]');
  await page.getByRole('button', { name: 'Create account' }).click();
}

export async function confirmFromEmail(page: Page, email: string) {
  const mail = await waitForMail(email, /confirm/i);
  await page.goto(linkFrom(mail.HTML));
  await page.getByRole('button', { name: 'Confirm email' }).click();
}

/** A signed-in, onboarded user with a workspace, created quickly. */
export async function userWithWorkspace(page: Page, tag: string, workspace = 'Test Workspace') {
  const email = uniqueEmail(tag);
  const id = await createUser(email, `${tag} Tester`);
  await signIn(page, email);
  await expect(page).toHaveURL(/\/onboarding/);
  await page.fill('#workspaceName', workspace);
  await page.getByRole('button', { name: 'Create workspace' }).click();
  await expect(page).toHaveURL(/step=2/);
  await page.getByRole('button', { name: 'Finish later' }).click();
  await expect(page).toHaveURL(/\/app/);
  const { data } = await service.from('workspace_members').select('workspace_id').eq('user_id', id).single();
  return { email, id, workspaceId: data!.workspace_id as string };
}

export function collectErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push(m.text());
  });
  return errors;
}
