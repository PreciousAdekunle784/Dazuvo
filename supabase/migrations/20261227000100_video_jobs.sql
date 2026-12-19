-- DAZUVO infrastructure stage 10: video and asynchronous jobs.
--
-- Video models are rows in ai_models with modality 'video' (capabilities.task
-- 'generation'). Chat models that can watch video say so with
-- capabilities.video = true.
--
-- ai_jobs holds work too long for one request: making a video, or a model
-- watching one. The API creates a job and answers at once; the server then
-- works through it in steps (send to the model server, check on it, collect
-- the result), each step under a lease so a crashed worker's job is picked
-- up again. A scheduled sweeper moves along jobs nobody is polling.
--
-- ai_files now holds video as well: videos models made, and videos callers
-- uploaded for a model to watch. Videos can be up to 50 MB.
--
-- Safe to run more than once.

-- ─────────────────────────── Video files ───────────────────────────
alter table public.ai_files drop constraint if exists ai_files_kind_check;
alter table public.ai_files add constraint ai_files_kind_check check (kind in ('image', 'audio', 'video'));

alter table public.ai_files drop constraint if exists ai_files_mime_type_check;
alter table public.ai_files add constraint ai_files_mime_type_check check (
  (kind = 'image' and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
  or (kind = 'audio' and mime_type in ('audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4'))
  or (kind = 'video' and mime_type in ('video/mp4', 'video/webm', 'video/quicktime'))
);

alter table public.ai_files drop constraint if exists ai_files_size_bytes_check;
alter table public.ai_files add constraint ai_files_size_bytes_check check (
  size_bytes > 0 and size_bytes <= case when kind = 'video' then 52428800 else 26214400 end
);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ai-media', 'ai-media', false, 52428800,
  array['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4', 'video/mp4', 'video/webm', 'video/quicktime']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- ─────────────────────────── Request log ───────────────────────────
alter table public.ai_requests drop constraint if exists ai_requests_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('chat', 'transcription', 'speech', 'image_generation', 'image_edit', 'video_generation', 'video_understanding'));
-- Seconds of video made or watched, in milliseconds.
alter table public.ai_requests add column if not exists video_ms integer check (video_ms >= 0);

-- ─────────────────────────── Jobs ───────────────────────────
create table if not exists public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  api_key_id uuid references public.api_keys (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  -- The request that created it (ai_requests.request_id once it finishes).
  request_id uuid not null unique,
  kind text not null check (kind in ('video_generation', 'video_understanding')),
  status text not null default 'queued' check (status in ('queued', 'running', 'succeeded', 'failed', 'cancelled')),
  model_id uuid references public.ai_models (id) on delete set null,
  model_slug text not null check (char_length(model_slug) between 1 and 80),
  requested_model text not null check (char_length(requested_model) between 1 and 80),
  -- What was asked: prompt, length, size, input file IDs. Never secrets.
  input jsonb not null check (jsonb_typeof(input) = 'object'),
  -- What came back: a kept file's ID, or text.
  result jsonb check (result is null or jsonb_typeof(result) = 'object'),
  error_code text check (char_length(error_code) <= 60),
  error text check (char_length(error) <= 500),
  -- Where it runs, once sent: the deployment, and the server's own job ID.
  provider text check (char_length(provider) <= 40),
  provider_model text check (char_length(provider_model) <= 200),
  provider_kind text check (provider_kind in ('self_hosted', 'external', 'test')),
  route_id uuid references public.model_routes (id) on delete set null,
  deployment_fallback boolean not null default false,
  provider_job_id text check (char_length(provider_job_id) <= 200),
  progress smallint check (progress between 0 and 100),
  -- Failed steps so far, and the most allowed before the job fails.
  attempts smallint not null default 0 check (attempts between 0 and 20),
  max_attempts smallint not null default 4 check (max_attempts between 1 and 20),
  -- When the next step is due, and until when a worker holds it.
  run_after timestamptz not null default now(),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint ai_jobs_finished check ((status in ('succeeded', 'failed', 'cancelled')) = (finished_at is not null))
);
create index if not exists ai_jobs_due_idx on public.ai_jobs (run_after) where status in ('queued', 'running');
create index if not exists ai_jobs_ws_idx on public.ai_jobs (workspace_id, created_at desc);

drop trigger if exists ai_jobs_updated_at on public.ai_jobs;
create trigger ai_jobs_updated_at before update on public.ai_jobs
  for each row execute function public.set_updated_at();

alter table public.ai_jobs enable row level security;
-- Like API traffic: a workspace's owners and admins can see its jobs, and
-- platform admins can see every job. Only the server creates or changes them.
drop policy if exists "ai jobs: workspace managers read" on public.ai_jobs;
create policy "ai jobs: workspace managers read" on public.ai_jobs
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
drop policy if exists "ai jobs: admins read" on public.ai_jobs;
create policy "ai jobs: admins read" on public.ai_jobs
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.ai_jobs from anon, authenticated;

-- Takes one job for a step, if it is due and nobody holds it. A job whose
-- last holder's lease ran out without finishing counts that as a failed step.
create or replace function public.claim_ai_job(p_job uuid, p_lease_seconds integer)
returns setof public.ai_jobs language plpgsql security definer set search_path = '' as $$
begin
  if p_lease_seconds is null or p_lease_seconds not between 10 and 900 then
    raise exception 'bad_lease' using errcode = '22023';
  end if;
  return query
    update public.ai_jobs
    set locked_until = now() + make_interval(secs => p_lease_seconds),
        attempts = least(attempts + case when locked_until is not null then 1 else 0 end, 20),
        started_at = coalesce(started_at, now())
    where id = p_job
      and status in ('queued', 'running')
      and run_after <= now()
      and (locked_until is null or locked_until < now())
    returning *;
end $$;

-- Takes up to p_limit due jobs, oldest due first, skipping ones another worker holds.
create or replace function public.claim_due_ai_jobs(p_limit integer, p_lease_seconds integer)
returns setof public.ai_jobs language plpgsql security definer set search_path = '' as $$
begin
  if p_lease_seconds is null or p_lease_seconds not between 10 and 900 then
    raise exception 'bad_lease' using errcode = '22023';
  end if;
  if p_limit is null or p_limit not between 1 and 50 then
    raise exception 'bad_limit' using errcode = '22023';
  end if;
  return query
    with due as (
      select id from public.ai_jobs
      where status in ('queued', 'running')
        and run_after <= now()
        and (locked_until is null or locked_until < now())
      order by run_after
      limit p_limit
      for update skip locked
    )
    update public.ai_jobs j
    set locked_until = now() + make_interval(secs => p_lease_seconds),
        attempts = least(j.attempts + case when j.locked_until is not null then 1 else 0 end, 20),
        started_at = coalesce(j.started_at, now())
    from due
    where j.id = due.id
    returning j.*;
end $$;

revoke execute on function public.claim_ai_job(uuid, integer) from public, anon, authenticated;
revoke execute on function public.claim_due_ai_jobs(integer, integer) from public, anon, authenticated;
grant execute on function public.claim_ai_job(uuid, integer) to service_role;
grant execute on function public.claim_due_ai_jobs(integer, integer) to service_role;

-- To reverse (remove video files and jobs first):
--   drop function public.claim_due_ai_jobs(integer, integer);
--   drop function public.claim_ai_job(uuid, integer);
--   drop table public.ai_jobs;
--   delete from public.ai_requests where kind in ('video_generation', 'video_understanding');
--   alter table public.ai_requests drop column video_ms;
--   alter table public.ai_requests drop constraint ai_requests_kind_check;
--   alter table public.ai_requests add constraint ai_requests_kind_check check (kind in ('chat', 'transcription', 'speech', 'image_generation', 'image_edit'));
--   delete from public.ai_files where kind = 'video';
--   alter table public.ai_files drop constraint ai_files_size_bytes_check;
--   alter table public.ai_files add constraint ai_files_size_bytes_check check (size_bytes > 0 and size_bytes <= 26214400);
--   alter table public.ai_files drop constraint ai_files_mime_type_check;
--   alter table public.ai_files add constraint ai_files_mime_type_check check (
--     (kind = 'image' and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
--     or (kind = 'audio' and mime_type in ('audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4')));
--   alter table public.ai_files drop constraint ai_files_kind_check;
--   alter table public.ai_files add constraint ai_files_kind_check check (kind in ('image', 'audio'));
--   update storage.buckets set file_size_limit = 26214400,
--     allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4']
--     where id = 'ai-media';
