-- DAZUVO: RunPod Serverless as server software for DAZUVO's own models.
--
-- A self-hosted provider can now be a RunPod Serverless endpoint running the
-- vLLM worker (OpenAI-style address https://api.runpod.ai/v2/<endpoint>/openai/v1).
-- DAZUVO reads the endpoint's /health (workers and queue) for its load, which
-- doesn't start a worker. RunPod Pods keep using the 'vllm' software.
-- Idempotent: safe to run more than once.

alter table public.ai_providers drop constraint if exists ai_providers_adapter_check;
alter table public.ai_providers
  add constraint ai_providers_adapter_check check (adapter in ('openai_compatible', 'vllm', 'runpod_serverless'));

-- vLLM and RunPod endpoints are software DAZUVO runs itself; external providers are reached through their API only.
alter table public.ai_providers drop constraint if exists ai_providers_vllm_self_hosted;
alter table public.ai_providers
  add constraint ai_providers_vllm_self_hosted check (adapter = 'openai_compatible' or kind = 'self_hosted');

-- Rollback:
--   update public.ai_providers set adapter = 'openai_compatible' where adapter = 'runpod_serverless';
--   then restore both constraints with adapter in ('openai_compatible', 'vllm') and (adapter <> 'vllm' or kind = 'self_hosted').
