-- DAZUVO Phase One — core: accounts, registration policy, workspaces, membership.
-- Authorization rule: every table has RLS; helpers below are the only source of truth.

create extension if not exists pgcrypto with schema extensions;

-- ───────────────────────────── Types ─────────────────────────────
create type public.account_status as enum ('pending_verification', 'active', 'waitlisted', 'suspended');
create type public.platform_role as enum ('user', 'admin');
create type public.workspace_role as enum ('owner', 'admin', 'member');
create type public.registration_mode as enum ('open', 'controlled', 'invite_only');

-- ─────────────────────────── Utilities ───────────────────────────
create or replace function public.set_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

create or replace function public.try_uuid(p text)
returns uuid language plpgsql immutable set search_path = '' as $$
begin
  return p::uuid;
exception when others then
  return null;
end $$;

create or replace function public.hash_token(p text)
returns text language sql immutable set search_path = '' as $$
  select encode(extensions.digest(convert_to(p, 'UTF8'), 'sha256'), 'hex');
$$;

-- ─────────────────────────── Profiles ────────────────────────────
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  email text not null,
  full_name text not null default '' check (char_length(full_name) <= 120),
  professional_role text check (char_length(professional_role) <= 120),
  account_status public.account_status not null default 'pending_verification',
  platform_role public.platform_role not null default 'user',
  current_workspace_id uuid,
  onboarding_step smallint not null default 1 check (onboarding_step between 1 and 6),
  onboarding_completed_at timestamptz,
  cohort text check (char_length(cohort) <= 60),
  invitation_id uuid,
  terms_version text check (char_length(terms_version) <= 40),
  terms_accepted_at timestamptz,
  verified_at timestamptz,
  activated_at timestamptz,
  waitlisted_at timestamptz,
  waitlist_notified_at timestamptz,
  suspended_at timestamptz,
  suspended_reason text check (char_length(suspended_reason) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_status_idx on public.profiles (account_status, created_at);
create index profiles_email_idx on public.profiles (lower(email));
create trigger profiles_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

-- ───────────────────── Registration settings ─────────────────────
-- A single row. Admins change it from /admin/registration; no deploy needed.
create table public.registration_settings (
  id boolean primary key default true check (id),
  mode public.registration_mode not null default 'controlled',
  registration_enabled boolean not null default true,
  -- Controlled Early Access: maximum active (non-admin) accounts. Null = no limit.
  capacity integer check (capacity is null or capacity >= 0),
  -- Controlled Early Access: if non-empty, only these email domains get instant access.
  allowed_domains text[] not null default '{}',
  -- Controlled Early Access: ineligible or over-capacity sign-ups join the waitlist
  -- (true) or are turned away at sign-up (false).
  waitlist_enabled boolean not null default true,
  default_cohort text check (char_length(default_cohort) <= 60),
  updated_by uuid references public.profiles (id) on delete set null,
  updated_at timestamptz not null default now()
);
insert into public.registration_settings (id) values (true);
create trigger registration_settings_updated_at before update on public.registration_settings
  for each row execute function public.set_updated_at();

-- ─────────────────────────── Invitations ─────────────────────────
-- Tokens are never stored: only their SHA-256 hash.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  token_hash text not null unique,
  token_hint text not null check (char_length(token_hint) <= 8),
  label text check (char_length(label) <= 120),
  email text check (email is null or char_length(email) <= 320),
  max_uses integer check (max_uses is null or max_uses > 0),
  use_count integer not null default 0 check (use_count >= 0),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  cohort text check (char_length(cohort) <= 60),
  batch_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint invitations_uses_within_limit check (max_uses is null or use_count <= max_uses)
);
create index invitations_batch_idx on public.invitations (batch_id);
create index invitations_created_idx on public.invitations (created_at desc);

create table public.invitation_redemptions (
  id uuid primary key default gen_random_uuid(),
  invitation_id uuid not null references public.invitations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  redeemed_at timestamptz not null default now(),
  unique (invitation_id, user_id)
);
create index invitation_redemptions_user_idx on public.invitation_redemptions (user_id);

alter table public.profiles
  add constraint profiles_invitation_fk foreign key (invitation_id) references public.invitations (id) on delete set null;

-- ─────────────────────────── Workspaces ──────────────────────────
create table public.workspaces (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(btrim(name)) between 1 and 80),
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  -- Reserved for future plans/entitlements. Authentication never reads it.
  plan text not null default 'early_access' check (char_length(plan) <= 40),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create trigger workspaces_updated_at before update on public.workspaces
  for each row execute function public.set_updated_at();

create table public.workspace_members (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.workspace_role not null default 'member',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id)
);
create index workspace_members_user_idx on public.workspace_members (user_id);
create unique index workspace_one_owner on public.workspace_members (workspace_id) where role = 'owner';
create trigger workspace_members_updated_at before update on public.workspace_members
  for each row execute function public.set_updated_at();

alter table public.profiles
  add constraint profiles_current_workspace_fk foreign key (current_workspace_id) references public.workspaces (id) on delete set null;

create table public.workspace_invitations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  email text not null check (char_length(email) between 3 and 320),
  role public.workspace_role not null default 'member' check (role <> 'owner'),
  token_hash text not null unique,
  invited_by uuid references public.profiles (id) on delete set null,
  expires_at timestamptz not null default now() + interval '14 days',
  accepted_at timestamptz,
  accepted_by uuid references public.profiles (id) on delete set null,
  revoked_at timestamptz,
  created_at timestamptz not null default now()
);
create index workspace_invitations_ws_idx on public.workspace_invitations (workspace_id, created_at desc);

-- ───────────────────── Authorization helpers ─────────────────────
-- SECURITY DEFINER so policies can consult membership without recursive RLS.
create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active'
  );
$$;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.platform_role = 'admin' and p.account_status = 'active'
  );
$$;

create or replace function public.is_workspace_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = ws and m.user_id = auth.uid() and p.account_status = 'active'
  );
$$;

create or replace function public.has_workspace_role(ws uuid, roles public.workspace_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = ws and m.user_id = auth.uid() and m.role = any (roles) and p.account_status = 'active'
  );
$$;

-- Is uid a member of ws? Only answers for workspaces the caller belongs to.
create or replace function public.is_user_in_workspace(ws uuid, uid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.workspace_members m where m.workspace_id = ws and m.user_id = uid)
     and exists (select 1 from public.workspace_members c where c.workspace_id = ws and c.user_id = auth.uid());
$$;

create or replace function public.shares_workspace_with(other uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_active_user() and exists (
    select 1
    from public.workspace_members a
    join public.workspace_members b on b.workspace_id = a.workspace_id
    where a.user_id = auth.uid() and b.user_id = other
  );
$$;

-- ─────────────────── Registration policy (auth) ──────────────────
-- Public summary for the sign-up page. Exposes no capacity or domain details.
create or replace function public.get_registration_policy()
returns table (mode public.registration_mode, registration_enabled boolean, waitlist_enabled boolean)
language sql stable security definer set search_path = '' as $$
  select s.mode, s.registration_enabled, s.waitlist_enabled from public.registration_settings s where s.id;
$$;

create or replace function public.check_invitation(p_token text)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  inv public.invitations;
begin
  if p_token is null or char_length(p_token) < 16 or char_length(p_token) > 128 then
    return 'not_found';
  end if;
  select * into inv from public.invitations where token_hash = public.hash_token(p_token);
  if not found then return 'not_found'; end if;
  if inv.revoked_at is not null then return 'revoked'; end if;
  if inv.expires_at is not null and inv.expires_at <= now() then return 'expired'; end if;
  if inv.max_uses is not null and inv.use_count >= inv.max_uses then return 'exhausted'; end if;
  return 'valid';
end $$;

-- A teammate invited to an existing workspace is eligible to register.
create or replace function public.has_pending_workspace_invite(p_email text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.workspace_invitations i
    where lower(i.email) = lower(p_email) and i.accepted_at is null and i.revoked_at is null and i.expires_at > now()
  );
$$;

-- Active accounts that count towards Controlled Early Access capacity.
create or replace function public.active_member_count()
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from public.profiles where account_status = 'active' and platform_role = 'user';
$$;

-- Why a sign-up would be refused right now, or null if it would be accepted.
-- Shared by the sign-up trigger (authoritative) and the registration form
-- (so people see the real reason). Reveals policy, never whether an account exists.
create or replace function public.registration_refusal(p_email text, p_token text default null, p_include_team boolean default true)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  s public.registration_settings;
  v_email text := lower(btrim(coalesce(p_email, '')));
  v_domain text := split_part(lower(btrim(coalesce(p_email, ''))), '@', 2);
  v_token text := nullif(btrim(coalesce(p_token, '')), '');
  inv public.invitations;
  v_valid boolean := false;
begin
  select * into s from public.registration_settings where id;
  if not s.registration_enabled then return 'registration_closed'; end if;

  if v_token is not null and char_length(v_token) <= 128 then
    select * into inv from public.invitations where token_hash = public.hash_token(v_token);
    v_valid := found
      and inv.revoked_at is null
      and (inv.expires_at is null or inv.expires_at > now())
      and (inv.max_uses is null or inv.use_count < inv.max_uses)
      and (inv.email is null or lower(inv.email) = v_email);
  end if;
  if v_valid or (p_include_team and public.has_pending_workspace_invite(v_email)) then return null; end if;

  if s.mode = 'invite_only' then
    return case when v_token is null then 'invitation_required' else 'invitation_invalid' end;
  end if;
  if s.mode = 'controlled' and not s.waitlist_enabled then
    if cardinality(s.allowed_domains) > 0 and not (v_domain = any (s.allowed_domains)) then return 'domain_not_allowed'; end if;
    if s.capacity is not null and public.active_member_count() >= s.capacity then return 'capacity_reached'; end if;
  end if;
  return null;
end $$;

-- The form's version. It ignores team invitations, so it can't be used to find
-- out whether an address has been invited to a workspace.
create or replace function public.registration_refusal_public(p_email text, p_token text default null)
returns text language sql stable security definer set search_path = '' as $$
  select public.registration_refusal(p_email, p_token, false);
$$;

-- Before a sign-up is stored: enforce the registration policy and redeem invitations.
-- This is the authoritative check: it also applies to direct calls to the Auth API.
create or replace function public.handle_auth_user_before_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_token text := nullif(btrim(coalesce(new.raw_user_meta_data ->> 'invite_token', '')), '');
  v_email text := lower(coalesce(new.email, ''));
  v_refusal text;
  inv public.invitations;
begin
  -- Accounts created with the service role for provisioning or tests skip the policy.
  if coalesce(new.raw_app_meta_data ->> 'dazuvo_provisioned', '') = 'true' then
    return new;
  end if;

  -- Serialise sign-ups against the settings row so capacity checks don't race.
  perform 1 from public.registration_settings where id for update;
  v_refusal := public.registration_refusal(v_email, v_token);
  if v_refusal is not null then
    raise exception '%', v_refusal using errcode = 'P0001';
  end if;

  perform set_config('dazuvo.invitation_id', '', true);
  if v_token is not null then
    select * into inv from public.invitations where token_hash = public.hash_token(v_token) for update;
    if found
       and inv.revoked_at is null
       and (inv.expires_at is null or inv.expires_at > now())
       and (inv.max_uses is null or inv.use_count < inv.max_uses)
       and (inv.email is null or lower(inv.email) = v_email) then
      update public.invitations set use_count = use_count + 1 where id = inv.id;
      perform set_config('dazuvo.invitation_id', inv.id::text, true);
    end if;
  end if;

  -- The token has done its job; don't keep it in user metadata.
  new.raw_user_meta_data := coalesce(new.raw_user_meta_data, '{}'::jsonb) - 'invite_token';
  return new;
end $$;

-- Decide a verified account's status. Runs once, when the email is confirmed.
create or replace function public.resolve_account_access(p_user uuid)
returns public.account_status language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  s public.registration_settings;
  v public.account_status;
  v_domain text;
begin
  select * into p from public.profiles where id = p_user for update;
  if not found then return null; end if;
  if p.account_status <> 'pending_verification' then return p.account_status; end if;

  -- Lock the settings row so concurrent verifications respect capacity.
  select * into s from public.registration_settings where id for update;
  v_domain := split_part(lower(p.email), '@', 2);

  if p.platform_role = 'admin' or s.mode in ('open', 'invite_only') or p.invitation_id is not null
     or public.has_pending_workspace_invite(p.email) then
    v := 'active';
  elsif cardinality(s.allowed_domains) > 0 and not (v_domain = any (s.allowed_domains)) then
    v := 'waitlisted';
  elsif s.capacity is not null and public.active_member_count() >= s.capacity then
    v := 'waitlisted';
  else
    v := 'active';
  end if;

  update public.profiles set
    account_status = v,
    verified_at = coalesce(verified_at, now()),
    activated_at = case when v = 'active' then now() else activated_at end,
    waitlisted_at = case when v = 'waitlisted' then now() else waitlisted_at end
  where id = p_user;
  return v;
end $$;

create or replace function public.handle_auth_user_created()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  s public.registration_settings;
  v_inv uuid := public.try_uuid(nullif(current_setting('dazuvo.invitation_id', true), ''));
  v_cohort text;
begin
  select * into s from public.registration_settings where id;
  select cohort into v_cohort from public.invitations where id = v_inv;

  insert into public.profiles (id, email, full_name, cohort, invitation_id, terms_version, terms_accepted_at)
  values (
    new.id,
    lower(new.email),
    left(btrim(coalesce(new.raw_user_meta_data ->> 'full_name', '')), 120),
    coalesce(v_cohort, s.default_cohort),
    v_inv,
    left(nullif(new.raw_user_meta_data ->> 'terms_version', ''), 40),
    case when nullif(new.raw_user_meta_data ->> 'terms_version', '') is not null then now() end
  );

  if v_inv is not null then
    insert into public.invitation_redemptions (invitation_id, user_id) values (v_inv, new.id);
  end if;

  if new.email_confirmed_at is not null then
    perform public.resolve_account_access(new.id);
  end if;
  return new;
end $$;

create or replace function public.handle_auth_user_updated()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.email_confirmed_at is null and new.email_confirmed_at is not null then
    perform public.resolve_account_access(new.id);
  end if;
  if new.email is distinct from old.email and new.email is not null then
    update public.profiles set email = lower(new.email) where id = new.id;
  end if;
  return new;
end $$;

create trigger dazuvo_before_user_insert before insert on auth.users
  for each row execute function public.handle_auth_user_before_insert();
create trigger dazuvo_after_user_insert after insert on auth.users
  for each row execute function public.handle_auth_user_created();
create trigger dazuvo_after_user_update after update of email_confirmed_at, email on auth.users
  for each row execute function public.handle_auth_user_updated();

-- ──────────────────────── Workspace functions ────────────────────
create or replace function public.slugify(p text)
returns text language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(regexp_replace(lower(p), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'workspace');
$$;

-- Creates a workspace and its owner membership atomically.
create or replace function public.create_workspace(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
  v_id uuid;
  v_name text := btrim(coalesce(p_name, ''));
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'invalid_name' using errcode = '22023';
  end if;
  if (select count(*) from public.workspace_members where user_id = v_uid and role = 'owner') >= 5 then
    raise exception 'workspace_limit' using errcode = 'P0001';
  end if;

  insert into public.workspaces (name, slug, created_by)
  values (v_name, left(public.slugify(v_name), 60) || '-' || substr(md5(gen_random_uuid()::text), 1, 6), v_uid)
  returning id into v_id;

  insert into public.workspace_members (workspace_id, user_id, role) values (v_id, v_uid, 'owner');
  insert into public.business_profiles (workspace_id) values (v_id);
  insert into public.brand_profiles (workspace_id) values (v_id);
  insert into public.marketing_profiles (workspace_id) values (v_id);

  update public.profiles set current_workspace_id = coalesce(current_workspace_id, v_id) where id = v_uid;
  return v_id;
end $$;

create or replace function public.set_member_role(p_workspace uuid, p_user uuid, p_role public.workspace_role)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.workspace_role;
begin
  if not public.has_workspace_role(p_workspace, array['owner', 'admin']::public.workspace_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_role = 'owner' then raise exception 'cannot_assign_owner' using errcode = 'P0001'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_own_role' using errcode = 'P0001'; end if;
  select role into v_target from public.workspace_members where workspace_id = p_workspace and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_target = 'owner' then raise exception 'cannot_change_owner' using errcode = 'P0001'; end if;
  -- Admins may manage members, but only owners may create or demote admins.
  if (v_target = 'admin' or p_role = 'admin')
     and not public.has_workspace_role(p_workspace, array['owner']::public.workspace_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  update public.workspace_members set role = p_role where workspace_id = p_workspace and user_id = p_user;
end $$;

create or replace function public.remove_member(p_workspace uuid, p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_target public.workspace_role;
begin
  select role into v_target from public.workspace_members where workspace_id = p_workspace and user_id = p_user;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if v_target = 'owner' then raise exception 'cannot_remove_owner' using errcode = 'P0001'; end if;
  if p_user <> auth.uid() then
    if not public.has_workspace_role(p_workspace, array['owner', 'admin']::public.workspace_role[]) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
    if v_target = 'admin' and not public.has_workspace_role(p_workspace, array['owner']::public.workspace_role[]) then
      raise exception 'not_allowed' using errcode = '42501';
    end if;
  end if;
  delete from public.workspace_members where workspace_id = p_workspace and user_id = p_user;
  update public.profiles set current_workspace_id = null where id = p_user and current_workspace_id = p_workspace;
end $$;

create or replace function public.accept_workspace_invitation(p_token text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  inv public.workspace_invitations;
  v_uid uuid := auth.uid();
  v_email text;
begin
  if v_uid is null or not public.is_active_user() then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  select lower(email) into v_email from public.profiles where id = v_uid;
  select * into inv from public.workspace_invitations where token_hash = public.hash_token(p_token) for update;
  if not found or inv.revoked_at is not null then raise exception 'invitation_invalid' using errcode = 'P0001'; end if;
  if inv.accepted_at is not null then raise exception 'invitation_used' using errcode = 'P0001'; end if;
  if inv.expires_at <= now() then raise exception 'invitation_expired' using errcode = 'P0001'; end if;
  if lower(inv.email) <> v_email then raise exception 'invitation_wrong_account' using errcode = 'P0001'; end if;

  insert into public.workspace_members (workspace_id, user_id, role)
  values (inv.workspace_id, v_uid, inv.role)
  on conflict (workspace_id, user_id) do nothing;
  update public.workspace_invitations set accepted_at = now(), accepted_by = v_uid where id = inv.id;
  update public.profiles set current_workspace_id = inv.workspace_id where id = v_uid;
  return inv.workspace_id;
end $$;

-- current_workspace_id may only point at a workspace the user belongs to.
create or replace function public.guard_profile_update()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.current_workspace_id is distinct from old.current_workspace_id
     and new.current_workspace_id is not null
     and not public.is_user_in_workspace(new.current_workspace_id, new.id) then
    raise exception 'not_a_member' using errcode = '42501';
  end if;
  return new;
end $$;
create trigger profiles_guard before update on public.profiles
  for each row execute function public.guard_profile_update();

-- ───────────────────────────── RLS ───────────────────────────────
alter table public.profiles enable row level security;
alter table public.registration_settings enable row level security;
alter table public.invitations enable row level security;
alter table public.invitation_redemptions enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_members enable row level security;
alter table public.workspace_invitations enable row level security;

create policy "profiles: read own, teammates, or as admin" on public.profiles
  for select to authenticated
  using (id = (select auth.uid()) or (select public.is_platform_admin()) or public.shares_workspace_with(id));
create policy "profiles: update own" on public.profiles
  for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Privileged columns (status, role, cohort, invitation, timestamps) are not writable by users.
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (full_name, professional_role, current_workspace_id, onboarding_step, onboarding_completed_at)
  on public.profiles to authenticated;

create policy "registration settings: admins read" on public.registration_settings
  for select to authenticated using ((select public.is_platform_admin()));
create policy "registration settings: admins update" on public.registration_settings
  for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke insert, delete on public.registration_settings from anon, authenticated;

create policy "invitations: admins read" on public.invitations
  for select to authenticated using ((select public.is_platform_admin()));
create policy "invitations: admins create" on public.invitations
  for insert to authenticated
  with check ((select public.is_platform_admin()) and created_by = (select auth.uid()) and use_count = 0);
create policy "invitations: admins update" on public.invitations
  for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke delete on public.invitations from anon, authenticated;
-- Admins may revoke and adjust limits, but never rewrite a token or its usage count.
revoke update on public.invitations from anon, authenticated;
grant update (label, max_uses, expires_at, revoked_at, revoked_by, cohort) on public.invitations to authenticated;

create policy "redemptions: admins read" on public.invitation_redemptions
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.invitation_redemptions from anon, authenticated;

create policy "workspaces: members and admins read" on public.workspaces
  for select to authenticated
  using (public.is_workspace_member(id) or (select public.is_platform_admin()));
create policy "workspaces: owners and admins update" on public.workspaces
  for update to authenticated
  using (public.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]))
  with check (public.has_workspace_role(id, array['owner', 'admin']::public.workspace_role[]));
revoke insert, delete on public.workspaces from anon, authenticated;
revoke update on public.workspaces from anon, authenticated;
grant update (name) on public.workspaces to authenticated;

create policy "members: members and admins read" on public.workspace_members
  for select to authenticated
  using (public.is_workspace_member(workspace_id) or (select public.is_platform_admin()));
revoke insert, update, delete on public.workspace_members from anon, authenticated;

create policy "workspace invitations: managers read" on public.workspace_invitations
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
create policy "workspace invitations: managers create" on public.workspace_invitations
  for insert to authenticated
  with check (
    public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])
    and invited_by = (select auth.uid()) and accepted_at is null and revoked_at is null
    and (role = 'member' or public.has_workspace_role(workspace_id, array['owner']::public.workspace_role[]))
  );
create policy "workspace invitations: managers revoke" on public.workspace_invitations
  for update to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  with check (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
revoke update, delete on public.workspace_invitations from anon, authenticated;
grant update (revoked_at) on public.workspace_invitations to authenticated;

-- ───────────────────────── Function grants ───────────────────────
revoke execute on function public.handle_auth_user_before_insert() from public, anon, authenticated;
revoke execute on function public.handle_auth_user_created() from public, anon, authenticated;
revoke execute on function public.handle_auth_user_updated() from public, anon, authenticated;
revoke execute on function public.resolve_account_access(uuid) from public, anon, authenticated;
revoke execute on function public.guard_profile_update() from public, anon, authenticated;
revoke execute on function public.active_member_count() from public, anon, authenticated;
revoke execute on function public.has_pending_workspace_invite(text) from public, anon, authenticated;
revoke execute on function public.is_user_in_workspace(uuid, uuid) from public, anon;
revoke execute on function public.create_workspace(text) from public, anon;
revoke execute on function public.set_member_role(uuid, uuid, public.workspace_role) from public, anon;
revoke execute on function public.remove_member(uuid, uuid) from public, anon;
revoke execute on function public.accept_workspace_invitation(text) from public, anon;
grant execute on function public.get_registration_policy() to anon, authenticated;
grant execute on function public.check_invitation(text) to anon, authenticated;
revoke execute on function public.registration_refusal(text, text, boolean) from public, anon, authenticated;
grant execute on function public.registration_refusal_public(text, text) to anon, authenticated;
