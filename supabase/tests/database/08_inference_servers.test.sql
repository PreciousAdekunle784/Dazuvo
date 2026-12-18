-- Inference servers and concurrency slots: admins only, self-hosted only, slots taken and released by the server alone.
begin;
create extension if not exists pgtap with schema extensions;
select plan(18);

create function pg_temp.new_user(p_email text) returns uuid language plpgsql as $$
declare v uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email, encrypted_password, raw_user_meta_data, raw_app_meta_data, created_at, updated_at, email_confirmed_at)
  values (v, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', p_email, 'x',
          jsonb_build_object('full_name', split_part(p_email, '@', 1)), '{}'::jsonb, now(), now(), now());
  return v;
end $$;
create function pg_temp.act_as(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', jsonb_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create function pg_temp.reset_role() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claims', '', true);
end $$;
grant execute on all functions in schema pg_temp to authenticated, anon;
create temp table ids (k text primary key, v uuid);
grant all on ids to authenticated, anon;

update registration_settings set mode = 'open';
insert into ids values ('amy', pg_temp.new_user('amy@inf.test')), ('root', pg_temp.new_user('root@inf.test'));
update profiles set platform_role = 'admin' where id = (select v from ids where k = 'root');

insert into ai_providers (id, label, kind, adapter, base_url, secret_env)
values ('db-vllm', 'DB vLLM', 'self_hosted', 'vllm', 'https://gpu.example.com/v1', 'DAZUVO_PROVIDER_KEY_DB_VLLM'),
       ('db-ext', 'DB External', 'external', 'openai_compatible', 'https://api.example.com/v1', null);
insert into inference_servers (provider_id, gpu_type, gpu_count, max_concurrency, hourly_cost_usd) values ('db-vllm', 'NVIDIA L40S', 1, 2, 0.85);

-- ── People: see nothing, change nothing, take no slots ──────────────────
select pg_temp.act_as((select v from ids where k = 'amy'));
select is((select count(*)::int from inference_servers), 0, 'people cannot see inference servers');
select is((select count(*)::int from inference_slots), 0, 'people cannot see slots');
update inference_servers set max_concurrency = 9999 where provider_id = 'db-vllm';
select throws_ok($$ select acquire_inference_slot('db-vllm', 60) $$, '42501', null, 'people cannot take slots');
select throws_ok($$ insert into inference_slots (provider_id, expires_at) values ('db-vllm', now() + interval '1 hour') $$, '42501', null, 'people cannot write slots');
select pg_temp.reset_role();
select is((select max_concurrency from inference_servers where provider_id = 'db-vllm'), 2, 'people cannot change a server');

-- ── Administrators manage servers but don't take slots themselves ─────
select pg_temp.act_as((select v from ids where k = 'root'));
select is((select count(*)::int from inference_servers where provider_id = 'db-vllm'), 1, 'admins see inference servers');
select lives_ok($$ update inference_servers set region = 'eu-test' where provider_id = 'db-vllm' $$, 'admins change server details');
select throws_ok($$ insert into inference_servers (provider_id) values ('db-ext') $$, '23514', 'inference_server_requires_self_hosted', 'external providers have no inference server');
select throws_ok($$ update ai_providers set kind = 'external' where id = 'db-vllm' $$, '23514', 'inference_server_requires_self_hosted', 'a provider with a server stays self-hosted');
select throws_ok($$ update ai_providers set adapter = 'vllm' where id = 'db-ext' $$, '23514', null, 'vLLM is for self-hosted providers only');
select throws_ok($$ update ai_providers set start_timeout_ms = 90000, timeout_ms = 60000 where id = 'db-vllm' $$, '23514', null, 'the start limit fits within the request limit');
select throws_ok($$ update inference_servers set max_concurrency = 0 where provider_id = 'db-vllm' $$, '23514', null, 'a concurrency limit is at least 1');
select throws_ok($$ select acquire_inference_slot('db-vllm', 60) $$, '42501', null, 'admins in the browser cannot take slots');
select pg_temp.reset_role();

-- ── The server takes and releases slots, up to the limit ───────────────
set local role service_role;
create temp table slot (n int, v uuid);
insert into slot select 1, acquire_inference_slot('db-vllm', 60);
insert into slot select 2, acquire_inference_slot('db-vllm', 60);
insert into slot select 3, acquire_inference_slot('db-vllm', 60);
select is((select count(*)::int from slot where v is not null), 2, 'slots are taken up to the limit');
select ok((select v is null from slot where n = 3), 'a full server gives no slot');
select release_inference_slot((select v from slot where n = 1));
select ok(acquire_inference_slot('db-vllm', 60) is not null, 'a released slot can be taken again');
-- Expired slots don't count.
reset role;
update inference_slots set expires_at = now() - interval '1 second' where provider_id = 'db-vllm';
set local role service_role;
select ok(acquire_inference_slot('db-vllm', 60) is not null, 'expired slots are freed');
reset role;

-- ── Changes are audited ───────────────────────────────────────────────
select ok(exists (select 1 from audit_logs where action = 'inference_server.updated' and target_id = 'db-vllm' and metadata ->> 'gpu_type' = 'NVIDIA L40S'),
  'server changes are audited');

select * from finish();
rollback;
