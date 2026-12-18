import { useRef } from 'react';
import { gsap, EASE, DUR } from '../motion/gsap';
import { rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

type Mod = { name: string; line: string; produces: string[]; passesTo: string };

const modules: Mod[] = [
  {
    name: 'Research',
    line: 'Understands your market, competitors and audience.',
    produces: ['Audience profiles', 'Competitor map', 'Opportunities'],
    passesTo: 'Strategy',
  },
  {
    name: 'Strategy',
    line: 'Turns research into positioning, an offer and a plan.',
    produces: ['Positioning', 'Channel plan', 'Campaign calendar'],
    passesTo: 'Creative, Advertising',
  },
  {
    name: 'Creative',
    line: 'Produces graphics, copy and video concepts in your brand voice.',
    produces: ['Ad concepts', 'Social posts', 'Video scripts'],
    passesTo: 'Advertising, Funnels',
  },
  {
    name: 'Advertising',
    line: 'Structures campaigns and guides where budget goes.',
    produces: ['Campaign structure', 'Creative per audience', 'Budget guidance'],
    passesTo: 'Funnels, Analytics',
  },
  {
    name: 'Funnels',
    line: 'Builds landing pages and the journey after the click.',
    produces: ['Landing pages', 'Funnel messaging', 'Conversion fixes'],
    passesTo: 'Analytics',
  },
  {
    name: 'Analytics',
    line: 'Reads results and explains what to change next.',
    produces: ['Performance summaries', 'Reports', 'Recommendations'],
    passesTo: 'Research, Strategy',
  },
];

export function Solution() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ q, desktop }) => {
    const cards = q('.mod');
    const row = q('.mods')[0];

    if (desktop) {
      // The reference's card fan: modules sweep in from depth, angled toward the
      // centre, and settle into one flat row. Transforms are cleared afterwards.
      const mid = (cards.length - 1) / 2;
      const tl = gsap.timeline();
      tl.fromTo(
        cards,
        {
          opacity: 0,
          z: -420,
          y: 40,
          xPercent: (i: number) => (mid - i) * 48,
          rotationY: (i: number) => (i - mid) * -10,
        },
        {
          opacity: 1,
          z: 0,
          y: 0,
          xPercent: 0,
          rotationY: 0,
          duration: 1.6,
          ease: EASE.settle,
          stagger: { each: 0.07, from: 'center' },
          clearProps: 'transform',
        },
      );
      // Each card's content follows its card, in the same centre-out order.
      tl.fromTo(
        q('.mod__body'),
        { opacity: 0, y: 12 },
        { opacity: 1, y: 0, duration: DUR.base, ease: EASE.settle, stagger: { each: 0.07, from: 'center' } },
        0.3,
      );
      onEnter(row, tl, 'top 82%');
    } else {
      const tl = gsap.timeline();
      rise(cards, tl, 0, 24);
      onEnter(row, tl, 'top 85%');
    }

    const loop = q('.platform__loop')[0];
    const tl = gsap.timeline();
    rule(q('.platform__loop-rule'), tl, 0);
    rise(loop.querySelectorAll('p'), tl, 0.2);
    onEnter(loop, tl, 'top 88%');
  });

  return (
    <section className="section platform" id="platform" ref={root} aria-labelledby="platform-title">
      <div className="wrap">
        <header className="split-head" data-head>
          <div>
            <p className="label">The platform</p>
            <h2 className="h2" id="platform-title">
              <span className="ln">One Platform.</span> <span className="ln">A More Intelligent Way to Market.</span>
            </h2>
          </div>
          <p className="lead" data-follow>
            DAZUVO is built from connected modules. Each handles one part of the job, and all of them work from the
            same context: your business, your audience, your brand and your results.
          </p>
        </header>

        <ol className="mods">
          {modules.map((m, i) => (
            <li key={m.name} className="mod">
              <div className="mod__body">
                <span className="mod__n" aria-hidden="true">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <h3 className="mod__name">{m.name}</h3>
                <p className="mod__line">{m.line}</p>
                <div className="mod__produces">
                  <span className="mod__k">Produces</span>
                  <ul>
                    {m.produces.map((p) => (
                      <li key={p}>{p}</li>
                    ))}
                  </ul>
                </div>
                <p className="mod__to">
                  <span className="mod__k">Passes to</span> {m.passesTo}
                </p>
              </div>
            </li>
          ))}
        </ol>

        <div className="platform__loop">
          <span className="platform__loop-rule" aria-hidden="true" />
          <p className="platform__loop-k">The loop</p>
          <p className="platform__loop-text">
            Analytics passes results back to Research and Strategy, so each new plan starts from what actually
            happened — not from a blank page.
          </p>
        </div>
      </div>
    </section>
  );
}
