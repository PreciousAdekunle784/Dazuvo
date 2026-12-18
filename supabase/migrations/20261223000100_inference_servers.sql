-- DAZUVO: self-hosted inference servers (infrastructure stage 6).
--
-- A self-hosted provider can run vLLM. DAZUVO then also reads the server's
-- health and load (/health and Prometheus /metrics), keeps the hardware facts
-- an administrator enters (GPU, region, hourly cost), and limits how many
-- requests DAZUVO sends it at once. Load readings are written by the server
-- only and aren't audited; configuration changes are.

-- ─────────────────────────── Providers: server software and start time limit ───────────────────────────
alter table public.ai_providers drop constraint if exists ai_providers_adapter_check;
alter table public.ai_providers
  add constraint ai_providers_adapter_check check (adapter in ('openai_compatible', 'vllm')),
  -- vLLM is software DAZUVO runs itself; external providers are reached through their API only.
  add constraint ai_providers_vllm_self_hosted check (adapter <> 'vllm' or kind = 'self_hosted'),
  -- How long a server may take to start replying before the request moves to the next deployment.
  add column start_timeout_ms integer not null default 20000 check (start_timeout_ms between 1000 and 300000),
  add constraint ai_providers_start_within_total check (start_timeout_ms <= timeout_ms);

-- ─────────────────────────── Inference servers ───────────────────────────
-- Facts about the machine behind a self-hosted provider, entered by an administrator.
-- Nothing here is measured; measured load lives in provider_health.
create table public.inference_servers (
  provider_id text primary key references public.ai_providers (id) on delete cascade,
  hosting text not null default '' check (char_length(hosting) <= 80),
  gpu_type text not null default '' check (char_length(gpu_type) <= 80),
  gpu_count smallint check (gpu_count between 1 and 64),
  region text not null default '' check (char_length(region) <= 80),
  -- Most requests DAZUVO sends at once. Null: no limit set by DAZUVO.
  max_concurrency integer check (max_concurrency between 1 and 10000),
  -- What the administrator says the server costs to rent, in US dollars per hour. Null: not entered.
  hourly_cost_usd numeric(10, 4) check (hourly_cost_usd >= 0 and hourly_cost_usd <= 100000),
  notes text not null default '' check (char_length(notes) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create trigger inference_servers_updated_at before update on public.inference_servers
  for each row execute function public.set_updated_at();

-- Only DAZUVO's own servers have hardware details.
create or replace function public.check_inference_server()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_table_name = 'inference_servers' then
    if not exists (select 1 from public.ai_providers p where p.id = new.provider_id and p.kind = 'self_hosted') then
      raise exception 'inference_server_requires_self_hosted' using errcode = '23514';
    end if;
  elsif new.kind <> 'self_hosted' and exists (select 1 from public.inference_servers s where s.provider_id = new.id) then
    raise exception 'inference_server_requires_self_hosted' using errcode = '23514';
  end if;
  return new;
end $$;
create trigger inference_servers_self_hosted before insert or update on public.inference_servers
  for each row execute function public.check_inference_server();
create trigger ai_providers_inference_server before update of kind on public.ai_providers
  for each row execute function public.check_inference_server();

-- ─────────────────────────── Measured load ───────────────────────────
alter table public.provider_health drop constraint if exists provider_health_source_check;
alter table public.provider_health
  add constraint provider_health_source_check check (source in ('check', 'request', 'poll')),
  -- From the server's own metrics at the last reading.
  add column running_requests integer check (running_requests >= 0),
  add column waiting_requests integer check (waiting_requests >= 0),
  add column kv_cache_usage real check (kv_cache_usage between 0 and 1),
  add column load_at timestamptz;

-- ─────────────────────────── Concurrency slots ───────────────────────────
-- One row per request in flight to a server with a limit. Rows expire, so a
-- request that dies without releasing its slot frees it after its time limit.
create table public.inference_slots (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null references public.ai_providers (id) on delete cascade,
  acquired_at timestamptz not null default now(),
  expires_at timestamptz not null
);
create index inference_slots_provider_idx on public.inference_slots (provider_id, expires_at);

-- Takes a slot if the server is below its limit. Returns the slot, or null when it is full.
-- With no limit set it takes nothing and returns a fresh ID, which releasing ignores.
create or replace function public.acquire_inference_slot(p_provider text, p_ttl_seconds integer)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_limit integer;
  v_id uuid;
begin
  if p_ttl_seconds is null or p_ttl_seconds not between 5 and 3600 then
    raise exception 'bad_ttl' using errcode = '22023';
  end if;
  select max_concurrency into v_limit from public.inference_servers where provider_id = p_provider;
  if v_limit is null then return gen_random_uuid(); end if;
  -- One taker at a time per server, so two requests can't both take the last slot.
  perform pg_advisory_xact_lock(hashtextextended('inference_slot:' || p_provider, 0));
  delete from public.inference_slots where provider_id = p_provider and expires_at <= now();
  if (select count(*) from public.inference_slots where provider_id = p_provider) >= v_limit then
    return null;
  end if;
  insert into public.inference_slots (provider_id, expires_at)
  values (p_provider, now() + make_interval(secs => p_ttl_seconds))
  returning id into v_id;
  return v_id;
end $$;

create or replace function public.release_inference_slot(p_slot uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.inference_slots where id = p_slot;
$$;

-- Only the server (service role) takes and releases slots.
revoke execute on function public.acquire_inference_slot(text, integer) from public, anon, authenticated;
revoke execute on function public.release_inference_slot(uuid) from public, anon, authenticated;
grant execute on function public.acquire_inference_slot(text, integer) to service_role;
grant execute on function public.release_inference_slot(uuid) to service_role;

-- ─────────────────────────── Access ───────────────────────────
alter table public.inference_servers enable row level security;
alter table public.inference_slots enable row level security;
create policy "inference servers: admins manage" on public.inference_servers
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
create policy "inference slots: admins read" on public.inference_slots
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.inference_slots from anon, authenticated;
revoke all on public.inference_servers, public.inference_slots from anon;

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
    tg_argv[0], coalesce(r ->> 'id', r ->> 'provider_id', 'singleton'),
    case tg_argv[0]
      when 'ai_model' then jsonb_build_object('name', r ->> 'display_name', 'provider', r ->> 'provider', 'model', r ->> 'model_id', 'enabled', r -> 'enabled')
      when 'ai_provider' then jsonb_build_object('label', r ->> 'label', 'kind', r ->> 'kind', 'adapter', r ->> 'adapter', 'base_url', r ->> 'base_url',
                                                 'secret_env', r ->> 'secret_env', 'enabled', r -> 'enabled', 'authorised', r -> 'authorised',
                                                 'timeout_ms', r -> 'timeout_ms', 'start_timeout_ms', r -> 'start_timeout_ms')
      when 'model_route' then jsonb_build_object('model', r ->> 'model_id', 'provider', r ->> 'provider', 'provider_model_id', r ->> 'provider_model_id',
                                                 'priority', r -> 'priority', 'enabled', r -> 'enabled')
      when 'inference_server' then jsonb_build_object('hosting', r ->> 'hosting', 'gpu_type', r ->> 'gpu_type', 'gpu_count', r -> 'gpu_count',
                                                      'region', r ->> 'region', 'max_concurrency', r -> 'max_concurrency', 'hourly_cost_usd', r -> 'hourly_cost_usd')
      else '{}'::jsonb end
  );
  return null;
end $$;
revoke execute on function public.audit_ai_config() from public, anon, authenticated;
create trigger inference_servers_audit after insert or update or delete on public.inference_servers
  for each row execute function public.audit_ai_config('inference_server');

-- To reverse this migration (nothing else depends on it):
--   drop table public.inference_slots, public.inference_servers;
--   drop function public.acquire_inference_slot(text, integer), public.release_inference_slot(uuid), public.check_inference_server();
--   drop trigger ai_providers_inference_server on public.ai_providers;
--   alter table public.provider_health drop column running_requests, drop column waiting_requests, drop column kv_cache_usage, drop column load_at;
--   (restore provider_health_source_check without 'poll', ai_providers_adapter_check without 'vllm')
--   alter table public.ai_providers drop constraint ai_providers_vllm_self_hosted, drop constraint ai_providers_start_within_total, drop column start_timeout_ms;
