import { readFileSync, existsSync } from 'node:fs';
import { createHmac, randomBytes } from 'node:crypto';
import { expect, type APIRequestContext, type Page } from '@playwright/test';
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
/** The mock model servers' roots (see playwright.config.ts). */
export const MOCK_SERVERS = ['http://127.0.0.1:4010', 'http://127.0.0.1:4012'] as const;
const MOCK_KEY = 'test-key';

/** Sets what a mock server reports at /health and /metrics, and whether its replies stall. */
export async function mockState(root: string, state: { healthy?: boolean; running?: number; waiting?: number; kv?: number; stallMs?: number; quietMs?: number; thinkMs?: number }) {
  const res = await fetch(`${root}/__mock/state`, { method: 'POST', headers: { authorization: `Bearer ${MOCK_KEY}`, 'content-type': 'application/json' }, body: JSON.stringify(state) });
  if (!res.ok) throw new Error(`mock state: ${res.status}`);
  return (await res.json()) as { runpodModelCalls: number };
}
async function resetMock(root: string) {
  await fetch(`${root}/__mock/reset`, { method: 'POST', headers: { authorization: `Bearer ${MOCK_KEY}` } }).catch(() => {});
}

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
  routing_strategy: 'self_hosted_first',
  deployment_failover: true,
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
    { id: MODEL.fast, provider: 'dazuvo', model_id: 'mock-fast', slug: 'mock-fast', display_name: 'Mock Fast', description: 'Mock model server, fast tier.', intended_use: 'Quick questions', category: 'fast', capabilities: { attachments: false, webSearch: false }, context_window: 32000, sort: 10 },
    { id: MODEL.reasoning, provider: 'dazuvo', model_id: 'mock-reasoning', slug: 'mock-reasoning', display_name: 'Mock Reasoning', description: 'Mock model server, reasoning tier.', intended_use: 'Analysis', category: 'reasoning', capabilities: { attachments: true, webSearch: false }, context_window: 128000, sort: 20 },
    { id: MODEL.creative, provider: 'dazuvo', model_id: 'mock-creative', slug: 'mock-creative', display_name: 'Mock Creative', description: 'Mock model server, creative tier.', intended_use: 'Copy and ideas', category: 'creative', capabilities: { attachments: false, webSearch: false }, sort: 30 },
    { id: MODEL.offline, provider: 'nowhere', model_id: 'offline-1', slug: 'offline-1', display_name: 'Offline Model', description: 'Its connection is not configured.', intended_use: 'Unavailable on purpose', category: 'reasoning', capabilities: {}, sort: 40 },
  ].map((r) => ({ context_window: null, routing_strategy: null, modality: 'text', ...r, enabled: on[(Object.keys(MODEL) as (keyof typeof MODEL)[]).find((k) => MODEL[k] === r.id)!] }));
  // Providers registered by earlier tests go (with their deployments and health); the built-in one is reset.
  await service.from('model_routes').delete().not('id', 'is', null);
  await service.from('ai_providers').delete().eq('builtin', false);
  await service.from('ai_providers').update({ enabled: true, adapter: 'openai_compatible', timeout_ms: 60_000, start_timeout_ms: 20_000 }).eq('id', 'dazuvo');
  await service.from('inference_servers').delete().eq('provider_id', 'dazuvo');
  await service.from('inference_slots').delete().not('id', 'is', null);
  await service.from('provider_health').delete().eq('provider_id', 'dazuvo');
  // The mock servers report a quiet, healthy server again.
  await Promise.all(MOCK_SERVERS.map((url) => resetMock(url)));
  // Models added by earlier tests go, so every spec sees the same registry.
  await service.from('ai_models').delete().not('id', 'in', `(${Object.values(MODEL).join(',')})`);
  const { error } = await service.from('ai_models').upsert(rows);
  if (error) throw error;
  const { error: e2 } = await service.from('ai_settings').update({ ...DEFAULT_AI_SETTINGS, ...settings }).eq('id', true);
  if (e2) throw e2;
  await resetPlans();
}

/**
 * Plans back to the seeded state: Free (the default) and Paid, each including
 * every model and every capability that exists, no subscriptions, no price,
 * and allowances no test reaches unless it lowers them.
 */
export async function resetPlans() {
  await service.from('workspace_subscriptions').delete().not('id', 'is', null);
  await service.from('subscription_plans').update({ is_default: true, active: true }).eq('key', 'free');
  await service.from('subscription_plans').delete().not('key', 'in', '(free,paid)');
  await service.from('subscription_plans').update({ active: true, price_amount: null, currency: null, billing_interval: null }).eq('key', 'paid');
  await service.from('billing_settings').update({ past_due_grace_days: 3 }).eq('id', true);
  const [{ data: plans }, { data: models }, { data: features }] = await Promise.all([
    service.from('subscription_plans').select('id, tier'),
    service.from('ai_models').select('id'),
    service.from('features').select('key, status'),
  ]);
  const pm = plans!.flatMap((p) => models!.map((m) => ({ plan_id: p.id, model_id: m.id })));
  const pf = plans!.flatMap((p) => features!.filter((f) => f.status === 'available' || p.tier === 'paid').map((f) => ({ plan_id: p.id, feature_key: f.key })));
  const { error } = await service.from('plan_model_entitlements').upsert(pm, { ignoreDuplicates: true });
  if (error) throw error;
  const { error: e2 } = await service.from('plan_feature_entitlements').upsert(pf, { ignoreDuplicates: true });
  if (e2) throw e2;
  // Allowances too large to reach, so only the credit specs meet a limit; the installed default weights.
  const { error: e3 } = await service.from('usage_policies').update(GENEROUS_POLICY).in('plan_id', plans!.map((p) => p.id));
  if (e3) throw e3;
  await service.from('model_usage_weights').delete().not('model_id', 'is', null);
  const { error: e4 } = await service.from('model_usage_weights').update(DEFAULT_WEIGHTS).is('model_id', null);
  if (e4) throw e4;
}

export const GENEROUS_POLICY = { hourly_credits: 10_000_000, monthly_credits: 1_000_000_000, purchased_past_hourly: false, consumption_order: ['included', 'purchased'] };
export const DEFAULT_WEIGHTS = { per_1k_input: 1, per_1k_output: 4, per_image: 20, per_audio_minute: 5, per_1k_characters: 2, per_video_second: 10, minimum: 1 };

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

// ─────────────────────────── Developer API ───────────────────────────
// Must match DAZUVO_API_KEY_PEPPER in playwright.config.ts.
export const API_PEPPER = 'e2e-only-pepper-0123456789abcdef0123456789';

/** A workspace with an owner, made without the browser. */
export async function apiWorkspace(tag: string) {
  const userId = await createUser(uniqueEmail(tag));
  const { data: ws, error } = await service.from('workspaces').insert({ name: `${tag} Co`, slug: `${tag}-${randomBytes(4).toString('hex')}`, created_by: userId }).select('id').single();
  if (error) throw error;
  await service.from('workspace_members').insert({ workspace_id: ws.id, user_id: userId, role: 'owner' });
  return { userId, workspaceId: ws.id as string };
}

export type KeyOpts = { scopes?: string[]; models?: string[]; rate?: number; quota?: number | null; expiresAt?: string | null };

/** Creates a key directly, as the create_api_key function would, and returns the secret. */
export async function makeApiKey(ws: { userId: string; workspaceId: string }, opts: KeyOpts = {}) {
  const lookup = randomBytes(6).toString('hex');
  const key = `dzv_${lookup}_${randomBytes(20).toString('hex')}`;
  const { data, error } = await service
    .from('api_keys')
    .insert({
      workspace_id: ws.workspaceId,
      name: 'Test key',
      lookup,
      key_hash: createHmac('sha256', API_PEPPER).update(key).digest('hex'),
      created_by: ws.userId,
      rate_limit_per_minute: opts.rate ?? 60,
      monthly_request_quota: opts.quota ?? null,
      expires_at: opts.expiresAt ?? null,
    })
    .select('id')
    .single();
  if (error) throw error;
  await service.from('api_key_permissions').insert((opts.scopes ?? ['models:read', 'chat']).map((scope) => ({ key_id: data.id, scope })));
  if (opts.models?.length) await service.from('api_key_models').insert(opts.models.map((model_id) => ({ key_id: data.id, model_id })));
  return { key, id: data.id as string };
}

export const apiAuth = (key: string) => ({ Authorization: `Bearer ${key}` });
export const chatBody = (model: string, text = 'Hello from the API test') => ({ model, messages: [{ role: 'system', content: 'Be brief.' }, { role: 'user', content: text }] });

export async function apiChat(request: APIRequestContext, key: string, body: unknown, headers: Record<string, string> = {}) {
  return request.post('/v1/chat/completions', { headers: { ...apiAuth(key), ...headers }, data: body });
}

