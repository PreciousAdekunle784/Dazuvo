import { gsap, EASE } from '../motion/gsap';
import { Win, type PreviewMotion } from './shared';

const ads = [
  { c: 'ad--a', copy: 'Fresh from origin, every month.', cta: 'Start subscription' },
  { c: 'ad--b', copy: 'Roasted 3 days before it reaches you.', cta: 'Try the first box' },
  { c: 'ad--c', copy: 'Taste the farm, not the warehouse.', cta: 'Choose your roast' },
  { c: 'ad--a ad--d', copy: 'Your morning, upgraded monthly.', cta: 'Get started' },
];

export function CreativePreview() {
  return (
    <Win crumbs={['Creative Studio', 'Launch social ads']} end={<span className="ui-chip">4 of 4 generated</span>}>
      <div className="cp">
        <div className="cp__brief">
          <div className="ui-label">Brief</div>
          <div className="cp__prompt">Launch ads for the subscription box. Warm and confident, focused on freshness.</div>
          <div className="cp__opts">
            <span className="ui-chip">Format · 4:5</span>
            <span className="ui-chip">Tone · Warm</span>
            <span className="ui-chip ui-chip--on">Brand kit applied</span>
          </div>
          <div className="ui-label" style={{ marginTop: '0.6em' }}>
            Brand check
          </div>
          {['Logo placement', 'Colour palette', 'Voice & claims'].map((k) => (
            <div key={k} className="cp__check" data-check>
              <span className="ui-check ui-check--done">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              </span>
              <span className="ui-text">{k}</span>
            </div>
          ))}
          <span className="ui-btn ui-btn--lime cp__gen">Generate more</span>
        </div>
        <div className="cp__grid">
          {ads.map((a, i) => (
            <div key={i} className="cp__tile" data-tile>
              <div className={`ad ${a.c}`}>
                <span className="ad__sun" />
                <span className="ad__copy">{a.copy}</span>
                <span className="ad__bag" />
                <span className="ad__cta">{a.cta}</span>
              </div>
              <span className="ui-skel cp__skel" data-skel />
              {i === 1 && (
                <span className="cp__pick mono" data-pick>
                  Top pick
                </span>
              )}
            </div>
          ))}
        </div>
      </div>
    </Win>
  );
}

export function creativeMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const intro = gsap.timeline({ paused: true });
  const tiles = q('[data-tile]');
  intro
    .from(q('.cp__brief > *'), { y: 12, opacity: 0, duration: 0.7, stagger: 0.06, ease: EASE.out }, 0.1)
    .fromTo(q('[data-skel]'), { opacity: 1 }, { opacity: 0, duration: 0.6, stagger: 0.32, ease: EASE.inOut }, 0.9)
    .from(q('[data-tile] .ad'), { scale: 1.08, filter: 'blur(10px)', duration: 1, stagger: 0.32, ease: EASE.out, clearProps: 'filter' }, 0.9)
    .from(q('[data-pick]'), { y: 8, opacity: 0, duration: 0.6, ease: EASE.out }, 2.4)
    .fromTo(tiles[1], { '--ring': 0 }, { '--ring': 1, duration: 0.6 }, 2.3);

  // Loop: the "top pick" ring moves as the studio compares variants.
  const loop = gsap.timeline({ paused: true, repeat: -1, repeatDelay: 1.2 });
  [2, 3, 0, 1].forEach((t, i) => {
    const prev = [1, 2, 3, 0][i];
    loop
      .to(tiles[prev], { '--ring': 0, duration: 0.5, ease: EASE.inOut }, i * 1.8)
      .to(tiles[t], { '--ring': 1, duration: 0.5, ease: EASE.inOut }, i * 1.8 + 0.1)
      .to(tiles[t], { y: -4, duration: 0.5, yoyo: true, repeat: 1, ease: EASE.inOut }, i * 1.8);
  });
  return { intro, loop };
}
