# DAZUVO — setup and deployment

This is what has to exist outside the code for DAZUVO to run. Locally,
everything is provided by the Supabase stack in Docker. Production needs a
Supabase project, SMTP, and environment variables in Vercel. None of this is
done yet for production.

## 1. Environments

Use one Supabase project per environment. Never point a preview deployment or
your laptop at the production database.

| Environment | App | Database / Auth / Storage | Email |
| --- | --- | --- | --- |
| Local | `npm run dev` on localhost:3000 | Local stack (`npm run db:start`) | Mailpit (http://127.0.0.1:54324) catches everything |
| Preview | Vercel preview deployments | A separate "staging" Supabase project | Real SMTP, or a sandbox SMTP inbox |
| Production | Vercel production (`main`) | The production Supabase project | Real SMTP on your domain |

## 2. Environment variables

Defined in `.env.example`. Locally they go in `.env.local` (gitignored). On
Vercel: Project → Settings → Environment Variables, with **different values for
Production and Preview**.

| Variable | Secret? | Purpose |
| --- | --- | --- |
| `SITE_URL` | No | Absolute URL of the deployment, e.g. `https://dazuvo.com`. Used in email links, Auth redirects and page metadata. |
| `SUPABASE_URL` | No | Supabase project URL. |
| `SUPABASE_PUBLISHABLE_KEY` | No | Publishable (anon) key. Not secret: RLS decides what it can do. The server hands it to the browser only for direct uploads. |
| `SUPABASE_SECRET_KEY` | **Yes** | Secret (service-role) key. Server only. Used for rate limits, mirroring suspensions in Auth, notification bookkeeping and `admin:grant`. Without it, suspensions still block the app but existing Auth sessions aren't revoked, and rate limits fall back to per-instance memory. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SECURE` | **Yes** (password) | App email: waitlist, access granted, invitations, duplicate sign-up and suspension notices. |
| `EMAIL_FROM` | No | Sender, e.g. `DAZUVO <no-reply@dazuvo.com>`. Must be allowed by your SMTP provider. |
| `DAZUVO_AI_BASE_URL` | No | Base URL of DAZUVO's own model server, e.g. `https://models.dazuvo.com/v1`. It must speak the OpenAI-style HTTP API (`/chat/completions` with streaming, `/audio/transcriptions`, `/audio/speech`, `/models`). Leave empty until the server exists: the app says AI isn't connected and offers no model, dictation or voice controls. |
| `DAZUVO_AI_API_KEY` | **Yes** | The model server's key, sent from the server only as `Authorization: Bearer …`. Never shown in the admin console or sent to browsers. |
| `DAZUVO_API_KEY_PEPPER` | **Yes** | Secret used to fingerprint developer API keys (HMAC-SHA256), at least 32 characters; generate with `openssl rand -hex 32`. Without it the `/v1` API answers `503 api_not_configured` and Settings → API keys can't create keys. Keep it stable: changing it invalidates every existing key. |
| `DAZUVO_PROVIDER_KEY_*` | **Yes** | The key of a provider registered in Admin → AI → Providers and deployments. Each provider names its variable (e.g. `DAZUVO_PROVIDER_KEY_GPU_FRA_1`), and only names with this prefix are accepted. The key itself is never stored in the database or shown in the console. Add the variable on Vercel and redeploy, then press "Check now". |
| `DAZUVO_PROVIDER_CACHE_MS` | No | How long each server instance caches the provider list, in milliseconds. Default `5000`. Admin changes apply at once on the instance that made them and within this time on others. |
| `DAZUVO_CRON_SECRET` | **Yes** | Secret for the scheduled health and load poll (`/api/internal/inference/poll`) and the background job sweeper (`/api/internal/jobs/run`), sent by Supabase `pg_cron` as a Bearer token. At least 32 characters; generate with `openssl rand -hex 32`. Needed once a self-hosted server or a video model exists; see [SELF_HOSTING.md](SELF_HOSTING.md) section 6. Without it both endpoints answer `503`. |
| `DAZUVO_TEST_AI` | No | `true` turns on the labelled "Test echo" provider for local development and browser tests (not AI). Ignored when `NODE_ENV=production`. Never set it on Vercel. |
| `DAZUVO_DISABLE_RATE_LIMIT` | No | `true` disables app rate limits for local tests. Ignored when `NODE_ENV=production`. Never set it on Vercel. |

The three public values also work with the `NEXT_PUBLIC_` prefix
(`NEXT_PUBLIC_SITE_URL`, `NEXT_PUBLIC_SUPABASE_URL`,
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`), and the Supabase–Vercel integration's
names (`SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`) are accepted too. The
unprefixed names are the simplest choice: Vercel warns about `NEXT_PUBLIC_`
names that contain "KEY", and the app reads these values on the server at
request time, so nothing has to be baked into the build.

Never prefix a secret with `NEXT_PUBLIC_`: anything with that prefix is sent to browsers.

## 3. Supabase project

1. Create a project at supabase.com (one per environment).
2. Apply the schema from this repository:

   ```bash
   npx supabase login
   npx supabase link --project-ref <project-ref>
   npx supabase db push          # applies supabase/migrations in order
   ```

   Migrations are plain SQL, applied in filename order, and recorded by the CLI so
   each runs once. To change the schema later, add a new file in
   `supabase/migrations/` (never edit one that has been applied to production),
   test it with `npm run db:reset && npm run db:test`, then `db push`.

3. Copy the project URL, publishable key and secret key (Project Settings → API
   Keys) into the environment variables above.

**Without the CLI:** open the Supabase SQL Editor and run each file in
`supabase/migrations/` in filename order, once. The AI workspace added
`20261219000100_conversations.sql`; a project set up before it needs just that file.

The migrations create: all tables with row-level security, the registration
triggers on `auth.users`, the private `workspace-files` storage bucket (25 MB
limit, type allowlist) with its policies, the audit log and the admin functions.

## 4. Auth configuration

The local values live in `supabase/config.jsonc`. For a hosted project, set them
in the dashboard (Authentication), or review and push them with
`npx supabase config diff` then `npx supabase config push`. **Before pushing,
change `site_url` and `additional_redirect_urls` to the hosted values**, because
the file holds localhost.

| Setting | Value |
| --- | --- |
| Site URL | `https://<your-domain>` (same as `SITE_URL`) |
| Redirect URLs | `https://<your-domain>/**`. For previews, also the preview domain pattern, e.g. `https://*-<team>.vercel.app/**`, on the staging project only. |
| Email sign-ups | Enabled |
| Confirm email | **On** (accounts stay "pending verification" until confirmed) |
| Secure email change | On (both addresses confirm) |
| Minimum password length | 10 |
| Password requirements | Lower- and upper-case letters and digits |
| Email OTP / link expiry | 3600 seconds (the emails say links last 1 hour) |
| Password changed notification | On |
| Rate limits → emails sent per hour | Raise from the default once custom SMTP is set (e.g. 100+) |

### Email templates

Supabase Auth sends verification, password reset and email-change messages
itself. Paste the branded templates from `supabase/templates/` into
Authentication → Email Templates, with these subjects:

| Template | File | Subject |
| --- | --- | --- |
| Confirm signup | `confirmation.html` | Confirm your email for DAZUVO |
| Reset password | `recovery.html` | Reset your DAZUVO password |
| Change email address | `email_change.html` | Confirm your new email for DAZUVO |
| Password changed (notification) | `password_changed_notification.html` | Your DAZUVO password was changed |

The templates link to `/auth/confirm?token_hash=…`. That page asks the person to
press a button before the link is used, so email security scanners that open
links can't spend them. Keep the links in this form; the default Supabase
templates (`{{ .ConfirmationURL }}`) also work, via `/auth/callback`, but are
vulnerable to scanners.

The templates load the logo from `{{ .SiteURL }}/brand/dazuvo-logo.png`, so the
Site URL must be the public site.

### Running without email confirmation (temporary)

Until an email provider is set up, you can let people in without confirming
their address. Nothing is removed: it's one switch in Supabase, and turning it
back on restores the full flow with no deploy.

- **Off:** Authentication → Sign In / Providers → Email → turn off **Confirm email**.
  - Sign-ups are confirmed immediately. The database applies the registration
    policy at that moment (open, early access with capacity/domains/waitlist,
    invite-only), and the person goes straight to onboarding, or to the waitlist.
  - Someone who registers with an address that already has an account is told to
    sign in or reset their password.
  - The admin overview shows a warning while this is off.
- **What you give up while it's off:**
  - Nobody has proven they own their address, so approved-domain rules can be
    bypassed.
  - Password reset and email change still send email, so they only reach
    addresses your current email setup can deliver to. The built-in Supabase
    sender only delivers to members of your Supabase organisation.
- **On again:** turn **Confirm email** back on once SMTP works. New sign-ups get
  the confirmation email again. Accounts created while it was off stay confirmed.
- **Switching on with unconfirmed accounts:** anyone who signed up while it was
  on but never confirmed stays "pending verification". They can request a new
  link at `/verify`, or you can confirm them in the SQL Editor:

  ```sql
  update auth.users set email_confirmed_at = now()
  where email = 'person@example.com' and email_confirmed_at is null;
  ```

  The registration policy is then applied exactly as if they'd clicked the link.

### SMTP for Auth

Supabase's built-in email sender is for testing only (a few messages per hour,
to team members only). For real users set Authentication → SMTP Settings to your
provider (Postmark, Resend, SES, Mailgun…), using the same sender as `EMAIL_FROM`.
Set SPF, DKIM and DMARC for the sending domain with your provider.

## 5. App email

The app sends its own messages (waitlist confirmation, access granted, platform
and team invitations, duplicate sign-up notice, suspension and reactivation)
through `SMTP_*`. Use the same provider and sender as Auth.

If SMTP isn't configured, **nothing is pretended**: the admin console shows a
warning, invitation screens give you the link to copy and send yourself, and
waitlist releases say that no emails went out. People still get access; they
just aren't told by email.

## 6. Storage

Nothing to configure beyond the migrations. Files are stored in the private
`workspace-files` bucket at `{workspace}/{kind}/{asset}/{file}`. Uploads use
short-lived signed upload URLs to paths the server registered first; downloads
use signed URLs valid for 2 minutes. There are no public URLs. Storage policies
let only members of a workspace read, upload to registered paths, or delete in
that workspace's folder. Size (25 MB) and type are checked in the browser, in
the server action, by the bucket, and again when the upload is confirmed.

## 7. The first platform admin

Admin rights can't be granted from the app. After the person has registered and
confirmed their email:

```bash
# with SUPABASE_URL and SUPABASE_SECRET_KEY for the target project in the environment (or .env.local)
npm run admin:grant -- founder@company.com
npm run admin:grant -- someone@company.com --revoke
```

The script calls a database function that only the secret key can run, records
the change in the audit log, and never prints the key. Run it from a trusted
machine, not from CI logs. Admins then manage everything else at `/admin`:
accounts, registration mode and rules, waitlist releases, invitation links,
workspaces and the audit log.

## 7a. Connecting DAZUVO's AI

1. Run DAZUVO's model server somewhere reachable from Vercel. It must speak the
   OpenAI-style HTTP API: `POST /chat/completions` (with `stream: true`),
   `POST /audio/transcriptions`, `POST /audio/speech` and `GET /models`.
2. Set `DAZUVO_AI_BASE_URL` (e.g. `https://models.dazuvo.com/v1`) and
   `DAZUVO_AI_API_KEY` on Vercel, then redeploy.
3. As a platform admin, open `/admin/ai`. The DAZUVO model server should show
   **Configured**; **Check connection** lists the models it serves.
4. **Add a model** for each one people should use: its ID on the server, a display
   name, a category (Fast, Reasoning or Creative), what it can read, and prices if
   you want cost estimates. Switch it on.
5. Under **Defaults and routing**, choose which model DAZUVO Auto uses for each
   kind of request. Under **Voice services**, set the speech-to-text and
   text-to-speech models and the voice IDs, and switch on dictation and voice mode.

Until step 4, people see that AI isn't connected, and no model, microphone or
voice controls appear. Migration `20261220000100_ai_models_voice.sql` must be
applied first.

## 8. Vercel

The project is already connected (`vercel.json` sets the Next.js framework and
build command).

1. Set the environment variables for **Production** and **Preview** separately.
2. Make sure the production Supabase project has the Site URL and redirect URLs
   for your production domain.
3. Deploy. Check: `/` loads, `/register` shows the form, a test sign-up receives
   the confirmation email, and `/admin` returns 404 for a non-admin.

Without the Supabase variables, the landing page still renders but every
product page fails. That's why this work has not been merged to `main`.

## 9. Registration policy at launch

The default after migrating is **Controlled Early Access** with no capacity
limit, no domain list and the waitlist on, meaning every verified sign-up gets
in. Decide before launch, in `/admin/registration`:

- a capacity (active accounts, admins excluded) if you want a ceiling;
- approved domains if early access is for specific organisations;
- whether people who don't qualify are waitlisted or turned away;
- a default cohort, so you can release the waitlist in waves.

Invitation links always bypass capacity and domain rules (and are required in
Invite-only mode). Pausing registration stops all sign-ups, including invitations.

## 10. Legal pages

`/terms` and `/privacy` are marked as drafts and must be replaced with reviewed
text before launch. When the terms change, bump `TERMS_VERSION` in
`src/lib/validation.ts`; each profile records the version accepted at sign-up.

## 11. Local development details

- `npm run db:start` needs Docker. Ports: API 54321, Postgres 54322, Mailpit
  54324 (web) / 54325 (SMTP).
- `.env.local` for local work: the URL and keys printed by `db:start`,
  `SMTP_HOST=127.0.0.1`, `SMTP_PORT=54325`, no user or password.
- `npm run db:reset` wipes local data and reapplies migrations. Then run
  `bash scripts/db-types.sh` if the schema changed.
- `npm run db:test` runs the pgTAP suite in `supabase/tests/database`.
- `npm run test:e2e` runs Playwright against localhost:3000. The tests refuse to
  run against anything but a local Supabase URL, and they change the registration
  settings (restoring the defaults when done).
