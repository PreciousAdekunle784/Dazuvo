import type { Metadata } from 'next';
import { requireActiveUser, canManageWorkspace } from '@/server/auth/session';
import { currentWorkspace } from '@/server/workspace';
import { StepForm, type StepData } from '@/features/onboarding/StepForm';
import { SignOutButton } from '@/features/auth/SignOutButton';

export const metadata: Metadata = { title: 'Set up your workspace' };

const STEPS = [
  { title: 'About you', intro: 'Tell us who you are and name the workspace your team will share.' },
  { title: 'Your business', intro: 'The basics of what you sell and to whom. Everything here is optional and editable later.' },
  { title: 'Your audience', intro: 'Who you’re trying to reach. This becomes the primary audience in your Business Brain.' },
  { title: 'Your marketing', intro: 'Where you are today and what you want to achieve.' },
  { title: 'Your brand', intro: 'How you sound and look. Add as much or as little as you have.' },
];

export default async function OnboardingPage({ searchParams }: { searchParams: Promise<{ step?: string }> }) {
  const session = await requireActiveUser('/onboarding');
  const { supabase, profile } = session;
  const current = await currentWorkspace(session);
  const requested = Number((await searchParams).step ?? profile.onboarding_step);
  let step = Number.isInteger(requested) && requested >= 1 && requested <= 5 ? requested : Math.min(profile.onboarding_step, 5);
  if (!current) step = 1;

  const ws = current?.workspace.id;
  const [biz, offerings, audience, marketing, objectives, brand, colors, assets] = ws
    ? await Promise.all([
        supabase.from('business_profiles').select('*').eq('workspace_id', ws).maybeSingle(),
        supabase.from('offerings').select('id, name').eq('workspace_id', ws).order('position'),
        supabase.from('audience_segments').select('*').eq('workspace_id', ws).eq('is_primary', true).maybeSingle(),
        supabase.from('marketing_profiles').select('*').eq('workspace_id', ws).maybeSingle(),
        supabase.from('marketing_objectives').select('id, title').eq('workspace_id', ws).order('position'),
        supabase.from('brand_profiles').select('*').eq('workspace_id', ws).maybeSingle(),
        supabase.from('brand_colors').select('hex').eq('workspace_id', ws).order('position'),
        supabase.from('assets').select('id, file_name, kind').eq('workspace_id', ws).eq('status', 'ready').in('kind', ['brand_logo', 'brand_guideline']),
      ])
    : [];

  const s = (v: string | null | undefined) => v ?? '';
  const data: StepData = {
    fullName: profile.full_name,
    role: s(profile.professional_role),
    workspaceName: current?.workspace.name ?? '',
    hasWorkspace: Boolean(current),
    canRename: current ? canManageWorkspace(current.role) : true,
    business: {
      business_name: s(biz?.data?.business_name),
      website: s(biz?.data?.website),
      industry: s(biz?.data?.industry),
      business_type: s(biz?.data?.business_type),
      description: s(biz?.data?.description),
    },
    offerings: (offerings?.data ?? []).map((o) => ({ id: o.id, label: o.name })),
    audience: {
      name: s(audience?.data?.name),
      description: s(audience?.data?.description),
      problems: s(audience?.data?.problems),
      motivations: s(audience?.data?.motivations),
    },
    marketing: { channels: marketing?.data?.channels ?? [], challenges: s(marketing?.data?.challenges), growth_priorities: s(marketing?.data?.growth_priorities) },
    objectives: (objectives?.data ?? []).map((o) => ({ id: o.id, label: o.title })),
    brand: { voice: s(brand?.data?.voice), positioning: s(brand?.data?.positioning), messaging_guidelines: s(brand?.data?.messaging_guidelines) },
    colors: (colors?.data ?? []).map((c) => c.hex),
    logos: (assets?.data ?? []).filter((a) => a.kind === 'brand_logo'),
    guidelines: (assets?.data ?? []).filter((a) => a.kind === 'brand_guideline'),
  };
  const meta = STEPS[step - 1]!;
  const reached = Math.max(profile.onboarding_step, step);

  return (
    <div className="ob">
      <header className="ob__top">
        <a href={current ? '/app' : '/'} aria-label="DAZUVO">
          <img src="/brand/dazuvo-logo.png" alt="DAZUVO" width={1079} height={203} />
        </a>
        <span className="spacer" />
        {current ? (
          <a className="btn btn--quiet btn--sm" href="/app">
            Go to workspace
          </a>
        ) : (
          <SignOutButton className="btn btn--quiet btn--sm" />
        )}
      </header>
      <div className="ob__grid">
        <nav className="ob__nav" aria-label="Setup steps">
          <p className="eyebrow">Workspace setup</p>
          <ol>
            {STEPS.map((x, i) => {
              const n = i + 1;
              const enabled = Boolean(current) || n === 1;
              return (
                <li key={x.title}>
                  {enabled ? (
                    <a href={`/onboarding?step=${n}`} aria-current={n === step ? 'step' : undefined}>
                      <span className="ob__num">{String(n).padStart(2, '0')}</span>
                      {x.title}
                      <span className="ob__done" data-done={n < reached || profile.onboarding_completed_at ? '' : undefined} aria-hidden="true" />
                    </a>
                  ) : (
                    <a aria-disabled="true" style={{ opacity: 0.5, pointerEvents: 'none' }}>
                      <span className="ob__num">{String(n).padStart(2, '0')}</span>
                      {x.title}
                      <span className="ob__done" aria-hidden="true" />
                    </a>
                  )}
                </li>
              );
            })}
          </ol>
          <p className="small faint" style={{ marginTop: 24 }}>
            Only your name and workspace name are required. You can come back to any step from your workspace.
          </p>
        </nav>
        <main id="main">
          <div className="ob__mobile-progress">
            <p className="eyebrow">
              Step {step} of 5
            </p>
            <div className="bar" role="progressbar" aria-valuemin={1} aria-valuemax={5} aria-valuenow={step} aria-label="Setup progress">
              <span style={{ width: `${(step / 5) * 100}%` }} />
            </div>
          </div>
          <header className="ob__head">
            <p className="eyebrow">Step {step} of 5</p>
            <h1 className="display-1">{meta.title}</h1>
            <p className="muted">{meta.intro}</p>
          </header>
          <StepForm key={step} step={step} data={data} />
        </main>
      </div>
    </div>
  );
}
