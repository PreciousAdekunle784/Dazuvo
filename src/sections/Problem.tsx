import { useRef } from 'react';
import { gsap, useGSAP, EASE, MQ } from '../motion/gsap';
import {
  IconAds,
  IconAnalytics,
  IconAutomation,
  IconCreative,
  IconResearch,
  IconStrategy,
  Check,
} from '../components/Icons';

const pains = [
  'Too many disconnected marketing tools',
  'Research that takes days to pull together',
  'Creative that drifts off-brand between channels',
  'Campaigns that are hard to manage in one place',
  'Little visibility into what is actually working',
  'Decisions that wait on manual reports',
  'Repetitive work that eats into strategy time',
];

/** Each fragment: a scattered tool (before) that becomes a connected module (after). */
const fragments = [
  { Icon: IconStrategy, before: 'Q2_plan_FINAL_v7.xlsx', kind: 'Spreadsheet', issue: '3 conflicting versions', after: 'Strategy plan', s: [-3, -6, -9] },
  { Icon: IconResearch, before: 'Competitor notes.doc', kind: 'Document', issue: 'Last updated 5 weeks ago', after: 'Market intelligence', s: [6, -9, 7] },
  { Icon: IconCreative, before: 'Ad designs / round 4', kind: 'Design files', issue: 'Off-brand copy', after: 'Creative studio', s: [-5, 4, 6] },
  { Icon: IconAds, before: 'Ads manager', kind: 'Ad platform', issue: 'Budget set by hand', after: 'Advertising', s: [8, 1, -8] },
  { Icon: IconAnalytics, before: 'analytics_export.csv', kind: 'Manual export', issue: 'Copied into slides weekly', after: 'Analytics', s: [-7, 7, -5] },
  { Icon: IconAutomation, before: 'Email tool', kind: 'Separate login', issue: 'No campaign context', after: 'Automation', s: [5, 10, 10] },
  { Icon: IconResearch, before: 'Survey results', kind: 'Form responses', issue: 'Never analyzed', after: 'Audience insights', s: [-2, 14, 5] },
  { Icon: IconStrategy, before: '#marketing thread', kind: 'Team chat', issue: '“Which version is final?”', after: 'Shared context', s: [7, 15, -7] },
];

export function Problem() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) return;

        const scene = q('.pb-scene')[0] as HTMLElement;
        const em = () => parseFloat(getComputedStyle(scene).fontSize);
        const tiles = q('.pb-tile') as HTMLElement[];
        const painEls = q('.pb-pain') as HTMLElement[];

        // Scattered "before" state, expressed relative to each tile's organized slot.
        const scatter = (tl: gsap.core.Timeline, at: number) => {
          tiles.forEach((t, i) => {
            const [dx, dy, r] = fragments[i].s;
            const col = i % 2;
            const row = Math.floor(i / 2);
            // push away from the organized grid, outward from its centre
            const ox = (col === 0 ? -1 : 1) * 3 + dx;
            const oy = (row - 1.5) * 2.2 + dy * 0.55;
            tl.fromTo(
              t,
              { x: ox * em(), y: oy * em(), rotation: r, scale: 0.86 - (i % 3) * 0.05 },
              { x: 0, y: 0, rotation: 0, scale: 1, ease: EASE.inOut, duration: 1 },
              at + (i % 4) * 0.04,
            );
          });
        };

        const tl = gsap.timeline({ defaults: { ease: 'none' } });
        // Morph labels and tags as tiles align
        tl.addLabel('align', 0.35);
        scatter(tl, 0.35);
        tl.fromTo(q('.pb-tangle'), { opacity: 1 }, { opacity: 0, duration: 0.5 }, 0.35)
          .fromTo(q('.pb-frame'), { opacity: 0, scale: 0.94 }, { opacity: 1, scale: 1, duration: 0.7, ease: EASE.out }, 0.75)
          .fromTo(q('.pb-tile__before'), { opacity: 1 }, { opacity: 0, duration: 0.18 }, 0.8)
          .fromTo(q('.pb-tile__after'), { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.35, stagger: 0.03 }, 1.0)
          .fromTo(q('.pb-tile'), { '--tile-glow': 0 }, { '--tile-glow': 1, duration: 0.4 }, 1.0)
          .fromTo(q('.pb-spine'), { scaleY: 0 }, { scaleY: 1, duration: 0.6, ease: EASE.inOut }, 1.0)
          .fromTo(q('.pb-resolve'), { opacity: 0, y: 16 }, { opacity: 1, y: 0, duration: 0.4, ease: EASE.out }, 1.25)
          .to({}, { duration: 0.25 });

        if (desktop) {
          // Pain points light up one by one while the tools are still scattered.
          const painTl = gsap.timeline();
          painEls.forEach((p, i) => {
            painTl.fromTo(p, { '--on': 0 }, { '--on': 1, duration: 0.3, ease: 'none' }, i * 0.18);
          });
          tl.add(painTl, 0);

          gsap.timeline({
            scrollTrigger: { trigger: q('.pb-sticky-track')[0], start: 'top top', end: 'bottom bottom', scrub: 0.6 },
          }).add(tl);
        } else {
          tl.pause(0);
          gsap.to(tl, {
            progress: 1,
            duration: 2.6,
            ease: EASE.inOut,
            scrollTrigger: { trigger: scene, start: 'top 70%', once: true },
            delay: 0.4,
          });
        }
      });
    },
    { scope: root },
  );

  return (
    <section className="problem" ref={root} aria-labelledby="problem-title">
      <div className="pb-sticky-track">
        <div className="pb-sticky">
          <div className="wrap pb-grid">
            <div className="pb-copy">
              <p className="eyebrow">The problem</p>
              <h2 id="problem-title" className="h2">
                Your Marketing Shouldn’t Be Scattered Across a Dozen Tools.
              </h2>
              <ul className="pb-pains">
                {pains.map((p) => (
                  <li key={p} className="pb-pain">
                    <span className="pb-pain__mark" aria-hidden="true" />
                    {p}
                  </li>
                ))}
              </ul>
              <p className="pb-resolve">
                <span className="pb-resolve__dot" aria-hidden="true" />
                DAZUVO brings the work into one connected system — so every tool shares the same context.
              </p>
            </div>

            <div className="pb-stage" aria-hidden="true">
              <div className="pb-scene ui">
                <svg className="pb-tangle" viewBox="0 0 500 460" preserveAspectRatio="none">
                  <path d="M60 40 C 200 160, 120 260, 380 120" />
                  <path d="M420 60 C 300 200, 420 300, 120 380" />
                  <path d="M40 230 C 180 180, 300 420, 460 300" />
                  <path d="M240 20 C 140 150, 380 260, 260 440" />
                  <path d="M90 420 C 200 300, 340 360, 440 200" />
                </svg>

                <div className="pb-frame ui-win">
                  <div className="ui-bar">
                    <span className="ui-bar__mark" />
                    <span className="ui-crumb">
                      <b>DAZUVO</b>
                      <i>/</i>
                      <span>One workspace</span>
                    </span>
                    <span className="ui-bar__end">
                      <span className="ui-dot" />
                      <span>All connected</span>
                    </span>
                  </div>
                </div>
                <span className="pb-spine" />

                {fragments.map((f, i) => (
                  <div
                    key={f.before}
                    className="pb-tile"
                    style={{ left: `${2 + (i % 2) * 23}em`, top: `${5.5 + Math.floor(i / 2) * 9.8}em` }}
                  >
                    <span className="pb-tile__ico">
                      <f.Icon />
                    </span>
                    <div className="pb-tile__faces">
                      <div className="pb-tile__before">
                        <div className="pb-tile__name">{f.before}</div>
                        <div className="pb-tile__meta">
                          <span className="ui-dot ui-dot--warn" />
                          {f.issue}
                        </div>
                      </div>
                      <div className="pb-tile__after">
                        <div className="pb-tile__name">{f.after}</div>
                        <div className="pb-tile__meta pb-tile__meta--ok">
                          <span className="pb-tile__ok">
                            <Check />
                          </span>
                          Shares context
                        </div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
