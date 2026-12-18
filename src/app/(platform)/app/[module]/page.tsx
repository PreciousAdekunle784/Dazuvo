import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { requireWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { BRAIN_SECTION_HREF, MODULES } from '@/features/workspace/modules';
import { EmptyState, PageHead, StatusPill } from '@/ui/Feedback';
import { IconArrowRight, IconPlus } from '@/ui/Icons';
import { shortDate } from '@/lib/format';

/**
 * Foundation page for a module planned after Phase One. It says plainly that
 * the module isn't available, shows which Business Brain inputs it will rely
 * on (live completeness for this workspace), and links to real work that can
 * be done today. No mock interface.
 */
export async function generateMetadata({ params }: { params: Promise<{ module: string }> }): Promise<Metadata> {
  const { module } = await params;
  return { title: MODULES[module]?.label ?? 'Not found' };
}

export default async function ModulePage({ params }: { params: Promise<{ module: string }> }) {
  const { module } = await params;
  const spec = Object.hasOwn(MODULES, module) ? MODULES[module] : undefined;
  if (!spec) notFound();

  const { supabase, workspace } = await requireWorkspace();
  const [context, projects] = await Promise.all([
    getBusinessContext(supabase, workspace.id),
    supabase.from('projects').select('id, name, status, due_on').eq('workspace_id', workspace.id).eq('module', spec.key).neq('status', 'archived').order('updated_at', { ascending: false }).limit(8),
  ]);
  const inputs = context.completeness.sections.filter((s) => spec.uses.includes(s.key));
  const ready = inputs.reduce((n, s) => n + s.done, 0);
  const total = inputs.reduce((n, s) => n + s.total, 0);

  return (
    <>
      <PageHead
        eyebrow="Not available yet"
        title={spec.label}
        actions={
          <a className="btn btn--secondary" href={`/app/projects?new=1&module=${spec.key}`}>
            <IconPlus /> Plan {spec.label} work as a project
          </a>
        }
      >
        {spec.purpose}
      </PageHead>

      <div className="cols">
        <div className="stack-lg">
          <section className="section" aria-labelledby="planned">
            <div className="section__head">
              <h2 className="eyebrow" id="planned">
                Planned for a later phase
              </h2>
              <span className="pill pill--plain">Not built</span>
            </div>
            <p className="muted">This module isn’t part of Phase One. Nothing here runs yet. When it ships, it will:</p>
            <ul className="ledger ledger--wrap" role="list">
              {spec.willDo.map((w) => (
                <li key={w}>
                  <div className="ledger__main">
                    <span className="ledger__title">{w}</span>
                  </div>
                </li>
              ))}
            </ul>
          </section>

          <section className="section" aria-labelledby="today">
            <div className="section__head">
              <h2 className="eyebrow" id="today">
                What you can do today
              </h2>
            </div>
            <p>{spec.todayYouCan}</p>
          </section>

          <section className="section" aria-labelledby="related">
            <div className="section__head">
              <h2 className="eyebrow" id="related">
                {spec.label} projects
              </h2>
              <span className="mono">{projects.data?.length ?? 0}</span>
            </div>
            {projects.data && projects.data.length > 0 ? (
              <ul className="ledger" role="list">
                {projects.data.map((p) => (
                  <li key={p.id}>
                    <div className="ledger__main">
                      <a className="ledger__title" href={`/app/projects/${p.id}`}>
                        {p.name}
                      </a>
                      {p.due_on && <span className="ledger__meta">Due {shortDate(p.due_on)}</span>}
                    </div>
                    <StatusPill status={p.status} />
                  </li>
                ))}
              </ul>
            ) : (
              <EmptyState title={`No projects in ${spec.label} yet`}>
                Projects you file under this area appear here, so the work is in place when the module arrives.
              </EmptyState>
            )}
          </section>
        </div>

        <aside className="stack-lg" aria-labelledby="inputs">
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow" id="inputs">
                Business Brain inputs
              </h2>
              <span className="mono">
                {ready}/{total}
              </span>
            </div>
            <p className="small muted">{spec.label} will read these sections of your Business Brain. The more they hold, the better grounded its work will be.</p>
            <ul className="brainmeter" role="list">
              {inputs.map((s) => (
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
            <a className="btn btn--secondary btn--sm" href={BRAIN_SECTION_HREF[inputs.find((s) => s.done < s.total)?.key ?? spec.uses[0]!]} style={{ justifySelf: 'start' }}>
              Fill in the Business Brain <IconArrowRight />
            </a>
          </section>
        </aside>
      </div>
    </>
  );
}
