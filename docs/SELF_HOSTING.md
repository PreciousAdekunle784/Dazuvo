# Running DAZUVO's own models on a rented GPU (vLLM)

> On RunPod, follow [RUNPOD.md](RUNPOD.md). It covers Pods and Serverless
> endpoints and refers back here for the reverse proxy and scheduled readings.

This runbook takes one open-weight model from "chosen" to "serving DAZUVO
requests" on a rented GPU server, using [vLLM](https://docs.vllm.ai). Nothing
here is deployed yet: DAZUVO's code is ready for a server, and the server
itself is the step below.

What DAZUVO does with the server once it is registered:
- It sends chat requests to vLLM's OpenAI-style API (`/v1/chat/completions`,
  streamed).
- It reads `/health` and Prometheus `/metrics` for these figures:
  - requests running and waiting (`vllm:num_requests_running`,
    `vllm:num_requests_waiting`);
  - KV-cache use (`vllm:kv_cache_usage_perc`).
  A server reporting a queue or a nearly full cache is tried after quieter
  deployments of the same model.
- It sends no more requests at once than the limit you set. Extra requests go
  to the model's next deployment, or are refused as busy.
- A server that doesn't start replying within the start limit is abandoned
  for the next deployment, and the request log records it. Reasoning a model
  streams before its answer counts as a start. The last deployment left is
  waited for, up to the request time limit.
- The request time limit is how long DAZUVO waits without hearing from the
  server, so a long reply that keeps streaming isn't cut off.
- A server that answered but was slow isn't marked as not responding.

## 1. Decide

- **GPU host.** Rent a dedicated GPU instance by the hour from a GPU cloud.
  - Shared web hosting can't run GPU inference.
  - Don't buy hardware at this stage.
  - Prices and availability change often, so compare current offers. Billing
    usually runs while the instance is on, even when it's idle.
- **Model.** For each candidate, check three things before renting anything:
  1. **Licence.** Read the model's licence and confirm commercial use is
     allowed for DAZUVO's use. Record it on the model (Admin → AI → Models:
     Licence, Licence link, Commercial use).
  2. **vLLM support.** The model's architecture must be in vLLM's supported
     models list for the vLLM version you'll run.
  3. **GPU memory.** A rough guide:
     - The weights need about *parameters × bytes per parameter*: 2 bytes for
       BF16/FP16, 1 for FP8, about 0.5 for 4-bit quantised.
     - The KV cache needs room on top. It grows with context length and with
       the number of requests at once.
     - Example: an 8-billion-parameter model in BF16 needs about 16 GB for
       weights alone, so a 24 GB GPU leaves little room for the cache, while
       48 GB is comfortable.
     - Confirm by starting the server (step 3): vLLM refuses to start, or
       reports the cache it could allocate.

## 2. Prepare the server

On an Ubuntu GPU instance:
- the NVIDIA driver;
- Docker, with the NVIDIA Container Toolkit;
- SSH with key login only, and password login turned off.

Most GPU clouds offer an image with the first two installed. Check that the
GPU is visible:

```sh
nvidia-smi
```

Choose a long random key for the server. It's the key DAZUVO sends, and the
reverse proxy checks it on every path:

```sh
openssl rand -hex 32
```

Keep it in a root-only file on the server, for example `/etc/dazuvo/vllm.env`:

```sh
VLLM_API_KEY=<the key>
HF_TOKEN=<a Hugging Face token, if the model is gated>
```

## 3. Start vLLM

This follows vLLM's documented Docker command, with these changes:
- the port is bound to `127.0.0.1`, so only the reverse proxy can reach it;
- the server name is DAZUVO's;
- the image is pinned to a version you tested. Replace `<version>`; don't use
  `latest` in production.

```sh
docker run -d --name vllm --restart unless-stopped \
  --runtime nvidia --gpus all \
  -v ~/.cache/huggingface:/root/.cache/huggingface \
  --env-file /etc/dazuvo/vllm.env \
  -p 127.0.0.1:8000:8000 \
  --ipc=host \
  vllm/vllm-openai:<version> \
  --model <organisation/model-name> \
  --served-model-name <model-id-for-dazuvo> \
  --max-model-len 8192 \
  --gpu-memory-utilization 0.90
```

- `--served-model-name` is the ID DAZUVO sends. You'll enter it as the
  model's ID on that provider.
- `--max-model-len` caps prompt plus reply length. Lower it if the KV cache
  doesn't fit.
- `--tensor-parallel-size N` spreads one model over N GPUs on the machine.
- `VLLM_API_KEY` in the env file makes vLLM require the key on `/v1`.
  - vLLM doesn't apply it to `/health` or `/metrics`.
  - The proxy in step 4 protects every path, including those two.

Follow the log until the server reports it is ready:

```sh
docker logs -f vllm
```

## 4. Put HTTPS and the key in front of it

DAZUVO only accepts `https://` addresses in production. It refuses private,
loopback and cloud-metadata addresses. Point a DNS name at the server, for
example `gpu-fra-1.<your domain>`, and run a reverse proxy.

With [Caddy](https://caddyserver.com), which obtains the certificate itself,
`/etc/caddy/Caddyfile` is:

```
gpu-fra-1.example.com {
	@authorised header Authorization "Bearer {$VLLM_API_KEY}"
	handle @authorised {
		reverse_proxy 127.0.0.1:8000 {
			flush_interval -1
		}
	}
	respond 401
}
```

- Give Caddy the key as the `VLLM_API_KEY` environment variable (for example
  `EnvironmentFile=/etc/dazuvo/vllm.env` in its systemd unit).
- `flush_interval -1` passes streamed replies through as they're generated.

Open only ports 22 (your address only, if the host allows it), 80 and 443 in
the host's firewall.

Check from your own computer:

```sh
curl -s https://gpu-fra-1.example.com/v1/models -H "Authorization: Bearer <the key>"
curl -s https://gpu-fra-1.example.com/metrics -H "Authorization: Bearer <the key>" | grep vllm:num_requests
curl -s -o /dev/null -w "%{http_code}\n" https://gpu-fra-1.example.com/metrics
```

The first two answer, and the last prints `401`.

## 5. Register it in DAZUVO

1. **Vercel:** add the key as an environment variable whose name starts with
   `DAZUVO_PROVIDER_KEY_`, for example `DAZUVO_PROVIDER_KEY_GPU_FRA_1`. Redeploy.
   - Alternatively, to make this the built-in DAZUVO model server, set
     `DAZUVO_AI_BASE_URL` to `https://gpu-fra-1.example.com/v1` and
     `DAZUVO_AI_API_KEY` to the key instead.
2. **Admin → AI models → Providers and deployments → Add a provider:**
   - Runs on: DAZUVO's own server.
   - API address: `https://gpu-fra-1.example.com/v1`.
   - Key variable: `DAZUVO_PROVIDER_KEY_GPU_FRA_1`.
   - Server software: vLLM.
   - Time limits: keep the defaults at first. Raise the start limit if long
     prompts take a while before the first word.
   - Server: hosting, region, GPU and number of GPUs, and the rental cost as
     billed. The cost is used for estimates in a later stage; DAZUVO doesn't
     read your bills.
   - Most requests at once: start low, for example 8, and raise it while
     watching "waiting" and the KV cache at real load.
3. **Check now.** It should list `<model-id-for-dazuvo>` and show the load.
4. **Models and routing:** register the model (or edit one):
   - its provider is this server;
   - its model ID is `<model-id-for-dazuvo>`;
   - fill in the licence fields;
   - keep it switched off until step 7.

   To run a model that's already registered on a second server instead, use
   "Add a deployment".

## 6. Scheduled readings (recommended)

Without a schedule, DAZUVO checks a vLLM server again after a request when its
last reading is more than a minute old. A schedule keeps readings current
while nobody is using it, and notices a server that has gone down.

1. Generate a secret (`openssl rand -hex 32`). Add it on Vercel as
   `DAZUVO_CRON_SECRET` and redeploy.
2. In Supabase:
   - turn on the `pg_cron` and `pg_net` extensions (Database → Extensions);
   - then run this in the SQL Editor, with your secret and app address:

```sql
select vault.create_secret('<the same secret>', 'dazuvo_cron_secret');

select cron.schedule('dazuvo-inference-poll', '* * * * *', $$
  select net.http_post(
    url := 'https://<your-app>.vercel.app/api/internal/inference/poll',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'dazuvo_cron_secret')
    )
  );
$$);
```

The provider list then says "at the last scheduled reading". To stop it:
`select cron.unschedule('dazuvo-inference-poll');`.

Video and other background jobs use the same secret. This schedule moves
along jobs nobody is reading and picks up ones whose worker stopped; without
it, a job waits until a client reads it:

```sql
select cron.schedule('dazuvo-jobs', '* * * * *', $$
  select net.http_post(
    url := 'https://<your-app>.vercel.app/api/internal/jobs/run',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'dazuvo_cron_secret')
    )
  );
$$);
```

To stop it: `select cron.unschedule('dazuvo-jobs');`.

## 7. Evaluate before switching it on

- First send the model the kinds of request DAZUVO's people will send,
  directly to the server with `curl` (step 4's address and key, on
  `/v1/chat/completions`).
- There is no admin-only preview yet: switching a model on in DAZUVO makes it
  available to everyone. Do the final check through DAZUVO at a quiet time.
- Note the reply quality, time to first word, and the load at the limit you
  chose.
- Record what you measured in the server's notes. A table for evaluations
  comes in a later stage.
- Don't enter speeds or quality figures you haven't measured.
- Only then switch the model on.

## Running it

- **Costs:** the GPU is billed while the instance runs. Stop or delete
  instances you aren't using. Before stopping one that's in use, switch its
  provider off in DAZUVO, so requests stop going to it.
- **Updating vLLM or the model:**
  1. Start the new version on a second server and register it as another
     deployment.
  2. Check it.
  3. Switch the old deployment off, then remove it.
- **Rotating the key:**
  1. Set the new key on the server (env file, then
     `docker restart vllm` and `systemctl restart caddy`).
  2. Set it on Vercel, then redeploy.
  3. Requests fail with "refused DAZUVO's credentials" between the two steps,
     so do this at a quiet time or through a second deployment.
- **Security:** keep the OS and Docker updated, and don't expose port 8000. The
  key never goes in DAZUVO's database or admin pages.

## When something's wrong

| What you see | Likely cause |
| --- | --- |
| "DAZUVO_PROVIDER_KEY_… isn't set on this server." | The Vercel variable is missing or the app wasn't redeployed after adding it. |
| "The model server refused DAZUVO's credentials." | The key on Vercel and the server's `VLLM_API_KEY` differ. |
| "Its metrics couldn't be read" after Check now | The proxy isn't passing `/metrics`, or it needs the key and the key differs. |
| "didn't start replying in time" in the request log | The server is overloaded, or prompts are long: lower "Most requests at once" or raise the start limit. |
| Requests answered by another deployment | The server was full, queueing, or failed; the request log's deployment and attempts columns say which. |
