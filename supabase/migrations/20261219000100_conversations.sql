-- DAZUVO Intelligence: conversations, messages and attachments.
--
-- Conversations are private to the person who started them, inside a workspace
-- they belong to. People write their own messages; assistant messages are
-- written only by the server (service role) when a connected AI provider
-- replies, so nobody can place words in DAZUVO's mouth through the API.

create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  created_by uuid not null references public.profiles (id) on delete cascade,
  title text not null default 'New conversation' check (char_length(btrim(title)) between 1 and 120),
  mode text not null default 'chat' check (mode in ('chat', 'research')),
  project_id uuid references public.projects (id) on delete set null,
  use_brain boolean not null default true,
  saved_at timestamptz,
  archived_at timestamptz,
  last_message_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index conversations_owner_idx on public.conversations (workspace_id, created_by, last_message_at desc);
create index conversations_project_idx on public.conversations (project_id);
create trigger conversations_updated_at before update on public.conversations
  for each row execute function public.set_updated_at();

-- The creator is always the caller, and a linked project must be in the same workspace.
create or replace function public.conversation_guard()
returns trigger language plpgsql set search_path = '' as $$
begin
  if tg_op = 'INSERT' and auth.uid() is not null then
    new.created_by := auth.uid();
  end if;
  if new.project_id is not null and not exists (
    select 1 from public.projects p where p.id = new.project_id and p.workspace_id = new.workspace_id
  ) then
    raise exception 'project_not_in_workspace' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger conversations_guard before insert or update of project_id on public.conversations
  for each row execute function public.conversation_guard();

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  role text not null check (role in ('user', 'assistant')),
  content text not null default '' check (char_length(content) <= 100000),
  status text not null default 'complete' check (status in ('complete', 'streaming', 'stopped', 'error')),
  error text check (char_length(error) <= 500),
  provider text check (char_length(provider) <= 60),
  model text check (char_length(model) <= 120),
  -- Research sources returned by the provider: [{ "title": "...", "url": "https://..." }]
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index messages_conversation_idx on public.messages (conversation_id, created_at);
-- At most one reply is generated at a time in a conversation.
create unique index messages_one_streaming_idx on public.messages (conversation_id) where status = 'streaming';
create trigger messages_updated_at before update on public.messages
  for each row execute function public.set_updated_at();

-- Files attached to a message live in the workspace's private storage as assets.
alter table public.assets drop constraint if exists assets_kind_check;
alter table public.assets add constraint assets_kind_check
  check (kind in ('brand_logo', 'brand_guideline', 'document', 'reference', 'project_file', 'chat_attachment'));

create table public.message_attachments (
  message_id uuid not null references public.messages (id) on delete cascade,
  asset_id uuid not null references public.assets (id) on delete cascade,
  primary key (message_id, asset_id)
);
create index message_attachments_asset_idx on public.message_attachments (asset_id);

-- ── Authorization ─────────────────────────────────────────────────────
create or replace function public.owns_conversation(cid uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.conversations c
    where c.id = cid and c.created_by = auth.uid() and public.is_workspace_member(c.workspace_id)
  );
$$;

-- Keep the conversation's ordering current whenever a message is added.
create or replace function public.touch_conversation()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  update public.conversations set last_message_at = now() where id = new.conversation_id;
  return new;
end $$;
create trigger messages_touch_conversation after insert on public.messages
  for each row execute function public.touch_conversation();

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.message_attachments enable row level security;

create policy "conversations: owner reads" on public.conversations
  for select to authenticated
  using (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy "conversations: members start their own" on public.conversations
  for insert to authenticated
  with check (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy "conversations: owner updates" on public.conversations
  for update to authenticated
  using (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id))
  with check (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
create policy "conversations: owner deletes" on public.conversations
  for delete to authenticated
  using (created_by = (select auth.uid()) and public.is_workspace_member(workspace_id));
revoke update on public.conversations from anon, authenticated;
grant update (title, mode, project_id, use_brain, saved_at, archived_at) on public.conversations to authenticated;

create policy "messages: owner reads" on public.messages
  for select to authenticated using (public.owns_conversation(conversation_id));
-- People add only their own, finished messages. Assistant messages come from the server.
create policy "messages: owner writes own turns" on public.messages
  for insert to authenticated
  with check (role = 'user' and status = 'complete' and error is null and provider is null and model is null
              and sources = '[]'::jsonb and public.owns_conversation(conversation_id));
revoke update, delete on public.messages from anon, authenticated;

create policy "attachments: owner reads" on public.message_attachments
  for select to authenticated
  using (exists (select 1 from public.messages m where m.id = message_id and public.owns_conversation(m.conversation_id)));
create policy "attachments: owner attaches workspace files to own turns" on public.message_attachments
  for insert to authenticated
  with check (exists (
    select 1 from public.messages m
    join public.conversations c on c.id = m.conversation_id
    join public.assets a on a.id = asset_id
    where m.id = message_id and m.role = 'user' and public.owns_conversation(c.id)
      and a.workspace_id = c.workspace_id and a.status = 'ready'
  ));
revoke update, delete on public.message_attachments from anon, authenticated;

revoke execute on function public.touch_conversation() from public, anon, authenticated;
revoke execute on function public.conversation_guard() from public, anon, authenticated;
