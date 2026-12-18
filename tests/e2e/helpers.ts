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

// ─────────────────────────── AI registry ───────────────────────────
// Fixed ids, so specs can refer to models directly. The test echo model runs on
// the development-only test connection; the mock models run on the real
// "DAZUVO model server" adapter, pointed at tests/mock-model-server.mjs.
export const MODEL = {
  test: '00000000-0000-4000-a000-0000000000e1',
  fast: '00000000-0000-4000-a000-0000000000f1',
  reasoning: '00000000-0000-4000-a000-0000000000f2',
  creative: '00000000-0000-4000-a000-0000000000f3',
  offline: '00000000-0000-4000-a000-0000000000f4',
} as const;

type Settings = Record<string, unknown>;
export const DEFAULT_AI_SETTINGS: Settings = {
  default_model: null,
  auto_enabled: true,
  route_fast: MODEL.test,
  route_reasoning: MODEL.test,
  route_creative: MODEL.test,
  reasoning_keywords: ['analyse', 'analyze', 'strategy', 'compare', 'why'],
  creative_keywords: ['slogan', 'campaign', 'tagline', 'story'],
  long_prompt_chars: 600,
  dictation_enabled: true,
  voice_mode_enabled: true,
  stt_provider: 'dazuvo',
  stt_model: 'mock-whisper',
  tts_provider: 'dazuvo',
  tts_model: 'mock-tts',
  tts_voices: ['ember', 'slate'],
};

/**
 * Puts the model registry in a known state: the test echo model, three mock
 * models on DAZUVO's model server, and one that is enabled but whose
 * connection doesn't exist (so it shows as unavailable). Auto sends every
 * kind of request to the test model unless a spec overrides the routes.
 */
export async function seedAi(settings: Settings = {}, opts: { enabled?: Partial<Record<keyof typeof MODEL, boolean>> } = {}) {
  const on = { test: true, fast: true, reasoning: true, creative: true, offline: true, ...opts.enabled };
  const rows = [
    { id: MODEL.test, provider: 'test', model_id: 'test-echo', slug: 'test-echo', display_name: 'Test echo', description: 'Echoes your message. Development only; not AI.', intended_use: 'Browser tests', category: 'fast', capabilities: { attachments: true, webSearch: true }, sort: 0 },
    { id: MODEL.fast, provider: 'dazuvo', model_id: 'mock-fast', slug: 'mock-fast', display_name: 'Mock Fast', description: 'Mock model server, fast tier.', intended_use: 'Quick questions', category: 'fast', capabilities: { attachments: false, webSearch: false }, context_window: 32000, input_cost_per_mtok: 0.5, output_cost_per_mtok: 1.5, sort: 10 },
    { id: MODEL.reasoning, provider: 'dazuvo', model_id: 'mock-reasoning', slug: 'mock-reasoning', display_name: 'Mock Reasoning', description: 'Mock model server, reasoning tier.', intended_use: 'Analysis', category: 'reasoning', capabilities: { attachments: true, webSearch: false }, context_window: 128000, sort: 20 },
    { id: MODEL.creative, provider: 'dazuvo', model_id: 'mock-creative', slug: 'mock-creative', display_name: 'Mock Creative', description: 'Mock model server, creative tier.', intended_use: 'Copy and ideas', category: 'creative', capabilities: { attachments: false, webSearch: false }, sort: 30 },
    { id: MODEL.offline, provider: 'nowhere', model_id: 'offline-1', slug: 'offline-1', display_name: 'Offline Model', description: 'Its connection is not configured.', intended_use: 'Unavailable on purpose', category: 'reasoning', capabilities: {}, sort: 40 },
  ].map((r) => ({ context_window: null, input_cost_per_mtok: null, output_cost_per_mtok: null, ...r, enabled: on[(Object.keys(MODEL) as (keyof typeof MODEL)[]).find((k) => MODEL[k] === r.id)!] }));
  // Models added by earlier tests go, so every spec sees the same registry.
  await service.from('ai_models').delete().not('id', 'in', `(${Object.values(MODEL).join(',')})`);
  const { error } = await service.from('ai_models').upsert(rows);
  if (error) throw error;
  const { error: e2 } = await service.from('ai_settings').update({ ...DEFAULT_AI_SETTINGS, ...settings }).eq('id', true);
  if (e2) throw e2;
}

/**
 * Replaces the microphone with a generated tone whose loudness the test
 * controls (window.__mic.speak() / .silence()), so recording, the waveform and
 * pause detection can be tested without hardware. `deny` simulates a refused
 * permission; `unsupported` removes recording support.
 */
export async function fakeMicrophone(page: Page, mode: 'ok' | 'deny' | 'unsupported' = 'ok') {
  await page.addInitScript((m) => {
    if (m === 'unsupported') {
      Object.defineProperty(window, 'MediaRecorder', { value: undefined, configurable: true });
      return;
    }
    const md = navigator.mediaDevices ?? ({} as MediaDevices);
    if (!navigator.mediaDevices) Object.defineProperty(navigator, 'mediaDevices', { value: md, configurable: true });
    md.getUserMedia = async () => {
      if (m === 'deny') throw new DOMException('Permission denied', 'NotAllowedError');
      const ctx = new AudioContext();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.frequency.value = 220;
      osc.connect(gain);
      const dest = ctx.createMediaStreamDestination();
      gain.connect(dest);
      osc.start();
      const w = window as unknown as { __mic: unknown; __streams?: MediaStream[] };
      (w.__streams ??= []).push(dest.stream);
      w.__mic = {
        speak: () => gain.gain.setValueAtTime(0.9, ctx.currentTime),
        silence: () => gain.gain.setValueAtTime(0, ctx.currentTime),
      };
      return dest.stream;
    };
  }, mode);
}
