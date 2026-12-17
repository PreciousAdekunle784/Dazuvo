import { useRef } from 'react';
import { ArrowRight } from '../components/Icons';
import { gsap, useGSAP, EASE, MQ, ScrollTrigger } from '../motion/gsap';
import { HeroScene, PROMPT, CTR } from './HeroScene';

const TITLE_A = 'Your Entire Marketing Engine.';
const TITLE_B = 'Powered by Intelligence.';

const words = (s: string) =>
  s.split(' ').map((w, i) => (
    <span key={i}>
      <span className="w">
        <span className="w__i">{w}</span>
      </span>{' '}
    </span>
  ));

export function Hero() {
  const root = useRef<HTMLElement>(null);

  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el);
      (window as unknown as { __dzMotionReady: boolean }).__dzMotionReady = true;

      const mm = gsap.matchMedia();
      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        document.documentElement.classList.remove('motion'); // hand control to GSAP
        if (!motion) return;

        const ws = q('[data-ws]')[0] as HTMLElement;
        const promptEl = q('[data-prompt]')[0] as HTMLElement;
        const taskEls = q('[data-task]') as HTMLElement[];
        const lifts = Object.fromEntries(
          (q('[data-lift]') as HTMLElement[]).map((n) => [n.dataset.lift!, n]),
        ) as Record<string, HTMLElement>;
        const spark = el.querySelector('[data-spark]') as SVGPathElement;
        const sparkLen = spark.getTotalLength();

        // ── Initial (pre-animation) state ─────────────────────────
        taskEls.forEach((t) => t.classList.add('is-pending'));
        promptEl.textContent = '';
        gsap.set(spark, { strokeDasharray: sparkLen, strokeDashoffset: sparkLen });
        gsap.set(q('[data-spark-dot]'), { scale: 0, transformOrigin: 'center' });
        gsap.set(q('[data-fill]'), { scaleX: 0 });
        gsap.set(q('.scene__links'), { opacity: 0 });

        // Card lift-out origin: the workspace centre, measured in layout space.
        const wsCx = ws.offsetLeft + ws.offsetWidth / 2;
        const wsCy = ws.offsetTop + ws.offsetHeight / 2;
        const liftFrom = (key: string) => {
          const n = lifts[key];
          const card = n.querySelector('.ui-card') as HTMLElement;
          const dx = wsCx - (n.offsetLeft + n.offsetWidth / 2);
          const dy = wsCy - (n.offsetTop + n.offsetHeight / 2);
          gsap.set(card, { x: dx * 0.6, y: dy * 0.6, scale: 0.55, opacity: 0, rotation: dx > 0 ? 4 : -4 });
          return card;
        };
        const cards = {
          aud: liftFrom('aud'),
          cre: liftFrom('cre'),
          perf: liftFrom('perf'),
          ins: liftFrom('ins'),
        };
        const flow = lifts.flow.querySelector('.flow') as HTMLElement;
        gsap.set(flow, { opacity: 0, y: 24 });

        const restore = () => {
          promptEl.textContent = PROMPT;
          taskEls.forEach((t) => t.classList.remove('is-pending', 'is-running'));
        };

        const lift = (card: HTMLElement) =>
          gsap.to(card, { x: 0, y: 0, scale: 1, opacity: 1, rotation: 0, duration: 1.5, ease: EASE.lift });
        const complete = (i: number) => {
          const t = taskEls[i];
          t.classList.remove('is-pending', 'is-running');
        };
        const run = (i: number) => taskEls[i].classList.replace('is-pending', 'is-running');

        // ── Intro timeline ────────────────────────────────────────
        const tl = gsap.timeline({ defaults: { ease: EASE.out } });
        tl.from(q('.hero__copy .eyebrow'), { y: 14, opacity: 0, duration: 0.8 }, 0.05)
          .from(
            q('.hero__title .w__i'),
            {
              yPercent: 70,
              opacity: 0,
              filter: desktop ? 'blur(12px)' : 'none',
              duration: 1.1,
              stagger: 0.055,
              clearProps: 'filter',
            },
            0.12,
          )
          .from(q('.hero__copy .lead'), { y: 18, opacity: 0, duration: 0.9 }, 0.55)
          .from(q('.hero__ctas > *'), { y: 16, opacity: 0, duration: 0.8, stagger: 0.08 }, 0.7)
          .from(
            ws,
            {
              y: 90,
              z: -220,
              rotationX: 22,
              opacity: 0,
              transformOrigin: '50% 100%',
              duration: 1.6,
              ease: EASE.lift,
            },
            0.25,
          )
          // Type the objective
          .to(
            { n: 0 },
            {
              n: PROMPT.length,
              duration: 1.25,
              ease: 'none',
              onUpdate() {
                promptEl.textContent = PROMPT.slice(0, Math.round(this.targets()[0].n));
              },
            },
            1.0,
          )
          .call(() => run(0), [], 2.2)
          .call(() => complete(0), [], 2.7)
          .add(lift(cards.aud), 2.7)
          .to(q('[data-lift="aud"] [data-fill]'), { scaleX: 1, duration: 1.1, stagger: 0.1, ease: EASE.out }, 3.0)
          .call(() => run(1), [], 2.85)
          .call(() => complete(1), [], 3.25)
          .call(() => run(2), [], 3.35)
          .call(() => complete(2), [], 3.85)
          .add(lift(cards.cre), 3.85)
          .call(() => run(3), [], 4.0)
          .call(() => complete(3), [], 4.45)
          .add(lift(cards.perf), 4.45)
          .to(spark, { strokeDashoffset: 0, duration: 1.4, ease: EASE.inOut }, 4.7)
          .to(q('[data-spark-dot]'), { scale: 1, duration: 0.5, ease: EASE.out }, 5.9)
          .call(() => run(4), [], 4.65)
          .to(flow, { opacity: 1, y: 0, duration: 1 }, 4.7)
          .add(lift(cards.ins), 5.1)
          .to(q('.scene__links'), { opacity: 1, duration: 1.2 }, 5.2)
          .call(() => startLoops(), [], 6.6);

        // ── Ambient loops (the scene keeps working) ──────────────
        let loops: gsap.core.Timeline | null = null;
        function startLoops() {
          const ins = q('[data-ins] .ins__item') as HTMLElement[];
          const ads = q('[data-ads] .ad') as HTMLElement[];
          const variantEl = q('[data-variant]')[0] as HTMLElement;
          const ctrEl = q('[data-ctr]')[0] as HTMLElement;
          const flowSteps = q('[data-flow]') as HTMLElement[];
          let a = 0;
          let b = 0;
          let c = CTR.length - 1;

          loops = gsap.timeline({ repeat: -1, repeatDelay: 0 });
          loops
            .call(() => {
              // Insight leaves upward, next one rises in (reference: enter → hold → leave)
              const cur = ins[a];
              a = (a + 1) % ins.length;
              const nxt = ins[a];
              gsap.to(cur, { y: -16, opacity: 0, duration: 0.45, ease: EASE.exit, onComplete: () => cur.classList.remove('is-on') });
              nxt.classList.add('is-on');
              gsap.fromTo(nxt, { y: 18, opacity: 0 }, { y: 0, opacity: 1, duration: 0.85, delay: 0.35, ease: EASE.out });
            }, [], 0)
            .call(() => {
              const cur = ads[b];
              b = (b + 1) % ads.length;
              const nxt = ads[b];
              gsap.to(cur, { scale: 0.94, opacity: 0, duration: 0.6, ease: EASE.inOut, onComplete: () => cur.classList.remove('is-on') });
              nxt.classList.add('is-on');
              gsap.fromTo(nxt, { scale: 1.06, opacity: 0 }, { scale: 1, opacity: 1, duration: 0.9, delay: 0.15, ease: EASE.out });
              variantEl.textContent = 'ABC'[b];
            }, [], 1.6)
            .call(() => {
              c = (c + 1) % CTR.length;
              ctrEl.textContent = CTR[c];
              gsap.fromTo(ctrEl, { y: 6, opacity: 0.2 }, { y: 0, opacity: 1, duration: 0.5, ease: EASE.out });
              flowSteps.forEach((s, i) => s.classList.toggle('is-on', i === (c + 1) % flowSteps.length));
            }, [], 2.6)
            .to({}, { duration: 1.4 }, 2.6);
        }

        // Pause everything ambient when the hero is off screen.
        const st = ScrollTrigger.create({
          trigger: el,
          start: 'top top',
          end: 'bottom top',
          onToggle: (self) => {
            if (loops) self.isActive ? loops.play() : loops.pause();
            el.classList.toggle('is-offscreen', !self.isActive);
          },
        });

        // ── Desktop: pointer parallax + scroll depth ─────────────
        if (desktop) {
          const tilt = q('[data-tilt]')[0];
          const rx = gsap.quickTo(tilt, 'rotationX', { duration: 1.2, ease: EASE.out });
          const ry = gsap.quickTo(tilt, 'rotationY', { duration: 1.2, ease: EASE.out });
          const onMove = (e: PointerEvent) => {
            if (e.pointerType !== 'mouse') return;
            const r = el.getBoundingClientRect();
            const px = (e.clientX - r.left) / r.width - 0.5;
            const py = (e.clientY - r.top) / r.height - 0.5;
            ry(px * 6);
            rx(-py * 4);
          };
          el.addEventListener('pointermove', onMove);

          gsap.to(q('.hero__stage'), {
            yPercent: -8,
            ease: 'none',
            scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true },
          });
          (q('[data-lift]') as HTMLElement[]).forEach((n, i) => {
            gsap.to(n, {
              y: -40 - (i % 3) * 30,
              ease: 'none',
              scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true },
            });
          });
          gsap.to(q('.hero__copy'), {
            y: -60,
            opacity: 0.2,
            ease: 'none',
            scrollTrigger: { trigger: el, start: 'center 40%', end: 'bottom top', scrub: true },
          });

          return () => {
            el.removeEventListener('pointermove', onMove);
            loops?.kill();
            st.kill();
            restore();
          };
        }
        return () => {
          loops?.kill();
          st.kill();
          restore();
        };
      });
    },
    { scope: root },
  );

  return (
    <section className="hero" id="top" ref={root} aria-labelledby="hero-title">
      <div className="hero__bg" aria-hidden="true">
        <div className="hero__floor" />
        <div className="hero__glow" />
      </div>

      <div className="wrap hero__grid">
        <div className="hero__copy">
          <p className="eyebrow">One intelligent ecosystem. Every stage of marketing.</p>
          <h1 id="hero-title" className="display hero__title">
            <span className="hero__line">{words(TITLE_A)}</span>
            <span className="hero__line accent">{words(TITLE_B)}</span>
          </h1>
          <p className="lead">
            Research, strategize, create, launch and optimize your marketing — all from one intelligent platform built to help
            businesses move faster and grow smarter.
          </p>
          <div className="hero__ctas">
            <a href="#platform" className="btn btn--primary">
              Explore DAZUVO <ArrowRight />
            </a>
            <a href="#how-it-works" className="btn btn--ghost">
              See What It Can Do
            </a>
          </div>
        </div>

        <figure className="hero__stage">
          <div
            role="img"
            aria-label="Illustrative preview of the DAZUVO workspace. A marketing objective is broken into a five-step plan, and each step produces a connected result: an audience profile, ad creative variants, live campaign performance and an optimization insight."
          >
            <HeroScene />
          </div>
          <figcaption className="hero__caption mono">Illustrative product preview · fictional sample data</figcaption>
        </figure>
      </div>
    </section>
  );
}
