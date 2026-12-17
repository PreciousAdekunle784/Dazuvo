import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

let registered = false;
/** Register plugins once, client-side only. */
export function setupGsap() {
  if (registered || typeof window === 'undefined') return;
  gsap.registerPlugin(ScrollTrigger, useGSAP);
  gsap.defaults({ ease: EASE.out, duration: DUR.base });
  registered = true;
}

/**
 * One motion vocabulary for the whole site, derived from the reference:
 * long, calm ease-outs; no overshoot; overlap rather than sequence.
 */
export const EASE = {
  out: 'power3.out', // default entrances
  lift: 'expo.out', // UI lifting out of a surface
  inOut: 'power2.inOut', // state changes in place
  exit: 'power2.in', // elements leaving
  drift: 'sine.inOut', // ambient float
} as const;

export const DUR = {
  fast: 0.45,
  base: 0.9,
  slow: 1.3,
  drift: 6,
} as const;

export const STAGGER = 0.08;

/** Media conditions used with gsap.matchMedia across sections. */
export const MQ = {
  motion: '(prefers-reduced-motion: no-preference)',
  reduce: '(prefers-reduced-motion: reduce)',
  desktop: '(min-width: 960px)',
  mobile: '(max-width: 959px)',
} as const;

export { gsap, ScrollTrigger, useGSAP };
