# DAZUVO API reference (v1)

DAZUVO's developer API lets a workspace's own software use the same models as
the dashboard. Its requests and responses follow the widely used chat
completions format, so most OpenAI-compatible client libraries work if you
change their base URL and key.

| | |
| --- | --- |
| Base URL | `https://dazuvo.vercel.app/v1` for now. It moves to `https://api.dazuvo.com/v1` once that domain exists; the paths stay the same. Settings → API keys shows the current one. |
| Auth | `Authorization: Bearer dzv_…` with a workspace API key |
| Format | JSON in, JSON out (or server-sent events when streaming) |
| Status | **Available:** models, chat completions, images, audio, video (as jobs), jobs and files. |

## Endpoints at a glance

| Method and path | Permission | Status |
| --- | --- | --- |
| `GET /v1/models` | `models:read` | Available |
| `POST /v1/chat/completions` | `chat` | Available (text, and images for models that read them) |
| `POST /v1/images/generations` | `images` | Available |
| `POST /v1/images/edits` | `images` | Available |
| `POST /v1/audio/transcriptions` | `audio` | Available |
| `POST /v1/audio/speech` | `audio` | Available |
| `POST /v1/videos/generations` | `video` | Available (answers with a job) |
| `POST /v1/videos/understandings` | `video` | Available (answers with a job) |
| `GET /v1/jobs/{job_id}` | `jobs` or `video` | Available |
| `POST /v1/jobs/{job_id}/cancel` | `jobs` or `video` | Available |
| `POST /v1/files` | `images`, `audio` or `video`, by the file's kind | Available (direct uploads, for files too large for a request body) |
| `GET /v1/files/{file_id}` | `images`, `audio` or `video`, by the file's kind | Available |
| `GET /v1/files/{file_id}/content` | `images`, `audio` or `video`, by the file's kind | Available |
| `DELETE /v1/files/{file_id}` | `images`, `audio` or `video`, by the file's kind | Available |

## Authentication

Workspace owners and admins create keys in **Settings → API keys**. A key:

- belongs to the workspace, not to a person. Its requests count against that
  workspace;
- is shown once, when it is created. DAZUVO stores only an HMAC-SHA256
  fingerprint of it, so a lost key can't be recovered. Create a new one or
  rotate it;
- has permissions (`models:read`, `chat`, `business_context`, `images`, `audio`), an
  optional list of allowed models,
  an optional expiry, a per-minute request limit and an optional monthly
  request limit;
- can be **revoked**, which stops it straight away, or **rotated**, which
  creates a replacement with the same settings and lets the old key keep
  working for 24 hours.

Creating, rotating and revoking keys are recorded in the workspace audit log.

Dashboard sign-in and API keys are separate. A browser session cookie is not
accepted by `/v1`, and an API key cannot sign in to the dashboard. The API
sends no CORS headers: call it from your server, never from a web page, where
the key would be visible to anyone.

## Requests and responses

**Request IDs.** Every response has an `x-request-id` header. Errors repeat it
as `error.request_id`, and chat responses as `dazuvo.request_id`. Quote it when
reporting a problem.

**Errors.** Every error has the same shape:

```json
{
  "error": {
    "type": "invalid_request_error",
    "code": "invalid_request",
    "message": "Send at least one message.",
    "param": "messages",
    "request_id": "8f0c…"
  }
}
```

| HTTP | `type` | `code` values | Retry? |
| --- | --- | --- | --- |
| 400 | `invalid_request_error` | `invalid_request`, `invalid_json`, `unsupported_content_type`, `unsupported_content`, `context_too_large`, `idempotency_not_supported`, `unsupported_model`, `unsupported_operation`, `unsupported_size`, `unsupported_image`, `unsupported_audio`, `unsupported_voice`, `wrong_file_kind`, `remote_url_not_allowed`, `too_many_images` | No; fix the request |
| 401 | `authentication_error` | `missing_api_key`, `invalid_api_key`, `api_key_revoked`, `api_key_expired` | No |
| 403 | `permission_error` | `missing_scope`, `owner_suspended`, `key_owner_missing` (the key's creator left the workspace), `business_context_not_allowed`, `model_not_in_plan` (the workspace's plan doesn't include the model), `feature_not_in_plan` (nor the capability: image generation or edits, audio, video, Business Brain, or images sent to a chat model) | No; choose another model, or upgrade the workspace's plan |
| 404 | `not_found_error` | `not_found` (endpoint), `model_not_found`, `file_not_found` | No |
| 405 | `invalid_request_error` | `method_not_allowed` (the `Allow` header lists the accepted method) | No |
| 409 | `idempotency_error`, `invalid_request_error` | `idempotency_in_progress`, `idempotency_conflict`; `upload_incomplete` (the file's bytes haven't been uploaded yet) | Yes, shortly; for an upload, once the bytes are sent |
| 413 | `invalid_request_error` | `body_too_large` (over 2 MB; 4 MB for chat completions, image edits and transcriptions), `response_too_large` | No |
| 422 | `idempotency_error` | `idempotency_key_reused` | No; use a new key |
| 429 | `rate_limit_error` | `rate_limited`, `quota_exceeded` (the key's monthly limit), `workspace_quota_exceeded` (the workspace's monthly AI limit), `usage_limit_reached` (the plan's credits: see Credits below), `auth_rate_limited` | After `Retry-After` seconds |
| 500 | `api_error` | `internal_error` | Yes, with backoff |
| 502 | `upstream_error` | `upstream_<reason>` | Yes, with backoff |
| 503 | `model_unavailable`, `service_unavailable`, `upstream_error` | `model_unavailable`, `no_model`, `upstream_unavailable`, `upstream_busy`, `api_not_configured`, `business_context_unavailable`, `storage_unavailable`, `plan_unavailable` (the workspace's plan couldn't be read), `usage_unavailable` (its credits couldn't be checked) | After `Retry-After` when sent |

**Limits.** Each key has a per-minute request limit (60 by default, set when
it is created) and may have a monthly request limit, counted per calendar
month in UTC. Repeated requests with wrong keys from one address are limited
too.

A workspace may also have monthly AI limits, set by DAZUVO, in requests or
usage. They cover the dashboard and every key of the workspace. Once one is
reached, model requests (chat, images, audio, videos) answer `429` with
`workspace_quota_exceeded` and a `Retry-After` until the start of the next
month (UTC). Reading models, files and jobs still works. Failed requests
don't count. Workspace owners and admins can see this month's use in
Settings → Usage.

**Credits.** Each model request costs credits, worked out from the model and
what the request used (tokens read and written, images, audio minutes,
characters spoken, video seconds). A key's requests count against the hourly
credits of the person who created it, and the workspace's credits for the
billing period. The hour starts with the first request and lasts 60 minutes.
The estimate is held while the request runs; afterwards the actual amount is
charged and the rest released. A failed request costs nothing. When the credits
run out, model requests answer `429` with `usage_limit_reached`, a
`Retry-After`, and:

```json
{ "error": { "type": "rate_limit_error", "code": "usage_limit_reached", "message": "You’ve used this hour’s AI allowance in this workspace. It resets in 23 minutes, at 14:32 UTC.",
             "details": { "reason": "hourly", "resets_at": "2026-12-19T14:32:10Z", "credits": 5 } } }
```

`reason` is `hourly`, `monthly` (the workspace's credits for the period) or
`too_large` (the request needs more than an hour's credits: ask for a shorter
reply with `max_tokens`).

**Idempotency.** Send `Idempotency-Key: <your unique value>` (up to 255
characters) on a non-streamed `POST` to make retries safe. For 24 hours the
same key with the same body returns the first result, with the header
`Idempotent-Replayed: true`, and nothing runs again. The same key with a
different body is refused (`422`). Results of server errors aren't kept, so a
retry after a `5xx` or `429` runs normally. Streamed requests don't accept the
header.

**Recording.** Every request that reaches a model is recorded with its
request ID, key, workspace, requested and actual model, route, tokens or image
count, audio length or characters spoken, latency and status. Message
content, images sent to chat models, audio sent for transcription and
transcripts are never stored. Images that image models make, speech you ask to
keep, and audio you upload are kept, privately, so you can fetch them (see
Files).

## `GET /v1/models`

Lists the models this key can use now: switched on by DAZUVO's administrators,
reachable, included in the workspace's plan, and on the key's allow-list if it
has one. `dazuvo-auto` is listed
when DAZUVO Auto is on.

```json
{
  "object": "list",
  "data": [
    {
      "id": "dazuvo-auto",
      "object": "model",
      "created": 0,
      "owned_by": "dazuvo",
      "name": "DAZUVO Auto",
      "description": "Picks a Fast, Reasoning or Creative model for each request. The model used is reported in each response.",
      "category": "auto",
      "modalities": { "input": ["text"], "output": ["text"] },
      "context_window": null
    },
    {
      "id": "<model id set by administrators>",
      "object": "model",
      "created": 1797600000,
      "owned_by": "dazuvo",
      "name": "…",
      "description": "…",
      "category": "fast | reasoning | creative",
      "modalities": { "input": ["text"], "output": ["text"] },
      "context_window": 32000
    }
  ]
}
```

Image models have `category: "image"` and an `images` object (see below).
Audio models have `category: "audio"` and an `audio` object:
`{ "task": "transcription", "voices": [] }` for speech to text (modalities
audio in, text out), or `{ "task": "speech", "voices": ["…"] }` for text to
speech (text in, audio out), listing the voices it speaks.
Video models have `category: "video"` and a `video` object:
`{ "task": "generation", "durations": [4, 8], "sizes": ["1280x720"], "from_image": true }`
(an empty list means the model server decides). Chat models that can watch
video list `"video"` among their input modalities and have
`"video": { "understanding": true }`.

Model IDs are set by DAZUVO's administrators (Admin → AI, "API model ID").
Don't hard-code a list: read it from this endpoint.

## `POST /v1/chat/completions`

**Request**

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string, required | An `id` from `/v1/models`, or `dazuvo-auto` |
| `messages` | array, required | 1–500 messages, `role` one of `system`, `developer`, `user`, `assistant`; `content` a string or an array of parts: `{ "type": "text", "text": "…" }`, and in `user` messages images (below). At least one `user` message. At most 400,000 characters in total. Audio and file parts are refused with `unsupported_content`. |
| `stream` | boolean | Server-sent events when `true` |
| `max_tokens` / `max_completion_tokens` | integer 1–65,536 | Upper bound on the reply |
| `temperature` | number 0–2 | |
| `top_p` | number (0, 1] | |
| `stop` | string or up to 4 strings | |
| `n` | `1` | Only one choice is supported |
| `user` | string ≤ 128 | Your own identifier for the end user. Accepted; not stored yet. |
| `dazuvo` | object | DAZUVO options. Only `business_context` (boolean) is accepted; any other field here is refused. |

Unknown fields are ignored.

**Model choice.** A named model is used exactly as asked, or the request is
refused (`404 model_not_found` if it doesn't exist, is switched off or isn't on
the key's allow-list; `503 model_unavailable` if it can't be reached). DAZUVO
never swaps a named model for another. With `dazuvo-auto`, DAZUVO picks the
model, and every response says which one in `model` and in `dazuvo.routing`.
`dazuvo.fallback` is `true` when Auto used a model outside the category it
chose because none in that category was available.

**Where it ran.** A model can be deployed on more than one server. DAZUVO
routes each request to a deployment of the model you asked for, never to a
different model. When a deployment fails before replying, DAZUVO may try the
same model on its next deployment. Responses include:

- `dazuvo.served_by`: `"dazuvo"` for DAZUVO's own servers, or
  `"external_provider"` for an approved external provider.
- `dazuvo.deployment_fallback`: `true` when the first deployment tried failed
  and another one answered.

In a stream these two fields are in the final `usage` chunk, because they
aren't known until the reply has started.

DAZUVO limits how many requests each of its own servers handles at once. When
every deployment of the model is at its limit, the request is refused with
`503 upstream_busy` and a `Retry-After` header; nothing was sent to a model.

**Images.** Models whose `modalities.input` in `/v1/models` includes `"image"`
can read images in `user` messages, as either part:

- `{ "type": "image_url", "image_url": { "url": "data:image/png;base64,…" } }`:
  a PNG, JPEG, WebP or GIF as a base64 `data:` URL;
- `{ "type": "image_file", "image_file": { "file_id": "…" } }`: an image your
  workspace already has, such as one made by `/v1/images/generations`.

DAZUVO never fetches images from web addresses: an `http(s)` URL is refused
with `remote_url_not_allowed`. Each image is checked by its bytes, whatever
its declared type (`unsupported_image`). A request can carry at most 8 images
(`too_many_images`) and its body at most 4 MB. Sending images to a model that
can't read them is refused with `unsupported_content`; with `dazuvo-auto`,
only models that read images are considered. Images sent to chat models aren't
stored.

**Business Brain context.** Send `"dazuvo": { "business_context": true }` to
have the workspace's stored business details (business profile, products and
services, audience, brand, marketing and notes) added to the prompt, after your own
system messages. This needs a key with the `business_context` permission;
without it the request is refused with `403 business_context_not_allowed`.
Only the key's own workspace is used. The response's
`dazuvo.business_context` is `"included"`, or `"empty"` when the workspace
hasn't stored anything yet. If the Brain can't be read, the request is refused
with `503 business_context_unavailable` rather than answered without it.
Requests that don't ask get nothing from the Brain, whatever the key's
permissions. The context counts towards the model's input tokens.

**Response**

```json
{
  "id": "chatcmpl-8f0c…",
  "object": "chat.completion",
  "created": 1797607713,
  "model": "<the model that answered>",
  "choices": [
    { "index": 0, "message": { "role": "assistant", "content": "…" }, "finish_reason": "stop" }
  ],
  "usage": { "prompt_tokens": 21, "completion_tokens": 48, "total_tokens": 69 },
  "dazuvo": {
    "request_id": "8f0c…",
    "requested_model": "dazuvo-auto",
    "routing": "auto:reasoning",
    "fallback": false,
    "served_by": "dazuvo",
    "deployment_fallback": false
  }
}
```

`dazuvo.business_context` is present only when the request asked for it.

`usage` is `null` when the model server doesn't report token counts.

**Streaming.** With `"stream": true` the response is `text/event-stream`. Each
event is `data: <json>`; the stream ends with `data: [DONE]`.

1. The first chunk has `choices[0].delta.role = "assistant"` and the `dazuvo`
   object.
2. Content chunks: `{"object":"chat.completion.chunk","model":"…","choices":[{"index":0,"delta":{"content":"…"},"finish_reason":null}]}`.
3. A chunk with `finish_reason: "stop"`, then one with empty `choices`,
   `usage` and the full `dazuvo` object, including `served_by` and
   `deployment_fallback`.
4. If the model fails part-way, an error object (same shape as above) is sent
   as an event instead and the stream closes without `[DONE]`.

Example:

```bash
curl https://dazuvo.vercel.app/v1/chat/completions \
  -H "Authorization: Bearer $DAZUVO_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{"model":"dazuvo-auto","messages":[{"role":"user","content":"Summarise our refund policy in two lines."}]}'
```

## `POST /v1/images/generations`

Makes images from a prompt with an image model (`category: "image"` in
`/v1/models`, with `images.generations: true`). `dazuvo-auto` chooses chat
models only, so name the image model.

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string, required | An image model's `id` |
| `prompt` | string, required | 1–4,000 characters |
| `n` | integer | 1–4, and at most the model's `images.max_images`. Default 1. |
| `size` | string | `WIDTHxHEIGHT`, one of the model's `images.sizes` when it lists any. Default: the first listed size, or the server's own default. |
| `response_format` | `"url"` or `"b64_json"` | Default `url` |
| `user` | string ≤ 128 | Accepted; not stored yet. |

```json
{
  "created": 1797607713,
  "model": "<the image model>",
  "data": [
    {
      "id": "3c0f…",
      "mime_type": "image/png",
      "width": 1024,
      "height": 1024,
      "url": "https://…",
      "expires_at": "2026-12-18T19:00:00.000Z"
    }
  ],
  "dazuvo": { "request_id": "8f0c…", "requested_model": "<the image model>", "served_by": "dazuvo", "deployment_fallback": false }
}
```

- **Where images go.** Every image is kept privately for the key's workspace
  and has an `id` (see Files). `url` is a signed link that works for an hour;
  `GET /v1/files/{id}` gives a fresh one. With `"b64_json"`, each item has
  `b64_json` (the image, base64-encoded) instead of `url` and `expires_at`.
  Inline images are limited to about 4 MB in total. Above that, the request
  fails with `413 response_too_large`, which names the kept images' IDs.
- **What's checked.** A model server must return image data. DAZUVO doesn't
  follow links a server sends back, so it never fetches addresses it was handed.
  Every image is checked by its bytes (PNG, JPEG or WebP, at most 20 MB).
  Anything else fails the request with `502 upstream_failed`, and nothing is
  kept.
- **Routing and limits.** Image models are routed like chat models: the same
  deployments, strategies, failover, concurrency limits and request log. A
  named model is never swapped for another.
- **Idempotency.** `Idempotency-Key` works with `"url"`. A replay returns the
  first response, whose links may have expired by then: fetch fresh ones by
  ID. It isn't accepted with `"b64_json"`.

## `POST /v1/images/edits`

Changes an image as a prompt says, with an image model that has
`images.edits: true`. Send `multipart/form-data`, at most 4 MB in all:

| Field | Notes |
| --- | --- |
| `model`, `prompt`, `n`, `size`, `response_format`, `user` | As for generations |
| `image` | The image to edit: a PNG, JPEG or WebP file. Or, instead: |
| `image_file_id` | An image your workspace already has |
| `mask` | Optional PNG, the same size as the image, transparent where the image should change |

The response is the same as for generations.

```bash
curl https://dazuvo.vercel.app/v1/images/edits \
  -H "Authorization: Bearer $DAZUVO_API_KEY" \
  -F model=<image model> -F prompt="Make the background white" -F image=@product.png
```

## `POST /v1/audio/transcriptions`

Turns speech into text with a speech-to-text model (`audio.task:
"transcription"` in `/v1/models`). Send the audio as `multipart/form-data`
with a `file` field (the whole request at most 4 MB), or, for larger audio,
upload it first with `POST /v1/files` and send JSON with its `file_id`.

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string, required | A speech-to-text model's ID. `dazuvo-auto` is refused. |
| `file` | file | MP3, WAV, OGG, WebM, FLAC or M4A. Recognised by its bytes, not its name or declared type. |
| `file_id` | string | Instead of `file`: an audio file of this workspace (uploaded, or kept speech). |
| `language` | string | Optional language code such as `en` or `pt-BR`, passed to the model. |
| `response_format` | string | `json` (default) or `text` (the transcript as `text/plain`). |

```json
{
  "text": "…",
  "language": "en",
  "duration_ms": 1500,
  "model": "<model id>",
  "dazuvo": { "request_id": "…", "requested_model": "<model id>", "served_by": "dazuvo", "deployment_fallback": false }
}
```

`duration_ms` is the model server's figure, or, for WAV, the file's own
length; otherwise `null`. The transcript isn't stored.

```bash
curl https://dazuvo.vercel.app/v1/audio/transcriptions \
  -H "Authorization: Bearer $DAZUVO_API_KEY" \
  -F model=<speech-to-text model> -F file=@call.mp3
```

## `POST /v1/audio/speech`

Speaks text with a text-to-speech model (`audio.task: "speech"`). JSON body:

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string, required | A text-to-speech model's ID. |
| `input` | string, required | 1–4,096 characters. |
| `voice` | string | One of the model's `audio.voices`; defaults to the first. Any other answers `400 unsupported_voice`. |
| `format` | string | `mp3` (default) or `wav`, asked of the model server. `response_format` is accepted as another name for it. |
| `dazuvo.keep` | boolean | `true` keeps the audio as a private file and answers with it (below). |

By default the audio is streamed back as it's made and isn't stored. Its
`Content-Type` is the type DAZUVO recognised in the bytes, and the
`X-Dazuvo-Model`, `X-Dazuvo-Voice`, `X-Dazuvo-Served-By` and
`X-Dazuvo-Deployment-Fallback` headers say what served it. If the model
server answers with something that isn't audio, the request fails with `502`
(or moves to another deployment of the model) before anything is sent.

With `dazuvo.keep: true` the answer is JSON: `{ id, object: "file", kind:
"audio", purpose: "speech", mime_type, size_bytes, url, expires_at, model,
voice, dazuvo }`, with an hour-long link to the file.

```bash
curl https://dazuvo.vercel.app/v1/audio/speech \
  -H "Authorization: Bearer $DAZUVO_API_KEY" -H "Content-Type: application/json" \
  -d '{"model": "<text-to-speech model>", "input": "Your order has shipped."}' -o spoken.mp3
```

## Files

Images made by `/v1/images/*`, speech kept from `/v1/audio/speech`, videos
made by `/v1/videos/generations` and files you upload are kept privately for
the workspace whose key made them. Image files need a key with the `images`
permission, audio files the `audio` permission and video files the `video`
permission (`403 missing_scope` otherwise), and only keys of the same
workspace can reach them. Any other ID answers `404 file_not_found`, whether
or not it exists elsewhere. They aren't public: the storage bucket is private,
and links are signed and expire.

- `GET /v1/files/{file_id}`: `{ id, object: "file", kind ("image",
  "audio" or "video"), purpose ("generated", "edited", "speech" or "uploaded"), status
  ("pending" or "ready"), mime_type, size_bytes, width, height, model,
  request_id, created, url, expires_at }`, with a fresh hour-long link
  (`url: null` while an upload is pending).
- `GET /v1/files/{file_id}/content`: the file itself.
- `DELETE /v1/files/{file_id}`: removes it for good, and links already handed
  out stop working. Answers `{ id, object: "file", deleted: true }`.

A file of the wrong kind for a request (audio sent as an image, say) answers
`400 wrong_file_kind`.

### Uploading large files: `POST /v1/files`

Request bodies are limited to about 4 MB, so audio or images up to 25 MB, and
videos up to 50 MB, are sent straight to storage instead (images need the
`images` permission, as PNG, JPEG or WebP, and are used as `image_file_id` in
edits or `image_file` in chat; videos need the `video` permission, as MP4,
WebM or QuickTime, and are used as `file_id` in video understanding):

1. `POST /v1/files` with JSON `{ "kind": "audio", "mime_type": "audio/mpeg",
   "size_bytes": 7340032 }`. The answer is `201` with `{ id, object: "file",
   kind, purpose: "uploaded", status: "pending", upload: { url, method: "PUT",
   headers, expires_at } }`.
2. `PUT` the bytes to `upload.url` with `upload.headers`, within two hours.
   The address takes one upload only.
3. Send the `id` as `file_id`. On first use DAZUVO checks the bytes: audio
   that isn't one of the supported types is deleted and answers
   `400 unsupported_audio`. Until the bytes arrive, the file is `pending` and
   using it answers `409 upload_incomplete`. (Images and videos are checked
   the same way, with `unsupported_image` and `unsupported_video`.)

```bash
curl https://dazuvo.vercel.app/v1/files -H "Authorization: Bearer $DAZUVO_API_KEY" \
  -H "Content-Type: application/json" -d '{"kind":"audio","mime_type":"audio/mpeg","size_bytes":7340032}'
curl -X PUT "<upload.url>" -H "Content-Type: audio/mpeg" --data-binary @meeting.mp3
```

Files are kept until you delete them. Automatic expiry, and clearing uploads
that were started but never sent, aren't in place yet.

## Video and jobs

Video work takes longer than one request, so it runs as a **job**. The request
is checked and answered at once with `202` and the job; you then read the job
with `GET /v1/jobs/{job_id}` until it has finished. Send an `Idempotency-Key`
header when you create one, so a retry after a dropped connection gets the
same job rather than a second.

DAZUVO never fetches a URL you send: input video is uploaded with
`POST /v1/files` first, and results are private files reached through signed
links that expire after an hour (read the job again for a fresh one).

### `POST /v1/videos/generations`

A video model (`video.task: "generation"`) makes a short clip. JSON body:

| Field | Type | Notes |
| --- | --- | --- |
| `model` | string, required | A video model's ID. `dazuvo-auto` is refused. |
| `prompt` | string, required | 1–4,000 characters. |
| `seconds` | integer | One of the model's `video.durations` when it lists any (`400 unsupported_duration` otherwise). Default: the first listed. `duration_s` is accepted as another name for it. |
| `size` | string | `WIDTHxHEIGHT`, one of the model's `video.sizes` when it lists any (`400 unsupported_size`). Default: the first listed. `resolution` is accepted as another name for it. |
| `image_file_id` | string | An image of this workspace to start from, for models with `video.from_image` (`400 unsupported_input` otherwise). Needs the `images` permission too. `image` is accepted as another name for it. |

```bash
curl https://dazuvo.vercel.app/v1/videos/generations \
  -H "Authorization: Bearer $DAZUVO_API_KEY" -H "Content-Type: application/json" \
  -H "Idempotency-Key: launch-teaser-1" \
  -d '{"model": "<video model>", "prompt": "A paper boat drifting on a pond at dawn", "seconds": 4}'
```

When it succeeds, the job's `result.file` is the video: `{ id, object:
"file", kind: "video", mime_type, size_bytes, duration_ms, url, expires_at }`.
DAZUVO checks the bytes the model server sends back and keeps only a real
MP4, WebM or QuickTime video of at most 50 MB.

### `POST /v1/videos/understandings`

A chat model that watches video (`video.understanding`) answers a prompt about
an uploaded video. JSON body: `model`, `file_id` (a video of this workspace),
optional `prompt` (default "Describe what happens in this video.") and
`max_tokens`. The job's `result` is `{ "text": "…" }`.

### `GET /v1/jobs/{job_id}`

```json
{
  "id": "6b1f…",
  "object": "job",
  "kind": "video_generation",
  "status": "running",
  "model": "<video model>",
  "progress": 50,
  "result": null,
  "error": null,
  "created": 1797600000,
  "updated": 1797600012,
  "finished": null,
  "dazuvo": { "request_id": "…", "requested_model": "…", "served_by": "dazuvo", "deployment_fallback": false, "attempts": 0 }
}
```

`status` is `queued`, `running`, `succeeded`, `failed` or `cancelled`.
`progress` (0–100) is what the model server reports, when it reports one.
Only keys of the job's workspace can read it; any other ID answers
`404 job_not_found`. A key with only the `jobs` permission can follow and
cancel the workspace's jobs but not start new ones.

Poll every few seconds; how long a job takes depends on the model and the
server running it. A job that fails says why in `error.code`:

| Code | Meaning |
| --- | --- |
| `upstream_unavailable`, `upstream_busy` | The model server was down or busy on every try. Busy or unreachable servers are retried with growing waits, up to 4 tries. |
| `upstream_rejected` | The model server refused the request. Not retried. |
| `generation_failed` | The model couldn't make this video. Try a different prompt. |
| `invalid_output` | The model server sent back something that isn't a video. Nothing was kept. |
| `upstream_job_lost` | The model server no longer has the job. |
| `model_unavailable` | The model was switched off or removed while the job waited. |
| `timed_out` | The job ran for more than two hours. |
| `job_failed` | DAZUVO couldn't finish the job after several tries. |

### `POST /v1/jobs/{job_id}/cancel`

Stops a job that hasn't finished, and asks the model server to stop too. The
job is returned with `status: "cancelled"`; a job that has already finished
is returned as it is.

Each job writes one row in the request log under the request that created it,
with the length of video made or watched. Finished jobs are deleted after 30
days; their videos stay until you delete them.
