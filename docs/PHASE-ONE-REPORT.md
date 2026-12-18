# DAZUVO Phase One: delivery report

Branch: `claude/exciting-clarke-d8wskw`. It is **not merged to `main`**:
merging deploys to production, and production has no Supabase project, keys or
SMTP yet (see "Requires external configuration").

Everything in section 1 was run and checked against a local Supabase stack
(Postgres, Auth, Storage, Mailpit) with real email links, not mocks:

- **71 database tests** (`npm run db:test`): RLS, isolation, privilege escalation, registration policy, rate limits.
- **43 browser tests** (`npm run test:e2e`): every flow below, desktop and phone. 4 of them cover running with email confirmation switched off, and run only in that mode.
- `next build` succeeds, and TypeScript is clean.

Nothing has yet been run against a hosted Supabase project or a real email provider.

---

## 1. Fully implemented (and tested locally)

### Audit and architecture
- Audit of the starting point, its weaknesses and the decisions taken: `docs/ARCHITECTURE.md`.
- Moved from Vite to Next.js 16 (App Router), keeping the landing page, logo, colours and motion.
- Two route groups with separate root layouts, so the marketing site and the product don't share CSS or scripts.
- The landing page's calls to action lead to `/register`.

### Authentication (Supabase Auth)
- **Registration:** full name, email, password with confirmation, and Terms/Privacy consent. The terms version is recorded.
- **Password strength:** minimum 10 characters with upper- and lower-case letters and a number. It is enforced in the form, the server action and Supabase Auth.
- **Email verification:** verify via a link that needs a button press, so mail scanners can't spend it. Resend verification. It can be switched off temporarily with Supabase's "Confirm email" setting, and back on with no deploy (`docs/SETUP.md`, "Running without email confirmation").
- **Sign in and out:** login, logout, and sign out everywhere.
- **Password recovery:** forgot password → email → reset. A reset signs out every session.
- **Errors:** invalid credentials get one generic message. A duplicate email gets the same response as a new sign-up, and the owner of the address is emailed.
- **Expired or used links** fail safely.
- **Session expiry:** the visitor is redirected with a notice.
- **Protected routes:** `/app`, `/onboarding`, `/admin`, `/join`, and the API (401).
- **Account statuses:** pending verification, active, waitlisted, suspended. Each has its own page, and each is enforced in the database.

### Registration policy (switchable at `/admin/registration`, no deploy)
- **Open:** any verified sign-up gets access.
- **Controlled Early Access** (the default): verified sign-ups get access automatically, within the admin's rules:
  - capacity;
  - approved domains;
  - automatic waitlist, or turning people away;
  - default cohort.
- **Invite-only:**
  - generated single-use, limited-use or reusable links, singly or in batches;
  - optional expiry and optional email restriction;
  - redemption tracking;
  - revocation of single links or whole batches.
- **Enforced in Postgres triggers** on `auth.users`, so calling the Auth API directly can't bypass it. The form shows the real reason for a refusal.
- **Waitlist:** release by cohort in sign-up order, with an email to each released person. No mode needs manual approval.

### Roles and permissions
- **Platform roles:** user and admin. Admin can only be granted with the secret key (`npm run admin:grant`).
- **Workspace roles:** owner, admin and member.
- **No self-escalation.** Owner can't be assigned, and nobody can change their own role or status. Every check runs on the server and in the database (RLS + `SECURITY DEFINER` checks). This is tested.

### Onboarding
- **Five steps:** you, business, audience, marketing, brand.
- **Behaviour:**
  - progress rail and validation;
  - autosave (900 ms);
  - "Finish later" lets you return at the step you reached;
  - optional fields stay optional;
  - the workspace is created at step 1.
- **Uploads:** logo and guideline uploads during onboarding.
- **Incomplete setup:** the workspace is fully usable if onboarding isn't finished, and the Overview offers "Continue setup".

### Business Brain
- **Normalised tables:**
  - business identity;
  - products/services (pricing, value proposition, differentiators);
  - audiences (problems, motivations, needs, objections; one primary);
  - brand (voice, positioning, messaging, named colours, logos, guidelines);
  - marketing (channels, objectives, challenges, priorities);
  - knowledge (notes, links, documents).
- **Brain page:** sections with autosave editors, add and delete, uploads, and per-section completeness. Completeness counts filled fields and doesn't judge quality, and the page says so.
- **Retrieval service:** `getBusinessContext()` and `GET /api/workspaces/:id/context` return typed JSON plus a deterministic prompt format, under the caller's RLS.

### Workspace dashboard
- **Navigation:** sidebar with the requested structure (Workspace / Growth / Management), workspace switcher, user menu and breadcrumbs.
- **Overview, from real data only:**
  - next steps derived from what's missing;
  - active projects;
  - an activity feed from the audit log;
  - Brain completeness;
  - recent files;
  - team.
- **Command palette** (⌘K or the search bar):
  - search across projects, knowledge, offerings, audiences and files;
  - go to any page;
  - create;
  - an "Assistant" entry that says AI isn't configured instead of answering.
- **Mobile:** bottom tabs plus a full "More" sheet. No page scrolls sideways at 390 px (tested).
- **Projects:**
  - list with filters;
  - create, edit and delete;
  - status, area and due date;
  - people;
  - files;
  - history.
- **Assets:** private uploads by kind, signed download links (2 minutes), delete.
- **Team:**
  - invite by email (or a copyable link when email fails);
  - roles, remove, leave, revoke invitations;
  - join flow for new and existing accounts, including in invite-only mode.
- **Settings:**
  - profile;
  - email change, confirmed from both addresses;
  - password change, which needs the current password;
  - sign out everywhere;
  - rename workspace;
  - create another workspace (up to 5 owned).

### Admin console (`/admin`, 404 for everyone else)
- **Overview:**
  - account counts by status;
  - the registration policy at a glance;
  - recent events;
  - warnings when SMTP or the secret key is missing.
- **Users:**
  - search and status filters;
  - onboarding progress and workspaces;
  - grant access;
  - suspend with a reason (also banned in Auth so sessions end; the person is emailed);
  - reactivate;
  - account history.
- **Registration:** mode, rules and limits; waitlist release.
- **Invitations:** generate (single or batch), copy links once (only hashes are stored), optional email, revoke, redemptions.
- **Workspaces:** owners and members (read-only).
- **Audit log:** platform events, filterable. Entries can't be edited or deleted from the app.

### Storage and email
- **Storage:**
  - private bucket;
  - type and size validation (browser, server, bucket and confirmation step);
  - paths `{workspace}/{kind}/{asset}/{file}`;
  - members-only policies, tested;
  - no public URLs.
- **Auth email templates:** branded templates for verification, recovery, email change and password-changed.
- **App email:**
  - messages: waitlist, access granted, platform invitation, team invitation, duplicate sign-up, suspended, reactivated;
  - sent through SMTP from environment variables;
  - **never simulated:** if SMTP isn't configured, the UI says nothing was sent and shows the link to share.

### Security
- Server-side authorization everywhere, RLS on every table, column-level write limits, and workspace isolation (tested).
- Validation with zod on every action.
- **Rate limits** on register, login, resend, recovery, invitations and uploads.
- **Invitation tokens:** 256-bit random. Only their SHA-256 hash is stored.
- Safe redirects (`safeNext`).
- **Security headers:** nosniff, frame denial, referrer policy, permissions policy.
- Audit logging by database triggers only.
- No secrets in the repository; `.env.local` is gitignored.

### Documentation
- `README.md`: overview, scripts, layout.
- `docs/SETUP.md`:
  - environment variables;
  - Supabase project and migrations;
  - Auth settings and redirect URLs;
  - email templates;
  - SMTP;
  - storage;
  - admin provisioning;
  - Vercel;
  - dev/prod separation;
  - launch policy.
- `docs/ARCHITECTURE.md`: decisions, security model, registration policy, Business Brain, extension points.

---

## 2. Requires external configuration (not done; needs you)

1. **A Supabase project per environment** (production, and staging for previews), then `npx supabase db push`.
2. **Vercel environment variables:**
   - `SITE_URL`;
   - `SUPABASE_URL`;
   - `SUPABASE_PUBLISHABLE_KEY`;
   - `SUPABASE_SECRET_KEY`;
   - `SMTP_*`;
   - `EMAIL_FROM`.

   Production and Preview need separate values.
3. **Supabase Auth settings** (`docs/SETUP.md` §4):
   - Site URL and redirect URLs;
   - confirm email on;
   - password policy;
   - secure email change;
   - paste the four email templates;
   - raise the email rate limit.
4. **An SMTP provider** with SPF/DKIM/DMARC on your sending domain, set both in Supabase Auth and in `SMTP_*`.
   - Until then Supabase only sends a few test emails per hour.
   - Until then the app sends no email and says so.
5. **The first admin:** register, confirm, then run `npm run admin:grant -- you@company.com` with the production keys.
6. **Launch policy decisions** in `/admin/registration`: capacity, domains, waitlist, cohort.
7. **Legal text:** `/terms` and `/privacy` are marked as drafts and need reviewed text.
8. **Landing capability statuses** in `src/marketing/config/capabilities.ts` are your content decision.
9. **Merging to `main`**, once steps 1–4 are done. Vercel may build a preview for this branch; without the variables, its product pages will error.

---

## 3. Foundations for later phases (present, deliberately not functional)

- **Intelligence, Strategy, Creative Studio, Campaigns, Funnels & Conversion, Analytics, Automations:**
  - each has a foundation page labelled "Not available yet";
  - it says what the module will do, shows live completeness of the Business Brain sections it will read, and lists projects filed under that area;
  - no mock interfaces, charts or sample data.
- **AI provider abstraction** (`src/server/ai/provider.ts`): an interface and an empty registry, selected by `AI_PROVIDER`. No provider is connected, and the platform says so rather than producing output.
- **Business context contract** (`getBusinessContext`, the context API, `formatContextForPrompt`): ready for AI modules to consume. Nothing analyses the data today.
- **Plans:** `workspaces.plan` (default `early_access`) exists. Authentication never reads it, and there is no billing.

---

## 4. Known limitations

- **Not yet run outside the local stack:** no hosted Supabase project, real SMTP provider or production deployment.
- **No account deletion or data export** for users.
- **No ownership transfer:** neither owners nor admins can transfer workspace ownership. The admin Workspaces view is read-only.
- **Audit visibility is split:** platform admins see platform events only. Each workspace's activity is visible to its members, not to admins.
- **Sign-in methods:** email and password only. No MFA, magic links or social sign-in.
- **Rate limits** are fixed-window counters in Postgres. Without the secret key they fall back to per-server memory.
- **File types** are checked by declared MIME type and extension, not by inspecting file contents.
- **Search** in the command palette is simple text matching (`ILIKE`), not full-text or semantic.
- **No CI:** the tests need Docker and the local stack, and nothing runs them automatically on push yet.
- **Local email limit:** `supabase/config.jsonc` raises the local Auth email limit to 200/hour so the tests can run. The hosted limit is set separately in the dashboard.
- **Mobile tap before loading:** on a slow phone connection, tapping "More" before the page's scripts load does nothing until they finish.

## 5. Outstanding issues

- **Legal pages are drafts.** This blocks a public launch.
- **Capability statuses on the landing page are unverified content.**
- **Email deliverability is untested** with a real provider, including how the templates render in common mail clients.
- **The local database holds test accounts** created by the browser tests. `npm run db:reset` clears them. Never point the tests at a hosted project; they refuse to run against non-local URLs.
