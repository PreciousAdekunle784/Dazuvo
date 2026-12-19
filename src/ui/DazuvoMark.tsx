'use client';

import { useLayoutEffect, useRef } from 'react';

/**
 * The official DAZUVO mark, animated.
 *
 * The mark is two existing shapes, the lime arrow and the D, split from the
 * official artwork into two layers (scripts/split-mark.py) that stack back
 * into the identical image. Motion only moves and fades those shapes; it
 * never redraws, recolours or reshapes them.
 *
 *   idle        the static mark
 *   welcome     a short entrance: the D appears, the arrow travels in and settles
 *   thinking    the arrow draws back and returns, slowly: a request is being worked on
 *   generating  the arrow pushes into the D and the D answers: a reply is arriving
 *   complete    the arrow settles to rest from wherever it is, then idles
 *   error       the arrow withdraws and both shapes dim, held while the error stands
 *
 * State changes blend from the current position, so switching from thinking to
 * generating, or a reply finishing, never jumps. The animation is created once
 * per state change, not per render, so streaming text doesn't restart it.
 * Reduced motion (system setting or DAZUVO's own) shows the static mark.
 */
export type MarkState = 'idle' | 'welcome' | 'thinking' | 'generating' | 'complete' | 'error';

const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SWAY = 'cubic-bezier(0.45, 0, 0.25, 1)';

type Frames = Keyframe[];
const REST: Keyframe = { transform: 'translateX(0)', opacity: 1 };

const LOOPS: Partial<Record<MarkState, { arrow: Frames; body: Frames; duration: number; easing: string }>> = {
  thinking: {
    arrow: [REST, { transform: 'translateX(-16%)', opacity: 0.5, offset: 0.5 }, REST],
    body: [{ opacity: 1 }, { opacity: 0.82, offset: 0.5 }, { opacity: 1 }],
    duration: 1700,
    easing: SWAY,
  },
  generating: {
    arrow: [REST, { transform: 'translateX(10%)', opacity: 1, offset: 0.38 }, { transform: 'translateX(-3%)', opacity: 0.8, offset: 0.72 }, REST],
    body: [
      { transform: 'translateX(0)' },
      { transform: 'translateX(0)', offset: 0.3 },
      { transform: 'translateX(2.5%)', offset: 0.46 },
      { transform: 'translateX(0)', offset: 0.8 },
      { transform: 'translateX(0)' },
    ],
    duration: 1050,
    easing: SWAY,
  },
};

function reducedMotion() {
  if (typeof window === 'undefined') return true;
  return document.documentElement.dataset.motion === 'reduce' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function current(el: HTMLElement): Keyframe {
  const s = getComputedStyle(el);
  return { transform: s.transform === 'none' ? 'translateX(0)' : s.transform, opacity: Number(s.opacity) };
}

function play(el: HTMLElement, state: MarkState, part: 'arrow' | 'body') {
  const from = current(el);
  el.getAnimations().forEach((a) => a.cancel());
  if (reducedMotion()) {
    if (state === 'error') el.animate([{ opacity: part === 'arrow' ? 0.4 : 0.6 }], { duration: 0, fill: 'forwards' });
    return;
  }
  if (state === 'welcome') {
    const frames: Frames =
      part === 'arrow'
        ? [{ transform: 'translateX(-45%)', opacity: 0 }, { transform: 'translateX(-45%)', opacity: 0, offset: 0.25 }, REST]
        : [{ transform: 'translateX(-8%)', opacity: 0 }, REST];
    el.animate(frames, { duration: part === 'arrow' ? 900 : 520, easing: EASE, fill: 'backwards' });
    return;
  }
  if (state === 'error') {
    const to = part === 'arrow' ? { transform: 'translateX(-12%)', opacity: 0.4 } : { transform: 'translateX(0)', opacity: 0.6 };
    el.animate([from, to], { duration: 320, easing: EASE, fill: 'forwards' });
    return;
  }
  const loop = LOOPS[state];
  if (!loop) {
    // idle / complete: settle from wherever the shape is.
    el.animate([from, REST], { duration: 420, easing: EASE });
    return;
  }
  const frames = loop[part];
  // Ease into the loop's first frame, then repeat it.
  const lead = el.animate([from, frames[0]!], { duration: 180, easing: EASE, fill: 'forwards' });
  lead.onfinish = () => {
    lead.cancel();
    el.animate(frames, { duration: loop.duration, easing: loop.easing, iterations: Infinity });
  };
}

export function DazuvoMark({
  state = 'idle',
  size = 20,
  tone = 'auto',
  label,
  className,
}: {
  state?: MarkState;
  /** Height in pixels. */
  size?: number;
  /** 'dark' uses the reversed artwork, for dark backgrounds; 'auto' follows the app's theme. */
  tone?: 'light' | 'dark' | 'auto';
  /** Accessible name; omit when the mark is decorative. */
  label?: string;
  className?: string;
}) {
  const arrow = useRef<HTMLImageElement>(null);
  const body = useRef<HTMLImageElement>(null);
  const bodyReversed = useRef<HTMLImageElement>(null);

  const first = useRef(true);
  useLayoutEffect(() => {
    // A mark that starts at rest stays untouched (CSS may be running its entrance).
    const skip = first.current && (state === 'idle' || state === 'complete');
    first.current = false;
    if (skip) return;
    if (arrow.current) play(arrow.current, state, 'arrow');
    if (body.current) play(body.current, state, 'body');
    if (bodyReversed.current) play(bodyReversed.current, state, 'body');
  }, [state]);

  const suffix = tone === 'dark' ? '-reversed' : '';
  return (
    <span
      className={`dz-mark${className ? ` ${className}` : ''}`}
      data-state={state}
      style={{ height: size, width: (size * 264) / 208 }}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
    >
      <img ref={body} className={`dz-mark__body${tone === 'auto' ? ' brand-on-light' : ''}`} src={`/brand/mark-body${suffix}.png`} alt="" width={264} height={208} draggable={false} />
      {/* The reversed artwork, shown instead when the app is dark (CSS decides, so there's no flash). */}
      {tone === 'auto' && <img ref={bodyReversed} className="dz-mark__body brand-on-dark" src="/brand/mark-body-reversed.png" alt="" width={264} height={208} draggable={false} />}
      <img ref={arrow} className="dz-mark__arrow" src={`/brand/mark-arrow${suffix}.png`} alt="" width={264} height={208} draggable={false} />
    </span>
  );
}
