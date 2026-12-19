-- Settings and profile: personal details, regional formats, appearance and AI preferences.
-- Safe to run more than once.

alter table public.profiles
  add column if not exists first_name text check (char_length(first_name) <= 60),
  add column if not exists last_name text check (char_length(last_name) <= 60),
  add column if not exists display_name text check (char_length(display_name) <= 60),
  add column if not exists bio text check (char_length(bio) <= 280),
  -- Written only by the server after it has checked and re-encoded the image.
  add column if not exists avatar_path text check (avatar_path ~ '^avatars/[0-9a-f-]{36}/[0-9a-z]{6,40}\.webp$'),
  add column if not exists locale text not null default 'en' check (locale in ('en')),
  add column if not exists region text check (region ~ '^[A-Z]{2}$'),
  add column if not exists timezone text check (char_length(timezone) between 1 and 64 and timezone ~ '^[A-Za-z0-9_+/-]+$'),
  add column if not exists date_format text not null default 'dmy' check (date_format in ('dmy', 'mdy', 'ymd')),
  add column if not exists time_format text not null default '24h' check (time_format in ('12h', '24h')),
  add column if not exists theme text not null default 'light' check (theme in ('light', 'dark', 'system')),
  add column if not exists density text not null default 'comfortable' check (density in ('comfortable', 'compact')),
  add column if not exists response_style text not null default 'balanced' check (response_style in ('balanced', 'direct', 'detailed', 'friendly', 'formal')),
  add column if not exists response_length text not null default 'auto' check (response_length in ('auto', 'short', 'long')),
  add column if not exists brain_default boolean not null default true,
  add column if not exists usage_popups boolean not null default true;

-- People who signed up before first and last names existed: split the full name once.
update public.profiles
set first_name = left(split_part(btrim(full_name), ' ', 1), 60),
    last_name = nullif(left(btrim(substr(btrim(full_name), char_length(split_part(btrim(full_name), ' ', 1)) + 1)), 60), '')
where first_name is null and btrim(full_name) <> '';

-- A timezone must be one Postgres knows, so dates can be shown in it.
create or replace function public.guard_profile_timezone()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.timezone is not null and not exists (select 1 from pg_catalog.pg_timezone_names where name = new.timezone) then
    raise exception 'invalid_timezone' using errcode = '22023';
  end if;
  return new;
end $$;
drop trigger if exists profiles_timezone_guard on public.profiles;
create trigger profiles_timezone_guard before insert or update of timezone on public.profiles
  for each row execute function public.guard_profile_timezone();
revoke execute on function public.guard_profile_timezone() from public, anon, authenticated;

grant update (first_name, last_name, display_name, bio, locale, region, timezone, date_format, time_format, theme, density,
  response_style, response_length, brain_default, usage_popups)
  on public.profiles to authenticated;
