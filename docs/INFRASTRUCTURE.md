# DAZUVO AI infrastructure: audit, architecture and plan

Status: **stage 1 (audit and plan).** Sections 2–4 describe the target; section 5
says which stages are done. Nothing self-hosted is deployed.

## 1. Audit of the current application

**Stack.**
- A single Next.js 16 app (App Router, React 19) deployed on Vercel as
  serverless functions.
- Supabase provides Postgres, Auth and Storage. There is no separate backend
  service. Server logic lives in `src/server/*`, route handlers (`src/app/api/*`)
  and server actions. `src/proxy.ts` refreshes the session cookie and redirects
  signed-out visitors away from private areas.
- Validation uses zod; email goes through nodemailer.

**Identity.**
- Accounts use Supabase Auth with cookie sessions (SSR).
- `profiles` holds account status (`active`, `waitlisted`, `suspended`,
  `pending_verification`) and platform role (`admin`).
- Workspaces: `workspaces`, plus `workspace_members` (`owner`, `admin` or
  `member`) and invitations.
- Every page and action re-verifies on the server: `requireActiveUser`,
  `requireWorkspace`, `requireAdmin`.
- RLS is on every table; the service-role key is used only on the server.

**Database.** Six migrations:
- `core`: profiles, registration, invitations, workspaces.
- `business_brain`: business, offerings, audience, brand, marketing, knowledge.
- `projects_assets_storage`.
- `audit_admin`: `audit_logs`, `rate_limits`, admin functions.
- `conversations`: conversations, messages, attachments.
- `ai_models_voice`: `ai_models`, `ai_settings`, `ai_events`, and AI preferences
  on profiles.
- 112 pgTAP tests cover RLS and the invariants.

**AI today.**
- Adapter interfaces for chat, speech-to-text, text-to-speech, plus a realtime
  interface that is declared but unimplemented (`src/server/ai/types.ts`).
- One real adapter for any OpenAI-style HTTP server
  (`adapters/compatible.ts`), used by the `dazuvo` connection. Its endpoint and
  key come from `DAZUVO_AI_BASE_URL` and `DAZUVO_AI_API_KEY`.
- A development-only, labelled test connection.
- A model registry (`ai_models`):
  - text models only, in Fast, Reasoning or Creative categories;
  - capabilities, prices, enabled flag;
  - a model is available only when it is enabled *and* its connection is
    configured.
- Routing (`resolveModel`): a chosen model is never swapped. DAZUVO Auto
  classifies each request and records its route (`chosen`, `auto:<category>`,
  `auto:<category>:fallback`).
- Usage records (`ai_events`), with no content stored.
- Dashboard endpoints: streamed replies (NDJSON), dictation and speech.
- Admin console at `/admin/ai`.
- **Production has no available model.** The connection is not configured, and
  the product says so.

**Storage.**
- One private bucket, `workspace-files`: 25 MB limit; images, PDF, text and
  Office files. **No audio or video types.**
- Signed upload flow: `startUploadAction` → `uploadToSignedUrl` →
  `confirm_asset_upload`, with file-type and size checks on both sides.
- No retention policy, and no processing pipeline.

**Reusable as is:**
- the adapter interfaces and the OpenAI-style adapter;
- `resolveModel` and `recordAiEvent`;
- the Postgres-backed rate limiter (`consume`);
- the audit-trigger pattern;
- the admin shell and form patterns;
- the signed-upload flow;
- the Business Brain context builder (`src/server/context`);
- the mock model server used by the browser tests.

### Limitations and risks

1. **Connections are code, not data.** There is one endpoint for every model.
   Registering a second provider, or a second deployment of a model, needs a code
   change.
2. **The registry is text-only.** It has no modality, input/output types,
   version, licence, deployment type or health.
3. **No public API.** All AI use needs a dashboard session; there are no API keys.
4. **Usage records are thin.** No request ID, no API key, no per-unit usage for
   images, audio or video, and no separation of provider cost from self-hosted
   cost.
5. **No asynchronous jobs.** Vercel functions are request-scoped and
   time-limited, so video generation and other long work needs a job queue and
   a worker.
6. **Storage is limited.** No audio or video types, no retention, no
   processing jobs.
7. **Rate limits are per person.** There are no per-key or per-workspace
   quotas.
8. **No `dazuvo.com` domain yet.** `api.dazuvo.com` can't exist until the domain
   is bought; the gateway can be served at `https://dazuvo.vercel.app/v1`
   meanwhile.
9. **No GPU infrastructure.** Nothing is self-hosted or deployed.
10. **No error monitoring beyond Vercel logs.**

## 2. Target architecture

```
 browser (dashboard)            developers / integrations
        │ session cookie               │ Authorization: Bearer dzv_…
        ▼                              ▼
 ┌──────────────────────────── Vercel: Next.js app ────────────────────────────┐
 │ dashboard routes & actions        API GATEWAY  /v1/*  (src/server/gateway)   │
 │  (src/app/(platform), /api/*)     key auth · permissions · quotas · rate     │
 │                                   limits · request IDs · idempotency ·       │
 │                                   validation · metering · structured errors  │
 │                 └──────────────┬──────────────┘                              │
 │                     DAZUVO CORE (src/server/ai)                              │
 │   registry · routing engine · task orchestration · Business Brain context ·  │
 │   prompts · output validation · safety · usage accounting · job enqueue      │
 └──────────────────────────────┬───────────────────────────────────────────────┘
          provider-neutral service contracts (text · image · audio · video)
              │                           │                         │
   ┌──────────▼──────────┐    ┌───────────▼───────────┐   ┌─────────▼────────┐
   │ SELF-HOSTED          │    │ EXTERNAL PROVIDERS    │   │ JOB WORKER        │
   │ rented GPUs, one     │    │ registered, enabled   │   │ ai_jobs queue in  │
   │ model per deployment │    │ and authorised only;  │   │ Postgres; runs in │
   │ (vLLM for LLMs and   │    │ keys in server env    │   │ functions, plus a │
   │ vision LLMs; others  │    │ vars only             │   │ scheduled sweeper │
   │ for diffusion/speech)│    └───────────────────────┘   └──────────────────┘
   └──────────────────────┘
 Supabase: Postgres (registry, keys, requests, usage, jobs, RLS) · Storage (private media)
```

**A. Gateway.**
- Route handlers under `/v1/*`, in their own module (`src/server/gateway`).
  They never read dashboard cookies; dashboard routes never accept API keys.
- When `dazuvo.com` exists, `api.dazuvo.com` is added to the same Vercel
  project, and the proxy maps that host's root to `/v1`.
- The gateway depends only on Core and the database, so it can move to its own
  deployment later without changes.

**B. Core.**
- `src/server/ai` grows into Core. The dashboard and the gateway call the same
  functions, so routing, safety and metering are identical on both paths.

**C. Inference.**
- Never inside the Next.js process. Each model runs as its own deployment and
  is reached through an adapter.
- **Text and vision LLMs:** vLLM, which serves an OpenAI-style API.
- **Speech:** servers with OpenAI-style `/audio/*` endpoints.
- **Image generation:** a diffusion server behind a small DAZUVO contract.
- **Video:** asynchronous jobs against providers or self-hosted servers.

**D. Admin.**
- `/admin/ai` grows into sections: Models, Providers, Routing, Inference, API
  keys, Usage & costs, Request logs, Evaluations, Safety & governance.
- Every change is audited by a database trigger.

**Asynchronous work.**
- Video, long image jobs and batch work are rows in `ai_jobs`.
- Workers claim jobs with `for update skip locked`, with bounded attempts and
  `run_after` backoff.
- A job starts right after it's accepted, in a background task after the
  response.
- A scheduled sweeper re-queues expired locks, retries and polls provider-side
  jobs. Supabase `pg_cron` calls an internal endpoint with a secret.
- No Redis or extra queue service is needed at this stage.

### Decisions on the evaluated components

**vLLM: recommended for self-hosted LLMs and vision-language models.**
- It serves an OpenAI-style API, which our existing adapter already speaks.
- It exposes `/health` and Prometheus `/metrics` (running and waiting
  requests, KV-cache usage), which is what capacity-aware routing needs.
- It is not a fit for diffusion image or video models. Speech support varies by
  model.
- Each model's architecture support, GPU memory needs and licence are checked
  before deployment (section 4), and the measured results go in
  `model_evaluations`.

**LiteLLM: not adopted now.**
- Its proxy is a separate Python service with its own database. Its virtual
  keys, routing and spend tracking overlap what DAZUVO must own here: keys,
  routing, metering and the registry.
- Running it would add a service and a second source of truth.
- If we later need many external providers with incompatible APIs, it can run
  as an internal sidecar registered as one OpenAI-style provider. Nothing in
  DAZUVO's public API would change.

## 3. Data model (additions and changes)

| Table | Purpose |
| --- | --- |
| `ai_providers` | One row per connection: `kind` (`self_hosted`, `external`), adapter (`openai_compatible`, …), base URL, `secret_env` (the *name* of a server environment variable, restricted to the `DAZUVO_PROVIDER_KEY_*` prefix, never the secret), enabled, authorised, data-handling notes. Replaces the code-defined connection list; the `test` connection stays code-only. |
| `inference_servers` | Self-hosted endpoints: provider, URL, GPU type and count, region, max concurrency, entered hourly cost, health status, last check, last reported load. |
| `ai_models` (extended) | Adds internal slug, modality, input and output types, version, licence (name, URL, commercial use allowed), deployment type, performance notes (measured only). |
| `model_routes` | Deployments of a model: provider, inference server (optional), provider model ID, priority, timeout, retry limit, enabled. One model, many routes. |
| `ai_settings` (extended) | Routing strategy: `self_hosted_first`, `provider_first`, `self_hosted_only` (per model override on `ai_models`). |
| `api_keys` | Workspace-owned developer keys: public prefix, HMAC-SHA256 of the secret (with a server pepper), name, creator, expiry, revoked/rotated timestamps, rate limit, monthly quota, last used. The secret is shown once and never stored. |
| `api_key_permissions` | Scopes per key (`models:read`, `chat`, `images`, `audio`, `video`, `jobs`) and optional model allow-list. |
| `ai_requests` | One row per request from any source: request ID, source (`dashboard`, `api`), workspace, user, key, endpoint, requested model, actual model, route, provider, fallback, status, error code, latency. Supersedes `ai_events`. |
| `ai_usage` | Metered quantities per request (input/output tokens, images, audio seconds, video seconds, characters), unit price used, cost and its basis (`provider_price` or `self_hosted_estimate`). |
| `ai_jobs` | Async work: kind, status, input, result, provider job ID, attempts, `run_after`, lock expiry, error, idempotency key. |
| `idempotency_keys` | Key, API key, request fingerprint, stored response and expiry, so a retried POST doesn't run twice. |
| `provider_usage` | Daily totals per provider (a view over `ai_requests` and `ai_usage`, not a second copy). |
| `model_evaluations` | Measured evaluation results: model, route, suite, metric, value, notes, who ran it and when. Only real runs. |

All workspace-owned rows are isolated by RLS. Admin-only tables are readable by
platform admins and written by the server. Key hashes are never selectable
through the API (column grants).

## 4. Security rules

- **Secrets:** provider keys, the API-key pepper and inference tokens live in
  server environment variables.
  - The database refers to a provider key by env var name, and only names with
    the `DAZUVO_PROVIDER_KEY_` prefix are accepted. This stops an admin from
    pointing a provider at a server they control and having another secret
    (such as the Supabase key) sent to it.
- **Two kinds of authentication, kept apart:** dashboard sessions (cookies) and
  API keys (Bearer). `/v1/*` ignores cookies, and dashboard routes ignore Bearer
  keys.
- **Inputs:**
  - The public API takes files as uploads or as DAZUVO file IDs that the key's
    workspace owns. It does not fetch arbitrary URLs, which prevents SSRF.
  - Provider and inference URLs are set by platform admins only, are https
    outside development, and are checked when they're saved.
- **Every request:**
  - schema validation, size limits and a request ID echoed as `x-request-id`;
  - a structured error body: `{ "error": { "type", "code", "message",
    "request_id" } }`;
  - bounded timeouts, and retries only on idempotent or not-yet-started work.
- **Self-hosted models:**
  - **Before deployment:** check the model's architecture is supported by the
    serving stack, estimate its GPU memory, confirm the licence allows
    commercial use, and run an evaluation stored in `model_evaluations`.
  - **What is never claimed:** no capability, model ID or cost figure is
    entered that hasn't been verified.

## 5. Plan

Each stage is built, tested (database and browser tests, plus the mock model
server extended per modality) and committed before the next.

| # | Stage | Delivers |
| --- | --- | --- |
| 1 | Audit and architecture | This document. |
| 2 | API gateway | `/v1` routing, Bearer auth module separate from sessions, request IDs, structured errors, validation, request logging, idempotency, `/v1/models`, `/v1/chat/completions` (streaming and not) on the current registry. |
| 3 | API keys | `api_keys`, permissions, hashing with pepper, create (shown once), revoke, rotate; per-key rate limits and quotas; workspace settings UI for owners and admins; admin view. |
| 4 | Model registry | `ai_providers`, `model_routes`, extended `ai_models`; providers and deployments become data; capability discovery (`GET /models` on a provider); health checks. |
| 5 | Core routing | Strategies (self-hosted-first, provider-first, self-hosted-only), capability, availability, latency, cost and capacity scoring, recorded fallbacks, workspace and key permissions. |
| 6 | Self-hosted adapter | `inference_servers`, vLLM health and metrics polling, capacity reporting, timeouts, concurrency limits; deployment runbook for rented GPUs. |
| 7 | Text integration | Dashboard and API both on Core routing; Business Brain context available to API callers who opt in. |
| 8 | Image | Contracts and adapters for understanding, generation and edits; private storage of results; `/v1/images/*`. |
| 9 | Audio | `/v1/audio/transcriptions` and `/v1/audio/speech` on the gateway; audio types in storage. |
| 10 | Video | `ai_jobs`, worker and sweeper, `/v1/videos/generations`, `GET /v1/jobs/{id}`; provider-job polling. |
| 11 | Usage accounting | `ai_requests` and `ai_usage` replace `ai_events`; configurable prices; self-hosted cost from entered GPU hourly rates; quota enforcement hooks. |
| 12 | Admin infrastructure | The admin sections listed in section 2 D. |
| 13 | Hardening | Abuse controls, retention jobs, error monitoring, load and failure tests. |

**Waiting on you (none of this blocks stages 2–5):**
- **Domain:** buying `dazuvo.com` (for `api.dazuvo.com`).
- **GPU provider:** choosing and funding a rented GPU provider (stage 6
  deployment).
- **Models:** which open-weight models to start with (licence review comes
  first).
- **External providers:** which, if any, to approve.
