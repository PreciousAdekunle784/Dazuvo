import { useRef } from 'react';
import { gsap, useGSAP, EASE, MQ } from '../motion/gsap';
import { WaitlistForm } from '../components/WaitlistForm';
import { Check } from '../components/Icons';

/** Orbiting outputs echo the hero: the same product, still working. */
const orbit = [
  { cls: 'fc-o--1', label: 'Objective understood', kind: 'ok' },
  { cls: 'fc-o--2', label: 'Plan ready for review', kind: 'warn' },
  { cls: 'fc-o--3', label: 'Variant B · top pick', kind: 'ad' },
  { cls: 'fc-o--4', label: 'Insight: freshness wins', kind: 'dot' },
  { cls: 'fc-o--5', label: 'Report sent to team', kind: 'ok' },
];

export function FinalCta() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) return;
        const tl = gsap.timeline({ scrollTrigger: { trigger: el, start: 'top 65%', once: true } });
        tl.from(q('.fc-floor'), { opacity: 0, duration: 1.6 }, 0)
          .from(q('.fc-copy > *'), { y: 30, opacity: 0, filter: 'blur(8px)', duration: 1.1, stagger: 0.09, ease: EASE.out, clearProps: 'filter' }, 0.1)
          .from(q('.fc-o'), { scale: 0.6, opacity: 0, y: 40, duration: 1.4, stagger: 0.1, ease: EASE.lift }, 0.5);

        if (desktop) {
          const layers = q('.fc-o') as HTMLElement[];
          const xs = layers.map((l) => gsap.quickTo(l, 'x', { duration: 1.4, ease: EASE.out }));
          const ys = layers.map((l) => gsap.quickTo(l, 'y', { duration: 1.4, ease: EASE.out }));
          const onMove = (e: PointerEvent) => {
            if (e.pointerType !== 'mouse') return;
            const r = el.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width - 0.5;
            const py = (e.clientY - r.top) / r.height - 0.5;
            layers.forEach((_, i) => {
              const d = 14 + (i % 3) * 10;
              xs[i](px * d);
              ys[i](py * d);
            });
          };
          el.addEventListener('pointermove', onMove);
          return () => el.removeEventListener('pointermove', onMove);
        }
      });
    },
    { scope: root },
  );

  return (
    <section className="final" id="access" ref={root} aria-labelledby="fc-title">
      <div className="fc-bg" aria-hidden="true">
        <div className="fc-floor" />
        <div className="fc-horizon" />
      </div>
      <div className="fc-orbit" aria-hidden="true">
        {orbit.map((o) => (
          <div key={o.label} className={`fc-o ${o.cls}`}>
            <div className="float">
              <div className="ui ui-card fc-chip">
                {o.kind === 'ok' && (
                  <span className="fc-chip__ok">
                    <Check />
                  </span>
                )}
                {o.kind === 'warn' && <span className="fc-chip__ok fc-chip__ok--warn">!</span>}
                {o.kind === 'dot' && <span className="ins__glyph" />}
                {o.kind === 'ad' && (
                  <span className="ad ad--b fc-chip__ad">
                    <span className="ad__sun" />
                    <span className="ad__bag" />
                  </span>
                )}
                <span>{o.label}</span>
              </div>
            </div>
          </div>
        ))}
      </div>

      <div className="wrap fc-inner">
        <div className="fc-copy">
          <p className="eyebrow">Early access</p>
          <h2 id="fc-title" className="display fc-title">
            The Future of Marketing Is <span className="accent">More Intelligent.</span>
          </h2>
          <p className="lead">
            Build smarter strategies, create better campaigns and move your business forward with DAZUVO.
          </p>
          <WaitlistForm />
          <a href="#platform" className="fc-secondary">
            Discover the Platform
          </a>
        </div>
      </div>
    </section>
  );
}
