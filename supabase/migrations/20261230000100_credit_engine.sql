-- DAZUVO billing, stage B2 — the credit engine.
--
--   usage_policies          each plan's allowances: credits an hour, credits a month, and how purchased credits are used
--   model_usage_weights     what a request costs in credits, by model and kind (a default row covers every model)
--   usage_sessions          each person's 60-minute window in a workspace, started by their first accepted request
--   usage_periods           each workspace's monthly allowance use, per billing period
--   credit_lots             purchased (or granted) credits, each with its own remaining amount and expiry
--   credit_transactions     every change to a lot (append-only)
--   usage_reservations      credits held for a request while it runs
--   usage_ledger            what each finished request was charged, and from where (append-only)
--
-- Every model request goes through reserve_credits() before it runs and
-- settle_credits() or release_credits() after. They lock the person's window,
-- then the workspace's period, then its credit lots, always in that order, so
-- concurrent requests can't spend the same credits twice and no balance can go
-- below zero. The clock is the database's; nothing the browser sends is used.
--
-- The allowances and weights seeded here are placeholders for an administrator
-- to change under Admin → Plans and billing.
--
-- Safe to run more than once.

-- ─────────────────────────── Allowances ───────────────────────────
create table if not exists public.usage_policies (
  plan_id uuid primary key references public.subscription_plans (id) on delete cascade,
  hourly_credits integer not null check (hourly_credits between 1 and 100000000),
  monthly_credits integer not null check (monthly_credits between 1 and 2000000000),
  -- Whether purchased credits may be used once the hourly allowance is spent.
  purchased_past_hourly boolean not null default false,
  -- Which pays first: the plan's included credits or purchased credits.
  consumption_order text[] not null default array['included', 'purchased']
    check (consumption_order in (array['included', 'purchased'], array['purchased', 'included'])),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
alter table public.usage_policies enable row level security;
drop policy if exists usage_policies_read on public.usage_policies;
create policy usage_policies_read on public.usage_policies for select to authenticated using (true);
drop policy if exists usage_policies_admin on public.usage_policies;
create policy usage_policies_admin on public.usage_policies
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

insert into public.usage_policies (plan_id, hourly_credits, monthly_credits)
select p.id, case p.tier when 'free' then 100 else 1000 end, case p.tier when 'free' then 2000 else 50000 end
  from public.subscription_plans p
on conflict (plan_id) do nothing;

-- A new plan starts with the default plan's allowances.
create or replace function public.plan_default_policy()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.usage_policies (plan_id, hourly_credits, monthly_credits, purchased_past_hourly, consumption_order)
  select new.id, coalesce(d.hourly_credits, 100), coalesce(d.monthly_credits, 2000), coalesce(d.purchased_past_hourly, false),
         coalesce(d.consumption_order, array['included', 'purchased'])
    from (select 1) one
    left join public.subscription_plans dp on dp.is_default
    left join public.usage_policies d on d.plan_id = dp.id
  on conflict (plan_id) do nothing;
  return null;
end $$;
revoke execute on function public.plan_default_policy() from public, anon, authenticated;
drop trigger if exists subscription_plans_policy on public.subscription_plans;
create trigger subscription_plans_policy after insert on public.subscription_plans
  for each row execute function public.plan_default_policy();

-- ─────────────────────────── Weights ───────────────────────────
create table if not exists public.model_usage_weights (
  id uuid primary key default gen_random_uuid(),
  -- Null: the default for every model without its own row.
  model_id uuid unique references public.ai_models (id) on delete cascade,
  per_1k_input numeric(10, 3) not null default 0 check (per_1k_input between 0 and 1000000),
  per_1k_output numeric(10, 3) not null default 0 check (per_1k_output between 0 and 1000000),
  per_image numeric(10, 3) not null default 0 check (per_image between 0 and 1000000),
  per_audio_minute numeric(10, 3) not null default 0 check (per_audio_minute between 0 and 1000000),
  per_1k_characters numeric(10, 3) not null default 0 check (per_1k_characters between 0 and 1000000),
  per_video_second numeric(10, 3) not null default 0 check (per_video_second between 0 and 1000000),
  minimum integer not null default 1 check (minimum between 0 and 1000000),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
create unique index if not exists model_usage_weights_one_default on public.model_usage_weights ((true)) where model_id is null;
alter table public.model_usage_weights enable row level security;
drop policy if exists model_usage_weights_read on public.model_usage_weights;
create policy model_usage_weights_read on public.model_usage_weights for select to authenticated using (true);
drop policy if exists model_usage_weights_admin on public.model_usage_weights;
create policy model_usage_weights_admin on public.model_usage_weights
  for all to authenticated using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

insert into public.model_usage_weights (model_id, per_1k_input, per_1k_output, per_image, per_audio_minute, per_1k_characters, per_video_second, minimum)
select null, 1, 4, 20, 5, 2, 10, 1
 where not exists (select 1 from public.model_usage_weights where model_id is null);

create or replace function public.guard_default_weights()
returns trigger language plpgsql set search_path = '' as $$
begin
  if old.model_id is null and pg_trigger_depth() = 1 then
    raise exception 'The default weights can''t be removed.' using errcode = '23514', hint = 'default_weights_required';
  end if;
  return old;
end $$;
drop trigger if exists model_usage_weights_guard on public.model_usage_weights;
create trigger model_usage_weights_guard before delete on public.model_usage_weights
  for each row execute function public.guard_default_weights();

-- What a request costs, from the model's weights (or the default ones). Chat
-- output tokens a provider didn't report are counted from the characters
-- returned (four to a token).
create or replace function public.credits_for(p_model uuid, p_kind text, p_q jsonb)
returns integer language plpgsql stable set search_path = '' as $$
declare
  w public.model_usage_weights;
  n_in numeric := greatest(coalesce((p_q ->> 'inputTokens')::numeric, 0), 0);
  n_out numeric := greatest(coalesce((p_q ->> 'outputTokens')::numeric, ceil(coalesce((p_q ->> 'characters')::numeric, 0) / 4)), 0);
  v numeric;
begin
  select * into w from public.model_usage_weights where model_id = p_model;
  if not found then
    select * into w from public.model_usage_weights where model_id is null;
  end if;
  if not found then
    return 1;
  end if;
  v := case
    when p_kind in ('chat', 'video_understanding') then n_in / 1000 * w.per_1k_input + n_out / 1000 * w.per_1k_output
    when p_kind in ('image_generation', 'image_edit') then greatest(coalesce((p_q ->> 'images')::numeric, 0), 0) * w.per_image
    when p_kind = 'transcription' then greatest(coalesce((p_q ->> 'audioMs')::numeric, 0), 0) / 60000 * w.per_audio_minute
    when p_kind = 'speech' then greatest(coalesce((p_q ->> 'characters')::numeric, 0), 0) / 1000 * w.per_1k_characters
    when p_kind = 'video_generation' then greatest(coalesce((p_q ->> 'videoMs')::numeric, 0), 0) / 1000 * w.per_video_second
    else 0 end;
  return least(greatest(w.minimum, ceil(v)), 1000000000)::integer;
end $$;
revoke execute on function public.credits_for(uuid, text, jsonb) from public, anon, authenticated;
grant execute on function public.credits_for(uuid, text, jsonb) to service_role;

-- ─────────────────────────── Windows and periods ───────────────────────────
create table if not exists public.usage_sessions (
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  window_started_at timestamptz,
  window_ends_at timestamptz,
  -- Credits charged in the window, and credits held by requests still running.
  used integer not null default 0 check (used >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  updated_at timestamptz not null default now(),
  primary key (workspace_id, user_id),
  check ((window_started_at is null) = (window_ends_at is null))
);
alter table public.usage_sessions enable row level security;
drop policy if exists usage_sessions_read on public.usage_sessions;
create policy usage_sessions_read on public.usage_sessions for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_platform_admin()));

create table if not exists public.usage_periods (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  period_start timestamptz not null,
  period_end timestamptz not null,
  used integer not null default 0 check (used >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, period_start),
  check (period_end > period_start)
);
alter table public.usage_periods enable row level security;
drop policy if exists usage_periods_read on public.usage_periods;
create policy usage_periods_read on public.usage_periods for select to authenticated
  using ((select public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])) or (select public.is_platform_admin()));

-- The workspace's current billing period: its paid subscription's period, or the calendar month (UTC).
create or replace function public.workspace_period(p_workspace uuid, out period_start timestamptz, out period_end timestamptz)
language plpgsql stable security definer set search_path = '' as $$
begin
  select s.current_period_start, s.current_period_end into period_start, period_end
    from public.workspace_subscriptions s
   where s.workspace_id = p_workspace and s.source = 'payment'
     and s.status in ('trialing', 'active', 'past_due')
     and s.current_period_start <= now() and s.current_period_end > now()
   order by s.created_at desc limit 1;
  if period_start is null then
    period_start := date_trunc('month', now() at time zone 'utc') at time zone 'utc';
    period_end := (date_trunc('month', now() at time zone 'utc') + interval '1 month') at time zone 'utc';
  end if;
end $$;
revoke execute on function public.workspace_period(uuid) from public, anon, authenticated;
grant execute on function public.workspace_period(uuid) to service_role;

-- ─────────────────────────── Purchased credits ───────────────────────────
create table if not exists public.credit_lots (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- 'admin_grant': added by a platform administrator; 'purchase': bought (stage B5).
  source text not null check (source in ('admin_grant', 'purchase')),
  quantity integer not null check (quantity between 1 and 1000000000),
  remaining integer not null check (remaining >= 0),
  reserved integer not null default 0 check (reserved >= 0),
  expires_at timestamptz,
  note text not null default '' check (char_length(note) <= 300),
  -- The purchase it came from, once payments exist; one lot per purchase.
  reference text unique check (char_length(reference) <= 200),
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  check (remaining <= quantity),
  check (reserved <= remaining)
);
create index if not exists credit_lots_ws_idx on public.credit_lots (workspace_id, expires_at) where remaining > 0;
alter table public.credit_lots enable row level security;
drop policy if exists credit_lots_read on public.credit_lots;
create policy credit_lots_read on public.credit_lots for select to authenticated
  using ((select public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])) or (select public.is_platform_admin()));

create table if not exists public.credit_transactions (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  lot_id uuid not null references public.credit_lots (id) on delete cascade,
  kind text not null check (kind in ('grant', 'purchase', 'consume', 'expire', 'adjust', 'refund')),
  amount integer not null check (amount <> 0),
  reservation_id uuid,
  actor_id uuid,
  note text not null default '' check (char_length(note) <= 300),
  created_at timestamptz not null default now()
);
create index if not exists credit_transactions_ws_idx on public.credit_transactions (workspace_id, created_at desc);
alter table public.credit_transactions enable row level security;
drop policy if exists credit_transactions_read on public.credit_transactions;
create policy credit_transactions_read on public.credit_transactions for select to authenticated
  using ((select public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])) or (select public.is_platform_admin()));

-- ─────────────────────────── Holds and the ledger ───────────────────────────
create table if not exists public.usage_reservations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  model_id uuid references public.ai_models (id) on delete set null,
  kind text not null check (char_length(kind) <= 40),
  -- One hold per request: a retried reserve returns the same one.
  request_id text not null unique check (char_length(request_id) <= 100),
  estimate jsonb not null default '{}',
  estimate_credits integer not null check (estimate_credits >= 0),
  held_included integer not null default 0 check (held_included >= 0),
  held_purchased integer not null default 0 check (held_purchased >= 0),
  -- The part of the hold that counts against the hourly window.
  counts_hourly integer not null default 0 check (counts_hourly >= 0),
  consumption_order text[] not null,
  purchased_past_hourly boolean not null,
  window_started_at timestamptz not null,
  period_id uuid not null references public.usage_periods (id) on delete cascade,
  status text not null default 'held' check (status in ('held', 'settled', 'released')),
  charged integer check (charged >= 0),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists usage_reservations_held_idx on public.usage_reservations (expires_at) where status = 'held';
create index if not exists usage_reservations_user_idx on public.usage_reservations (workspace_id, user_id) where status = 'held';
alter table public.usage_reservations enable row level security;
drop policy if exists usage_reservations_read on public.usage_reservations;
create policy usage_reservations_read on public.usage_reservations for select to authenticated using ((select public.is_platform_admin()));

create table if not exists public.usage_reservation_lots (
  reservation_id uuid not null references public.usage_reservations (id) on delete cascade,
  lot_id uuid not null references public.credit_lots (id) on delete cascade,
  amount integer not null check (amount > 0),
  primary key (reservation_id, lot_id)
);
alter table public.usage_reservation_lots enable row level security;
drop policy if exists usage_reservation_lots_read on public.usage_reservation_lots;
create policy usage_reservation_lots_read on public.usage_reservation_lots for select to authenticated using ((select public.is_platform_admin()));

create table if not exists public.usage_ledger (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  -- Kept as plain IDs so the record outlives the person or model.
  user_id uuid not null,
  model_id uuid,
  reservation_id uuid not null unique,
  request_id text not null,
  kind text not null,
  quantities jsonb not null default '{}',
  -- What the request cost, what was charged from each source, and any part
  -- that couldn't be charged because nothing was left (DAZUVO absorbs it).
  credits integer not null check (credits >= 0),
  from_included integer not null check (from_included >= 0),
  from_purchased integer not null check (from_purchased >= 0),
  uncharged integer not null check (uncharged >= 0),
  created_at timestamptz not null default now(),
  check (from_included + from_purchased + uncharged = credits)
);
create index if not exists usage_ledger_ws_idx on public.usage_ledger (workspace_id, created_at desc);
alter table public.usage_ledger enable row level security;
drop policy if exists usage_ledger_read on public.usage_ledger;
create policy usage_ledger_read on public.usage_ledger for select to authenticated
  using ((select public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[])) or (select public.is_platform_admin()));

-- Financial records are never changed or removed, not even by administrators
-- or the server. Only deleting the whole workspace (a cascade) removes them.
create or replace function public.forbid_change()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'DELETE' and pg_trigger_depth() > 1 then
    return old;
  end if;
  raise exception '% is append-only', tg_table_name using errcode = '42501';
end $$;
drop trigger if exists usage_ledger_append_only on public.usage_ledger;
create trigger usage_ledger_append_only before update or delete on public.usage_ledger
  for each row execute function public.forbid_change();
drop trigger if exists credit_transactions_append_only on public.credit_transactions;
create trigger credit_transactions_append_only before update or delete on public.credit_transactions
  for each row execute function public.forbid_change();

alter table public.ai_jobs add column if not exists reservation_id uuid;

-- ─────────────────────────── The engine ───────────────────────────
-- How `need` credits split between the sources, in the plan's order. Purchased
-- credits count against the hourly window unless the plan lets them go past it.
create or replace function public.allocate_credits(
  p_need integer, p_hourly_left integer, p_monthly_left integer, p_lots_free integer, p_past_hourly boolean, p_order text[],
  out inc integer, out lot integer)
language plpgsql immutable set search_path = '' as $$
declare
  src text;
  need integer := greatest(p_need, 0);
  h integer := greatest(p_hourly_left, 0);
begin
  inc := 0;
  lot := 0;
  foreach src in array p_order loop
    exit when need <= 0;
    if src = 'included' then
      inc := greatest(least(need, h, greatest(p_monthly_left, 0)), 0);
      need := need - inc;
      h := h - inc;
    elsif src = 'purchased' then
      lot := greatest(least(need, greatest(p_lots_free, 0), case when p_past_hourly then need else h end), 0);
      need := need - lot;
      if not p_past_hourly then h := h - lot; end if;
    end if;
  end loop;
end $$;
revoke execute on function public.allocate_credits(integer, integer, integer, integer, boolean, text[]) from public, anon, authenticated;

-- Gives a hold back. Does nothing to a hold that has already ended.
create or replace function public.release_credits(p_reservation uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  r public.usage_reservations;
  l record;
begin
  select * into r from public.usage_reservations where id = p_reservation;
  if not found or r.status <> 'held' then
    return false;
  end if;
  perform 1 from public.usage_sessions where workspace_id = r.workspace_id and user_id = r.user_id for update;
  perform 1 from public.usage_periods where id = r.period_id for update;
  select * into r from public.usage_reservations where id = p_reservation for update;
  if r.status <> 'held' then
    return false;
  end if;
  update public.usage_sessions set reserved = greatest(reserved - r.counts_hourly, 0), updated_at = now()
   where workspace_id = r.workspace_id and user_id = r.user_id;
  update public.usage_periods set reserved = greatest(reserved - r.held_included, 0), updated_at = now() where id = r.period_id;
  for l in select rl.lot_id, rl.amount from public.usage_reservation_lots rl join public.credit_lots c on c.id = rl.lot_id
            where rl.reservation_id = r.id order by rl.lot_id for update of c loop
    update public.credit_lots set reserved = greatest(reserved - l.amount, 0) where id = l.lot_id;
  end loop;
  update public.usage_reservations set status = 'released', finished_at = now() where id = r.id;
  return true;
end $$;
revoke execute on function public.release_credits(uuid) from public, anon, authenticated;
grant execute on function public.release_credits(uuid) to service_role;

-- Holds the credits a request is expected to cost, or says why it can't run:
--   {"ok": true, "reservation_id": …, "credits": n, "from_included": a, "from_purchased": b}
--   {"ok": false, "reason": "hourly" | "monthly" | "too_large" | "no_policy", "credits": n, "resets_at": …, …}
-- The hourly window starts with the first request it accepts and lasts 60 minutes.
-- With p_dry_run nothing is held or started: it only answers whether the request would be accepted.
create or replace function public.reserve_credits(
  p_workspace uuid, p_user uuid, p_model uuid, p_kind text, p_estimate jsonb, p_request_id text,
  p_ttl_seconds integer default 900, p_dry_run boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  pol public.usage_policies;
  s public.usage_sessions;
  per public.usage_periods;
  existing public.usage_reservations;
  v_credits integer;
  v_start timestamptz;
  v_end timestamptz;
  v_win_start timestamptz;
  v_win_end timestamptz;
  v_win_used integer;
  hourly_left integer;
  monthly_left integer;
  lots_free integer;
  a record;
  b record;
  v_counted integer;
  v_left integer;
  v_amt integer;
  v_id uuid;
  l record;
begin
  if p_user is null or p_workspace is null then
    raise exception 'workspace and user are required' using errcode = '22004';
  end if;
  if not p_dry_run then
    select * into existing from public.usage_reservations where request_id = p_request_id;
    if found then
      return jsonb_build_object('ok', existing.status <> 'released', 'reservation_id', existing.id, 'credits', existing.estimate_credits,
                                'from_included', existing.held_included, 'from_purchased', existing.held_purchased, 'replayed', true);
    end if;
  end if;

  select * into pol from public.usage_policies where plan_id = public.workspace_plan_id(p_workspace);
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'no_policy');
  end if;
  v_credits := public.credits_for(p_model, p_kind, p_estimate);
  select wp.period_start, wp.period_end into v_start, v_end from public.workspace_period(p_workspace) wp;

  -- This person's window first: their own expired holds go back before anything is counted.
  insert into public.usage_sessions (workspace_id, user_id) values (p_workspace, p_user) on conflict do nothing;
  select * into s from public.usage_sessions where workspace_id = p_workspace and user_id = p_user for update;
  if not p_dry_run then
    for l in select id from public.usage_reservations
              where workspace_id = p_workspace and user_id = p_user and status = 'held' and expires_at < now() loop
      perform public.release_credits(l.id);
    end loop;
    select * into s from public.usage_sessions where workspace_id = p_workspace and user_id = p_user;
  end if;
  -- Then the workspace's period, then its lots.
  insert into public.usage_periods (workspace_id, period_start, period_end) values (p_workspace, v_start, v_end)
  on conflict (workspace_id, period_start) do nothing;
  select * into per from public.usage_periods where workspace_id = p_workspace and period_start = v_start for update;
  select coalesce(sum(x.free), 0)::integer into lots_free from (
    select c.remaining - c.reserved as free from public.credit_lots c
     where c.workspace_id = p_workspace and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
     for update) x;

  if s.window_ends_at is null or s.window_ends_at <= now() then
    v_win_start := now();
    v_win_end := now() + interval '60 minutes';
    v_win_used := 0;
  else
    v_win_start := s.window_started_at;
    v_win_end := s.window_ends_at;
    v_win_used := s.used;
  end if;
  hourly_left := greatest(pol.hourly_credits - v_win_used - s.reserved, 0);
  monthly_left := greatest(pol.monthly_credits - per.used - per.reserved, 0);

  select * into a from public.allocate_credits(v_credits, hourly_left, monthly_left, lots_free, pol.purchased_past_hourly, pol.consumption_order);
  if a.inc + a.lot < v_credits then
    -- Would it fit if the hour weren't the limit?
    select * into b from public.allocate_credits(v_credits, 2147483647, monthly_left, lots_free, pol.purchased_past_hourly, pol.consumption_order);
    return jsonb_build_object(
      'ok', false,
      'reason', case
        when b.inc + b.lot < v_credits then 'monthly'
        when v_credits > pol.hourly_credits and not (pol.purchased_past_hourly and lots_free >= v_credits) then 'too_large'
        else 'hourly' end,
      'credits', v_credits,
      'resets_at', case when b.inc + b.lot < v_credits then v_end else s.window_ends_at end,
      'hourly_resets_at', case when s.window_ends_at > now() then s.window_ends_at end,
      'period_end', v_end,
      'hourly_left', hourly_left,
      'monthly_left', monthly_left,
      'purchased_left', lots_free);
  end if;
  if p_dry_run then
    return jsonb_build_object('ok', true, 'credits', v_credits, 'from_included', a.inc, 'from_purchased', a.lot, 'dry_run', true);
  end if;

  v_counted := a.inc + case when pol.purchased_past_hourly then 0 else a.lot end;
  update public.usage_sessions
     set window_started_at = v_win_start, window_ends_at = v_win_end, used = v_win_used, reserved = reserved + v_counted, updated_at = now()
   where workspace_id = p_workspace and user_id = p_user;
  update public.usage_periods set reserved = reserved + a.inc, updated_at = now() where id = per.id;
  insert into public.usage_reservations (workspace_id, user_id, model_id, kind, request_id, estimate, estimate_credits, held_included,
                                         held_purchased, counts_hourly, consumption_order, purchased_past_hourly, window_started_at,
                                         period_id, expires_at)
  values (p_workspace, p_user, p_model, p_kind, p_request_id, coalesce(p_estimate, '{}'), v_credits, a.inc, a.lot, v_counted,
          pol.consumption_order, pol.purchased_past_hourly, v_win_start, per.id,
          now() + make_interval(secs => least(greatest(coalesce(p_ttl_seconds, 900), 60), 86400)))
  returning id into v_id;
  -- Purchased credits that expire soonest are used first.
  v_left := a.lot;
  for l in select c.id, c.remaining - c.reserved as free from public.credit_lots c
            where c.workspace_id = p_workspace and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
            order by c.expires_at nulls last, c.created_at loop
    exit when v_left <= 0;
    v_amt := least(l.free, v_left);
    update public.credit_lots set reserved = reserved + v_amt where id = l.id;
    insert into public.usage_reservation_lots (reservation_id, lot_id, amount) values (v_id, l.id, v_amt);
    v_left := v_left - v_amt;
  end loop;
  return jsonb_build_object('ok', true, 'reservation_id', v_id, 'credits', v_credits, 'from_included', a.inc, 'from_purchased', a.lot);
end $$;
revoke execute on function public.reserve_credits(uuid, uuid, uuid, text, jsonb, text, integer, boolean) from public, anon, authenticated;
grant execute on function public.reserve_credits(uuid, uuid, uuid, text, jsonb, text, integer, boolean) to service_role;

-- Charges a finished request what it actually used, from its hold, and releases
-- the rest. If it used more than was held, the difference comes from whatever
-- is still free; any part that can't be charged is recorded as uncharged rather
-- than taking a balance below zero. Settling twice charges once.
create or replace function public.settle_credits(p_reservation uuid, p_quantities jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.usage_reservations;
  s public.usage_sessions;
  per public.usage_periods;
  pol public.usage_policies;
  v_actual integer;
  v_hold integer;
  v_rem integer;
  c_inc integer := 0;
  c_lot integer := 0;
  src text;
  x_inc integer := 0;
  x_lot integer := 0;
  v_extra integer;
  hourly_left integer;
  monthly_left integer;
  lots_free integer;
  a record;
  l record;
  v_amt integer;
  v_win_active boolean;
  v_q jsonb;
begin
  select * into r from public.usage_reservations where id = p_reservation;
  if not found then
    return jsonb_build_object('ok', false, 'reason', 'not_found');
  end if;
  if r.status = 'settled' then
    return jsonb_build_object('ok', true, 'charged', r.charged, 'replayed', true);
  end if;
  -- Input a provider didn't report (tokens read, audio length) is taken from the estimate.
  v_q := coalesce(p_quantities, '{}');
  if not v_q ? 'inputTokens' and r.estimate ? 'inputTokens' then v_q := v_q || jsonb_build_object('inputTokens', r.estimate -> 'inputTokens'); end if;
  if not v_q ? 'audioMs' and r.estimate ? 'audioMs' then v_q := v_q || jsonb_build_object('audioMs', r.estimate -> 'audioMs'); end if;
  v_actual := public.credits_for(r.model_id, r.kind, v_q);

  select * into s from public.usage_sessions where workspace_id = r.workspace_id and user_id = r.user_id for update;
  select * into per from public.usage_periods where id = r.period_id for update;
  select * into r from public.usage_reservations where id = p_reservation for update;
  if r.status = 'settled' then
    return jsonb_build_object('ok', true, 'charged', r.charged, 'replayed', true);
  end if;

  -- From the hold, in the order it was taken.
  v_hold := case when r.status = 'held' then r.held_included + r.held_purchased else 0 end;
  v_rem := least(v_actual, v_hold);
  if r.status = 'held' then
    foreach src in array r.consumption_order loop
      if src = 'included' then
        c_inc := least(v_rem, r.held_included);
        v_rem := v_rem - c_inc;
      elsif src = 'purchased' then
        c_lot := least(v_rem, r.held_purchased);
        v_rem := v_rem - c_lot;
      end if;
    end loop;
    update public.usage_sessions
       set reserved = greatest(reserved - r.counts_hourly, 0),
           used = used + case when window_started_at = r.window_started_at
                              then c_inc + case when r.purchased_past_hourly then 0 else c_lot end else 0 end,
           updated_at = now()
     where workspace_id = r.workspace_id and user_id = r.user_id;
    update public.usage_periods set reserved = greatest(reserved - r.held_included, 0), used = used + c_inc, updated_at = now() where id = r.period_id;
    v_rem := c_lot;
    for l in select rl.lot_id, rl.amount from public.usage_reservation_lots rl join public.credit_lots c on c.id = rl.lot_id
              where rl.reservation_id = r.id order by c.expires_at nulls last, c.created_at for update of c loop
      v_amt := least(v_rem, l.amount);
      update public.credit_lots set reserved = greatest(reserved - l.amount, 0), remaining = remaining - v_amt where id = l.lot_id;
      if v_amt > 0 then
        insert into public.credit_transactions (workspace_id, lot_id, kind, amount, reservation_id)
        values (r.workspace_id, l.lot_id, 'consume', -v_amt, r.id);
      end if;
      v_rem := v_rem - v_amt;
    end loop;
  end if;

  -- More than was held: whatever is free now.
  v_extra := v_actual - c_inc - c_lot;
  if v_extra > 0 then
    select * into s from public.usage_sessions where workspace_id = r.workspace_id and user_id = r.user_id;
    select * into per from public.usage_periods where id = r.period_id;
    select * into pol from public.usage_policies where plan_id = public.workspace_plan_id(r.workspace_id);
    v_win_active := s.window_ends_at is not null and s.window_ends_at > now();
    hourly_left := case when v_win_active then greatest(coalesce(pol.hourly_credits, 0) - s.used - s.reserved, 0)
                        else coalesce(pol.hourly_credits, 0) end;
    monthly_left := case when per.period_end > now() then greatest(coalesce(pol.monthly_credits, 0) - per.used - per.reserved, 0) else 0 end;
    select coalesce(sum(y.free), 0)::integer into lots_free from (
      select c.remaining - c.reserved as free from public.credit_lots c
       where c.workspace_id = r.workspace_id and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
       for update) y;
    select * into a from public.allocate_credits(v_extra, hourly_left, monthly_left, lots_free,
                                                 coalesce(pol.purchased_past_hourly, false), coalesce(pol.consumption_order, r.consumption_order));
    x_inc := a.inc;
    x_lot := a.lot;
    if v_win_active then
      update public.usage_sessions set used = used + x_inc + case when coalesce(pol.purchased_past_hourly, false) then 0 else x_lot end, updated_at = now()
       where workspace_id = r.workspace_id and user_id = r.user_id;
    end if;
    update public.usage_periods set used = used + x_inc, updated_at = now() where id = r.period_id;
    v_rem := x_lot;
    for l in select c.id, c.remaining - c.reserved as free from public.credit_lots c
              where c.workspace_id = r.workspace_id and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
              order by c.expires_at nulls last, c.created_at loop
      exit when v_rem <= 0;
      v_amt := least(l.free, v_rem);
      update public.credit_lots set remaining = remaining - v_amt where id = l.id;
      insert into public.credit_transactions (workspace_id, lot_id, kind, amount, reservation_id) values (r.workspace_id, l.id, 'consume', -v_amt, r.id);
      v_rem := v_rem - v_amt;
    end loop;
  end if;

  insert into public.usage_ledger (workspace_id, user_id, model_id, reservation_id, request_id, kind, quantities, credits,
                                   from_included, from_purchased, uncharged)
  values (r.workspace_id, r.user_id, r.model_id, r.id, r.request_id, r.kind, v_q, v_actual,
          c_inc + x_inc, c_lot + x_lot, v_actual - c_inc - x_inc - c_lot - x_lot);
  update public.usage_reservations set status = 'settled', charged = c_inc + x_inc + c_lot + x_lot, finished_at = now() where id = r.id;
  return jsonb_build_object('ok', true, 'charged', c_inc + x_inc + c_lot + x_lot, 'credits', v_actual,
                            'uncharged', v_actual - c_inc - x_inc - c_lot - x_lot);
end $$;
revoke execute on function public.settle_credits(uuid, jsonb) from public, anon, authenticated;
grant execute on function public.settle_credits(uuid, jsonb) to service_role;

-- Purchased credits past their expiry are written off (what isn't held by a running request).
create or replace function public.expire_credit_lots()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  l record;
  n integer := 0;
begin
  for l in select id, workspace_id, remaining - reserved as gone from public.credit_lots
            where expires_at <= now() and remaining > reserved for update skip locked loop
    update public.credit_lots set remaining = reserved where id = l.id;
    insert into public.credit_transactions (workspace_id, lot_id, kind, amount, note) values (l.workspace_id, l.id, 'expire', -l.gone, 'Expired');
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.expire_credit_lots() from public, anon, authenticated;
grant execute on function public.expire_credit_lots() to service_role;

-- ─────────────────────────── What people see ───────────────────────────
-- A workspace's allowances as they stand: the caller's own hourly window, the
-- workspace's month and its purchased credits. For members, platform admins
-- and the server (which names the person).
create or replace function public.workspace_usage(p_workspace uuid, p_user uuid default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_user uuid;
  pol public.usage_policies;
  s public.usage_sessions;
  per public.usage_periods;
  v_start timestamptz;
  v_end timestamptz;
  v_active boolean;
begin
  if coalesce(auth.role(), '') = 'service_role' then
    v_user := p_user;
  elsif public.is_workspace_member(p_workspace) or public.is_platform_admin() then
    v_user := auth.uid();
  else
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select * into pol from public.usage_policies where plan_id = public.workspace_plan_id(p_workspace);
  select wp.period_start, wp.period_end into v_start, v_end from public.workspace_period(p_workspace) wp;
  select * into per from public.usage_periods where workspace_id = p_workspace and period_start = v_start;
  select * into s from public.usage_sessions where workspace_id = p_workspace and user_id = v_user;
  v_active := s.window_ends_at is not null and s.window_ends_at > now();
  return jsonb_build_object(
    'hourly', jsonb_build_object(
      'allowance', pol.hourly_credits,
      'used', case when v_active then s.used + s.reserved else coalesce(s.reserved, 0) end,
      'started_at', case when v_active then s.window_started_at end,
      'resets_at', case when v_active then s.window_ends_at end),
    'monthly', jsonb_build_object(
      'allowance', pol.monthly_credits,
      'used', coalesce(per.used, 0) + coalesce(per.reserved, 0),
      'period_start', v_start,
      'period_end', v_end),
    'purchased', jsonb_build_object(
      'balance', (select coalesce(sum(c.remaining - c.reserved), 0) from public.credit_lots c
                   where c.workspace_id = p_workspace and (c.expires_at is null or c.expires_at > now())),
      'next_expiry', (select min(c.expires_at) from public.credit_lots c
                       where c.workspace_id = p_workspace and c.remaining > c.reserved and c.expires_at > now()),
      'past_hourly', pol.purchased_past_hourly),
    'now', now());
end $$;
revoke execute on function public.workspace_usage(uuid, uuid) from public, anon;
grant execute on function public.workspace_usage(uuid, uuid) to authenticated, service_role;

-- ─────────────────────────── Administrator adjustments ───────────────────────────
-- Adds credits to a workspace (a new lot), or removes unspent ones (soonest to
-- expire first). Platform admins only; always with a reason, always audited.
create or replace function public.adjust_credits(p_workspace uuid, p_amount integer, p_expires_at timestamptz, p_note text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_lot uuid;
  v_free integer;
  v_left integer;
  v_amt integer;
  l record;
begin
  if not public.is_platform_admin() then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if p_amount is null or p_amount = 0 or abs(p_amount) > 1000000000 then
    raise exception 'Enter a number of credits other than zero.' using errcode = '22023';
  end if;
  if coalesce(trim(p_note), '') = '' or char_length(p_note) > 300 then
    raise exception 'Give a reason (up to 300 characters).' using errcode = '22023';
  end if;
  if not exists (select 1 from public.workspaces where id = p_workspace) then
    raise exception 'workspace not found' using errcode = 'P0002';
  end if;
  if p_amount > 0 then
    if p_expires_at is not null and p_expires_at <= now() then
      raise exception 'Choose an expiry in the future, or none.' using errcode = '22023';
    end if;
    insert into public.credit_lots (workspace_id, source, quantity, remaining, expires_at, note, created_by)
    values (p_workspace, 'admin_grant', p_amount, p_amount, p_expires_at, trim(p_note), auth.uid())
    returning id into v_lot;
    insert into public.credit_transactions (workspace_id, lot_id, kind, amount, actor_id, note)
    values (p_workspace, v_lot, 'grant', p_amount, auth.uid(), trim(p_note));
  else
    select coalesce(sum(x.free), 0)::integer into v_free from (
      select c.remaining - c.reserved as free from public.credit_lots c
       where c.workspace_id = p_workspace and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
       for update) x;
    if v_free < -p_amount then
      raise exception 'This workspace has only % unspent credits to remove.', v_free using errcode = '22023';
    end if;
    v_left := -p_amount;
    for l in select c.id, c.remaining - c.reserved as free from public.credit_lots c
              where c.workspace_id = p_workspace and c.remaining > c.reserved and (c.expires_at is null or c.expires_at > now())
              order by c.expires_at nulls last, c.created_at loop
      exit when v_left <= 0;
      v_amt := least(l.free, v_left);
      update public.credit_lots set remaining = remaining - v_amt where id = l.id;
      insert into public.credit_transactions (workspace_id, lot_id, kind, amount, actor_id, note)
      values (p_workspace, l.id, 'adjust', -v_amt, auth.uid(), trim(p_note));
      v_left := v_left - v_amt;
      v_lot := l.id;
    end loop;
  end if;
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'workspace', p_workspace, case when p_amount > 0 then 'credits.added' else 'credits.removed' end, 'credit_lot',
          v_lot::text, jsonb_build_object('amount', p_amount, 'expires_at', p_expires_at, 'note', trim(p_note)));
  return v_lot;
end $$;
revoke execute on function public.adjust_credits(uuid, integer, timestamptz, text) from public, anon;
grant execute on function public.adjust_credits(uuid, integer, timestamptz, text) to authenticated;

-- ─────────────────────────── Audit ───────────────────────────
create or replace function public.audit_usage_config()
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
    tg_argv[0],
    left(coalesce(r ->> 'id', r ->> 'plan_id'), 80),
    r - 'updated_at' - 'updated_by' - 'id'
  );
  return null;
end $$;
revoke execute on function public.audit_usage_config() from public, anon, authenticated;
drop trigger if exists usage_policies_audit on public.usage_policies;
create trigger usage_policies_audit after insert or update or delete on public.usage_policies
  for each row execute function public.audit_usage_config('usage_policy');
drop trigger if exists model_usage_weights_audit on public.model_usage_weights;
create trigger model_usage_weights_audit after insert or update or delete on public.model_usage_weights
  for each row execute function public.audit_usage_config('usage_weight');

-- To reverse:
--   alter table public.ai_jobs drop column reservation_id;
--   drop function public.reserve_credits(uuid, uuid, uuid, text, jsonb, text, integer, boolean), public.settle_credits(uuid, jsonb),
--                 public.release_credits(uuid), public.allocate_credits(integer, integer, integer, integer, boolean, text[]),
--                 public.workspace_usage(uuid, uuid), public.workspace_period(uuid), public.adjust_credits(uuid, integer, timestamptz, text),
--                 public.expire_credit_lots(), public.credits_for(uuid, text, jsonb);
--   drop table public.usage_ledger, public.usage_reservation_lots, public.usage_reservations, public.credit_transactions,
--              public.credit_lots, public.usage_periods, public.usage_sessions, public.model_usage_weights, public.usage_policies;
--   drop trigger subscription_plans_policy on public.subscription_plans;
--   drop function public.plan_default_policy(), public.forbid_change(), public.guard_default_weights(), public.audit_usage_config();
