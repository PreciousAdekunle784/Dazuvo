-- Stage 11: usage accounting.
--
--   ai_prices         what an external provider charges for a model, entered by administrators
--   ai_usage          one usage record per request that reached a model: quantities, and the
--                     cost with its basis (provider price, self-hosted estimate, or none)
--   provider_usage    daily totals per provider (a view over ai_usage, not a second copy)
--   workspace_quotas  monthly limits per workspace, the hook for future plans and billing
--
-- Model token prices move from ai_models to ai_prices, because a price belongs to
-- a provider's deployment of a model, not to the model. Self-hosted costs come from
-- the hourly rate entered for each inference server. Nothing is priced unless an
-- administrator entered the figure: requests without one are recorded as unpriced.
--
-- Safe to run more than once.

-- ─────────────────────────── Prices ───────────────────────────
create table if not exists public.ai_prices (
  id uuid primary key default gen_random_uuid(),
  provider_id text not null references public.ai_providers (id) on delete cascade,
  -- The model's ID on that provider, as a deployment names it.
  provider_model_id text not null check (char_length(provider_model_id) between 1 and 200),
  -- US dollars, as the provider publishes them. Null: the provider doesn't charge this way, or it isn't entered.
  input_per_mtok numeric(12, 6) check (input_per_mtok between 0 and 100000),
  output_per_mtok numeric(12, 6) check (output_per_mtok between 0 and 100000),
  per_image numeric(12, 6) check (per_image between 0 and 10000),
  per_audio_minute numeric(12, 6) check (per_audio_minute between 0 and 10000),
  per_mchars numeric(12, 6) check (per_mchars between 0 and 100000),
  per_video_second numeric(12, 6) check (per_video_second between 0 and 10000),
  -- Where the administrator read the price.
  source_url text check (source_url is null or (source_url ~ '^https://\S+$' and char_length(source_url) <= 500)),
  notes text not null default '' check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  unique (provider_id, provider_model_id)
);
drop trigger if exists ai_prices_updated_at on public.ai_prices;
create trigger ai_prices_updated_at before update on public.ai_prices
  for each row execute function public.set_updated_at();

-- Provider prices are for external providers. DAZUVO's own servers are costed from their hourly rate.
create or replace function public.check_ai_price()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  -- Reads the provider whoever is writing; RLS on ai_prices still decides who may write.
  if not exists (select 1 from public.ai_providers p where p.id = new.provider_id and p.kind = 'external') then
    raise exception 'price_requires_external_provider' using errcode = '23514';
  end if;
  return new;
end $$;
drop trigger if exists ai_prices_external on public.ai_prices;
create trigger ai_prices_external before insert or update on public.ai_prices
  for each row execute function public.check_ai_price();
revoke execute on function public.check_ai_price() from public, anon, authenticated;

alter table public.ai_prices enable row level security;
drop policy if exists "ai prices: admins manage" on public.ai_prices;
create policy "ai prices: admins manage" on public.ai_prices
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.ai_prices from anon;

-- Token prices entered on external models move here; the model columns go.
do $$
begin
  if exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = 'ai_models' and column_name = 'input_cost_per_mtok') then
    insert into public.ai_prices (provider_id, provider_model_id, input_per_mtok, output_per_mtok, notes)
    select m.provider, m.model_id, m.input_cost_per_mtok, m.output_cost_per_mtok, 'Moved from the model''s token prices.'
    from public.ai_models m
    join public.ai_providers p on p.id = m.provider and p.kind = 'external'
    where m.input_cost_per_mtok is not null or m.output_cost_per_mtok is not null
    on conflict (provider_id, provider_model_id) do nothing;
    alter table public.ai_models drop column input_cost_per_mtok, drop column output_cost_per_mtok;
  end if;
end $$;

-- ─────────────────────────── Usage records ───────────────────────────
create table if not exists public.ai_usage (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  -- The request log row. Kept if that row is later cleared out.
  request_id uuid unique references public.ai_requests (request_id) on delete set null,
  workspace_id uuid references public.workspaces (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  api_key_id uuid references public.api_keys (id) on delete set null,
  source text not null check (source in ('dashboard', 'api')),
  kind text not null check (kind in ('chat', 'transcription', 'speech', 'image_generation', 'image_edit', 'video_generation', 'video_understanding')),
  modality text not null check (modality in ('text', 'image', 'audio', 'video')),
  status text not null check (status in ('ok', 'error', 'stopped')),
  -- What was asked for, and what actually answered.
  requested_model text check (char_length(requested_model) <= 80),
  model text not null check (char_length(model) <= 200),
  model_ref uuid,
  provider text not null check (char_length(provider) <= 40),
  provider_kind text check (provider_kind in ('self_hosted', 'external', 'test')),
  deployment_fallback boolean not null default false,
  attempts smallint not null default 1 check (attempts between 1 and 20),
  -- Quantities. Null: not measured for this kind of request.
  input_tokens integer check (input_tokens >= 0),
  output_tokens integer check (output_tokens >= 0),
  images smallint check (images between 0 and 16),
  audio_ms integer check (audio_ms >= 0),
  video_ms integer check (video_ms >= 0),
  characters integer check (characters >= 0),
  processing_ms integer check (processing_ms >= 0),
  -- Cost, in US dollars, and how it was worked out:
  --   provider_price        quantities × the prices entered for this provider and model
  --   self_hosted_estimate  processing time × the server's entered hourly rate ÷ its concurrency limit
  --   unpriced              no figure was entered, so no cost is claimed
  --   not_billable          the development test provider
  cost_basis text not null check (cost_basis in ('provider_price', 'self_hosted_estimate', 'unpriced', 'not_billable')),
  provider_cost_usd numeric(14, 8) check (provider_cost_usd >= 0),
  self_hosted_cost_usd numeric(14, 8) check (self_hosted_cost_usd >= 0),
  -- The unit prices or hourly rate used, so later price changes don't rewrite history.
  price jsonb not null default '{}'::jsonb check (jsonb_typeof(price) = 'object'),
  check ((cost_basis = 'provider_price') = (provider_cost_usd is not null)),
  check ((cost_basis = 'self_hosted_estimate') = (self_hosted_cost_usd is not null))
);
create index if not exists ai_usage_created_idx on public.ai_usage (created_at desc);
create index if not exists ai_usage_ws_idx on public.ai_usage (workspace_id, created_at desc);
create index if not exists ai_usage_provider_idx on public.ai_usage (provider, created_at desc);

-- Costs are DAZUVO's own: only platform administrators read usage records directly.
-- Workspaces see their quantities through workspace_usage_summary(). Only the server writes.
alter table public.ai_usage enable row level security;
drop policy if exists "ai usage: admins read" on public.ai_usage;
create policy "ai usage: admins read" on public.ai_usage
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.ai_usage from anon, authenticated;
revoke all on public.ai_usage from anon;

-- Daily totals per provider. Reads ai_usage with the caller's own access, so only administrators see rows.
create or replace view public.provider_usage with (security_invoker = true) as
select
  (created_at at time zone 'utc')::date as day,
  provider,
  provider_kind,
  count(*)::bigint as requests,
  count(*) filter (where status = 'error')::bigint as errors,
  count(*) filter (where deployment_fallback)::bigint as fallbacks,
  coalesce(sum(input_tokens), 0)::bigint as input_tokens,
  coalesce(sum(output_tokens), 0)::bigint as output_tokens,
  coalesce(sum(images), 0)::bigint as images,
  coalesce(sum(audio_ms), 0)::bigint as audio_ms,
  coalesce(sum(video_ms), 0)::bigint as video_ms,
  coalesce(sum(characters), 0)::bigint as characters,
  coalesce(sum(processing_ms), 0)::bigint as processing_ms,
  sum(provider_cost_usd) as provider_cost_usd,
  sum(self_hosted_cost_usd) as self_hosted_cost_usd,
  count(*) filter (where cost_basis = 'unpriced')::bigint as unpriced
from public.ai_usage
group by 1, 2, 3;
revoke all on public.provider_usage from anon;
grant select on public.provider_usage to authenticated;

-- ─────────────────────────── Workspace limits ───────────────────────────
create table if not exists public.workspace_quotas (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  -- Per calendar month (UTC). Null: no limit of that kind.
  monthly_requests integer check (monthly_requests between 1 and 100000000),
  monthly_cost_usd numeric(12, 2) check (monthly_cost_usd between 0.01 and 1000000),
  notes text not null default '' check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (monthly_requests is not null or monthly_cost_usd is not null)
);
drop trigger if exists workspace_quotas_updated_at on public.workspace_quotas;
create trigger workspace_quotas_updated_at before update on public.workspace_quotas
  for each row execute function public.set_updated_at();

alter table public.workspace_quotas enable row level security;
drop policy if exists "workspace quotas: admins manage" on public.workspace_quotas;
create policy "workspace quotas: admins manage" on public.workspace_quotas
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
drop policy if exists "workspace quotas: managers read" on public.workspace_quotas;
create policy "workspace quotas: managers read" on public.workspace_quotas
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
revoke all on public.workspace_quotas from anon;

-- This calendar month's use by a workspace, for its limits: requests that ran (not failures), and cost.
create or replace function public.workspace_month_usage(p_workspace uuid)
returns table (requests bigint, cost_usd numeric) language sql stable security definer set search_path = '' as $$
  select
    count(*) filter (where status <> 'error')::bigint,
    coalesce(sum(coalesce(provider_cost_usd, 0) + coalesce(self_hosted_cost_usd, 0)), 0)
  from public.ai_usage
  where workspace_id = p_workspace
    and created_at >= date_trunc('month', now() at time zone 'utc') at time zone 'utc';
$$;
revoke execute on function public.workspace_month_usage(uuid) from public, anon, authenticated;
grant execute on function public.workspace_month_usage(uuid) to service_role;

-- A workspace's use between two times, by source, modality and model, for its owners and admins.
-- Quantities only: DAZUVO's costs aren't shown to workspaces.
create or replace function public.workspace_usage_summary(p_workspace uuid, p_from timestamptz, p_to timestamptz)
returns table (
  source text, modality text, model text,
  requests bigint, errors bigint,
  input_tokens bigint, output_tokens bigint, images bigint, audio_ms bigint, video_ms bigint, characters bigint
) language plpgsql stable security definer set search_path = '' as $$
begin
  if not (public.has_workspace_role(p_workspace, array['owner', 'admin']::public.workspace_role[]) or public.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select u.source, u.modality, coalesce(m.display_name, u.requested_model, 'A removed model')::text,
      count(*)::bigint,
      count(*) filter (where u.status = 'error')::bigint,
      coalesce(sum(u.input_tokens), 0)::bigint, coalesce(sum(u.output_tokens), 0)::bigint,
      coalesce(sum(u.images), 0)::bigint, coalesce(sum(u.audio_ms), 0)::bigint,
      coalesce(sum(u.video_ms), 0)::bigint, coalesce(sum(u.characters), 0)::bigint
    from public.ai_usage u
    left join public.ai_models m on m.id = u.model_ref
    where u.workspace_id = p_workspace and u.created_at >= p_from and u.created_at < p_to
    group by 1, 2, 3
    order by 4 desc;
end $$;
revoke execute on function public.workspace_usage_summary(uuid, timestamptz, timestamptz) from public, anon;
grant execute on function public.workspace_usage_summary(uuid, timestamptz, timestamptz) to authenticated, service_role;

-- Totals for the administrators' Usage and costs page, grouped finely enough to
-- add up by provider, model or workspace; p_workspace narrows it to one workspace.
-- Administrators only.
drop function if exists public.ai_usage_breakdown(timestamptz, timestamptz);
drop function if exists public.ai_usage_breakdown(timestamptz, timestamptz, uuid);
create or replace function public.ai_usage_breakdown(p_from timestamptz, p_to timestamptz, p_workspace uuid default null)
returns table (
  workspace_id uuid, provider text, provider_kind text, model text, model_ref uuid,
  requests bigint, errors bigint, fallbacks bigint, unpriced bigint,
  input_tokens bigint, output_tokens bigint, images bigint, audio_ms bigint, video_ms bigint, characters bigint, processing_ms bigint,
  provider_cost_usd numeric, self_hosted_cost_usd numeric
) language plpgsql stable security invoker set search_path = '' as $$
begin
  if not public.is_platform_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  return query
    select u.workspace_id, u.provider, u.provider_kind, u.model, u.model_ref,
      count(*)::bigint,
      count(*) filter (where u.status = 'error')::bigint,
      count(*) filter (where u.deployment_fallback)::bigint,
      count(*) filter (where u.cost_basis = 'unpriced')::bigint,
      coalesce(sum(u.input_tokens), 0)::bigint, coalesce(sum(u.output_tokens), 0)::bigint,
      coalesce(sum(u.images), 0)::bigint, coalesce(sum(u.audio_ms), 0)::bigint,
      coalesce(sum(u.video_ms), 0)::bigint, coalesce(sum(u.characters), 0)::bigint,
      coalesce(sum(u.processing_ms), 0)::bigint,
      sum(u.provider_cost_usd), sum(u.self_hosted_cost_usd)
    from public.ai_usage u
    where u.created_at >= p_from and u.created_at < p_to
      and (p_workspace is null or u.workspace_id = p_workspace)
    group by 1, 2, 3, 4, 5;
end $$;
revoke execute on function public.ai_usage_breakdown(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function public.ai_usage_breakdown(timestamptz, timestamptz, uuid) to authenticated;

-- ─────────────────────────── Audit ───────────────────────────
-- Prices and workspace limits are recorded like other AI configuration.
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
    tg_argv[0], coalesce(r ->> 'id', r ->> 'provider_id', r ->> 'workspace_id', 'singleton'),
    case tg_argv[0]
      when 'ai_model' then jsonb_build_object('name', r ->> 'display_name', 'provider', r ->> 'provider', 'model', r ->> 'model_id', 'enabled', r -> 'enabled')
      when 'ai_provider' then jsonb_build_object('label', r ->> 'label', 'kind', r ->> 'kind', 'adapter', r ->> 'adapter', 'base_url', r ->> 'base_url',
                                                 'secret_env', r ->> 'secret_env', 'enabled', r -> 'enabled', 'authorised', r -> 'authorised',
                                                 'timeout_ms', r -> 'timeout_ms', 'start_timeout_ms', r -> 'start_timeout_ms')
      when 'model_route' then jsonb_build_object('model', r ->> 'model_id', 'provider', r ->> 'provider', 'provider_model_id', r ->> 'provider_model_id',
                                                 'priority', r -> 'priority', 'enabled', r -> 'enabled')
      when 'inference_server' then jsonb_build_object('hosting', r ->> 'hosting', 'gpu_type', r ->> 'gpu_type', 'gpu_count', r -> 'gpu_count',
                                                      'region', r ->> 'region', 'max_concurrency', r -> 'max_concurrency', 'hourly_cost_usd', r -> 'hourly_cost_usd')
      when 'ai_price' then jsonb_build_object('provider', r ->> 'provider_id', 'model', r ->> 'provider_model_id',
                                              'input_per_mtok', r -> 'input_per_mtok', 'output_per_mtok', r -> 'output_per_mtok',
                                              'per_image', r -> 'per_image', 'per_audio_minute', r -> 'per_audio_minute',
                                              'per_mchars', r -> 'per_mchars', 'per_video_second', r -> 'per_video_second', 'source_url', r ->> 'source_url')
      when 'workspace_quota' then jsonb_build_object('workspace', r ->> 'workspace_id', 'monthly_requests', r -> 'monthly_requests',
                                                     'monthly_cost_usd', r -> 'monthly_cost_usd')
      else '{}'::jsonb end
  );
  return null;
end $$;
revoke execute on function public.audit_ai_config() from public, anon, authenticated;
drop trigger if exists ai_prices_audit on public.ai_prices;
create trigger ai_prices_audit after insert or update or delete on public.ai_prices
  for each row execute function public.audit_ai_config('ai_price');
drop trigger if exists workspace_quotas_audit on public.workspace_quotas;
create trigger workspace_quotas_audit after insert or update or delete on public.workspace_quotas
  for each row execute function public.audit_ai_config('workspace_quota');

-- To reverse:
--   drop function public.ai_usage_breakdown(timestamptz, timestamptz, uuid);
--   drop function public.workspace_usage_summary(uuid, timestamptz, timestamptz);
--   drop function public.workspace_month_usage(uuid);
--   drop table public.workspace_quotas;
--   drop view public.provider_usage;
--   drop table public.ai_usage;
--   alter table public.ai_models add column input_cost_per_mtok numeric(12, 4) check (input_cost_per_mtok >= 0), add column output_cost_per_mtok numeric(12, 4) check (output_cost_per_mtok >= 0);
--   update public.ai_models m set input_cost_per_mtok = p.input_per_mtok, output_cost_per_mtok = p.output_per_mtok
--     from public.ai_prices p where p.provider_id = m.provider and p.provider_model_id = m.model_id;
--   drop table public.ai_prices;
--   drop function public.check_ai_price();
--   (audit_ai_config keeps its two extra branches harmlessly, or restore it from 20261223000100_inference_servers.sql.)
