import { useRef, type ReactNode } from 'react';
import { gsap, useGSAP, EASE, MQ } from '../motion/gsap';

type Aud = { role: string; today: string; with: string; art: ReactNode };

const Tick = ({ on = true }: { on?: boolean }) => <span className={`ui-check ${on ? 'ui-check--done' : ''}`}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><path d="M5 12.5l4.5 4.5L19 7.5" /></svg></span>;

const audiences: Aud[] = [
  {
    role: 'Entrepreneurs & business owners',
    today: 'Marketing happens after everything else — when there’s time.',
    with: 'A clear weekly plan, with campaigns and assets ready for you to approve.',
    art: (
      <>
        <div className="ui-label">This week</div>
        <div className="au-row"><Tick /> Post 3 launch reels</div>
        <div className="au-row"><Tick /> Approve email draft</div>
        <div className="au-row"><Tick on={false} /> Review ad results</div>
      </>
    ),
  },
  {
    role: 'Marketing teams',
    today: 'Briefs, assets and data spread across a dozen tools and threads.',
    with: 'One shared context, from the first insight to the final report.',
    art: (
      <>
        <div className="ui-label">Q2 launch · shared brief</div>
        <div className="au-avatars">
          <span>AK</span>
          <span>JL</span>
          <span>MR</span>
          <em>+ DAZUVO</em>
        </div>
        <div className="ui-text">Everyone works from the same research.</div>
      </>
    ),
  },
  {
    role: 'Marketing agencies',
    today: 'Every new client means another stack, another login, another brand to memorize.',
    with: 'A workspace per client, each with its own brand voice and history.',
    art: (
      <>
        <div className="ui-label">Clients</div>
        <div className="au-row au-row--sel"><span className="au-sw" style={{ background: '#c8f542' }} /> Orrin Coffee</div>
        <div className="au-row"><span className="au-sw" style={{ background: '#8ab4f8' }} /> Northline Studio</div>
        <div className="au-row"><span className="au-sw" style={{ background: '#f5b942' }} /> Pell &amp; Hart</div>
      </>
    ),
  },
  {
    role: 'Growth teams',
    today: 'Experiments take weeks to plan, launch and read.',
    with: 'More test ideas, faster setup and results explained in plain language.',
    art: (
      <>
        <div className="ui-row" style={{ justifyContent: 'space-between' }}>
          <span className="ui-label">Test #14</span>
          <span className="ui-chip ui-chip--on">Running</span>
        </div>
        <div className="au-ab">
          <span>A</span>
          <span className="ui-track"><span className="ui-fill" style={{ ['--v' as string]: '46%' }} /></span>
        </div>
        <div className="au-ab">
          <span>B</span>
          <span className="ui-track"><span className="ui-fill ui-fill--lime" style={{ ['--v' as string]: '71%' }} /></span>
        </div>
      </>
    ),
  },
  {
    role: 'Freelance marketers',
    today: 'You’re the strategist, the designer, the copywriter and the analyst.',
    with: 'A research and production partner on every project you take on.',
    art: (
      <>
        <div className="ui-label">Deliverables</div>
        <div className="au-progress"><span style={{ width: '80%' }} /></div>
        <div className="ui-text">4 of 5 ready for the client</div>
      </>
    ),
  },
  {
    role: 'Enterprise organizations',
    today: 'Keeping brand and messaging consistent across teams and regions is hard.',
    with: 'Shared brand rules and approval steps built into every workflow.',
    art: (
      <>
        <div className="ui-row" style={{ justifyContent: 'space-between' }}>
          <span className="ui-label">Brand rules · v3</span>
          <span className="ui-dot ui-dot--warn" />
        </div>
        <div className="ui-title" style={{ fontSize: '0.85em' }}>Approval required</div>
        <div className="ui-text">Regional campaign · DE / FR</div>
      </>
    ),
  },
];

export function Audiences() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) return;
        if (desktop) {
          gsap.fromTo(
            el,
            { clipPath: 'inset(0% 3.5% 0% 3.5% round 44px)' },
            { clipPath: 'inset(0% 0% 0% 0% round 0px)', ease: 'none', scrollTrigger: { trigger: el, start: 'top bottom', end: 'top 25%', scrub: true } },
          );
        }
        gsap.from(q('.au-head > *'), {
          y: 24,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          scrollTrigger: { trigger: q('.au-head')[0], start: 'top 85%', once: true },
        });
        (q('.au-item') as HTMLElement[]).forEach((row) => {
          const tl = gsap.timeline({ scrollTrigger: { trigger: row, start: 'top 85%', once: true } });
          tl.fromTo(row, { '--line': 0 }, { '--line': 1, duration: 1.2, ease: EASE.inOut }, 0)
            .from(row.querySelectorAll('.au-role, .au-cmp > *'), { y: 22, opacity: 0, duration: 0.9, stagger: 0.07, ease: EASE.out }, 0.1)
            .from(row.querySelector('.au-art'), { y: 30, scale: 0.9, opacity: 0, duration: 1.2, ease: EASE.lift }, 0.3);
        });
      });
    },
    { scope: root },
  );

  return (
    <section className="section paper audiences" ref={root} aria-labelledby="aud-title">
      <div className="wrap">
        <div className="au-head">
          <p className="eyebrow">Who it’s for</p>
          <h2 id="aud-title" className="h2">
            Built for the People Who Build Businesses.
          </h2>
          <p className="lead">
            Whoever owns the marketing, the problem is the same: too much of the job is stitching tools together. DAZUVO gives
            each of these teams one intelligent system, so the work stays connected from idea to result.
          </p>
        </div>
        <ul className="au-list">
          {audiences.map((a) => (
            <li key={a.role} className="au-item">
              <h3 className="au-role">{a.role}</h3>
              <div className="au-cmp">
                <p className="au-today">
                  <span className="mono">Today</span>
                  {a.today}
                </p>
                <p className="au-with">
                  <span className="mono">With DAZUVO</span>
                  {a.with}
                </p>
              </div>
              <div className="au-art ui ui-card" aria-hidden="true">
                {a.art}
              </div>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
