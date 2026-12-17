import { useEffect, useRef, useState, type ReactNode } from 'react';
import { gsap, useGSAP, EASE, MQ, ScrollTrigger } from '../motion/gsap';
import { Check } from '../components/Icons';

type Step = {
  word: string;
  title: string;
  desc: string;
  view: ReactNode;
  lift: ReactNode;
};

const OBJECTIVE = 'Launch our single-origin subscription box and win first-time subscribers in the UK.';

const steps: Step[] = [
  {
    word: 'Understand',
    title: 'DAZUVO understands the objective',
    desc: 'Orrin Coffee describes what they want in plain language. DAZUVO turns it into goals, constraints and questions worth asking.',
    view: (
      <div className="hv">
        <div className="ui-label">New objective</div>
        <div className="hv__prompt">
          <span data-objective>{OBJECTIVE}</span>
          <span className="ui-caret" />
        </div>
        <div className="hv__params">
          {[
            ['Goal', 'New subscriptions'],
            ['Audience', 'UK home brewers'],
            ['Product', 'Subscription box'],
            ['Budget', '£6k / month'],
            ['Timeline', '8 weeks'],
          ].map(([k, v]) => (
            <div key={k} className="hv__param" data-in>
              <span className="ui-label">{k}</span>
              <span className="ui-title">{v}</span>
            </div>
          ))}
          <div className="hv__param hv__param--ask" data-in>
            <span className="ui-label">DAZUVO asks</span>
            <span className="ui-title">Do you ship outside the UK?</span>
          </div>
        </div>
      </div>
    ),
    lift: (
      <div className="ui-card ui-card--signal hl">
        <span className="hl__ok">
          <Check />
        </span>
        <div>
          <div className="ui-title">Objective understood</div>
          <div className="ui-text">5 parameters · 1 question for you</div>
        </div>
      </div>
    ),
  },
  {
    word: 'Research',
    title: 'It researches the market and audience',
    desc: 'Reviews, forums and competitor sites are analyzed to find who the customers are, what they care about and where competitors are quiet.',
    view: (
      <div className="hv">
        <div className="ui-label">Sources</div>
        {[
          ['Customer reviews', '2,340', 100],
          ['Forum threads', '860', 100],
          ['Competitor sites', '14', 100],
          ['Search trends', '12 months', 72],
        ].map(([k, v, p]) => (
          <div key={k as string} className="hv__src" data-in>
            <span className="ui-text">{k}</span>
            <span className="ui-track">
              <span className="ui-fill ui-fill--lime" style={{ ['--v' as string]: `${p}%` }} />
            </span>
            <span className="mono">{v}</span>
          </div>
        ))}
        <div className="ui-label" style={{ marginTop: '0.6em' }}>
          Segments found
        </div>
        <div className="hv__chips" data-in>
          <span className="ui-chip ui-chip--on">Home brewers, 28–44</span>
          <span className="ui-chip">Gift buyers</span>
          <span className="ui-chip">Office managers</span>
        </div>
      </div>
    ),
    lift: (
      <div className="ui-card ui-card--signal hl hl--col">
        <span className="ui-label" style={{ color: 'var(--lime)' }}>
          Opportunity
        </span>
        <div className="ui-title">Freshness is under-claimed</div>
        <div className="ui-text">Competitors lead with price. Customers praise freshness.</div>
      </div>
    ),
  },
  {
    word: 'Strategize',
    title: 'It develops a marketing strategy',
    desc: 'Positioning, offer and channel plan are drafted from the research — with the reasoning visible, so you can challenge and change it.',
    view: (
      <div className="hv">
        <div className="ui-label">Positioning</div>
        <div className="hv__quote" data-in>
          Roasted to order. At your door within days.
        </div>
        <div className="ui-label">Channel plan</div>
        {[
          ['Social', 45],
          ['Search', 25],
          ['Email', 20],
          ['Partnerships', 10],
        ].map(([k, v], i) => (
          <div key={k as string} className="hv__src" data-in>
            <span className="ui-text">{k}</span>
            <span className="ui-track">
              <span className={`ui-fill ${i === 0 ? 'ui-fill--lime' : ''}`} style={{ ['--v' as string]: `${(v as number) * 2}%` }} />
            </span>
            <span className="mono">{v}%</span>
          </div>
        ))}
        <div className="hv__chips" data-in>
          <span className="ui-chip">Offer · First box half price</span>
        </div>
      </div>
    ),
    lift: (
      <div className="ui-card ui-card--signal hl">
        <span className="hl__ok hl__ok--warn">!</span>
        <div>
          <div className="ui-title">Plan ready for your review</div>
          <div className="ui-text">Approve, edit or ask why</div>
        </div>
      </div>
    ),
  },
  {
    word: 'Create',
    title: 'It generates creative concepts and assets',
    desc: 'Ad concepts, social posts, email copy and video scripts are produced on-brand from the strategy — ready for you to refine.',
    view: (
      <div className="hv">
        <div className="ui-row" style={{ justifyContent: 'space-between' }}>
          <span className="ui-label">Launch assets</span>
          <span className="ui-chip ui-chip--ghost">Brand kit applied</span>
        </div>
        <div className="hv__ads">
          {(['a', 'b', 'c'] as const).map((k, i) => (
            <div key={k} className={`ad ad--${k}`} data-in>
              <span className="ad__sun" />
              <span className="ad__copy">{['Fresh from origin.', 'Roasted 3 days ago.', 'Taste the farm.'][i]}</span>
              <span className="ad__bag" />
            </div>
          ))}
        </div>
        <div className="hv__list" data-in>
          <span className="ui-text">12 social posts</span>
          <span className="ui-text">3 email subject lines</span>
          <span className="ui-text">2 video scripts</span>
        </div>
      </div>
    ),
    lift: (
      <div className="hl hl--ad">
        <div className="ad ad--b">
          <span className="ad__sun" />
          <span className="ad__copy">Roasted 3 days before it reaches you.</span>
          <span className="ad__bag" />
          <span className="ad__cta">Try the first box</span>
        </div>
      </div>
    ),
  },
  {
    word: 'Structure',
    title: 'It structures the campaign and journey',
    desc: 'Campaigns, audiences and the path from first click to subscription are mapped out, including the landing page and follow-up.',
    view: (
      <div className="hv">
        <div className="ui-label">Customer journey</div>
        <div className="hv__journey">
          {['Social ad', 'Landing page', 'Taste quiz', 'Checkout', 'Welcome email'].map((n, i) => (
            <div key={n} className={`hv__node ${i === 2 ? 'is-hi' : ''}`} data-in>
              <span className="mono">{String(i + 1).padStart(2, '0')}</span>
              <span className="ui-title">{n}</span>
            </div>
          ))}
        </div>
        <div className="hv__chips" data-in>
          <span className="ui-chip">3 ad sets</span>
          <span className="ui-chip">2 audiences</span>
          <span className="ui-chip ui-chip--on">Quiz personalizes the first box</span>
        </div>
      </div>
    ),
    lift: (
      <div className="ui-card hl hl--page">
        <span className="ui-label">Landing page</span>
        <span className="hl__l" style={{ width: '70%', background: 'var(--text)' }} />
        <span className="hl__l" style={{ width: '90%' }} />
        <span className="hl__l" style={{ width: '60%' }} />
        <span className="hl__btn" />
      </div>
    ),
  },
  {
    word: 'Optimize',
    title: 'It analyzes results and finds improvements',
    desc: 'Performance is read continuously. DAZUVO explains what is working and recommends the next change — you decide what to apply.',
    view: (
      <div className="hv">
        <div className="ui-row" style={{ justifyContent: 'space-between' }}>
          <span className="ui-label">Week 3 · subscriptions</span>
          <span className="ui-up">▲ 18% week on week</span>
        </div>
        <svg className="ui-chart hv__chart" viewBox="0 0 300 90" aria-hidden="true" data-in>
          <line className="grid" x1="0" x2="300" y1="88" y2="88" />
          <path className="line line--muted" d="M2 70 C 60 68, 120 64, 180 62 S 260 58, 298 56" />
          <path className="line" d="M2 78 C 60 74, 110 62, 160 50 S 240 22, 298 12" />
        </svg>
        {[
          ['Shift 15% budget to freshness ads', 'Needs approval'],
          ['Test a one-page mobile checkout', 'Drafted'],
          ['Pause the price-led variant', 'Needs approval'],
        ].map(([k, v]) => (
          <div key={k} className="hv__rec" data-in>
            <span className="ui-text">{k}</span>
            <span className={`ui-chip ${v === 'Drafted' ? '' : 'ui-chip--ghost'}`}>{v}</span>
          </div>
        ))}
      </div>
    ),
    lift: (
      <div className="ui-card ui-card--signal hl hl--col">
        <span className="ui-label" style={{ color: 'var(--lime)' }}>
          Recommendation
        </span>
        <div className="ui-title">Freshness ads convert better</div>
        <div className="ui-row" style={{ gap: '0.4em', marginTop: '0.3em' }}>
          <span className="ui-btn ui-btn--lime">Approve</span>
          <span className="ui-btn">Review</span>
        </div>
      </div>
    ),
  },
];

export function HowItWorks() {
  const root = useRef<HTMLElement>(null);
  const [step, setStep] = useState(0);
  const stepRef = useRef(0);
  const animate = useRef<((from: number, to: number) => void) | null>(null);
  const triggerRef = useRef<ScrollTrigger | null>(null);

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      const track = q('.hw-track')[0] as HTMLElement;

      // Scroll position → active step (works for every motion preference).
      const st = ScrollTrigger.create({
        trigger: track,
        start: 'top top',
        end: 'bottom bottom',
        onUpdate: (self) => {
          el.style.setProperty('--hw-p', self.progress.toFixed(4));
          const i = Math.min(steps.length - 1, Math.floor(self.progress * steps.length * 0.999 + 0.0001));
          if (i !== stepRef.current) {
            const from = stepRef.current;
            stepRef.current = i;
            setStep(i);
            animate.current?.(from, i);
          }
        },
      });
      triggerRef.current = st;

      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) {
          animate.current = null;
          return;
        }
        el.classList.add('is-motion'); // GSAP owns visibility (enables cross-fades)
        const words = (q('.hw-beat') as HTMLElement[]).sort((a, b) => Number(a.dataset.i) - Number(b.dataset.i));
        const views = q('.hw-view') as HTMLElement[];
        const lifts = q('.hw-lift') as HTMLElement[];
        const panel = q('.hw-panel')[0] as HTMLElement;
        const objective = q('[data-objective]')[0] as HTMLElement;

        const typeObjective = () =>
          gsap.fromTo(
            { n: 0 },
            { n: 0 },
            {
              n: OBJECTIVE.length,
              duration: 1.6,
              ease: 'none',
              onUpdate() {
                objective.textContent = OBJECTIVE.slice(0, Math.round(this.targets()[0].n));
              },
            },
          );

        animate.current = (from, to) => {
          const dir = to > from ? 1 : -1;
          // Outgoing
          gsap.to(words[from], { y: -40 * dir, opacity: 0, filter: 'blur(10px)', duration: 0.5, ease: EASE.exit, overwrite: true });
          gsap.to(views[from], { y: -18 * dir, opacity: 0, duration: 0.4, ease: EASE.exit, overwrite: true });
          gsap.to(lifts[from], { x: 0, y: 0, scale: 0.6, opacity: 0, duration: 0.45, ease: EASE.exit, overwrite: true });
          // Incoming
          gsap.fromTo(
            words[to],
            { y: 50 * dir, opacity: 0, filter: 'blur(14px)' },
            { y: 0, opacity: 1, filter: 'blur(0px)', duration: 1.1, delay: 0.15, ease: EASE.out, overwrite: true },
          );
          gsap.fromTo(views[to], { y: 26 * dir, opacity: 0 }, { y: 0, opacity: 1, duration: 0.9, delay: 0.25, ease: EASE.out, overwrite: true });
          gsap.fromTo(
            views[to].querySelectorAll('[data-in], .ui-fill'),
            { y: 12, opacity: 0 },
            { y: 0, opacity: 1, duration: 0.7, delay: 0.35, stagger: 0.06, ease: EASE.out },
          );
          // The step's output lifts out of the panel (the reference's card-out-of-device moment)
          const l = lifts[to];
          gsap.fromTo(
            l,
            { x: l.dataset.side === 'r' ? -140 : 140, y: 60, scale: 0.55, opacity: 0 },
            { x: 0, y: 0, scale: 1, opacity: 1, duration: 1.4, delay: 0.55, ease: EASE.lift, overwrite: true },
          );
          // Panel turns slightly toward the active beat word
          if (desktop) {
            gsap.to(panel, { rotationY: to % 2 === 0 ? 7 : -7, duration: 1.4, ease: EASE.inOut });
            gsap.fromTo(panel, { scale: 0.975 }, { scale: 1, duration: 1.2, ease: EASE.out });
          }
          if (to === 0) typeObjective();
        };

        // Initial state: only step 0 visible
        words.forEach((w, i) => i && gsap.set(w, { opacity: 0 }));
        views.forEach((v, i) => i && gsap.set(v, { opacity: 0 }));
        lifts.forEach((v, i) => i && gsap.set(v, { opacity: 0 }));
        if (desktop) gsap.set(panel, { rotationY: 7, transformPerspective: 1400 });

        // Head reveal + the first step plays as the stage arrives
        gsap.from(q('.hw-head > *'), {
          y: 24,
          opacity: 0,
          duration: 1,
          stagger: 0.08,
          scrollTrigger: { trigger: q('.hw-head')[0], start: 'top 85%', once: true },
        });
        const first = gsap.timeline({ scrollTrigger: { trigger: track, start: 'top 70%', once: true } });
        first
          .from(panel, { y: 80, opacity: 0, duration: 1.4, ease: EASE.lift }, 0)
          .from(words[0], { y: 50, opacity: 0, filter: 'blur(14px)', duration: 1.1, ease: EASE.out }, 0.2)
          .add(typeObjective(), 0.5)
          .from(views[0].querySelectorAll('[data-in]'), { y: 12, opacity: 0, duration: 0.7, stagger: 0.07, ease: EASE.out }, 1.6)
          .from(lifts[0], { x: -140, y: 60, scale: 0.55, opacity: 0, duration: 1.4, ease: EASE.lift }, 2.0);

        return () => {
          animate.current = null;
          objective.textContent = OBJECTIVE;
          el.classList.remove('is-motion');
        };
      });

      return () => st.kill();
    },
    { scope: root },
  );

  // Without motion (or before GSAP), visibility is class-driven.
  useEffect(() => {
    root.current?.style.setProperty('--hw-step', String(step));
  }, [step]);

  const goTo = (i: number) => {
    const st = triggerRef.current;
    if (!st) return;
    const y = st.start + ((i + 0.5) / steps.length) * (st.end - st.start);
    const reduce = window.matchMedia(MQ.reduce).matches;
    window.scrollTo({ top: y, behavior: reduce ? 'auto' : 'smooth' });
  };

  return (
    <section className="how" id="how-it-works" ref={root} aria-labelledby="how-title">
      <div className="wrap section how__intro">
        <div className="section-head hw-head">
          <p className="eyebrow">How it works</p>
          <h2 id="how-title" className="h2">
            From Idea to Execution. Without the Operational Chaos.
          </h2>
          <p className="lead">
            Follow one fictional business — Orrin Coffee — from a single sentence to a running, improving campaign. DAZUVO does the
            heavy lifting at every step. You review and approve every decision that matters.
          </p>
        </div>
      </div>

      <ol className="sr-only">
        {steps.map((s, i) => (
          <li key={s.word}>
            <h3>
              Step {i + 1}: {s.title}
            </h3>
            <p>{s.desc}</p>
          </li>
        ))}
      </ol>

      <div className="hw-track" style={{ ['--n' as string]: steps.length }}>
        <div className="hw-sticky">
          <div className="wrap hw-stage">
            <div className="hw-col hw-col--l" aria-hidden="true">
              {steps.map((s, i) =>
                i % 2 === 0 ? <Beat key={s.word} s={s} i={i} active={i === step} /> : null,
              )}
            </div>

            <div className="hw-center" aria-hidden="true">
              <div className="hw-panel ui-win ui">
                <div className="ui-bar">
                  <span className="ui-bar__mark" />
                  <span className="ui-crumb">
                    <b>Orrin Coffee</b>
                    <i>/</i>
                    <span>Subscription launch</span>
                  </span>
                  <span className="ui-bar__end mono" style={{ fontSize: '0.85em' }}>
                    Step {step + 1} of {steps.length}
                  </span>
                </div>
                <div className="hw-views">
                  {steps.map((s, i) => (
                    <div key={s.word} className={`hw-view ${i === step ? 'is-on' : ''}`}>
                      {s.view}
                    </div>
                  ))}
                </div>
                {steps.map((s, i) => (
                  <div
                    key={s.word}
                    className={`hw-lift hw-lift--${i % 2 === 0 ? 'r' : 'l'} ${i === step ? 'is-on' : ''}`}
                    data-side={i % 2 === 0 ? 'r' : 'l'}
                  >
                    {s.lift}
                  </div>
                ))}
              </div>
            </div>

            <div className="hw-col hw-col--r" aria-hidden="true">
              {steps.map((s, i) =>
                i % 2 === 1 ? <Beat key={s.word} s={s} i={i} active={i === step} /> : null,
              )}
            </div>

            <nav className="hw-rail" aria-label="Workflow steps">
              <span className="hw-rail__fill" aria-hidden="true" />
              <ol>
                {steps.map((s, i) => (
                  <li key={s.word}>
                    <button
                      type="button"
                      className={`hw-dot ${i === step ? 'is-on' : ''} ${i < step ? 'is-done' : ''}`}
                      aria-current={i === step ? 'step' : undefined}
                      onClick={() => goTo(i)}
                    >
                      <span className="hw-dot__n mono">{String(i + 1).padStart(2, '0')}</span>
                      <span className="hw-dot__l">{s.word}</span>
                    </button>
                  </li>
                ))}
              </ol>
            </nav>
          </div>
        </div>
      </div>
      <p className="wrap hw-note mono">Illustrative demo with a fictional business. DAZUVO assists each step; you stay in control of what goes live.</p>
    </section>
  );
}

function Beat({ s, i, active }: { s: Step; i: number; active: boolean }) {
  return (
    <div className={`hw-beat ${active ? 'is-on' : ''}`} data-i={i}>
      <p className="hw-beat__n mono">Step {String(i + 1).padStart(2, '0')}</p>
      <p className="hw-beat__word display">
        {s.word}
        <span className="accent">.</span>
      </p>
      <p className="hw-beat__title">{s.title}</p>
      <p className="hw-beat__desc">{s.desc}</p>
    </div>
  );
}
