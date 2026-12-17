# DAZUVO — website

Marketing site for DAZUVO, the AI marketing and business operating platform.

Vite + React 19 + TypeScript, with GSAP + ScrollTrigger for motion. The page is
prerendered at build time, so the full markup (and the hero composition) is in
the HTML before any JavaScript runs.

## Scripts

```bash
npm install
npm run dev        # local dev server
npm run build      # typecheck → client build → SSR build → prerender into dist/client
npm run preview    # serve the production build from dist/client
npm run typecheck
```

Deploy the contents of `dist/client/` to any static host.

## Things to configure before launch

| What | Where | Current state |
| --- | --- | --- |
| **Official logo** | Put the file in `public/` (e.g. `public/dazuvo-logo.svg`), then set `logoSrc`, `logoWidth`, `logoHeight` in `src/config/brand.ts` | No logo asset was supplied, so a text wordmark is rendered. The logo is shown as-is, never recoloured or cropped. |
| **Favicon** | `public/favicon.svg` | Neutral placeholder. Replace it with the official mark. |
| **Capability status** | `status` field per capability in `src/config/capabilities.ts` (`early-access`, `in-development`, `roadmap`) | **Placeholder values.** Set each one to the real status before launch. Badges and the legend update automatically. |
| **Waitlist endpoint** | `VITE_WAITLIST_ENDPOINT` env var at build time (see `.env.example`) | Not set. The form validates input but tells visitors it is a preview and that nothing is stored. Once set, it `POST`s `{"email": "...", "role": "..."}` as JSON and expects a 2xx response. |
| **Site URL** | `SITE_URL` env var at build time | Defaults to `https://dazuvo.com`, a guess. It is used for the canonical, Open Graph and JSON-LD URLs. |
| **Social image** | `public/og.png` (1200×630) | Rendered from the hero. Regenerate it after the logo is added. |

## Structure

```
src/
  config/      brand, navigation, capability content + status
  motion/      GSAP setup and the shared motion vocabulary (eases, durations, media queries)
  components/  Nav, Logo, WaitlistForm, Footer, Icons
  sections/    one file per page section (Hero … FinalCta)
  previews/    the eight product-UI previews used in Capabilities
  styles/      tokens (base.css), product UI kit (ui.css), per-section CSS
scripts/prerender.mjs   injects SSR markup, font preloads and SITE_URL into index.html
```

## Motion notes

- All motion lives in `useGSAP` hooks scoped to each section, inside `gsap.matchMedia`, so it is
  reverted cleanly and never runs under `prefers-reduced-motion: reduce`.
- Every section is fully composed without JavaScript or motion: animations start from the
  finished layout (`gsap.from`), so the static state is always the designed state.
- No scroll hijacking. The Problem and How It Works sections use sticky tracks with
  scrubbed ScrollTriggers on desktop and simpler one-shot reveals on mobile.
- Ambient loops pause when their section is offscreen.
- All product previews use a fictional business ("Orrin Coffee") and are labelled as sample data.
  The site contains no testimonials, customer logos, user counts or performance statistics.
