import { gsap, EASE } from '../motion/gsap';
import { Win, type PreviewMotion } from './shared';

const lanes = [
  { k: 'Awareness', s: 0, e: 4 },
  { k: 'Consideration', s: 1, e: 6 },
  { k: 'Conversion', s: 3, e: 8, hi: true },
  { k: 'Retention', s: 5, e: 8 },
];

export function StrategyPreview() {
  return (
    <Win crumbs={['Strategy', 'Q2 subscription launch']} end={<span className="ui-chip ui-chip--on">Ready for review</span>}>
      <div className="sp">
        <div className="sp__pos">
          <div className="ui-label">Positioning</div>
          <p className="sp__quote" data-quote>
            {'Roasted to order. At your door within days.'.split(' ').map((w, i) => (
              <span key={i} className="sp__w">
                {w}{' '}
              </span>
            ))}
          </p>
          <div className="ui-row sp__why">
            <span className="ui-chip">Why</span>
            <span className="ui-text">Freshness is under-claimed in your category · from Research</span>
          </div>
        </div>
        <div className="sp__pillars">
          {[
            ['01', 'Freshness proof', 'Roast date on every bag'],
            ['02', 'Origin stories', 'Meet the farms'],
            ['03', 'Easy subscription', 'Skip or pause anytime'],
          ].map(([n, t, d]) => (
            <div key={t} className="sp__pillar" data-pillar>
              <span className="mono sp__n">{n}</span>
              <span className="ui-title">{t}</span>
              <span className="ui-text">{d}</span>
            </div>
          ))}
        </div>
        <div className="sp__gantt">
          <div className="sp__weeks">
            <span />
            {Array.from({ length: 8 }, (_, i) => (
              <span key={i} className="mono">
                W{i + 1}
              </span>
            ))}
          </div>
          {lanes.map((l) => (
            <div key={l.k} className="sp__lane">
              <span className="ui-text">{l.k}</span>
              <span className="sp__track">
                <span
                  className={`sp__bar ${l.hi ? 'is-hi' : ''}`}
                  style={{ left: `${(l.s / 8) * 100}%`, width: `${((l.e - l.s) / 8) * 100}%` }}
                  data-bar
                />
              </span>
            </div>
          ))}
          <span className="sp__today" data-today>
            <span className="mono">Today</span>
          </span>
        </div>
      </div>
    </Win>
  );
}

export function strategyMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const intro = gsap.timeline({ paused: true });
  intro
    .from(q('.sp__w'), { y: 14, opacity: 0, filter: 'blur(6px)', duration: 0.8, stagger: 0.06, ease: EASE.out, clearProps: 'filter' }, 0.15)
    .from(q('.sp__why'), { opacity: 0, duration: 0.6 }, 0.8)
    .from(q('[data-pillar]'), { y: 20, opacity: 0, duration: 0.8, stagger: 0.1, ease: EASE.out }, 0.7)
    .from(q('[data-bar]'), { scaleX: 0, transformOrigin: 'left center', duration: 1, stagger: 0.12, ease: EASE.inOut }, 1.0)
    .from(q('[data-today]'), { left: '0%', opacity: 0, duration: 1.2, ease: EASE.inOut }, 1.4);
  return { intro };
}
