-- DAZUVO: AI model registry, routing, voice settings, usage records and user preferences.
--
-- Models are rows administrators manage, each pointing at a provider connection
-- the server knows how to reach (its keys live in server environment variables,
-- never here). A model is offered to people only when an administrator has
-- enabled it AND the server has that provider configured.

-- ─────────────────────────── Model registry ───────────────────────────
create table public.ai_models (
  id uuid primary key default gen_random_uuid(),
  provider text not null check (provider ~ '^[a-z0-9_-]{2,40}$'),
  model_id text not null check (char_length(model_id) between 1 and 200),
  display_name text not null check (char_length(display_name) between 1 and 60),
  description text not null default '' check (char_length(description) <= 300),
  intended_use text not null default '' check (char_length(intended_use) <= 200),
  category text not null check (category in ('fast', 'reasoning', 'creative')),
  capabilities jsonb not null default '{}'::jsonb check (jsonb_typeof(capabilities) = 'object'),
  context_window integer check (context_window > 0),
  input_cost_per_mtok numeric(12, 4) check (input_cost_per_mtok >= 0),
  output_cost_per_mtok numeric(12, 4) check (output_cost_per_mtok >= 0),
  enabled boolean not null default false,
  sort smallint not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (provider, model_id)
);
create trigger ai_models_updated_at before update on public.ai_models
  for each row execute function public.set_updated_at();

-- ─────────────────────────── Platform AI settings ───────────────────────────
create table public.ai_settings (
  id boolean primary key default true check (id),
  -- Default selection for people who haven't chosen: null means DAZUVO Auto.
  default_model uuid references public.ai_models (id) on delete set null,
  auto_enabled boolean not null default true,
  -- DAZUVO Auto: which model serves each kind of request.
  route_fast uuid references public.ai_models (id) on delete set null,
  route_reasoning uuid references public.ai_models (id) on delete set null,
  route_creative uuid references public.ai_models (id) on delete set null,
  reasoning_keywords text[] not null default array['analyse', 'analyze', 'strategy', 'strategic', 'compare', 'plan', 'evaluate', 'why', 'forecast', 'research'],
  creative_keywords text[] not null default array['write', 'slogan', 'tagline', 'caption', 'headline', 'campaign idea', 'ideas', 'brainstorm', 'story', 'copy'],
  long_prompt_chars integer not null default 600 check (long_prompt_chars between 50 and 20000),
  -- Voice. Switched off until an administrator configures a speech service.
  dictation_enabled boolean not null default false,
  voice_mode_enabled boolean not null default false,
  stt_provider text not null default 'dazuvo' check (stt_provider ~ '^[a-z0-9_-]{2,40}$'),
  stt_model text not null default '' check (char_length(stt_model) <= 200),
  tts_provider text not null default 'dazuvo' check (tts_provider ~ '^[a-z0-9_-]{2,40}$'),
  tts_model text not null default '' check (char_length(tts_model) <= 200),
  tts_voices text[] not null default '{}' check (cardinality(tts_voices) <= 20),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles (id) on delete set null
);
insert into public.ai_settings (id) values (true);
create trigger ai_settings_updated_at before update on public.ai_settings
  for each row execute function public.set_updated_at();

-- ─────────────────────────── Usage and failures ───────────────────────────
-- One row per AI request, written by the server. No message content is stored here.
create table public.ai_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  user_id uuid references public.profiles (id) on delete set null,
  workspace_id uuid,
  conversation_id uuid,
  kind text not null check (kind in ('chat', 'transcription', 'speech')),
  provider text not null check (char_length(provider) <= 40),
  model text not null check (char_length(model) <= 200),
  model_ref uuid,
  selection text check (char_length(selection) <= 40),
  status text not null check (status in ('ok', 'error', 'stopped')),
  input_tokens integer,
  output_tokens integer,
  audio_ms integer,
  characters integer,
  latency_ms integer,
  cost_estimate numeric(14, 6),
  error text check (char_length(error) <= 500)
);
create index ai_events_created_idx on public.ai_events (created_at desc);
create index ai_events_model_idx on public.ai_events (model_ref, created_at desc);

-- ─────────────────────────── Preferences and per-conversation choice ───────────────────────────
alter table public.profiles
  add column preferred_model text not null default 'auto'
    check (preferred_model = 'auto' or preferred_model ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'),
  add column voice_name text check (char_length(voice_name) <= 60),
  add column speak_replies boolean not null default true,
  add column dictation_autosend boolean not null default false,
  add column voice_auto_end boolean not null default true,
  add column motion text not null default 'system' check (motion in ('system', 'reduce'));
grant update (preferred_model, voice_name, speak_replies, dictation_autosend, voice_auto_end, motion)
  on public.profiles to authenticated;

alter table public.conversations
  add column model_selection text not null default 'auto'
    check (model_selection = 'auto' or model_selection ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$');
grant update (model_selection) on public.conversations to authenticated;

-- Which registry model wrote a reply, and how it was chosen ('chosen', 'auto:fast', 'fallback', ...).
alter table public.messages
  add column model_ref uuid,
  add column routing text check (char_length(routing) <= 40);
-- People may only supply these columns for their own turns; everything else is the server's.
revoke insert on public.messages from anon, authenticated;
grant insert (conversation_id, role, content) on public.messages to authenticated;

-- ─────────────────────────── Access ───────────────────────────
alter table public.ai_models enable row level security;
alter table public.ai_settings enable row level security;
alter table public.ai_events enable row level security;

-- Anyone signed in may see which models are switched on (names and descriptions, no keys);
-- administrators see all of them.
create policy "ai models: enabled ones are visible" on public.ai_models
  for select to authenticated using (enabled or (select public.is_platform_admin()));
create policy "ai models: admins manage" on public.ai_models
  for all to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));

create policy "ai settings: admins read" on public.ai_settings
  for select to authenticated using ((select public.is_platform_admin()));
create policy "ai settings: admins update" on public.ai_settings
  for update to authenticated
  using ((select public.is_platform_admin())) with check ((select public.is_platform_admin()));
revoke insert, delete on public.ai_settings from anon, authenticated;

create policy "ai events: admins read" on public.ai_events
  for select to authenticated using ((select public.is_platform_admin()));
revoke insert, update, delete on public.ai_events from anon, authenticated;

-- ─────────────────────────── Audit ───────────────────────────
create or replace function public.audit_ai_config()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r jsonb := to_jsonb(case when tg_op = 'DELETE' then old else new end);
begin
  if tg_op = 'UPDATE' and to_jsonb(old) - 'updated_at' - 'updated_by' = to_jsonb(new) - 'updated_at' - 'updated_by' then
    return null;
  end if;
  insert into public.audit_logs (actor_id, scope, workspace_id, action, target_type, target_id, metadata)
  values (
    auth.uid(), 'platform', null,
    tg_argv[0] || '.' || case tg_op when 'INSERT' then 'created' when 'UPDATE' then 'updated' else 'deleted' end,
    tg_argv[0], coalesce(r ->> 'id', 'singleton'),
    case when tg_argv[0] = 'ai_model'
      then jsonb_build_object('name', r ->> 'display_name', 'provider', r ->> 'provider', 'model', r ->> 'model_id', 'enabled', r -> 'enabled')
      else '{}'::jsonb end
  );
  return null;
end $$;
revoke execute on function public.audit_ai_config() from public, anon, authenticated;
create trigger ai_models_audit after insert or update or delete on public.ai_models
  for each row execute function public.audit_ai_config('ai_model');
create trigger ai_settings_audit after update on public.ai_settings
  for each row execute function public.audit_ai_config('ai_settings');
