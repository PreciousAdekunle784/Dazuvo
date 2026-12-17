import { gsap, EASE } from '../motion/gsap';
import { Win, countUp, type PreviewMotion } from './shared';

const steps = [
  { k: 'Ad click', v: '12,400', w: 100 },
  { k: 'Landing page', v: '8,060', w: 65, r: '65%' },
  { k: 'Taste quiz', v: '3,950', w: 32, r: '49%', drop: true },
  { k: 'Checkout', v: '1,420', w: 11.5, r: '36%' },
  { k: 'Subscribed', v: '610', w: 5, r: '43%' },
];

export function FunnelsPreview() {
  return (
    <Win crumbs={['Funnels', 'Subscription journey']} end={<span className="ui-chip ui-chip--ghost">Last 14 days</span>}>
      <div className="fp">
        <div className="fp__chart">
          <div className="ui-label">Journey</div>
          {steps.map((s) => (
            <div key={s.k} className={`fp__step ${s.drop ? 'is-drop' : ''}`} data-step>
              <div className="fp__lab">
                <span>{s.k}</span>
                <span className="mono" data-count>
                  {s.v}
                </span>
              </div>
              <div className="fp__bar">
                <span style={{ width: `${Math.max(s.w, 3)}%` }} data-bar />
                {s.r && <span className="fp__rate mono">{s.r}</span>}
              </div>
              {s.drop && (
                <span className="fp__flag mono">
                  <span className="ui-dot ui-dot--warn" /> Largest drop-off
                </span>
              )}
            </div>
          ))}
        </div>
        <div className="fp__page">
          <div className="ui-label">Landing page · mobile</div>
          <div className="fp__mock">
            <span className="fp__hero" />
            <span className="fp__l" style={{ width: '80%' }} />
            <span className="fp__l" style={{ width: '60%' }} />
            <span className="fp__img">
              <span className="ad ad--c">
                <span className="ad__sun" />
                <span className="ad__bag" />
              </span>
            </span>
            <span className="fp__cta" />
            <span className="fp__l" style={{ width: '70%' }} />
            <span className="fp__pin" data-pin />
          </div>
          <div className="ui-card ui-card--signal fp__tip" data-lift>
            <span className="ui-label" style={{ color: 'var(--lime)' }}>
              Suggested test
            </span>
            <span className="ui-title" style={{ fontSize: '0.84em' }}>
              Shorten the quiz to 3 questions
            </span>
            <span className="ui-text" style={{ fontSize: '0.7em' }}>
              Most exits happen at question 5 of 8.
            </span>
          </div>
        </div>
      </div>
    </Win>
  );
}

export function funnelsMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const intro = gsap.timeline({ paused: true });
  intro
    .from(q('[data-step]'), { y: 10, opacity: 0, duration: 0.6, stagger: 0.08, ease: EASE.out }, 0.1)
    .from(q('[data-bar]'), { scaleX: 0, transformOrigin: 'left center', duration: 1, stagger: 0.12, ease: EASE.inOut }, 0.3)
    .from(q('.fp__flag'), { x: -8, opacity: 0, duration: 0.6 }, 1.3)
    .from(q('.fp__mock'), { y: 24, opacity: 0, duration: 1, ease: EASE.out }, 0.4)
    .from(q('[data-pin]'), { y: -18, scale: 0, opacity: 0, duration: 0.7, ease: EASE.out }, 1.5)
    .from(q('[data-lift]'), { y: 24, scale: 0.85, opacity: 0, duration: 1.3, ease: EASE.lift }, 1.8);
  countUp(intro, q('[data-count]'), 0.3, 1.3);
  return { intro };
}
