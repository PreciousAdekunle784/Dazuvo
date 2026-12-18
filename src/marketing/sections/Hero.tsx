import { useRef } from 'react';
import { ArrowRight } from '../components/Icons';
import { capabilities } from '../config/capabilities';
import { gsap, useGSAP, MQ } from '../motion/gsap';
import { statement, rise, rule } from '../motion/reveal';

export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      (window as unknown as { __dzMotionReady: boolean }).__dzMotionReady = true;

      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion }, (ctx) => {
        document.documentElement.classList.remove('motion'); // GSAP owns the hero from here
        if (!(ctx.conditions as { motion: boolean }).motion) return;

        const nav = document.querySelector('.nav');

        // Opening: a camera pull-back. The whole composition settles from slightly
        // close to its resting scale while the statement sharpens line by line.
        const tl = gsap.timeline({ delay: 0.1 });
        tl.fromTo(q('[data-pull]'), { scale: 1.07 }, { scale: 1, duration: 1.9, ease: 'expo.out' }, 0);
        rise(q('[data-hero="label"]'), tl, 0.05, 12);
        statement(q('.hero__title .ln'), tl, 0.14);
        rise(q('[data-hero="lead"]'), tl, 0.66);
        rise(q('[data-hero="ctas"] > *'), tl, 0.78);
        rule(q('.hero__index-rule'), tl, 0.85);
        rise(q('.hero__index-label, .hero__index li'), tl, 1.0, 10);
        if (nav) tl.fromTo(nav, { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: 1, ease: 'expo.out', clearProps: 'transform,opacity' }, 0.45); // a leftover transform would trap the fixed mobile sheet

        // Exit: as the next section arrives, this scene recedes and dims — the
        // reference's hand-off between scenes, driven by scroll.
        gsap.to(q('[data-recede]'), {
          scale: 0.94,
          opacity: 0,
          yPercent: -6,
          ease: 'none',
          scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true },
        });
      });
    },
    { scope: root },
  );

  return (
    <section className="hero" id="top" ref={root} aria-labelledby="hero-title">
      <div className="hero__body" data-recede>
        <div className="hero__inner wrap" data-pull>
          <p className="label" data-hero="label">
            One intelligent ecosystem. Every stage of marketing.
          </p>
          <h1 className="hero__title" id="hero-title">
            <span className="ln">Your Entire Marketing Engine.</span>{' '}
            <span className="ln ln--accent">
              Powered by <em className="accent">Intelligence.</em>
            </span>
          </h1>
          <p className="hero__lead" data-hero="lead">
            Research, strategize, create, launch and optimize your marketing from one platform — built to help
            businesses move faster and make better decisions.
          </p>
          <div className="hero__ctas" data-hero="ctas">
            <a href="#platform" className="btn btn--primary">
              Explore DAZUVO <ArrowRight />
            </a>
            <a href="#capabilities" className="btn btn--ghost">
              See What It Can Do
            </a>
          </div>
        </div>
      </div>

      <nav className="hero__index wrap" aria-label="Capabilities">
        <span className="hero__index-rule" aria-hidden="true" />
        <div className="hero__index-row" data-hero="index">
          <p className="hero__index-label">Eight connected capabilities</p>
          <ul>
            {capabilities.map((c) => (
              <li key={c.id}>
                <a href={`#cap-${c.id}`}>{c.short}</a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
    </section>
  );
}
