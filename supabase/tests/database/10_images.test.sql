-- Images: kept files are private to their workspace's managers and written only by the server.
begin;
create extension if not exists pgtap with schema extensions;
select plan(13);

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
insert into ids values ('ws', create_workspace('Image Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Image Co'));
select pg_temp.reset_role();

-- Files written by the server (as postgres here, like the service role).
insert into ids values ('f1', gen_random_uuid()), ('f2', gen_random_uuid()), ('req', gen_random_uuid());
insert into ai_files (id, workspace_id, purpose, storage_path, mime_type, size_bytes, width, height, request_id, model_slug)
values
  ((select v from ids where k = 'f1'), (select v from ids where k = 'ws'), 'generated', (select v from ids where k = 'ws')::text || '/images/a.png', 'image/png', 1200, 64, 64, (select v from ids where k = 'req'), 'mock-image'),
  ((select v from ids where k = 'f2'), (select v from ids where k = 'ws_out'), 'generated', (select v from ids where k = 'ws_out')::text || '/images/b.png', 'image/png', 1200, 64, 64, (select v from ids where k = 'req'), 'mock-image');

-- ── Constraints ───────────────────────────────────────────────────────
select throws_ok(
  $$ insert into ai_files (workspace_id, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'generated', (select v from ids where k = 'ws_out')::text || '/images/x.png', 'image/png', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'a file must live under its own workspace''s folder');
select throws_ok(
  $$ insert into ai_files (workspace_id, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'generated', (select v from ids where k = 'ws')::text || '/images/x.svg', 'image/svg+xml', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'only PNG, JPEG and WebP are kept');
select throws_ok(
  $$ insert into ai_files (workspace_id, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'generated', (select v from ids where k = 'ws')::text || '/images/y.png', 'image/png', 30000000, gen_random_uuid(), 'm') $$,
  '23514', null, 'files are at most 20 MB');

-- ── Who can see them ──────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'own'));
select is((select count(*)::int from ai_files), 1, 'an owner sees their own workspace''s files only');
select throws_ok(
  $$ insert into ai_files (workspace_id, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'generated', (select v from ids where k = 'ws')::text || '/images/z.png', 'image/png', 10, gen_random_uuid(), 'm') $$,
  '42501', null, 'nobody signed in can create a file record');
select throws_ok($$ update ai_files set model_slug = 'changed' where id = (select v from ids where k = 'f1') $$, '42501', null, 'nor change one');
select throws_ok($$ delete from ai_files where id = (select v from ids where k = 'f1') $$, '42501', null, 'nor delete one');
select pg_temp.reset_role();

select pg_temp.act_as((select v from ids where k = 'mem'));
select is((select count(*)::int from ai_files), 0, 'ordinary members don''t see API files, like API traffic');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'out'));
select is((select count(*)::int from ai_files where workspace_id = (select v from ids where k = 'ws')), 0, 'outsiders see nothing of another workspace');
select pg_temp.reset_role();

-- ── Storage: private, and closed to signed-in people ──────────────────
select is((select public from storage.buckets where id = 'ai-media'), false, 'the ai-media bucket is private');
select is(
  (select count(*)::int from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual like '%ai-media%' or with_check like '%ai-media%')),
  0, 'no storage policy opens ai-media to signed-in people');

-- ── Request log ───────────────────────────────────────────────────────
insert into ai_requests (kind, provider, model, status, workspace_id, image_count) values ('image_generation', 'dazuvo', 'db-image', 'ok', (select v from ids where k = 'ws'), 2);
select is((select image_count from ai_requests where model = 'db-image'), 2::smallint, 'image requests and their image counts are recorded');
select throws_ok(
  $$ insert into ai_requests (kind, provider, model, status) values ('video', 'dazuvo', 'db-video', 'ok') $$,
  '23514', null, 'kinds without an endpoint are still refused');

select * from finish();
rollback;
