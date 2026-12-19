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
| B2 | Credit engine: `model_usage_weights`, plan usage policies, `usage_sessions` (60-minute window), `usage_reservations`, `usage_ledger`, `credit_wallets`, `credit_lots`, `credit_transactions`. Reserve and settle on every billable path, with tests for concurrency and double charging. | Not started |
| B3 | People's view: a discreet usage indicator, the free and paid limit pop-ups (reset time from the server), and Settings → Usage and billing. | Not started |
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
- [ ] Hourly allowances (free and paid) enforced, resetting 60 minutes after the window's first request; refreshes and second devices can't reset them (B2).
- [ ] Monthly credits reset at the billing boundary; purchased credits survive hourly resets (B2).
- [ ] Usage weights applied; failed tasks release their reservations; concurrent requests can't overspend; no negative balances (B2).
- [ ] Conversations and data stay after a downgrade (B2/B4; nothing deletes them today).
- [ ] Top-ups credit exactly once; failed payments grant nothing; duplicate webhooks ignored; refunds and chargebacks recorded (B4/B5).
- [ ] Boosts start only after verified payment, expire on time, and can't be reused (B5).
- [ ] Desktop and mobile layouts of the indicator and pop-ups (B3).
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

Infrastructure stages 12 (admin infrastructure) and 13 (hardening) from `docs/INFRASTRUCTURE.md` are still to do. B6 and B8 cover part of them.

## 5. What this plan does not claim

- No model is deployed as "Model 3, 4 or 5" yet. Today there is one external model, Gemini, and DAZUVO's own server isn't running. The lineup needs real deployments before paid plans are worth selling.
- Features named in the brief that don't exist yet are only entitlement keys, so access can be set in advance. No interface claims they work until each one is built. These are market research, competitor intelligence and campaign workflows.
