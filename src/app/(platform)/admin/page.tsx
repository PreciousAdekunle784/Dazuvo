import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { emailConfigured } from '@/server/email/transport';
import { serviceRoleKey } from '@/server/env';
import { emailConfirmationRequired } from '@/server/auth/authSettings';
import { Notice, PageHead } from '@/ui/Feedback';
import { MODE_LABEL, PLATFORM_ACTION } from '@/features/admin/labels';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Overview' };

type Counts = {
  pending_verification: number;
  active: number;
  active_counted: number;
  waitlisted: number;
  suspended: number;
  onboarded: number;
  workspaces: number;
  live_invitations: number;
};

export default async function AdminOverview() {
  const { supabase } = await requireAdmin();
  const [{ data: raw }, { data: settings }, { data: events }] = await Promise.all([
    supabase.rpc('admin_overview'),
    supabase.from('registration_settings').select('*').eq('id', true).maybeSingle(),
    supabase.from('audit_logs').select('id, action, created_at, actor:profiles(full_name, email)').eq('scope', 'platform').order('created_at', { ascending: false }).limit(8),
  ]);
  const c = (raw ?? {}) as Counts;
  const rows: [string, number, string][] = [
    ['Active', c.active ?? 0, '/admin/users?status=active'],
    ['Waitlisted', c.waitlisted ?? 0, '/admin/users?status=waitlisted'],
    ['Awaiting email verification', c.pending_verification ?? 0, '/admin/users?status=pending_verification'],
    ['Suspended', c.suspended ?? 0, '/admin/users?status=suspended'],
    ['Finished onboarding', c.onboarded ?? 0, '/admin/users?onboarding=done'],
    ['Workspaces', c.workspaces ?? 0, '/admin/workspaces'],
    ['Live invitation links', c.live_invitations ?? 0, '/admin/invitations?state=valid'],
  ];
  const emailOk = emailConfigured();
  const secretOk = Boolean(serviceRoleKey());
  const confirmOn = await emailConfirmationRequired();

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Overview">
        Accounts, access policy and invitations across DAZUVO.
      </PageHead>
      <div className="cols">
        <div className="stack-lg">
          {(!emailOk || !secretOk) && (
            <Notice tone="warn" title="Configuration incomplete.">
              {!emailOk && 'App email (SMTP) isn’t configured, so waitlist, access and invitation emails aren’t sent. '}
              {!secretOk && 'The Supabase secret key isn’t set, so suspensions aren’t mirrored in Auth and rate limits fall back to per-instance memory.'}
            </Notice>
          )}
          {!confirmOn && (
            <Notice tone="warn" title="Email confirmation is off.">
              People get access without proving they own their email address, so approved-domain rules can be bypassed
              and password reset only reaches addresses your email setup can deliver to. Turn on “Confirm email” in
              Supabase (Authentication → Sign In / Providers → Email) once email sending is set up.
            </Notice>
          )}
          <section className="section" aria-labelledby="accounts">
            <div className="section__head">
              <h2 className="eyebrow" id="accounts">
                Accounts
              </h2>
            </div>
            <ul className="ledger" role="list">
              {rows.map(([label, n, href]) => (
                <li key={label}>
                  <div className="ledger__main">
                    <a className="ledger__title" href={href}>
                      {label}
                    </a>
                  </div>
                  <span className="mono">{n.toLocaleString('en-GB')}</span>
                </li>
              ))}
            </ul>
          </section>
          <section className="section" aria-labelledby="recent">
            <div className="section__head">
              <h2 className="eyebrow" id="recent">
                Recent platform events
              </h2>
              <a className="link small" href="/admin/audit">
                Full audit log
              </a>
            </div>
            {events && events.length > 0 ? (
              <ul className="ledger" role="list">
                {events.map((e) => {
                  const actor = e.actor as { full_name: string; email: string } | null;
                  return (
                    <li key={e.id}>
                      <div className="ledger__main">
                        <span className="ledger__title">{PLATFORM_ACTION[e.action] ?? e.action}</span>
                        <span className="ledger__meta">{actor ? actor.full_name || actor.email : 'System'}</span>
                      </div>
                      <span className="small faint">{relativeTime(e.created_at)}</span>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="muted">No platform events yet.</p>
            )}
          </section>
        </div>
        <aside className="stack-lg">
          <section className="section" aria-labelledby="policy">
            <div className="section__head">
              <h2 className="eyebrow" id="policy">
                Registration
              </h2>
              <a className="link small" href="/admin/registration">
                Change
              </a>
            </div>
            {settings && (
              <dl className="facts">
                <div>
                  <dt>Mode</dt>
                  <dd>{MODE_LABEL[settings.mode]}</dd>
                </div>
                <div>
                  <dt>Sign-ups</dt>
                  <dd>{settings.registration_enabled ? 'Open' : 'Paused'}</dd>
                </div>
                {settings.mode === 'controlled' && (
                  <>
                    <div>
                      <dt>Capacity</dt>
                      <dd>{settings.capacity === null ? 'No limit' : `${c.active_counted ?? 0} of ${settings.capacity} used`}</dd>
                    </div>
                    <div>
                      <dt>Approved domains</dt>
                      <dd>{settings.allowed_domains.length ? settings.allowed_domains.join(', ') : 'Any'}</dd>
                    </div>
                    <div>
                      <dt>Waitlist</dt>
                      <dd>{settings.waitlist_enabled ? 'On' : 'Off'}</dd>
                    </div>
                  </>
                )}
              </dl>
            )}
          </section>
        </aside>
      </div>
    </>
  );
}
