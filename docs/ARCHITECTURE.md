# DAZUVO — Architecture (Phase One)

This document records the repository audit that preceded Phase One, the decisions taken, and the shape of the system that resulted. It is the reference for anyone extending the platform.

## 1. Audit of the starting point

State of `main` at commit `764c848`, before Phase One:

| Area | Finding |
| --- | --- |
| Framework | Vite 8 + React 19 + TypeScript, built as a single static page. A custom prerender script (`scripts/prerender.mjs`) rendered the page to HTML at build time. |
| Server | None. There was no runtime server, no API routes and no place to keep a secret. |
| Data | None. No database, no authentication, no storage. |
| Waitlist | `WaitlistForm` posted to an optional `VITE_WAITLIST_ENDPOINT`. Without one, it ran in an honest "preview" mode. |
| Styling | Plain CSS with design tokens (`base.css`). There was no Tailwind. The landing CSS is global and dark-themed. |
| Motion | GSAP 3 + ScrollTrigger, gated by an inline script in `index.html` (`.motion`, `.dz-anim`). |
| Deployment | Vercel. `vercel.json` used framework `vite` with output `dist/client`. |
| Tests | None committed. Earlier phases were verified with ad-hoc Playwright scripts. |

### Weaknesses that blocked Phase One

1. **No server runtime.** Authentication, server-side authorization, admin tooling, signed storage URLs and email delivery all need code that runs on a server with secrets. A static SPA cannot hold a Supabase service-role key or an SMTP password.
2. **Global CSS with a dark theme.** Loading the landing styles into a light product interface would leak rules such as `body`, `a` and `.btn` across surfaces.
3. **Build pipeline tied to one page.** The prerender script injected markup into a single `index.html`. It does not scale to authenticated, per-user routes.
4. **No test harness.** Phase One requires real authentication, policy and isolation tests.
5. **Configuration in source.** Capability statuses and copy live in `src/config`. That is acceptable for marketing copy, but product configuration such as registration mode has to live in the database so admins can change it without a deploy.

## 2. Decisions

| Decision | Choice | Why |
| --- | --- | --- |
| Application framework | **Next.js 16 (App Router), migrated in place** | It adds a server (Server Components, Server Actions, Route Handlers, Proxy) without a separate backend service. Vercel supports it natively. The landing page's React components port over as Client Components with no visual change. |
| Database | **PostgreSQL via Supabase** | Managed Postgres with Row Level Security, which lets workspace isolation be enforced by the database rather than by application filtering. |
| Authentication | **Supabase Auth** | It is the provider's auth with no custom password handling. It handles verification email, password recovery, refresh-token rotation and session expiry. |
| Storage | **Supabase Storage**, private bucket | Storage policies reuse the same membership helpers as RLS. Files are served only through short-lived signed URLs. |
| Email | **Supabase Auth email** for verification and recovery, plus **SMTP via Nodemailer** for app email (invitations, waitlist, security notices) | One SMTP credential set serves both. The app never claims delivery succeeded when SMTP is not configured. |
| Styling | **Plain CSS design system, no Tailwind** | The project already had a token-based CSS system and no Tailwind. Adding Tailwind would mean a second styling system and a migration of the landing page for no user-facing gain. The product UI has its own token file and component CSS, scoped by a separate root layout. |
| Validation | **Zod** | One schema validates on the server and powers client-side hints. |
| AI | **Provider interface + registry, no provider wired** | `src/server/ai` defines the contract. With no provider configured, the platform says so rather than faking output. |
| Testing | **Playwright (end-to-end) + SQL policy tests** against the local Supabase stack (`supabase start`) | Tests run against real Auth, PostgREST, Storage and a local mail catcher (Mailpit), not mocks. |

### Route groups and root layouts

The landing page and the product use **separate root layouts**, so their global CSS never meets:

```
src/app/
  (marketing)/            root layout: landing CSS, motion gate, SEO metadata
    page.tsx              /
  (platform)/             root layout: product design system (light)
    (auth)/               /register /login /verify /forgot-password /reset-password
                          /invite/[token] /waitlist /suspended
    (legal)/              /terms /privacy (marked as drafts)
    onboarding/           /onboarding
    app/                  /app … workspace shell (Overview, Business Brain, modules, Projects, Assets, Team, Settings)
    admin/                /admin … platform admin console
  auth/confirm/route.ts   verifies email / recovery links (token_hash)
  auth/callback/route.ts  PKCE code exchange
  auth/signout/route.ts   POST sign-out
  api/workspaces/[id]/context/route.ts   Business Brain context (JSON)
```

Navigating between the two root layouts is a full page load. That is intentional: the marketing bundle (GSAP) never ships to the product, and the product bundle never ships to the landing page.

### Source layout

```
src/
  app/          routes only: thin pages that call features and server modules
  marketing/    the landing page (sections, components, motion, styles, config)
  ui/           product design system (tokens, primitives, layout, feedback states)
  features/     product modules: auth, onboarding, brain, workspace, projects, assets, team, admin, command
  server/       server-only code: env, Supabase clients, session and guards, email, storage, AI, context, audit
  lib/          shared pure code: Zod schemas, completeness scoring, formatting
supabase/
  migrations/   ordered SQL migrations (schema, RLS, functions, storage policies)
  templates/    branded Auth email templates
  tests/        SQL policy tests
tests/e2e/      Playwright end-to-end tests
```

Every file under `src/server` starts with `import 'server-only'`, so importing it from a Client Component fails the build.

## 3. Security model

Authorization is enforced in three layers. Each layer stands on its own.

1. **Database (authoritative).** Every table has RLS enabled. Policies call `SECURITY DEFINER` helpers: `is_active_user()`, `is_workspace_member(ws)`, `has_workspace_role(ws, roles)` and `is_platform_admin()`. A user who is not `active` (pending verification, waitlisted or suspended) can read their own profile and nothing else. Privileged columns (`account_status`, `platform_role`) cannot be updated by the `authenticated` role: column privileges are revoked and only admin functions change them.
2. **Server (guards).** Server Components and Server Actions call `requireUser()`, `requireActiveUser()`, `requireWorkspace(role?)` or `requireAdmin()` from `src/server/auth`. Each guard verifies the session with Supabase Auth (`getUser`, a round trip to the auth server), never with cookie contents alone. Client-supplied IDs are treated as untrusted input and re-checked against membership.
3. **Proxy (optimistic).** `src/proxy.ts` refreshes the session cookie and redirects signed-out visitors away from `/app`, `/onboarding` and `/admin`. It is a convenience layer only; it is not relied on for authorization.

The service-role key is used in exactly two places: admin user actions that must call the Auth admin API (banning on suspension) and the admin provisioning script. Neither reaches the browser.

## 4. Registration policy

Registration mode lives in `registration_settings`, a single database row that admins edit from `/admin/registration`, so changing it needs no deploy. It is enforced **inside Postgres**, by triggers on `auth.users`, so it cannot be bypassed by calling the Auth API directly:

- **On sign-up** (`before insert on auth.users`): rejects the sign-up when registration is disabled. In invite-only mode, it also rejects sign-ups without a valid invitation token. It creates the profile as `pending_verification` and redeems the invitation atomically (`use_count < max_uses`).
- **On email verification** (`email_confirmed_at` goes from null to set): decides the account status.
  - Open: `active`.
  - Invite-only: `active`, because the invitation was checked at sign-up.
  - Controlled Early Access: `active` when the account is eligible and under capacity; otherwise `waitlisted` (when automatic waitlisting is on). An account is eligible when it holds a valid invitation, or, if an approved-domain list is set, when its email is on an approved domain.

No mode requires manual approval. Admins can release waitlisted accounts in bulk (oldest first, or by cohort).

## 5. Business Brain

The Business Brain is a set of normalised tables keyed by `workspace_id`:

- `business_profiles`
- `offerings`
- `audience_segments`
- `brand_profiles`
- `brand_colors`
- `marketing_profiles`
- `marketing_objectives`
- `knowledge_items`

It is not a single JSON blob. `src/server/context/getBusinessContext(workspaceId)` assembles a typed `BusinessContext` with per-section completeness and a deterministic prompt formatter. That is the contract future AI modules will consume. `GET /api/workspaces/:id/context` exposes the same object to authorised members. Nothing in Phase One analyses or "understands" this data; it is stored, structured context.

## 6. Extension points for later phases

- **Plans and entitlements:** `workspaces.plan` exists, but no billing is built. Authentication never reads it.
- **AI providers:** implement `AiProvider` in `src/server/ai` and register it in `registry.ts`; select it with `AI_PROVIDER`.
- **Modules:** each module page reads from `src/features/workspace/modules.ts`, which records whether it is available or planned.
- **Notifications:** `src/server/email/notify.ts` is the single entry point. Later channels (in-app, digest) plug in behind it.
