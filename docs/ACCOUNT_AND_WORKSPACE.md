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
