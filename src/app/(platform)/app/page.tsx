import type { Metadata } from 'next';
import { requireWorkspace, canManageWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { BRAIN_SECTION_HREF } from '@/features/workspace/modules';
import { EmptyState, Notice, StatusPill } from '@/ui/Feedback';
import { IconArrowRight, IconPlus } from '@/ui/Icons';
import { describeActivity, firstName, relativeTime, shortDate } from '@/lib/format';
import { formatBytes } from '@/lib/files';

export const metadata: Metadata = { title: 'Overview' };

type Step = { title: string; detail: string; href: string; cta: string };

export default async function OverviewPage({ searchParams }: { searchParams: Promise<{ welcome?: string; joined?: string; created?: string }> }) {
  const sp = await searchParams;
  const { supabase, profile, workspace, role } = await requireWorkspace();
  const ws = workspace.id;

  const [context, projects, activity, members, files] = await Promise.all([
    getBusinessContext(supabase, ws),
    supabase.from('projects').select('id, name, status, module, due_on, updated_at').eq('workspace_id', ws).in('status', ['active', 'planned', 'on_hold']).order('updated_at', { ascending: false }).limit(6),
    supabase.from('audit_logs').select('id, action, created_at, metadata, actor:profiles(full_name, email)').eq('scope', 'workspace').eq('workspace_id', ws).order('created_at', { ascending: false }).limit(10),
    supabase.from('workspace_members').select('user_id', { count: 'exact', head: true }).eq('workspace_id', ws),
    supabase.from('assets').select('id, file_name, size_bytes, created_at, kind').eq('workspace_id', ws).eq('status', 'ready').order('created_at', { ascending: false }).limit(4),
  ]);

  const { completeness } = context;
  const projectCount = projects.data?.length ?? 0;
  const memberCount = members.count ?? 1;

  // What to work on next, derived only from what's missing in this workspace.
  const steps: Step[] = [];
  if (!profile.onboarding_completed_at) {
    const n = Math.min(profile.onboarding_step, 5);
    steps.push({ title: 'Finish setting up your workspace', detail: `You’re on step ${n} of 5. Setup fills in your Business Brain.`, href: `/onboarding?step=${n}`, cta: 'Continue setup' });
  }
  for (const s of [...completeness.sections].sort((a, b) => a.done / a.total - b.done / b.total)) {
    if (steps.length >= 4) break;
    const missing = s.checks.find((c) => !c.done);
    if (missing) steps.push({ title: `Business Brain · ${s.title}`, detail: `Missing: ${missing.label.toLowerCase()}. ${s.done} of ${s.total} filled in.`, href: BRAIN_SECTION_HREF[s.key], cta: 'Add it' });
  }
  if (projectCount === 0) steps.push({ title: 'Plan your first project', detail: 'Projects hold the work, files and owners for a piece of marketing.', href: '/app/projects?new=1', cta: 'Create project' });
  if (memberCount === 1 && canManageWorkspace(role)) steps.push({ title: 'Invite your team', detail: 'Everyone in the workspace shares the same Business Brain.', href: '/app/team?invite=1', cta: 'Invite' });

  const hour = new Date().getUTCHours();
  const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';

  return (
    <div className="overview">
      <header className="overview__head">
        <p className="eyebrow">
          {workspace.name} · {new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' })}
        </p>
        <h1 className="display-1">
          {greeting}, {firstName(profile.full_name)}.
        </h1>
        <p className="muted overview__lede">
          {steps.length > 0
            ? `${steps.length === 1 ? 'One thing' : `${steps.length} things`} would make this workspace more useful. Start with the first.`
            : 'Your workspace is set up. Pick up a project or add to the Business Brain.'}
        </p>
      </header>

      {(sp.welcome || sp.joined || sp.created) && (
        <div style={{ marginBottom: 32 }}>
          {sp.welcome && (
            <Notice tone="success" title="Setup complete.">
              Your Business Brain now holds what you shared. You can refine any of it from the Business Brain page.
            </Notice>
          )}
          {sp.joined && (
            <Notice tone="success" title={`You’ve joined ${workspace.name}.`}>
              You share its Business Brain, projects and files with the rest of the team.
            </Notice>
          )}
          {sp.created && (
            <Notice tone="success" title={`${workspace.name} is ready.`}>
              It starts with an empty Business Brain. Fill it in to give future work its context.
            </Notice>
          )}
        </div>
      )}

      <div className="cols">
        <div className="stack-lg">
          <section className="section" aria-labelledby="next-title">
            <div className="section__head">
              <h2 className="eyebrow" id="next-title">
                Next up
              </h2>
              <span className="faint small">Based on what’s missing</span>
            </div>
            {steps.length === 0 ? (
              <EmptyState title="Nothing outstanding">Everything DAZUVO checks for is in place.</EmptyState>
            ) : (
              <ol className="next" role="list">
                {steps.map((s, i) => (
                  <li key={s.title} className="next__item" data-first={i === 0 ? '' : undefined}>
                    <span className="next__n" aria-hidden="true">
                      {String(i + 1).padStart(2, '0')}
                    </span>
                    <div className="next__body">
                      <p className="next__title">{s.title}</p>
                      <p className="next__detail">{s.detail}</p>
                    </div>
                    <a className={i === 0 ? 'btn btn--primary btn--sm' : 'btn btn--secondary btn--sm'} href={s.href}>
                      {s.cta}
                    </a>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="section" aria-labelledby="projects-title">
            <div className="section__head">
              <h2 className="eyebrow" id="projects-title">
                Active projects
              </h2>
              <a className="link small" href="/app/projects">
                All projects
              </a>
            </div>
            {projectCount === 0 ? (
              <EmptyState
                title="No projects yet"
                action={
                  <a className="btn btn--secondary btn--sm" href="/app/projects?new=1">
                    <IconPlus /> New project
                  </a>
                }
              >
                Create a project for a launch, a campaign or any piece of marketing work you want to track.
              </EmptyState>
            ) : (
              <ul className="ledger" role="list">
                {projects.data!.map((p) => (
                  <li key={p.id}>
                    <div className="ledger__main">
                      <a className="ledger__title" href={`/app/projects/${p.id}`}>
                        {p.name}
                      </a>
                      <span className="ledger__meta">
                        Updated {relativeTime(p.updated_at)}
                        {p.due_on ? ` · Due ${shortDate(p.due_on)}` : ''}
                      </span>
                    </div>
                    <StatusPill status={p.status} />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="activity-title">
            <div className="section__head">
              <h2 className="eyebrow" id="activity-title">
                Recent activity
              </h2>
            </div>
            {(activity.data?.length ?? 0) === 0 ? (
              <EmptyState title="No activity yet">Changes you and your team make in this workspace will appear here.</EmptyState>
            ) : (
              <ul className="ledger activity" role="list">
                {activity.data!.map((a) => {
                  const actor = a.actor as { full_name: string; email: string } | null;
                  const label = (a.metadata as { label?: string } | null)?.label;
                  return (
                    <li key={a.id}>
                      <p className="ledger__main">
                        <strong>{actor ? firstName(actor.full_name, actor.email) : 'Someone'}</strong> {describeActivity(a.action, label)}
                      </p>
                      <time className="ledger__meta" dateTime={a.created_at}>
                        {relativeTime(a.created_at)}
                      </time>
                    </li>
                  );
                })}
              </ul>
            )}
          </section>
        </div>

        <aside className="stack-lg" aria-label="Workspace status">
          <section className="section" aria-labelledby="brain-title">
            <div className="section__head">
              <h2 className="eyebrow" id="brain-title">
                Business Brain
              </h2>
              <span className="mono">{completeness.percent}%</span>
            </div>
            <ul className="brainmeter" role="list">
              {completeness.sections.map((s) => (
                <li key={s.key}>
                  <a href={BRAIN_SECTION_HREF[s.key]} className="brainmeter__row">
                    <span className="brainmeter__name">{s.title}</span>
                    <span className="ticks" aria-hidden="true">
                      {Array.from({ length: s.total }, (_, i) => (
                        <i key={i} data-on={i < s.done ? '' : undefined} data-full={s.done === s.total ? '' : undefined} />
                      ))}
                    </span>
                    <span className="brainmeter__count">
                      {s.done}/{s.total}
                      <span className="sr-only"> filled in</span>
                    </span>
                  </a>
                </li>
              ))}
            </ul>
            <p className="small faint">Counts which fields are filled in. It doesn’t judge the content.</p>
            <a className="btn btn--secondary btn--sm" href="/app/brain" style={{ justifySelf: 'start' }}>
              Open Business Brain <IconArrowRight />
            </a>
          </section>

          <section className="section" aria-labelledby="files-title">
            <div className="section__head">
              <h2 className="eyebrow" id="files-title">
                Recent files
              </h2>
              <a className="link small" href="/app/assets">
                Assets
              </a>
            </div>
            {(files.data?.length ?? 0) === 0 ? (
              <p className="small muted">No files yet. Logos, guidelines and documents you upload appear here.</p>
            ) : (
              <ul className="ledger" role="list">
                {files.data!.map((f) => (
                  <li key={f.id}>
                    <div className="ledger__main">
                      <a className="ledger__title" href={`/app/assets#f-${f.id}`}>
                        {f.file_name}
                      </a>
                      <span className="ledger__meta">
                        {formatBytes(f.size_bytes)} · {relativeTime(f.created_at)}
                      </span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="section" aria-labelledby="team-title">
            <div className="section__head">
              <h2 className="eyebrow" id="team-title">
                Team
              </h2>
              <a className="link small" href="/app/team">
                Manage
              </a>
            </div>
            <p className="small muted">
              {memberCount === 1 ? 'Just you so far.' : `${memberCount} people in this workspace.`} You’re {role === 'owner' ? 'the owner' : `a${role === 'admin' ? 'n admin' : ' member'}`}.
            </p>
          </section>
        </aside>
      </div>
    </div>
  );
}
