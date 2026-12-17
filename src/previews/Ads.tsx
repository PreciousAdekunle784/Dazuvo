import { gsap, EASE } from '../motion/gsap';
import { Win, Spark, type PreviewMotion } from './shared';

const sets = [
  { k: 'A', n: 'Freshness', ad: 'ad--a', spend: '£1,240', cps: '£14.20', d: 'M2 17 C 14 15, 22 12, 32 10 S 50 5, 58 3' },
  { k: 'B', n: 'Price-led', ad: 'ad--b', spend: '£1,180', cps: '£22.80', d: 'M2 6 C 14 7, 22 9, 32 11 S 50 14, 58 16', muted: true },
  { k: 'C', n: 'Origin', ad: 'ad--c', spend: '£860', cps: '£17.10', d: 'M2 11 C 14 10, 22 12, 32 10 S 50 11, 58 9', muted: true },
];

export function AdsPreview() {
  return (
    <Win crumbs={['Advertising', 'Launch campaign']} end={<span className="ui-row" style={{ gap: '0.4em' }}><span className="ui-dot" />Running · day 7</span>}>
      <div className="ap">
        <div className="ap__table">
          <div className="ap__tr ap__th">
            <span>Ad set</span>
            <span>Spend</span>
            <span>Cost / subscriber</span>
            <span>7-day trend</span>
          </div>
          {sets.map((s) => (
            <div key={s.k} className={`ap__tr ${!s.muted ? 'is-best' : ''}`} data-row>
              <span className="ap__set">
                <span className={`ad ${s.ad} ap__thumb`}>
                  <span className="ad__sun" />
                  <span className="ad__bag" />
                </span>
                <span>
                  <span className="ui-title" style={{ fontSize: '0.86em' }}>
                    Set {s.k}
                  </span>
                  <span className="ui-text" style={{ display: 'block', fontSize: '0.72em' }}>
                    {s.n}
                  </span>
                </span>
              </span>
              <span className="mono">{s.spend}</span>
              <span className="mono">{s.cps}</span>
              <Spark d={s.d} muted={s.muted} />
            </div>
          ))}
        </div>

        <div className="ap__alloc">
          <div className="ui-row" style={{ justifyContent: 'space-between' }}>
            <span className="ui-label">Budget split</span>
            <span className="ui-text" style={{ fontSize: '0.7em' }} data-alloc-note>
              Current
            </span>
          </div>
          <div className="ap__bar">
            <span className="ap__seg ap__seg--a" data-seg="a">
              <span className="mono" data-pct="a">40%</span>
            </span>
            <span className="ap__seg ap__seg--b" data-seg="b">
              <span className="mono" data-pct="b">38%</span>
            </span>
            <span className="ap__seg ap__seg--c" data-seg="c">
              <span className="mono">22%</span>
            </span>
          </div>
        </div>

        <div className="ui-card ui-card--signal ap__rec" data-lift>
          <div className="ui-row" style={{ justifyContent: 'space-between' }}>
            <span className="ui-label" style={{ color: 'var(--lime)' }}>
              Recommendation
            </span>
            <span className="ui-chip ui-chip--ghost">
              <span className="ui-dot ui-dot--warn" /> Needs your approval
            </span>
          </div>
          <div className="ui-title" style={{ margin: '0.5em 0 0.3em' }}>
            Move 15% of budget from Set B to Set A
          </div>
          <p className="ui-text">Set A’s cost per subscriber has been 38% lower over the last 7 days.</p>
          <div className="ui-row" style={{ gap: '0.45em', marginTop: '0.8em' }}>
            <span className="ui-btn ui-btn--lime" data-approve>
              Approve change
            </span>
            <span className="ui-btn">Dismiss</span>
          </div>
        </div>
      </div>
    </Win>
  );
}

export function adsMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const a = q('[data-seg="a"]')[0];
  const b = q('[data-seg="b"]')[0];
  const pa = q('[data-pct="a"]')[0];
  const pb = q('[data-pct="b"]')[0];
  const note = q('[data-alloc-note]')[0];
  const intro = gsap.timeline({ paused: true });
  intro
    .from(q('[data-row]'), { y: 14, opacity: 0, duration: 0.7, stagger: 0.09, ease: EASE.out }, 0.1)
    .from(q('.pv-spark .line'), { opacity: 0, duration: 0.8, stagger: 0.1 }, 0.5)
    .from(q('.ap__seg'), { scaleX: 0, transformOrigin: 'left center', duration: 0.9, stagger: 0.08, ease: EASE.inOut }, 0.5)
    .from(q('[data-lift]'), { y: 36, scale: 0.88, opacity: 0, duration: 1.4, ease: EASE.lift }, 1.1);

  // Loop: the approval is pressed, the split rebalances, then resets.
  const set = (av: number, bv: number, label: string) => () => {
    pa.textContent = `${av}%`;
    pb.textContent = `${bv}%`;
    note.textContent = label;
  };
  const loop = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 1.5 });
  loop
    .to(q('[data-approve]'), { scale: 0.94, duration: 0.15, yoyo: true, repeat: 1, ease: EASE.inOut }, 1.2)
    .to(a, { flexGrow: 55, duration: 1.1, ease: EASE.inOut }, 1.5)
    .to(b, { flexGrow: 23, duration: 1.1, ease: EASE.inOut }, 1.5)
    .call(set(55, 23, 'Approved · applied'), [], 1.9)
    .to(a, { flexGrow: 40, duration: 1, ease: EASE.inOut }, 5.4)
    .to(b, { flexGrow: 38, duration: 1, ease: EASE.inOut }, 5.4)
    .call(set(40, 38, 'Current'), [], 5.8);
  return { intro, loop };
}
