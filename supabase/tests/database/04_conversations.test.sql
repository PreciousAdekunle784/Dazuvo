-- Conversations: privacy, provenance of assistant messages, attachments.
begin;
create extension if not exists pgtap with schema extensions;
select plan(17);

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
insert into ids values ('ann', pg_temp.new_user('ann@c.test')), ('ben', pg_temp.new_user('ben@c.test')), ('out', pg_temp.new_user('out@x.test'));

-- Ann's workspace, with Ben as a member; an outsider has their own.
select pg_temp.act_as((select v from ids where k = 'ann'));
insert into ids values ('ws', create_workspace('Conversation Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'ben'), 'member');
select pg_temp.act_as((select v from ids where k = 'out'));
insert into ids values ('ws_out', create_workspace('Elsewhere'));
select pg_temp.reset_role();

-- ── Starting conversations ─────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'ann'));
insert into conversations (workspace_id, title, created_by)
values ((select v from ids where k = 'ws'), 'Pricing review', (select v from ids where k = 'ben'))
returning id as conv \gset
insert into ids values ('conv', :'conv');
select is((select created_by from conversations where id = (select v from ids where k = 'conv')), (select v from ids where k = 'ann'),
  'the creator is always the caller, whatever the request says');
select lives_ok(
  $$ insert into messages (conversation_id, role, content) values ((select v from ids where k = 'conv'), 'user', 'How should we price the new plan?') $$,
  'owner can add their own message');
select throws_ok(
  $$ insert into messages (conversation_id, role, content) values ((select v from ids where k = 'conv'), 'assistant', 'Fabricated answer') $$,
  '42501', null, 'people cannot write assistant messages');
select throws_ok(
  $$ insert into messages (conversation_id, role, content, sources) values ((select v from ids where k = 'conv'), 'user', 'x', '[{"url":"https://e.test"}]') $$,
  '42501', null, 'people cannot attach provider sources to their own messages');
select throws_ok(
  $$ update messages set content = 'edited' where conversation_id = (select v from ids where k = 'conv') $$,
  '42501', null, 'messages cannot be edited after they are written');
select throws_ok(
  $$ update conversations set created_by = auth.uid() where id = (select v from ids where k = 'conv') $$,
  '42501', null, 'ownership cannot be changed');
select throws_ok(
  $$ insert into conversations (workspace_id, title) values ((select v from ids where k = 'ws_out'), 'Intrusion') $$,
  '42501', null, 'cannot start a conversation in a workspace you are not a member of');
update conversations set title = 'Pricing review: 2027', saved_at = now() where id = (select v from ids where k = 'conv');
select is((select title from conversations where id = (select v from ids where k = 'conv')), 'Pricing review: 2027', 'owner can rename and save');
select pg_temp.reset_role();

-- ── Privacy ────────────────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'ben'));
select is((select count(*)::int from conversations where id = (select v from ids where k = 'conv')), 0, 'a teammate cannot see someone else''s conversation');
select is((select count(*)::int from messages where conversation_id = (select v from ids where k = 'conv')), 0, 'a teammate cannot read someone else''s messages');
select throws_ok(
  $$ insert into messages (conversation_id, role, content) values ((select v from ids where k = 'conv'), 'user', 'Sneaking in') $$,
  '42501', null, 'a teammate cannot write into someone else''s conversation');
delete from conversations where id = (select v from ids where k = 'conv');
select pg_temp.reset_role();
select is((select count(*)::int from conversations where id = (select v from ids where k = 'conv')), 1, 'a teammate cannot delete someone else''s conversation');

-- ── Server-written replies and ordering ────────────────────────────────
update conversations set last_message_at = now() - interval '1 day' where id = (select v from ids where k = 'conv');
insert into messages (conversation_id, role, content, provider, model) values ((select v from ids where k = 'conv'), 'assistant', 'Reply', 'test', 'test-model');
select ok((select last_message_at > now() - interval '1 minute' from conversations where id = (select v from ids where k = 'conv')),
  'a new message moves the conversation to the top of history');
insert into messages (conversation_id, role, content, status) values ((select v from ids where k = 'conv'), 'assistant', '', 'streaming');
select throws_ok(
  $$ insert into messages (conversation_id, role, content, status) values ((select v from ids where k = 'conv'), 'assistant', '', 'streaming') $$,
  '23505', null, 'only one reply can be generated at a time in a conversation');

-- ── Suspension and removal ─────────────────────────────────────────────
delete from workspace_members where workspace_id = (select v from ids where k = 'ws') and user_id = (select v from ids where k = 'ann');
select pg_temp.act_as((select v from ids where k = 'ann'));
select is((select count(*)::int from conversations where id = (select v from ids where k = 'conv')), 0, 'leaving a workspace removes access to its conversations');
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws'), (select v from ids where k = 'ann'), 'owner');

-- ── Deleting ───────────────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'ann'));
delete from conversations where id = (select v from ids where k = 'conv');
select is((select count(*)::int from conversations where id = (select v from ids where k = 'conv')), 0, 'owner can delete their conversation');
select pg_temp.reset_role();
select is((select count(*)::int from messages where conversation_id = (select v from ids where k = 'conv')), 0, 'deleting a conversation deletes its messages');

select * from finish();
rollback;
