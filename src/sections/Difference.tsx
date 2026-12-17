import { useRef } from 'react';
import { gsap, useGSAP, EASE, MQ } from '../motion/gsap';

const principles = [
  {
    tag: 'Context',
    title: 'Connected marketing intelligence',
    desc: 'Research, strategy, creative and results inform each other, instead of living in separate tools that never talk.',
  },
  {
    tag: 'Workflow',
    title: 'Unified creative and execution',
    desc: 'Go from brief to assets to launch in one place — no exporting, re-uploading or re-explaining your brand.',
  },
  {
    tag: 'Speed',
    title: 'Faster decision-making',
    desc: 'Insights arrive with a recommended next step attached, so time goes into deciding rather than compiling reports.',
  },
  {
    tag: 'Evidence',
    title: 'Data-informed optimization',
    desc: 'Every recommendation shows the data behind it. You see why — and you approve what changes.',
  },
  {
    tag: 'Scale',
    title: 'Workflows that scale with you',
    desc: 'Repeatable workflows let a small team run more campaigns without adding more chaos.',
  },
  {
    tag: 'Evolve',
    title: 'Designed to evolve with the business',
    desc: 'New capabilities join the same shared context, so the system becomes more useful as it — and you — grow.',
  },
];

export function Difference() {
  const root = useRef<HTMLElement>(null);
  useGSAP(
    () => {
      const q = gsap.utils.selector(root.current!);
      const mm = gsap.matchMedia();
      mm.add(MQ.motion, () => {
        gsap.from(q('.df-intro > *'), {
          y: 24,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          scrollTrigger: { trigger: q('.df-intro')[0], start: 'top 80%', once: true },
        });
        (q('.df-item') as HTMLElement[]).forEach((item) => {
          gsap
            .timeline({ scrollTrigger: { trigger: item, start: 'top 86%', once: true } })
            .fromTo(item, { '--line': 0 }, { '--line': 1, duration: 1.1, ease: EASE.inOut }, 0)
            .from(item.children, { y: 18, opacity: 0, duration: 0.8, stagger: 0.06, ease: EASE.out }, 0.15);
        });
        gsap.from(q('.df-fig'), {
          y: 30,
          opacity: 0,
          duration: 1.1,
          stagger: 0.12,
          ease: EASE.out,
          scrollTrigger: { trigger: q('.df-figs')[0], start: 'top 85%', once: true },
        });
      });
    },
    { scope: root },
  );

  return (
    <section className="section difference" id="about" ref={root} aria-labelledby="df-title">
      <div className="wrap df-grid">
        <div className="df-intro">
          <p className="eyebrow">About DAZUVO</p>
          <h2 id="df-title" className="h2">
            More Than Another AI Tool. A Smarter Marketing Infrastructure.
          </h2>
          <p className="lead">
            Most AI tools do one task in isolation. DAZUVO is being built as connected infrastructure — an intelligent marketing
            department that researches, plans, creates, executes and learns in one place, with people in control of every
            decision that matters.
          </p>
          <div className="df-figs">
            <div className="df-fig">
              <span className="df-fig__n">8</span>
              <span className="df-fig__l">capability areas, designed as one system</span>
            </div>
            <div className="df-fig">
              <span className="df-fig__n">1</span>
              <span className="df-fig__l">shared context that every capability uses</span>
            </div>
          </div>
        </div>
        <ul className="df-list">
          {principles.map((p) => (
            <li key={p.tag} className="df-item">
              <span className="df-tag mono">{p.tag}</span>
              <h3 className="df-title">{p.title}</h3>
              <p className="df-desc">{p.desc}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
