import { useRef } from 'react';
import { gsap, ScrollTrigger, EASE, DUR } from '../motion/gsap';
import { mask, rise, rule, onEnter } from '../motion/reveal';
import { useSectionMotion } from '../motion/useSectionMotion';

type Step = { word: string; does: string; you: string };

const steps: Step[] = [
  {
    word: 'Understand',
    does: 'You describe the objective in plain language. DAZUVO turns it into goals, constraints and the questions that still need answers.',
    you: 'Answer what it can’t know.',
  },
  {
    word: 'Research',
    does: 'It studies your market, competitors and audience: who your customers are, what they care about, and where competitors are quiet.',
    you: 'Add what you know that the data doesn’t.',
  },
  {
    word: 'Strategize',
    does: 'It drafts positioning, an offer and a channel plan from the research, with the reasoning written out.',
    you: 'Challenge it, change it, approve it.',
  },
  {
    word: 'Create',
    does: 'It produces ad concepts, social posts, copy and video scripts in your brand voice, based on the approved strategy.',
    you: 'Choose, edit and sign off the assets.',
  },
  {
    word: 'Structure',
    does: 'It maps out campaigns, audiences and the journey from first click to conversion, including landing pages and follow-up.',
    you: 'Approve before anything goes live.',
  },
  {
    word: 'Optimize',
    does: 'It reads the results, explains what is working and recommends the next change.',
    you: 'Decide what to apply.',
  },
];

const n2 = (i: number) => String(i + 1).padStart(2, '0');

export function HowItWorks() {
  const root = useRef<HTMLElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);

  useSectionMotion(root, ({ q, desktop }) => {
    if (!desktop) {
      // Stacked list: each step arrives like a capability row.
      q('.how__item').forEach((item) => {
        const tl = gsap.timeline();
        rule(item.querySelector('.how__item-rule'), tl, 0);
        mask(item.querySelector('.how__item-word'), tl, 0.1);
        rise(item.querySelectorAll('.how__item-n, .how__item-text > *'), tl, 0.25, 12);
        onEnter(item, tl, 'top 86%');
      });
      return;
    }

    // Pinned stage: one word per step, like the reference's single-word scenes.
    // Scroll position picks the step; each change plays a timed hand-off (the
    // outgoing word recedes, the next sharpens in), in the direction of travel.
    const track = trackRef.current!;
    const words = q('.beat__word');
    const details = q('.beat__detail');
    const railItems = q('.rail__item');
    const counter = q('.beat__count-n')[0];
    let cur = 0;

    gsap.set([...words, ...details], { autoAlpha: 0 });
    gsap.set([words[0], details[0]], { autoAlpha: 1 });

    const show = (next: number) => {
      if (next === cur) return;
      const dir = next > cur ? 1 : -1;
      const pw = words[cur];
      const pd = details[cur];
      gsap.killTweensOf([pw, pd, words[next], details[next]]);
      gsap.to(pw, { yPercent: -24 * dir, scale: 0.97, autoAlpha: 0, filter: 'blur(6px)', duration: DUR.exit, ease: EASE.exit });
      gsap.to(pd, { y: -10 * dir, autoAlpha: 0, duration: 0.3, ease: EASE.exit });
      gsap.fromTo(
        words[next],
        { yPercent: 40 * dir, scale: 1, autoAlpha: 0, filter: 'blur(12px)' },
        { yPercent: 0, autoAlpha: 1, filter: 'blur(0px)', duration: DUR.base, ease: EASE.settle, delay: 0.12, clearProps: 'filter' },
      );
      gsap.fromTo(
        details[next],
        { y: 18 * dir, autoAlpha: 0 },
        { y: 0, autoAlpha: 1, duration: DUR.base, ease: EASE.settle, delay: 0.24 },
      );
      railItems.forEach((r, i) => r.classList.toggle('is-on', i === next));
      counter.textContent = n2(next);
      cur = next;
    };

    ScrollTrigger.create({
      trigger: track,
      start: 'top top',
      end: 'bottom bottom',
      onUpdate: (self) => {
        track.style.setProperty('--p', self.progress.toFixed(4));
        show(Math.min(steps.length - 1, Math.floor(self.progress * steps.length)));
      },
    });

    return () => {
      railItems.forEach((r, i) => r.classList.toggle('is-on', i === 0));
      counter.textContent = n2(0);
    };
  });

  /** Rail shortcut for pointer users: scroll to the middle of a step's range. */
  const goTo = (i: number) => {
    const track = trackRef.current;
    if (!track) return;
    const top = track.getBoundingClientRect().top + window.scrollY;
    const range = track.offsetHeight - window.innerHeight;
    window.scrollTo({ top: top + ((i + 0.5) / steps.length) * range, behavior: 'smooth' });
  };

  return (
    <section className="section how" id="how-it-works" ref={root} aria-labelledby="how-title">
      <div className="wrap">
        <header className="split-head" data-head>
          <div>
            <p className="label">How it works</p>
            <h2 className="h2" id="how-title">
              <span className="ln">From Idea to Execution.</span>{' '}
              <span className="ln">Without the Operational Chaos.</span>
            </h2>
          </div>
          <p className="lead" data-follow>
            This is how DAZUVO is designed to take one objective through to a running campaign. At every step it does
            the groundwork. You make the decisions.
          </p>
        </header>
      </div>

      {/* Full content for everyone: the visible layout on mobile and with reduced motion,
          and the screen-reader version whenever the pinned stage below is shown. */}
      <ol className="how__list wrap">
        {steps.map((s, i) => (
          <li key={s.word} className="how__item">
            <span className="how__item-rule" aria-hidden="true" />
            <span className="how__item-n" aria-hidden="true">
              {n2(i)}
            </span>
            <span className="how__item-mask">
              <h3 className="how__item-word">{s.word}</h3>
            </span>
            <div className="how__item-text">
              <p>{s.does}</p>
              <p className="how__you">
                <span>Your part</span> {s.you}
              </p>
            </div>
          </li>
        ))}
      </ol>

      <div className="how__track" ref={trackRef} aria-hidden="true" style={{ ['--n' as string]: steps.length }}>
        <div className="how__stage">
          <div className="wrap how__stage-grid">
            <div className="rail">
              <ol>
                {steps.map((s, i) => (
                  <li key={s.word}>
                    <button
                      type="button"
                      tabIndex={-1}
                      className={`rail__item ${i === 0 ? 'is-on' : ''}`}
                      onClick={() => goTo(i)}
                    >
                      <span className="rail__n">{n2(i)}</span>
                      {s.word}
                    </button>
                  </li>
                ))}
              </ol>
              <span className="rail__progress" />
            </div>

            <div className="beat">
              <p className="beat__count">
                Step <span className="beat__count-n">01</span> / {n2(steps.length - 1)}
              </p>
              <div className="beat__words">
                {steps.map((s) => (
                  <p key={s.word} className="beat__word">
                    {s.word}.
                  </p>
                ))}
              </div>
              <div className="beat__details">
                {steps.map((s) => (
                  <div key={s.word} className="beat__detail">
                    <p className="beat__does">{s.does}</p>
                    <p className="how__you">
                      <span>Your part</span> {s.you}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      </div>

      <p className="how__note wrap">
        Some of these steps depend on capabilities that are still in development. The status of each one is listed
        under Capabilities.
      </p>
    </section>
  );
}
