# DAZUVO AI infrastructure: audit, architecture and plan

Status: **stages 1–6 done** (audit and plan; API gateway; API keys; model
registry; core routing; self-hosted adapter). Sections 2–4
describe the target; section 5 says which stages are done. Nothing self-hosted
is deployed yet: [SELF_HOSTING.md](SELF_HOSTING.md) is the runbook for the
first GPU server. The public API is documented in [API.md](API.md).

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
- Usage records (`ai_events`, renamed `ai_requests` in stage 2), with no content stored.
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

| # | Stage | Delivers | State |
| --- | --- | --- | --- |
| 1 | Audit and architecture | This document. | Done |
| 2 | API gateway | `/v1` routing, Bearer auth module separate from sessions, request IDs, structured errors, validation, request logging, idempotency, `/v1/models`, `/v1/chat/completions` (streaming and not) on the current registry. | Done |
| 3 | API keys | `api_keys`, permissions, hashing with pepper, create (shown once), revoke, rotate; per-key rate limits and quotas; workspace settings UI for owners and admins; admin view. | Done, except the platform-admin view of all keys, which moves to stage 12 |
| 4 | Model registry | `ai_providers`, `model_routes`, extended `ai_models`; providers and deployments become data; capability discovery (`GET /models` on a provider); health checks. | Done (scheduled health checks move to stage 6) |
| 5 | Core routing | Strategies (self-hosted-first, provider-first, self-hosted-only), capability, availability, latency, cost and capacity scoring, recorded fallbacks, workspace and key permissions. | Done for strategy, availability, health, latency, priority and failover. Capacity (load and concurrency) added in stage 6; cost scoring waits for stage 11 prices |
| 6 | Self-hosted adapter | `inference_servers`, vLLM health and metrics polling, capacity reporting, timeouts, concurrency limits; deployment runbook for rented GPUs. | Done in code and tested against a stand-in server; no GPU server deployed yet. RunPod (Pods as vLLM, Serverless endpoints with their own health reading) added later: [RUNPOD.md](RUNPOD.md) |
| 7 | Text integration | Dashboard and API both on Core routing; Business Brain context available to API callers who opt in. | Done (the API still takes text only; attachments and web research stay dashboard-only) |
| 8 | Image | Contracts and adapters for understanding, generation and edits; private storage of results; `/v1/images/*`. | Done, synchronous only (long-running image jobs wait for stage 10's job queue); tested against the stand-in server, no image model deployed yet |
| 9 | Audio | `/v1/audio/transcriptions` and `/v1/audio/speech` on the gateway; audio types in storage. | Done; tested against the stand-in server, no speech model deployed yet. The dashboard's voice features keep their own settings until stage 12 |
| 10 | Video | `ai_jobs`, worker and sweeper, `/v1/videos/generations`, `GET /v1/jobs/{id}`; provider-job polling. | Done; tested against the stand-in server, no video model deployed yet. Video understanding added (`/v1/videos/understandings`) |
| 11 | Usage accounting | `ai_usage` alongside `ai_requests` (which replaced `ai_events` in stage 2); configurable prices; self-hosted cost from entered GPU hourly rates; quota enforcement hooks. | Done. Costs appear only where an administrator has entered a price or hourly rate; no real prices are entered yet |
| 12 | Admin infrastructure | The admin sections listed in section 2 D. | Not started |
| 13 | Hardening | Abuse controls, retention jobs, error monitoring, load and failure tests. | Not started |

### What stages 2–3 delivered

- `/v1` route handlers in this app (`src/app/v1`), with the gateway in
  `src/server/gateway`: Bearer-key authentication that never reads cookies,
  request IDs, one error shape, JSON validation with a 2 MB body cap,
  per-key rate limits and monthly quotas, idempotency for non-streamed POSTs,
  and a JSON 404 for every other path.
- `GET /v1/models` and `POST /v1/chat/completions` (streamed and not) on the
  existing model registry and DAZUVO Auto. A named model is used exactly or
  refused; Auto reports the model it chose and whether it fell back.
- Migration `20261221000100_api_gateway.sql`: `ai_models.slug` (public model
  IDs), `api_keys`, `api_key_permissions`, `api_key_models`,
  `idempotency_keys`; `ai_events` renamed `ai_requests` with request ID,
  source, key, endpoint, requested model, HTTP status and error code. Keys are
  created and revoked only through `create_api_key` and `revoke_api_key`,
  which check the caller's role and write the audit log.
- Settings → API keys for workspace owners and admins: create (shown once),
  rotate (24-hour overlap), revoke, usage this month. Admin → AI gained the
  "API model ID" field.
- Tests: `supabase/tests/database/06_api_gateway.test.sql` and
  `tests/e2e/api.spec.ts`.

### What stages 4–5 delivered

- Migration `20261222000100_providers_routing.sql`:
  - `ai_providers`: the built-in `dazuvo` server, plus any OpenAI-compatible
    servers an admin registers. Each is self-hosted or external, and external
    ones are used only once switched on **and** approved, with a
    data-handling note.
  - Keys are never stored. A provider names the server environment variable
    that holds its key, and only `DAZUVO_PROVIDER_KEY_*` names are accepted,
    so an admin can't point another server secret at a URL of their choosing.
  - The built-in row can be switched off but not changed or removed.
  - `provider_health` holds the last status, latency, error and discovered
    model list. Only the server writes it, and it isn't audited.
  - `model_routes` holds further deployments of a model on other providers,
    with priorities.
  - `ai_models` gained modality, version, licence, licence link, commercial
    use and a per-model routing strategy. `ai_settings` gained the platform
    strategy and a failover switch. `ai_requests` now records the deployment,
    provider kind, attempts and whether failover happened.
  - Every provider and deployment change is audited.
- Provider addresses are checked before use (`src/server/ai/providerUrl.ts`):
  - https only in production;
  - no credentials or query strings in the address;
  - no private, loopback, link-local or cloud-metadata hosts.
  Hostnames aren't DNS-resolved yet, so a public name pointing at a private
  address isn't caught. That check moves to stage 13.
- Routing (`src/server/ai/routing.ts`):
  - A model's deployments are its primary one plus enabled routes. Only those
    on usable providers count: configured, switched on, approved, chat-capable.
  - Deployments are grouped by strategy (self-hosted first, provider first,
    or self-hosted only), then ordered so that a provider which failed in the
    last minute goes last, then by priority, then by measured latency.
  - If a deployment fails before any text is sent, the next one is tried, up
    to 3 attempts. Bad requests are not retried. The dashboard and the
    `/v1` API share this path. The API reports `served_by` and
    `deployment_fallback`, and the request log records which deployment
    answered.
- Admin → AI → "Providers and deployments":
  - register, edit, approve and remove providers;
  - "Check now" lists the models a server reports (capability discovery);
  - add, switch and remove deployments.
  "Models and routing" gained the licence fields, the per-model strategy and
  the platform strategy and failover setting.
- Tests:
  - `supabase/tests/database/07_providers_routing.test.sql`
  - `tests/e2e/routing.spec.ts`: registration, strategies and approval, API
    failover and dashboard failover, using two mock servers and one dead
    address
  - `tests/unit/providerUrl.test.ts`

**Not done yet, honestly:**
- Nothing self-hosted is deployed. The `dazuvo` provider stays "not
  configured" until `DAZUVO_AI_BASE_URL` points at a running server.
- Health checks run when an admin presses "Check now" and from real requests.
  Scheduled polling comes with the stage 6 server metrics.
- Routing doesn't weigh cost or GPU capacity yet.
- Workspace-level provider restrictions are not built. The key's model
  allow-list still applies.

### What stage 11 delivered

- Migration `20261228000100_usage_accounting.sql`:
  - `ai_prices`: an external provider's published prices for one of its
    models (per million input and output tokens, per image, per minute of
    audio, per million characters, per second of video), with where the
    price was read. Only for external providers. Only platform admins read
    or write it. Token prices entered on models before this stage moved here,
    and the two model columns were dropped: a price belongs to a provider's
    deployment, not to the model.
  - `ai_usage`: one row per request that reached a model, keyed by the
    request ID in `ai_requests`. It records the workspace, user, API key,
    source, kind, modality, status, requested and actual model, provider and
    its kind, deployment fallback, attempts, the quantities (tokens, images,
    audio, video, characters, processing time) and the cost with how it was
    worked out (`cost_basis`) and the price used. Only platform admins read
    it; only the server writes it.
  - `provider_usage`: a view of daily totals per provider over `ai_usage`
    (reads with the caller's access, so only admins see rows).
  - `workspace_quotas`: monthly limits per workspace, in requests and in
    US dollars. Platform admins set them; the workspace's owners and admins
    can read them.
  - Functions: `workspace_month_usage` (service role only; the limit check),
    `workspace_usage_summary` (a workspace's quantities for its owners and
    admins, without costs), `ai_usage_breakdown` (admins' totals).
  - Price and limit changes are written to the audit log.
- Costing (`src/server/ai/pricing.ts`, `usage.ts`), applied by
  `recordAiEvent` for every served request:
  - external provider: quantities × the entered prices (`provider_price`);
  - DAZUVO server: processing time × the server's entered hourly rate ÷ the
    requests it runs at once (`self_hosted_estimate`). This is the request's
    share of the rental, not the rental bill: a rented server costs its
    hourly rate whether busy or idle;
  - test provider: `not_billable`;
  - anything without the figure it needs (no price, no hourly rate, a
    quantity the provider didn't report): `unpriced`, with the reason. No
    cost is guessed.
  `ai_requests.cost_estimate` keeps the same figure.
- Limits: the dashboard (sending a message, replies, dictation and voice)
  and the metered API endpoints (chat, images, audio, videos) check the
  workspace's monthly limits before doing any work. Over a limit, the API
  answers `429 workspace_quota_exceeded` with `Retry-After` until the month
  ends (UTC), and the dashboard shows the same message without saving the
  message. Failed requests don't count. Requests already running when a
  limit is reached are allowed to finish, so a workspace can go slightly
  over.
- Admin → AI: "Prices" lists every model an external provider serves
  (including voice services) with the units that kind of model is charged
  in, and each DAZUVO server's hourly rate. "Usage and costs" gives totals
  for this month or the last 7 or 30 days: requests, failures, fallbacks,
  external cost, self-hosted estimate, unpriced requests, and breakdowns by
  provider, model and workspace. Admin → Workspaces → a workspace: its
  month's requests and cost, and its limits.
- Settings → Usage, for workspace owners and admins: this month's requests
  against the limit, by model and source, as quantities only. DAZUVO's
  costs aren't shown to workspaces.
- Tests: `supabase/tests/database/13_usage.test.sql`,
  `tests/e2e/usage.spec.ts`, `tests/unit/pricing.test.ts`.

**Not done yet, honestly:**
- No real prices are entered. An administrator copies each provider's
  published prices into Prices. Until then, external requests are unpriced.
- Providers that charge in other ways (cached tokens, per request, image size
  or quality tiers, free allowances) are recorded at the units above only.
  Treat the figures as estimates and check them against the provider's bill.
- Plans, invoices and payments are not built. Limits are set per workspace
  by an administrator; they're the hook for plans later.

### What stage 10 delivered

- Jobs (`src/server/ai/jobs.ts`): work too long for one request.
  - The API checks the request, stores an `ai_jobs` row and answers `202` at
    once. The job then moves forward in steps: send it to the model server,
    check on it, collect the result.
  - Each step is taken under a lease (`claim_ai_job`, `claim_due_ai_jobs`:
    `for update skip locked`), so two workers never run the same step. A
    worker that dies mid-step loses its lease after 330 seconds; the next
    claim counts that as a failed try and carries on.
  - Steps run in the background after the response that created the job
    (`after()`), when a client reads a job whose step is due, and from the
    sweeper.
  - Busy or unreachable servers are retried with doubling waits (15 s, 30 s,
    60 s), up to 4 tries. Refusals fail at once. A job stops after two hours.
  - A cancelled job is never overwritten: every update is conditional on the
    job still being queued or running.
  - Each finished job writes one `ai_requests` row under the request ID that
    created it, with `video_ms` (the length made or watched).
  - Idempotency: creating a job goes through the gateway's
    `Idempotency-Key` handling, so a retry returns the same job.
- Sweeper: `GET`/`POST /api/internal/jobs/run` (which also releases credit holds left by requests that never finished and writes off expired credits), with the same scheduler
  secret as the inference poll (`src/server/security/cron.ts`). It moves
  along up to 10 due jobs each run, picks up jobs whose worker died, and
  deletes jobs that finished more than 30 days ago (their files stay).
  `docs/SELF_HOSTING.md` section 6 schedules it every minute.
- Video generation: models with `modality = 'video'` and
  `capabilities { task: 'generation', durations, sizes, fromImage }`, routed
  like other models on providers that offer `video`. The OpenAI-compatible
  adapter speaks the `/videos` job API (create, status, content, delete).
  Provider job IDs are validated before they're used in a path. The result
  is downloaded (at most 50 MB), recognised by its bytes (MP4, WebM,
  QuickTime; `videoFormat.ts`, which also reads the length from MP4 and
  QuickTime headers), and kept as a private file.
- Video understanding: chat models marked "Watches video"
  (`capabilities.video`) answer a prompt about an uploaded video, sent to the
  model as a `video_url` data part. Runs as a job too.
- Migration `20261227000100_video_jobs.sql`:
  - `ai_files` takes video (MP4, WebM, QuickTime) up to 50 MB; other kinds
    stay at 25 MB. The `ai-media` bucket takes the video types, up to 50 MB;
  - `ai_requests` gains the `video_generation` and `video_understanding`
    kinds and `video_ms`;
  - `ai_jobs`, readable by a workspace's owners and admins and by platform
    admins, written only by the server; the two claim functions, executable
    by the service role only.
- API: `POST /v1/videos/generations`, `POST /v1/videos/understandings`,
  `GET /v1/jobs/{id}`, `POST /v1/jobs/{id}/cancel`; video uploads through
  `POST /v1/files`; `/v1/models` lists video models and the chat models that
  watch video. Jobs of other workspaces answer `404`. New key permissions in
  Settings → API keys: "Video", and "Jobs" (follow and cancel jobs only).
- Admin → AI models: "What it makes" offers video, with clip lengths, sizes
  and "Can start from an image"; chat models have a "Watches video" box.
  Usage shows seconds of video.
- Tests:
  - `supabase/tests/database/12_video_jobs.test.sql`: file limits, job
    constraints, who can read and write jobs, claiming and lease expiry;
  - `tests/e2e/video.spec.ts`: the generation lifecycle with polling,
    idempotent replay, private storage and the request log; refusals;
    starting from an image; retries and failures; cancelling; the sweeper
    taking over a job whose worker died; video understanding; the admin form
    and key permissions;
  - `tests/unit/videoFormat.test.ts`.
  The mock server's videos are empty MP4 containers, not generated video.

**Not done yet, honestly:**
- No video model is deployed. Open video models need a large rented GPU and
  a server that offers the `/videos` job API; none is chosen. Everything is
  tested against the stand-in server only.
- Whether a hosted provider's video API matches the `/videos` contract has
  to be checked per provider before it is registered.
- Video jobs are costed from a price per second of video (stage 11), once an
  administrator enters one.
- Without the scheduled sweeper, a job nobody reads waits until someone does.
  Set up the schedule in `docs/SELF_HOSTING.md` section 6.
- The dashboard has no video features; video is API-only for now.

### What stage 9 delivered

- Core (`src/server/ai/audio.ts`):
  - audio models are `ai_models` rows with `modality = 'audio'` and
    `capabilities.task` set to `transcription` or `speech` (speech models also
    list their `voices`). They're routed like text and images, with the same
    strategies, failover, concurrency slots and request log, on providers that
    offer speech to text or text to speech;
  - audio is recognised by its bytes (MP3, WAV, OGG, WebM, FLAC, M4A;
    `audioFormat.ts`), never by a declared type or file name;
  - speech is checked before anything is sent: if a server answers with
    something that isn't audio, that deployment counts as failed and the next
    one is tried. Streams over 25 MB are cut off.
- Files (`src/server/ai/media.ts`, shared with images): kept files, direct
  uploads and the checks on first use.
- Migration `20261226000100_audio.sql`:
  - `ai_files` takes audio as well as images, with each kind tied to its own
    types, files up to 25 MB, a `status` (`pending` or `ready`) that only
    uploads can be `pending` in, and no model for uploads;
  - the `ai-media` bucket takes the audio types, up to 25 MB.
- API:
  - `POST /v1/audio/transcriptions`: multipart up to 4 MB, or an uploaded
    file's ID; optional language; JSON or plain text;
  - `POST /v1/audio/speech`: streamed audio, or kept as a private file with
    `dazuvo.keep`; voices checked against the model's list;
  - `POST /v1/files`: direct uploads of audio or images up to 25 MB, through a
    two-hour signed upload address that takes one upload only. The bytes are
    checked on first use; anything that isn't what it claimed is deleted;
  - files routes serve audio too. Each file needs the permission of its kind;
  - `/v1/models` lists audio models with their task and voices;
  - new key permission: "Audio" in Settings → API keys.
- Admin → AI models: "What it makes" offers speech to text and text to speech,
  with a voices field for speech models. Audio models never appear among chat
  models.
- Tests:
  - `supabase/tests/database/11_audio.test.sql`;
  - `tests/e2e/audio.spec.ts`: transcription (upload and file ID), speech
    (streamed and kept), direct uploads, checks on first use, isolation
    between workspaces, permissions, refusal of non-audio from servers,
    failover, and the admin form. `images.spec.ts` also covers image uploads;
  - `tests/unit/audioFormat.test.ts`.
  The mock server's transcript is a fixed sentence and its speech a tone, not
  AI.

**Not done yet, honestly:**
- No speech model is deployed. Whisper-style transcription can run on vLLM or
  a dedicated server on a rented GPU, and speech needs its own server. Neither
  is chosen. Everything is tested against the stand-in server only.
- The dashboard's dictation and voice mode still use their own settings
  (Admin → AI → Voice services), not the registry's audio models. Bringing
  them together is part of stage 12.
- Uploads that are started and never sent stay as `pending` records until
  the retention jobs of stage 13.
- No audio prices: audio requests have no cost estimate until stage 11.
- Streamed speech has to finish within the 300-second function limit.
- Requests are synchronous. Long recordings will need the job queue
  (stage 10).

### What stage 8 delivered

- Contracts (`src/server/ai/types.ts`):
  - `ImageAdapter`, with `generate` and `edit`. Images travel as bytes, and an
    adapter never fetches a URL a server returns.
  - Messages can carry images (`AiMessage.attachments`) for models that read
    them.
- OpenAI-style adapter (`adapters/compatible.ts`): `POST /images/generations`
  and `/images/edits`, asking for base64 data. A server that sends links is
  treated as failing. vLLM providers don't offer image generation.
- Core (`src/server/ai/images.ts`):
  - image models are `ai_models` rows with `modality = 'image'`, routed with
    the same strategies, failover, concurrency slots and request log as text
    (`runOnDeployments` in `routing.ts`);
  - every returned image is checked by its bytes (PNG, JPEG or WebP, at most
    20 MB) before it's kept (`imageFormat.ts`);
  - kept images go to the private `ai-media` bucket, each with an `ai_files`
    row.
- Migration `20261225000100_images.sql`:
  - `ai_files`. Owners and admins of the workspace can read it; only the server
    writes it;
  - the `ai-media` bucket, which is private and has no storage policies for
    signed-in people, so only the server reads and writes it;
  - `ai_requests` accepts `image_generation` and `image_edit` requests, and
    records `image_count`.
- API:
  - `POST /v1/images/generations` and `/v1/images/edits` (multipart, or an
    existing file's ID);
  - `GET` and `DELETE /v1/files/{id}`, and `GET /v1/files/{id}/content`, for
    the key's own workspace only;
  - results are returned as hour-long signed links, or inline as base64;
  - image understanding in `/v1/chat/completions`: base64 `data:` URLs or file
    IDs, for models that read images. Web addresses are refused, so nothing
    can point DAZUVO at internal URLs;
  - `/v1/models` lists image models with their sizes, image limit and whether
    they edit.
  - New key permission: "Images" in Settings → API keys.
- Admin → AI models:
  - "What it makes" (text or images);
  - for image models: sizes, most images per request, and whether the model
    makes or edits images;
  - image models never appear among chat models, in Auto's routes or the
    default model;
  - usage counts images.
- Fix found while testing: after a refused save, the model form showed "Text"
  in the type menu while still showing the image fields, so saving again would
  have registered an image model as a text model. The form now keeps the two in
  step.
- Tests:
  - `supabase/tests/database/10_images.test.sql`;
  - `tests/e2e/images.spec.ts`: generation, edits, masks, files and isolation
    between workspaces, refusal of links and non-images from servers, image
    understanding, failover, and the admin form;
  - `tests/unit/imageFormat.test.ts`.
  The mock server makes single-colour PNGs, which are not generated images.

**Not done yet, honestly:**
- No image model is deployed. Diffusion models don't run on vLLM. Serving one
  needs an OpenAI-style image server on a rented GPU, which isn't chosen yet.
  Everything is tested against the stand-in server only.
- Requests are synchronous, within the 300-second function limit. Slow models
  will need the job queue (stage 10).
- Hosting limits request and inline response bodies to about 4 MB, so uploads
  and `b64_json` results are capped there. Links have no such cap.
- Kept images have no automatic expiry. Retention jobs come in stage 13. They
  stay until a key deletes them, or their workspace is deleted, which removes
  the records; the stored objects then need a cleanup job, also stage 13.
- No per-image prices: image requests have no cost estimate until stage 11.
- The dashboard has no image generation screen. Image models are API-only for
  now. The dashboard already reads attached images with models that accept
  attachments.

### What stage 7 delivered

- One text path, `src/server/ai/text.ts`, now used by both the dashboard reply
  route and `POST /v1/chat/completions`:
  - `runText` wraps Core routing (`streamChat`): deployment choice, failover,
    capacity slots and time limits. It counts tokens and characters and writes
    the `ai_requests` row.
  - `businessContextBlock` reads the workspace's Business Brain and frames it
    for the prompt. It is limited to 24,000 characters, and a cut is marked as
    such.
  - The DAZUVO system prompt lives here, rather than in the reply route.
- Migration `20261224000100_text_integration.sql`:
  - adds the `business_context` key permission (and reserves `images`,
    `audio`, `video` and `jobs` for later stages; no endpoint accepts them
    yet);
  - adds `ai_requests.business_context`, recording whether stored business
    details were added to the prompt. The details themselves aren't stored.
- API opt-in. A request with `"dazuvo": { "business_context": true }`:
  - needs a key with the `business_context` permission, or it is refused with
    `403 business_context_not_allowed`;
  - gets the context of the key's own workspace only. A request can't name
    another workspace;
  - is answered with `dazuvo.business_context`: `"included"`, or `"empty"`
    when the workspace has stored nothing yet;
  - is refused with `503 business_context_unavailable` if the Brain can't be
    read. It is never answered without the context it asked for.
  Without the option, nothing from the Brain is sent, even when the key has
  the permission.
- Settings → API keys has a "Business Brain" permission. It needs "Chat
  completions" too, and the form says what holding it lets someone do.
- Empty Business Brain sections are no longer sent as bare headings. A new
  workspace's context is empty, rather than a list of titles.
- Tests:
  - `supabase/tests/database/09_text_integration.test.sql`;
  - `tests/e2e/text.spec.ts`: API opt-in, refusal without the permission,
    isolation between workspaces, streaming, the settings form, and the
    dashboard's Brain switch with an empty and a filled Brain.
  The mock server now says which business it was given.

**Not done yet, honestly:**
- The API accepts text only. Image and file parts are still refused, and web
  research isn't offered on the API (stages 8 and later).
- There's no endpoint for reading the Business Brain directly. It reaches API
  callers only as prompt context.
- Context is the whole Brain, cut at 24,000 characters. There's no retrieval
  of the relevant parts, and documents in the Brain aren't included.

### What stage 6 delivered

- Migration `20261223000100_inference_servers.sql`:
  - **Server software:** a self-hosted provider can be marked as running vLLM
    (`ai_providers.adapter`).
  - **Start time limit:** each provider has one (`start_timeout_ms`), alongside
    the request time limit. Reasoning chunks (`reasoning_content`, `reasoning`)
    count as a start; the last deployment a request can try is waited for. The
    request time limit (`timeout_ms`) counts from the last thing the server
    sent, not from the start of the request. A server that answered but was slow
    isn't recorded as down.
  - **`inference_servers`:** what an admin enters about the machine — hosting,
    region, GPU type and count, concurrency limit, and rental cost per hour.
    Nothing in it is measured. Only self-hosted providers can have one.
  - **Load readings:** `provider_health` gained running and waiting requests,
    KV-cache use and when they were read. Only the server writes them, and
    they aren't audited.
  - **`inference_slots`:** one row per request in flight to a server with a
    limit. Slots are taken and released only by the server, through
    `acquire_inference_slot` and `release_inference_slot`, which only the
    service role can run. A slot expires after its request's time limit, so a
    crashed request can't hold it.
  - Every change to server details is audited (`inference_server.*`).
- vLLM adapter (`src/server/ai/adapters/vllm.ts`, `src/server/ai/prometheus.ts`):
  - reads `/health` and Prometheus `/metrics` (`vllm:num_requests_running`,
    `vllm:num_requests_waiting`, `vllm:kv_cache_usage_perc`, and the older
    `vllm:gpu_cache_usage_perc`);
  - sends the provider's key to them, since vLLM's own key check doesn't cover
    them;
  - a figure the server doesn't report stays empty.
- Routing additions (`src/server/ai/routing.ts`):
  - Within a strategy group, a server whose reading in the last two minutes
    showed queued requests, or a KV cache at least 95% full, is tried after
    those that didn't.
  - A server at its concurrency limit is passed over without being called. If
    every deployment is full, the request is refused as busy
    (`503 upstream_busy` on the API).
  - If no text arrives within the start limit, the request moves to the next
    deployment.
- Scheduled poll: `POST /api/internal/inference/poll`, with
  `Authorization: Bearer <DAZUVO_CRON_SECRET>`, checks every configured,
  switched-on provider. The runbook schedules it every minute with Supabase
  `pg_cron`. Without it, a vLLM server whose last reading is over a minute old
  is checked again in the background after a request.
- Admin → Providers and deployments:
  - server software, both time limits and the server details;
  - each server's GPU, hosting, region and entered cost;
  - its last reported load, and how many DAZUVO requests are in progress out
    of its limit. "Check now" shows the load too.
- Runbook: [SELF_HOSTING.md](SELF_HOSTING.md) covers choosing a model (licence,
  vLLM support, memory), the server, vLLM in Docker, HTTPS and the key at a
  reverse proxy, registration, scheduled readings, evaluation and operations.
- Tests:
  - `supabase/tests/database/08_inference_servers.test.sql`;
  - `tests/e2e/inference.spec.ts`: admin flow, poll and its secret,
    load-aware ordering, concurrency slots, start time limit;
  - `tests/unit/prometheus.test.ts`.
  The mock server now serves `/health` and `/metrics` like vLLM.

**Not done yet, honestly:**
- No GPU server is rented or deployed, so nothing self-hosted is serving
  requests. The code has only been tested against the stand-in server.
- The runbook's vLLM details follow vLLM's documentation as of December 2026.
  Check them against the version you pin.
- Cost isn't used in routing, and entered rental costs aren't turned into
  per-request estimates yet (stage 11).
- There's no admin-only preview of a model before switching it on for
  everyone.
- Hostnames in provider addresses still aren't DNS-checked for private
  addresses (stage 13).

**Waiting on you (needed to deploy, not to build the next stages):**
- **Domain:** buying `dazuvo.com` (for `api.dazuvo.com`).
- **GPU provider:** choosing and funding a rented GPU provider (stage 6
  deployment).
- **Models:** which open-weight models to start with (licence review comes
  first).
- **External providers:** which, if any, to approve.
