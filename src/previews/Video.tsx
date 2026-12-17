import { gsap, EASE } from '../motion/gsap';
import { Win, type PreviewMotion } from './shared';

const script = [
  { t: '0:00', k: 'Hook', v: 'POV: your coffee was roasted three days ago.' },
  { t: '0:04', k: 'Problem', v: 'Supermarket beans can sit on shelves for months.' },
  { t: '0:08', k: 'Proof', v: 'Orrin roasts every order, then ships it the same week.' },
  { t: '0:12', k: 'Call to action', v: 'Start your first box today.' },
];

export function VideoPreview() {
  return (
    <Win crumbs={['Video & UGC', '15s launch ad']} end={<span className="ui-chip">UGC style · 9:16</span>}>
      <div className="vp">
        <div className="vp__phone">
          <div className="vp__screen" data-screen>
            <div className="vp__scene vp__scene--1 is-on">
              <span className="vp__person" />
              <span className="vp__cap">POV: your coffee was roasted 3 days ago</span>
            </div>
            <div className="vp__scene vp__scene--2">
              <span className="vp__shelf" />
              <span className="vp__cap">Supermarket beans sit for months</span>
            </div>
            <div className="vp__scene vp__scene--3">
              <div className="ad ad--b vp__ad">
                <span className="ad__sun" />
                <span className="ad__bag" />
              </div>
              <span className="vp__cap">Roasted to order. Every order.</span>
            </div>
            <div className="vp__scene vp__scene--4">
              <span className="vp__end">ORRIN</span>
              <span className="vp__endcta">Start your first box</span>
            </div>
            <span className="vp__prog">
              <span data-prog />
            </span>
          </div>
        </div>
        <div className="vp__side">
          <div className="ui-row" style={{ justifyContent: 'space-between' }}>
            <span className="ui-label">Script</span>
            <span className="ui-text" style={{ fontSize: '0.7em' }}>
              Voice: warm, conversational
            </span>
          </div>
          <ol className="vp__script">
            {script.map((s, i) => (
              <li key={s.t} className={`vp__line ${i === 0 ? 'is-on' : ''}`} data-line>
                <span className="mono vp__t">{s.t}</span>
                <span>
                  <span className="vp__k">{s.k}</span>
                  <span className="vp__v">{s.v}</span>
                </span>
              </li>
            ))}
          </ol>
          <div className="vp__timeline">
            <div className="vp__ruler mono">
              <span>0s</span>
              <span>5s</span>
              <span>10s</span>
              <span>15s</span>
            </div>
            <div className="vp__track">
              {[26, 27, 27, 20].map((w, i) => (
                <span key={i} className={`vp__clip vp__clip--${i + 1}`} style={{ flex: w }} />
              ))}
            </div>
            <div className="vp__track vp__track--audio">
              <span className="vp__wave" />
            </div>
            <span className="vp__head" data-head />
          </div>
          <div className="ui-row" style={{ gap: '0.4em', flexWrap: 'wrap' }}>
            <span className="ui-chip ui-chip--on">Captions on</span>
            <span className="ui-chip">3 hook variants</span>
            <span className="ui-chip">Music · Upbeat acoustic</span>
          </div>
        </div>
      </div>
    </Win>
  );
}

export function videoMotion(el: HTMLElement): PreviewMotion {
  const q = gsap.utils.selector(el);
  const intro = gsap.timeline({ paused: true });
  intro
    .from(q('.vp__phone'), { y: 40, rotationX: 14, opacity: 0, duration: 1.3, ease: EASE.lift, transformPerspective: 900 }, 0)
    .from(q('[data-line]'), { x: 16, opacity: 0, duration: 0.7, stagger: 0.08, ease: EASE.out }, 0.3)
    .from(q('.vp__clip'), { scaleX: 0, transformOrigin: 'left center', duration: 0.8, stagger: 0.1, ease: EASE.inOut }, 0.6);

  // Loop: playback. Playhead sweeps; scenes and script lines follow it.
  const scenes = q('.vp__scene') as HTMLElement[];
  const lines = q('[data-line]') as HTMLElement[];
  const SEG = 2.2;
  const loop = gsap.timeline({ paused: true, repeat: -1 });
  loop
    .fromTo(q('[data-head]'), { left: '0%' }, { left: '100%', duration: SEG * 4, ease: 'none' }, 0)
    .fromTo(q('[data-prog]'), { scaleX: 0 }, { scaleX: 1, duration: SEG * 4, ease: 'none', transformOrigin: 'left center' }, 0);
  scenes.forEach((s, i) => {
    loop.call(
      () => {
        scenes.forEach((n, j) => n.classList.toggle('is-on', j === i));
        lines.forEach((n, j) => n.classList.toggle('is-on', j === i));
        gsap.fromTo(s, { scale: 1.06, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.7, ease: EASE.out });
        gsap.fromTo(s.querySelector('.vp__cap, .vp__endcta'), { y: 10, opacity: 0 }, { y: 0, opacity: 1, duration: 0.6, delay: 0.15, ease: EASE.out });
      },
      [],
      i * SEG,
    );
  });
  return { intro, loop };
}
