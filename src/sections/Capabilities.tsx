import { useRef, type ComponentType } from 'react';
import { gsap, useGSAP, EASE, MQ, ScrollTrigger } from '../motion/gsap';
import { capabilities, statusLabel, statusHelp, type CapabilityId, type Status } from '../config/capabilities';
import {
  IconAds,
  IconAnalytics,
  IconAutomation,
  IconCreative,
  IconFunnel,
  IconResearch,
  IconStrategy,
  IconVideo,
} from '../components/Icons';
import type { PreviewMotion } from '../previews/shared';
import { ResearchPreview, researchMotion } from '../previews/Research';
import { StrategyPreview, strategyMotion } from '../previews/Strategy';
import { CreativePreview, creativeMotion } from '../previews/Creative';
import { VideoPreview, videoMotion } from '../previews/Video';
import { AdsPreview, adsMotion } from '../previews/Ads';
import { FunnelsPreview, funnelsMotion } from '../previews/Funnels';
import { AutomationPreview, automationMotion } from '../previews/Automation';
import { AnalyticsPreview, analyticsMotion } from '../previews/Analytics';

const registry: Record<
  CapabilityId,
  { Preview: ComponentType; motion: (el: HTMLElement) => PreviewMotion; Icon: ComponentType; alt: string; wide?: boolean }
> = {
  research: {
    Preview: ResearchPreview,
    motion: researchMotion,
    Icon: IconResearch,
    alt: 'A market report comparing competitors by share of voice, with audience signals and a highlighted top opportunity.',
  },
  strategy: {
    Preview: StrategyPreview,
    motion: strategyMotion,
    Icon: IconStrategy,
    alt: 'A strategy workspace showing a positioning statement, three messaging pillars and an eight-week campaign timeline.',
  },
  creative: {
    Preview: CreativePreview,
    motion: creativeMotion,
    Icon: IconCreative,
    alt: 'A creative studio with a written brief, brand checks and four generated social ad variants.',
  },
  video: {
    Preview: VideoPreview,
    motion: videoMotion,
    Icon: IconVideo,
    alt: 'A video editor with a vertical UGC-style ad, a timed script and a clip timeline.',
    wide: true,
  },
  ads: {
    Preview: AdsPreview,
    motion: adsMotion,
    Icon: IconAds,
    alt: 'An advertising dashboard comparing three ad sets, with a budget recommendation waiting for approval.',
  },
  funnels: {
    Preview: FunnelsPreview,
    motion: funnelsMotion,
    Icon: IconFunnel,
    alt: 'A funnel report showing drop-off at each step of a subscription journey, with a suggested test on the landing page.',
  },
  automation: {
    Preview: AutomationPreview,
    motion: automationMotion,
    Icon: IconAutomation,
    alt: 'A workflow builder for a new-subscriber welcome sequence with branches, an approval step and a run log.',
  },
  analytics: {
    Preview: AnalyticsPreview,
    motion: analyticsMotion,
    Icon: IconAnalytics,
    alt: 'An analytics overview with weekly KPIs, a subscriptions chart and a written weekly summary.',
    wide: true,
  },
};

const statuses: Status[] = ['early-access', 'in-development', 'roadmap'];

export function Capabilities() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();

      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) return;

        // Dark → paper: the sheet rises and widens to full bleed as it arrives.
        if (desktop) {
          gsap.fromTo(
            el,
            { clipPath: 'inset(0% 3.5% 0% 3.5% round 44px)' },
            {
              clipPath: 'inset(0% 0% 0% 0% round 0px)',
              ease: 'none',
              scrollTrigger: { trigger: el, start: 'top bottom', end: 'top 25%', scrub: true },
            },
          );
        }

        gsap.from(q('.cap-head > *'), {
          y: 24,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          scrollTrigger: { trigger: q('.cap-head')[0], start: 'top 85%', once: true },
        });

        (q('.cap') as HTMLElement[]).forEach((row) => {
          const id = row.dataset.id as CapabilityId;
          const pv = row.querySelector('.cap__frame') as HTMLElement;
          const { intro, loop } = registry[id].motion(pv);

          const tl = gsap.timeline({ paused: true });
          tl.from(row.querySelectorAll('.cap__text > *'), { y: 22, opacity: 0, duration: 0.9, stagger: 0.07, ease: EASE.out }, 0).from(
            pv,
            {
              y: 70,
              rotationX: desktop ? 10 : 0,
              transformPerspective: 1400,
              transformOrigin: '50% 100%',
              opacity: 0,
              duration: 1.4,
              ease: EASE.lift,
            },
            0.05,
          );
          tl.add(intro.paused(false), 0.35);
          tl.call(() => {
            if (loop) loop.play();
          });

          ScrollTrigger.create({
            trigger: row,
            start: 'top 72%',
            once: true,
            onEnter: () => tl.play(),
          });
          if (loop) {
            ScrollTrigger.create({
              trigger: row,
              start: 'top bottom',
              end: 'bottom top',
              onToggle: (self) => {
                if (tl.progress() < 1) return;
                self.isActive ? loop.play() : loop.pause();
              },
            });
          }

          // Gentle depth parallax on the preview while it's in view (desktop only).
          if (desktop) {
            gsap.fromTo(
              row.querySelector('.cap__preview'),
              { y: 40 },
              { y: -40, ease: 'none', scrollTrigger: { trigger: row, start: 'top bottom', end: 'bottom top', scrub: true } },
            );
          }
        });
      });
    },
    { scope: root },
  );

  return (
    <section className="section paper capabilities" id="capabilities" ref={root} aria-labelledby="cap-title">
      <div className="wrap">
        <div className="cap-head">
          <div className="section-head">
            <p className="eyebrow">Capabilities</p>
            <h2 id="cap-title" className="h2">
              Eight capabilities. One system that learns as it works.
            </h2>
            <p className="lead">
              Each capability is useful on its own. Connected, they share what they know — research shapes strategy, strategy
              shapes creative, and results flow back to improve the next decision.
            </p>
          </div>
          <dl className="cap-legend" aria-label="Capability status">
            {statuses.map((s) => (
              <div key={s}>
                <dt>
                  <span className={`status status--${s}`}>{statusLabel[s]}</span>
                </dt>
                <dd>{statusHelp[s]}</dd>
              </div>
            ))}
          </dl>
        </div>

        <div className="cap-list">
          {capabilities.map((c, i) => {
            const r = registry[c.id];
            return (
              <article
                key={c.id}
                className={`cap ${i % 2 ? 'cap--flip' : ''} ${r.wide ? 'cap--wide' : ''}`}
                data-id={c.id}
                aria-labelledby={`cap-${c.id}`}
              >
                <div className="cap__text">
                  <div className="cap__meta">
                    <span className="cap__ico">
                      <r.Icon />
                    </span>
                    <span className={`status status--${c.status}`}>{statusLabel[c.status]}</span>
                  </div>
                  <h3 id={`cap-${c.id}`} className="h3 cap__name">
                    {c.name}
                  </h3>
                  <p className="cap__lead">{c.lead}</p>
                  <ul className="cap__points">
                    {c.points.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                  <p className="cap__feeds">
                    <span className="mono">Shares context with</span>
                    {c.feeds.map((f) => (
                      <span key={f} className="cap__feed">
                        {f}
                      </span>
                    ))}
                  </p>
                </div>
                <figure className="cap__preview">
                  <div className="cap__frame ui" role="img" aria-label={`Illustrative preview: ${r.alt}`}>
                    <r.Preview />
                  </div>
                </figure>
              </article>
            );
          })}
        </div>
        <p className="cap-note mono">Previews are illustrative and use a fictional brand and sample data.</p>
      </div>
    </section>
  );
}
