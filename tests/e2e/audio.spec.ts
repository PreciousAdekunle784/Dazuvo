import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { apiAuth, apiWorkspace, collectErrors, makeApiKey, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Audio (stage 9): transcription and speech on registered audio models,
 * direct uploads for audio too large for a request body, and audio files in
 * private storage.
 *
 * The mock model servers are not AI. Their "transcript" is a fixed sentence
 * (with the language and the server's label added when there are any), and
 * their "speech" is a short tone as a WAV file: 350 ms from 127.0.0.1:4010,
 * 500 ms from the second server on 4012. Control words make them misbehave:
 *   [server-error] in the audio bytes or the text   fail
 *   [not-audio] in the text                         answer with a web page
 */

const STT_MODEL = '00000000-0000-4000-a000-0000000000a1';
const TTS_MODEL = '00000000-0000-4000-a000-0000000000a2';
const TRANSCRIPT = 'Draft a short note to the team about Friday.';
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54321';

test.beforeAll(() => setPolicy({}));
test.beforeEach(async () => {
  await seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative });
  await audioModels();
});
test.afterAll(() => seedAi());

async function audioModels(stt: Record<string, unknown> = {}, tts: Record<string, unknown> = {}) {
  const base = { provider: 'dazuvo', category: 'creative', modality: 'audio', enabled: true, intended_use: 'Browser tests' };
  const { error } = await service.from('ai_models').upsert([
    { ...base, id: STT_MODEL, model_id: 'mock-whisper', slug: 'mock-transcribe', display_name: 'Mock Transcribe', description: 'Mock model server, a fixed transcript.', capabilities: { task: 'transcription' }, sort: 60, ...stt },
    { ...base, id: TTS_MODEL, model_id: 'mock-tts', slug: 'mock-voice', display_name: 'Mock Voice', description: 'Mock model server, a short tone.', capabilities: { task: 'speech', voices: ['alloy', 'verse'] }, sort: 61, ...tts },
  ]);
  if (error) throw error;
}

/** A WAV file of silence; `extra` bytes after the audio carry control words to the mock server. */
function wav(ms = 1000, extra = '') {
  const rate = 8000;
  const n = Math.round((rate * ms) / 1000);
  const buf = Buffer.alloc(44 + n * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + n * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(rate, 24);
  buf.writeUInt32LE(rate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(n * 2, 40);
  return Buffer.concat([buf, Buffer.from(extra)]);
}
const isWav = (b: Buffer) => b.subarray(0, 4).toString() === 'RIFF' && b.subarray(8, 12).toString() === 'WAVE';
/** A WAV file's length in milliseconds, from its header. */
const wavMs = (b: Buffer) => Math.round((b.readUInt32LE(40) / b.readUInt32LE(28)) * 1000);

const audioKey = (ws: { userId: string; workspaceId: string }, scopes = ['models:read', 'audio']) => makeApiKey(ws, { scopes });
const transcribe = (request: APIRequestContext, key: string, fields: Record<string, string> = {}, file: Buffer | null = wav()) =>
  request.post('/v1/audio/transcriptions', {
    headers: apiAuth(key),
    multipart: { model: 'mock-transcribe', ...fields, ...(file && { file: { name: 'note.wav', mimeType: 'audio/wav', buffer: file } }) },
  });
const speak = (request: APIRequestContext, key: string, body: Record<string, unknown> = {}) =>
  request.post('/v1/audio/speech', { headers: apiAuth(key), data: { model: 'mock-voice', input: 'Hello from the audio test.', ...body } });
const logOf = async (requestId: string) => (await service.from('ai_requests').select('*').eq('request_id', requestId).single()).data!;
/** Starts a direct upload, and sends the bytes to its signed address unless `send` is false. */
async function upload(request: APIRequestContext, key: string, bytes: Buffer, opts: { mime?: string; send?: boolean } = {}) {
  const res = await request.post('/v1/files', { headers: apiAuth(key), data: { kind: 'audio', mime_type: opts.mime ?? 'audio/wav', size_bytes: bytes.length } });
  expect(res.status()).toBe(201);
  const file = await res.json();
  if (opts.send !== false) {
    const put = await request.put(file.upload.url, { headers: file.upload.headers, data: bytes });
    expect(put.status(), await put.text()).toBe(200);
  }
  return file as { id: string; upload: { url: string; method: string; headers: Record<string, string>; expires_at: string } };
}

test('keys with the Audio permission turn speech into text', async ({ request }) => {
  const ws = await apiWorkspace('stt');
  const { key: chatOnly } = await makeApiKey(ws);
  const { key } = await audioKey(ws);

  let res = await transcribe(request, chatOnly);
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('missing_scope');

  // The model list says which way each audio model goes.
  const models = (await (await request.get('/v1/models', { headers: apiAuth(key) })).json()).data;
  expect(models.find((m: { id: string }) => m.id === 'mock-transcribe')).toMatchObject({
    category: 'audio',
    modalities: { input: ['audio'], output: ['text'] },
    audio: { task: 'transcription', voices: [] },
  });
  expect(models.find((m: { id: string }) => m.id === 'mock-voice')).toMatchObject({
    category: 'audio',
    modalities: { input: ['text'], output: ['audio'] },
    audio: { task: 'speech', voices: ['alloy', 'verse'] },
  });

  res = await transcribe(request, key);
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ text: TRANSCRIPT, language: null, duration_ms: 1500, model: 'mock-transcribe', dazuvo: { requested_model: 'mock-transcribe', served_by: 'dazuvo', deployment_fallback: false } });
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ kind: 'transcription', status: 'ok', source: 'api', endpoint: 'audio.transcriptions', provider: 'dazuvo', model: 'mock-whisper', requested_model: 'mock-transcribe', http_status: 200 });

  // A language is passed on; plain text comes back as text.
  res = await transcribe(request, key, { language: 'pt-BR', response_format: 'text' });
  expect(res.headers()['content-type']).toContain('text/plain');
  expect(await res.text()).toBe(`${TRANSCRIPT} (language: pt-BR)`);

  // Requests that can't work are refused before anything runs.
  const refusals: [Record<string, string>, Buffer | null, number, string][] = [
    [{}, Buffer.from('<!doctype html><p>not audio</p>'), 400, 'unsupported_audio'],
    [{}, null, 400, 'invalid_request'],
    [{ language: 'English' }, wav(), 400, 'invalid_request'],
    [{ response_format: 'srt' }, wav(), 400, 'invalid_request'],
    [{ model: 'mock-voice' }, wav(), 400, 'unsupported_model'],
    [{ model: 'mock-fast' }, wav(), 400, 'unsupported_model'],
    [{ model: 'dazuvo-auto' }, wav(), 400, 'unsupported_model'],
    [{ model: 'no-such-model' }, wav(), 404, 'model_not_found'],
  ];
  for (const [fields, file, status, code] of refusals) {
    res = await transcribe(request, key, fields, file);
    expect(res.status(), JSON.stringify(fields)).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }
  // Bodies over 4 MB are pointed at direct uploads.
  res = await transcribe(request, key, {}, wav(270_000));
  expect(res.status()).toBe(413);
  expect((await res.json()).error.message).toContain('POST /v1/files');
  // A server failure is reported as one.
  res = await transcribe(request, key, {}, wav(500, '[server-error]'));
  expect(res.status()).toBe(503);
  expect((await res.json()).error.code).toBe('upstream_unavailable');
});

test('larger audio is uploaded straight to private storage, and checked by its bytes before use', async ({ request }) => {
  const ws = await apiWorkspace('sttupload');
  const { key } = await audioKey(ws);
  const { key: imagesOnly } = await makeApiKey(ws, { scopes: ['images'] });

  // The upload is checked before it starts: kind, type, size and permission.
  const start = (k: string, data: Record<string, unknown>) => request.post('/v1/files', { headers: apiAuth(k), data });
  for (const [data, status, code] of [
    [{ kind: 'audio', mime_type: 'image/png', size_bytes: 100 }, 400, 'unsupported_audio'],
    [{ kind: 'audio', mime_type: 'audio/wav', size_bytes: 26 * 1024 * 1024 }, 400, 'invalid_request'],
    [{ kind: 'video', mime_type: 'video/mp4', size_bytes: 100 }, 400, 'invalid_request'],
    [{ kind: 'image', mime_type: 'image/png', size_bytes: 100 }, 403, 'missing_scope'],
  ] as const) {
    const res = await start(key, data);
    expect(res.status(), JSON.stringify(data)).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }
  expect((await (await start(imagesOnly, { kind: 'audio', mime_type: 'audio/wav', size_bytes: 100 })).json()).error.code).toBe('missing_scope');

  // Six minutes of audio: too large for a request body, fine as an upload.
  const long = wav(6 * 60_000);
  expect(long.length).toBeGreaterThan(4 * 1024 * 1024);
  const pending = await upload(request, key, long, { send: false });
  expect(pending).toMatchObject({ object: 'file', kind: 'audio', purpose: 'uploaded', status: 'pending', upload: { method: 'PUT', headers: { 'Content-Type': 'audio/wav' } } });
  expect(Date.parse(pending.upload.expires_at) - Date.now()).toBeGreaterThan(100 * 60_000);

  // Until the bytes arrive, the file is pending and can't be used.
  let res = await request.get(`/v1/files/${pending.id}`, { headers: apiAuth(key) });
  expect(await res.json()).toMatchObject({ id: pending.id, status: 'pending', url: null });
  res = await request.post('/v1/audio/transcriptions', { headers: apiAuth(key), data: { model: 'mock-transcribe', file_id: pending.id } });
  expect(res.status()).toBe(409);
  expect((await res.json()).error.code).toBe('upload_incomplete');

  // Sent: the file is checked on first use, and transcribed.
  const put = await request.put(pending.upload.url, { headers: pending.upload.headers, data: long });
  expect(put.status()).toBe(200);
  // The signed address takes one upload only: the checked bytes can't be swapped afterwards.
  expect((await request.put(pending.upload.url, { headers: pending.upload.headers, data: wav(100) })).status()).toBeGreaterThanOrEqual(400);
  res = await request.post('/v1/audio/transcriptions', { headers: apiAuth(key), data: { model: 'mock-transcribe', file_id: pending.id } });
  expect(res.status()).toBe(200);
  expect((await res.json()).text).toBe(TRANSCRIPT);
  res = await request.get(`/v1/files/${pending.id}`, { headers: apiAuth(key) });
  expect(await res.json()).toMatchObject({ status: 'ready', kind: 'audio', mime_type: 'audio/wav', size_bytes: long.length, purpose: 'uploaded' });
  const { data: row } = await service.from('ai_files').select('storage_path, workspace_id, model_slug').eq('id', pending.id).single();
  expect(row).toMatchObject({ workspace_id: ws.workspaceId, model_slug: null });
  expect(row!.storage_path.startsWith(`${ws.workspaceId}/uploads/`)).toBe(true);
  expect((await request.get(`${SUPABASE}/storage/v1/object/public/ai-media/${row!.storage_path}`)).status()).toBeGreaterThanOrEqual(400);

  // An images-only key can't reach audio files.
  res = await request.get(`/v1/files/${pending.id}`, { headers: apiAuth(imagesOnly) });
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('missing_scope');

  // Bytes that aren't the audio they claimed to be are refused and deleted.
  const fake = await upload(request, key, Buffer.from('<!doctype html><title>not audio</title>'));
  res = await request.post('/v1/audio/transcriptions', { headers: apiAuth(key), data: { model: 'mock-transcribe', file_id: fake.id } });
  expect(res.status()).toBe(400);
  expect((await res.json()).error.code).toBe('unsupported_audio');
  expect((await request.get(`/v1/files/${fake.id}`, { headers: apiAuth(key) })).status()).toBe(404);
  expect((await service.from('ai_files').select('id').eq('id', fake.id)).data).toEqual([]);

  // Another workspace's key learns nothing about the file.
  const other = await apiWorkspace('sttuploadother');
  const { key: otherKey } = await audioKey(other);
  for (const r of [
    await request.get(`/v1/files/${pending.id}`, { headers: apiAuth(otherKey) }),
    await request.post('/v1/audio/transcriptions', { headers: apiAuth(otherKey), data: { model: 'mock-transcribe', file_id: pending.id } }),
  ]) {
    expect(r.status()).toBe(404);
    expect((await r.json()).error.code).toBe('file_not_found');
  }
});

test('speech is streamed back as audio, or kept as a private file', async ({ request }) => {
  const ws = await apiWorkspace('tts');
  const { key } = await audioKey(ws);

  let res = await speak(request, key, { format: 'wav' });
  expect(res.status()).toBe(200);
  const headers = res.headers();
  expect(headers['content-type']).toBe('audio/wav');
  expect(headers['x-content-type-options']).toBe('nosniff');
  expect(headers).toMatchObject({ 'x-dazuvo-model': 'mock-voice', 'x-dazuvo-voice': 'alloy', 'x-dazuvo-served-by': 'dazuvo', 'x-dazuvo-deployment-fallback': 'false' });
  const audio = await res.body();
  expect(isWav(audio)).toBe(true);
  expect(wavMs(audio)).toBe(350);
  // Streamed speech isn't stored; the request is logged once the stream ends.
  await expect.poll(async () => (await logOf(headers['x-request-id']!))?.status).toBe('ok');
  expect(await logOf(headers['x-request-id']!)).toMatchObject({ kind: 'speech', endpoint: 'audio.speech', model: 'mock-tts', requested_model: 'mock-voice', characters: 'Hello from the audio test.'.length });
  expect((await service.from('ai_files').select('id').eq('request_id', headers['x-request-id']!)).data).toEqual([]);

  // Another listed voice; kept as a file.
  res = await speak(request, key, { voice: 'verse', dazuvo: { keep: true } });
  expect(res.status()).toBe(200);
  const kept = await res.json();
  expect(kept).toMatchObject({ object: 'file', kind: 'audio', purpose: 'speech', mime_type: 'audio/wav', model: 'mock-voice', voice: 'verse' });
  expect(isWav(await (await request.get(kept.url)).body())).toBe(true);
  res = await request.get(`/v1/files/${kept.id}/content`, { headers: apiAuth(key) });
  expect(res.headers()['content-type']).toBe('audio/wav');
  expect(res.headers()['content-disposition']).toContain('.wav');
  const { data: row } = await service.from('ai_files').select('storage_path, request_id, status').eq('id', kept.id).single();
  expect(row).toMatchObject({ request_id: kept.dazuvo.request_id, status: 'ready' });
  expect(row!.storage_path).toMatch(new RegExp(`^${ws.workspaceId}/audio/.+\\.wav$`));

  // Kept speech can be transcribed by ID.
  res = await request.post('/v1/audio/transcriptions', { headers: apiAuth(key), data: { model: 'mock-transcribe', file_id: kept.id } });
  expect((await res.json()).text).toBe(TRANSCRIPT);

  // Deleting it ends its links.
  expect((await request.delete(`/v1/files/${kept.id}`, { headers: apiAuth(key) })).status()).toBe(200);
  expect((await request.get(kept.url)).status()).toBeGreaterThanOrEqual(400);

  const refusals: [Record<string, unknown>, number, string][] = [
    [{ voice: 'nobody' }, 400, 'unsupported_voice'],
    [{ input: '' }, 400, 'invalid_request'],
    [{ input: 'x'.repeat(4097) }, 400, 'invalid_request'],
    [{ format: 'flac' }, 400, 'invalid_request'],
    [{ dazuvo: { keep: true, extra: 1 } }, 400, 'invalid_request'],
    [{ model: 'mock-transcribe' }, 400, 'unsupported_model'],
    [{ model: 'dazuvo-auto' }, 400, 'unsupported_model'],
    [{ model: 'no-such-model' }, 404, 'model_not_found'],
  ];
  for (const [patch, status, code] of refusals) {
    res = await speak(request, key, patch);
    expect(res.status(), JSON.stringify(patch).slice(0, 80)).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }

  // A server that answers with something other than audio is refused, and nothing is kept.
  res = await speak(request, key, { input: 'Say this [not-audio]', dazuvo: { keep: true } });
  expect(res.status()).toBe(502);
  const err = (await res.json()).error;
  expect(err.code).toBe('upstream_failed');
  expect(await logOf(err.request_id)).toMatchObject({ status: 'error', kind: 'speech' });
  expect((await service.from('ai_files').select('id').eq('request_id', err.request_id)).data).toEqual([]);
  res = await speak(request, key, { input: 'Say this [server-error]' });
  expect(res.status()).toBe(503);

  // A speech model with no voices set up can't speak.
  await audioModels({}, { capabilities: { task: 'speech', voices: [] } });
  res = await speak(request, key);
  expect(res.status()).toBe(503);
  expect((await res.json()).error.code).toBe('model_unavailable');
});

test('audio requests fail over to the same model on another deployment', async ({ request }) => {
  const ws = await apiWorkspace('audiofail');
  const { key } = await audioKey(ws);
  const providers = [
    { id: 'audiodead', label: 'Test audiodead', kind: 'self_hosted', base_url: 'http://127.0.0.1:4019/v1', secret_env: 'DAZUVO_PROVIDER_KEY_MOCK', data_handling: 'Nothing listens here.' },
    { id: 'audiosecond', label: 'Test audiosecond', kind: 'self_hosted', base_url: 'http://127.0.0.1:4012/v1', secret_env: 'DAZUVO_PROVIDER_KEY_MOCK', data_handling: 'Test server on this machine.' },
  ];
  expect((await service.from('ai_providers').insert(providers)).error).toBeNull();
  await audioModels({ provider: 'audiodead' }, { provider: 'audiodead' });
  expect(
    (
      await service.from('model_routes').insert([
        { model_id: STT_MODEL, provider: 'audiosecond', provider_model_id: 'mock-whisper', priority: 10 },
        { model_id: TTS_MODEL, provider: 'audiosecond', provider_model_id: 'mock-tts', priority: 10 },
      ])
    ).error,
  ).toBeNull();

  const t = await (await transcribe(request, key)).json();
  expect(t).toMatchObject({ text: `${TRANSCRIPT} (server: second)`, dazuvo: { deployment_fallback: true } });
  expect(await logOf(t.dazuvo.request_id)).toMatchObject({ provider: 'audiosecond', attempts: 2, deployment_fallback: true });

  // The server that just failed is tried last, so speech goes straight to the second one.
  const res = await speak(request, key, { format: 'wav' });
  expect(wavMs(await res.body())).toBe(500);
  await expect.poll(async () => (await logOf(res.headers()['x-request-id']!))?.provider).toBe('audiosecond');
});

async function makeAdmin(page: Page) {
  const { id } = await userWithWorkspace(page, 'audioadmin', 'Audio Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
}

test('admins register audio models; they never appear among chat models', async ({ page }) => {
  const errors = collectErrors(page);
  await service.from('ai_models').delete().in('id', [STT_MODEL, TTS_MODEL]);
  await makeAdmin(page);
  await page.goto('/admin/ai');
  const form = page.locator('details', { hasText: 'Add a model' });
  await form.locator('summary').click();

  // Speech to text: no chat fields and no voices.
  await form.getByLabel('What it makes').selectOption('transcription');
  await expect(form.getByLabel('Category')).toHaveCount(0);
  await expect(form.getByLabel(/Context window/)).toHaveCount(0);
  await expect(form.getByLabel('Voices')).toHaveCount(0);
  await form.getByLabel('Model ID on the provider').fill('mock-whisper');
  await form.getByLabel('Display name').fill('Mock Transcribe');
  await form.getByLabel(/^Switched on/).check();
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Mock Transcribe added.')).toBeVisible();

  // Text to speech needs voices, written as the server names them.
  await form.getByLabel('What it makes').selectOption('speech');
  const fill = async (voices: string) => {
    await form.getByLabel('Model ID on the provider').fill('mock-tts');
    await form.getByLabel('Display name').fill('Mock Voice');
    await form.getByLabel('Voices').fill(voices);
    await form.getByLabel(/^Switched on/).check();
  };
  await fill('');
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('List at least one voice')).toBeVisible();
  await expect(form.getByLabel('What it makes')).toHaveValue('speech');
  await fill('alloy, not a voice');
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText(/Use the provider’s voice IDs/)).toBeVisible();
  await fill('alloy, verse, alloy');
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Mock Voice added.')).toBeVisible();

  const { data: rows } = await service.from('ai_models').select('display_name, modality, capabilities, context_window').in('display_name', ['Mock Transcribe', 'Mock Voice']).order('display_name');
  expect(rows).toEqual([
    { display_name: 'Mock Transcribe', modality: 'audio', capabilities: { task: 'transcription' }, context_window: null },
    { display_name: 'Mock Voice', modality: 'audio', capabilities: { task: 'speech', voices: ['alloy', 'verse'] }, context_window: null },
  ]);
  await page.reload();
  await expect(page.getByRole('row', { name: /Mock Transcribe/ }).getByRole('cell').nth(1)).toHaveText('Speech to text');
  await expect(page.getByRole('row', { name: /Mock Voice/ }).getByRole('cell').nth(1)).toHaveText('Text to speech');
  await expect(page.getByLabel('Default for new conversations').locator('option', { hasText: 'Mock Voice' })).toHaveCount(0);

  // Editing keeps what the model does and its voices.
  const edit = page.locator('details', { has: page.locator('summary', { hasText: 'Edit Mock Voice' }) });
  await edit.locator('summary').click();
  await expect(edit.getByLabel('What it makes')).toHaveValue('speech');
  await expect(edit.getByLabel('Voices')).toHaveValue('alloy, verse');

  await page.goto('/app');
  await page.getByRole('button', { name: /^Model: / }).click();
  await expect(page.getByRole('menuitemradio', { name: /Mock Fast/ }).or(page.getByRole('option', { name: /Mock Fast/ })).first()).toBeVisible();
  await expect(page.getByText('Mock Voice')).toHaveCount(0);
  await expect(page.getByText('Mock Transcribe')).toHaveCount(0);
  expect(errors).toEqual([]);
});
