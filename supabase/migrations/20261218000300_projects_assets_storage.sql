-- DAZUVO Phase One — projects, assets and private file storage.

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 4000),
  status text not null default 'planned' check (status in ('planned', 'active', 'on_hold', 'completed', 'archived')),
  module text check (module in ('intelligence', 'strategy', 'creative', 'campaigns', 'funnels', 'analytics', 'automations', 'general')),
  due_on date,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index projects_ws_idx on public.projects (workspace_id, updated_at desc);
create trigger projects_updated_at before update on public.projects
  for each row execute function public.set_updated_at();
create trigger projects_created_by before insert on public.projects
  for each row execute function public.stamp_created_by();

create table public.project_members (
  project_id uuid not null references public.projects (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role text not null default 'contributor' check (role in ('lead', 'contributor')),
  created_at timestamptz not null default now(),
  primary key (project_id, user_id)
);
create index project_members_user_idx on public.project_members (user_id);

create or replace function public.project_workspace(p uuid)
returns uuid language sql stable security definer set search_path = '' as $$
  select workspace_id from public.projects where id = p;
$$;

create table public.assets (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  project_id uuid references public.projects (id) on delete set null,
  kind text not null check (kind in ('brand_logo', 'brand_guideline', 'document', 'reference', 'project_file')),
  bucket text not null default 'workspace-files' check (bucket = 'workspace-files'),
  storage_path text not null unique,
  file_name text not null check (char_length(file_name) between 1 and 200),
  mime_type text not null check (char_length(mime_type) <= 120),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 26214400),
  status text not null default 'pending' check (status in ('pending', 'ready')),
  uploaded_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Files live under their workspace's folder; nothing else is accepted.
  constraint assets_path_in_workspace check (storage_path like workspace_id::text || '/%')
);
create index assets_ws_idx on public.assets (workspace_id, created_at desc);
create index assets_project_idx on public.assets (project_id);
create trigger assets_updated_at before update on public.assets
  for each row execute function public.set_updated_at();

alter table public.knowledge_items
  add constraint knowledge_items_asset_fk foreign key (asset_id) references public.assets (id) on delete set null;

create or replace function public.stamp_uploaded_by()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.uploaded_by := auth.uid();
  new.status := 'pending';
  return new;
end $$;
create trigger assets_uploaded_by before insert on public.assets
  for each row execute function public.stamp_uploaded_by();

alter table public.projects enable row level security;
alter table public.project_members enable row level security;
alter table public.assets enable row level security;

create policy "projects: members read" on public.projects
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "projects: members create" on public.projects
  for insert to authenticated with check (public.is_workspace_member(workspace_id));
create policy "projects: members update" on public.projects
  for update to authenticated
  using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "projects: creator or managers delete" on public.projects
  for delete to authenticated
  using (
    public.is_workspace_member(workspace_id)
    and (created_by = (select auth.uid()) or public.has_workspace_role(workspace_id, array['owner', 'admin']::public.workspace_role[]))
  );
revoke update on public.projects from anon, authenticated;
grant update (name, description, status, module, due_on) on public.projects to authenticated;

create policy "project members: members read" on public.project_members
  for select to authenticated using (public.is_workspace_member(public.project_workspace(project_id)));
create policy "project members: members assign teammates" on public.project_members
  for insert to authenticated
  with check (
    public.is_workspace_member(public.project_workspace(project_id))
    and public.is_user_in_workspace(public.project_workspace(project_id), user_id)
  );
create policy "project members: members unassign" on public.project_members
  for delete to authenticated using (public.is_workspace_member(public.project_workspace(project_id)));
create policy "project members: members change role" on public.project_members
  for update to authenticated
  using (public.is_workspace_member(public.project_workspace(project_id)))
  with check (public.is_workspace_member(public.project_workspace(project_id)));
revoke update on public.project_members from anon, authenticated;
grant update (role) on public.project_members to authenticated;

create policy "assets: members read" on public.assets
  for select to authenticated using (public.is_workspace_member(workspace_id));
create policy "assets: members register uploads" on public.assets
  for insert to authenticated with check (public.is_workspace_member(workspace_id));
create policy "assets: members update" on public.assets
  for update to authenticated
  using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id));
create policy "assets: members delete" on public.assets
  for delete to authenticated using (public.is_workspace_member(workspace_id));
-- Only the server (after checking the stored object) marks an upload ready.
revoke update on public.assets from anon, authenticated;
grant update (file_name, project_id, kind) on public.assets to authenticated;

-- Marks an upload ready once its object exists with the expected size and type.
create or replace function public.confirm_asset_upload(p_asset uuid)
returns public.assets language plpgsql security definer set search_path = '' as $$
declare
  a public.assets;
  o record;
begin
  select * into a from public.assets where id = p_asset for update;
  if not found or not public.is_workspace_member(a.workspace_id) then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if a.status = 'ready' then return a; end if;
  select (metadata ->> 'size')::bigint as size, metadata ->> 'mimetype' as mime into o
  from storage.objects where bucket_id = a.bucket and name = a.storage_path;
  if not found then raise exception 'upload_missing' using errcode = 'P0001'; end if;
  if o.size is distinct from a.size_bytes or o.mime is distinct from a.mime_type then
    raise exception 'upload_mismatch' using errcode = 'P0001';
  end if;
  update public.assets set status = 'ready' where id = p_asset returning * into a;
  return a;
end $$;
revoke execute on function public.confirm_asset_upload(uuid) from public, anon;

-- ─────────────────────────── Storage ─────────────────────────────
-- Private bucket. Objects are addressed as {workspace_id}/{kind}/{asset_id}/{file}.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'workspace-files', 'workspace-files', false, 26214400,
  array[
    'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml',
    'application/pdf', 'text/plain', 'text/markdown', 'text/csv',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation'
  ]
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Uploads must match a pending asset record the member created first.
create or replace function public.can_write_object(p_name text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.assets a
    where a.storage_path = p_name and a.status = 'pending' and public.is_workspace_member(a.workspace_id)
  );
$$;

create policy "workspace files: members read" on storage.objects
  for select to authenticated
  using (bucket_id = 'workspace-files' and public.is_workspace_member(public.try_uuid((storage.foldername(name))[1])));
create policy "workspace files: members upload to registered paths" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'workspace-files' and public.can_write_object(name));
create policy "workspace files: members delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'workspace-files' and public.is_workspace_member(public.try_uuid((storage.foldername(name))[1])));
