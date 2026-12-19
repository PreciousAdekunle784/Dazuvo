-- Billing stage B1: plans, entitlements and subscriptions.
begin;
create extension if not exists pgtap with schema extensions;
select plan(26);

create function pg_temp.new_user(p_email text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x',
          jsonb_build_object('full_name', split_part(p_email, '@', 1)), '{}'::jsonb, now(), now(), now());
  return v;
end $$;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.reset_role() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon, service_role;

update registration_settings set mode = 'open';
insert into ids values ('root', pg_temp.new_user('root@p.test')), ('own', pg_temp.new_user('own@p.test')), ('mem', pg_temp.new_user('mem@p.test')), ('out', pg_temp.new_user('out@p.test'));
update profiles set platform_role = 'admin' where id = (select v from ids where k = 'root');
select pg_temp.act_as((select v from ids where k = 'own'));
insert into ids values ('ws', create_workspace('Plan Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
insert into ids values ('free', (select id from subscription_plans where key = 'free')), ('paid', (select id from subscription_plans where key = 'paid'));
-- Two models: one on every plan, one restricted to the paid plan below.
insert into ai_models (provider, model_id, slug, display_name, category) values ('test', 'p-basic', 'p-basic', 'P Basic', 'fast');
insert into ai_models (provider, model_id, slug, display_name, category) values ('test', 'p-pro', 'p-pro', 'P Pro', 'reasoning');
insert into ids values ('basic', (select id from ai_models where slug = 'p-basic')), ('pro', (select id from ai_models where slug = 'p-pro'));

-- ── Plans ─────────────────────────────────────────────────────────────
select is((select count(*)::int from subscription_plans where is_default), 1, 'there is exactly one default plan');
select is((select tier from subscription_plans where is_default), 'free', 'and it is free');
select throws_ok($$ insert into subscription_plans (key, name, tier, is_default) values ('x2', 'X', 'free', true) $$, '23505', null, 'a second default is refused');
select throws_ok($$ insert into subscription_plans (key, name, tier, price_amount, currency, billing_interval) values ('x3', 'X', 'free', 10, 'USD', 'month') $$, '23514', null, 'a free plan has no price');
select throws_ok($$ insert into subscription_plans (key, name, tier, price_amount) values ('x4', 'X', 'paid', 10) $$, '23514', null, 'a price needs its currency and interval');
select throws_ok($$ delete from subscription_plans where is_default $$, '23514', 'default_plan_required', 'the default plan can''t be removed');
select ok(exists (select 1 from plan_model_entitlements where model_id = (select v from ids where k = 'pro') and plan_id = (select v from ids where k = 'free')),
  'a new model is on every plan until an administrator restricts it');

select pg_temp.act_as((select v from ids where k = 'own'));
select lives_ok($$ update subscription_plans set price_amount = 1, currency = 'USD', billing_interval = 'month' where key = 'paid' $$, 'people can try to change a plan');
select pg_temp.reset_role();
select is((select price_amount from subscription_plans where key = 'paid'), null, 'but nothing changes');
select pg_temp.act_as((select v from ids where k = 'own'));
select throws_ok($$ insert into plan_model_entitlements (plan_id, model_id) values ((select v from ids where k = 'free'), (select v from ids where k = 'pro')) $$, '42501', null, 'nor what a plan includes');
select throws_ok(
  $$ insert into workspace_subscriptions (workspace_id, plan_id, status, source) values ((select v from ids where k = 'ws'), (select v from ids where k = 'paid'), 'active', 'admin_grant') $$,
  '42501', null, 'nor give themselves a plan');

select pg_temp.act_as((select v from ids where k = 'root'));
delete from plan_model_entitlements where plan_id = (select v from ids where k = 'free') and model_id = (select v from ids where k = 'pro');
select ok(exists (select 1 from audit_logs where action = 'plan_model.deleted' and actor_id = (select v from ids where k = 'root') and metadata ->> 'model' = (select v from ids where k = 'pro')::text),
  'restricting a plan is in the audit log');
update subscription_plans set price_amount = 5000, currency = 'NGN', billing_interval = 'month' where key = 'paid';
select ok(exists (select 1 from audit_logs where action = 'subscription_plan.updated' and metadata ->> 'currency' = 'NGN'), 'so is setting a price');
select pg_temp.reset_role();

-- ── What a workspace may use ──────────────────────────────────────────
select is(workspace_plan_id((select v from ids where k = 'ws')), (select v from ids where k = 'free'), 'without a subscription a workspace is on the default plan');
select pg_temp.act_as((select v from ids where k = 'mem'));
select ok(not (workspace_entitlements((select v from ids where k = 'ws')) -> 'models') ? (select v from ids where k = 'pro')::text, 'the free plan no longer includes the restricted model');
select ok((workspace_entitlements((select v from ids where k = 'ws')) -> 'models') ? (select v from ids where k = 'basic')::text, 'but keeps the others');
select ok(not (workspace_entitlements((select v from ids where k = 'ws')) -> 'features') ? 'market_research', 'planned capabilities are never reported as included');
select pg_temp.act_as((select v from ids where k = 'out'));
select throws_ok($$ select workspace_entitlements((select v from ids where k = 'ws')) $$, '42501', null, 'other people can''t read a workspace''s entitlements');
select throws_ok($$ select workspace_plan_id((select v from ids where k = 'ws')) $$, '42501', null, 'nor call the plan lookup');

-- An administrator's grant puts the workspace on the paid plan.
select pg_temp.act_as((select v from ids where k = 'root'));
insert into workspace_subscriptions (workspace_id, plan_id, status, source, notes) values ((select v from ids where k = 'ws'), (select v from ids where k = 'paid'), 'active', 'admin_grant', 'pilot');
select pg_temp.reset_role();
select is(workspace_plan_id((select v from ids where k = 'ws')), (select v from ids where k = 'paid'), 'a granted plan applies');
select ok(exists (select 1 from audit_logs where action = 'workspace_subscription.created' and scope = 'workspace' and workspace_id = (select v from ids where k = 'ws')),
  'and is recorded in the workspace''s audit log');
select throws_ok(
  $$ insert into workspace_subscriptions (workspace_id, plan_id, status, source) values ((select v from ids where k = 'ws'), (select v from ids where k = 'paid'), 'active', 'admin_grant') $$,
  '23505', null, 'one subscription in progress per workspace');

-- Periods and payment states.
update workspace_subscriptions set current_period_start = now() - interval '40 days', current_period_end = now() - interval '1 day' where workspace_id = (select v from ids where k = 'ws');
select is(workspace_plan_id((select v from ids where k = 'ws')), (select v from ids where k = 'free'), 'a subscription past its end no longer applies');
update workspace_subscriptions set status = 'past_due' where workspace_id = (select v from ids where k = 'ws');
select is(workspace_plan_id((select v from ids where k = 'ws')), (select v from ids where k = 'paid'), 'a failed renewal keeps the plan during the grace period');
update billing_settings set past_due_grace_days = 0;
select is(workspace_plan_id((select v from ids where k = 'ws')), (select v from ids where k = 'free'), 'and not after it');
select throws_ok(
  $$ insert into workspace_subscriptions (workspace_id, plan_id, status, source, current_period_start, current_period_end) values ((select v from ids where k = 'ws'), (select v from ids where k = 'paid'), 'canceled', 'payment', now(), now() + interval '1 month') $$,
  '23514', null, 'a paid subscription names its payment provider');

select * from finish();
rollback;
