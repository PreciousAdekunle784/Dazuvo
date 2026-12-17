import type { ReactNode } from 'react';
import { gsap } from '../motion/gsap';

export type PreviewMotion = { intro: gsap.core.Timeline; loop?: gsap.core.Timeline };

/** Standard DAZUVO window chrome used by every preview. */
export function Win({
  crumbs,
  end,
  children,
  className = '',
}: {
  crumbs: string[];
  end?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={`ui-win pv ${className}`}>
      <div className="ui-bar">
        <span className="ui-bar__mark" />
        <span className="ui-crumb">
          {crumbs.map((c, i) => (
            <span key={c} style={{ display: 'contents' }}>
              {i > 0 && <i>/</i>}
              {i === 0 ? <b>{c}</b> : <span>{c}</span>}
            </span>
          ))}
        </span>
        {end && <span className="ui-bar__end">{end}</span>}
      </div>
      {children}
    </div>
  );
}

/** Count a number up from 0 inside `el`, preserving its prefix/suffix and formatting. */
export function countUp(tl: gsap.core.Timeline, els: Element[], at: number, duration = 1.4) {
  els.forEach((node) => {
    const el = node as HTMLElement;
    // Keep the authored value: a reverted tween (e.g. StrictMode re-run) must not become the new target.
    const final = (el.dataset.final ??= el.textContent ?? '');
    const m = final.match(/^([^\d]*)([\d,]*\.?\d+)(.*)$/);
    if (!m) return;
    const [, pre, num, post] = m;
    const target = parseFloat(num.replace(/,/g, ''));
    const decimals = (num.split('.')[1] ?? '').length;
    const fmt = (v: number) =>
      pre +
      v.toLocaleString('en-GB', { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) +
      post;
    const o = { v: 0 };
    tl.fromTo(
      o,
      { v: 0 },
      {
        v: target,
        duration,
        ease: 'power2.out',
        onUpdate: () => {
          el.textContent = fmt(o.v);
        },
        onComplete: () => {
          el.textContent = final;
        },
      },
      at,
    );
  });
}

/** Prepare SVG paths for a draw-on animation; returns their lengths. */
export function prepDraw(paths: SVGPathElement[]) {
  paths.forEach((p) => {
    const len = p.getTotalLength();
    gsap.set(p, { strokeDasharray: len, strokeDashoffset: len });
  });
}

export const Spark = ({ d, muted = false }: { d: string; muted?: boolean }) => (
  <svg className="ui-chart pv-spark" viewBox="0 0 60 20" aria-hidden="true">
    <path className={`line ${muted ? 'line--muted' : ''}`} d={d} />
  </svg>
);
