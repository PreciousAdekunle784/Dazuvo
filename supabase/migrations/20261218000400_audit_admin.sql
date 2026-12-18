-- DAZUVO Phase One — audit log, rate limiting and platform administration.

-- ─────────────────────────── Audit log ───────────────────────────
-- Written only by triggers and SECURITY DEFINER functions; users cannot insert.
-- workspace_id is deliberately not a foreign key, so history outlives deletions.
create table public.audit_logs (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  actor_id uuid references public.profiles (id) on delete set null,
  scope text not null check (scope in ('platform', 'workspace')),
  workspace_id uuid,
  action text not null check (char_length(action) <= 80),
  target_type text check (char_length(target_type) <= 60),
  target_id text check (char_length(target_id) <= 80),
  metadata jsonb not null default '{}'::jsonb
);
create index audit_logs_ws_idx on public.audit_logs (workspace_id, created_at desc) where scope = 'workspace';
create index audit_logs_platform_idx on public.audit_logs (created_at desc) where scope = 'platform';
create index audit_logs_actor_idx on public.audit_logs (actor_id, created_at desc);

alter table public.audit_logs enable row level security;
create policy "audit: platform admins read platform events" on public.audit_logs
  for select to authenticated using (scope = 'platform' and (select public.is_platform_admin()));
create policy "audit: members read their workspace activity" on public.audit_logs
  for select to authenticated using (scope = 'workspace' and public.is_workspace_member(workspace_id));
revoke insert, update, delete on public.audit_logs from anon, authenticated;

create or replace function public.write_audit(
  p_scope text, p_workspace uuid, p_action text, p_target_type text, p_target_id text, p_metadata jsonb default '{}'::jsonb
) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (auth.uid(), p_scope, p_workspace, p_action, p_target_type, p_target_id, coalesce(p_metadata, '{}'::jsonb));
end $$;
revoke execute on function public.write_audit(text, uuid, text, text, text, jsonb) from public, anon, authenticated;

-- Generic row-change trigger for workspace data. TG_ARGV[0] is the entity name.
-- Repeated edits of the same record by the same person within 15 minutes are
-- folded into one entry, so autosave doesn't flood the activity feed.
create or replace function public.audit_workspace_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
  v_ws uuid := coalesce(public.try_uuid(r ->> 'workspace_id'), public.try_uuid(r ->> 'id'));
  v_entity text := tg_argv[0];
  v_action text := v_entity || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end;
  v_target text := coalesce(r ->> 'id', r ->> 'workspace_id');
  v_label text := left(coalesce(r ->> 'name', r ->> 'title', r ->> 'file_name', r ->> 'business_name', ''), 160);
  v_existing bigint;
begin
  if auth.uid() is null or v_ws is null or not exists (select 1 from public.workspaces where id = v_ws) then
    return null;
  end if;
  if tg_op = 'UPDATE' then
    if to_jsonb(old) - 'updated_at' = to_jsonb(new) - 'updated_at' then return null; end if;
    select id into v_existing from public.audit_logs
    where scope = 'workspace' and workspace_id = v_ws and actor_id = auth.uid()
      and action = v_action and target_id = v_target and created_at > now() - interval '15 minutes'
    order by created_at desc limit 1;
    if v_existing is not null then
      update public.audit_logs set created_at = now(), metadata = jsonb_build_object('label', v_label) where id = v_existing;
      return null;
    end if;
  end if;
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (auth.uid(), 'workspace', v_ws, v_action, v_entity, v_target, jsonb_build_object('label', v_label));
  return null;
end $$;
revoke execute on function public.audit_workspace_change() from public, anon, authenticated;

do $$
declare
  t text[];
begin
  foreach t slice 1 in array array[
    array['workspaces', 'workspace'],
    array['business_profiles', 'business_profile'],
    array['offerings', 'offering'],
    array['audience_segments', 'audience_segment'],
    array['brand_profiles', 'brand_profile'],
    array['brand_colors', 'brand_color'],
    array['marketing_profiles', 'marketing_profile'],
    array['marketing_objectives', 'marketing_objective'],
    array['knowledge_items', 'knowledge_item'],
    array['projects', 'project'],
    array['assets', 'asset'],
    array['workspace_members', 'member'],
    array['workspace_invitations', 'workspace_invitation']
  ] loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I for each row execute function public.audit_workspace_change(%L)',
      t[1] || '_audit', t[1], t[2]);
  end loop;
end $$;

-- Registration policy changes are platform events.
create or replace function public.audit_registration_settings()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.updated_by := auth.uid();
  insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
  values (auth.uid(), 'platform', 'registration.settings_changed', 'registration_settings', 'singleton',
          jsonb_build_object('before', to_jsonb(old) - 'updated_at' - 'updated_by', 'after', to_jsonb(new) - 'updated_at' - 'updated_by'));
  return new;
end $$;
revoke execute on function public.audit_registration_settings() from public, anon, authenticated;
create trigger registration_settings_audit before update on public.registration_settings
  for each row execute function public.audit_registration_settings();

create or replace function public.audit_invitation_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then return null; end if; -- redemptions during sign-up are tracked separately
  insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'platform',
    case when tg_op = 'INSERT' then 'invitation.created'
         when new.revoked_at is not null and old.revoked_at is null then 'invitation.revoked'
         else 'invitation.updated' end,
    'invitation', new.id::text,
    jsonb_build_object('label', new.label, 'batch_id', new.batch_id, 'max_uses', new.max_uses, 'expires_at', new.expires_at)
  );
  return null;
end $$;
revoke execute on function public.audit_invitation_change() from public, anon, authenticated;
create trigger invitations_audit after insert or update on public.invitations
  for each row execute function public.audit_invitation_change();

-- ─────────────────────────── Rate limits ─────────────────────────
-- Fixed-window counters used by server actions (sign-up, sign-in, resend, reset).
-- Only the server (service role) may consume them.
create table public.rate_limits (
  key text primary key check (char_length(key) <= 200),
  window_start timestamptz not null,
  hits integer not null
);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from anon, authenticated;

create or replace function public.consume_rate_limit(p_key text, p_limit integer, p_window_seconds integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  v_hits integer;
begin
  insert into public.rate_limits as r (key, window_start, hits)
  values (p_key, now(), 1)
  on conflict (key) do update set
    hits = case when r.window_start < now() - make_interval(secs => p_window_seconds) then 1 else r.hits + 1 end,
    window_start = case when r.window_start < now() - make_interval(secs => p_window_seconds) then now() else r.window_start end
  returning hits into v_hits;
  return v_hits <= p_limit;
end $$;
revoke execute on function public.consume_rate_limit(text, integer, integer) from public, anon, authenticated;
grant execute on function public.consume_rate_limit(text, integer, integer) to service_role;

-- ───────────────────────── Administration ────────────────────────
create or replace function public.admin_set_account_status(p_user uuid, p_status public.account_status, p_reason text default null)
returns public.profiles language plpgsql security definer set search_path = '' as $$
declare
  p public.profiles;
  v_old public.account_status;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_user = auth.uid() then raise exception 'cannot_change_own_status' using errcode = 'P0001'; end if;
  select * into p from public.profiles where id = p_user for update;
  if not found then raise exception 'not_found' using errcode = 'P0002'; end if;
  v_old := p.account_status;
  -- Verification is never skipped: an unverified account can't be activated or waitlisted.
  if p_status in ('active', 'waitlisted') and p.verified_at is null then
    raise exception 'not_verified' using errcode = 'P0001';
  end if;
  -- Lifting a suspension on an unverified account returns it to verification.
  if p_status = 'pending_verification' and p.verified_at is not null then
    raise exception 'invalid_status' using errcode = '22023';
  end if;

  update public.profiles set
    account_status = p_status,
    suspended_at = case when p_status = 'suspended' then now() else null end,
    suspended_reason = case when p_status = 'suspended' then left(p_reason, 500) else null end,
    activated_at = case when p_status = 'active' and v_old <> 'active' then now() else activated_at end,
    waitlisted_at = case when p_status = 'waitlisted' then now() else waitlisted_at end
  where id = p_user
  returning * into p;

  perform public.write_audit('platform', null,
    case p_status when 'suspended' then 'user.suspended'
                  when 'active' then case when v_old = 'suspended' then 'user.reactivated' else 'user.activated' end
                  when 'waitlisted' then 'user.waitlisted'
                  else 'user.unsuspended' end,
    'user', p_user::text, jsonb_build_object('from', v_old, 'to', p_status, 'reason', left(p_reason, 500)));
  return p;
end $$;

-- Release waitlisted accounts, oldest first, optionally limited to a cohort.
create or replace function public.admin_release_waitlist(p_count integer, p_cohort text default null)
returns setof public.profiles language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_count is null or p_count < 1 or p_count > 500 then raise exception 'invalid_count' using errcode = '22023'; end if;

  return query
  with picked as (
    select id from public.profiles
    where account_status = 'waitlisted' and (p_cohort is null or cohort = p_cohort)
    order by waitlisted_at nulls last, created_at
    limit p_count
    for update skip locked
  )
  update public.profiles p set account_status = 'active', activated_at = now()
  from picked where p.id = picked.id
  returning p.*;

  perform public.write_audit('platform', null, 'waitlist.released', 'waitlist', null,
    jsonb_build_object('requested', p_count, 'cohort', p_cohort));
end $$;

-- Grant platform admin. Callable only with the service role (provisioning script).
create or replace function public.grant_platform_admin(p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.profiles set platform_role = 'admin'
  where lower(email) = lower(btrim(p_email))
  returning id into v_id;
  if v_id is null then raise exception 'no account with that email' using errcode = 'P0002'; end if;
  -- Admins are never waitlisted; a verified admin becomes active.
  update public.profiles set account_status = 'active', activated_at = coalesce(activated_at, now())
  where id = v_id and account_status = 'waitlisted';
  insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
  values (null, 'platform', 'admin.granted', 'user', v_id::text, jsonb_build_object('via', 'provisioning'));
  return v_id;
end $$;

create or replace function public.revoke_platform_admin(p_email text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  update public.profiles set platform_role = 'user' where lower(email) = lower(btrim(p_email)) returning id into v_id;
  if v_id is null then raise exception 'no account with that email' using errcode = 'P0002'; end if;
  insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
  values (null, 'platform', 'admin.revoked', 'user', v_id::text, jsonb_build_object('via', 'provisioning'));
  return v_id;
end $$;

-- Overview figures for the admin console. Real counts only.
create or replace function public.admin_overview()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return jsonb_build_object(
    'pending_verification', (select count(*) from public.profiles where account_status = 'pending_verification'),
    'active', (select count(*) from public.profiles where account_status = 'active'),
    'active_counted', public.active_member_count(),
    'waitlisted', (select count(*) from public.profiles where account_status = 'waitlisted'),
    'suspended', (select count(*) from public.profiles where account_status = 'suspended'),
    'onboarded', (select count(*) from public.profiles where onboarding_completed_at is not null),
    'workspaces', (select count(*) from public.workspaces),
    'live_invitations', (select count(*) from public.invitations
                         where revoked_at is null and (expires_at is null or expires_at > now())
                           and (max_uses is null or use_count < max_uses))
  );
end $$;

revoke execute on function public.admin_set_account_status(uuid, public.account_status, text) from public, anon;
revoke execute on function public.admin_release_waitlist(integer, text) from public, anon;
revoke execute on function public.admin_overview() from public, anon;
revoke execute on function public.grant_platform_admin(text) from public, anon, authenticated;
revoke execute on function public.revoke_platform_admin(text) from public, anon, authenticated;
grant execute on function public.grant_platform_admin(text) to service_role;
grant execute on function public.revoke_platform_admin(text) to service_role;

-- ─────────────── Account lifecycle events (platform audit) ───────────────
-- Registration and automatic status changes (verification, waitlist) happen
-- without an admin; they are recorded here. Admin status changes are logged by
-- admin_set_account_status, so changes made with an admin session are skipped.
create or replace function public.audit_profile_lifecycle()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
    values (new.id, 'platform', 'user.registered', 'user', new.id::text,
            jsonb_build_object('via_invitation', new.invitation_id is not null, 'cohort', new.cohort));
  elsif new.account_status is distinct from old.account_status and not public.is_platform_admin() then
    insert into public.audit_logs (actor_id, scope, action, target_type, target_id, metadata)
    values (auth.uid(), 'platform', 'user.status_resolved', 'user', new.id::text,
            jsonb_build_object('from', old.account_status, 'to', new.account_status));
  end if;
  return null;
end $$;
revoke execute on function public.audit_profile_lifecycle() from public, anon, authenticated;

create trigger profiles_audit_insert after insert on public.profiles
  for each row execute function public.audit_profile_lifecycle();
create trigger profiles_audit_status after update of account_status on public.profiles
  for each row execute function public.audit_profile_lifecycle();
