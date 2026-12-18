-- DAZUVO: text integration (infrastructure stage 7).
--
-- API keys can be allowed to include their workspace's Business Brain in chat
-- requests. Both the key's permission and the request itself must ask for it,
-- and the request log records every request that used it.

-- A key permission for Business Brain context. It's used together with "chat".
alter table public.api_key_permissions drop constraint if exists api_key_permissions_scope_check;
alter table public.api_key_permissions
  add constraint api_key_permissions_scope_check
  check (scope in ('models:read', 'chat', 'business_context', 'images', 'audio', 'video', 'jobs'));

-- Whether the request's prompt included the workspace's Business Brain (dashboard or API).
alter table public.ai_requests add column business_context boolean not null default false;

-- To reverse this migration:
--   delete from public.api_key_permissions where scope = 'business_context';
--   alter table public.api_key_permissions drop constraint api_key_permissions_scope_check;
--   alter table public.api_key_permissions add constraint api_key_permissions_scope_check
--     check (scope in ('models:read', 'chat', 'images', 'audio', 'video', 'jobs'));
--   alter table public.ai_requests drop column business_context;
