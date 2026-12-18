-- Registration policy: modes, invitations, capacity, approved domains, waitlist,
-- admin status changes. Policy is enforced by triggers on auth.users, so these
-- tests insert into auth.users exactly as Supabase Auth does on sign-up.
begin;
create extension if not exists pgtap with schema extensions;
select plan(31);

create function pg_temp.signup(p_email text, p_token text default null) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, raw_app_meta_data, created_at, updated_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x',
          jsonb_strip_nulls(jsonb_build_object('full_name', 'Test', 'invite_token', p_token)), '{}'::jsonb, now(), now());
  return v;
end $$;
create function pg_temp.verify(p_user uuid) returns text language plpgsql as $$
begin
  update auth.users set email_confirmed_at = now() where id = p_user;
  return (select account_status::text from public.profiles where id = p_user);
end $$;
create function pg_temp.invite(p_token text, p_max int default 1, p_expires timestamptz default null, p_email text default null, p_cohort text default null)
returns uuid language sql as $$
  insert into public.invitations (token_hash, token_hint, max_uses, expires_at, email, cohort)
  values (public.hash_token(p_token), left(p_token, 6), p_max, p_expires, p_email, p_cohort) returning id;
$$;
create function pg_temp.settings(p_mode text, p_capacity int default null, p_domains text[] default '{}', p_waitlist boolean default true, p_enabled boolean default true)
returns void language sql as $$
  update public.registration_settings set mode = p_mode::public.registration_mode, capacity = p_capacity,
    allowed_domains = p_domains, waitlist_enabled = p_waitlist, registration_enabled = p_enabled where id;
$$;

-- ── Open ─────────────────────────────────────────────────────────────────
select pg_temp.settings('open');
select is(pg_temp.verify(pg_temp.signup('open1@x.test')), 'active', 'open: a verified sign-up is active');
select is((select account_status::text from profiles where email = 'open1@x.test'), 'active', 'open: status is stored');
select is((select account_status::text from profiles p join auth.users u on u.id = p.id where u.email = 'open1@x.test'), 'active', 'open: profile created by trigger');

-- ── Registration paused ──────────────────────────────────────────────────
select pg_temp.settings('open', p_enabled => false);
select throws_ok($$ select pg_temp.signup('closed@x.test') $$, 'P0001', 'registration_closed', 'paused: sign-ups are refused');

-- ── Invite-only ──────────────────────────────────────────────────────────
select pg_temp.settings('invite_only');
select throws_ok($$ select pg_temp.signup('noinv@x.test') $$, 'P0001', 'invitation_required', 'invite-only: sign-up without an invitation is refused');
select throws_ok($$ select pg_temp.signup('badinv@x.test', 'this-token-does-not-exist-123') $$, 'P0001', 'invitation_invalid', 'invite-only: unknown invitation is refused');

select pg_temp.invite('single-use-token-aaaaaaaa', 1, null, null, 'beta-1');
select is(pg_temp.verify(pg_temp.signup('inv1@x.test', 'single-use-token-aaaaaaaa')), 'active', 'invite-only: valid invitation grants access after verification');
select is((select use_count from invitations where token_hint = 'single'), 1, 'invitation use is counted');
select is((select cohort from profiles where email = 'inv1@x.test'), 'beta-1', 'invitation cohort is applied to the account');
select is((select count(*)::int from invitation_redemptions r join profiles p on p.id = r.user_id where p.email = 'inv1@x.test'), 1, 'redemption is recorded');
select is((select raw_user_meta_data ? 'invite_token' from auth.users where email = 'inv1@x.test'), false, 'the raw invitation token is not kept in user metadata');
select throws_ok($$ select pg_temp.signup('inv2@x.test', 'single-use-token-aaaaaaaa') $$, 'P0001', 'invitation_invalid', 'single-use invitation cannot be used twice');

select pg_temp.invite('expired-token-bbbbbbbbbb', 5, now() - interval '1 day');
select throws_ok($$ select pg_temp.signup('exp@x.test', 'expired-token-bbbbbbbbbb') $$, 'P0001', 'invitation_invalid', 'expired invitation is refused');

select pg_temp.invite('revoked-token-cccccccccc', 5);
update invitations set revoked_at = now() where token_hint = 'revoke';
select throws_ok($$ select pg_temp.signup('rev@x.test', 'revoked-token-cccccccccc') $$, 'P0001', 'invitation_invalid', 'revoked invitation is refused');

select pg_temp.invite('email-bound-token-ddddddd', 1, null, 'right@x.test');
select throws_ok($$ select pg_temp.signup('wrong@x.test', 'email-bound-token-ddddddd') $$, 'P0001', 'invitation_invalid', 'email-restricted invitation refuses other addresses');
select lives_ok($$ select pg_temp.signup('right@x.test', 'email-bound-token-ddddddd') $$, 'email-restricted invitation accepts its address');

select pg_temp.invite('reusable-token-eeeeeeeeee', null);
select lives_ok($$ select pg_temp.signup('r1@x.test', 'reusable-token-eeeeeeeeee'); select pg_temp.signup('r2@x.test', 'reusable-token-eeeeeeeeee'); select pg_temp.signup('r3@x.test', 'reusable-token-eeeeeeeeee') $$,
  'reusable invitation with no limit works repeatedly');
select is((select use_count from invitations where token_hint = 'reusab'), 3, 'reusable invitation counts every use');

-- ── Controlled Early Access ─────────────────────────────────────────────
-- Capacity counts active non-admin accounts. Set it to exactly the current count + 1.
select pg_temp.settings('controlled', (select count(*)::int + 1 from profiles where account_status = 'active' and platform_role = 'user'));
select is(pg_temp.verify(pg_temp.signup('cap1@x.test')), 'active', 'controlled: within capacity, access is automatic');
select is(pg_temp.verify(pg_temp.signup('cap2@x.test')), 'waitlisted', 'controlled: over capacity, the account is waitlisted');
select pg_temp.invite('over-capacity-token-fffff', 1);
select is(pg_temp.verify(pg_temp.signup('cap3@x.test', 'over-capacity-token-fffff')), 'active', 'controlled: an invitation bypasses capacity');

select pg_temp.settings('controlled', null, array['approved.test']);
select is(pg_temp.verify(pg_temp.signup('person@approved.test')), 'active', 'controlled: approved domain gets instant access');
select is(pg_temp.verify(pg_temp.signup('person@other.test')), 'waitlisted', 'controlled: other domains join the waitlist');

select pg_temp.settings('controlled', null, array['approved.test'], false);
select throws_ok($$ select pg_temp.signup('turned@away.test') $$, 'P0001', 'domain_not_allowed', 'controlled without waitlist: ineligible sign-ups are refused');

-- ── Mode change applies to the next decision ────────────────────────────
select pg_temp.settings('controlled', 0);
create temp table pending as select pg_temp.signup('switch@x.test') as id;
select pg_temp.settings('open');
select is(pg_temp.verify((select id from pending)), 'active', 'mode change takes effect for the next verification, without a deploy');

-- ── The public refusal check reveals policy, not team invitations ───────
select pg_temp.settings('invite_only');
insert into workspace_invitations (workspace_id, email, role, token_hash, invited_by, expires_at)
select w.id, 'teamjoin@x.test', 'member', public.hash_token('team-token-xxxxxxxxxxxx'), m.user_id, now() + interval '1 day'
from workspaces w join workspace_members m on m.workspace_id = w.id limit 1;
set local role anon;
select is(registration_refusal_public('teamjoin@x.test'), 'invitation_required', 'public check does not reveal that an address has a team invitation');
select throws_ok($$ select registration_refusal('teamjoin@x.test') $$, '42501', null, 'the internal check is not callable by visitors');
reset role;
select pg_temp.settings('open');

-- ── Admin actions ───────────────────────────────────────────────────────
create temp table adm as select pg_temp.signup('admin@x.test') as id;
select pg_temp.verify((select id from adm));
select grant_platform_admin('admin@x.test');
grant select on adm to authenticated;
select set_config('request.jwt.claims', jsonb_build_object('sub', (select id from adm), 'role', 'authenticated')::text, true);
set local role authenticated;
select is((admin_set_account_status((select id from profiles where email = 'person@other.test'), 'active')).account_status::text, 'active', 'admin can grant access to a waitlisted account');
select throws_ok($$ select admin_set_account_status((select id from adm), 'suspended') $$, 'P0001', 'cannot_change_own_status', 'admin cannot change their own status');
select throws_ok($$ select admin_set_account_status((select id from profiles where email = 'right@x.test'), 'active') $$, 'P0001', 'not_verified', 'admin cannot skip email verification');
select is((select count(*)::int from audit_logs where action = 'user.activated'), 1, 'admin status changes are audited');
reset role;

select * from finish();
rollback;
