import type { RefObject } from 'react';
import { gsap, useGSAP, MQ } from './gsap';
import { statement, rise, onEnter } from './reveal';

type Build = (ctx: { el: HTMLElement; q: (s: string) => HTMLElement[]; desktop: boolean }) => void | (() => void);

/**
 * Every section heading (`[data-head]`) enters the same way: its label, then
 * the statement lines sharpening in, then anything marked `[data-follow]`.
 * `build` adds the section's own choreography inside the same media context,
 * so everything reverts together and nothing runs with reduced motion.
 */
export function useSectionMotion(root: RefObject<HTMLElement | null>, build?: Build) {
  useGSAP(
    () => {
      const el = root.current!;
      const q = gsap.utils.selector(el) as (s: string) => HTMLElement[];
      const mm = gsap.matchMedia();

      mm.add({ motion: MQ.motion, desktop: MQ.desktop }, (ctx) => {
        const { motion, desktop } = ctx.conditions as { motion: boolean; desktop: boolean };
        if (!motion) return;

        q('[data-head]').forEach((head) => {
          const tl = gsap.timeline();
          const label = head.querySelector('.label');
          if (label) rise(label, tl, 0, 10);
          statement(Array.from(head.querySelectorAll('.ln')), tl, 0.06);
          const follow = head.querySelectorAll('[data-follow]');
          if (follow.length) rise(follow, tl, 0.5);
          onEnter(head, tl, 'top 82%');
        });

        return build?.({ el, q, desktop });
      });
    },
    { scope: root },
  );
}
