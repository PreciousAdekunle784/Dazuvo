-- Text integration: the Business Brain key permission and the request log's record of context use.
begin;
create extension if not exists pgtap with schema extensions;
select plan(6);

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
insert into ids values ('own', pg_temp.new_user('own@t.test')), ('mem', pg_temp.new_user('mem@t.test')), ('out', pg_temp.new_user('out@t.test'));
select pg_temp.act_as((select v from ids where k = 'own'));
insert into ids values ('ws', create_workspace('Brain Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Brain Co'));
select pg_temp.reset_role();

-- ── Creating keys: owners and admins only, through the function ────────

-- ── The Business Brain permission ─────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'own'));
select lives_ok(
  $$ insert into ids values ('key', create_api_key((select v from ids where k = 'ws'), 'Assistant', 'gggggggggggg', repeat('d', 64), array['chat', 'business_context'], null, null, 60, null)) $$,
  'owners create keys that may use the Business Brain');
select is(
  (select array_agg(scope order by scope) from api_key_permissions where key_id = (select v from ids where k = 'key')),
  array['business_context', 'chat'], 'the permission is stored with the key');
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Typo', 'hhhhhhhhhhhh', repeat('e', 64), array['chat', 'brain'], null, null, 60, null) $$,
  '23514', null, 'unknown permissions are refused');
select pg_temp.reset_role();

select pg_temp.act_as((select v from ids where k = 'mem'));
select throws_ok(
  $$ select create_api_key((select v from ids where k = 'ws'), 'Mine', 'iiiiiiiiiiii', repeat('f', 64), array['chat', 'business_context'], null, null, 60, null) $$,
  '42501', null, 'members cannot create keys with it');
select pg_temp.reset_role();

-- ── The request log ───────────────────────────────────────────────────
insert into ai_requests (kind, provider, model, status, workspace_id) values ('chat', 'dazuvo', 'db-plain', 'ok', (select v from ids where k = 'ws'));
select is((select business_context from ai_requests where model = 'db-plain'), false, 'requests record no Business Brain use by default');
insert into ai_requests (kind, provider, model, status, workspace_id, business_context) values ('chat', 'dazuvo', 'db-brain', 'ok', (select v from ids where k = 'ws'), true);
select is((select business_context from ai_requests where model = 'db-brain'), true, 'requests record Business Brain use');

select * from finish();
rollback;
