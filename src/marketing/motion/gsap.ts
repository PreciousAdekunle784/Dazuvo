import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { useGSAP } from '@gsap/react';

let registered = false;
/** Register plugins once, client-side only. */
export function setupGsap() {
  if (registered || typeof window === 'undefined') return;
  gsap.registerPlugin(ScrollTrigger, useGSAP);
  gsap.defaults({ ease: EASE.settle, duration: DUR.base });
  registered = true;
}

/**
 * One motion vocabulary for the whole site, measured from the motion reference:
 * every transition there has a fast attack (≈0.3–0.5s to peak movement) and a
 * long settle (≈0.6–0.9s), then a hold. Nothing overshoots, bounces or spins.
 * expo.out over ~1.1s reproduces that profile.
 */
export const EASE = {
  settle: 'expo.out', // entrances: fast attack, long settle
  out: 'power3.out', // small UI responses
  inOut: 'power3.inOut', // things changing in place (rules drawing, progress)
  exit: 'power2.in', // leaving: quick, gets out of the way
} as const;

export const DUR = {
  exit: 0.4,
  fast: 0.6,
  base: 1.1,
  slow: 1.5,
} as const;

export const STAGGER = {
  line: 0.12, // between lines of a statement
  accent: 0.15, // extra delay before the accent phrase lands
  item: 0.07, // between list items
} as const;

/** Media conditions used with gsap.matchMedia across sections. */
export const MQ = {
  motion: '(prefers-reduced-motion: no-preference)',
  reduce: '(prefers-reduced-motion: reduce)',
  desktop: '(min-width: 960px)',
  mobile: '(max-width: 959px)',
} as const;

export { gsap, ScrollTrigger, useGSAP };
