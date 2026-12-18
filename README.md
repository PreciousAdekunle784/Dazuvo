# DAZUVO

The DAZUVO marketing site and the product: accounts, registration policy,
onboarding, the Business Brain, the AI workspace (conversations, research,
documents; no AI provider connected yet), projects, the library, teams and the
platform admin console.

- **Next.js 16** (App Router, TypeScript) on Vercel
- **Supabase**: Postgres with row-level security, Auth, private Storage
- **Plain CSS design system** (`src/ui/styles`), no UI framework
- **Tests**: 183 database tests (pgTAP) + 12 unit tests + 85 browser tests (Playwright; 4 run only with email confirmation switched off, 1 only with AI switched off)

> **Status:** works end to end against a local Supabase stack. Production needs
> a Supabase project, environment variables and SMTP. See
> [docs/SETUP.md](docs/SETUP.md). Don't deploy `main` until those are in place:
> the product pages need them, and the landing page is unaffected either way.

## Quick start (local)

Requirements: Node 20.19+, Docker (for the local Supabase stack).

```bash
npm install
cp .env.example .env.local      # then fill in the local keys printed by db:start
npm run db:start                # Postgres, Auth, Storage and a mail catcher in Docker
npm run db:reset                # apply migrations to a clean database
npm run dev                     # http://localhost:3000
```

`npm run db:start` prints the local publishable and secret keys; put them in
`.env.local`. Every email the app or Supabase Auth sends locally lands in
Mailpit at http://127.0.0.1:54324.

Make yourself a platform admin after registering:

```bash
npm run admin:grant -- you@company.com
```

## Scripts

| Script | What it does |
| --- | --- |
| `npm run dev` / `build` / `start` | Next.js dev server, production build, production server |
| `npm run typecheck` | TypeScript, no emit |
| `npm run db:start` / `db:stop` | Start or stop the local Supabase stack |
| `npm run db:reset` | Recreate the local database from `supabase/migrations` |
| `npm run db:test` | Database tests: RLS, privilege escalation, registration policy |
| `npm run test:e2e` | Browser tests against the local stack and Mailpit |
| `npm run test:unit` | Unit tests (Node's test runner), e.g. provider address checks |
| `npm run admin:grant -- <email> [--revoke]` | Grant or remove platform admin (needs the secret key) |
| `bash scripts/db-types.sh` | Regenerate `src/lib/database.types.ts` from the local database |

Run the browser tests with `npx playwright test`. It starts two stand-in model
servers (`tests/mock-model-server.mjs`: same API as DAZUVO's model server, not AI,
labels every reply; the second, on port 4012, is a second deployment for the
routing tests) and a dev server with rate limits off and the labelled test
provider on. To start them yourself:
`node tests/mock-model-server.mjs`,
`MOCK_MODEL_PORT=4012 MOCK_SERVER_LABEL=second node tests/mock-model-server.mjs` and
`DAZUVO_DISABLE_RATE_LIMIT=true DAZUVO_TEST_AI=true DAZUVO_AI_BASE_URL=http://127.0.0.1:4010/v1 DAZUVO_AI_API_KEY=test-key DAZUVO_API_KEY_PEPPER=e2e-only-pepper-0123456789abcdef0123456789 DAZUVO_PROVIDER_KEY_MOCK=test-key DAZUVO_PROVIDER_CACHE_MS=0 DAZUVO_CRON_SECRET=e2e-only-cron-secret-0123456789abcdef0123 npm run dev`
(Playwright starts it that way if no server is running). These flags are ignored in production.

## Where things are

```
src/
  app/
    (marketing)/       landing page (own root layout, motion, SEO)
    (platform)/        product (own root layout, noindex)
      (auth)/          register, login, verify, forgot/reset password, confirm, invite, waitlist, suspended
      onboarding/      five-step setup
      app/             workspace: overview, Business Brain, modules, projects, assets, team, settings
      admin/           platform admin console
      join/[token]     accept a team invitation
    api/workspaces/[id]/context   structured Business Brain context (JSON)
    auth/              callback and sign-out route handlers
  features/            UI + server actions per feature (auth, onboarding, brain, projects, …)
  server/              server-only code: Supabase clients, session guards, email, rate limits, AI interface
  lib/                 shared validation, formatting, completeness scoring, generated DB types
  ui/                  design system components and CSS
  marketing/           landing page sections, motion and config
  proxy.ts             session refresh and signed-out redirects
supabase/
  migrations/          schema, RLS, triggers, storage policies, audit, admin functions
  templates/           branded Auth emails
  tests/database/      pgTAP tests
tests/e2e/             Playwright tests
docs/
  ARCHITECTURE.md      audit, decisions, security model, registration policy, Business Brain
  SETUP.md             environments, Supabase, email, storage, admin, deployment
  INFRASTRUCTURE.md    AI infrastructure plan and what each stage delivered
  API.md               the developer API (/v1)
  SELF_HOSTING.md      runbook: a model on a rented GPU with vLLM
```

## Landing page

The landing page is unchanged in content and motion from the previous phase,
now served by Next.js. Its sign-up calls to action lead to `/register`.

- Accent colour `#82EA0E`, sampled from the logo.
- Motion is translated from the supplied reference: fast attack, long settle,
  no overshoot (`src/marketing/motion`). It never runs under
  `prefers-reduced-motion`, and every section is complete without it.
- Capability statuses live in `src/marketing/config/capabilities.ts`. **Check them
  before launch**: they are content decisions, not facts the code can know.
- No testimonials, customer logos, user counts or sample data.
