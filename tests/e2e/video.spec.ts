import { test, expect, type APIRequestContext } from '@playwright/test';
import { apiAuth, apiWorkspace, collectErrors, makeApiKey, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Video (stage 10): video generation and video understanding as asynchronous
 * jobs, GET /v1/jobs/{id}, cancelling, retries, the scheduled sweeper, and
 * video files in private storage.
 *
 * The mock model servers are not AI. Their "videos" are empty MP4 containers
 * of the requested length, with no frames. A job reports in progress on its
 * first check and completed on the next. Control words in the prompt:
 *   [video-error]   submitting fails with a server error
 *   [video-reject]  submitting is refused as a bad request
 *   [video-fail]    the job fails on the server
 *   [video-slow]    the job never finishes
 *   [not-video]     the finished "video" is a web page
 * The chat model reports the videos it was sent ("Videos received: …").
 */

const VIDEO_MODEL = '00000000-0000-4000-a000-0000000000b1';
const WATCH_MODEL = '00000000-0000-4000-a000-0000000000b2';
const MOCK = 'http://127.0.0.1:4010';
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54321';
const CRON = { Authorization: 'Bearer e2e-only-cron-secret-0123456789abcdef0123' };

test.beforeAll(() => setPolicy({}));
test.beforeEach(async () => {
  await seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative });
  await videoModels();
});
test.afterAll(() => seedAi());

async function videoModels(video: Record<string, unknown> = {}) {
  const { error } = await service.from('ai_models').upsert([
    {
      id: VIDEO_MODEL,
      provider: 'dazuvo',
      model_id: 'mock-video',
      slug: 'mock-video',
      display_name: 'Mock Video',
      description: 'Mock model server, empty MP4 files.',
      intended_use: 'Browser tests',
      modality: 'video',
      category: 'creative',
      enabled: true,
      capabilities: { task: 'generation', durations: [4, 8], sizes: ['1280x720', '720x1280'], fromImage: true },
      sort: 70,
      ...video,
    },
    {
      id: WATCH_MODEL,
      provider: 'dazuvo',
      model_id: 'mock-watch',
      slug: 'mock-watch',
      display_name: 'Mock Watch',
      description: 'Mock model server, reports the videos it was sent.',
      intended_use: 'Browser tests',
      modality: 'text',
      category: 'reasoning',
      enabled: true,
      capabilities: { attachments: true, video: true },
      sort: 71,
    },
  ]);
  if (error) throw error;
}

/** An MP4 container with a movie header giving its length, as the mock server makes them. */
function mp4(seconds: number) {
  const box = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(8 + body.length);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, body]);
  };
  const mvhd = Buffer.alloc(100);
  mvhd.writeUInt32BE(1000, 12);
  mvhd.writeUInt32BE(seconds * 1000, 16);
  return Buffer.concat([box('ftyp', Buffer.from('isom\0\0\x02\0isommp41', 'latin1')), box('moov', box('mvhd', mvhd))]);
}
const isMp4 = (b: Buffer) => b.subarray(4, 8).toString('latin1') === 'ftyp';

type Job = {
  id: string;
  object: string;
  kind: string;
  status: string;
  model: string;
  progress: number | null;
  result: { file?: { id: string; url: string | null; mime_type: string; duration_ms: number | null; size_bytes: number }; text?: string } | null;
  error: { code: string; message: string } | null;
  dazuvo: { request_id: string; attempts: number; served_by: string | null };
};
type MockVideo = { id: string; prompt: string; seconds: number | null; size: string | null; input_reference: { type: string; bytes: number } | null; cancelled: boolean; downloaded: boolean };

const videoKey = (ws: { userId: string; workspaceId: string }, scopes = ['models:read', 'video']) => makeApiKey(ws, { scopes });
const generate = (request: APIRequestContext, key: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) =>
  request.post('/v1/videos/generations', { headers: { ...apiAuth(key), ...headers }, data: { model: 'mock-video', prompt: 'A paper boat on a pond', ...body } });
const getJob = async (request: APIRequestContext, key: string, id: string) => (await (await request.get(`/v1/jobs/${id}`, { headers: apiAuth(key) })).json()) as Job;
const FINISHED = ['succeeded', 'failed', 'cancelled'];
/** Reads a job until `done` says so, the way a client polls. */
async function poll(request: APIRequestContext, key: string, id: string, done = (j: Job) => FINISHED.includes(j.status)) {
  let job: Job | undefined;
  await expect
    .poll(
      async () => {
        job = await getJob(request, key, id);
        return done(job);
      },
      { timeout: 30_000, intervals: [250] },
    )
    .toBe(true);
  return job!;
}
const mockVideos = async (): Promise<MockVideo[]> => (await (await fetch(`${MOCK}/__mock/videos`, { headers: { authorization: 'Bearer test-key' } })).json()).data;
const logsOf = async (requestId: string) => (await service.from('ai_requests').select('*').eq('request_id', requestId)).data!;
const expectError = async (res: { status(): number; json(): Promise<{ error: { code: string } }> }, status: number, code: string, what = '') => {
  expect(res.status(), what).toBe(status);
  expect((await res.json()).error.code, what).toBe(code);
};

test('a video is made as a job: queued, checked on, then kept as a private file', async ({ request }) => {
  const ws = await apiWorkspace('vidgen');
  const { key: chatOnly } = await makeApiKey(ws);
  const { key } = await videoKey(ws);
  const { key: jobsOnly } = await videoKey(ws, ['jobs']);

  await expectError(await generate(request, chatOnly), 403, 'missing_scope');

  // The model list says what each video model makes, and which chat models watch video.
  const models = (await (await request.get('/v1/models', { headers: apiAuth(key) })).json()).data;
  expect(models.find((m: { id: string }) => m.id === 'mock-video')).toMatchObject({
    category: 'video',
    modalities: { input: ['text', 'image'], output: ['video'] },
    video: { task: 'generation', durations: [4, 8], sizes: ['1280x720', '720x1280'], from_image: true },
  });
  expect(models.find((m: { id: string }) => m.id === 'mock-watch')).toMatchObject({ modalities: { input: ['text', 'image', 'video'], output: ['text'] }, video: { understanding: true } });
  expect(models.find((m: { id: string }) => m.id === 'mock-fast').video).toBeUndefined();

  // Accepted at once, as a job.
  const prompt = `A paper boat on a pond ${Date.now()}`;
  const idem = { 'Idempotency-Key': `vid-${Date.now()}` };
  let res = await generate(request, key, { prompt, seconds: 8, size: '720x1280' }, idem);
  expect(res.status()).toBe(202);
  const queued = (await res.json()) as Job;
  expect(queued).toMatchObject({ object: 'job', kind: 'video_generation', status: 'queued', model: 'mock-video', result: null, error: null });
  expect(queued.dazuvo).toMatchObject({ requested_model: 'mock-video' });

  // A retry with the same Idempotency-Key gets the same job, not a second one.
  const again = await generate(request, key, { prompt, seconds: 8, size: '720x1280' }, idem);
  expect(again.status()).toBe(202);
  expect(again.headers()['idempotent-replayed']).toBe('true');
  expect(((await again.json()) as Job).id).toBe(queued.id);
  expect((await service.from('ai_jobs').select('id').eq('workspace_id', ws.workspaceId)).data).toHaveLength(1);

  const job = await poll(request, key, queued.id);
  expect(job).toMatchObject({ status: 'succeeded', progress: 100, error: null, dazuvo: { served_by: 'dazuvo' } });
  const file = job.result!.file!;
  expect(file).toMatchObject({ mime_type: 'video/mp4', duration_ms: 8000 });

  // What reached the model server: the length and size asked for, with no reference image.
  const sent = (await mockVideos()).find((v) => v.prompt === prompt)!;
  expect(sent).toMatchObject({ seconds: 8, size: '720x1280', input_reference: null, downloaded: true });

  // The video is checked by its bytes and kept privately; links are signed and expire.
  const download = await request.get(file.url!);
  expect(download.status()).toBe(200);
  expect(isMp4(await download.body())).toBe(true);
  res = await request.get(`/v1/files/${file.id}/content`, { headers: apiAuth(key) });
  expect(res.headers()['content-type']).toBe('video/mp4');
  expect(isMp4(await res.body())).toBe(true);
  const { data: row } = await service.from('ai_files').select('kind, purpose, storage_path, workspace_id, model_slug, request_id').eq('id', file.id).single();
  expect(row).toMatchObject({ kind: 'video', purpose: 'generated', workspace_id: ws.workspaceId, model_slug: 'mock-video', request_id: job.dazuvo.request_id });
  expect(row!.storage_path.startsWith(`${ws.workspaceId}/videos/`)).toBe(true);
  expect((await request.get(`${SUPABASE}/storage/v1/object/public/ai-media/${row!.storage_path}`)).status()).toBeGreaterThanOrEqual(400);

  // One request-log row for the whole job, under the request that made it.
  const logs = await logsOf(job.dazuvo.request_id);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ kind: 'video_generation', status: 'ok', source: 'api', endpoint: 'videos.generations', provider: 'dazuvo', model: 'mock-video', requested_model: 'mock-video', video_ms: 8000, http_status: 200 });

  // A key with only the Jobs permission can follow the workspace's jobs, but can't start one.
  expect((await getJob(request, jobsOnly, job.id)).status).toBe('succeeded');
  await expectError(await generate(request, jobsOnly), 403, 'missing_scope');

  // Another workspace's key, or an ID that isn't a job, gets "not found".
  const other = await apiWorkspace('vidgenother');
  const { key: otherKey } = await videoKey(other);
  await expectError(await request.get(`/v1/jobs/${job.id}`, { headers: apiAuth(otherKey) }), 404, 'job_not_found');
  await expectError(await request.post(`/v1/jobs/${job.id}/cancel`, { headers: apiAuth(otherKey) }), 404, 'job_not_found');
  await expectError(await request.get(`/v1/files/${file.id}`, { headers: apiAuth(otherKey) }), 404, 'file_not_found');
  await expectError(await request.get('/v1/jobs/00000000-0000-4000-a000-000000000000', { headers: apiAuth(key) }), 404, 'job_not_found');
  await expectError(await request.get('/v1/jobs/not-a-job', { headers: apiAuth(key) }), 404, 'job_not_found');

  // The default length and size are the model's first.
  res = await generate(request, key, { prompt: `Defaults ${Date.now()}` });
  const plain = await poll(request, key, ((await res.json()) as Job).id);
  expect(plain.result!.file!.duration_ms).toBe(4000);
  expect((await mockVideos()).find((v) => v.prompt.startsWith('Defaults'))).toMatchObject({ seconds: 4, size: '1280x720' });
});

test('requests a video model can’t make are refused before any job is made', async ({ request }) => {
  const ws = await apiWorkspace('vidbad');
  const { key } = await videoKey(ws);
  const refusals: [Record<string, unknown>, number, string][] = [
    [{ seconds: 5 }, 400, 'unsupported_duration'],
    [{ duration_s: 12 }, 400, 'unsupported_duration'],
    [{ size: '1920x1080' }, 400, 'unsupported_size'],
    [{ size: 'large' }, 400, 'invalid_request'],
    [{ seconds: 'four' }, 400, 'invalid_request'],
    [{ prompt: '' }, 400, 'invalid_request'],
    [{ prompt: 'x'.repeat(4001) }, 400, 'invalid_request'],
    [{ model: 'mock-fast' }, 400, 'unsupported_model'],
    [{ model: 'mock-watch' }, 400, 'unsupported_model'],
    [{ model: 'dazuvo-auto' }, 400, 'unsupported_model'],
    [{ model: 'no-such-model' }, 404, 'model_not_found'],
    // Image files need the Images permission too.
    [{ image_file_id: '00000000-0000-4000-a000-000000000000' }, 403, 'missing_scope'],
  ];
  for (const [body, status, code] of refusals) await expectError(await generate(request, key, body), status, code, JSON.stringify(body).slice(0, 80));
  expect((await service.from('ai_jobs').select('id').eq('workspace_id', ws.workspaceId)).data).toEqual([]);
  // Refusals after the request was read are in the request log.
  const { data: refused } = await service.from('ai_requests').select('error_code').eq('workspace_id', ws.workspaceId).eq('kind', 'video_generation');
  expect(refused!.map((r) => r.error_code).sort()).toEqual(['missing_scope', 'model_not_found', 'unsupported_duration', 'unsupported_duration', 'unsupported_model', 'unsupported_model', 'unsupported_model', 'unsupported_size'].sort());

  // The model is busy elsewhere: no deployment can serve it.
  await service.from('ai_models').update({ provider: 'nowhere' }).eq('id', VIDEO_MODEL);
  await expectError(await generate(request, key), 503, 'model_unavailable');
});

test('a video can start from one of the workspace’s images', async ({ request }) => {
  const ws = await apiWorkspace('vidimage');
  const { key } = await videoKey(ws, ['video', 'images']);
  // A real PNG, from the mock image endpoint.
  const made = await fetch(`${MOCK}/v1/images/generations`, { method: 'POST', headers: { authorization: 'Bearer test-key', 'content-type': 'application/json' }, body: JSON.stringify({ model: 'mock-image', prompt: 'x', size: '64x64' }) });
  const png = Buffer.from((await made.json()).data[0].b64_json, 'base64');
  const start = await request.post('/v1/files', { headers: apiAuth(key), data: { kind: 'image', mime_type: 'image/png', size_bytes: png.length } });
  const upload = await start.json();
  expect((await request.put(upload.upload.url, { headers: upload.upload.headers, data: png })).status()).toBe(200);

  const prompt = `From an image ${Date.now()}`;
  const res = await generate(request, key, { prompt, image_file_id: upload.id });
  expect(res.status()).toBe(202);
  expect((await poll(request, key, ((await res.json()) as Job).id)).status).toBe('succeeded');
  expect((await mockVideos()).find((v) => v.prompt === prompt)!.input_reference).toEqual({ type: 'image/png', bytes: png.length });

  // A file of the wrong kind, a missing one, and a model that doesn't start from images are refused.
  const video = await request.post('/v1/files', { headers: apiAuth(key), data: { kind: 'video', mime_type: 'video/mp4', size_bytes: 100 } });
  await expectError(await generate(request, key, { image_file_id: (await video.json()).id }), 400, 'wrong_file_kind');
  await expectError(await generate(request, key, { image_file_id: '00000000-0000-4000-a000-000000000000' }), 404, 'file_not_found');
  await videoModels({ capabilities: { task: 'generation', durations: [4], sizes: [], fromImage: false } });
  await expectError(await generate(request, key, { image_file_id: upload.id }), 400, 'unsupported_input');
});

test('a job whose server fails is retried, then fails with the reason; one the server refuses fails at once', async ({ request }) => {
  const ws = await apiWorkspace('vidfail');
  const { key } = await videoKey(ws);
  const start = async (prompt: string) => ((await (await generate(request, key, { prompt })).json()) as Job).id;

  // A server error may pass: tried again with growing waits, up to the job's limit.
  const flaky = await poll(request, key, await start('Storm at sea [video-error]'));
  expect(flaky).toMatchObject({ status: 'failed', result: null, error: { code: 'upstream_unavailable' }, dazuvo: { attempts: 4 } });
  const [log] = await logsOf(flaky.dazuvo.request_id);
  expect(log).toMatchObject({ kind: 'video_generation', status: 'error', error_code: 'upstream_unavailable', http_status: 503 });

  // A refusal won't change on a retry.
  const refused = await poll(request, key, await start('Something [video-reject]'));
  expect(refused).toMatchObject({ status: 'failed', error: { code: 'upstream_rejected' }, dazuvo: { attempts: 0 } });

  // The server's job fails, or it hands back something that isn't a video: nothing is kept.
  const failed = await poll(request, key, await start('Something [video-fail]'));
  expect(failed).toMatchObject({ status: 'failed', error: { code: 'generation_failed' } });
  const fake = await poll(request, key, await start('Something [not-video]'));
  expect(fake).toMatchObject({ status: 'failed', error: { code: 'invalid_output' } });
  expect((await service.from('ai_files').select('id').eq('workspace_id', ws.workspaceId)).data).toEqual([]);
  // Server details stay in the server log.
  for (const j of [flaky, refused, failed, fake]) expect(j.error!.message).not.toContain('Mock');
});

test('a job can be cancelled: the model server is told, and the job stays cancelled', async ({ request }) => {
  const ws = await apiWorkspace('vidcancel');
  const { key } = await videoKey(ws);
  const prompt = `Very long film ${Date.now()} [video-slow]`;
  const queued = (await (await generate(request, key, { prompt })).json()) as Job;
  await poll(request, key, queued.id, (j) => j.status === 'running' && j.progress === 50);

  let res = await request.post(`/v1/jobs/${queued.id}/cancel`, { headers: apiAuth(key) });
  expect(res.status()).toBe(200);
  const cancelled = (await res.json()) as Job;
  expect(cancelled).toMatchObject({ status: 'cancelled', result: null, error: { code: 'cancelled' } });
  await expect.poll(async () => (await mockVideos()).find((v) => v.prompt === prompt)?.cancelled, { timeout: 10_000 }).toBe(true);

  // Reading it again, or cancelling again, changes nothing.
  await new Promise((r) => setTimeout(r, 600));
  expect((await getJob(request, key, queued.id)).status).toBe('cancelled');
  res = await request.post(`/v1/jobs/${queued.id}/cancel`, { headers: apiAuth(key) });
  expect(((await res.json()) as Job).status).toBe('cancelled');
  const logs = await logsOf(queued.dazuvo.request_id);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({ kind: 'video_generation', status: 'stopped', error_code: 'cancelled' });

  // A finished job can't be cancelled; it is returned as it is.
  const done = await poll(request, key, ((await (await generate(request, key)).json()) as Job).id);
  res = await request.post(`/v1/jobs/${done.id}/cancel`, { headers: apiAuth(key) });
  expect(((await res.json()) as Job).status).toBe('succeeded');
});

test('the scheduled sweeper moves along jobs nobody reads, and takes over ones whose worker died', async ({ request }) => {
  // Only the scheduler, with its secret, can run it.
  expect((await request.get('/api/internal/jobs/run')).status()).toBe(401);
  expect((await request.get('/api/internal/jobs/run', { headers: { Authorization: 'Bearer wrong' } })).status()).toBe(401);

  const ws = await apiWorkspace('vidsweep');
  const { key } = await videoKey(ws);
  const past = new Date(Date.now() - 60_000).toISOString();
  const job = (row: Record<string, unknown>) => ({
    workspace_id: ws.workspaceId,
    user_id: ws.userId,
    request_id: crypto.randomUUID(),
    kind: 'video_generation',
    model_id: VIDEO_MODEL,
    model_slug: 'mock-video',
    requested_model: 'mock-video',
    input: { prompt: `Lighthouse at dusk ${Date.now()}`, seconds: 4 },
    ...row,
  });
  // Its worker took the job a minute ago and never came back.
  const { data: orphan } = await service.from('ai_jobs').insert(job({ status: 'running', locked_until: past, run_after: past })).select('*').single();
  // This one has already used all but its last try.
  const { data: worn } = await service.from('ai_jobs').insert(job({ status: 'running', attempts: 3, locked_until: past, run_after: past })).select('*').single();
  // Finished long ago: cleared out.
  const longAgo = new Date(Date.now() - 31 * 86_400_000).toISOString();
  const { data: old } = await service.from('ai_jobs').insert(job({ status: 'succeeded', created_at: longAgo, finished_at: longAgo, result: { text: 'old' } })).select('*').single();

  const sweep = async () => {
    const res = await request.get('/api/internal/jobs/run', { headers: CRON });
    expect(res.status()).toBe(200);
    return (await res.json()) as { jobs_stepped: number; jobs_purged: number };
  };
  const first = await sweep();
  expect(first.jobs_stepped).toBeGreaterThanOrEqual(2);
  expect(first.jobs_purged).toBeGreaterThanOrEqual(1);
  expect((await service.from('ai_jobs').select('id').eq('id', old!.id)).data).toEqual([]);

  // The orphan was taken over, counted as a try, and sent to the model server.
  const { data: taken } = await service.from('ai_jobs').select('*').eq('id', orphan!.id).single();
  expect(taken).toMatchObject({ status: 'running', attempts: 1, locked_until: null, provider: 'dazuvo' });
  expect(taken!.provider_job_id).toBeTruthy();
  const { data: failed } = await service.from('ai_jobs').select('*').eq('id', worn!.id).single();
  expect(failed).toMatchObject({ status: 'failed', error_code: 'job_failed' });

  // Without anyone reading it, the sweeper finishes the orphan.
  await expect
    .poll(
      async () => {
        await sweep();
        return (await service.from('ai_jobs').select('status').eq('id', orphan!.id).single()).data!.status;
      },
      { timeout: 30_000, intervals: [400] },
    )
    .toBe('succeeded');
  expect((await getJob(request, key, orphan!.id)).result!.file).toMatchObject({ mime_type: 'video/mp4', duration_ms: 4000 });
});

test('a chat model that watches video answers questions about an uploaded one', async ({ request }) => {
  const ws = await apiWorkspace('vidwatch');
  const { key } = await videoKey(ws);
  const { key: audioOnly } = await makeApiKey(ws, { scopes: ['audio'] });

  // Uploads are checked before they start: type, size and permission.
  const start = (k: string, data: Record<string, unknown>) => request.post('/v1/files', { headers: apiAuth(k), data });
  await expectError(await start(key, { kind: 'video', mime_type: 'video/x-msvideo', size_bytes: 100 }), 400, 'unsupported_video');
  await expectError(await start(key, { kind: 'video', mime_type: 'video/mp4', size_bytes: 51 * 1024 * 1024 }), 400, 'invalid_request');
  await expectError(await start(audioOnly, { kind: 'video', mime_type: 'video/mp4', size_bytes: 100 }), 403, 'missing_scope');
  const send = async (bytes: Buffer, mime = 'video/mp4') => {
    const res = await start(key, { kind: 'video', mime_type: mime, size_bytes: bytes.length });
    expect(res.status()).toBe(201);
    const file = await res.json();
    expect((await request.put(file.upload.url, { headers: file.upload.headers, data: bytes })).status()).toBe(200);
    return file.id as string;
  };
  const clip = mp4(3);
  const fileId = await send(clip);

  const watch = (body: Record<string, unknown>) => request.post('/v1/videos/understandings', { headers: apiAuth(key), data: { model: 'mock-watch', file_id: fileId, ...body } });
  let res = await watch({ prompt: 'What happens in the clip?' });
  expect(res.status()).toBe(202);
  const queued = (await res.json()) as Job;
  expect(queued).toMatchObject({ kind: 'video_understanding', status: 'queued', model: 'mock-watch' });
  const job = await poll(request, key, queued.id);
  expect(job.status).toBe('succeeded');
  expect(job.result!.text).toContain(`Videos received: 1 (video/mp4, ${clip.length} bytes).`);
  expect(job.result!.text).toContain('What happens in the clip?');
  const [log] = await logsOf(job.dazuvo.request_id);
  expect(log).toMatchObject({ kind: 'video_understanding', status: 'ok', endpoint: 'videos.understandings', provider: 'dazuvo', model: 'mock-watch', requested_model: 'mock-watch', input_tokens: 42, video_ms: 3000 });
  // DAZUVO's own server has no hourly rate entered here, so the request is metered but not given a cost.
  const { data: usage } = await service.from('ai_usage').select('*').eq('request_id', job.dazuvo.request_id).single();
  expect(usage).toMatchObject({ kind: 'video_understanding', modality: 'video', provider_kind: 'self_hosted', input_tokens: 42, video_ms: 3000, cost_basis: 'unpriced', provider_cost_usd: null, self_hosted_cost_usd: null });
  expect(log!.cost_estimate).toBeNull();
  // The file is now checked and ready.
  expect(await (await request.get(`/v1/files/${fileId}`, { headers: apiAuth(key) })).json()).toMatchObject({ status: 'ready', kind: 'video', mime_type: 'video/mp4', purpose: 'uploaded' });

  // Models that don't watch video, files that aren't there, and bytes that aren't a video are refused.
  await expectError(await watch({ model: 'mock-fast' }), 400, 'unsupported_model');
  await expectError(await watch({ model: 'mock-video' }), 400, 'unsupported_model');
  await expectError(await watch({ file_id: '00000000-0000-4000-a000-000000000000' }), 404, 'file_not_found');
  await expectError(await watch({ file_id: undefined }), 400, 'invalid_request');
  const pending = await (await start(key, { kind: 'video', mime_type: 'video/mp4', size_bytes: 100 })).json();
  await expectError(await watch({ file_id: pending.id }), 409, 'upload_incomplete');
  const fake = await send(Buffer.from('<!doctype html><title>not a video</title>'));
  await expectError(await watch({ file_id: fake }), 400, 'unsupported_video');
  expect((await service.from('ai_files').select('id').eq('id', fake)).data).toEqual([]);
});

test('admins register video models and chat models that watch video; neither joins the chat model menu wrongly', async ({ page }) => {
  const errors = collectErrors(page);
  await service.from('ai_models').delete().in('id', [VIDEO_MODEL, WATCH_MODEL]);
  const { id } = await userWithWorkspace(page, 'videoadmin', 'Video Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
  await page.goto('/admin/ai');
  const form = page.locator('details', { hasText: 'Add a model' });
  await form.locator('summary').click();

  // A video model: lengths, sizes and whether it starts from an image; no chat fields.
  await form.getByLabel('What it makes').selectOption('video');
  await expect(form.getByLabel('Category')).toHaveCount(0);
  await expect(form.getByLabel(/Context window/)).toHaveCount(0);
  const fill = async (lengths: string) => {
    await form.getByLabel('Model ID on the provider').fill('mock-video');
    await form.getByLabel('Display name').fill('Mock Video');
    await form.getByLabel('Clip lengths (seconds)').fill(lengths);
    await form.getByLabel('Sizes it makes').fill('1280x720, 720x1280');
    await form.getByLabel(/Can start from an image/).check();
    await form.getByLabel(/^Switched on: API keys with the Video permission/).check();
  };
  await fill('4, 500');
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Use whole seconds from 1 to 120')).toBeVisible();
  await expect(form.getByLabel('What it makes')).toHaveValue('video');
  await fill('4, 8, 4');
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Mock Video added.')).toBeVisible();

  // A chat model that watches video.
  await form.getByLabel('What it makes').selectOption('text');
  await form.getByLabel('Model ID on the provider').fill('mock-watch');
  await form.getByLabel('Display name').fill('Mock Watch');
  await form.getByLabel(/^Watches video/).check();
  await form.getByLabel(/^Switched on/).check();
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Mock Watch added.')).toBeVisible();

  const { data: rows } = await service.from('ai_models').select('display_name, modality, capabilities, context_window').in('display_name', ['Mock Video', 'Mock Watch']).order('display_name');
  expect(rows).toEqual([
    { display_name: 'Mock Video', modality: 'video', capabilities: { task: 'generation', durations: [4, 8], sizes: ['1280x720', '720x1280'], fromImage: true }, context_window: null },
    { display_name: 'Mock Watch', modality: 'text', capabilities: { attachments: false, webSearch: false, video: true }, context_window: null },
  ]);
  await page.reload();
  await expect(page.getByRole('row', { name: /Mock Video/ }).getByRole('cell').nth(1)).toHaveText('Video');

  // Editing keeps what it was given.
  const edit = page.locator('details', { has: page.locator('summary', { hasText: 'Edit Mock Video' }) });
  await edit.locator('summary').click();
  await expect(edit.getByLabel('What it makes')).toHaveValue('video');
  await expect(edit.getByLabel('Clip lengths (seconds)')).toHaveValue('4, 8');
  await expect(edit.getByLabel(/Can start from an image/)).toBeChecked();
  const editWatch = page.locator('details', { has: page.locator('summary', { hasText: 'Edit Mock Watch' }) });
  await editWatch.locator('summary').click();
  await expect(editWatch.getByLabel(/^Watches video/)).toBeChecked();

  // The video model is not a chat model; the one that watches video is.
  await page.goto('/app');
  await page.getByRole('button', { name: /^Model: / }).click();
  await expect(page.getByRole('option', { name: /Mock Watch/ })).toBeVisible();
  await expect(page.getByText('Mock Video')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('API keys can be given the Video and Jobs permissions', async ({ page }) => {
  const { workspaceId } = await userWithWorkspace(page, 'videokeys', 'Video Keys Co');
  await page.goto('/app/settings?tab=api');
  await page.getByLabel('Name').fill('Video key');
  await page.getByLabel(/^Chat completions/).uncheck();
  await page.getByLabel(/^Video: make short clips/).check();
  await page.getByLabel(/^Jobs: check on or cancel/).check();
  await page.getByRole('button', { name: 'Create key' }).click();
  await expect(page.getByText('Key created. Copy it now')).toBeVisible();
  const { data: row } = await service.from('api_keys').select('api_key_permissions(scope)').eq('workspace_id', workspaceId).single();
  expect(row!.api_key_permissions.map((p) => p.scope).sort()).toEqual(['jobs', 'models:read', 'video']);
});
