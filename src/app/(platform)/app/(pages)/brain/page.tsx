import type { Metadata } from 'next';
import { requireWorkspace } from '@/server/auth/session';
import { getBusinessContext } from '@/server/context/businessContext';
import { PageHead } from '@/ui/Feedback';
import { BrandEditor, BusinessEditor, KnowledgeEditor, MarketingEditor, ObjectivesEditor, OfferingsEditor, AudiencesEditor } from '@/features/brain/Editors';
import { Uploader } from '@/features/assets/Uploader';
import { FileLink } from '@/features/assets/FileLink';
import type { SectionKey } from '@/lib/completeness';

export const metadata: Metadata = { title: 'Business Brain' };

const TABS: { key: SectionKey | 'knowledge'; label: string }[] = [
  { key: 'business', label: 'Business' },
  { key: 'offerings', label: 'Products & services' },
  { key: 'audience', label: 'Audience' },
  { key: 'brand', label: 'Brand' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'knowledge', label: 'Knowledge' },
];

const INTRO: Record<string, string> = {
  business: 'The fundamentals: what the business is and why customers choose it.',
  offerings: 'What you sell, with pricing and the value each offering delivers.',
  audience: 'Who you serve. The primary audience is the default for future modules.',
  brand: 'How the brand sounds and looks, and the rules for messaging.',
  marketing: 'Objectives, channels and where your marketing stands today.',
  knowledge: 'Notes, links and documents that don’t fit a field elsewhere.',
};

export default async function BrainPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const tab = (TABS.find((t) => t.key === sp.tab)?.key ?? 'business') as SectionKey | 'knowledge';
  const { supabase, workspace, profile } = await requireWorkspace();
  const setupStep = profile.onboarding_completed_at ? null : Math.min(Math.max(profile.onboarding_step, 1), 5);
  const ctx = await getBusinessContext(supabase, workspace.id);
  const section = ctx.completeness.sections.find((s) => s.key === tab);

  const [{ data: knowledge }, { data: brandAssets }] = await Promise.all([
    tab === 'knowledge'
      ? supabase.from('knowledge_items').select('id, kind, title, body, url, category, asset_id, updated_at').eq('workspace_id', workspace.id).order('updated_at', { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
    tab === 'brand'
      ? supabase.from('assets').select('id, file_name, kind, created_at').eq('workspace_id', workspace.id).eq('status', 'ready').in('kind', ['brand_logo', 'brand_guideline']).order('created_at', { ascending: false })
      : Promise.resolve({ data: [] as never[] }),
  ]);

  const counts: Record<string, number> = {
    offerings: ctx.offerings.length,
    audience: ctx.audiences.length,
    knowledge: ctx.knowledge.length,
  };

  return (
    <>
      <PageHead eyebrow="Workspace context" title="Business Brain">
        The structured context about your business that every DAZUVO module will work from. It’s stored as you enter it; nothing here is generated or inferred.
      </PageHead>

      {setupStep && (
        <p className="setup-line">
          Workspace setup is on step {setupStep} of 5.{' '}
          <a className="link" href={`/onboarding?step=${setupStep}`}>
            Continue setup
          </a>
        </p>
      )}

      <nav className="tabs" aria-label="Business Brain sections" style={{ marginBottom: 32 }}>
        {TABS.map((t) => {
          const s = ctx.completeness.sections.find((x) => x.key === t.key);
          return (
            <a key={t.key} href={`/app/brain?tab=${t.key}`} aria-current={t.key === tab ? 'page' : undefined}>
              {t.label}
              {s ? <span className="count">{s.done}/{s.total}</span> : counts[t.key] ? <span className="count">{counts[t.key]}</span> : null}
            </a>
          );
        })}
      </nav>

      <div className="cols">
        <div className="stack-lg">
          <p className="muted">{INTRO[tab]}</p>
          {tab === 'business' && <BusinessEditor data={ctx.business ?? ({} as never)} />}
          {tab === 'offerings' && <OfferingsEditor items={ctx.offerings} newName={sp.name} startOpen={sp.new === '1'} />}
          {tab === 'audience' && <AudiencesEditor items={ctx.audiences} newName={sp.name} startOpen={sp.new === '1' || ctx.audiences.length === 0} />}
          {tab === 'brand' && (
            <>
              <BrandEditor data={ctx.brand ?? { voice: null, positioning: null, tagline: null, messaging_guidelines: null }} colors={ctx.brand?.colors ?? []} />
              <section className="section" aria-labelledby="brand-files">
                <div className="section__head">
                  <h2 className="eyebrow" id="brand-files">
                    Logos and guidelines
                  </h2>
                </div>
                {(brandAssets?.length ?? 0) > 0 && (
                  <ul className="ledger" role="list">
                    {brandAssets!.map((a) => (
                      <li key={a.id}>
                        <div className="ledger__main">
                          <span className="ledger__title">{a.file_name}</span>
                          <span className="ledger__meta">{a.kind === 'brand_logo' ? 'Logo' : 'Brand guidelines'}</span>
                        </div>
                        <FileLink assetId={a.id} />
                      </li>
                    ))}
                  </ul>
                )}
                <div className="row">
                  <Uploader kind="brand_logo" label="Upload logo" compact />
                  <Uploader kind="brand_guideline" label="Upload guidelines" compact />
                </div>
              </section>
            </>
          )}
          {tab === 'marketing' && (
            <>
              <section className="section" aria-labelledby="objectives">
                <div className="section__head">
                  <h2 className="eyebrow" id="objectives">
                    Objectives
                  </h2>
                </div>
                <ObjectivesEditor items={ctx.marketing?.objectives ?? []} />
              </section>
              <section className="section" aria-labelledby="mkt">
                <div className="section__head">
                  <h2 className="eyebrow" id="mkt">
                    Channels and priorities
                  </h2>
                </div>
                <MarketingEditor data={ctx.marketing ?? { channels: [], challenges: null, current_activities: null, growth_priorities: null }} />
              </section>
            </>
          )}
          {tab === 'knowledge' && (
            <>
              <div className="row">
                <Uploader kind="document" label="Upload documents" knowledge={{ category: 'general' }} multiple />
              </div>
              <KnowledgeEditor
                items={knowledge ?? []}
                startNew={sp.new === 'note' || sp.new === 'link' ? sp.new : undefined}
                newTitle={sp.title}
                newUrl={sp.url}
                fileLink={(id) => <FileLink assetId={id} />}
              />
            </>
          )}
        </div>

        <aside className="stack-lg brain-aside" aria-label="Section status">
          {section ? (
            <section className="section">
              <div className="section__head">
                <h2 className="eyebrow">{section.title}</h2>
                <span className="mono">
                  {section.done}/{section.total}
                </span>
              </div>
              <ul className="checklist" role="list">
                {section.checks.map((c) => (
                  <li key={c.label} data-done={c.done ? '' : undefined}>
                    <span className="checklist__mark" aria-hidden="true" />
                    {c.label}
                    <span className="sr-only">{c.done ? ' — filled in' : ' — missing'}</span>
                  </li>
                ))}
              </ul>
            </section>
          ) : (
            <section className="section">
              <div className="section__head">
                <h2 className="eyebrow">Knowledge</h2>
                <span className="mono">{ctx.knowledge.length}</span>
              </div>
              <p className="small muted">Documents are stored privately in this workspace. Their text isn’t extracted or analysed yet.</p>
            </section>
          )}
          <section className="section">
            <div className="section__head">
              <h2 className="eyebrow">Overall</h2>
              <span className="mono">{ctx.completeness.percent}%</span>
            </div>
            <div className="bar bar--lime" role="progressbar" aria-valuenow={ctx.completeness.percent} aria-valuemin={0} aria-valuemax={100} aria-label="Business Brain completeness">
              <span style={{ width: `${ctx.completeness.percent}%` }} />
            </div>
            <p className="small faint">
              Planned modules (Intelligence, Strategy, Creative Studio and others) will read this context through one service. No AI is connected yet, so nothing here is analysed.
            </p>
          </section>
        </aside>
      </div>
    </>
  );
}
