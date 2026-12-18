-- DAZUVO infrastructure stage 8: images.
--
-- Image models are rows in ai_models with modality 'image'; what each can do
-- (generate, edit, sizes, most images per request) is in ai_models.capabilities.
-- Generated and edited images are kept privately: objects in the private
-- `ai-media` bucket, which only the server can read or write, and one ai_files
-- row each. API callers get them through short-lived signed URLs or through the
-- API itself, and only for their own workspace.

-- ─────────────────────────── Request log ───────────────────────────
alter table public.ai_requests drop constraint if exists ai_events_kind_check;
alter table public.ai_requests add constraint ai_requests_kind_check
  check (kind in ('chat', 'transcription', 'speech', 'image_generation', 'image_edit'));
-- How many images a request produced.
alter table public.ai_requests add column image_count smallint check (image_count between 0 and 16);

-- ─────────────────────────── Files ───────────────────────────
create table public.ai_files (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null default 'image' check (kind in ('image')),
  -- How the file came to exist.
  purpose text not null check (purpose in ('generated', 'edited')),
  bucket text not null default 'ai-media' check (bucket = 'ai-media'),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp')),
  size_bytes integer not null check (size_bytes > 0 and size_bytes <= 20971520),
  width integer check (width between 1 and 16384),
  height integer check (height between 1 and 16384),
  -- The request that produced it (ai_requests.request_id), its key, person and model.
  request_id uuid not null,
  api_key_id uuid references public.api_keys (id) on delete set null,
  user_id uuid references public.profiles (id) on delete set null,
  model_id uuid references public.ai_models (id) on delete set null,
  model_slug text not null check (char_length(model_slug) <= 80),
  created_at timestamptz not null default now(),
  constraint ai_files_path_in_workspace check (storage_path like workspace_id::text || '/%')
);
create index ai_files_ws_idx on public.ai_files (workspace_id, created_at desc);
create index ai_files_request_idx on public.ai_files (request_id);

alter table public.ai_files enable row level security;
-- Like API traffic in ai_requests: a workspace's owners and admins can see its files.
-- Nobody but the server creates, changes or deletes them.
create policy "ai files: workspace managers read" on public.ai_files
  for select to authenticated
  using (public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]));
revoke insert, update, delete on public.ai_files from anon, authenticated;

-- ─────────────────────────── Storage ───────────────────────────
-- Private, and with no policies for signed-in people: only the service role
-- (the server) reads and writes it. Objects are {workspace_id}/images/{file_id}.{ext}.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('ai-media', 'ai-media', false, 20971520, array['image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- To reverse (removes the files' records; empty the ai-media bucket first):
--   drop table public.ai_files;
--   delete from storage.buckets where id = 'ai-media';
--   alter table public.ai_requests drop column image_count;
--   delete from public.ai_requests where kind like 'image_%';
--   alter table public.ai_requests drop constraint ai_requests_kind_check;
--   alter table public.ai_requests add constraint ai_events_kind_check check (kind in ('chat', 'transcription', 'speech'));
