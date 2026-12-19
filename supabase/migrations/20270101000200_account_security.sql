-- Profile pictures, signed-in sessions and two-step verification.
-- Safe to run more than once.

-- ───────────────────────── Profile pictures ─────────────────────────
-- Private. Only the server writes here, after checking the image and re-encoding
-- it (which also removes its metadata), and pictures are served through an
-- authenticated route that checks the viewer may see them. No storage policies
-- are needed: people never read or write this bucket directly.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('profile-media', 'profile-media', false, 1048576, array['image/webp'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- ───────────────────────── Two-step verification ─────────────────────────
-- True unless the signed-in person has a verified second factor and this session
-- hasn't used it. Folded into the helpers every access rule uses, so a session
-- that has only passed the password step can't read workspace data, whether it
-- goes through DAZUVO or calls the database API directly.
create or replace function public.mfa_satisfied()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
    or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified');
$$;
revoke execute on function public.mfa_satisfied() from public, anon;
grant execute on function public.mfa_satisfied() to authenticated;

create or replace function public.is_active_user()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p where p.id = auth.uid() and p.account_status = 'active'
  ) and public.mfa_satisfied();
$$;

create or replace function public.is_platform_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.platform_role = 'admin' and p.account_status = 'active'
  ) and public.mfa_satisfied();
$$;

create or replace function public.is_workspace_member(ws uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = ws and m.user_id = auth.uid() and p.account_status = 'active'
  ) and public.mfa_satisfied();
$$;

create or replace function public.has_workspace_role(ws uuid, roles public.workspace_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from public.workspace_members m
    join public.profiles p on p.id = m.user_id
    where m.workspace_id = ws and m.user_id = auth.uid() and m.role = any (roles) and p.account_status = 'active'
  ) and public.mfa_satisfied();
$$;

-- ───────────────────────── Sessions ─────────────────────────
-- The caller's own signed-in sessions, from Supabase Auth's records. Nothing about
-- anyone else's sessions, and no tokens.
create or replace function public.my_sessions()
returns table (id uuid, created_at timestamptz, last_active_at timestamptz, user_agent text, ip text, aal text)
language sql stable security definer set search_path = '' as $$
  select s.id, s.created_at, coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at), left(s.user_agent, 300), host(s.ip), s.aal::text
  from auth.sessions s
  where s.user_id = auth.uid() and (s.not_after is null or s.not_after > now()) and public.mfa_satisfied()
  order by coalesce(s.refreshed_at at time zone 'UTC', s.updated_at, s.created_at) desc
  limit 50;
$$;
revoke execute on function public.my_sessions() from public, anon;
grant execute on function public.my_sessions() to authenticated;

-- Signs out one of the caller's own sessions (its refresh tokens go with it).
create or replace function public.revoke_my_session(p_session uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  if auth.uid() is null or not public.mfa_satisfied() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from auth.sessions where id = p_session and user_id = auth.uid();
  get diagnostics v_count = row_count;
  if v_count > 0 then
    perform public.write_audit('platform', null, 'session.revoked', 'session', p_session::text, '{}'::jsonb);
  end if;
  return v_count > 0;
end $$;
revoke execute on function public.revoke_my_session(uuid) from public, anon;
grant execute on function public.revoke_my_session(uuid) to authenticated;

-- ───────────────────────── Account deletion ─────────────────────────
-- What stops the caller deleting their account: workspaces they own that other
-- people are in (ownership must be transferred first) and workspaces they own
-- with a paid subscription. Workspaces they own alone are deleted with them.
create or replace function public.account_deletion_check()
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when not public.mfa_satisfied() then null else jsonb_build_object(
    'shared', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name, 'members', (select count(*) from public.workspace_members o where o.workspace_id = w.id)) order by w.name)
      from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
      where m.user_id = auth.uid() and m.role = 'owner'
        and exists (select 1 from public.workspace_members o where o.workspace_id = w.id and o.user_id <> auth.uid())
    ), '[]'::jsonb),
    'paid', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name)
      from public.workspace_members m
      join public.workspaces w on w.id = m.workspace_id
      join public.workspace_subscriptions s on s.workspace_id = w.id
      join public.subscription_plans p on p.id = s.plan_id
      where m.user_id = auth.uid() and m.role = 'owner' and p.tier = 'paid'
        and s.status in ('active', 'trialing', 'past_due')
    ), '[]'::jsonb),
    'solo', coalesce((
      select jsonb_agg(jsonb_build_object('id', w.id, 'name', w.name) order by w.name)
      from public.workspace_members m join public.workspaces w on w.id = m.workspace_id
      where m.user_id = auth.uid() and m.role = 'owner'
        and not exists (select 1 from public.workspace_members o where o.workspace_id = w.id and o.user_id <> auth.uid())
    ), '[]'::jsonb)
  ) end;
$$;
revoke execute on function public.account_deletion_check() from public, anon;
grant execute on function public.account_deletion_check() to authenticated;

-- Every stored file under a workspace, so the server can remove them when the
-- workspace is deleted. Files are always kept under "<workspace id>/...".
-- Server only (service role).
create or replace function public.workspace_storage_objects(p_workspace uuid)
returns table (bucket text, path text) language sql stable security definer set search_path = '' as $$
  select o.bucket_id, o.name from storage.objects o
  where o.bucket_id in ('workspace-files', 'ai-media') and o.name like p_workspace::text || '/%';
$$;
revoke execute on function public.workspace_storage_objects(uuid) from public, anon, authenticated;
grant execute on function public.workspace_storage_objects(uuid) to service_role;

-- ───────────────────────── Security history ─────────────────────────
-- The caller's own recent sign-in and security events, as recorded in the audit
-- log by the server. Nobody else's, and nothing they could write themselves.
create or replace function public.my_security_events()
returns table (action text, created_at timestamptz, metadata jsonb)
language sql stable security definer set search_path = '' as $$
  select a.action, a.created_at, a.metadata from public.audit_logs a
  where a.actor_id = auth.uid() and a.scope = 'platform' and public.mfa_satisfied()
    and (a.action like 'session.%' or a.action like 'mfa.%' or a.action like 'password.%'
      or a.action like 'account.%' or a.action like 'avatar.%' or a.action like 'email.%')
  order by a.created_at desc
  limit 20;
$$;
revoke execute on function public.my_security_events() from public, anon;
grant execute on function public.my_security_events() to authenticated;

-- Ends every session of one account. Server only (service role): used after an
-- administrator resets someone's two-step verification.
create or replace function public.end_user_sessions(p_user uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_count integer;
begin
  delete from auth.sessions where user_id = p_user;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke execute on function public.end_user_sessions(uuid) from public, anon, authenticated;
grant execute on function public.end_user_sessions(uuid) to service_role;
