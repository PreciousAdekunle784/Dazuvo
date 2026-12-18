import { useRef } from 'react';
import { EarlyAccessForm } from '../components/EarlyAccessForm';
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
            Create your account and confirm your email. If early-access places are open, you’re in straight away; if they’re full, you join the waitlist and we email you when a place opens.
          </p>
        </header>

        <div className="cta__form">
          <EarlyAccessForm />
        </div>

        <a href="#platform" className="link cta__link">
          Discover the Platform <ArrowRight />
        </a>
      </div>
    </section>
  );
}
