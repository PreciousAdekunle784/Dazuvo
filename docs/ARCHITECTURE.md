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
2. **Server (guards).** Server Components and Server Actions call `requireUser()`, `requireActiveUser()`, `requireWorkspace()` (plus `canManageWorkspace(role)`) or `requireAdmin()` from `src/server/auth/session.ts`. `requireAdmin()` answers 404 to everyone else, so the console's existence isn't revealed. Each guard verifies the session with Supabase Auth (`getUser`, a round trip to the auth server), never with cookie contents alone. Client-supplied IDs are treated as untrusted input and re-checked against membership.
3. **Proxy (optimistic).** `src/proxy.ts` refreshes the session cookie and redirects signed-out visitors away from `/app`, `/onboarding`, `/admin` and `/join` (adding `expired=1` when a stale session cookie was present). It is a convenience layer only; it is not relied on for authorization.

The secret (service-role) key bypasses RLS, so its use is kept to four narrow, server-only tasks:

- rate limiting (`consume_rate_limit`, which only the service role may call);
- mirroring a suspension in Supabase Auth (a ban), so existing sessions can't refresh;
- stamping that the one-time waitlist email was sent (`profiles.waitlist_notified_at` isn't user-writable);
- the admin provisioning script (`grant_platform_admin`, service role only).

None of these reaches the browser, and every admin decision itself runs through the admin's own RLS-bound session and `is_platform_admin()` checks in the database.

**Audit log.** `audit_logs` is written only by triggers and `SECURITY DEFINER` functions; no role can insert, update or delete through the API. Workspace changes (Business Brain, projects, files, membership) are logged with a 15-minute fold-up of repeated edits, and members see them as the Overview activity feed. Platform events (registrations, automatic access decisions, admin status changes, waitlist releases, policy and invitation changes, admin grants) are visible only to platform admins.

## 4. Registration policy

Registration mode lives in `registration_settings`, a single database row that admins edit from `/admin/registration`, so changing it needs no deploy. It is enforced **inside Postgres**, by triggers on `auth.users`, so it cannot be bypassed by calling the Auth API directly:

- **On sign-up** (`before insert on auth.users`): calls `registration_refusal(email, token)` and rejects the sign-up with its reason: registration paused, invitation required or invalid (invite-only), or, in Controlled Early Access with the waitlist turned off, a domain not on the list or capacity reached. It then redeems the invitation atomically (`use_count < max_uses`, row-locked), and the profile is created as `pending_verification`. The registration form calls `registration_refusal_public` first (the same rules, minus team invitations, so it can't reveal who has been invited), so people see the real reason instead of a generic error.
- **Team invitations** count as an invitation: someone with a pending invitation to an existing workspace can register in any mode (while registration isn't paused) and gets access on verification.
- **On email verification** (`email_confirmed_at` goes from null to set): decides the account status.
  - Open: `active`.
  - Invite-only: `active`, because the invitation was checked at sign-up.
  - Controlled Early Access: `active` when the account is eligible and under capacity; otherwise `waitlisted` (when automatic waitlisting is on). An account is eligible when it holds a valid invitation, or, if an approved-domain list is set, when its email is on an approved domain.

No mode requires manual approval. Admins can release waitlisted accounts in bulk (oldest first, or by cohort), grant access to one person, suspend and reactivate. Verification is never skipped: an unverified account can't be activated or waitlisted, even by an admin. These rules are covered by `supabase/tests/database/02_registration.test.sql`.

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
- **AI providers:** see section 8. A new provider is an adapter (`src/server/ai/adapters/`) implementing the chat, speech-to-text and text-to-speech interfaces in `src/server/ai/types.ts`, plus an entry in `src/server/ai/connections.ts` reading its keys from server environment variables. Models on it are then registered in `/admin/ai`.
- **Modules:** `src/features/workspace/modules.ts` records each module's status, purpose and the Business Brain sections it will read. Planned modules render one foundation page (`app/[module]`) that says they aren't available, shows live completeness of their inputs, and links to projects filed under that area. Building a module means adding a real route for it, which takes precedence over the foundation page.
- **Notifications:** `src/server/email/notify.ts` is the single entry point. Later channels (in-app, digest) plug in behind it.

## 7. Conversations (AI workspace)

Design: [DESIGN-AI-WORKSPACE.md](DESIGN-AI-WORKSPACE.md).

- **Tables:** `conversations` (per workspace, private to `created_by`; title, mode `chat`/`research`, optional project, Brain switch, saved/archived timestamps), `messages` (role, content, status `complete`/`streaming`/`stopped`/`error`, provider, model, sources) and `message_attachments` (links a user turn to private files of kind `chat_attachment`).
- **Who writes what:** RLS lets a member create conversations and add their own *user* turns only. Assistant replies, statuses and sources are written by the server with the service role, so nobody can plant an "AI" answer. A partial unique index allows one streaming reply per conversation.
- **Flow:** `sendMessageAction` (server action) validates, rate-limits and stores the user turn → the page calls `POST /api/conversations/:id/reply`, which checks the session and account status, loads the conversation under the caller's RLS (404 for anyone else), builds the prompt (system + Business Brain context when switched on + history + attachments if supported), inserts a `streaming` reply and streams NDJSON (`start`, `text`, `source`, `done`, `error`). It saves progress every 1.5 s and on finish, stop (client abort) or error.
- **Requirements:** the reply endpoint needs `SUPABASE_SECRET_KEY` (it answers 503 without it) and at least one available model (section 8).
- **Test provider:** `DAZUVO_TEST_AI=true` makes the `test` connection available: a deterministic echo for development and the browser tests, registered as the "Test echo" model. It is refused when `NODE_ENV=production`, and every reply it writes is labelled "Test provider · not AI".

## 8. Models, routing and voice

- **Providers** (`ai_providers`, loaded by `src/server/ai/connections.ts`) are data. `dazuvo` is built in: DAZUVO's own model server at `DAZUVO_AI_BASE_URL`, with `DAZUVO_AI_API_KEY` as a Bearer token. Admins can register more OpenAI-compatible servers (`src/server/ai/adapters/compatible.ts`). Each provider is self-hosted or external, and names a `DAZUVO_PROVIDER_KEY_*` environment variable for its key. Keys never leave the server, are never stored in the database and are never shown in the admin console. External providers are used only when switched on and approved. Addresses are checked by `src/server/ai/providerUrl.ts`. Last known health is kept in `provider_health`.
- **Text path** (`src/server/ai/text.ts`, stage 7): the dashboard reply route and `POST /v1/chat/completions` both call `runText`, which runs Core routing and records the request. Both add Business Brain context through `businessContextBlock`. The dashboard does so when the conversation's Brain switch is on. The API does so only when the request asks for it and the key has the `business_context` permission, and only for the key's own workspace. `ai_requests.business_context` records whether context was added.
- **Images** (`src/server/ai/images.ts`, stage 8): image models are registry rows with `modality = 'image'`, served through each provider's `ImageAdapter` (`/images/generations` and `/images/edits` on OpenAI-style servers). They're routed like text: `runOnDeployments` handles one-shot calls. Returned images are checked by their bytes and kept in the private `ai-media` bucket, each with an `ai_files` row. The API returns them as signed links that expire. Image models are kept out of the chat catalog, Auto and the conversation defaults.
- **Audio** (`src/server/ai/audio.ts`, stage 9): audio models are registry rows with `modality = 'audio'` and a `task` (`transcription` or `speech`, the latter with its voices), served through each provider's speech-to-text or text-to-speech adapter and routed like images. Audio is checked by its bytes. Speech is streamed back, or kept in `ai-media` when asked. Audio too large for a request body is uploaded straight to storage (`POST /v1/files`, a pending `ai_files` row and a one-time signed upload address) and checked on first use (`src/server/ai/media.ts`). These models are API-only for now: dictation and voice mode still use the Voice services settings below.
- **Deployments and routing** (`src/server/ai/routing.ts`): a model runs on its primary provider plus any enabled `model_routes`. The platform strategy (`ai_settings.routing_strategy`) or a per-model override orders them: self-hosted first, provider first, or self-hosted only. Within a group, providers that failed in the last minute go last, then priority, then latency. Before any text is sent, a failed deployment hands over to the next one (at most 3 attempts) when `deployment_failover` is on. The deployment that answered, and whether failover happened, are recorded on the message and in `ai_requests`.
- **Self-hosted servers** (stage 6): a self-hosted provider can run vLLM. DAZUVO then reads its `/health` and Prometheus `/metrics` (`src/server/ai/adapters/vllm.ts`), from an admin's "Check now", the scheduled poll (`/api/internal/inference/poll`, authenticated by `DAZUVO_CRON_SECRET`), or a background check after a request when the last reading is over a minute old. Within a strategy group, a server reporting queued requests or a nearly full KV cache goes last. An admin can set a concurrency limit (`inference_servers.max_concurrency`). Requests take a slot in `inference_slots` through a service-role-only function, and a full server is passed over. If no text arrives within the start time limit, the request moves to the next deployment. The runbook is [SELF_HOSTING.md](SELF_HOSTING.md). A RunPod Pod runs vLLM the same way; a RunPod Serverless endpoint (server software `runpod_serverless`, `src/server/ai/adapters/runpod.ts`) reports jobs running and queued from its `/health`, and is never asked for `/models`, which would start a GPU worker. RunPod's runbook is [RUNPOD.md](RUNPOD.md).
- **Registry** (`ai_models`): provider, provider model ID, display name, description, intended use, category (`fast` / `reasoning` / `creative`), capabilities (`attachments`, `webSearch`; web research is only claimed for connections that support it), context window, prices per million tokens, enabled, order. A model is **available** only when it is enabled *and* at least one of its deployments is usable; everything else is either hidden (switched off) or listed as "Unavailable right now" and can't be chosen. People can read enabled models only (RLS); only platform admins write.
- **Selection:** the composer's model menu offers DAZUVO Auto and the enabled models by category. The choice is stored on the conversation (`conversations.model_selection`) and becomes the person's default (`profiles.preferred_model`). New conversations start from the person's default if it's still available, else the platform default (`ai_settings.default_model`), else Auto.
- **Resolution** (`resolveModel` in `src/server/ai/catalog.ts`) runs on the server for every reply. A chosen model is used exactly as chosen, or refused with `409 model_unavailable` / `needs_capability` and a message; it is never swapped silently. The composer then explains and offers DAZUVO Auto. **Auto** classifies the message (creative keywords first, then reasoning keywords or length ≥ `long_prompt_chars`, else fast), uses the model assigned to that category (`route_*`), then any available model of the category, then the default, then any available model. It records how it chose in `messages.routing` (`chosen`, `auto:creative`, `auto:creative:fallback`), shown under the reply's label.
- **Provenance:** each reply stores `provider`, `model` (the provider's ID) and `model_ref`. People can't write these (column grants on `messages`).
- **Usage** (`ai_requests`, formerly `ai_events`): one row per chat, transcription or speech request, from the dashboard or the developer API, with tokens, audio length, characters, latency, status and error. No content is stored. Admins read it; nobody writes it except the server. Each request that reached a model also has an `ai_usage` row with its quantities and cost, worked out from prices and hourly rates administrators entered (requests without one are marked unpriced); see `docs/INFRASTRUCTURE.md`, stage 11.
- **Dictation:** `POST /api/voice/transcribe` (multipart `audio`, ≤ 25 MB) → the configured speech-to-text model → `{ text }`. The audio is passed through and discarded. The text goes into the composer for review; it is sent automatically only for people who switched that on.
- **Voice mode** is turn-based, not full-duplex: record until a pause (or Send) → transcribe → send as an ordinary message in the same conversation → stream the reply → `POST /api/voice/speech` sentence by sentence (one sentence fetched ahead) → listen again. Speaking over a reply interrupts it. `RealtimeVoiceAdapter` is defined for a future full-duplex provider and deliberately unimplemented.
- **Settings** (`ai_settings`, one row): Auto on/off, default model, routes, keywords, threshold, dictation and voice mode switches, STT/TTS connection and model, and the voice IDs people can choose. Admin edits are audited by a trigger (`ai_model.*`, `ai_settings.updated`, `ai_provider.*`, `model_route.*`, `inference_server.*`).
- **Per person** (`profiles`): `preferred_model`, `voice_name`, `speak_replies`, `dictation_autosend`, `voice_auto_end`, `motion` (`system` / `reduce`). Choices are re-checked on the server against what is available.
