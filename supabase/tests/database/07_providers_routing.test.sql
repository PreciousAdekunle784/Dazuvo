-- Providers, model deployments and health: admins only, keys never stored, the built-in provider fixed, changes audited.
begin;
create extension if not exists pgtap with schema extensions;
select plan(25);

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
grant all on ids to authenticated, anon;

update registration_settings set mode = 'open';
insert into ids values ('amy', pg_temp.new_user('amy@prov.test')), ('root', pg_temp.new_user('root@prov.test'));
update profiles set platform_role = 'admin' where id = (select v from ids where k = 'root');

insert into ai_models (id, provider, model_id, slug, display_name, category, enabled)
values ('00000000-0000-4000-c000-000000000001', 'dazuvo', 'db-route', 'db-route', 'DB Route', 'fast', true);
insert into ai_providers (id, label, kind, base_url, secret_env)
values ('db-gpu', 'DB GPU', 'self_hosted', 'https://gpu.example.com/v1', 'DAZUVO_PROVIDER_KEY_DB_GPU');
insert into model_routes (model_id, provider, provider_model_id)
values ('00000000-0000-4000-c000-000000000001', 'db-gpu', 'db-route-gpu');
insert into provider_health (provider_id, status, source) values ('db-gpu', 'healthy', 'check');

-- ── People: see nothing, change nothing ───────────────────────────────
select pg_temp.act_as((select v from ids where k = 'amy'));
select is((select count(*)::int from ai_providers), 0, 'people cannot see providers');
select is((select count(*)::int from model_routes), 0, 'people cannot see deployments');
select is((select count(*)::int from provider_health), 0, 'people cannot see provider health');
select throws_ok(
  $$ insert into ai_providers (id, label, kind, base_url) values ('evil', 'Evil', 'external', 'https://evil.example.com') $$,
  '42501', null, 'people cannot register providers');
select throws_ok(
  $$ insert into model_routes (model_id, provider, provider_model_id) values ('00000000-0000-4000-c000-000000000001', 'db-gpu', 'x') $$,
  '42501', null, 'people cannot add deployments');
update ai_providers set base_url = 'https://evil.example.com' where id = 'db-gpu';
delete from model_routes;
select pg_temp.reset_role();
select is((select base_url from ai_providers where id = 'db-gpu'), 'https://gpu.example.com/v1', 'people cannot change a provider');
select is((select count(*)::int from model_routes where provider = 'db-gpu'), 1, 'people cannot remove deployments');

select pg_temp.act_as((select v from ids where k = 'amy'));
select throws_ok(
  $$ insert into provider_health (provider_id, status, source) values ('dazuvo', 'down', 'check') $$,
  '42501', null, 'people cannot write provider health');
select pg_temp.reset_role();
set local role anon;
select throws_ok($$ select count(*) from ai_providers $$, '42501', null, 'signed-out visitors cannot read providers');
reset role;

-- ── Administrators: manage providers and deployments, read health ─────
select pg_temp.act_as((select v from ids where k = 'root'));
select is((select count(*)::int from ai_providers where id in ('dazuvo', 'db-gpu')), 2, 'admins see providers');
select is((select count(*)::int from provider_health where provider_id = 'db-gpu'), 1, 'admins read provider health');
select lives_ok(
  $$ insert into ai_providers (id, label, kind, base_url, secret_env, authorised, data_handling)
     values ('db-ext', 'DB External', 'external', 'https://api.example.com/v1', 'DAZUVO_PROVIDER_KEY_DB_EXT', true, 'Keeps nothing.') $$,
  'admins register external providers');
select lives_ok(
  $$ insert into model_routes (model_id, provider, provider_model_id, priority) values ('00000000-0000-4000-c000-000000000001', 'db-ext', 'db-route-ext', 20) $$,
  'admins add deployments');
select throws_ok(
  $$ insert into provider_health (provider_id, status, source) values ('db-ext', 'down', 'check') $$,
  '42501', null, 'health is written by the server only, not by admins in the browser');

-- Keys are never stored: only the name of an allowed environment variable.
select throws_ok(
  $$ insert into ai_providers (id, label, kind, base_url, secret_env) values ('db-bad', 'Bad', 'self_hosted', 'https://x.example.com', 'SUPABASE_SERVICE_ROLE_KEY') $$,
  '23514', null, 'a provider can only name a DAZUVO_PROVIDER_KEY_ variable');
select throws_ok(
  $$ insert into ai_providers (id, label, kind, base_url) values ('db-bad', 'Bad', 'self_hosted', 'file:///etc/passwd') $$,
  '23514', null, 'a provider address must be http(s)');
select throws_ok(
  $$ insert into ai_providers (id, label, kind, base_url) values ('test', 'Test', 'self_hosted', 'https://x.example.com') $$,
  '23514', null, 'the test provider ID is reserved');
select throws_ok(
  $$ insert into ai_providers (id, label, kind, builtin) values ('db-fake', 'Fake', 'self_hosted', true) $$,
  '23514', null, 'new providers cannot claim to be built in');

-- The built-in provider can be switched off, but not changed or removed.
select throws_ok($$ delete from ai_providers where id = 'dazuvo' $$, '42501', 'builtin_provider', 'the built-in provider cannot be removed');
select throws_ok(
  $$ update ai_providers set kind = 'external' where id = 'dazuvo' $$,
  '42501', 'builtin_provider', 'the built-in provider cannot be changed');
select lives_ok($$ update ai_providers set enabled = false where id = 'dazuvo' $$, 'the built-in provider can be switched off');
select pg_temp.reset_role();

-- ── Every change is audited; health is not ────────────────────────────
select ok(exists (select 1 from audit_logs where action = 'ai_provider.created' and target_id = 'db-ext'
                  and metadata ->> 'secret_env' = 'DAZUVO_PROVIDER_KEY_DB_EXT'), 'registering a provider is audited');
select ok(exists (select 1 from audit_logs where action = 'ai_provider.updated' and target_id = 'dazuvo'), 'switching a provider off is audited');
select ok(exists (select 1 from audit_logs where action = 'model_route.created'), 'adding a deployment is audited');
update provider_health set status = 'down' where provider_id = 'db-gpu';
select is((select count(*)::int from audit_logs where target_type = 'provider_health' or action like 'provider_health%'), 0, 'health updates are not audited');

select * from finish();
rollback;
