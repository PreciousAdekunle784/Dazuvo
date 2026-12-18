-- Model registry, routing settings, usage records and per-person AI preferences.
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
insert into ids values ('amy', pg_temp.new_user('amy@ai.test')), ('root', pg_temp.new_user('root@ai.test'));
update profiles set platform_role = 'admin' where id = (select v from ids where k = 'root');

insert into ai_models (id, provider, model_id, slug, display_name, category, enabled)
values ('00000000-0000-4000-b000-000000000001', 'dazuvo', 'db-fast', 'db-fast', 'DB Fast', 'fast', true),
       ('00000000-0000-4000-b000-000000000002', 'dazuvo', 'db-secret', 'db-secret', 'DB Hidden', 'reasoning', false);
insert into ai_requests (kind, provider, model, status, user_id) values ('chat', 'dazuvo', 'db-fast', 'ok', (select v from ids where k = 'amy'));

-- ── People: read only what's switched on, change nothing ───────────────
select pg_temp.act_as((select v from ids where k = 'amy'));
select is((select count(*)::int from ai_models where id::text like '00000000-0000-4000-b000-%'), 1, 'people see enabled models only');
select is((select count(*)::int from ai_models where model_id = 'db-secret'), 0, 'switched-off models are invisible to people');
update ai_models set model_id = 'hijacked', enabled = true where id = '00000000-0000-4000-b000-000000000001';
select pg_temp.reset_role();
select is((select model_id from ai_models where id = '00000000-0000-4000-b000-000000000001'), 'db-fast', 'people cannot change a model');
select pg_temp.act_as((select v from ids where k = 'amy'));
select throws_ok(
  $$ insert into ai_models (provider, model_id, slug, display_name, category) values ('dazuvo', 'mine', 'mine', 'Mine', 'fast') $$,
  '42501', null, 'people cannot register models');
select is((select count(*)::int from ai_settings), 0, 'people cannot read routing settings');
update ai_settings set auto_enabled = false;
select throws_ok($$ delete from ai_settings $$, '42501', null, 'nobody deletes the settings row through the API');
select is((select count(*)::int from ai_requests), 0, 'people cannot read usage records, even their own');
select throws_ok(
  $$ insert into ai_requests (kind, provider, model, status) values ('chat', 'dazuvo', 'x', 'ok') $$,
  '42501', null, 'people cannot write usage records');
select pg_temp.reset_role();
select is((select auto_enabled from ai_settings), true, 'people cannot change routing');

-- ── People: their own preferences, within allowed values ───────────────
select pg_temp.act_as((select v from ids where k = 'amy'));
select lives_ok(
  $$ update profiles set preferred_model = '00000000-0000-4000-b000-000000000001', voice_name = 'ember', speak_replies = false, dictation_autosend = true, voice_auto_end = false, motion = 'reduce' where id = auth.uid() $$,
  'people can set their own AI and voice preferences');
select throws_ok(
  $$ update profiles set preferred_model = 'gpt-anything' where id = auth.uid() $$,
  '23514', null, 'a preferred model is Auto or a model reference, nothing else');
select throws_ok(
  $$ update profiles set motion = 'fast' where id = auth.uid() $$,
  '23514', null, 'motion is system or reduce');
update profiles set voice_name = 'slate', motion = 'reduce' where id = (select v from ids where k = 'root');
select pg_temp.reset_role();
select is((select voice_name from profiles where id = (select v from ids where k = 'root')), null, 'people cannot change someone else''s preferences');

-- ── Conversations remember their model; replies record theirs ──────────
select pg_temp.act_as((select v from ids where k = 'amy'));
insert into ids values ('ws', create_workspace('AI Co'));
insert into conversations (workspace_id, title, model_selection)
values ((select v from ids where k = 'ws'), 'Model test', '00000000-0000-4000-b000-000000000001')
returning id as conv \gset
insert into ids values ('conv', :'conv');
select throws_ok(
  $$ update conversations set model_selection = 'some-model' where id = (select v from ids where k = 'conv') $$,
  '23514', null, 'a conversation''s model is Auto or a model reference');
select lives_ok(
  $$ update conversations set model_selection = 'auto' where id = (select v from ids where k = 'conv') $$,
  'the owner can change their conversation''s model');
select throws_ok(
  $$ insert into messages (conversation_id, role, content, model_ref) values ((select v from ids where k = 'conv'), 'user', 'x', '00000000-0000-4000-b000-000000000001') $$,
  '42501', null, 'people cannot claim a model wrote their message');
select throws_ok(
  $$ insert into messages (conversation_id, role, content, routing) values ((select v from ids where k = 'conv'), 'user', 'x', 'chosen') $$,
  '42501', null, 'people cannot write routing records');
select pg_temp.reset_role();

-- ── Administrators: manage, and every change is audited ────────────────
select pg_temp.act_as((select v from ids where k = 'root'));
select is((select count(*)::int from ai_models where id::text like '00000000-0000-4000-b000-%'), 2, 'admins see every model, switched off or not');
update ai_models set enabled = true where id = '00000000-0000-4000-b000-000000000002';
select is((select enabled from ai_models where id = '00000000-0000-4000-b000-000000000002'), true, 'admins can switch models on');
update ai_settings set long_prompt_chars = 900, updated_by = auth.uid();
select is((select long_prompt_chars from ai_settings), 900, 'admins can change routing');
select is((select count(*)::int from ai_requests where model = 'db-fast'), 1, 'admins can read usage');
select pg_temp.reset_role();
select ok(exists (select 1 from audit_logs where action = 'ai_model.updated' and target_id = '00000000-0000-4000-b000-000000000002'), 'model changes are audited');
select ok(exists (select 1 from audit_logs where action = 'ai_settings.updated'), 'routing changes are audited');
select throws_ok(
  $$ update ai_settings set long_prompt_chars = 10 $$,
  '23514', null, 'the long-message threshold stays within bounds');

select * from finish();
rollback;
