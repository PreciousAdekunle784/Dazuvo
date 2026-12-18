import type { Metadata } from 'next';
import { requireAdmin } from '@/server/auth/session';
import { PageHead } from '@/ui/Feedback';
import { RegistrationSettingsForm, ReleaseWaitlistForm } from '@/features/admin/RegistrationForms';
import { relativeTime } from '@/lib/format';

export const metadata: Metadata = { title: 'Registration' };

export default async function AdminRegistration() {
  const { supabase } = await requireAdmin();
  const [{ data: settings }, { data: overview }, { data: cohorts }] = await Promise.all([
    supabase.from('registration_settings').select('*, editor:profiles!registration_settings_updated_by_fkey(full_name, email)').eq('id', true).single(),
    supabase.rpc('admin_overview'),
    supabase.from('profiles').select('cohort').eq('account_status', 'waitlisted').limit(2000),
  ]);
  const o = (overview ?? {}) as { waitlisted?: number; active_counted?: number };
  const byCohort = new Map<string, number>();
  for (const c of cohorts ?? []) byCohort.set(c.cohort ?? 'No cohort', (byCohort.get(c.cohort ?? 'No cohort') ?? 0) + 1);
  const editor = settings?.editor as { full_name: string; email: string } | null;

  return (
    <>
      <PageHead eyebrow="Platform admin" title="Registration">
        Who can sign up and how they get access. Changes apply immediately, with no deploy.
      </PageHead>
      <div className="cols">
        <section className="section" aria-labelledby="policy">
          <div className="section__head">
            <h2 className="eyebrow" id="policy">
              Access policy
            </h2>
            {settings && (
              <span className="small faint">
                Updated {relativeTime(settings.updated_at)}
                {editor ? ` by ${editor.full_name || editor.email}` : ''}
              </span>
            )}
          </div>
          {settings && <RegistrationSettingsForm settings={settings} activeCount={o.active_counted ?? 0} />}
        </section>
        <aside className="stack-lg">
          <section className="section" aria-labelledby="waitlist">
            <div className="section__head">
              <h2 className="eyebrow" id="waitlist">
                Waitlist
              </h2>
              <span className="mono">{o.waitlisted ?? 0}</span>
            </div>
            {byCohort.size > 0 && (
              <dl className="facts">
                {[...byCohort.entries()].map(([k, n]) => (
                  <div key={k}>
                    <dt>{k}</dt>
                    <dd>{n}</dd>
                  </div>
                ))}
              </dl>
            )}
            <p className="small muted">Released people get access straight away and an email if email delivery is configured.</p>
            <ReleaseWaitlistForm waiting={o.waitlisted ?? 0} />
          </section>
        </aside>
      </div>
    </>
  );
}
