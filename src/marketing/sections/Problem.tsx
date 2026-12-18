import { useRef } from 'react';
import { gsap } from '../motion/gsap';
import { rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

const pains = [
  'Too many disconnected marketing tools',
  'Research that takes days to pull together',
  'Creative that drifts off-brand between channels',
  'Campaigns that are hard to manage in one place',
  'Little visibility into what is actually working',
  'Decisions that wait on manual reports',
  'Repetitive work that eats into strategy time',
];

/** Where each line starts when "scattered", as a fraction of the list width. */
const scatter = [-0.06, 0.16, -0.1, 0.22, 0.04, -0.14, 0.12];

export function Problem() {
  const root = useRef<HTMLElement>(null);

  useSectionMotion(root, ({ q, desktop }) => {
    const rows = q('.problem__row');
    const list = q('.problem__list')[0];

    if (desktop) {
      // Fragmentation → connection, told with the problems themselves: the lines
      // start scattered and dim, and fall into one aligned column as you scroll.
      const w = list.offsetWidth;
      gsap
        .timeline({ scrollTrigger: { trigger: list, start: 'top 88%', end: 'bottom 62%', scrub: 0.6 } })
        .fromTo(
          rows,
          { x: (i: number) => scatter[i] * w, opacity: 0.28 },
          { x: 0, opacity: 1, ease: 'power2.out', stagger: 0.05 },
          0,
        )
        .fromTo(q('.problem__rule'), { scaleX: 0.25, transformOrigin: '0% 50%' }, { scaleX: 1, ease: 'power2.out', stagger: 0.05 }, 0);
    } else {
      const tl = gsap.timeline();
      rule(q('.problem__rule'), tl, 0);
      rise(rows, tl, 0.1, 14);
      onEnter(list, tl, 'top 85%');
    }

    const resolve = q('.problem__resolve')[0];
    const tl = gsap.timeline();
    rule(q('.problem__resolve-mark'), tl, 0);
    rise(resolve.querySelector('p')!, tl, 0.15);
    onEnter(resolve, tl, 'top 85%');
  });

  return (
    <section className="section problem" id="problem" ref={root} aria-labelledby="problem-title">
      <div className="wrap problem__grid">
        <header className="problem__head" data-head>
          <p className="label">The problem</p>
          <h2 className="h2" id="problem-title">
            <span className="ln">Your Marketing Shouldn’t Be</span>{' '}
            <span className="ln">Scattered Across a Dozen Tools.</span>
          </h2>
          <p className="lead" data-follow>
            Most businesses run marketing across separate tools for research, design, ads, email and reporting. None
            of them share what they know, so every step starts from scratch — and connecting them becomes your job.
          </p>
        </header>

        <div className="problem__body">
          <ul className="problem__list">
            {pains.map((p) => (
              <li key={p} className="problem__row">
                <span className="problem__rule" aria-hidden="true" />
                {p}
              </li>
            ))}
          </ul>
          <div className="problem__resolve">
            <span className="problem__resolve-mark" aria-hidden="true" />
            <p>
              DAZUVO brings that work into one system, where each step starts from what the last one learned.
            </p>
          </div>
        </div>
      </div>
    </section>
  );
}
