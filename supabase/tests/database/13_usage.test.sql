-- Usage accounting: prices, usage records, the provider_usage view and workspace limits.
begin;
create extension if not exists pgtap with schema extensions;
select plan(30);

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
insert into ids values ('root', pg_temp.new_user('root@u.test')), ('own', pg_temp.new_user('own@u.test')), ('mem', pg_temp.new_user('mem@u.test')), ('out', pg_temp.new_user('out@u.test'));
update profiles set platform_role = 'admin' where id = (select v from ids where k = 'root');
select pg_temp.act_as((select v from ids where k = 'own'));
insert into ids values ('ws', create_workspace('Usage Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Usage Co'));
select pg_temp.reset_role();
insert into ai_providers (id, label, kind, base_url, secret_env, authorised)
values ('db-priced', 'DB Priced', 'external', 'https://api.example.com/v1', 'DAZUVO_PROVIDER_KEY_DB_PRICED', true);

-- ── The model cost columns moved ──────────────────────────────────────
select hasnt_column('public', 'ai_models', 'input_cost_per_mtok', 'token prices are no longer on models');
select hasnt_column('public', 'ai_models', 'output_cost_per_mtok', 'in either direction');

-- ── Prices ────────────────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'own'));
select throws_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, input_per_mtok) values ('db-priced', 'm1', 0) $$,
  '42501', null, 'people can''t set prices');
select is((select count(*)::int from ai_prices), 0, 'nor read them');
select pg_temp.act_as((select v from ids where k = 'root'));
select lives_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, input_per_mtok, output_per_mtok, source_url) values ('db-priced', 'm1', 0.5, 1.5, 'https://example.com/pricing') $$,
  'admins set an external provider''s prices');
select ok(exists (select 1 from audit_logs where action = 'ai_price.created' and actor_id = (select v from ids where k = 'root') and metadata ->> 'model' = 'm1' and (metadata ->> 'input_per_mtok')::numeric = 0.5),
  'a new price is in the audit log');
update ai_prices set output_per_mtok = 2 where provider_model_id = 'm1';
select ok(exists (select 1 from audit_logs where action = 'ai_price.updated' and metadata ->> 'model' = 'm1' and (metadata ->> 'output_per_mtok')::numeric = 2), 'so is a change');
select throws_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, input_per_mtok) values ('db-priced', 'm1', 1) $$,
  '23505', null, 'one price per provider and model');
select throws_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, input_per_mtok) values ('dazuvo', 'mock-fast', 1) $$,
  '23514', null, 'DAZUVO''s own servers aren''t given prices');
select throws_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, per_image) values ('db-priced', 'img', -1) $$,
  '23514', null, 'prices aren''t negative');
select throws_ok(
  $$ insert into ai_prices (provider_id, provider_model_id, per_image, source_url) values ('db-priced', 'img', 1, 'http://example.com') $$,
  '23514', null, 'a source link is https');
select pg_temp.reset_role();

-- ── Usage records ─────────────────────────────────────────────────────
insert into ai_usage (workspace_id, user_id, source, kind, modality, status, model, provider, provider_kind, input_tokens, output_tokens, cost_basis, provider_cost_usd)
values ((select v from ids where k = 'ws'), (select v from ids where k = 'own'), 'dashboard', 'chat', 'text', 'ok', 'm1', 'db-priced', 'external', 1000, 500, 'provider_price', 0.0015);
insert into ai_usage (workspace_id, user_id, source, kind, modality, status, model, provider, provider_kind, images, processing_ms, cost_basis, self_hosted_cost_usd)
values ((select v from ids where k = 'ws'), (select v from ids where k = 'own'), 'api', 'image_generation', 'image', 'ok', 'mock-image', 'dazuvo', 'self_hosted', 2, 4000, 'self_hosted_estimate', 0.25);
insert into ai_usage (workspace_id, user_id, source, kind, modality, status, model, provider, provider_kind, cost_basis)
values ((select v from ids where k = 'ws'), (select v from ids where k = 'own'), 'dashboard', 'chat', 'text', 'error', 'm1', 'db-priced', 'external', 'unpriced');
insert into ai_usage (workspace_id, user_id, source, kind, modality, status, model, provider, provider_kind, characters, cost_basis)
values ((select v from ids where k = 'ws_out'), (select v from ids where k = 'out'), 'dashboard', 'speech', 'audio', 'ok', 'tts', 'db-priced', 'external', 1200, 'unpriced');

select throws_ok(
  $$ insert into ai_usage (source, kind, modality, status, model, provider, cost_basis) values ('dashboard', 'chat', 'text', 'ok', 'm', 'p', 'provider_price') $$,
  '23514', null, 'a provider price needs its cost');
select throws_ok(
  $$ insert into ai_usage (source, kind, modality, status, model, provider, cost_basis, provider_cost_usd) values ('dashboard', 'chat', 'text', 'ok', 'm', 'p', 'unpriced', 1) $$,
  '23514', null, 'an unpriced request carries no cost');
select throws_ok(
  $$ insert into ai_usage (source, kind, modality, status, model, provider, cost_basis, self_hosted_cost_usd) values ('dashboard', 'chat', 'text', 'ok', 'm', 'p', 'provider_price', 1) $$,
  '23514', null, 'nor does a provider-priced one carry a self-hosted estimate');

select pg_temp.act_as((select v from ids where k = 'own'));
select is((select count(*)::int from ai_usage), 0, 'workspace owners don''t read usage records, which carry DAZUVO''s costs');
select throws_ok(
  $$ insert into ai_usage (source, kind, modality, status, model, provider, cost_basis) values ('dashboard', 'chat', 'text', 'ok', 'm', 'p', 'unpriced') $$,
  '42501', null, 'and can''t write them');
select is((select count(*)::int from provider_usage), 0, 'nor the per-provider totals');
select throws_ok($$ select * from workspace_month_usage((select v from ids where k = 'ws')) $$, '42501', null, 'the limit check is the server''s alone');
select throws_ok($$ select * from ai_usage_breakdown(now() - interval '1 day', now() + interval '1 minute') $$, '42501', null, 'and the breakdown administrators''');

-- Owners see their workspace's quantities, without costs.
select is(
  (select sum(requests)::int from workspace_usage_summary((select v from ids where k = 'ws'), date_trunc('month', now()), now() + interval '1 minute')),
  3, 'owners see their workspace''s requests');
select is(
  (select sum(errors)::int from workspace_usage_summary((select v from ids where k = 'ws'), date_trunc('month', now()), now() + interval '1 minute')),
  1, 'with the failed ones');
select throws_ok(
  $$ select * from workspace_usage_summary((select v from ids where k = 'ws_out'), now() - interval '1 day', now()) $$,
  '42501', null, 'not another workspace''s');
select pg_temp.act_as((select v from ids where k = 'mem'));
select throws_ok(
  $$ select * from workspace_usage_summary((select v from ids where k = 'ws'), now() - interval '1 day', now()) $$,
  '42501', null, 'members don''t see the workspace''s usage');

select pg_temp.act_as((select v from ids where k = 'root'));
select is((select sum(requests)::int from provider_usage where provider = 'db-priced' and day = (now() at time zone 'utc')::date), 3, 'admins see per-provider totals');
select is(
  (select row(sum(requests), sum(errors), sum(unpriced), sum(provider_cost_usd), sum(self_hosted_cost_usd))::text
     from ai_usage_breakdown(now() - interval '1 day', now() + interval '1 minute', (select v from ids where k = 'ws'))),
  '(3,1,1,0.00150000,0.25000000)', 'and the breakdown, narrowed to a workspace');
select pg_temp.reset_role();

-- ── Workspace limits ──────────────────────────────────────────────────
set local role service_role;
select is(
  (select row(requests, cost_usd)::text from workspace_month_usage((select v from ids where k = 'ws'))),
  '(2,0.25150000)', 'the month''s count leaves out failed requests and adds both kinds of cost');
reset role;

select pg_temp.act_as((select v from ids where k = 'own'));
select throws_ok(
  $$ insert into workspace_quotas (workspace_id, monthly_requests) values ((select v from ids where k = 'ws'), 1000000) $$,
  '42501', null, 'owners can''t set their own limits');
select pg_temp.act_as((select v from ids where k = 'root'));
insert into workspace_quotas (workspace_id, monthly_requests) values ((select v from ids where k = 'ws'), 100);
select ok(exists (select 1 from audit_logs where action = 'workspace_quota.created' and target_id = (select v from ids where k = 'ws')::text and (metadata ->> 'monthly_requests')::int = 100),
  'setting a limit is in the audit log');
select throws_ok(
  $$ insert into workspace_quotas (workspace_id) values ((select v from ids where k = 'ws_out')) $$,
  '23514', null, 'a limit row sets at least one limit');
select pg_temp.act_as((select v from ids where k = 'own'));
select is((select monthly_requests from workspace_quotas where workspace_id = (select v from ids where k = 'ws')), 100, 'owners can read their workspace''s limits');
select pg_temp.reset_role();

select * from finish();
rollback;
