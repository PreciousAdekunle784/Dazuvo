import { gsap, EASE } from '../motion/gsap';
import { Win, countUp, prepDraw, type PreviewMotion } from './shared';

const SUMMARY =
  'Subscriptions grew 18% this week, led by the freshness ads. Mobile checkout is now the largest drop-off. Suggested next step: test a one-page checkout.';

const kpis = [
  { k: 'Subscriptions', v: '412', d: '▲ 18%' },
  { k: 'Cost / subscriber', v: '£16.90', d: '▼ 9%' },
  { k: 'Conversion rate', v: '3.1%', d: '▲ 0.4pt' },
  { k: 'Returning customers', v: '64%', d: '▲ 3pt' },
];

export function AnalyticsPreview() {
  return (
    <Win crumbs={['Analytics', 'Weekly overview']} end={<span className="ui-chip ui-chip--ghost">Week 6 · Orrin Coffee</span>}>
      <div className="anp">
        <div className="anp__kpis">
          {kpis.map((k) => (
            <div key={k.k} className="anp__kpi" data-kpi>
              <span className="ui-text">{k.k}</span>
              <span className="ui-num anp__v" data-count>
                {k.v}
              </span>
              <span className="ui-up">{k.d}</span>
            </div>
          ))}
        </div>
        <div className="anp__body">
          <div className="anp__chart">
            <div className="ui-row" style={{ justifyContent: 'space-between' }}>
              <span className="ui-label">New subscriptions per week</span>
              <span className="anp__legend">
                <span className="anp__key" /> This period
                <span className="anp__key anp__key--muted" /> Previous
              </span>
            </div>
            <svg className="ui-chart anp__svg" viewBox="0 0 400 150" aria-hidden="true">
              <defs>
                <linearGradient id="dz-area-an" x1="0" x2="0" y1="0" y2="1">
                  <stop offset="0" stopColor="#82ea0e" stopOpacity="0.35" />
                  <stop offset="1" stopColor="#82ea0e" stopOpacity="0" />
                </linearGradient>
              </defs>
              {[30, 70, 110].map((y) => (
                <line key={y} className="grid" x1="0" x2="400" y1={y} y2={y} strokeDasharray="2 5" />
              ))}
              <line className="grid" x1="0" x2="400" y1="146" y2="146" />
              <path className="line line--muted" d="M4 120 C 50 118, 80 112, 120 114 S 200 104, 240 106 S 330 98, 396 96" />
              <path className="anp__area" d="M4 124 C 50 120, 80 110, 120 108 S 200 96, 240 70 S 330 40, 396 26 L396 146 L4 146Z" />
              <path className="line" data-draw d="M4 124 C 50 120, 80 110, 120 108 S 200 96, 240 70 S 330 40, 396 26" />
              <g className="anp__note" data-note>
                <line x1="240" x2="240" y1="70" y2="20" stroke="#8e959d" strokeDasharray="2 3" />
                <circle cx="240" cy="70" r="4" fill="#82ea0e" stroke="#111317" strokeWidth="2" />
              </g>
            </svg>
            <span className="anp__flag mono" data-note>
              Freshness creative launched
            </span>
          </div>
          <div className="ui-card anp__sum">
            <div className="ui-row" style={{ gap: '0.5em' }}>
              <span className="ins__glyph" />
              <span className="ui-label" style={{ color: 'var(--lime)' }}>
                Weekly summary
              </span>
            </div>
            <p className="anp__text">
              <span data-type>{SUMMARY}</span>
              <span className="ui-caret" />
            </p>
            <div className="ui-row" style={{ gap: '0.4em' }}>
              <span className="ui-btn ui-btn--lime">Create test</span>
              <span className="ui-btn">Share report</span>
            </div>
          </div>
        </div>
      </div>
    </Win>
  );
}

export function analyticsMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const line = el.querySelector('[data-draw]') as SVGPathElement;
  const typeEl = q('[data-type]')[0] as HTMLElement;
  prepDraw([line]);
  const intro = gsap.timeline({ paused: true });
  intro
    .from(q('[data-kpi]'), { y: 14, opacity: 0, duration: 0.7, stagger: 0.08, ease: EASE.out }, 0.1)
    .to(line, { strokeDashoffset: 0, duration: 1.8, ease: EASE.inOut }, 0.5)
    .from(q('.anp__area'), { opacity: 0, duration: 1 }, 1.4)
    .from(q('[data-note]'), { opacity: 0, y: 8, duration: 0.6, stagger: 0.1 }, 1.7)
    .from(q('.anp__sum'), { y: 30, scale: 0.92, opacity: 0, duration: 1.3, ease: EASE.lift }, 1.0)
    .fromTo(
      { n: 0 },
      { n: 0 },
      {
        n: SUMMARY.length,
        duration: 2.6,
        ease: 'none',
        onUpdate() {
          typeEl.textContent = SUMMARY.slice(0, Math.round(this.targets()[0].n));
        },
      },
      1.7,
    );
  countUp(intro, q('[data-count]'), 0.2, 1.3);
  intro.eventCallback('onStart', () => {
    typeEl.textContent = '';
  });
  return { intro };
}
