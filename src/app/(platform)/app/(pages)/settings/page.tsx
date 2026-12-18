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

export const metadata: Metadata = { title: 'Settings' };

const TABS = [
  { key: 'account', label: 'Account' },
  { key: 'security', label: 'Security' },
  { key: 'ai', label: 'AI & voice' },
  { key: 'workspace', label: 'Workspace' },
  { key: 'api', label: 'API keys' },
] as const;
type Tab = (typeof TABS)[number]['key'];

const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', member: 'Member' } as const;

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const { supabase, profile, workspace, role, workspaces } = await requireWorkspace();
  const tab: Tab = TABS.some((t) => t.key === sp.tab) ? (sp.tab as Tab) : sp.tab === 'workspaces' ? 'workspace' : 'account';
  const manage = canManageWorkspace(role);
  const ai = tab === 'ai' ? await loadCatalog(supabase, profile) : null;
  const api = tab === 'api' && manage ? await loadKeys(supabase, workspace.id) : null;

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
