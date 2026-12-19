import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { Notice, PageHead } from '@/ui/Feedback';
import { ConfirmButton } from '@/ui/ConfirmButton';
import { AiPrefsForm, CreateWorkspaceForm, EmailForm, PasswordForm, ProfileForm, RenameWorkspaceForm } from '@/features/settings/Forms';
import { signOutEverywhereAction } from '@/features/settings/actions';
import { shortDate } from '@/lib/format';
import { loadCatalog } from '@/server/ai/provider';
import { ApiKeyList, CreateApiKeyForm, type KeyRow } from '@/features/settings/ApiKeyForms';
import { apiKeyPepper } from '@/server/env';
import { displayKey } from '@/server/gateway/keys';
import { siteUrl } from '@/lib/site';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database } from '@/lib/database.types';
import { monthEnd } from '@/server/ai/pricing';

export const metadata: Metadata = { title: 'Settings' };

const TABS = [
  { key: 'account', label: 'Account' },
  { key: 'security', label: 'Security' },
  { key: 'ai', label: 'AI & voice' },
  { key: 'workspace', label: 'Workspace' },
  { key: 'api', label: 'API keys' },
  { key: 'usage', label: 'Plan & usage' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const SOURCE_LABEL: Record<string, string> = { dashboard: 'Dashboard', api: 'API' };
const num = (n: number) => n.toLocaleString('en-US');

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile, workspace, role, workspaces } = await requireWorkspace();
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : sp.tab === 'workspaces' ? 'workspace' : 'account';
  const manage = canManageWorkspace(role);
  const ai = tab === 'ai' ? await loadCatalog(supabase, profile) : null;
  const api = tab === 'api' && manage ? await loadKeys(supabase, workspace.id) : null;
  const usage = tab === 'usage' && manage ? await loadUsage(supabase, workspace.id) : null;
  const plan = tab === 'usage' ? await loadPlan(supabase, workspace.id) : null;

  return (
    <>
      <PageHead eyebrow="Management" title="Settings">
        Your account, sign-in security, AI and voice preferences, and the {workspace.name} workspace.
      </PageHead>

      <nav className="tabs" aria-label="Settings sections" style={{ marginBottom: 32 }}>
        {TABS.map((t) => (
          <a key={t.key} href={`/app/settings?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined}>
            {t.label}
          </a>
        ))}
      </nav>

      <div className="cols">
        <div className="stack-lg">
          {sp.email === 'updated' && <Notice tone="success">Your email address is now {profile.email}.</Notice>}
          {sp.email === 'partial' && <Notice>One address confirmed. Open the link we sent to the other address to finish the change.</Notice>}
          {sp.email === 'link' && <Notice tone="error">That confirmation link has expired or was already used. Start the change again.</Notice>}

          {tab === 'account' && (
            <>
              <section className="section" aria-labelledby="profile">
                <div className="section__head">
                  <h2 className="eyebrow" id="profile">
                    Profile
                  </h2>
                </div>
                <ProfileForm fullName={profile.full_name} role={profile.professional_role} />
              </section>
              <section className="section" aria-labelledby="email">
                <div className="section__head">
                  <h2 className="eyebrow" id="email">
                    Email address
                  </h2>
                </div>
                <EmailForm email={profile.email} />
              </section>
            </>
          )}

          {tab === 'security' && (
            <>
              <section className="section" aria-labelledby="password">
                <div className="section__head">
                  <h2 className="eyebrow" id="password">
                    Password
                  </h2>
                </div>
                <PasswordForm />
              </section>
              <section className="section" aria-labelledby="sessions">
                <div className="section__head">
                  <h2 className="eyebrow" id="sessions">
                    Sessions
                  </h2>
                </div>
                <p className="muted">Sign out on every device and browser, including this one. Use this if you’ve lost a device or signed in somewhere shared.</p>
                <form action={signOutEverywhereAction}>
                  <ConfirmButton className="btn btn--secondary" message="Sign out on every device, including this one?">
                    Sign out everywhere
                  </ConfirmButton>
                </form>
              </section>
            </>
          )}

          {tab === 'ai' && ai && (
            <section className="section" aria-labelledby="ai-prefs">
              <div className="section__head">
                <h2 className="eyebrow" id="ai-prefs">
                  AI &amp; voice
                </h2>
              </div>
              {!ai.connected && <p className="muted">DAZUVO’s AI isn’t connected yet, so there are no models or voice features to set up. You can still choose how the interface moves.</p>}
              {ai.connected && !ai.voice.dictation && <p className="muted">Dictation and voice mode aren’t switched on for this platform yet.</p>}
              <AiPrefsForm catalog={ai} motion={profile.motion === 'reduce' ? 'reduce' : 'system'} />
            </section>
          )}

          {tab === 'workspace' && (
            <>
              <section className="section" aria-labelledby="ws">
                <div className="section__head">
                  <h2 className="eyebrow" id="ws">
                    {workspace.name}
                  </h2>
                  <span className="mono">{ROLE_LABEL[role]}</span>
                </div>
                {manage ? (
                  <RenameWorkspaceForm name={workspace.name} />
                ) : (
                  <p className="muted">Only owners and admins can change workspace settings.</p>
                )}
                <dl className="facts">
                  <div>
                    <dt>Created</dt>
                    <dd>{shortDate(workspace.created_at)}</dd>
                  </div>
                  <div>
                    <dt>Access</dt>
                    <dd>Early access. Billing isn’t part of this phase.</dd>
                  </div>
                </dl>
              </section>
              <section className="section" aria-labelledby="all-ws">
                <div className="section__head">
                  <h2 className="eyebrow" id="all-ws">
                    Your workspaces
                  </h2>
                  <span className="mono">{workspaces.length}</span>
                </div>
                <ul className="ledger" role="list">
                  {workspaces.map((w) => (
                    <li key={w.id}>
                      <div className="ledger__main">
                        <span className="ledger__title">{w.name}</span>
                        <span className="ledger__meta">{ROLE_LABEL[w.role]}</span>
                      </div>
                      {w.id === workspace.id && <span className="pill pill--active">Current</span>}
                    </li>
                  ))}
                </ul>
                <CreateWorkspaceForm />
              </section>
            </>
          )}

          {tab === 'api' && (
            <>
              <section className="section" aria-labelledby="api-keys">
                <div className="section__head">
                  <h2 className="eyebrow" id="api-keys">
                    API keys
                  </h2>
                  {api && <span className="mono">{api.keys.filter((k) => k.status === 'active' || k.status === 'expiring').length} active</span>}
                </div>
                {!manage && <p className="muted">Only workspace owners and admins can see and manage the {workspace.name} workspace’s API keys.</p>}
                {manage && !apiKeyPepper() && <p className="muted">DAZUVO’s developer API isn’t switched on for this platform yet, so keys can’t be created.</p>}
                {api && (
                  <>
                    <p className="muted">
                      Keys let your own software call DAZUVO. Each key belongs to the {workspace.name} workspace, and every request it makes is counted against it. Treat a key like a password.
                    </p>
                    <ApiKeyList keys={api.keys} />
                  </>
                )}
              </section>
              {api && apiKeyPepper() && (
                <section className="section" aria-labelledby="new-key">
                  <div className="section__head">
                    <h2 className="eyebrow" id="new-key">
                      New key
                    </h2>
                  </div>
                  <CreateApiKeyForm models={api.models} />
                </section>
              )}
            </>
          )}

          {tab === 'usage' && plan && (
            <section className="section" aria-labelledby="plan">
              <div className="section__head">
                <h2 className="eyebrow" id="plan">
                  Plan
                </h2>
                <span className="mono" data-testid="plan-name">
                  {plan.name}
                </span>
              </div>
              {plan.ends && <p className="small muted">Until {plan.ends}.</p>}
              <dl className="facts">
                <div>
                  <dt>Models</dt>
                  <dd>{plan.models.length ? plan.models.join(', ') : 'None'}</dd>
                </div>
                {plan.locked.length > 0 && (
                  <div>
                    <dt>Not in this plan</dt>
                    <dd>{plan.locked.join(', ')}</dd>
                  </div>
                )}
                <div>
                  <dt>Capabilities</dt>
                  <dd>{plan.features.length ? plan.features.join(', ') : 'None'}</dd>
                </div>
              </dl>
              {plan.usage && plan.usage.hourly.allowance !== null && plan.usage.monthly.allowance !== null && (
                <dl className="facts" aria-label="AI credits">
                  <div>
                    <dt>Your credits this hour</dt>
                    <dd className="mono" data-testid="hourly-credits">
                      {plan.usage.hourly.used.toLocaleString('en-US')} of {plan.usage.hourly.allowance.toLocaleString('en-US')} used
                      {plan.usage.hourly.resets_at ? (
                        <span className="muted">
                          {' '}
                          · resets at <time dateTime={plan.usage.hourly.resets_at}>{plan.usage.hourly.resets_at.slice(11, 16)} UTC</time>
                        </span>
                      ) : (
                        <span className="muted"> · your next request starts the hour</span>
                      )}
                    </dd>
                  </div>
                  <div>
                    <dt>Workspace credits this period</dt>
                    <dd className="mono" data-testid="monthly-credits">
                      {plan.usage.monthly.used.toLocaleString('en-US')} of {plan.usage.monthly.allowance.toLocaleString('en-US')} used
                      <span className="muted"> · renews {shortDate(plan.usage.monthly.period_end)}</span>
                    </dd>
                  </div>
                  {plan.usage.purchased.balance > 0 && (
                    <div>
                      <dt>Added credits</dt>
                      <dd className="mono" data-testid="purchased-credits">
                        {plan.usage.purchased.balance.toLocaleString('en-US')}
                        {plan.usage.purchased.next_expiry && <span className="muted"> · some expire {shortDate(plan.usage.purchased.next_expiry)}</span>}
                      </dd>
                    </div>
                  )}
                </dl>
              )}
              <p className="small muted">
                Each request costs credits, by the model and how much it reads and writes. Your hourly credits start with your first request and renew 60 minutes later; the workspace’s credits renew each period.
              </p>
              {plan.tier === 'free' && <p className="small muted">Paid plans can’t be bought in DAZUVO yet: payments are being set up.</p>}
            </section>
          )}

          {tab === 'usage' && (
            <section className="section" aria-labelledby="usage">
              <div className="section__head">
                <h2 className="eyebrow" id="usage">
                  AI usage this month
                </h2>
                {usage && <span className="small muted">Resets {usage.resets}</span>}
              </div>
              {!manage && <p className="muted">Only workspace owners and admins can see the {workspace.name} workspace’s AI usage.</p>}
              {usage?.failed && (
                <p className="muted" role="alert">
                  Usage couldn’t be loaded. Reload the page to try again.
                </p>
              )}
              {usage && !usage.failed && (
                <>
                  <dl className="facts">
                    <div>
                      <dt>AI requests</dt>
                      <dd className="mono">
                        {num(usage.counted)}
                        {usage.limit ? ` of ${num(usage.limit)}` : ''}
                      </dd>
                    </div>
                    {usage.errors > 0 && (
                      <div>
                        <dt>Failed (not counted)</dt>
                        <dd className="mono">{num(usage.errors)}</dd>
                      </div>
                    )}
                  </dl>
                  {usage.limit && usage.counted >= usage.limit && <Notice tone="error">This workspace has used its AI requests for this month. They’re available again on {usage.resets}.</Notice>}
                  {usage.spendLimit && <p className="small muted">DAZUVO has also set a monthly usage allowance for this workspace. AI requests pause if it’s reached, until the month resets.</p>}
                  {usage.rows.length === 0 ? (
                    <p className="muted">No AI requests yet this month.</p>
                  ) : (
                    <div className="table-wrap">
                      <table className="table">
                        <thead>
                          <tr>
                            <th scope="col">Model</th>
                            <th scope="col">From</th>
                            <th scope="col">Requests</th>
                            <th scope="col">Volume</th>
                          </tr>
                        </thead>
                        <tbody>
                          {usage.rows.map((r) => (
                            <tr key={`${r.source}:${r.modality}:${r.model}`}>
                              <td>{r.model}</td>
                              <td>{SOURCE_LABEL[r.source] ?? r.source}</td>
                              <td className="mono">{num(Number(r.requests))}</td>
                              <td className="small muted">{volume(r)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <p className="small faint">Counted per request, without content: no messages, files or recordings. Requests through your API keys are included.</p>
                </>
              )}
            </section>
          )}
        </div>
        <aside className="stack-lg">
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Account</h2>
            </div>
            <dl className="facts">
              <div>
                <dt>Signed in as</dt>
                <dd>{profile.email}</dd>
              </div>
              <div>
                <dt>Member since</dt>
                <dd>{shortDate(profile.created_at)}</dd>
              </div>
              {tab === 'api' && (
                <div>
                  <dt>API base URL</dt>
                  <dd className="mono" data-testid="api-base">{`${siteUrl()}/v1`}</dd>
                </div>
              )}
              {profile.terms_accepted_at && (
                <div>
                  <dt>Terms accepted</dt>
                  <dd>{shortDate(profile.terms_accepted_at)}</dd>
                </div>
              )}
            </dl>
          </section>
        </aside>
      </div>
    </>
  );
}

type UsageRow = Database['public']['Functions']['workspace_usage_summary']['Returns'][number];

/** The quantities a row used, leaving out the kinds it didn't use. */
function volume(r: UsageRow) {
  const parts = [
    (Number(r.input_tokens) || Number(r.output_tokens)) && `${num(Number(r.input_tokens))} in · ${num(Number(r.output_tokens))} out tokens`,
    Number(r.images) && `${num(Number(r.images))} image${Number(r.images) === 1 ? '' : 's'}`,
    Number(r.audio_ms) && `${num(Math.round(Number(r.audio_ms) / 1000))} s of audio`,
    Number(r.video_ms) && `${num(Math.round(Number(r.video_ms) / 1000))} s of video`,
    Number(r.characters) && `${num(Number(r.characters))} characters read aloud`,
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '—';
}

/** The workspace's plan and what it includes, as the server decides it. */
async function loadPlan(supabase: SupabaseClient<Database>, workspaceId: string) {
  const [{ data }, { data: models }, { data: features }, { data: usage }] = await Promise.all([
    supabase.rpc('workspace_entitlements', { p_workspace: workspaceId }),
    supabase.from('ai_models').select('id, display_name').eq('enabled', true).order('sort').order('display_name'),
    supabase.from('features').select('key, name').eq('status', 'available').order('sort'),
    supabase.rpc('workspace_usage', { p_workspace: workspaceId }),
  ]);
  const u = usage as {
    hourly: { allowance: number | null; used: number; resets_at: string | null };
    monthly: { allowance: number | null; used: number; period_end: string };
    purchased: { balance: number; next_expiry: string | null; past_hourly: boolean | null };
  } | null;
  const e = data as { plan: { name: string; tier: 'free' | 'paid' }; subscription: { current_period_end: string | null } | null; models: string[]; features: string[] } | null;
  if (!e) return null;
  const inPlan = new Set(e.models);
  return {
    name: e.plan.name,
    tier: e.plan.tier,
    ends: e.subscription?.current_period_end ? shortDate(e.subscription.current_period_end) : null,
    models: (models ?? []).filter((m) => inPlan.has(m.id)).map((m) => m.display_name),
    locked: (models ?? []).filter((m) => !inPlan.has(m.id)).map((m) => m.display_name),
    features: (features ?? []).filter((f) => e.features.includes(f.key)).map((f) => f.name),
    usage: u,
  };
}

/** This month's AI usage, as quantities: costs are DAZUVO's, not the workspace's. */
async function loadUsage(supabase: SupabaseClient<Database>, workspaceId: string) {
  const now = new Date();
  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const [{ data: rows, error }, { data: quota }] = await Promise.all([
    supabase.rpc('workspace_usage_summary', { p_workspace: workspaceId, p_from: from.toISOString(), p_to: new Date(now.getTime() + 60_000).toISOString() }),
    supabase.from('workspace_quotas').select('monthly_requests, monthly_cost_usd').eq('workspace_id', workspaceId).maybeSingle(),
  ]);
  const list = rows ?? [];
  const requests = list.reduce((s, r) => s + Number(r.requests), 0);
  const errors = list.reduce((s, r) => s + Number(r.errors), 0);
  return {
    failed: !!error,
    rows: list,
    counted: requests - errors,
    errors,
    limit: quota?.monthly_requests ?? null,
    spendLimit: quota?.monthly_cost_usd !== null && quota?.monthly_cost_usd !== undefined,
    resets: monthEnd(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', timeZone: 'UTC' }),
  };
}

/** The workspace's keys, as RLS lets an owner or admin see them (never the hash). */
async function loadKeys(supabase: SupabaseClient<Database>, workspaceId: string) {
  const monthStart = new Date();
  monthStart.setUTCDate(1);
  monthStart.setUTCHours(0, 0, 0, 0);
  const [{ data: rows }, { data: models }, { data: usage }] = await Promise.all([
    supabase
      .from('api_keys')
      .select('id, name, lookup, created_at, expires_at, revoked_at, last_used_at, rotated_from, rate_limit_per_minute, monthly_request_quota, api_key_permissions(scope), api_key_models(model_id)')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: false })
      .limit(100),
    supabase.from('ai_models').select('id, display_name, slug, enabled').order('display_name'),
    supabase.from('ai_requests').select('api_key_id').eq('workspace_id', workspaceId).eq('source', 'api').gte('created_at', monthStart.toISOString()).limit(50000),
  ]);
  const counts = new Map<string, number>();
  for (const u of usage ?? []) if (u.api_key_id) counts.set(u.api_key_id, (counts.get(u.api_key_id) ?? 0) + 1);
  const modelName = new Map((models ?? []).map((m) => [m.id, m.slug]));
  const now = Date.now();
  const keys: KeyRow[] = (rows ?? []).map((k) => {
    const expired = k.expires_at && new Date(k.expires_at).getTime() <= now;
    // A key with an expiry inside the next day that a newer key replaced is in its rotation grace period.
    const rotating = !expired && k.expires_at && (rows ?? []).some((o) => o.rotated_from === k.id);
    return {
      id: k.id,
      name: k.name,
      prefix: displayKey(k.lookup),
      scopes: k.api_key_permissions.map((p) => p.scope),
      models: k.api_key_models.map((m) => modelName.get(m.model_id) ?? 'removed model'),
      created: shortDate(k.created_at),
      lastUsed: k.last_used_at ? shortDate(k.last_used_at) : null,
      expires: k.expires_at ? shortDate(k.expires_at) : null,
      status: k.revoked_at ? 'revoked' : expired ? 'expired' : rotating ? 'expiring' : 'active',
      rateLimit: k.rate_limit_per_minute,
      quota: k.monthly_request_quota,
      usedThisMonth: counts.get(k.id) ?? 0,
    };
  });
  return {
    keys,
    models: (models ?? []).filter((m) => m.enabled).map((m) => ({ id: m.id, name: m.display_name, slug: m.slug })),
  };
}
