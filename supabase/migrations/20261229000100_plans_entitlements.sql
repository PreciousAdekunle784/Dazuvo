-- DAZUVO billing, stage B1 — plans and entitlements.
--
--   subscription_plans          Free and paid plans; prices are empty until an administrator enters them
--   workspace_subscriptions     a workspace's subscription; a workspace without a live one is on the default (Free) plan
--   plan_model_entitlements     which models a plan may use
--   features                    DAZUVO capabilities that plans can include
--   plan_feature_entitlements   which capabilities a plan includes
--   billing_settings            platform-wide billing settings (one row)
--
-- The workspace is the billing entity. workspace_entitlements() is the single
-- answer to "what may this workspace use?"; the server enforces it on every
-- request. Nothing is granted by the browser.
--
-- Existing models and capabilities stay available to every plan, so nothing
-- changes for anyone until an administrator restricts a plan.
--
-- Safe to run more than once.

-- ─────────────────────────── Settings ───────────────────────────
create table if not exists public.billing_settings (
  id boolean primary key default true check (id),
  -- How long a paid plan keeps working after a renewal payment fails.
  past_due_grace_days smallint not null default 3 check (past_due_grace_days between 0 and 30),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.billing_settings (id) values (true) on conflict (id) do nothing;
drop trigger if exists billing_settings_updated_at on public.billing_settings;
create trigger billing_settings_updated_at before update on public.billing_settings
  for each row execute function public.set_updated_at();
alter table public.billing_settings enable row level security;
drop policy if exists "billing settings: admins manage" on public.billing_settings;
create policy "billing settings: admins manage" on public.billing_settings
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.billing_settings from anon;

-- ─────────────────────────── Plans ───────────────────────────
create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  key text not null unique check (key ~ '^[a-z0-9][a-z0-9_-]{1,39}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  tier text not null check (tier in ('free', 'paid')),
  -- The plan every workspace is on without a live subscription. Exactly one, and it's free.
  is_default boolean not null default false,
  -- Offered to new subscribers. Existing subscriptions keep an inactive plan until they end.
  active boolean not null default true,
  -- Empty until an administrator enters it; a paid plan without a price can't be bought.
  price_amount numeric(12, 2) check (price_amount > 0 and price_amount <= 1000000),
  currency text check (currency ~ '^[A-Z]{3}$'),
  billing_interval text check (billing_interval in ('month', 'year')),
  sort integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null,
  check (tier = 'paid' or (price_amount is null and currency is null and billing_interval is null)),
  check (not is_default or tier = 'free'),
  check ((price_amount is null) = (currency is null) and (price_amount is null) = (billing_interval is null))
);
create unique index if not exists subscription_plans_one_default on public.subscription_plans (is_default) where is_default;
drop trigger if exists subscription_plans_updated_at on public.subscription_plans;
create trigger subscription_plans_updated_at before update on public.subscription_plans
  for each row execute function public.set_updated_at();

-- The default plan can't be removed or demoted except by making another plan the default.
create or replace function public.guard_default_plan()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and old.is_default then
    raise exception 'default_plan_required' using errcode = '23514';
  end if;
  return coalesce(new, old);
end $$;
drop trigger if exists subscription_plans_guard on public.subscription_plans;
create trigger subscription_plans_guard before delete on public.subscription_plans
  for each row execute function public.guard_default_plan();

alter table public.subscription_plans enable row level security;
drop policy if exists "plans: signed-in people read offered plans" on public.subscription_plans;
create policy "plans: signed-in people read offered plans" on public.subscription_plans
  for select to authenticated using (active or is_default or (select public.is_platform_admin()));
drop policy if exists "plans: admins manage" on public.subscription_plans;
create policy "plans: admins manage" on public.subscription_plans
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.subscription_plans from anon;

insert into public.subscription_plans (key, name, description, tier, is_default, sort)
values ('free', 'Free', 'DAZUVO’s free models and capabilities, with free usage allowances.', 'free', true, 0),
       ('paid', 'Paid', 'Every DAZUVO model, including the paid models, with higher allowances.', 'paid', false, 10)
on conflict (key) do nothing;

-- ─────────────────────────── Capabilities ───────────────────────────
create table if not exists public.features (
  key text primary key check (key ~ '^[a-z][a-z0-9_]{1,39}$'),
  name text not null check (char_length(name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  -- 'planned': listed so plans can include it in advance; DAZUVO doesn't offer it yet.
  status text not null default 'planned' check (status in ('available', 'planned')),
  sort integer not null default 0
);
alter table public.features enable row level security;
drop policy if exists "features: signed-in people read" on public.features;
create policy "features: signed-in people read" on public.features for select to authenticated using (true);
drop policy if exists "features: admins manage" on public.features;
create policy "features: admins manage" on public.features
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.features from anon;

insert into public.features (key, name, description, status, sort) values
  ('business_brain', 'Business Brain', 'Replies use the workspace’s Business Brain.', 'available', 10),
  ('web_research', 'Research mode', 'Replies that search the web and cite sources.', 'available', 20),
  ('file_understanding', 'Files and images in chat', 'Attach files and images for the model to read.', 'available', 30),
  ('image_generation', 'Image generation', 'Make images from a description.', 'available', 40),
  ('image_editing', 'Image editing', 'Change an image from a description.', 'available', 50),
  ('audio', 'Voice and audio', 'Dictation, voice mode, transcription and spoken replies.', 'available', 60),
  ('video', 'Video', 'Make videos and ask about videos.', 'available', 70),
  ('advanced_reasoning', 'Advanced reasoning', 'Longer, deeper reasoning for complex questions.', 'planned', 80),
  ('market_research', 'Market research', 'Structured research into a market.', 'planned', 90),
  ('competitor_intelligence', 'Competitor intelligence', 'Tracking and analysis of competitors.', 'planned', 100),
  ('marketing_strategy', 'Advanced marketing strategy', 'Full marketing strategies and plans.', 'planned', 110),
  ('creative_generation', 'Creative generation', 'Campaign ideas, copy and content at length.', 'planned', 120),
  ('campaign_workflows', 'Campaign workflows', 'Multi-step campaign planning and execution.', 'planned', 130)
on conflict (key) do nothing;

-- ─────────────────────────── Entitlements ───────────────────────────
create table if not exists public.plan_model_entitlements (
  plan_id uuid not null references public.subscription_plans (id) on delete cascade,
  model_id uuid not null references public.ai_models (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (plan_id, model_id)
);
create index if not exists plan_model_entitlements_model_idx on public.plan_model_entitlements (model_id);
create table if not exists public.plan_feature_entitlements (
  plan_id uuid not null references public.subscription_plans (id) on delete cascade,
  feature_key text not null references public.features (key) on delete cascade on update cascade,
  created_at timestamptz not null default now(),
  primary key (plan_id, feature_key)
);
alter table public.plan_model_entitlements enable row level security;
alter table public.plan_feature_entitlements enable row level security;
drop policy if exists "plan models: signed-in people read" on public.plan_model_entitlements;
create policy "plan models: signed-in people read" on public.plan_model_entitlements for select to authenticated using (true);
drop policy if exists "plan models: admins manage" on public.plan_model_entitlements;
create policy "plan models: admins manage" on public.plan_model_entitlements
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
drop policy if exists "plan features: signed-in people read" on public.plan_feature_entitlements;
create policy "plan features: signed-in people read" on public.plan_feature_entitlements for select to authenticated using (true);
drop policy if exists "plan features: admins manage" on public.plan_feature_entitlements;
create policy "plan features: admins manage" on public.plan_feature_entitlements
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke all on public.plan_model_entitlements, public.plan_feature_entitlements from anon;

-- Nothing changes on day one: every plan keeps every existing model, and every
-- capability DAZUVO offers today. The paid plan also includes the planned ones.
insert into public.plan_model_entitlements (plan_id, model_id)
select p.id, m.id from public.subscription_plans p cross join public.ai_models m
on conflict do nothing;
insert into public.plan_feature_entitlements (plan_id, feature_key)
select p.id, f.key from public.subscription_plans p cross join public.features f
where f.status = 'available' or p.tier = 'paid'
on conflict do nothing;

-- A model added later is on every plan until an administrator restricts it
-- (the model form sets its plans explicitly).
create or replace function public.entitle_new_model()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.plan_model_entitlements (plan_id, model_id)
  select p.id, new.id from public.subscription_plans p
  on conflict do nothing;
  return null;
end $$;
revoke execute on function public.entitle_new_model() from public, anon, authenticated;
drop trigger if exists ai_models_entitle on public.ai_models;
create trigger ai_models_entitle after insert on public.ai_models
  for each row execute function public.entitle_new_model();

-- ─────────────────────────── Subscriptions ───────────────────────────
create table if not exists public.workspace_subscriptions (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  plan_id uuid not null references public.subscription_plans (id) on delete restrict,
  status text not null check (status in ('incomplete', 'trialing', 'active', 'past_due', 'canceled', 'expired')),
  -- 'admin_grant': given by a platform administrator; 'payment': from a payment provider (stage B4).
  source text not null check (source in ('admin_grant', 'payment')),
  current_period_start timestamptz not null default now(),
  -- Null only for an administrator's grant without an end date.
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  canceled_at timestamptz,
  ended_at timestamptz,
  provider text check (char_length(provider) <= 40),
  provider_customer_id text check (char_length(provider_customer_id) <= 200),
  provider_subscription_id text check (char_length(provider_subscription_id) <= 200),
  notes text not null default '' check (char_length(notes) <= 300),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  created_by uuid references public.profiles (id) on delete set null,
  updated_by uuid references public.profiles (id) on delete set null,
  check (current_period_end is null or current_period_end > current_period_start),
  check (source = 'admin_grant' or current_period_end is not null),
  check ((source = 'payment') = (provider is not null)),
  unique (provider, provider_subscription_id)
);
-- At most one subscription in progress per workspace.
create unique index if not exists workspace_subscriptions_one_live on public.workspace_subscriptions (workspace_id)
  where status in ('incomplete', 'trialing', 'active', 'past_due');
create index if not exists workspace_subscriptions_ws_idx on public.workspace_subscriptions (workspace_id, created_at desc);
drop trigger if exists workspace_subscriptions_updated_at on public.workspace_subscriptions;
create trigger workspace_subscriptions_updated_at before update on public.workspace_subscriptions
  for each row execute function public.set_updated_at();

alter table public.workspace_subscriptions enable row level security;
drop policy if exists "subscriptions: owners, admins and platform admins read" on public.workspace_subscriptions;
create policy "subscriptions: owners, admins and platform admins read" on public.workspace_subscriptions
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]) or (select public.is_platform_admin()));
drop policy if exists "subscriptions: platform admins grant" on public.workspace_subscriptions;
create policy "subscriptions: platform admins grant" on public.workspace_subscriptions
  for all to authenticated
  using ((select public.is_platform_admin()) and source = 'admin_grant')
  with check ((select public.is_platform_admin()) and source = 'admin_grant');
revoke all on public.workspace_subscriptions from anon;

-- ─────────────────────────── What a workspace may use ───────────────────────────
-- The plan a workspace is on now: its live subscription's plan, else the default plan.
-- A subscription counts while trialing or active and inside its period, or while
-- past due within the grace period after its period ended.
create or replace function public.workspace_plan_id(p_workspace uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select coalesce(
    (select s.plan_id
       from public.workspace_subscriptions s
      where s.workspace_id = p_workspace
        and ((s.status in ('trialing', 'active') and (s.current_period_end is null or s.current_period_end > now()))
          or (s.status = 'past_due' and s.current_period_end
                + make_interval(days => coalesce((select b.past_due_grace_days from public.billing_settings b where b.id), 0)) > now()))
      order by s.created_at desc
      limit 1),
    (select p.id from public.subscription_plans p where p.is_default));
$$;
revoke execute on function public.workspace_plan_id(uuid) from public, anon, authenticated;
grant execute on function public.workspace_plan_id(uuid) to service_role;

-- Everything the server needs to decide what a workspace may use, in one call.
-- For the server, and for the workspace's own members and platform admins.
create or replace function public.workspace_entitlements(p_workspace uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_plan uuid;
  v_out jsonb;
begin
  if coalesce(auth.role(), '') <> 'service_role'
     and not (public.is_workspace_member(p_workspace) or public.is_platform_admin()) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  v_plan := public.workspace_plan_id(p_workspace);
  select jsonb_build_object(
    'plan', jsonb_build_object('id', p.id, 'key', p.key, 'name', p.name, 'tier', p.tier),
    'subscription', (
      select jsonb_build_object('id', s.id, 'status', s.status, 'source', s.source, 'current_period_end', s.current_period_end,
                                'cancel_at_period_end', s.cancel_at_period_end)
        from public.workspace_subscriptions s
       where s.workspace_id = p_workspace and s.plan_id = p.id and s.status in ('trialing', 'active', 'past_due')
       order by s.created_at desc limit 1),
    'models', coalesce((select jsonb_agg(e.model_id) from public.plan_model_entitlements e where e.plan_id = p.id), '[]'::jsonb),
    'features', coalesce((select jsonb_agg(e.feature_key) from public.plan_feature_entitlements e
                           join public.features f on f.key = e.feature_key
                          where e.plan_id = p.id and f.status = 'available'), '[]'::jsonb)
  ) into v_out
  from public.subscription_plans p where p.id = v_plan;
  return v_out;
end $$;
revoke execute on function public.workspace_entitlements(uuid) from public, anon;
grant execute on function public.workspace_entitlements(uuid) to authenticated, service_role;

-- ─────────────────────────── Audit ───────────────────────────
create or replace function public.audit_billing()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_ws uuid := case when tg_argv[0] = 'workspace_subscription' then (r ->> 'workspace_id')::uuid end;
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - 'updated_at' - 'updated_by' = to_jsonb(new) - 'updated_at' - 'updated_by' then
    return null;
  end if;
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (
    auth.uid(),
    case when v_ws is null then 'platform' else 'workspace' end,
    v_ws,
    tg_argv[0] || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_argv[0],
    left(coalesce(r ->> 'id', r ->> 'key', (r ->> 'plan_id') || ':' || coalesce(r ->> 'model_id', r ->> 'feature_key'), 'singleton'), 80),
    case tg_argv[0]
      when 'subscription_plan' then jsonb_build_object('key', r ->> 'key', 'name', r ->> 'name', 'tier', r ->> 'tier', 'active', r -> 'active',
                                                       'is_default', r -> 'is_default', 'price_amount', r -> 'price_amount',
                                                       'currency', r ->> 'currency', 'billing_interval', r ->> 'billing_interval')
      when 'plan_model' then jsonb_build_object('plan', r ->> 'plan_id', 'model', r ->> 'model_id')
      when 'plan_feature' then jsonb_build_object('plan', r ->> 'plan_id', 'feature', r ->> 'feature_key')
      when 'workspace_subscription' then jsonb_build_object('plan', r ->> 'plan_id', 'status', r ->> 'status', 'source', r ->> 'source',
                                                            'current_period_end', r ->> 'current_period_end',
                                                            'cancel_at_period_end', r -> 'cancel_at_period_end')
      when 'feature' then jsonb_build_object('key', r ->> 'key', 'name', r ->> 'name', 'status', r ->> 'status')
      when 'billing_settings' then jsonb_build_object('past_due_grace_days', r -> 'past_due_grace_days')
      else '{}'::jsonb end
  );
  return null;
end $$;
revoke execute on function public.audit_billing() from public, anon, authenticated;

drop trigger if exists subscription_plans_audit on public.subscription_plans;
create trigger subscription_plans_audit after insert or update or delete on public.subscription_plans
  for each row execute function public.audit_billing('subscription_plan');
drop trigger if exists plan_model_entitlements_audit on public.plan_model_entitlements;
create trigger plan_model_entitlements_audit after insert or delete on public.plan_model_entitlements
  for each row execute function public.audit_billing('plan_model');
drop trigger if exists plan_feature_entitlements_audit on public.plan_feature_entitlements;
create trigger plan_feature_entitlements_audit after insert or delete on public.plan_feature_entitlements
  for each row execute function public.audit_billing('plan_feature');
drop trigger if exists workspace_subscriptions_audit on public.workspace_subscriptions;
create trigger workspace_subscriptions_audit after insert or update or delete on public.workspace_subscriptions
  for each row execute function public.audit_billing('workspace_subscription');
drop trigger if exists features_audit on public.features;
create trigger features_audit after update or delete on public.features
  for each row execute function public.audit_billing('feature');
drop trigger if exists billing_settings_audit on public.billing_settings;
create trigger billing_settings_audit after update on public.billing_settings
  for each row execute function public.audit_billing('billing_settings');

-- To reverse:
--   drop trigger ai_models_entitle on public.ai_models;
--   drop function public.workspace_entitlements(uuid);
--   drop function public.workspace_plan_id(uuid);
--   drop table public.workspace_subscriptions, public.plan_feature_entitlements, public.plan_model_entitlements,
--              public.features, public.subscription_plans, public.billing_settings;
--   drop function public.audit_billing(), public.entitle_new_model(), public.guard_default_plan();
