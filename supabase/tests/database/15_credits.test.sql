-- Billing stage B2: the credit engine.
-- The database clock stands still inside a test, so time passing is simulated by
-- moving stored times into the past.
begin;
create extension if not exists pgtap with schema extensions;
select plan(57);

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
create function pg_temp.id(p text) returns uuid language sql stable as $$ select v from ids where k = p $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
-- A chat request of `n` credits under the default weights (1 a thousand input tokens).
create function pg_temp.est(n integer) returns jsonb language sql immutable as $$ select jsonb_build_object('inputTokens', n * 1000, 'outputTokens', 0) $$;
create function pg_temp.reserve(p_user text, n integer, p_req text) returns jsonb language sql as $$
  select reserve_credits(pg_temp.id('ws'), pg_temp.id(p_user), null, 'chat', pg_temp.est(n), p_req) $$;
create function pg_temp.session_of(p_user text) returns usage_sessions language sql as $$
  select * from usage_sessions where workspace_id = pg_temp.id('ws') and user_id = pg_temp.id(p_user) $$;
create function pg_temp.period() returns usage_periods language sql as $$
  select * from usage_periods where workspace_id = pg_temp.id('ws') order by period_start desc limit 1 $$;

update registration_settings set mode = 'open';
insert into ids values ('root', pg_temp.new_user('root@c.test')), ('own', pg_temp.new_user('own@c.test')), ('mem', pg_temp.new_user('mem@c.test')), ('out', pg_temp.new_user('out@c.test'));
update profiles set platform_role = 'admin' where id = pg_temp.id('root');
select pg_temp.act_as(pg_temp.id('own'));
insert into ids values ('ws', create_workspace('Credit Co'));
select pg_temp.act_as(pg_temp.id('out'));
insert into ids values ('ws2', create_workspace('Other Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values (pg_temp.id('ws'), pg_temp.id('mem'), 'member');
-- Known weights and allowances, whatever an administrator set.
update model_usage_weights set per_1k_input = 1, per_1k_output = 4, per_image = 20, per_audio_minute = 5, per_1k_characters = 2, per_video_second = 10, minimum = 1 where model_id is null;
delete from model_usage_weights where model_id is not null;
update usage_policies set hourly_credits = 10, monthly_credits = 25, purchased_past_hourly = false, consumption_order = array['included', 'purchased']
 where plan_id = (select id from subscription_plans where key = 'free');

-- ── Weights ────────────────────────────────────────────────────────────
select is(credits_for(null, 'chat', '{"inputTokens": 2000, "outputTokens": 1000}'), 6, 'chat: input and output tokens at their weights');
select is(credits_for(null, 'chat', '{"inputTokens": 1000, "characters": 2000}'), 3, 'missing output tokens are counted from the characters returned');
select is(credits_for(null, 'image_generation', '{"images": 2}'), 40, 'images at their weight');
select is(credits_for(null, 'speech', '{"characters": 1500}'), 3, 'speech by characters, rounded up');
select is(credits_for(null, 'chat', '{}'), 1, 'never less than the minimum');
insert into ai_models (provider, model_id, slug, display_name, category) values ('test', 'c-pro', 'c-pro', 'C Pro', 'reasoning');
insert into model_usage_weights (model_id, per_1k_input, per_1k_output, minimum) values ((select id from ai_models where slug = 'c-pro'), 5, 5, 2);
select is(credits_for((select id from ai_models where slug = 'c-pro'), 'chat', '{"inputTokens": 1000, "outputTokens": 1000}'), 10, 'a model''s own weights override the default');
select throws_ok($$ delete from model_usage_weights where model_id is null $$, '23514', null, 'the default weights can''t be removed');

-- ── The hourly window ──────────────────────────────────────────────────
select ok(pg_temp.session_of('own') is null, 'no window before the first request');
select is((pg_temp.reserve('own', 4, 'r1') ->> 'ok')::boolean, true, 'a request within the allowance is accepted');
select is((pg_temp.session_of('own')).window_ends_at - (pg_temp.session_of('own')).window_started_at, interval '60 minutes', 'and starts a 60-minute window');
select is((pg_temp.session_of('own')).reserved, 4, 'its estimate is held against the window');
select is((pg_temp.period()).reserved, 4, 'and against the month');
select is((reserve_credits(pg_temp.id('ws'), pg_temp.id('own'), null, 'chat', pg_temp.est(1), 'r-dry', 900, true) ->> 'dry_run')::boolean, true, 'a dry run answers');
select is((pg_temp.session_of('own')).reserved, 4, 'without holding anything');

-- Settling charges what was used and releases the rest, once.
select is((settle_credits((select id from usage_reservations where request_id = 'r1'), pg_temp.est(3)) ->> 'charged')::int, 3, 'settling charges the actual amount');
select results_eq($$ select used, reserved from usage_sessions where workspace_id = pg_temp.id('ws') and user_id = pg_temp.id('own') $$, $$ values (3, 0) $$, 'the rest of the hold is released');
select is((settle_credits((select id from usage_reservations where request_id = 'r1'), pg_temp.est(3)) ->> 'replayed')::boolean, true, 'settling again changes nothing');
select is((select count(*)::int from usage_ledger where request_id = 'r1'), 1, 'one ledger entry per request');
select results_eq($$ select credits, from_included, from_purchased, uncharged from usage_ledger where request_id = 'r1' $$, $$ values (3, 3, 0, 0) $$, 'recording where the credits came from');
select is((pg_temp.reserve('own', 4, 'r1') ->> 'replayed')::boolean, true, 'reserving again for the same request returns the first hold');

-- Spending the hour.
select is((pg_temp.reserve('own', 7, 'r2') ->> 'ok')::boolean, true, 'up to the hourly allowance');
select is(pg_temp.reserve('own', 1, 'r3') ->> 'reason', 'hourly', 'past it, refused for the hour');
select is((pg_temp.reserve('own', 1, 'r3') ->> 'resets_at')::timestamptz, (pg_temp.session_of('own')).window_ends_at, 'with the time the window ends');
select is((select count(*)::int from usage_reservations where request_id = 'r3'), 0, 'a refused request holds nothing');
select is((pg_temp.reserve('mem', 1, 'm1') ->> 'ok')::boolean, true, 'each person has their own window');
select is(release_credits((select id from usage_reservations where request_id = 'm1')), true, 'a failed request gives its hold back');
select results_eq($$ select used, reserved from usage_sessions where workspace_id = pg_temp.id('ws') and user_id = pg_temp.id('mem') $$, $$ values (0, 0) $$, 'all of it');
select is(release_credits((select id from usage_reservations where request_id = 'm1')), false, 'releasing twice does nothing');

-- An hour later (simulated): a new window, starting with the next request.
do $$ begin perform settle_credits((select id from usage_reservations where request_id = 'r2'), pg_temp.est(7)); end $$;
update usage_sessions set window_started_at = now() - interval '61 minutes', window_ends_at = now() - interval '1 minute' where workspace_id = pg_temp.id('ws') and user_id = pg_temp.id('own');
select is((pg_temp.reserve('own', 2, 'r4') ->> 'ok')::boolean, true, 'after the window ends the allowance is back');
select results_eq($$ select used, reserved, window_started_at = now() from usage_sessions where workspace_id = pg_temp.id('ws') and user_id = pg_temp.id('own') $$,
  $$ values (0, 2, true) $$, 'the new window starts at that request');
do $$ begin perform settle_credits((select id from usage_reservations where request_id = 'r4'), pg_temp.est(2)); end $$;

-- ── The month ──────────────────────────────────────────────────────────
-- 12 of 25 used so far. Another person in the workspace uses the rest.
select is((pg_temp.reserve('mem', 10, 'm2') ->> 'ok')::boolean, true, 'the month is shared by the workspace');
do $$ begin perform settle_credits((select id from usage_reservations where request_id = 'm2'), pg_temp.est(10)); end $$;
update usage_sessions set window_ends_at = now() - interval '1 minute', window_started_at = now() - interval '61 minutes' where workspace_id = pg_temp.id('ws');
select is(pg_temp.reserve('mem', 4, 'm3') ->> 'reason', 'monthly', 'past the monthly allowance, refused for the month');
select is((pg_temp.reserve('mem', 4, 'm3') ->> 'resets_at')::timestamptz, (pg_temp.period()).period_end, 'with the date it renews');

-- ── Purchased credits ─────────────────────────────────────────────────
select throws_ok($$ select adjust_credits(pg_temp.id('ws'), 20, null, 'Goodwill') $$, '42501', null, 'only platform admins add credits');
select pg_temp.act_as(pg_temp.id('own'));
select throws_ok($$ select adjust_credits(pg_temp.id('ws'), 20, null, 'Goodwill') $$, '42501', null, 'not even workspace owners');
select pg_temp.act_as(pg_temp.id('root'));
select throws_ok($$ select adjust_credits(pg_temp.id('ws'), 20, null, '') $$, '22023', null, 'a reason is required');
select lives_ok($$ select adjust_credits(pg_temp.id('ws'), 20, null, 'Goodwill') $$, 'admins add credits with a reason');
select pg_temp.reset_role();
select ok(exists (select 1 from audit_logs where action = 'credits.added' and workspace_id = pg_temp.id('ws') and actor_id = pg_temp.id('root') and metadata ->> 'note' = 'Goodwill'), 'audited in the workspace''s log');
select is((pg_temp.reserve('mem', 4, 'm3') ->> 'from_purchased')::int, 1, 'purchased credits cover what the month can''t (3 included + 1 purchased)');
do $$ begin perform settle_credits((select id from usage_reservations where request_id = 'm3'), pg_temp.est(4)); end $$;
select is((select sum(remaining)::int from credit_lots where workspace_id = pg_temp.id('ws')), 19, 'and are spent exactly');
select is(pg_temp.reserve('mem', 7, 'm4') ->> 'reason', 'hourly', 'purchased credits still count against the hour unless the plan says otherwise');
update usage_policies set purchased_past_hourly = true where plan_id = (select id from subscription_plans where key = 'free');
select is((pg_temp.reserve('mem', 7, 'm4') ->> 'from_purchased')::int, 7, 'with the plan''s permission they go past it');
select is((select remaining - reserved from credit_lots where workspace_id = pg_temp.id('ws')), 12, 'held while the request runs');
update usage_sessions set window_ends_at = now() - interval '1 minute', window_started_at = now() - interval '61 minutes' where workspace_id = pg_temp.id('ws');
select is((select remaining from credit_lots where workspace_id = pg_temp.id('ws')), 19, 'an hourly reset leaves purchased credits alone');

-- Using more than was held: charged from what's left, never below zero.
select is((settle_credits((select id from usage_reservations where request_id = 'm4'), pg_temp.est(40)) ->> 'uncharged')::int, 21, 'what can''t be charged is recorded, not owed');
select results_eq($$ select remaining, reserved from credit_lots where workspace_id = pg_temp.id('ws') $$, $$ values (0, 0) $$, 'the balance stops at zero');
select ok((select bool_and(used >= 0 and reserved >= 0) from usage_sessions) and (select bool_and(used >= 0 and reserved >= 0) from usage_periods), 'no counter is negative');

-- Holds left behind by a crashed request expire and go back.
update usage_policies set monthly_credits = 1000 where plan_id = (select id from subscription_plans where key = 'free');
do $$ begin perform pg_temp.reserve('own', 5, 'r5'); end $$;
update usage_reservations set expires_at = now() - interval '1 second' where request_id = 'r5';
do $$ begin perform pg_temp.reserve('own', 1, 'r6'); end $$;
select is((select status from usage_reservations where request_id = 'r5'), 'released', 'an expired hold is released by the next request');

-- ── Records and access ────────────────────────────────────────────────
select throws_ok($$ update usage_ledger set credits = 0 $$, '42501', null, 'the ledger can''t be changed');
select throws_ok($$ delete from credit_transactions $$, '42501', null, 'nor credit transactions removed');
select pg_temp.act_as(pg_temp.id('mem'));
select is((workspace_usage(pg_temp.id('ws')) -> 'monthly' ->> 'allowance')::int, 1000, 'members see the workspace''s allowances');
select is((select count(*)::int from credit_lots), 0, 'but not its credit records');
select pg_temp.act_as(pg_temp.id('out'));
select throws_ok($$ select workspace_usage(pg_temp.id('ws')) $$, '42501', null, 'people outside the workspace see nothing');
select throws_ok($$ select reserve_credits(pg_temp.id('ws2'), pg_temp.id('out'), null, 'chat', '{}', 'x1') $$, '42501', null, 'and nobody but the server can hold credits');

-- ── Billing periods ───────────────────────────────────────────────────
select pg_temp.reset_role();
select is((select period_start from workspace_period(pg_temp.id('ws'))), date_trunc('month', now() at time zone 'utc') at time zone 'utc',
  'without a paid subscription the period is the calendar month (UTC)');
update usage_policies set hourly_credits = 100, monthly_credits = 30 where plan_id = (select id from subscription_plans where key = 'paid');
insert into workspace_subscriptions (workspace_id, plan_id, status, source, provider, current_period_start, current_period_end)
values (pg_temp.id('ws'), (select id from subscription_plans where key = 'paid'), 'active', 'payment', 'paystack', now() - interval '3 days', now() + interval '27 days');
select is((select period_start from workspace_period(pg_temp.id('ws'))), now() - interval '3 days', 'a paid subscription''s period is its own');
select is((pg_temp.reserve('mem', 30, 'p1') ->> 'from_included')::int, 30, 'and starts with the paid plan''s full monthly allowance');

select * from finish();
rollback;
