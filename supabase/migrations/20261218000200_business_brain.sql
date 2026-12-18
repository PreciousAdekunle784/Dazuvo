-- DAZUVO Phase One — Business Brain: structured, workspace-scoped business context.
-- Normalised by concern; no single unstructured blob.

create table public.business_profiles (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  business_name text check (char_length(business_name) <= 120),
  website text check (char_length(website) <= 300),
  industry text check (char_length(industry) <= 120),
  business_type text check (char_length(business_type) <= 60),
  description text check (char_length(description) <= 4000),
  value_proposition text check (char_length(value_proposition) <= 2000),
  differentiators text check (char_length(differentiators) <= 2000),
  pricing_notes text check (char_length(pricing_notes) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.offerings (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null default 'product' check (kind in ('product', 'service')),
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 2000),
  pricing text check (char_length(pricing) <= 300),
  value_proposition text check (char_length(value_proposition) <= 1000),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index offerings_ws_idx on public.offerings (workspace_id, position);

create table public.audience_segments (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 120),
  description text check (char_length(description) <= 2000),
  problems text check (char_length(problems) <= 2000),
  motivations text check (char_length(motivations) <= 2000),
  needs text check (char_length(needs) <= 2000),
  objections text check (char_length(objections) <= 2000),
  is_primary boolean not null default false,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index audience_segments_ws_idx on public.audience_segments (workspace_id, position);
create unique index audience_one_primary on public.audience_segments (workspace_id) where is_primary;

create table public.brand_profiles (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  voice text check (char_length(voice) <= 2000),
  positioning text check (char_length(positioning) <= 2000),
  messaging_guidelines text check (char_length(messaging_guidelines) <= 4000),
  tagline text check (char_length(tagline) <= 200),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.brand_colors (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  name text check (char_length(name) <= 60),
  hex text not null check (hex ~ '^#[0-9a-f]{6}$'),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index brand_colors_ws_idx on public.brand_colors (workspace_id, position);

create table public.marketing_profiles (
  workspace_id uuid primary key references public.workspaces (id) on delete cascade,
  channels text[] not null default '{}' check (cardinality(channels) <= 30),
  challenges text check (char_length(challenges) <= 2000),
  current_activities text check (char_length(current_activities) <= 2000),
  growth_priorities text check (char_length(growth_priorities) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.marketing_objectives (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 160),
  detail text check (char_length(detail) <= 1000),
  status text not null default 'active' check (status in ('active', 'achieved', 'paused')),
  position integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index marketing_objectives_ws_idx on public.marketing_objectives (workspace_id, position);

-- Free-form knowledge: notes, links and uploaded documents (via assets).
create table public.knowledge_items (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces (id) on delete cascade,
  kind text not null check (kind in ('note', 'link', 'document')),
  category text not null default 'general'
    check (category in ('general', 'business', 'offerings', 'audience', 'brand', 'marketing')),
  title text not null check (char_length(btrim(title)) between 1 and 160),
  body text check (char_length(body) <= 20000),
  url text check (char_length(url) <= 600),
  asset_id uuid,
  created_by uuid references public.profiles (id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index knowledge_items_ws_idx on public.knowledge_items (workspace_id, updated_at desc);

do $$
declare t text;
begin
  foreach t in array array['business_profiles', 'offerings', 'audience_segments', 'brand_profiles', 'brand_colors',
                           'marketing_profiles', 'marketing_objectives', 'knowledge_items'] loop
    execute format('create trigger %I before update on public.%I for each row execute function public.set_updated_at()', t || '_updated_at', t);
    execute format('alter table public.%I enable row level security', t);
    execute format($p$create policy "members read" on public.%I for select to authenticated using (public.is_workspace_member(workspace_id))$p$, t);
    execute format($p$create policy "members insert" on public.%I for insert to authenticated with check (public.is_workspace_member(workspace_id))$p$, t);
    execute format($p$create policy "members update" on public.%I for update to authenticated using (public.is_workspace_member(workspace_id)) with check (public.is_workspace_member(workspace_id))$p$, t);
    execute format($p$create policy "members delete" on public.%I for delete to authenticated using (public.is_workspace_member(workspace_id))$p$, t);
  end loop;
end $$;

-- Singleton rows are created with the workspace and never deleted on their own.
revoke delete on public.business_profiles, public.brand_profiles, public.marketing_profiles from anon, authenticated;
-- knowledge_items.created_by is set by the server; members cannot forge it.
create or replace function public.stamp_created_by()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.created_by := auth.uid();
  return new;
end $$;
create trigger knowledge_items_created_by before insert on public.knowledge_items
  for each row execute function public.stamp_created_by();
