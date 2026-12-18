-- DAZUVO infrastructure stage 9: audio.
--
-- Audio models are rows in ai_models with modality 'audio'. capabilities.task
-- says which way they go ('transcription': speech to text, 'speech': text to
-- speech), and capabilities.voices lists a speech model's voices.
--
-- ai_files now holds audio as well as images:
--   'speech'    audio a speech model made, kept because the caller asked
--   'uploaded'  a file an API caller uploaded straight to storage (for inputs
--               too large to send through the API itself). It is 'pending'
--               until DAZUVO has checked the stored bytes, then 'ready'.
--
-- Safe to run more than once.

alter table public.ai_files drop constraint if exists ai_files_kind_check;
alter table public.ai_files add constraint ai_files_kind_check check (kind in ('image', 'audio'));

alter table public.ai_files drop constraint if exists ai_files_purpose_check;
alter table public.ai_files add constraint ai_files_purpose_check check (purpose in ('generated', 'edited', 'speech', 'uploaded'));

alter table public.ai_files drop constraint if exists ai_files_mime_type_check;
alter table public.ai_files add constraint ai_files_mime_type_check check (
  (kind = 'image' and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
  or (kind = 'audio' and mime_type in ('audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4'))
);

alter table public.ai_files drop constraint if exists ai_files_size_bytes_check;
alter table public.ai_files add constraint ai_files_size_bytes_check check (size_bytes > 0 and size_bytes <= 26214400);

alter table public.ai_files add column if not exists status text not null default 'ready' check (status in ('pending', 'ready'));
-- Only uploads wait to be checked; everything DAZUVO writes itself is ready.
alter table public.ai_files drop constraint if exists ai_files_pending_is_upload;
alter table public.ai_files add constraint ai_files_pending_is_upload check (status = 'ready' or purpose = 'uploaded');
-- Uploads have no model.
alter table public.ai_files alter column model_slug drop not null;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'ai-media', 'ai-media', false, 26214400,
  array['image/png', 'image/jpeg', 'image/webp', 'audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/webm', 'audio/flac', 'audio/mp4']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- To reverse (remove audio files and uploads first):
--   delete from public.ai_files where kind = 'audio' or purpose in ('speech', 'uploaded');
--   alter table public.ai_files drop constraint ai_files_pending_is_upload;
--   alter table public.ai_files drop column status;
--   update public.ai_files set model_slug = '' where model_slug is null;
--   alter table public.ai_files alter column model_slug set not null;
--   alter table public.ai_files drop constraint ai_files_kind_check;
--   alter table public.ai_files add constraint ai_files_kind_check check (kind in ('image'));
--   alter table public.ai_files drop constraint ai_files_purpose_check;
--   alter table public.ai_files add constraint ai_files_purpose_check check (purpose in ('generated', 'edited'));
--   alter table public.ai_files drop constraint ai_files_mime_type_check;
--   alter table public.ai_files add constraint ai_files_mime_type_check check (mime_type in ('image/png', 'image/jpeg', 'image/webp'));
--   alter table public.ai_files drop constraint ai_files_size_bytes_check;
--   alter table public.ai_files add constraint ai_files_size_bytes_check check (size_bytes > 0 and size_bytes <= 20971520);
--   update storage.buckets set file_size_limit = 20971520, allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp'] where id = 'ai-media';
