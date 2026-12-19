-- Settings phase 4: two-step verification in every access rule, signed-in
-- sessions, server-only helpers and account deletion checks.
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
create function pg_temp.act_as(p_user uuid, p_aal text default 'aal1') returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated', 'aal', p_aal)::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.reset_role() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon, service_role;
create function pg_temp.id(p text) returns uuid language sql stable as $$ select v from ids where k = p $$;
grant execute on all functions in schema pg_temp to authenticated, anon;

update registration_settings set mode = 'open';
insert into ids values ('a', pg_temp.new_user('a@sec.test')), ('b', pg_temp.new_user('b@sec.test')), ('m', pg_temp.new_user('m@sec.test'));
select pg_temp.act_as(pg_temp.id('a'));
insert into ids values ('ws', create_workspace('Secure Co'));
insert into ids values ('solo', create_workspace('Just Me'));
select pg_temp.act_as(pg_temp.id('b'));
insert into ids values ('wsb', create_workspace('B Co'));
select pg_temp.reset_role();
insert into workspace_members (workspace_id, user_id, role) values (pg_temp.id('ws'), pg_temp.id('m'), 'member');
-- Two sessions for A, one for B.
insert into ids values ('sa1', gen_random_uuid()), ('sa2', gen_random_uuid()), ('sb', gen_random_uuid());
insert into auth.sessions (id, user_id, created_at, updated_at, aal, user_agent) values
  (pg_temp.id('sa1'), pg_temp.id('a'), now(), now(), 'aal1', 'Mozilla/5.0 (Macintosh) Chrome/140'),
  (pg_temp.id('sa2'), pg_temp.id('a'), now(), now(), 'aal1', 'Mozilla/5.0 (iPhone) Safari/605'),
  (pg_temp.id('sb'), pg_temp.id('b'), now(), now(), 'aal1', null);

-- ── Without a second factor, nothing changes ─────────────────────────────
select pg_temp.act_as(pg_temp.id('a'));
select ok(mfa_satisfied(), 'no factor: satisfied with a password session');
select is((select count(*) from workspaces)::int, 2, 'no factor: workspaces readable');

-- ── With a verified factor, a password-only session gets nothing ─────────
select pg_temp.reset_role();
insert into auth.mfa_factors (id, user_id, friendly_name, factor_type, status, created_at, updated_at, secret)
values (gen_random_uuid(), pg_temp.id('a'), 'Phone', 'totp', 'verified', now(), now(), 'JBSWY3DPEHPK3PXP');
select pg_temp.act_as(pg_temp.id('a'), 'aal1');
select ok(not mfa_satisfied(), 'factor + aal1: not satisfied');
select ok(not is_active_user(), 'factor + aal1: not an active user');
select ok(not is_workspace_member(pg_temp.id('ws')), 'factor + aal1: not a member');
select ok(not has_workspace_role(pg_temp.id('ws'), array['owner']::workspace_role[]), 'factor + aal1: no role');
select is((select count(*) from workspaces)::int, 0, 'factor + aal1: no workspaces');
select is((select count(*) from my_sessions())::int, 0, 'factor + aal1: sessions hidden');
select throws_ok(format('select revoke_my_session(%L)', pg_temp.id('sa2')), '42501', 'not_allowed', 'factor + aal1: can''t sign out other sessions');
select is(account_deletion_check(), null, 'factor + aal1: no deletion details');

select pg_temp.act_as(pg_temp.id('a'), 'aal2');
select ok(mfa_satisfied(), 'factor + aal2: satisfied');
select is((select count(*) from workspaces)::int, 2, 'factor + aal2: workspaces readable');

-- ── Sessions ─────────────────────────────────────────────────────────────
select is((select count(*) from my_sessions())::int, 2, 'my_sessions lists only my own sessions');
select ok(not revoke_my_session(pg_temp.id('sb')), 'someone else''s session can''t be signed out');
select pg_temp.reset_role();
select is((select count(*) from auth.sessions where id = pg_temp.id('sb'))::int, 1, 'their session is still there');
select pg_temp.act_as(pg_temp.id('a'), 'aal2');
select ok(revoke_my_session(pg_temp.id('sa2')), 'my other session is signed out');
select pg_temp.reset_role();
select is((select count(*) from audit_logs where action = 'session.revoked' and target_id = pg_temp.id('sa2')::text)::int, 1, 'and it is recorded');

-- ── Account deletion check ───────────────────────────────────────────────
select pg_temp.act_as(pg_temp.id('a'), 'aal2');
select is(account_deletion_check() -> 'shared' -> 0 ->> 'name', 'Secure Co', 'a workspace others use blocks deletion');
select is(account_deletion_check() -> 'solo' -> 0 ->> 'name', 'Just Me', 'a workspace only I use goes with the account');

-- ── Server-only helpers ──────────────────────────────────────────────────
select throws_ok(format('select * from workspace_storage_objects(%L)', pg_temp.id('wsb')), '42501', null, 'people can''t list a workspace''s files');
select throws_ok(format('select end_user_sessions(%L)', pg_temp.id('b')), '42501', null, 'people can''t end someone''s sessions');
select pg_temp.reset_role();
select ok(not exists (select 1 from storage.buckets where id = 'profile-media' and public), 'the picture bucket is private');

select * from finish();
rollback;
