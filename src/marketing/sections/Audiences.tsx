import { useRef } from 'react';
import { gsap, EASE, DUR } from '../motion/gsap';
import { mask, panel, rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

const audiences = [
  {
    role: 'Entrepreneurs & business owners',
    today: 'Marketing happens after everything else — when there’s time.',
    with: 'A clear weekly plan, with campaigns and assets ready for you to approve.',
  },
  {
    role: 'Marketing teams',
    today: 'Briefs, assets and data spread across a dozen tools and threads.',
    with: 'One shared context, from the first insight to the final report.',
  },
  {
    role: 'Marketing agencies',
    today: 'Every new client means another stack, another login, another brand to learn.',
    with: 'A workspace per client, each with its own brand voice and history.',
  },
  {
    role: 'Growth teams',
    today: 'Experiments take weeks to plan, launch and read.',
    with: 'More test ideas, faster setup, and results explained in plain language.',
  },
  {
    role: 'Freelance marketers',
    today: 'You’re the strategist, the designer, the copywriter and the analyst.',
    with: 'A research and production partner on every project you take on.',
  },
  {
    role: 'Enterprise organizations',
    today: 'Keeping brand and messaging consistent across teams and regions is hard.',
    with: 'Shared brand rules and approval steps built into every workflow.',
  },
];

export function Audiences() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ el, q, desktop }) => {
    if (desktop) panel(el);

    q('.aud').forEach((row) => {
      const tl = gsap.timeline();
      rule(row.querySelector('.aud__rule'), tl, 0);
      mask(row.querySelector('.aud__role'), tl, 0.1);
      rise(row.querySelector('.aud__today'), tl, 0.22, 12);
      // The "after" arrives a beat later, moving in the direction of reading.
      tl.fromTo(
        row.querySelector('.aud__with'),
        { x: -18, opacity: 0 },
        { x: 0, opacity: 1, duration: DUR.base, ease: EASE.settle },
        0.42,
      );
      onEnter(row, tl, 'top 86%');
    });
  });

  return (
    <section className="section paper audiences" id="audiences" ref={root} aria-labelledby="aud-title">
      <div className="wrap">
        <header className="split-head" data-head>
          <div>
            <p className="label">Who it’s for</p>
            <h2 className="h2" id="aud-title">
              <span className="ln">Built for the People</span> <span className="ln">Who Build Businesses.</span>
            </h2>
          </div>
          <p className="lead" data-follow>
            Whoever owns the marketing, the problem is the same: too much of the job is moving work between tools.
          </p>
        </header>

        <div className="auds" role="table" aria-label="How DAZUVO changes the work for each audience">
          <div className="auds__cols" role="row">
            <span role="columnheader">Who</span>
            <span role="columnheader">Today</span>
            <span role="columnheader">With DAZUVO</span>
          </div>
          {audiences.map((a) => (
            <div key={a.role} className="aud" role="row">
              <span className="aud__rule" aria-hidden="true" />
              <span className="aud__mask" role="rowheader">
                <h3 className="aud__role">{a.role}</h3>
              </span>
              <p className="aud__today" role="cell">
                <span className="aud__k">Today</span>
                {a.today}
              </p>
              <p className="aud__with" role="cell">
                <span className="aud__k">With DAZUVO</span>
                {a.with}
              </p>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
