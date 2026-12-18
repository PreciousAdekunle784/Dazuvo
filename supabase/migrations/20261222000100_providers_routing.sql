-- DAZUVO: providers as data, model deployments and hybrid routing (infrastructure stages 4–5).
--
-- Providers are the servers DAZUVO sends model requests to: its own self-hosted
-- servers, and external providers that administrators have approved. Keys are
-- never stored here: a provider names the server environment variable that
-- holds its key, and only names starting DAZUVO_PROVIDER_KEY_ are accepted, so
-- an administrator can't make the server send any other secret to a URL they
-- choose. Health is kept apart from configuration, so routine checks don't
-- fill the audit log.

-- ─────────────────────────── Providers ───────────────────────────
create table public.ai_providers (
  id text primary key check (id ~ '^[a-z0-9_-]{2,40}$' and id <> 'test'),
  label text not null check (char_length(btrim(label)) between 1 and 60),
  kind text not null check (kind in ('self_hosted', 'external')),
  adapter text not null default 'openai_compatible' check (adapter in ('openai_compatible')),
  -- Built-in providers are configured by fixed environment variables (see SETUP.md).
  builtin boolean not null default false,
  base_url text check (base_url is null or (char_length(base_url) <= 500 and base_url ~ '^https?://[^\s/@]+')),
  secret_env text check (secret_env is null or secret_env ~ '^DAZUVO_PROVIDER_KEY_[A-Z0-9_]{1,60}$'),
  enabled boolean not null default true,
  -- External providers are used only once an administrator has approved them.
  authorised boolean not null default false,
  data_handling text not null default '' check (char_length(data_handling) <= 500),
  timeout_ms integer not null default 60000 check (timeout_ms between 1000 and 600000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (builtin or base_url is not null),
  check (not builtin or (kind = 'self_hosted' and base_url is null and secret_env is null))
);
create trigger ai_providers_updated_at before update on public.ai_providers
  for each row execute function public.set_updated_at();

insert into public.ai_providers (id, label, kind, builtin, authorised, data_handling)
values ('dazuvo', 'DAZUVO model server', 'self_hosted', true, true,
        'DAZUVO’s own model server. Its address and key are the DAZUVO_AI_BASE_URL and DAZUVO_AI_API_KEY environment variables.');

-- Built-in providers keep their identity; they can be switched off, not changed or removed.
create or replace function public.protect_builtin_provider()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    if old.builtin then raise exception 'builtin_provider' using errcode = '42501'; end if;
    return old;
  end if;
  if old.builtin and (new.id <> old.id or not new.builtin or new.kind <> old.kind or new.base_url is not null or new.secret_env is not null) then
    raise exception 'builtin_provider' using errcode = '42501';
  end if;
  if not old.builtin and new.builtin then raise exception 'builtin_provider' using errcode = '42501'; end if;
  return new;
end $$;
create trigger ai_providers_protect before update or delete on public.ai_providers
  for each row execute function public.protect_builtin_provider();
-- New rows can't claim to be built in either.
alter table public.ai_providers add constraint ai_providers_builtin_fixed check (not builtin or id = 'dazuvo');

-- Last known health, from checks and from real requests. Written by the server only.
create table public.provider_health (
  provider_id text primary key references public.ai_providers (id) on delete cascade,
  status text not null check (status in ('healthy', 'down')),
  checked_at timestamptz not null default now(),
  source text not null check (source in ('check', 'request')),
  latency_ms integer check (latency_ms >= 0),
  error text check (char_length(error) <= 300),
  -- Model IDs the provider reported at the last check (capability discovery).
  models text[] check (cardinality(models) <= 500)
);

-- ─────────────────────────── Model deployments ───────────────────────────
-- A model's primary deployment is ai_models.provider + model_id. These are
-- further deployments of the same model on other servers, used by the routing
-- strategy and as failover.
create table public.model_routes (
  id uuid primary key default gen_random_uuid(),
  model_id uuid not null references public.ai_models (id) on delete cascade,
  provider text not null references public.ai_providers (id) on delete cascade,
  provider_model_id text not null check (char_length(provider_model_id) between 1 and 200),
  priority smallint not null default 10 check (priority between 0 and 1000),
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (model_id, provider, provider_model_id)
);
create index model_routes_model_idx on public.model_routes (model_id);
create trigger model_routes_updated_at before update on public.model_routes
  for each row execute function public.set_updated_at();

-- ─────────────────────────── Registry and routing settings ───────────────────────────
alter table public.ai_models
  add column modality text not null default 'text' check (modality in ('text', 'image', 'audio', 'video')),
  add column version text not null default '' check (char_length(version) <= 60),
  add column licence_name text not null default '' check (char_length(licence_name) <= 120),
  add column licence_url text check (licence_url is null or (char_length(licence_url) <= 500 and licence_url ~ '^https://')),
  add column commercial_use text not null default 'unknown' check (commercial_use in ('allowed', 'restricted', 'not_allowed', 'unknown')),
  -- Null: the platform strategy in ai_settings applies.
  add column routing_strategy text check (routing_strategy in ('self_hosted_first', 'provider_first', 'self_hosted_only'));

alter table public.ai_settings
  add column routing_strategy text not null default 'self_hosted_first'
    check (routing_strategy in ('self_hosted_first', 'provider_first', 'self_hosted_only')),
  -- When a deployment fails before replying, try the model's next deployment.
  add column deployment_failover boolean not null default true;

-- The request log records which deployment actually served each request.
alter table public.ai_requests
  add column route_id uuid references public.model_routes (id) on delete set null,
  add column provider_kind text check (provider_kind in ('self_hosted', 'external', 'test')),
  add column deployment_fallback boolean not null default false,
  add column attempts smallint not null default 1 check (attempts between 1 and 10);

-- ─────────────────────────── Access ───────────────────────────
-- Provider addresses and deployments are infrastructure: platform admins only.
alter table public.ai_providers enable row level security;
alter table public.provider_health enable row level security;
alter table public.model_routes enable row level security;

create policy "ai providers: admins manage" on public.ai_providers
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
create policy "model routes: admins manage" on public.model_routes
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
create policy "provider health: admins read" on public.provider_health
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.provider_health from anon, authenticated;
revoke all on public.ai_providers, public.model_routes, public.provider_health from anon;

-- ─────────────────────────── Audit ───────────────────────────
create or replace function public.audit_ai_config()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - 'updated_at' - 'updated_by' = to_jsonb(new) - 'updated_at' - 'updated_by' then
    return null;
  end if;
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'platform', null,
    tg_argv[0] || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_argv[0], coalesce(r ->> 'id', 'singleton'),
    case tg_argv[0]
      when 'ai_model' then jsonb_build_object('name', r ->> 'display_name', 'provider', r ->> 'provider', 'model', r ->> 'model_id', 'enabled', r -> 'enabled')
      when 'ai_provider' then jsonb_build_object('label', r ->> 'label', 'kind', r ->> 'kind', 'base_url', r ->> 'base_url',
                                                 'secret_env', r ->> 'secret_env', 'enabled', r -> 'enabled', 'authorised', r -> 'authorised')
      when 'model_route' then jsonb_build_object('model', r ->> 'model_id', 'provider', r ->> 'provider', 'provider_model_id', r ->> 'provider_model_id',
                                                 'priority', r -> 'priority', 'enabled', r -> 'enabled')
      else '{}'::jsonb end
  );
  return null;
end $$;
revoke execute on function public.audit_ai_config() from public, anon, authenticated;
create trigger ai_providers_audit after insert or update or delete on public.ai_providers
  for each row execute function public.audit_ai_config('ai_provider');
create trigger model_routes_audit after insert or update or delete on public.model_routes
  for each row execute function public.audit_ai_config('model_route');

-- To reverse this migration (nothing else depends on it):
--   alter table public.ai_requests drop column route_id, drop column provider_kind, drop column deployment_fallback, drop column attempts;
--   alter table public.ai_settings drop column routing_strategy, drop column deployment_failover;
--   alter table public.ai_models drop column modality, drop column version, drop column licence_name, drop column licence_url,
--     drop column commercial_use, drop column routing_strategy;
--   drop table public.model_routes, public.provider_health, public.ai_providers;
--   drop function public.protect_builtin_provider();
