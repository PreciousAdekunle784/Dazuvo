import { useRef } from 'react';
import { gsap } from '../motion/gsap';
import { count, mask, rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

const figures = [
  { value: 8, label: 'capability areas, designed as one system' },
  { value: 6, label: 'steps from objective to optimization' },
  { value: 1, label: 'shared context every capability works from' },
];

const principles = [
  {
    tag: 'Context',
    title: 'Connected marketing intelligence',
    desc: 'Research, strategy, creative and results inform each other, instead of living in separate tools that never talk.',
  },
  {
    tag: 'Workflow',
    title: 'Creative and execution in one place',
    desc: 'Go from brief to assets to launch without exporting, re-uploading or re-explaining your brand.',
  },
  {
    tag: 'Decisions',
    title: 'Recommendations, not just reports',
    desc: 'Insights arrive with a suggested next step, so time goes into deciding rather than compiling.',
  },
  {
    tag: 'Evidence',
    title: 'Every recommendation shows its reasoning',
    desc: 'You see the data behind a suggestion, and you approve what changes.',
  },
  {
    tag: 'Scale',
    title: 'Workflows that scale with you',
    desc: 'Repeatable workflows let a small team run more campaigns without adding more coordination.',
  },
  {
    tag: 'Evolve',
    title: 'Built to grow with the business',
    desc: 'New capabilities join the same shared context, so the system gets more useful as you use it.',
  },
];

export function Difference() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ q }) => {
    const figs = q('.figs')[0];
    const nums = q('.fig__n');
    const tl = gsap.timeline();
    rule(q('.fig__rule'), tl, 0);
    nums.forEach((n, i) => count(n, tl, 0.1 + i * 0.08));
    rise(q('.fig__label'), tl, 0.3, 10);
    onEnter(figs, tl, 'top 88%');

    q('.principle').forEach((row) => {
      const t = gsap.timeline();
      rule(row.querySelector('.principle__rule'), t, 0);
      rise(row.querySelector('.principle__tag'), t, 0.1, 8);
      mask(row.querySelector('.principle__title'), t, 0.12);
      rise(row.querySelector('.principle__desc'), t, 0.28, 12);
      onEnter(row, t, 'top 88%');
    });

    // Leave the real values in place if this context is reverted mid-count.
    return () => nums.forEach((n) => (n.textContent = n.dataset.value ?? n.textContent));
  });

  return (
    <section className="section about" id="about" ref={root} aria-labelledby="about-title">
      <div className="wrap about__grid">
        <div className="about__intro">
          <header data-head>
            <p className="label">About DAZUVO</p>
            <h2 className="h2" id="about-title">
              <span className="ln">More Than Another AI Tool.</span>{' '}
              <span className="ln">A Smarter Marketing Infrastructure.</span>
            </h2>
            <p className="lead" data-follow>
              Most AI tools do one task in isolation: write a caption, generate an image, summarize a report. DAZUVO is
              being built as the layer underneath — one system that carries context from research to results, with
              people approving the decisions that matter.
            </p>
          </header>

          <dl className="figs">
            {figures.map((f) => (
              <div key={f.label} className="fig">
                <span className="fig__rule" aria-hidden="true" />
                <dt className="fig__n" data-value={f.value}>
                  {f.value}
                </dt>
                <dd className="fig__label">{f.label}</dd>
              </div>
            ))}
          </dl>
        </div>

        <ul className="principles">
          {principles.map((p) => (
            <li key={p.tag} className="principle">
              <span className="principle__rule" aria-hidden="true" />
              <span className="principle__tag">{p.tag}</span>
              <span className="principle__mask">
                <h3 className="principle__title">{p.title}</h3>
              </span>
              <p className="principle__desc">{p.desc}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
