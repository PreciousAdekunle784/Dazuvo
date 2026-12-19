# Settings, profile and workspace: audit and plan

This plan covers three product areas: the settings centre, the personal profile
and workspace management. It's based on the repository as it stands.

## What already exists (audit)

- **Stack:** Next.js 16 App Router, React 19, Supabase Auth and Postgres with
  RLS everywhere, zod, plain CSS with design tokens (`src/ui/styles/tokens.css`).
  There's no component library: the shared pieces are in `src/ui` (`Form`,
  `Feedback`, `ConfirmButton`, `AutosaveForm`, `Icons`).
- **Shell:** `src/features/workspace/Shell.tsx` has a sidebar, a workspace
  switcher (real: it lists every membership and switches through
  `switchWorkspaceAction`, which the `profiles_guard` trigger checks) and an
  account menu (Settings, Team, Workspace setup, Admin, Sign out).
- **Accounts:** `profiles` (full name, professional role, status, current
  workspace, AI and voice preferences, motion). Columns people can change are
  granted one by one; everything else is server-only.
- **Workspaces:** `workspaces` (name, slug, plan), `workspace_members` with
  roles `owner | admin | member` (one owner, enforced by a unique index),
  `workspace_invitations` (hashed tokens, 14-day expiry, revoke). RPCs:
  `create_workspace`, `set_member_role`, `remove_member`,
  `accept_workspace_invitation`. A person may own up to 5 workspaces.
- **Audit:** `audit_logs`, written only by triggers and security-definer
  functions. Workspace members can read their workspace's entries.
- **Business Brain:** business, brand and marketing profiles, offerings,
  audiences, colours, objectives and knowledge items, all per workspace.
- **Conversations** are private to the person who started them. Shared
  conversations don't exist.
- **Settings today:** `/app/settings?tab=` with tabs Account, Security,
  AI & voice, Workspace, API keys, Plan & usage. `/app/team` has members,
  invitations and roles.
- **Billing:** plans, entitlements, the credit engine and usage meter (B1–B3).
  Payments (B4+) aren't built.
- **Email:** transactional only (access, invitations, suspension). There are no
  product-update emails and no in-app notification centre.
- **Not present:** dark theme, density, date and time preferences, avatars,
  bios, usernames, session list, MFA, data export, account deletion, connected
  apps (DAZUVO has no third-party integrations), a billing-manager role,
  workspace logos and descriptions, workspace AI defaults, ownership transfer,
  workspace deletion.

## Decisions

1. **Routes stay inside the `/app` shell**, so authentication, the sidebar and
   the workspace context are shared:
   - `/app/settings/[section]`: general, appearance, ai, notifications,
     privacy, security, connected, billing.
   - `/app/profile`.
   - `/app/workspace/[section]`: overview, members, brain, ai, activity, api,
     ownership.
   - `/settings`, `/profile` and `/workspace` redirect to these. Old links
     (`/app/settings?tab=…`, `/app/team`) redirect to the new sections.
2. **Roles:** the existing `owner | admin | member` roles are kept, and one
   role is added: `billing` (billing manager). It sees the workspace overview,
   the member list, usage and billing, and nothing in the workspace's content
   (Business Brain, projects, files, conversations, activity). This is
   enforced in RLS by narrowing `is_workspace_member` to content roles and
   adding `in_workspace` for the workspace row, members and billing.
3. **Language:** DAZUVO is written in English only, so English is the only
   language offered. Region, timezone, date format and time format are real.
   Dates on the server are formatted in the person's timezone and format.
4. **Theme:** light, dark and system, applied through `data-theme` on `<html>`
   from a cookie the server sets when the preference is saved (no flash), with
   the profile as the source of truth. The landing page keeps its own design.
5. **AI preferences:** the default model (existing, checked against the plan),
   response style and length (added to the system prompt of dashboard
   conversations) and whether the Business Brain is used by default in new
   conversations. No reasoning control: no model in the registry exposes one.
6. **Avatars and workspace logos:** a private `profile-media` bucket written
   only by the server after checking the file type from its bytes, its size
   (2 MB) and re-encoding it to a 256 px WebP (which also strips metadata).
   They're served through an authenticated route that checks the viewer shares
   a workspace with the person.
7. **Sessions:** listed from Supabase Auth's own session records through a
   security-definer function that only returns the caller's sessions.
   Signing one out deletes that session; "other" and "all" use Supabase's
   sign-out scopes.
8. **MFA:** Supabase Auth's TOTP factors (enrol, verify, remove). Signing in
   with a verified factor requires the code before the dashboard opens.
9. **Notifications:** only what DAZUVO really sends is listed. Security,
   access and invitation emails are required. The in-app usage-limit pop-up
   can be switched off (the banner stays).
10. **Connected apps:** DAZUVO has none, so the page says so and links to API
    keys (the one real way other software connects).
11. **Account deletion:** password re-check, a typed confirmation, and refused
    while the person owns a workspace with other members (they transfer it
    first) or one with a paid subscription. Workspaces they own alone are
    deleted with the account.
12. **Workspace AI defaults:** a default model, an allowed-models list and
    workspace instructions, enforced in model resolution on the server, so a
    personal preference can't select a model the workspace doesn't allow.

## Phases

1. Audit and plan (this document).
2. Navigation and settings layout.
3. General, appearance and AI preferences.
4. Profile, avatar and account security (sessions, MFA, export, deletion).
5. Workspace overview and identity.
6. Members, invitations and roles (billing manager).
7. Business Brain and workspace resources.
8. Activity, ownership and the workspace switcher.
9. Usage and billing.
10. QA, security tests and responsive refinement.

Done so far: phases 1–4.

## Phase 4: what was built

Migration `20270101000200_account_security.sql`.

**Profile picture.** `POST /api/account/avatar` (multipart, at most 4 MB). The
server reads the file's signature, not its name or declared type, and accepts
JPEG, PNG, WebP or GIF. It decodes and re-encodes the picture with sharp as a
256 px square WebP, which also drops location data and other metadata. The file
goes to the private `profile-media` bucket at `avatars/<user id>/<random>.webp`,
and the old file is removed. `profiles.avatar_path` is written only with the
service role, so people can't point it anywhere themselves. Pictures are served by
`GET /api/avatar/<user id>?v=<file>`. That route reads the profile with the
viewer's own session, so the profiles row-level policy decides who sees it:
themselves, teammates and platform admins. It returns 401 when signed out and 404
to anyone else. `DELETE /api/account/avatar` removes the picture.

**Two-step verification (TOTP).**
- Set up and turned off on Settings → Security. Turning it off needs the password
  and a session that has already passed the code step.
- After the password, sign-in goes to `/mfa`. `getAuth()` reads the assurance
  level from the token that `getUser()` has just validated. `getSession()` treats
  a session still waiting for its code as signed out, and `requireUser()` sends it
  to `/mfa`.
- The database enforces the same rule. `mfa_satisfied()` is folded into
  `is_active_user`, `is_platform_admin`, `is_workspace_member` and
  `has_workspace_role`, so a password-only session reads no workspace data, even
  when it calls the database API directly.
- When any device enters a valid code, Supabase Auth ends the person's other
  password-only sessions.
- A platform admin can reset two-step verification for someone who has lost their
  authenticator app (Admin → Users → the person). This also ends all of that
  person's sessions through `end_user_sessions` (service role only). Admins can't
  reset their own.
- Hosted Supabase: TOTP is on by default. Locally it is turned on in
  `supabase/config.jsonc`.

**Devices.** `my_sessions()` lists the caller's own Supabase Auth sessions: device,
address, when they signed in, when they were last active, and whether they used a
code. `revoke_my_session()` signs out one of the caller's own sessions. There are
also "Sign out other devices" and "Sign out everywhere".

**Password checks.** `confirmPassword()` checks a password on a separate client
that keeps nothing, then signs that new session out, so the caller's own session
(and its verified level) is never replaced. It is rate-limited per account. It is
used for password change, turning off two-step verification and account deletion.

**Security history.** Account events are written to the audit log by the server
with the service role (`recordAccountEvent`), never by the client. People see their
own through `my_security_events()`, and admins see them on the person's admin page.

**Data download.** `GET /api/account/export` returns JSON. It contains the
profile, preferences, memberships, the person's own conversations and messages,
details of files they uploaded, and their security history. It is read with the
person's own session, so teammates' conversations aren't included. It is limited
to 5 downloads an hour.

**Account deletion** (Profile → Delete account). The person enters their password
and types DELETE.
- It is refused while they own a workspace other people use, own a workspace with
  a paid plan, or are the last platform admin.
- Workspaces they own alone are deleted first, files included
  (`workspace_storage_objects`, service role only), and then the Auth user.
- Nothing is reported as deleted until Supabase Auth confirms it.
- People in other workspaces are untouched.

**Notifications.** Lists the emails DAZUVO actually sends, all marked as always
sent. "Usage limit window" (`profiles.usage_popups`) decides whether a refused
message opens the limit window. The notice under the composer shows either way.

**Privacy & data** and **Connected apps** pages describe what exists. There are no
integrations, so the Connected apps page says so and links to API keys.
