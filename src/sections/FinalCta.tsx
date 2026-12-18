import { useRef } from 'react';
import { WaitlistForm } from '../components/WaitlistForm';
import { ArrowRight } from '../components/Icons';
import { gsap } from '../motion/gsap';
import { panel, rise, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

export function FinalCta() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ el, q, desktop }) => {
    if (desktop) panel(el, 'inset(0% 3.2% 0% 3.2% round 40px 40px 0 0)');
    const tl = gsap.timeline();
    rise(q('.cta__form, .cta__link'), tl, 0, 20);
    onEnter(q('.cta__form')[0], tl, 'top 90%');
  });

  return (
    <section className="section cta" id="access" ref={root} aria-labelledby="cta-title">
      <div className="wrap cta__inner">
        <header className="cta__head" data-head>
          <p className="label">Early access</p>
          <h2 className="cta__title" id="cta-title">
            <span className="ln">The Future of Marketing</span>{' '}
            <span className="ln ln--accent">
              Is More <em className="accent">Intelligent.</em>
            </span>
          </h2>
          <p className="lead" data-follow>
            Join the early-access list and we’ll email you when DAZUVO is ready for you. Nothing else.
          </p>
        </header>

        <div className="cta__form">
          <WaitlistForm />
        </div>

        <a href="#platform" className="link cta__link">
          Discover the Platform <ArrowRight />
        </a>
      </div>
    </section>
  );
}
