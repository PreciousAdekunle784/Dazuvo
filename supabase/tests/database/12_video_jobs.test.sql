-- Video: video files in the private store, and asynchronous jobs claimed under leases.
begin;
create extension if not exists pgtap with schema extensions;
select plan(24);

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
insert into ids values ('own', pg_temp.new_user('own@v.test')), ('mem', pg_temp.new_user('mem@v.test')), ('out', pg_temp.new_user('out@v.test'));
select pg_temp.act_as((select v from ids where k = 'own'));
insert into ids values ('ws', create_workspace('Video Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'mem'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Other Video Co'));
select pg_temp.reset_role();

-- ── Video files ───────────────────────────────────────────────────────
insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
values ((select v from ids where k = 'ws'), 'video', 'generated', (select v from ids where k = 'ws')::text || '/videos/a.mp4', 'video/mp4', 40000000, gen_random_uuid(), 'mock-video');
select is((select count(*)::int from ai_files where kind = 'video' and workspace_id = (select v from ids where k = 'ws')), 1, 'a video up to 50 MB is kept');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'video', 'generated', (select v from ids where k = 'ws')::text || '/videos/b.mp4', 'video/mp4', 52428801, gen_random_uuid(), 'm') $$,
  '23514', null, 'videos are at most 50 MB');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'audio', 'speech', (select v from ids where k = 'ws')::text || '/audio/b.wav', 'audio/wav', 30000000, gen_random_uuid(), 'm') $$,
  '23514', null, 'other files are still at most 25 MB');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'video', 'generated', (select v from ids where k = 'ws')::text || '/videos/c.png', 'image/png', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'a video file can''t carry an image type');
select throws_ok(
  $$ insert into ai_files (workspace_id, kind, purpose, storage_path, mime_type, size_bytes, request_id, model_slug)
     values ((select v from ids where k = 'ws'), 'image', 'generated', (select v from ids where k = 'ws')::text || '/images/c.mp4', 'video/mp4', 10, gen_random_uuid(), 'm') $$,
  '23514', null, 'nor an image file a video type');
select ok(
  (select file_size_limit = 52428800 and allowed_mime_types @> array['video/mp4', 'video/webm', 'video/quicktime', 'audio/wav', 'image/png'] and not public from storage.buckets where id = 'ai-media'),
  'the private bucket takes videos up to 50 MB, as well as audio and images');

-- ── Jobs: what can be stored ──────────────────────────────────────────
insert into ids values ('j1', gen_random_uuid()), ('j2', gen_random_uuid()), ('j3', gen_random_uuid()), ('j4', gen_random_uuid());
insert into ai_jobs (id, workspace_id, request_id, kind, model_slug, requested_model, input)
values ((select v from ids where k = 'j1'), (select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'mock-video', 'mock-video', '{"prompt":"a"}');
select is((select status || ' ' || attempts || ' ' || max_attempts from ai_jobs where id = (select v from ids where k = 'j1')), 'queued 0 4', 'a new job is queued, with four tries');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, model_slug, requested_model, input)
     values ((select v from ids where k = 'ws'), gen_random_uuid(), 'video_editing', 'm', 'm', '{}') $$,
  '23514', null, 'only known kinds of job');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, status, model_slug, requested_model, input)
     values ((select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'succeeded', 'm', 'm', '{}') $$,
  '23514', null, 'a finished job has a finish time');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, model_slug, requested_model, input, finished_at)
     values ((select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'm', 'm', '{}', now()) $$,
  '23514', null, 'and an unfinished one has none');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, model_slug, requested_model, input)
     values ((select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'm', 'm', '"text"') $$,
  '23514', null, 'input is an object');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, model_slug, requested_model, input)
     values ((select v from ids where k = 'ws'), (select request_id from ai_jobs where id = (select v from ids where k = 'j1')), 'video_generation', 'm', 'm', '{}') $$,
  '23505', null, 'one job per request');

-- ── Who can see and change them ───────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'own'));
select is((select count(*)::int from ai_jobs where workspace_id = (select v from ids where k = 'ws')), 1, 'a workspace owner sees its jobs');
select throws_ok($$ update ai_jobs set status = 'cancelled', finished_at = now() $$, '42501', null, 'nobody signed in can change a job');
select throws_ok(
  $$ insert into ai_jobs (workspace_id, request_id, kind, model_slug, requested_model, input)
     values ((select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'm', 'm', '{}') $$,
  '42501', null, 'or create one');
select throws_ok($$ select * from claim_ai_job((select v from ids where k = 'j1'), 60) $$, '42501', null, 'or claim one');
select throws_ok($$ select * from claim_due_ai_jobs(10, 60) $$, '42501', null, 'or claim due ones');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'mem'));
select is((select count(*)::int from ai_jobs where workspace_id = (select v from ids where k = 'ws')), 0, 'members don''t see API jobs');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'out'));
select is((select count(*)::int from ai_jobs where workspace_id = (select v from ids where k = 'ws')), 0, 'outsiders see none');
select pg_temp.reset_role();

-- ── Claiming ──────────────────────────────────────────────────────────
select is((select count(*)::int from claim_ai_job((select v from ids where k = 'j1'), 60)), 1, 'a due job is claimed');
select is((select count(*)::int from claim_ai_job((select v from ids where k = 'j1'), 60)), 0, 'and can''t be claimed twice while the lease lasts');
-- A worker that died: its lease ran out without the step finishing.
update ai_jobs set locked_until = now() - interval '1 second' where id = (select v from ids where k = 'j1');
-- Not due yet, and finished: neither is claimed.
insert into ai_jobs (id, workspace_id, request_id, kind, model_slug, requested_model, input, run_after)
values ((select v from ids where k = 'j2'), (select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'm', 'm', '{}', now() + interval '1 hour');
insert into ai_jobs (id, workspace_id, request_id, kind, status, model_slug, requested_model, input, finished_at)
values ((select v from ids where k = 'j3'), (select v from ids where k = 'ws'), gen_random_uuid(), 'video_generation', 'cancelled', 'm', 'm', '{}', now());
select is(
  (select array_agg(id) from claim_due_ai_jobs(50, 60) where workspace_id = (select v from ids where k = 'ws')),
  array[(select v from ids where k = 'j1')],
  'the sweeper takes due jobs only, including one whose worker died');
select is((select attempts::int from ai_jobs where id = (select v from ids where k = 'j1')), 1, 'a lease that ran out counts as a failed try');
select throws_ok($$ select * from claim_due_ai_jobs(10, 5) $$, '22023', null, 'leases are 10 seconds to 15 minutes');

select * from finish();
rollback;
