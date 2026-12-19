# DAZUVO usage, subscriptions, model access and billing

Status: **plan**. Nothing in this document is built yet unless a stage below says so.

## 1. Audit of what exists

| Area | What is there today | Reuse |
|---|---|---|
| Authentication | Supabase Auth. `getSession()` verifies the token with the Auth server; `requireWorkspace()` and `requireAdmin()` guard pages and actions. | As is. |
| Roles | `profiles.platform_role` (`admin` or not). `workspace_members.role` is `owner`, `admin` or `member`. RLS helpers are `is_platform_admin()` and `has_workspace_role()`. | As is. Billing is managed by workspace owners and admins. |
| Workspaces | `workspaces.plan` is a text placeholder (`early_access`) that nothing reads. | It is replaced by a real subscription record and kept only for display. |
| Developer API | Workspace API keys with scopes, a per-minute limit, an optional monthly request quota and a model allow-list. `gateway()` wraps every `/v1` route, and `{ metered: true }` marks the routes that run models. | The metered hook is where credit reservation goes. |
| Model registry | `ai_models` (display name, provider model ID, category, modality, capabilities, enabled), `model_routes` (deployments), `ai_providers`, and `ai_settings` (DAZUVO Auto). `loadCatalog()` builds each person's selector from enabled models that have a working deployment. | The five-model lineup is five `ai_models` rows. Access comes from plan entitlements, never from display names. |
| Composer and selector | The model selector lists the catalog. Unavailable models are already shown as unavailable. | Gains a "locked" state with an upgrade action. |
| Usage recording | `recordAiEvent()` is the only writer of `ai_requests` (the request log) and `ai_usage` (stage 11: quantities and DAZUVO's cost in US dollars, from entered prices). | Credit settlement attaches to the same call, so no second counter is created. |
| Limits | Per-person rate limits (`consume_rate_limit`), per-key limits, and stage 11's `workspace_quotas` (monthly requests or dollars, set by admins). | `workspace_quotas` stays as an administrator's hard safety cap on cost. Plan allowances are added alongside it. |
| Audit | `audit_logs`, with triggers on AI configuration. | Billing changes use the same table with their own actions. No second audit table is created. |
| Payments | None. No provider, no webhooks, no transactions. | All new. |
| Scheduled jobs | `/api/internal/*`, protected by the scheduler secret (inference poll, jobs sweeper). | The expiry and reconciliation sweep goes here. |

## 2. Decisions this plan makes

1. **The workspace is the billing entity** (confirmed). Subscriptions, monthly allowances, wallets, purchases and boosts belong to a workspace, because API keys, members, limits and usage already do. Owners and admins buy; members use.
2. **The hourly window is per person within a workspace.** It is keyed by (workspace, user) and stored on the server with its start and reset times. Tabs, devices, refreshes and signing out and in all share it. API-key requests count against the window of the person who created the key.
3. **Credits are the customer's unit, and dollars stay internal.** Each request costs credits from configurable weights per model and kind: per 1,000 input or output tokens, per image, per audio minute, per 1,000 characters, per video second, with a minimum per request. Stage 11's dollar costs stay internal; margin is revenue minus that cost.
4. **Consumption order is a plan setting.** It defaults to the brief's order:
   1. Included capacity. The request must fit in both the hourly window and the monthly allowance.
   2. Purchased credits, oldest expiry first. They are allowed past the hourly cap only if the plan permits.
   3. An active boost's budget.

   Every request records which sources paid for it.
5. **Reserve, then settle.** A Postgres function reserves the estimated credits under row locks, then the model runs. Settlement charges the actual amount and releases the rest, or releases everything if nothing was consumed. Reservations expire after 15 minutes and are released by the sweep. The ledger is append-only: no updates or deletes, not even by admins. Corrections are new entries.
6. **Payments go through adapters.** One interface covers checkout for a subscription, top-up or boost, webhook verification and parsing, cancellation and refunds. Access and credits are granted only from a verified webhook, matched to the server's own record of what was bought, and processed once per provider event ID. A browser redirect never grants anything.
7. **Nothing commercial is invented.**
   - Plans start with placeholder allowances, clearly labelled for an administrator to change.
   - Prices are empty until an administrator enters them.
   - A plan, package or boost can't be bought until it has a price and a payment provider is configured.
8. **The five models are real registry entries.**
   - The selector shows only models that are configured and served.
   - Free plans are entitled to models 1 and 2; paid plans to all five. This is set in data, under Admin → Plans and billing, not in code.
   - Until those five models are registered, every model is on every plan, and a newly registered model joins every plan until an administrator restricts it. Nothing is locked by guesswork.
   - No model is described as better than another until the evaluation harness (stage B7) has results.
9. **Downgrades keep everything.**
   - When a subscription lapses, access falls back to the free plan's models and allowances.
   - Conversations, files and keys stay.
   - Paid-only features stop.
   - Unexpired purchased credits stay usable on the models the workspace can still use.

## 3. Payment providers

**Chosen: Paystack**, behind the adapter interface. The comparison that led to it follows.

What I could check:

- **Paystack**
  - Has Plans and Subscriptions APIs and one-time charges.
  - Signs webhooks with HMAC-SHA512 of the raw body using the secret key.
  - Third-party guides say Nigerian businesses can charge in NGN and USD.
  - This is the most direct fit, but USD for your account must be confirmed in your Paystack dashboard.
- **Flutterwave**
  - Has payment plans (subscriptions) and one-time charges.
  - Webhooks carry a shared secret in `verif-hash`, which is weaker than a body signature, so the event is re-fetched from the API before trusting it.
  - Whether USD plans work for a Nigerian account must be confirmed with Flutterwave.
- **Stripe**
  - Not available to Nigerian-registered businesses directly. It needs a foreign entity, such as a US company.
  - It is a later adapter if you set one up.

Recommendation: Paystack first, behind the adapter interface, with Flutterwave as a second adapter if needed. Test mode is used until your account is approved. Tax, VAT and invoicing obligations need your accountant's confirmation. They are not decided in code.

## 4. Stages

| Stage | Scope | Status |
|---|---|---|
| B1 | Plans and entitlements: `subscription_plans`, `workspace_subscriptions` (every workspace starts on Free), `plan_model_entitlements`, a feature catalogue and `plan_feature_entitlements`. A single server-side entitlement check, used by the dashboard, voice and `/v1` (locked model → `403 model_not_in_plan`). The selector shows locked models with an upgrade action. Admin pages for plans and entitlements, with every change audited. | Done (see below) |
| B2 | Credit engine: `model_usage_weights`, plan usage policies, `usage_sessions` (60-minute window), `usage_periods` (monthly), `usage_reservations`, `usage_ledger`, `credit_lots`, `credit_transactions`. Reserve and settle on every billable path, with tests for concurrency and double charging. | Done (see below) |
| B3 | People's view: a discreet usage indicator, the free and paid limit pop-ups (reset time from the server), and Settings → Usage and billing. | Done. The upgrade, buy-credits and extend buttons appear once B4 and B5 build checkout. |
| B4 | Payments: the adapter interface, `billing_transactions`, `billing_webhook_events` (raw, signature-checked, unique per provider event), the first provider adapter in test mode, the subscription lifecycle (trialing, active, past due, cancel at period end, cancelled, expired) and what each status allows. | Next after B2 and B3; Paystack, test mode |
| B5 | Top-ups and boosts: packages, checkout, credits added only by webhook, boost activation with server start and expiry times, and the expiry sweep. | After B4 |
| B6 | Admin Usage and Billing centre: plans, subscribers, packages, boosts, transactions, failed payments, refunds, webhook events, provider settings (no secrets shown), and revenue and margin from recorded data only. | After B5 |
| B7 | Model evaluations: a harness that runs fixed task sets (reasoning, multi-step, instructions, marketing strategy, multimodal) against each model, with latency and credits. Results are stored and shown to admins. No claims are made before results exist. | Can run in parallel |
| B8 | Hardening: abuse and fraud checks, reconciliation reports, load tests on reservation, and recovery after a crash mid-request. | Last |

### The brief's phases and these stages

| Brief phase | Stage |
|---|---|
| 1. Audit and architecture | This document |
| 2. Schema and the central entitlement service; 3. Five-model access control | B1 |
| 4. Hourly and monthly allowances; 5. Reservation and credit ledger | B2 |
| 9. Usage indicator and limit pop-ups | B3 |
| 8. Subscriptions and payments | B4 |
| 6. Top-ups; 7. Boosts | B5. Both need verified payment, so they come after the payment adapter. |
| 10. Admin Usage & Billing centre | B6 |
| 11. Security, concurrency, payment and end-to-end testing | Every stage has tests; B8 adds load, fraud and recovery tests. |

### Acceptance checklist (brief, part 15)

Each item names the test that covers it once it exists. Anything unticked isn't built yet.

- [x] A new workspace gets the free plan: `14_plans` (default plan), `plans.spec` (Settings shows Free).
- [x] Free users can use the models on the free plan, and can't use those outside it, on the dashboard or the API: `plans.spec`.
- [x] A workspace with an active paid plan can use all its models: `plans.spec` (admin grant).
- [x] Expired subscriptions lose paid entitlements: `14_plans` (period end, grace days), `plans.spec` (grant ended).
- [x] A user can't read another workspace's plan: `14_plans`.
- [x] Changing browser state or requests can't unlock a model: the server checks every request (`plans.spec` calls the reply endpoint and the API directly).
- [x] Hourly allowances enforced, resetting 60 minutes after the window's first request; refreshes and second devices can't reset them: `15_credits`, `credits.spec` (API, dashboard, reload, second browser). The same engine serves free and paid plans; each has its own figures.
- [x] Monthly credits follow the billing period (calendar month, or a paid subscription's own) and run out: `15_credits`, `credits.spec`.
- [x] Added credits survive hourly resets and are used once the month runs out: `15_credits`, `credits.spec`. (Bought credits arrive in B5 through the same lots.)
- [x] Usage weights applied, per model or by default: `15_credits`, `credits.spec`.
- [x] Failed requests release their hold: `15_credits`, `credits.spec`.
- [x] Concurrent requests can't overspend; no balance goes below zero; settling twice charges once: `15_credits`, `credits.spec` (six requests at once).
- [ ] Conversations and data stay after a downgrade (B4; nothing deletes them today).
- [ ] Top-ups credit exactly once; failed payments grant nothing; duplicate webhooks ignored; refunds and chargebacks recorded (B4/B5).
- [ ] Boosts start only after verified payment, expire on time, and can't be reused (B5).
- [x] The indicator and both pop-ups show the server's numbers and reset time, count down, ask the server again at zero, and fit desktop and mobile: `allowance.spec` (1440 px wide and a 390 px phone), `usage.test`.
- [ ] Paystack sandbox flows, once test keys are in Vercel (B4). Live payments are never used in testing.

### What stage B1 delivered

- **Schema** (`supabase/migrations/20261229000100_plans_entitlements.sql`):
  - `subscription_plans`, seeded with Free (the default) and Paid. Paid has no price until an administrator sets one.
  - `features`, the capability catalogue. Built capabilities are `available`; the rest are `planned` and never reported as included until they're built.
  - `plan_model_entitlements` and `plan_feature_entitlements`.
  - `workspace_subscriptions`, with at most one in progress per workspace. A paid subscription must name its provider and period.
  - `billing_settings`, holding the grace days after a failed renewal (3 by default).
- **Which plan applies.** `workspace_plan_id` returns a trial or active subscription inside its period, a past-due one inside the grace days, or else the default plan. `workspace_entitlements` returns the plan, its models and its built capabilities to members, admins and the server.
- **Enforcement** (`src/server/billing/entitlements.ts`), on the server for every path:
  - The dashboard's send and reply checks the model, attachments (`file_understanding`), research (`web_research`) and Business Brain.
  - Voice requires `audio`.
  - `/v1` lists only the plan's models. Naming another model is refused with `403 model_not_in_plan`; a capability outside the plan with `403 feature_not_in_plan`. Both are recorded.
- **Screens:**
  - The model picker lists models outside the plan as "Paid plans", disabled, with a link to the plan.
  - A conversation on such a model explains why and offers another.
  - Settings → Plan & usage shows the plan to every member.
- **Admin:**
  - Plans and billing: each plan's price, models and capabilities; adding and removing plans; grace days.
  - On a workspace's page, give it a plan without payment (with a reason and an optional end date) or end that grant.
  - Every change is audited, the grants in the workspace's own log.
- **Tests:** `supabase/tests/database/14_plans.test.sql` and `tests/e2e/plans.spec.ts`.

### What stage B3 delivered

- **Where the numbers come from** (`src/server/billing/usageStatus.ts`): `loadUsageSnapshot` reads `workspace_usage` (this person's hour, the workspace's period, added credits) and asks the credit engine with a dry run, which holds nothing, whether an ordinary message would be accepted now. The dashboard shows "limit reached" only when the engine says so. The shell loads it with every page, and `usageStatusAction` reads it again after a refusal, when the window regains focus, and when a reset time passes.
- **The meter** (`src/features/usage/Usage.tsx`): a small ring next to the model picker. It shows how much of this hour's allowance is used, turns amber from 80% and red when the engine would refuse a message, and then shows the countdown. Clicking it opens the details: this hour, this period, and added credits, with a link to Settings → Plan & usage.
- **The composer notice:** while the engine would refuse a message, a line above the composer says so and when it resets. Sending stays possible, and the server decides.
- **The pop-ups** open when the server refuses a message, a reply or a dictation because the allowance is spent. They never open while a reply is being written: credits are held before a reply starts, and a reply that runs past the allowance finishes (the extra is recorded as uncharged).
  - Free: "Your usage limit has been reached" and the brief's message, word for word, for the hourly limit. The monthly limit has its own sentence.
  - Paid: "You've reached your current usage limit", the period's balance and added credits.
  - The countdown runs to the reset time the server sent, corrected for the device's clock. At zero the pop-up asks the server again, and says "Your allowance is back" only if the server agrees.
  - Only working controls are shown. Until checkout exists (B4, B5), there are no Upgrade, Buy credits or Extend usage buttons, and the paid message doesn't offer more capacity. Its second sentence becomes the brief's ("You can wait for your next reset or add more capacity to continue") once one of those exists. Each is switched on in `CAPACITY_ACTIONS`.
  - On phones the pop-up is a bottom sheet.
- **Tests:** `tests/e2e/allowance.spec.ts` (free, paid, phone) and `tests/unit/usage.test.ts`. `credits.spec` now expects the pop-up where it expected the inline message.

### What stage B2 delivered

- **Schema** (`supabase/migrations/20261230000100_credit_engine.sql`):
  - `usage_policies`: each plan's credits an hour and a month, whether purchased credits may go past the hour, and which credits are used first. A new plan copies the default plan's.
  - `model_usage_weights`: credits per 1,000 tokens read and written, per image, per audio minute, per 1,000 characters spoken, per video second, and a minimum. One default row, plus a row for any model that needs its own.
  - `usage_sessions` (each person's window), `usage_periods` (each workspace's period), `credit_lots` and `credit_transactions` (added and, from B5, bought credits), `usage_reservations` and `usage_reservation_lots` (holds), and `usage_ledger` (what each request was charged, from where).
  - The ledger and credit transactions are append-only: a trigger refuses updates and deletes from everyone, the server included.
- **The engine:**
  - `reserve_credits` locks the person's window, then the workspace's period, then its lots, always in that order. It works out what is free and holds the estimate. A refusal says which limit and when it resets.
  - `settle_credits` charges what the request actually used, from the hold, and releases the rest. Anything beyond the hold comes from what is still free. Whatever can't be charged is recorded as uncharged; no balance goes below zero.
  - `release_credits` gives a hold back. Holds expire after 15 minutes (2¼ hours for video jobs). They are released by that person's next request, or by the scheduled sweeper.
  - The hourly window starts at the first accepted request and lasts 60 minutes, on the database's clock.
  - The monthly period is the paid subscription's own, or else the calendar month (UTC).
- **Every billable path holds credits before the model runs:**
  - The dashboard reply, voice dictation and spoken replies.
  - `/v1` chat (streamed or not), images, transcription, speech, and video jobs.
  - The dashboard checks, without holding anything, before saving a message, so a refused message isn't saved.
  - The request log settles or releases the hold. A failed request is never charged.
- **Refusals:**
  - `/v1` answers `429 usage_limit_reached` with `Retry-After` and `details.reason` (`hourly`, `monthly` or `too_large`) and `details.resets_at`.
  - The dashboard shows the limit pop-ups (stage B3).
  - If the allowance can't be checked, the request doesn't run (`503 usage_unavailable`).
- **Admin:**
  - Each plan's allowances, and the weights, under Plans and billing.
  - On a workspace's page: its credits, and adding or removing unspent credits with a reason.
  - Every change is audited.
- **People:** Settings → Plan & usage shows their credits this hour (and when the hour resets), the workspace's credits this period, and any added credits.
- **Placeholders:** the allowances seeded are Free 100 an hour and 2,000 a month, Paid 1,000 an hour and 50,000 a month. The weights are 1 and 4 credits per 1,000 tokens read and written, 20 an image, 5 an audio minute, 2 per 1,000 characters spoken, 10 a video second, minimum 1. Set real figures before launch.
- **Tests:** `supabase/tests/database/15_credits.test.sql`, `tests/e2e/credits.spec.ts` and `tests/unit/creditRules.test.ts`.

Infrastructure stages 12 (admin infrastructure) and 13 (hardening) from `docs/INFRASTRUCTURE.md` are still to do. B6 and B8 cover part of them.

## 5. What this plan does not claim

- No model is deployed as "Model 3, 4 or 5" yet. Today there is one external model, Gemini, and DAZUVO's own server isn't running. The lineup needs real deployments before paid plans are worth selling.
- Features named in the brief that don't exist yet are only entitlement keys, so access can be set in advance. No interface claims they work until each one is built. These are market research, competitor intelligence and campaign workflows.
