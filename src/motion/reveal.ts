import { gsap, ScrollTrigger, EASE, DUR, STAGGER } from './gsap';

/**
 * Shared motion primitives. Each one is a translation of something the
 * reference does; sections compose them rather than inventing their own.
 * Call them inside a gsap.matchMedia() block so they revert cleanly and never
 * run under prefers-reduced-motion.
 */

type Targets = gsap.TweenTarget;
const isNarrow = () => window.matchMedia('(max-width: 959px)').matches;

/**
 * Statement: the reference's headline scenes. Each line sharpens out of a blur
 * while rising slightly; lines overlap, and the accent phrase (`.ln--accent`)
 * lands a beat after the line before it.
 */
export function statement(lines: Element[], tl = gsap.timeline(), at = 0) {
  const blur = isNarrow() ? 6 : 10;
  let t = at;
  lines.forEach((line, i) => {
    if (i > 0) t += STAGGER.line;
    if (line.classList.contains('ln--accent')) t += STAGGER.accent;
    tl.fromTo(
      line,
      { yPercent: 38, opacity: 0, filter: `blur(${blur}px)` },
      { yPercent: 0, opacity: 1, filter: 'blur(0px)', duration: DUR.base, ease: EASE.settle, clearProps: 'filter' },
      t,
    );
  });
  return tl;
}

/** Rise: supporting text and controls follow the statement, without blur. */
export function rise(targets: Targets, tl = gsap.timeline(), at: number | string = 0, y = 18) {
  tl.fromTo(
    targets,
    { y, opacity: 0 },
    { y: 0, opacity: 1, duration: DUR.base, ease: EASE.settle, stagger: STAGGER.item },
    at,
  );
  return tl;
}

/** Rule: a hairline draws from its leading edge, marking where content begins. */
export function rule(targets: Targets, tl = gsap.timeline(), at: number | string = 0) {
  tl.fromTo(
    targets,
    { scaleX: 0, transformOrigin: '0% 50%' },
    { scaleX: 1, duration: DUR.slow, ease: EASE.inOut, stagger: STAGGER.item },
    at,
  );
  return tl;
}

/** Mask: a line of display type rises from behind its own baseline. */
export function mask(targets: Targets, tl = gsap.timeline(), at: number | string = 0) {
  tl.fromTo(targets, { yPercent: 105 }, { yPercent: 0, duration: DUR.base, ease: EASE.settle, stagger: STAGGER.item }, at);
  return tl;
}

/** Play a timeline once when its trigger enters the viewport (or at once, if already past). */
export function onEnter(trigger: Element, tl: gsap.core.Timeline, start = 'top 78%') {
  tl.pause();
  ScrollTrigger.create({ trigger, start, once: true, onEnter: () => tl.play() });
  return tl;
}

/**
 * Panel: the reference's inset panel that expands to fill the frame. The
 * section starts as a rounded card inside the page and grows to full bleed as
 * it scrolls in. Scrubbed, so it follows the reader's own pace.
 */
export function panel(section: Element, from = 'inset(0% 3.2% 0% 3.2% round 40px)') {
  return gsap.fromTo(
    section,
    { clipPath: from },
    {
      clipPath: 'inset(0% 0% 0% 0% round 0px)',
      ease: 'none',
      scrollTrigger: { trigger: section, start: 'top bottom', end: 'top 15%', scrub: 0.4 },
    },
  );
}

/** Count: numbers roll quickly to their value and decelerate, as in the reference. */
export function count(el: HTMLElement, tl = gsap.timeline(), at: number | string = 0) {
  const final = Number(el.dataset.value ?? el.textContent ?? 0);
  const state = { v: 0 };
  el.textContent = '0'; // start from zero before it scrolls into view
  tl.to(
    state,
    {
      v: final,
      duration: DUR.slow,
      ease: EASE.settle,
      onUpdate: () => {
        el.textContent = String(Math.round(state.v));
      },
      onComplete: () => {
        el.textContent = String(final);
      },
    },
    at,
  );
  return tl;
}
