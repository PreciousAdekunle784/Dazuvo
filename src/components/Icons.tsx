import type { SVGProps } from 'react';

type P = SVGProps<SVGSVGElement>;
const base = {
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.75,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
  focusable: false,
};

export const ArrowRight = (p: P) => (
  <svg {...base} {...p}>
    <path d="M5 12h14M13 6l6 6-6 6" />
  </svg>
);
export const ArrowDown = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 5v14M6 13l6 6 6-6" />
  </svg>
);
export const Check = (p: P) => (
  <svg {...base} strokeWidth={2.5} {...p}>
    <path d="M5 12.5l4.5 4.5L19 7.5" />
  </svg>
);
export const Menu = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 8h16M4 16h16" />
  </svg>
);
export const Close = (p: P) => (
  <svg {...base} {...p}>
    <path d="M6 6l12 12M18 6L6 18" />
  </svg>
);
export const Spark = (p: P) => (
  <svg {...base} {...p}>
    <path d="M12 3v4M12 17v4M3 12h4M17 12h4M6.3 6.3l2.5 2.5M15.2 15.2l2.5 2.5M6.3 17.7l2.5-2.5M15.2 8.8l2.5-2.5" />
  </svg>
);

/* Capability glyphs */
export const IconResearch = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="10.5" cy="10.5" r="6" />
    <path d="M15 15l5 5M8 10.5h5M10.5 8v5" />
  </svg>
);
export const IconStrategy = (p: P) => (
  <svg {...base} {...p}>
    <circle cx="12" cy="12" r="8.5" />
    <circle cx="12" cy="12" r="4.5" />
    <circle cx="12" cy="12" r="1" fill="currentColor" />
  </svg>
);
export const IconCreative = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" />
    <circle cx="9" cy="9" r="1.8" />
    <path d="M20.5 15l-5-5-11 10.5" />
  </svg>
);
export const IconVideo = (p: P) => (
  <svg {...base} {...p}>
    <rect x="6.5" y="2.5" width="11" height="19" rx="2.5" />
    <path d="M10.5 9.5v5l4-2.5z" fill="currentColor" />
  </svg>
);
export const IconAds = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 10v4h3l6 4V6L7 10H4zM17 9a4 4 0 010 6M19.5 6.5a7.5 7.5 0 010 11" />
  </svg>
);
export const IconFunnel = (p: P) => (
  <svg {...base} {...p}>
    <path d="M3.5 4.5h17l-6.5 8v6l-4 2v-8z" />
  </svg>
);
export const IconAutomation = (p: P) => (
  <svg {...base} {...p}>
    <rect x="3" y="3.5" width="6" height="6" rx="1.5" />
    <rect x="15" y="14.5" width="6" height="6" rx="1.5" />
    <path d="M9 6.5h4a2 2 0 012 2v6" />
    <path d="M12.5 12l2.5 2.5 2.5-2.5" />
  </svg>
);
export const IconAnalytics = (p: P) => (
  <svg {...base} {...p}>
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);
