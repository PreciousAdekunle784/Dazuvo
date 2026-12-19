-- Audio: audio files and direct uploads in the same private store as images.
begin;
create extension if not exists pgtap with schema extensions;
select plan(12);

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
insert into ids values ('ws', create_workspace('Audio Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Audio Co'));
select pg_temp.reset_role();


-- ── Audio files ───────────────────────────────────────────────────────
insert into ids values ('a1', gen_random_uuid()), ('req', gen_random_uuid());
insert into ai_files (id, workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
values ((select v from ids where k = 'a1'), (select v from ids where k = 'ws'), 'audio', 'speech', (select v from ids where k = 'ws')::text || '/audio/a.mp3', 'audio/mpeg', 4000, (select v from ids where k = 'req'), 'mock-voice');
select is((select kind || ' ' || status from ai_files where id = (select v from ids where k = 'a1')), 'audio ready', 'kept speech is an audio file, ready to use');

select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'audio', 'speech', (select v from ids where k = 'ws')::text || '/audio/x.png', 'image/png', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'an audio file can''t carry an image type');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'image', 'generated', (select v from ids where k = 'ws')::text || '/images/x.wav', 'audio/wav', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'nor an image file an audio type');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'document', 'generated', (select v from ids where k = 'ws')::text || '/d/x.pdf', 'application/pdf', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'other kinds of file are refused');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'audio', 'speech', (select v from ids where k = 'ws')::text || '/audio/y.wav', 'audio/wav', 26214401, gen_random_uuid(), 'm') $$,
  '23514', null, 'files are at most 25 MB');

-- ── Direct uploads ────────────────────────────────────────────────────
insert into ai_files (workspace_id, kind, purpose, status, storage_path, mime_type, size_bytes, request_id)
values ((select v from ids where k = 'ws'), 'audio', 'uploaded', 'pending', (select v from ids where k = 'ws')::text || '/uploads/u.wav', 'audio/wav', 5000000, gen_random_uuid());
select is((select count(*)::int from ai_files where status = 'pending' and model_slug is null and workspace_id = (select v from ids where k = 'ws')), 1, 'an upload waits as pending, made by no model');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, status, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'audio', 'speech', 'pending', (select v from ids where k = 'ws')::text || '/audio/p.wav', 'audio/wav', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'only uploads can be pending');

-- ── Who can see them ──────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'own'));
select is((select count(*)::int from ai_files), 2, 'an owner sees their workspace''s audio and uploads');
select throws_ok($$ update ai_files set status = 'ready' where status = 'pending' $$, '42501', null, 'nobody signed in can mark an upload ready');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'out'));
select is((select count(*)::int from ai_files where workspace_id = (select v from ids where k = 'ws')), 0, 'outsiders see none of it');
select pg_temp.reset_role();

-- ── Storage ───────────────────────────────────────────────────────────
select ok((select file_size_limit >= 26214400 from storage.buckets where id = 'ai-media'), 'the bucket takes audio files up to 25 MB');
select ok(
  (select allowed_mime_types @> array['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4', 'image/png'] and not public from storage.buckets where id = 'ai-media'),
  'the private bucket takes the supported audio and image types');

select * from finish();
rollback;
