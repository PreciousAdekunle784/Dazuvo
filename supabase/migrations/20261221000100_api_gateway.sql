-- DAZUVO API gateway: developer API keys, permissions, request log, idempotency
-- and stable public model IDs.
--
-- Keys belong to a workspace. Only an HMAC of each key is stored (keyed with a
-- server-side pepper the database never sees), so a database leak doesn't leak
-- usable keys. Owners and admins of a workspace manage its keys through
-- SECURITY DEFINER functions that check their role and write the audit log.

-- ─────────────────────────── Public model IDs ───────────────────────────
-- The API names models by a stable slug, never by the internal UUID or the
-- provider's own model ID. 'dazuvo-auto' is reserved for DAZUVO Auto.
alter table public.ai_models add column slug text;
update public.ai_models
set slug = left(trim(both '-' from regexp_replace(lower(display_name), '[^a-z0-9]+', '-', 'g')), 50) || '-' || left(id::text, 4)
where slug is null;
alter table public.ai_models
  alter column slug set not null,
  add constraint ai_models_slug_format check (slug ~ '^[a-z0-9][a-z0-9.-]{1,62}$' and slug <> 'dazuvo-auto'),
  add constraint ai_models_slug_key unique (slug);

-- ─────────────────────────── API keys ───────────────────────────
create table public.api_keys (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  -- Public lookup part of the key (dzv_<lookup>_<secret>); safe to show.
  lookup text not null unique check (lookup ~ '^[a-z0-9]{12}$'),
  -- HMAC-SHA256(pepper, full key), hex. Never selectable by people (see grants below).
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  expires_at timestamptz,
  revoked_at timestamptz,
  revoked_by uuid references public.profiles (id) on delete set null,
  rotated_from uuid references public.api_keys (id) on delete set null,
  last_used_at timestamptz,
  rate_limit_per_minute integer not null default 60 check (rate_limit_per_minute between 1 and 10000),
  monthly_request_quota integer check (monthly_request_quota > 0)
);
create index api_keys_ws_idx on public.api_keys (workspace_id, created_at desc);

-- What a key may do. A key with no model rows may use every model its scopes allow.
create table public.api_key_permissions (
  id bigint generated always as identity primary key,
  key_id uuid not null references public.api_keys (id) on delete cascade,
  scope text not null check (scope in ('models:read', 'chat', 'images', 'audio', 'video', 'jobs')),
  unique (key_id, scope)
);
create table public.api_key_models (
  key_id uuid not null references public.api_keys (id) on delete cascade,
  model_id uuid not null references public.ai_models (id) on delete cascade,
  primary key (key_id, model_id)
);

alter table public.api_keys enable row level security;
alter table public.api_key_permissions enable row level security;
alter table public.api_key_models enable row level security;

-- Workspace owners and admins see their workspace's keys; platform admins see all.
create policy "api keys: workspace managers and admins read" on public.api_keys
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]) or (select public.is_platform_admin()));
create policy "api key permissions: readable with the key" on public.api_key_permissions
  for select to authenticated
  using (exists (select 1 from public.api_keys k where k.id = key_id));
create policy "api key models: readable with the key" on public.api_key_models
  for select to authenticated
  using (exists (select 1 from public.api_keys k where k.id = key_id));
-- All writes go through the functions below (or the server with the secret key).
revoke insert, update, delete on public.api_keys, public.api_key_permissions, public.api_key_models from anon, authenticated;
-- The hash is never readable through the API, not even by the key's owners.
revoke select on public.api_keys from anon, authenticated;
grant select (id, workspace_id, name, lookup, created_by, created_at, expires_at, revoked_at, revoked_by, rotated_from,
              last_used_at, rate_limit_per_minute, monthly_request_quota)
  on public.api_keys to authenticated;

-- Creates a key. The caller's server computes lookup and hash from a secret it
-- shows once; the database checks the caller may manage the workspace.
create or replace function public.create_api_key(
  p_workspace uuid, p_name text, p_lookup text, p_hash text, p_scopes text[], p_models uuid[],
  p_expires_at timestamptz, p_rate_limit integer, p_quota integer, p_rotated_from uuid default null
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if not public.has_workspace_role(p_workspace, array['owner', 'admin']::public.workspace_role[]) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if coalesce(cardinality(p_scopes), 0) = 0 then raise exception 'no_scopes' using errcode = '22023'; end if;
  if p_expires_at is not null and p_expires_at <= now() then raise exception 'bad_expiry' using errcode = '22023'; end if;
  if (select count(*) from public.api_keys where workspace_id = p_workspace and revoked_at is null) >= 50 then
    raise exception 'too_many_keys' using errcode = 'P0001';
  end if;
  insert into public.api_keys (workspace_id, name, lookup, key_hash, created_by, expires_at, rate_limit_per_minute, monthly_request_quota, rotated_from)
  values (p_workspace, p_name, p_lookup, p_hash, auth.uid(), p_expires_at, coalesce(p_rate_limit, 60), p_quota, p_rotated_from)
  returning id into v_id;
  insert into public.api_key_permissions (key_id, scope) select v_id, s from unnest(p_scopes) s;
  if coalesce(cardinality(p_models), 0) > 0 then
    -- Only models that exist; enabled-ness is checked on every request.
    insert into public.api_key_models (key_id, model_id)
    select v_id, m.id from public.ai_models m where m.id = any (p_models);
  end if;
  perform public.write_audit('workspace', p_workspace, 'api_key.created', 'api_key', v_id::text,
    jsonb_build_object('name', p_name, 'scopes', p_scopes, 'rotated_from', p_rotated_from));
  return v_id;
end $$;
revoke execute on function public.create_api_key(uuid, text, text, text, text[], uuid[], timestamptz, integer, integer, uuid) from public, anon;
grant execute on function public.create_api_key(uuid, text, text, text, text[], uuid[], timestamptz, integer, integer, uuid) to authenticated;

-- Revokes a key now, or (for rotation) lets it keep working until p_until.
create or replace function public.revoke_api_key(p_key uuid, p_until timestamptz default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  k public.api_keys;
begin
  select * into k from public.api_keys where id = p_key for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  if not (public.has_workspace_role(k.workspace_id, array['owner', 'admin']::public.workspace_role[]) or public.is_platform_admin()) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if k.revoked_at is not null then return; end if;
  if p_until is null or p_until <= now() then
    update public.api_keys set revoked_at = now(), revoked_by = auth.uid() where id = p_key;
    perform public.write_audit('workspace', k.workspace_id, 'api_key.revoked', 'api_key', p_key::text, jsonb_build_object('name', k.name));
  else
    update public.api_keys set expires_at = least(coalesce(expires_at, p_until), p_until) where id = p_key;
    perform public.write_audit('workspace', k.workspace_id, 'api_key.rotated', 'api_key', p_key::text,
      jsonb_build_object('name', k.name, 'expires_at', p_until));
  end if;
end $$;
revoke execute on function public.revoke_api_key(uuid, timestamptz) from public, anon;
grant execute on function public.revoke_api_key(uuid, timestamptz) to authenticated;

-- ─────────────────────────── Request log ───────────────────────────
-- ai_events becomes the one request log for the dashboard and the API.
alter table public.ai_events rename to ai_requests;
alter index public.ai_events_created_idx rename to ai_requests_created_idx;
alter index public.ai_events_model_idx rename to ai_requests_model_idx;
alter table public.ai_requests
  add column request_id uuid not null default gen_random_uuid(),
  add column source text not null default 'dashboard' check (source in ('dashboard', 'api')),
  add column api_key_id uuid references public.api_keys (id) on delete set null,
  add column endpoint text check (char_length(endpoint) <= 80),
  add column requested_model text check (char_length(requested_model) <= 80),
  add column http_status integer,
  add column error_code text check (char_length(error_code) <= 60);
alter table public.ai_requests add constraint ai_requests_request_id_key unique (request_id);
create index ai_requests_key_idx on public.ai_requests (api_key_id, created_at desc) where api_key_id is not null;
create index ai_requests_ws_idx on public.ai_requests (workspace_id, created_at desc) where source = 'api';

-- Workspace owners and admins can see their workspace's API traffic (no content is stored).
create policy "ai requests: workspace managers read api traffic" on public.ai_requests
  for select to authenticated
  using (source = 'api' and workspace_id is not null
         and public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));

-- ─────────────────────────── Idempotency ───────────────────────────
-- A POST retried with the same Idempotency-Key returns the stored result instead of running again.
create table public.idempotency_keys (
  id bigint generated always as identity primary key,
  api_key_id uuid not null references public.api_keys (id) on delete cascade,
  key text not null check (char_length(key) between 1 and 255),
  fingerprint text not null check (char_length(fingerprint) = 64),
  state text not null default 'running' check (state in ('running', 'done')),
  response_status integer,
  response_body jsonb,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '24 hours',
  unique (api_key_id, key)
);
create index idempotency_keys_expiry_idx on public.idempotency_keys (expires_at);
alter table public.idempotency_keys enable row level security;
revoke all on public.idempotency_keys from anon, authenticated;
