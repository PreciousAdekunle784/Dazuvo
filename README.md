# DAZUVO — website

Marketing site for DAZUVO, the AI marketing and business operating platform.

Vite + React 19 + TypeScript, with GSAP + ScrollTrigger for motion. The page is
prerendered at build time, so the full page is in the HTML before any JavaScript
runs. The site has no illustrations, mock interfaces or sample data: it is
built from typography, layout and motion.

## Scripts

```bash
npm install
npm run dev        # local dev server
npm run build      # typecheck → client build → SSR build → prerender into dist/client
npm run preview    # serve the production build from dist/client
npm run typecheck
```

Deploy the contents of `dist/client/` to any static host.

**Vercel:** `vercel.json` already sets the build command and the output directory (`dist/client`),
so importing the repo works with no dashboard changes. If `SITE_URL` isn't set, the build uses the
project's Vercel production domain for canonical and Open Graph URLs.

## Things to configure before launch

| What | Where | Current state |
| --- | --- | --- |
| **Official logo** | `public/brand/`, paths in `src/config/brand.ts` | In place. Taken from the supplied PNG with only the white background removed. A reversed version (white letterforms, same green) is used on the dark site. Replace with SVG masters when available. |
| **Favicon / app icon** | `public/favicon.png`, `apple-touch-icon.png`, `icon-512.png` | The D mark (reversed) on the site's near-black. |
| **Capability status** | `status` field per capability in `src/config/capabilities.ts` (`early-access`, `in-development`, `roadmap`) | **Placeholder values.** Set each one to the real status before launch. Badges and the legend update automatically. |
| **Waitlist endpoint** | `VITE_WAITLIST_ENDPOINT` env var at build time (see `.env.example`) | Not set. The form validates input but tells visitors it is a preview and that nothing is stored. Once set, it `POST`s `{"email": "...", "role": "..."}` as JSON and expects a 2xx response. |
| **Site URL** | `SITE_URL` env var at build time | Defaults to the Vercel production domain on Vercel, otherwise `https://dazuvo.com`. It is used for the canonical, Open Graph and JSON-LD URLs. |
| **Social image** | `public/og.png` (1200×630) | Rendered from the hero, logo included. |

## Structure

```
src/
  config/      brand, navigation, capability content + status
  motion/      gsap.ts (eases, durations, media queries), reveal.ts (shared motion
               primitives), useSectionMotion.ts (standard heading entrance + section hook)
  components/  Nav, Logo, WaitlistForm, Footer, Icons
  sections/    one file per page section (Hero … FinalCta)
  styles/      base.css (tokens, type, controls), nav.css, sections.css, form.css
scripts/prerender.mjs   injects SSR markup, font preloads and SITE_URL into index.html
```

## Brand colour

The accent `--lime` in `src/styles/base.css` is `#82EA0E`, sampled from the logo's arrow, so the
interface and the logo share one green. Text on the accent is always near-black (12.9:1 contrast).

## Motion system

The motion language is translated from the supplied Dribbble reference (Outcrowd's
"Chat & Pay" motion piece), measured frame by frame: every transition there has a fast
attack and a long settle, then a hold, with no overshoot, bounce or spin. In code that is
`expo.out` over about 1.1s (`src/motion/gsap.ts`). The primitives in `src/motion/reveal.ts`
each map to something the reference does:

| Primitive | In the reference | Where it is used |
| --- | --- | --- |
| `statement` | Headline lines sharpen out of a blur while rising; the accent phrase lands a beat late | Every section heading |
| hero pull-back | The opening scene settles from slightly close to rest | Hero entrance |
| scene recede | The outgoing scene dims and shrinks as the next one arrives | Hero, on scroll |
| `panel` | An inset rounded panel expands to fill the frame | Capabilities, Audiences, final call to action (desktop) |
| card fan | Cards sweep in from depth in perspective | Platform modules (desktop) |
| single-word beats | One word per scene, swapped with a timed hand-off | How It Works (desktop) |
| `count` | Numbers roll quickly to their value and decelerate | About figures |
| `rule` / `mask` / `rise` | Supporting elements follow the statement in sequence | Lists and rows |

- Everything runs inside `gsap.matchMedia`, so it reverts cleanly and never runs under
  `prefers-reduced-motion: reduce`. Every section is fully composed without JavaScript or motion.
- Desktop-only effects (card fan, panels, pinned How It Works, scattered problem lines) fall
  back to simpler reveals on mobile. Whether the pinned stage exists is decided in CSS before
  first paint (the `dz-anim` class in `index.html`), so nothing shifts on load.
- No scroll hijacking: scroll position drives the scrubbed effects; nothing takes over the wheel.
- The site contains no testimonials, customer logos, user counts, performance statistics or
  sample product data.
