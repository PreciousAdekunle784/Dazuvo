# Running DAZUVO's own models on RunPod

This runbook takes DAZUVO from "the code is ready" to "our own models answer
people", on [RunPod](https://www.runpod.io). Nothing here is deployed yet. The
code is ready and tested against a stand-in server, and the RunPod side is the
steps below.

The plan has two parts:
- **Now:** run proven open-weight models, licence-checked for commercial use,
  on RunPod under DAZUVO's own model names. They replace Gemini.
- **Later:** fine-tune them on DAZUVO's own data, once there are enough good
  example conversations to train on. That is a separate stage.

DAZUVO uses RunPod in two ways at once (the "both" setup):

| | RunPod Pod | RunPod Serverless |
|---|---|---|
| What it is | A dedicated GPU running vLLM, always on | RunPod's vLLM worker, started per request and able to scale to zero |
| Billing | Every hour it's on, even when idle | Per second while working; nothing when scaled to zero (unless you keep active workers) |
| Speed | Always warm | The first request after idle waits for a worker to start (a cold start) |
| Role in DAZUVO | First choice for each model | Overflow when the Pod is full, and backup when it's down |
| DAZUVO software setting | **vLLM** | **RunPod Serverless** |
| What DAZUVO reads | `/health` and `/metrics` (requests running and waiting, KV cache) | The endpoint's `/health` (jobs running and queued). Never `/models`, which would start a GPU worker |

## 1. Choose the models

DAZUVO has five model slots. Models 1 and 2 are in the free plan, and models 3,
4 and 5 are in every paid plan. Which slot a model fills is set in Admin →
Models and Admin → Plans and billing, never in the code.

**Licences.** On 19 December 2026 these were read on each model's Hugging Face
page. All are Apache 2.0, which allows commercial use, and none is gated. Check
again before deploying, and record the licence on the model in Admin → AI →
Models.

| Candidate | Size (from Hugging Face) | Notes | Rough GPU memory for the weights |
|---|---|---|---|
| `google/gemma-4-E4B-it` | 8 B | Small and quick; also reads images | about 16 GB in BF16 |
| `google/gemma-4-12B-it` | 12 B | Reads images | about 24 GB in BF16 |
| `google/gemma-4-26B-A4B-it` | 26 B, mixture of experts | Few active parameters per token, so cheap to run for its size | about 52 GB in BF16 |
| `Qwen/Qwen3.8-27B` (or `-FP8`) | 28 B | Reads images and video | about 28 GB in FP8 |
| `Qwen/Qwen4-35B-A3B` (or `-FP8`) | 57 B stored, mixture of experts | Released 3 December 2026; 1M-token context; vLLM has a recipe | about 57 GB in FP8 |
| `openai/gpt-oss-120b` | 117 B | Text only; also published under a usage policy | Shipped quantised; plan for an 80 GB GPU |
| `mistralai/Mistral-Small-4-119B-2603` | 119 B | | Needs more than one 80 GB GPU in BF16 |

**A starting assignment.** These are smaller-to-larger choices. Nothing says
they are better than each other until DAZUVO's own evaluation (stage B7) has
measured it:

| Slot | Plan | Suggested first choice |
|---|---|---|
| 1 | Free | `google/gemma-4-12B-it` |
| 2 | Free | `google/gemma-4-26B-A4B-it` |
| 3 | Paid | `Qwen/Qwen3.8-27B-FP8` |
| 4 | Paid | `Qwen/Qwen4-35B-A3B-FP8` |
| 5 | Paid | `openai/gpt-oss-120b` |

**Start with two, not five.** One free model and one paid model (for example
slots 2 and 4) prove the whole path while keeping the GPU bill small. Add the
others once real traffic shows what's needed.

**Memory.** The weights take about *parameters × bytes per parameter*: 2 bytes
in BF16, 1 in FP8, about 0.5 at 4-bit. The KV cache needs room on top, more
with longer contexts and more requests at once. These are estimates. Starting
the model on the GPU is the real test: vLLM refuses to start, or reports the
cache it could allocate.

**Model names people see.** Give each slot a DAZUVO name in Admin → Models,
for example "DAZUVO Lite". Keep the open model's ID as the deployment's model
ID. Don't describe one model as smarter or better than another until the
evaluation results exist.

## 2. RunPod account and keys

1. Create the RunPod account and add credit. Turn on spending alerts.
2. **RunPod API key, for Serverless only.** Settings → API Keys → Create:
   - Permission: **Restricted**. Give it access to DAZUVO's Serverless
     endpoints only, and nothing else. A full-access key can create and delete
     anything on the account.
   - Copy it once. It goes into Vercel (step 3.4), never into chat, code or
     the database.
3. **Pod key.** Make a separate long random key for each Pod
   (`openssl rand -hex 32`). vLLM checks it on every API request.

## 3. Serverless endpoint (overflow and backup)

1. RunPod console → Serverless → **New Endpoint**. Choose the **vLLM** worker
   from the RunPod Hub, at the latest worker version. Write down the version so
   you can repeat it.
2. Settings:
   - **Model:** the Hugging Face ID, for example `Qwen/Qwen4-35B-A3B-FP8`. RunPod
     caches the model, so later cold starts skip the download.
   - **Max Model Length** (`MAX_MODEL_LEN`): start at `16384`. Lower it if the
     worker runs out of memory.
   - `OPENAI_SERVED_MODEL_NAME_OVERRIDE`: the ID DAZUVO will send, for example
     `dazuvo-4`. If you leave it out, use the Hugging Face ID in DAZUVO
     instead.
   - **GPU:** one with enough memory for the model (section 1). List a second
     GPU type as a fallback so a worker can start when the first is sold out.
   - **Active workers:** `0` to pay nothing when idle, which means cold
     starts. `1` means no cold starts, billed all the time.
   - **Max workers:** how many GPUs it may use at once. This caps the bill.
   - **Idle timeout:** how long a worker stays after a request (default 5 s).
     A longer timeout means fewer cold starts and a bigger bill.
   - **FlashBoot:** keep it on (faster cold starts).
3. Create it and copy the **endpoint ID**. Check it from your own computer.
   The first command doesn't start a worker, and the second does (and is
   billed):

   ```sh
   curl -s https://api.runpod.ai/v2/<endpoint ID>/health -H "Authorization: Bearer <RunPod key>"
   curl -s https://api.runpod.ai/v2/<endpoint ID>/openai/v1/chat/completions \
     -H "Authorization: Bearer <RunPod key>" -H "Content-Type: application/json" \
     -d '{"model":"dazuvo-4","messages":[{"role":"user","content":"Say hello"}]}'
   ```

4. **Vercel:** add `DAZUVO_PROVIDER_KEY_RUNPOD` with the RunPod key (Settings →
   Environment Variables, Production), then redeploy.
5. **DAZUVO → Admin → AI models → Providers and deployments → Add a provider:**
   - Name: `RunPod Serverless`. ID: `runpod-sl`.
   - Runs on: DAZUVO's own server.
   - API address: `https://api.runpod.ai/v2/<endpoint ID>/openai/v1`. DAZUVO
     accepts only this shape, and only on `api.runpod.ai`, so the key goes
     nowhere else.
   - Key variable: `DAZUVO_PROVIDER_KEY_RUNPOD`.
   - Server software: **RunPod Serverless (vLLM worker)**.
   - Start time limit: long enough for a cold start if Active workers is `0`.
     Measure one cold start and add a margin; the limit is at most 300 s. With
     an active worker, keep the default.
   - Server details: Hosting `RunPod Serverless`, the GPU, and the price RunPod
     shows for that GPU per hour, for estimates.
6. Click **Check now**. It should say "Connected" and show jobs running and
   waiting. It doesn't list models, because asking would start a worker.

**RunPod scales idle endpoints down.** After 7 days with no requests RunPod
lowers max workers to 2. After 14 days it sets them to 0 and emails you the
day before. An overflow endpoint that rarely gets traffic can therefore stop
taking requests. When RunPod's email arrives, raise max workers again. While
max workers is 0, DAZUVO's start time limit moves requests on instead of
waiting forever.

## 4. Pod (first choice)

1. RunPod console → Pods → **Deploy**. Pick a GPU with enough memory (section
   1). Use Secure Cloud for a stable machine.
2. Template: a custom one with:
   - **Container image:** `vllm/vllm-openai:<version>`, pinned to a version
     you tested, never `latest`.
   - **Start command (arguments):**
     `--model <Hugging Face ID> --served-model-name <ID DAZUVO sends> --host 0.0.0.0 --port 8000 --max-model-len 16384 --gpu-memory-utilization 0.90`
   - **Environment variables:** `VLLM_API_KEY` = the Pod key from step 2.3.
     Add `HF_TOKEN` only for a gated model (none of the candidates above is
     gated).
   - **Expose HTTP ports:** `8000`.
   - A volume for `/root/.cache/huggingface`, so a restart doesn't download
     the model again.
3. When the log says the server is ready, its address is
   `https://<pod ID>-8000.proxy.runpod.net`. Check it:

   ```sh
   curl -s https://<pod ID>-8000.proxy.runpod.net/v1/models -H "Authorization: Bearer <Pod key>"
   ```

4. **Vercel:** add `DAZUVO_PROVIDER_KEY_RUNPOD_POD_1` with the Pod key, then
   redeploy.
5. **DAZUVO → Add a provider:**
   - Name: `RunPod Pod 1`. ID: `runpod-pod-1`. Runs on: DAZUVO's own server.
   - API address: `https://<pod ID>-8000.proxy.runpod.net/v1`.
   - Key variable: `DAZUVO_PROVIDER_KEY_RUNPOD_POD_1`.
   - Server software: **vLLM (including a RunPod Pod)**.
   - Start time limit: under 100 s (see the proxy limits below). The default
     20 s is fine.
   - Server details: Hosting `RunPod Pod`, the GPU and count, the hourly price
     RunPod shows, and **Most requests at once**. Start at 8 and raise it while
     watching "waiting" and the KV cache under real load.
6. **Check now** shows the models served and the load.

**RunPod's HTTP proxy, limits to know:**
- **100-second limit.** Cloudflare closes a request with no response after 100
  seconds. Streamed replies start in seconds, so this matters only if a model
  takes longer than that before its first word.
- **`/health` and `/metrics` are public.** vLLM's key protects the `/v1` API
  (prompts and replies) but not those two paths, and the proxy can't add a
  key. They reveal load figures, not conversations. To close them too, put a
  reverse proxy in front as in [SELF_HOSTING.md](SELF_HOSTING.md) step 4,
  reached through a TCP port.
- **A new Pod has a new address.** Stopping and starting keeps the Pod ID;
  deleting and re-deploying changes it. Update the provider's address in
  DAZUVO if it changes.
- **Billing:** a running Pod is billed every hour. A stopped Pod costs only its
  storage.

## 5. Put the model on both

1. **Admin → Models:** register the model (or edit one):
   - provider: `RunPod Pod 1`;
   - model ID: the served name (for example `dazuvo-4`);
   - display name: its DAZUVO name;
   - the licence fields;
   - keep it **switched off** until step 4 below.
2. **Add a deployment:** the same model on `RunPod Serverless`, with the same
   model ID and a later priority (a higher number), so the Pod is tried first.
3. **Routing strategy:** "Self-hosted first" or "Self-hosted only". Both are
   self-hosted, so the order comes from priority, then health and load. DAZUVO
   moves a request to the Serverless endpoint when any of these happens:
   - the Pod is full (Most requests at once);
   - the Pod reports a queue;
   - the Pod is down, or doesn't start replying within its start time limit.
   Every request records which deployment answered.
4. Send test messages as an administrator, then switch the model on.
5. **Admin → Plans and billing:** include slots 1 and 2 in Free, and all five
   in Paid.
6. Once our models answer reliably, switch Gemini off in Admin → Providers.

## 6. Scheduled readings

Set up the one-minute poll in [SELF_HOSTING.md](SELF_HOSTING.md) section 6
(`DAZUVO_CRON_SECRET`, `pg_cron`). It reads each Pod's `/health` and
`/metrics`, and each Serverless endpoint's `/health`. None of these readings
starts a Serverless worker, so the poll adds nothing to the RunPod bill.

## 7. What is and isn't done

- **Done and tested against the stand-in server (`tests/e2e/runpod.spec.ts`,
  `tests/unit/runpod.test.ts`):**
  - the RunPod Serverless software setting, its address check and its
    `/health` reading;
  - the check never asks the endpoint for models;
  - a Pod as vLLM, and a full Pod handing requests to the Serverless
    endpoint;
  - wrong addresses and endpoints reported with the reason.
- **Not done until you do the steps above:** no RunPod Pod or endpoint
  exists, and no open model has been deployed or measured. Until then the
  models people use are still the ones registered today (Gemini).
- **Later stages:** the evaluation harness (B7) to measure each model, then
  fine-tuning on DAZUVO's own data.
