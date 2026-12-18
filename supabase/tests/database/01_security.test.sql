-- Row-level security, privilege escalation and workspace isolation.
-- Run with: npm run db:test   (supabase test db)
begin;
create extension if not exists pgtap with schema extensions;
select plan(34);

-- ── Fixtures ─────────────────────────────────────────────────────────────
-- Users are created through auth.users so the real triggers run.
create function pg_temp.new_user(p_email text, p_verified boolean default true) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x',
          jsonb_build_object('full_name', split_part(p_email, '@', 1)), '{}'::jsonb, now(), now());
  if p_verified then update auth.users set email_confirmed_at = now() where id = v; end if;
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

insert into ids values ('alice', pg_temp.new_user('alice@a.test')), ('bob', pg_temp.new_user('bob@b.test')),
                       ('carol', pg_temp.new_user('carol@a.test')), ('dave', pg_temp.new_user('dave@d.test', false));

-- ── Accounts ─────────────────────────────────────────────────────────────
select is((select account_status::text from profiles where id = (select v from ids where k = 'alice')), 'active',
  'verified sign-up in Controlled Early Access with no limits is active');
select is((select account_status::text from profiles where id = (select v from ids where k = 'dave')), 'pending_verification',
  'unverified sign-up stays pending verification');

-- Alice creates a workspace and adds Carol as a member (via an accepted invitation).
select pg_temp.act_as((select v from ids where k = 'alice'));
insert into ids values ('ws_a', create_workspace('Alice Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws_a'), (select v from ids where k = 'carol'), 'member');
select pg_temp.act_as((select v from ids where k = 'bob'));
insert into ids values ('ws_b', create_workspace('Bob Ltd'));

-- ── Workspace isolation (Bob is an outsider to Alice Co) ─────────────────
select is((select count(*)::int from workspaces where id = (select v from ids where k = 'ws_a')), 0, 'outsider cannot read another workspace');
select is((select count(*)::int from business_profiles where workspace_id = (select v from ids where k = 'ws_a')), 0, 'outsider cannot read another workspace''s business profile');
select is((select count(*)::int from workspace_members where workspace_id = (select v from ids where k = 'ws_a')), 0, 'outsider cannot list another workspace''s members');
select is((select count(*)::int from profiles where id = (select v from ids where k = 'alice')), 0, 'outsider cannot read profiles of people they share no workspace with');
select throws_ok(
  $$ insert into projects (workspace_id, name) values ((select v from ids where k = 'ws_a'), 'Intrusion') $$,
  '42501', null, 'outsider cannot create a project in another workspace');
select throws_ok(
  $$ insert into knowledge_items (workspace_id, kind, title) values ((select v from ids where k = 'ws_a'), 'note', 'x') $$,
  '42501', null, 'outsider cannot write to another workspace''s Business Brain');
update business_profiles set description = 'pwned' where workspace_id = (select v from ids where k = 'ws_a');
select pg_temp.reset_role();
select is((select description from business_profiles where workspace_id = (select v from ids where k = 'ws_a')), null, 'outsider update to another workspace affects no rows');

-- ── Privilege escalation ────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'bob'));
select throws_ok($$ update profiles set platform_role = 'admin' where id = auth.uid() $$, '42501', null, 'user cannot make themselves platform admin');
select throws_ok($$ update profiles set account_status = 'active' where id = auth.uid() $$, '42501', null, 'user cannot change their own account status');
select throws_ok(
  $$ insert into workspace_members (workspace_id, user_id, role) values ((select v from ids where k = 'ws_a'), auth.uid(), 'owner') $$,
  '42501', null, 'user cannot add themselves to a workspace');
select throws_ok($$ select grant_platform_admin('bob@b.test') $$, '42501', null, 'user cannot call the admin provisioning function');
select throws_ok($$ select admin_set_account_status((select v from ids where k = 'alice'), 'suspended') $$, '42501', null, 'non-admin cannot suspend accounts');
select throws_ok($$ select admin_overview() $$, '42501', null, 'non-admin cannot read the admin overview');
select is((select count(*)::int from registration_settings), 0, 'non-admin cannot read registration settings');
select is((select count(*)::int from invitations), 0, 'non-admin cannot read invitations');
select is((select count(*)::int from audit_logs where scope = 'platform'), 0, 'non-admin cannot read the platform audit log');
update registration_settings set mode = 'open';
select pg_temp.reset_role();
select is((select mode::text from registration_settings), 'controlled', 'non-admin update to registration settings has no effect');

-- ── Roles inside a workspace (Carol is a member of Alice Co) ─────────────
select pg_temp.act_as((select v from ids where k = 'carol'));
select is((select count(*)::int from workspaces where id = (select v from ids where k = 'ws_a')), 1, 'member can read their workspace');
select throws_ok($$ select set_member_role((select v from ids where k = 'ws_a'), auth.uid(), 'admin') $$, '42501', null, 'member cannot promote themselves');
select throws_ok($$ select set_member_role((select v from ids where k = 'ws_a'), (select v from ids where k = 'alice'), 'member') $$, '42501', null, 'member cannot demote the owner');
update workspaces set name = 'Renamed by member' where id = (select v from ids where k = 'ws_a');
select pg_temp.reset_role();
select is((select name from workspaces where id = (select v from ids where k = 'ws_a')), 'Alice Co', 'member cannot rename the workspace');

select pg_temp.act_as((select v from ids where k = 'alice'));
select throws_ok($$ select set_member_role((select v from ids where k = 'ws_a'), (select v from ids where k = 'carol'), 'owner') $$, 'P0001', 'cannot_assign_owner', 'owner role cannot be handed out');
select lives_ok($$ select set_member_role((select v from ids where k = 'ws_a'), (select v from ids where k = 'carol'), 'admin') $$, 'owner can promote a member to admin');
select pg_temp.reset_role();

-- ── Unverified accounts ─────────────────────────────────────────────────
select pg_temp.act_as((select v from ids where k = 'dave'));
select throws_ok($$ select create_workspace('Dave Inc') $$, '42501', null, 'unverified account cannot create a workspace');
select pg_temp.reset_role();

-- ── Storage isolation ───────────────────────────────────────────────────
insert into storage.objects (bucket_id, name, owner_id) values ('workspace-files', (select v from ids where k = 'ws_a')::text || '/document/x/file.pdf', (select v from ids where k = 'alice')::text);
select pg_temp.act_as((select v from ids where k = 'bob'));
select is((select count(*)::int from storage.objects where bucket_id = 'workspace-files' and name like (select v from ids where k = 'ws_a')::text || '/%'), 0, 'outsider cannot see another workspace''s files');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('workspace-files', (select v from ids where k = 'ws_a')::text || '/document/y/evil.pdf') $$,
  '42501', null, 'outsider cannot upload into another workspace''s folder');
select pg_temp.reset_role();
select pg_temp.act_as((select v from ids where k = 'carol'));
select is((select count(*)::int from storage.objects where bucket_id = 'workspace-files' and name like (select v from ids where k = 'ws_a')::text || '/%'), 1, 'member can see their workspace''s files');
select throws_ok(
  $$ insert into storage.objects (bucket_id, name) values ('workspace-files', (select v from ids where k = 'ws_a')::text || '/document/z/unregistered.pdf') $$,
  '42501', null, 'member cannot upload to a path that was not registered as a pending asset');
select pg_temp.reset_role();

-- ── Anonymous visitors ──────────────────────────────────────────────────
set local role anon;
select is((select count(*)::int from profiles), 0, 'anonymous visitors cannot read profiles');
select is((select count(*)::int from workspaces), 0, 'anonymous visitors cannot read workspaces');
select lives_ok($$ select get_registration_policy() $$, 'anonymous visitors can read the public registration policy');
select is(check_invitation('not-a-real-token-at-all'), 'not_found', 'invitation check reveals only a status');
reset role;

select * from finish();
rollback;
