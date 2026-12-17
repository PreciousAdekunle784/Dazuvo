import { gsap, EASE } from '../motion/gsap';
import { Win, countUp, type PreviewMotion } from './shared';

const rows = [
  { b: 'Brewline', lead: 'Low price', sov: 34 },
  { b: 'Kettle & Co', lead: 'Gifting', sov: 26 },
  { b: 'Roastbox', lead: 'Variety', sov: 22 },
  { b: 'Orrin (you)', lead: 'Not yet defined', sov: 9, you: true },
];

export function ResearchPreview() {
  return (
    <Win crumbs={['Research', 'Market report', 'UK specialty coffee']} end={<span className="ui-chip ui-chip--ghost">Updated today</span>}>
      <div className="rp">
        <div className="rp__main">
          <div className="ui-label">Competitor landscape</div>
          <div className="rp__table">
            <div className="rp__tr rp__th">
              <span>Brand</span>
              <span>Leads with</span>
              <span>Share of voice</span>
            </div>
            {rows.map((r) => (
              <div key={r.b} className={`rp__tr ${r.you ? 'is-you' : ''}`} data-row>
                <span className="rp__brand">{r.b}</span>
                <span className="ui-text">{r.lead}</span>
                <span className="rp__sov">
                  <span className="ui-track">
                    <span className={`ui-fill ${r.you ? 'ui-fill--lime' : ''}`} style={{ ['--v' as string]: `${r.sov * 2.4}%` }} data-fill />
                  </span>
                  <span className="mono">{r.sov}%</span>
                </span>
              </div>
            ))}
          </div>
          <div className="ui-label" style={{ marginTop: '1.2em' }}>
            Audience signals
          </div>
          <div className="rp__signals">
            <div className="rp__sig" data-row>
              <span className="ui-num" data-count>4×</span>
              <span className="ui-text">more “freshness” mentions than “price”</span>
            </div>
            <div className="rp__sig" data-row>
              <span className="ui-num" data-count>£24</span>
              <span className="ui-text">typical first order</span>
            </div>
            <div className="rp__sig" data-row>
              <span className="ui-num">Sun</span>
              <span className="ui-text">peak browsing, 8–10am</span>
            </div>
          </div>
        </div>
        <div className="rp__side">
          <div className="ui-card ui-card--signal rp__opp" data-lift>
            <div className="ui-row" style={{ gap: '0.5em' }}>
              <span className="ins__glyph" />
              <span className="ui-label" style={{ color: 'var(--lime)' }}>
                Top opportunity
              </span>
            </div>
            <div className="ui-title rp__opp-t">Lead with roast-date freshness</div>
            <p className="ui-text">Few competitors mention roast dates, yet most positive reviews praise freshness.</p>
            <div className="rp__pot">
              <span className="ui-text">Potential</span>
              <span className="rp__pips">
                {[1, 2, 3, 4, 5].map((n) => (
                  <span key={n} className={n <= 4 ? 'on' : ''} data-pip />
                ))}
              </span>
            </div>
            <span className="ui-chip ui-chip--on">Sent to Strategy</span>
          </div>
          <div className="rp__src">
            <div className="ui-label">Sources analyzed</div>
            {[
              ['Customer reviews', '2,340'],
              ['Forum threads', '860'],
              ['Competitor sites', '14'],
            ].map(([k, v]) => (
              <div key={k} className="rp__src-row">
                <span className="ui-text">{k}</span>
                <span className="mono" data-count>
                  {v}
                </span>
              </div>
            ))}
          </div>
        </div>
        <span className="rp__scan" aria-hidden="true" />
      </div>
    </Win>
  );
}

export function researchMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const intro = gsap.timeline({ paused: true });
  intro
    .fromTo(
      q('.rp__scan'),
      { top: '0%', opacity: 0 },
      { keyframes: [{ opacity: 1, duration: 0.2 }, { top: '100%', duration: 1.5, ease: EASE.inOut }, { opacity: 0, duration: 0.25 }] },
      0.1,
    )
    .from(q('[data-row]'), { x: -14, opacity: 0, duration: 0.7, stagger: 0.08, ease: EASE.out }, 0.2)
    .from(q('[data-fill]'), { scaleX: 0, duration: 1.1, stagger: 0.08, ease: EASE.out }, 0.45)
    .from(q('[data-lift]'), { y: 30, scale: 0.86, opacity: 0, duration: 1.3, ease: EASE.lift }, 1.1)
    .from(q('[data-pip]'), { scale: 0, duration: 0.4, stagger: 0.07, ease: EASE.out }, 1.6)
    .from(q('.rp__src'), { opacity: 0, y: 12, duration: 0.8 }, 1.3);
  countUp(intro, q('.rp__src [data-count]'), 1.4);
  return { intro };
}
