import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { gsap, useGSAP, EASE, MQ } from '../motion/gsap';
import { IconAds, IconAnalytics, IconCreative, IconFunnel, IconResearch, IconStrategy } from '../components/Icons';

type Mod = {
  id: string;
  name: string;
  line: string;
  Icon: (p: object) => ReactNode;
  uses: string[];
  produces: string[];
  handsTo: string[];
  example: string;
  art: ReactNode;
};

const Bars = ({ v }: { v: number[] }) => (
  <span className="sm-bars">
    {v.map((n, i) => (
      <span key={i} style={{ height: `${n}%` }} className={i === v.length - 2 ? 'is-hi' : ''} />
    ))}
  </span>
);

const modules: Mod[] = [
  {
    id: 'research',
    name: 'Research',
    line: 'Understands your market, competitors and audience.',
    Icon: IconResearch,
    uses: ['Your goals', 'Product details', 'Market & competitors'],
    produces: ['Audience profiles', 'Competitor map', 'Opportunities'],
    handsTo: ['strategy'],
    example: 'Opportunity found: competitors rarely lead with roast-date freshness.',
    art: <Bars v={[30, 52, 40, 68, 88, 46]} />,
  },
  {
    id: 'strategy',
    name: 'Strategy',
    line: 'Turns insight into positioning, offers and a plan.',
    Icon: IconStrategy,
    uses: ['Research insights', 'Budget & timeline'],
    produces: ['Positioning', 'Channel plan', 'Campaign calendar'],
    handsTo: ['creative', 'advertising'],
    example: 'Positioning drafted: “Roasted to order. At your door within days.”',
    art: (
      <span className="sm-plan">
        <span style={{ width: '72%' }} />
        <span style={{ width: '48%', marginLeft: '22%' }} />
        <span style={{ width: '58%', marginLeft: '38%' }} className="is-hi" />
      </span>
    ),
  },
  {
    id: 'creative',
    name: 'Creative',
    line: 'Produces on-brand graphics, copy and video concepts.',
    Icon: IconCreative,
    uses: ['Strategy & messaging', 'Brand voice'],
    produces: ['Ad creative', 'Social posts', 'Video scripts'],
    handsTo: ['advertising', 'funnels'],
    example: '6 ad variants, 12 social posts and 2 video scripts ready to review.',
    art: (
      <span className="sm-tiles">
        <span className="ad ad--a" />
        <span className="ad ad--b" />
        <span className="ad ad--c" />
      </span>
    ),
  },
  {
    id: 'advertising',
    name: 'Advertising',
    line: 'Structures campaigns and guides where budget goes.',
    Icon: IconAds,
    uses: ['Creative assets', 'Audience segments'],
    produces: ['Campaign structure', 'Targeting', 'Budget guidance'],
    handsTo: ['funnels', 'analytics'],
    example: '3 ad sets drafted for your approval before anything goes live.',
    art: (
      <span className="sm-alloc">
        <span style={{ flex: 5 }} className="is-hi" />
        <span style={{ flex: 3 }} />
        <span style={{ flex: 2 }} />
      </span>
    ),
  },
  {
    id: 'funnels',
    name: 'Funnels',
    line: 'Builds landing pages and journeys that convert.',
    Icon: IconFunnel,
    uses: ['Offer & messaging', 'Creative assets'],
    produces: ['Landing pages', 'Journey maps', 'Conversion tests'],
    handsTo: ['analytics'],
    example: 'Landing page drafted, with a one-page checkout variant to test.',
    art: (
      <span className="sm-funnel">
        <span style={{ width: '100%' }} />
        <span style={{ width: '74%' }} />
        <span style={{ width: '50%' }} className="is-hi" />
        <span style={{ width: '32%' }} />
      </span>
    ),
  },
  {
    id: 'analytics',
    name: 'Analytics',
    line: 'Reads results and feeds learning back into every module.',
    Icon: IconAnalytics,
    uses: ['Campaign results', 'Site & funnel data'],
    produces: ['Reports', 'Recommendations', 'Forecasts'],
    handsTo: ['research', 'strategy'],
    example: 'Freshness headlines are outperforming price-led ones. Strategy notified.',
    art: (
      <svg className="sm-line" viewBox="0 0 100 40" aria-hidden="true">
        <path d="M2 34 C 18 30, 26 26, 38 27 S 60 16, 72 14 S 90 6, 98 4" />
      </svg>
    ),
  },
];

const byId = Object.fromEntries(modules.map((m) => [m.id, m]));

export function Solution() {
  const root = useRef<HTMLElement>(null);
  const [active, setActive] = useState(0);
  const [auto, setAuto] = useState(true);
  const [paused, setPaused] = useState(false);
  const tabRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const inView = useRef(false);

  const select = useCallback((i: number, focus = false) => {
    setActive(i);
    setAuto(false);
    if (focus) tabRefs.current[i]?.focus();
  }, []);

  // Auto-advance through modules (like the reference's highlight sequence)
  useEffect(() => {
    if (!auto || paused) return;
    if (window.matchMedia(MQ.reduce).matches) return;
    const id = window.setInterval(() => {
      if (inView.current) setActive((a) => (a + 1) % modules.length);
    }, 3800);
    return () => window.clearInterval(id);
  }, [auto, paused]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    const n = modules.length;
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      select((active + 1) % n, true);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      select((active - 1 + n) % n, true);
    } else if (e.key === 'Home') {
      e.preventDefault();
      select(0, true);
    } else if (e.key === 'End') {
      e.preventDefault();
      select(n - 1, true);
    }
  };

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const io = new IntersectionObserver(([e]) => (inView.current = e.isIntersecting), { threshold: 0.25 });
      io.observe(el);

      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) {
          q('.sol-stage')[0].classList.add('is-ready');
          return;
        }
        const tl = gsap.timeline({ scrollTrigger: { trigger: q('.sol-stage')[0], start: 'top 75%', once: true } });
        if (desktop) {
          tl.from(q('.sol-room > *'), { opacity: 0, duration: 1.6, stagger: 0.12, ease: EASE.out }, 0).from(
            q('.sol-card__inner'),
            { z: -700, y: 60, rotationY: (i: number) => (i - 2.5) * -14, opacity: 0, duration: 1.7, stagger: 0.09, ease: EASE.lift },
            0.15,
          );
        } else {
          tl.from(q('.sol-card__inner'), { y: 40, opacity: 0, duration: 1.1, stagger: 0.07, ease: EASE.out }, 0);
        }
        // Hand the cards back to CSS so the active-state lift can transition.
        tl.call(() => {
          gsap.set(q('.sol-card__inner'), { clearProps: 'transform' });
          q('.sol-stage')[0].classList.add('is-ready');
        });
        tl.from(q('.sol-bus'), { opacity: 0, y: 20, duration: 1 }, 0.7).from(q('.sol-detail'), { opacity: 0, y: 30, duration: 1 }, 0.8);

        gsap.from(q('.sol-head > *'), {
          y: 24,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          scrollTrigger: { trigger: q('.sol-head')[0], start: 'top 88%', once: true },
        });
      });

      return () => io.disconnect();
    },
    { scope: root },
  );

  // Keep the active card visible in the mobile scroller
  useEffect(() => {
    const tab = tabRefs.current[active];
    const row = tab?.closest('.sol-cards') as HTMLElement | null;
    if (!tab || !row || window.matchMedia(MQ.desktop).matches) return;
    if (!inView.current) return;
    const card = tab.closest('.sol-card') as HTMLElement;
    row.scrollTo({ left: card.offsetLeft - (row.clientWidth - card.clientWidth) / 2, behavior: 'smooth' });
  }, [active]);

  const m = modules[active];

  return (
    <section className="section solution" id="platform" ref={root} aria-labelledby="solution-title">
      <div className="wrap">
        <div className="section-head sol-head">
          <p className="eyebrow">The DAZUVO platform</p>
          <h2 id="solution-title" className="h2">
            One Platform. A More Intelligent Way to Market.
          </h2>
          <p className="lead">
            DAZUVO connects research, strategy, creative production, advertising, funnels and analytics in one operating
            environment. Every module works from the same shared context — so what one learns, the others can use.
          </p>
        </div>
      </div>

      <div
        className="sol-stage"
        onPointerEnter={() => setPaused(true)}
        onPointerLeave={() => setPaused(false)}
        onFocus={() => setPaused(true)}
        onBlur={() => setPaused(false)}
      >
        <div className="sol-room" aria-hidden="true">
          <div className="sol-wall sol-wall--l" />
          <div className="sol-wall sol-wall--r" />
          <div className="sol-floor" />
        </div>

        <div className="wrap sol-wrap">
          <div className="sol-cards" role="tablist" aria-label="DAZUVO modules" onKeyDown={onKey}>
            {modules.map((mod, i) => {
              const linked = m.handsTo.includes(mod.id) || mod.handsTo.includes(m.id);
              return (
                <div
                  key={mod.id}
                  className={`sol-card ${i === active ? 'is-active' : ''} ${linked && i !== active ? 'is-linked' : ''}`}
                  style={{ ['--i' as string]: i, ['--o' as string]: i - 2.5 }}
                >
                  <button
                    ref={(n) => {
                      tabRefs.current[i] = n;
                    }}
                    role="tab"
                    id={`tab-${mod.id}`}
                    aria-selected={i === active}
                    aria-controls="sol-panel"
                    tabIndex={i === active ? 0 : -1}
                    className="sol-card__inner"
                    onClick={() => select(i)}
                  >
                    <span className="sol-card__top">
                      <span className="sol-card__ico">
                        <mod.Icon />
                      </span>
                      <span className="sol-card__state mono">{i === active ? 'Active' : linked ? 'Linked' : ''}</span>
                    </span>
                    <span className="sol-card__art ui" aria-hidden="true">
                      {mod.art}
                    </span>
                    <span className="sol-card__name">{mod.name}</span>
                    <span className="sol-card__line">{mod.line}</span>
                  </button>
                </div>
              );
            })}
          </div>

          <div className="sol-bus" aria-hidden="true">
            <svg className="sol-bus__lines" viewBox="0 0 1200 90" preserveAspectRatio="none">
              {modules.map((mod, i) => {
                const x = 100 + i * 200;
                const d = `M${x} 0 C ${x} 45, 600 40, 600 90`;
                const on = i === active;
                return (
                  <g key={mod.id} className={on ? 'is-on' : ''}>
                    <path d={d} className="sol-bus__line" />
                    {on && <path d={d} className="sol-bus__pulse" key={`p-${active}`} />}
                  </g>
                );
              })}
            </svg>
            <div className="sol-bus__bar">
              <span className="sol-bus__label mono">Shared context</span>
              {['Brand voice', 'Audience', 'Offer', 'Goals', 'Results'].map((c) => (
                <span key={c} className="ui-chip">
                  {c}
                </span>
              ))}
            </div>
          </div>

          <div className="sol-detail" id="sol-panel" role="tabpanel" aria-labelledby={`tab-${m.id}`} aria-live="polite">
            <div className="sol-detail__main" key={m.id}>
              <h3 className="h3">{m.name}</h3>
              <p>{m.line}</p>
              <p className="sol-detail__ex">
                <span className="mono">Example output</span>
                {m.example}
              </p>
            </div>
            <dl className="sol-detail__cols" key={`c-${m.id}`}>
              <div>
                <dt className="mono">Uses</dt>
                {m.uses.map((u) => (
                  <dd key={u}>{u}</dd>
                ))}
              </div>
              <div>
                <dt className="mono">Produces</dt>
                {m.produces.map((u) => (
                  <dd key={u}>{u}</dd>
                ))}
              </div>
              <div>
                <dt className="mono">Hands off to</dt>
                {m.handsTo.map((id) => (
                  <dd key={id}>
                    <button
                      type="button"
                      className="sol-handoff"
                      onClick={() => select(modules.findIndex((x) => x.id === id))}
                    >
                      {byId[id].name} <span aria-hidden="true">→</span>
                    </button>
                  </dd>
                ))}
              </div>
            </dl>
          </div>
          <p className="sol-note mono">Sample outputs shown for a fictional coffee brand.</p>
        </div>
      </div>
    </section>
  );
}
