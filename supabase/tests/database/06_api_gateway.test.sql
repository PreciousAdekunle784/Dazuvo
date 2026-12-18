-- Developer API: workspace keys, their permissions, request records and idempotency.
begin;
create extension if not exists pgtap with schema extensions;
select plan(22);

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
insert into ids values ('own', pg_temp.new_user('own@k.test')), ('mem', pg_temp.new_user('mem@k.test')), ('out', pg_temp.new_user('out@k.test'));
select pg_temp.act_as((select v from ids where k = 'own'));
insert into ids values ('ws', create_workspace('Key Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Co'));
select pg_temp.reset_role();

-- ── Creating keys: owners and admins only, through the function ────────
select pg_temp.act_as((select v from ids where k = 'mem'));
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Mine', 'aaaaaaaaaaaa', repeat('a', 64), array['chat'], null, null, 60, null) $$,
  '42501', null, 'members cannot create keys');
select pg_temp.reset_role();

select pg_temp.act_as((select v from ids where k = 'out'));
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Theirs', 'bbbbbbbbbbbb', repeat('b', 64), array['chat'], null, null, 60, null) $$,
  '42501', null, 'outsiders cannot create keys for another workspace');
select pg_temp.reset_role();

select pg_temp.act_as((select v from ids where k = 'own'));
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Empty', 'cccccccccccc', repeat('c', 64), array[]::text[], null, null, 60, null) $$,
  '22023', 'no_scopes', 'a key needs at least one permission');
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Old', 'dddddddddddd', repeat('d', 64), array['chat'], null, now() - interval '1 day', 60, null) $$,
  '22023', 'bad_expiry', 'a key cannot expire in the past');
select lives_ok(
  $$ insert into ids values ('key', create_api_key((select v from ids where k = 'ws'), 'Prod', 'eeeeeeeeeeee', repeat('e', 64), array['chat', 'models:read'], null, null, 60, 1000)) $$,
  'owners create keys');
select throws_ok(
  $$ insert into api_keys (workspace_id, name, lookup, key_hash) values ((select v from ids where k = 'ws'), 'Direct', 'ffffffffffff', repeat('f', 64)) $$,
  '42501', null, 'keys cannot be inserted directly');
select is((select count(*)::int from api_keys where workspace_id = (select v from ids where k = 'ws')), 1, 'owners see their workspace''s keys');
select throws_ok($$ select key_hash from api_keys $$, '42501', null, 'nobody reads a key''s hash through the API');
select is((select count(*)::int from api_key_permissions where key_id = (select v from ids where k = 'key')), 2, 'owners see a key''s permissions');
select throws_ok($$ update api_keys set rate_limit_per_minute = 9999 $$, '42501', null, 'keys cannot be updated directly');
select throws_ok($$ delete from api_keys $$, '42501', null, 'keys cannot be deleted directly');
select pg_temp.reset_role();
select is((select rate_limit_per_minute from api_keys where id = (select v from ids where k = 'key')), 60, 'keys cannot be changed directly');
select is(
  (select count(*)::int from audit_logs where action = 'api_key.created' and target_id = (select v::text from ids where k = 'key')),
  1, 'creating a key is audited');

-- ── Other people cannot see the keys ───────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'mem'));
select is((select count(*)::int from api_keys), 0, 'members cannot see API keys');
select is((select count(*)::int from api_key_permissions), 0, 'members cannot see key permissions');
select throws_ok($$ select revoke_api_key((select v from ids where k = 'key')) $$, '42501', null, 'members cannot revoke keys');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'out'));
select is((select count(*)::int from api_keys), 0, 'outsiders cannot see another workspace''s keys');
select pg_temp.reset_role();

-- ── API request records: managers see their workspace's, members don't ─
insert into ai_requests (kind, provider, model, status, workspace_id, source, api_key_id, endpoint)
values ('chat', 'dazuvo', 'db-fast', 'ok', (select v from ids where k = 'ws'), 'api', (select v from ids where k = 'key'), 'chat.completions');
select pg_temp.act_as((select v from ids where k = 'own'));
select is((select count(*)::int from ai_requests where source = 'api'), 1, 'owners see their workspace''s API requests');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'mem'));
select is((select count(*)::int from ai_requests), 0, 'members cannot see API requests');
select pg_temp.reset_role();

-- ── Idempotency records are server-only ────────────────────────────────
insert into idempotency_keys (api_key_id, key, fingerprint, state) values ((select v from ids where k = 'key'), 'abc', repeat('0', 64), 'running');
select pg_temp.act_as((select v from ids where k = 'own'));
select throws_ok($$ select * from idempotency_keys $$, '42501', null, 'idempotency records are not readable through the API');

-- ── Rotation and revocation ────────────────────────────────────────────
select lives_ok($$ select revoke_api_key((select v from ids where k = 'key'), now() + interval '1 day') $$, 'owners can give a key a rotation deadline');
select lives_ok($$ select revoke_api_key((select v from ids where k = 'key')) $$, 'owners can revoke a key');
select pg_temp.reset_role();

select * from finish();
rollback;
