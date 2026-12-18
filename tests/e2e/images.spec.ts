import { test, expect, type APIRequestContext, type Page } from '@playwright/test';
import { apiAuth, apiChat, apiWorkspace, collectErrors, makeApiKey, MODEL, seedAi, service, setPolicy, userWithWorkspace } from './helpers';

/*
 * Images (stage 8): generation and edits on image models, private storage of
 * the results, files by ID, and images sent to chat models.
 *
 * The mock model servers are not AI. Their "images" are single-colour PNGs of
 * the requested size: blue from 127.0.0.1:4010, red from the second server on
 * 4012. Control words in a prompt make them misbehave:
 *   [url-only]      answer with a link instead of image data
 *   [not-image]     answer with bytes that aren't an image
 *   [server-error]  fail
 * An edit sent with a mask comes back green.
 */

const IMAGE_MODEL = '00000000-0000-4000-a000-0000000000f9';
const SUPABASE = process.env.NEXT_PUBLIC_SUPABASE_URL ?? 'http://127.0.0.1:54321';

test.beforeAll(() => setPolicy({}));
test.beforeEach(async () => {
  await seedAi({ route_fast: MODEL.fast, route_reasoning: MODEL.reasoning, route_creative: MODEL.creative });
  await imageModel();
});
test.afterAll(() => seedAi());

async function imageModel(patch: Record<string, unknown> = {}) {
  const { error } = await service.from('ai_models').upsert({
    id: IMAGE_MODEL,
    provider: 'dazuvo',
    model_id: 'mock-image',
    slug: 'mock-image',
    display_name: 'Mock Image',
    description: 'Mock model server, single-colour images.',
    intended_use: 'Browser tests',
    category: 'creative',
    modality: 'image',
    capabilities: { generate: true, edit: true, sizes: ['64x64', '96x64'], maxImages: 2 },
    enabled: true,
    sort: 50,
    ...patch,
  });
  if (error) throw error;
}

const imageKey = (ws: { userId: string; workspaceId: string }, scopes = ['models:read', 'images']) => makeApiKey(ws, { scopes });
const generate = (request: APIRequestContext, key: string, body: Record<string, unknown>, headers: Record<string, string> = {}) =>
  request.post('/v1/images/generations', { headers: { ...apiAuth(key), ...headers }, data: { model: 'mock-image', prompt: 'A plain blue square', ...body } });
const logOf = async (requestId: string) => (await service.from('ai_requests').select('*').eq('request_id', requestId).single()).data!;
const filesOf = async (requestId: string) => (await service.from('ai_files').select('*').eq('request_id', requestId).order('created_at')).data!;
const isPng = (b: Buffer) => b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
/** The colour of a mock image's first pixel, from its decompressed data. */
async function firstPixel(b: Buffer) {
  const { inflateSync } = await import('node:zlib');
  const idat = b.indexOf('IDAT');
  const len = b.readUInt32BE(idat - 4);
  const raw = inflateSync(b.subarray(idat + 4, idat + 4 + len));
  return [raw[1], raw[2], raw[3]];
}
/** A PNG made by the mock server, for uploads. */
async function pngOf(request: APIRequestContext, key: string, size = '64x64') {
  const body = await (await generate(request, key, { size, response_format: 'b64_json' })).json();
  return Buffer.from(body.data[0].b64_json, 'base64');
}

test('keys with the Images permission make images; results are kept privately and returned as short-lived links', async ({ request }) => {
  const ws = await apiWorkspace('imggen');
  const { key: chatOnly } = await makeApiKey(ws);
  const { key } = await imageKey(ws);

  // Without the permission, nothing runs.
  let res = await generate(request, chatOnly, {});
  expect(res.status()).toBe(403);
  expect((await res.json()).error.code).toBe('missing_scope');

  // The model list says what the image model makes, and Auto stays a chat model.
  const models = (await (await request.get('/v1/models', { headers: apiAuth(key) })).json()).data;
  expect(models.find((m: { id: string }) => m.id === 'mock-image')).toMatchObject({
    category: 'image',
    modalities: { input: ['text', 'image'], output: ['image'] },
    images: { generations: true, edits: true, sizes: ['64x64', '96x64'], max_images: 2 },
  });
  expect(models.find((m: { id: string }) => m.id === 'dazuvo-auto').modalities.output).toEqual(['text']);

  // Two images at the model's default size, as links.
  res = await generate(request, key, { n: 2 });
  expect(res.status()).toBe(200);
  const body = await res.json();
  expect(body).toMatchObject({ model: 'mock-image', dazuvo: { requested_model: 'mock-image', served_by: 'dazuvo', deployment_fallback: false } });
  expect(body.data).toHaveLength(2);
  for (const d of body.data) {
    expect(d).toMatchObject({ mime_type: 'image/png', width: 64, height: 64 });
    expect(Date.parse(d.expires_at) - Date.now()).toBeGreaterThan(50 * 60_000);
    const img = await request.get(d.url);
    expect(img.status()).toBe(200);
    expect(isPng(await img.body())).toBe(true);
  }

  // The request log and the file records agree; the files live under the workspace's folder.
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ kind: 'image_generation', image_count: 2, status: 'ok', source: 'api', http_status: 200, endpoint: 'images.generations', provider: 'dazuvo', model: 'mock-image' });
  const files = await filesOf(body.dazuvo.request_id);
  expect(files.map((f) => f.id).sort()).toEqual(body.data.map((d: { id: string }) => d.id).sort());
  expect(files.every((f) => f.workspace_id === ws.workspaceId && f.storage_path.startsWith(`${ws.workspaceId}/images/`) && f.purpose === 'generated')).toBe(true);

  // The bucket is private: no public address serves the file.
  const pub = await request.get(`${SUPABASE}/storage/v1/object/public/ai-media/${files[0]!.storage_path}`);
  expect(pub.status()).toBeGreaterThanOrEqual(400);

  // Another offered size, and the image inline.
  const inline = await (await generate(request, key, { size: '96x64', response_format: 'b64_json' })).json();
  expect(inline.data[0]).toMatchObject({ width: 96, height: 64 });
  expect(isPng(Buffer.from(inline.data[0].b64_json, 'base64'))).toBe(true);
  expect(inline.data[0].url).toBeUndefined();

  // Requests the model can't do are refused before anything runs.
  const refusals: [Record<string, unknown>, number, string][] = [
    [{ size: '1024x1024' }, 400, 'unsupported_size'],
    [{ size: 'big' }, 400, 'unsupported_size'],
    [{ n: 3 }, 400, 'invalid_request'],
    [{ model: 'mock-fast' }, 400, 'unsupported_model'],
    [{ model: 'dazuvo-auto' }, 400, 'unsupported_model'],
    [{ model: 'no-such-model' }, 404, 'model_not_found'],
    [{ prompt: '' }, 400, 'invalid_request'],
  ];
  for (const [patch, status, code] of refusals) {
    res = await generate(request, key, patch);
    expect(res.status(), JSON.stringify(patch)).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }
  // b64_json can't be replayed safely, so it can't be combined with Idempotency-Key.
  res = await generate(request, key, { response_format: 'b64_json' }, { 'Idempotency-Key': 'inline-1' });
  expect((await res.json()).error.code).toBe('idempotency_not_supported');

  // An image model on the chat endpoint is refused too.
  const { key: both } = await makeApiKey(ws, { scopes: ['chat', 'images'] });
  res = await apiChat(request, both, { model: 'mock-image', messages: [{ role: 'user', content: 'Hi' }] });
  expect(res.status()).toBe(400);
  expect((await res.json()).error.code).toBe('unsupported_model');
});

test('model servers that answer with links or with something other than an image are refused, and nothing is kept', async ({ request }) => {
  const ws = await apiWorkspace('imgbad');
  const { key } = await imageKey(ws);
  for (const word of ['[url-only]', '[not-image]']) {
    const res = await generate(request, key, { prompt: `Make a square ${word}` });
    expect(res.status(), word).toBe(502);
    const err = (await res.json()).error;
    expect(err.code).toBe('upstream_failed');
    expect(await logOf(err.request_id)).toMatchObject({ status: 'error', kind: 'image_generation', http_status: 502 });
    expect(await filesOf(err.request_id)).toEqual([]);
  }
  const res = await generate(request, key, { prompt: 'Make a square [server-error]' });
  expect(res.status()).toBe(503);
  expect((await res.json()).error.code).toBe('upstream_unavailable');
});

test('files: a key reaches its own workspace’s images only, and deleting one ends its links', async ({ request }) => {
  const ws = await apiWorkspace('imgfiles');
  const { key } = await imageKey(ws);
  const other = await apiWorkspace('imgfilesother');
  const { key: otherKey } = await imageKey(other);

  const made = (await (await generate(request, key, {})).json()).data[0];
  let res = await request.get(`/v1/files/${made.id}`, { headers: apiAuth(key) });
  expect(res.status()).toBe(200);
  const file = await res.json();
  expect(file).toMatchObject({ id: made.id, object: 'file', kind: 'image', purpose: 'generated', mime_type: 'image/png', width: 64, height: 64, model: 'mock-image' });
  expect((await request.get(file.url)).status()).toBe(200);

  res = await request.get(`/v1/files/${made.id}/content`, { headers: apiAuth(key) });
  expect(res.status()).toBe(200);
  expect(res.headers()['content-type']).toBe('image/png');
  expect(res.headers()['x-content-type-options']).toBe('nosniff');
  expect(isPng(await res.body())).toBe(true);

  // Another workspace's key can't see, fetch or delete it, and learns nothing about whether it exists.
  for (const [method, path] of [
    ['get', `/v1/files/${made.id}`],
    ['get', `/v1/files/${made.id}/content`],
    ['delete', `/v1/files/${made.id}`],
    ['get', '/v1/files/not-a-file-id'],
  ] as const) {
    const r = method === 'get' ? await request.get(path, { headers: apiAuth(otherKey) }) : await request.delete(path, { headers: apiAuth(otherKey) });
    expect(r.status(), `${method} ${path}`).toBe(404);
    expect((await r.json()).error.code).toBe('file_not_found');
  }

  res = await request.delete(`/v1/files/${made.id}`, { headers: apiAuth(key) });
  expect(await res.json()).toEqual({ id: made.id, object: 'file', deleted: true });
  expect((await request.get(`/v1/files/${made.id}`, { headers: apiAuth(key) })).status()).toBe(404);
  expect((await request.get(made.url)).status()).toBeGreaterThanOrEqual(400);
  expect(await filesOf(file.request_id)).toEqual([]);
});

test('edits take an uploaded image or a kept file, checked by its bytes', async ({ request }) => {
  const ws = await apiWorkspace('imgedit');
  const { key } = await imageKey(ws);
  const square = await pngOf(request, key, '64x64');
  const wide = await pngOf(request, key, '96x64');
  const edit = (multipart: Record<string, unknown>) =>
    request.post('/v1/images/edits', { headers: apiAuth(key), multipart: { model: 'mock-image', prompt: 'Make it red', ...multipart } as never });
  const file = (buffer: Buffer, name = 'image.png', mimeType = 'image/png') => ({ name, mimeType, buffer });

  // An uploaded image.
  let res = await edit({ image: file(square) });
  expect(res.status()).toBe(200);
  let body = await res.json();
  expect(body.data[0]).toMatchObject({ mime_type: 'image/png', width: 64, height: 64 });
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ kind: 'image_edit', image_count: 1, endpoint: 'images.edits', status: 'ok' });
  expect((await filesOf(body.dazuvo.request_id))[0]).toMatchObject({ purpose: 'edited' });

  // A file this workspace already has, by ID.
  res = await edit({ image_file_id: body.data[0].id });
  expect(res.status()).toBe(200);

  // A mask the same size as the image reaches the server (the mock answers it with a green image).
  res = await edit({ image: file(square), mask: file(square, 'mask.png'), response_format: 'b64_json' });
  expect(await firstPixel(Buffer.from((await res.json()).data[0].b64_json, 'base64'))).toEqual([40, 160, 60]);

  // Refused: bytes that aren't an image whatever their name says, a mask of another size,
  // both an upload and a file ID, someone else's file, and JSON instead of a form.
  const refusals: [Record<string, unknown>, number, string][] = [
    [{ image: file(Buffer.from('<html>not an image</html>'), 'fake.png') }, 400, 'unsupported_image'],
    [{ image: file(square), mask: file(wide, 'mask.png') }, 400, 'unsupported_image'],
    [{ image: file(square), image_file_id: body.data[0].id }, 400, 'invalid_request'],
    [{}, 400, 'invalid_request'],
  ];
  for (const [patch, status, code] of refusals) {
    res = await edit(patch);
    expect(res.status(), Object.keys(patch).join('+')).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }
  const other = await apiWorkspace('imgeditother');
  const { key: otherKey } = await imageKey(other);
  res = await request.post('/v1/images/edits', { headers: apiAuth(otherKey), multipart: { model: 'mock-image', prompt: 'Mine now', image_file_id: body.data[0].id } });
  expect(res.status()).toBe(404);
  res = await request.post('/v1/images/edits', { headers: apiAuth(key), data: { model: 'mock-image', prompt: 'x' } });
  expect((await res.json()).error.code).toBe('unsupported_content_type');

  // An image uploaded straight to storage is checked on first use, then edited by ID.
  const startUpload = async (mime: string, bytes: Buffer) => {
    const up = await (await request.post('/v1/files', { headers: apiAuth(key), data: { kind: 'image', mime_type: mime, size_bytes: bytes.length } })).json();
    expect(up).toMatchObject({ kind: 'image', purpose: 'uploaded', status: 'pending' });
    expect((await request.put(up.upload.url, { headers: up.upload.headers, data: bytes })).status()).toBe(200);
    return up.id as string;
  };
  res = await edit({ image_file_id: await startUpload('image/png', square) });
  expect(res.status()).toBe(200);
  // A JPEG that is really a web page is refused and deleted; an audio key can't start image uploads.
  const fakeId = await startUpload('image/jpeg', Buffer.from('<html>not an image</html>'));
  res = await edit({ image_file_id: fakeId });
  expect((await res.json()).error.code).toBe('unsupported_image');
  expect((await service.from('ai_files').select('id').eq('id', fakeId)).data).toEqual([]);
  const { key: audioOnly } = await makeApiKey(ws, { scopes: ['audio'] });
  res = await request.post('/v1/files', { headers: apiAuth(audioOnly), data: { kind: 'image', mime_type: 'image/png', size_bytes: 100 } });
  expect((await res.json()).error.code).toBe('missing_scope');
  // Audio isn't an image.
  const { key: audioKey } = await makeApiKey(ws, { scopes: ['audio', 'images'] });
  const audioUp = await (await request.post('/v1/files', { headers: apiAuth(audioKey), data: { kind: 'audio', mime_type: 'audio/wav', size_bytes: 100 } })).json();
  res = await edit({ image_file_id: audioUp.id });
  expect(res.status()).toBe(400);
  expect((await res.json()).error.code).toBe('wrong_file_kind');

  // A model registered without edits can't be asked for one.
  await imageModel({ capabilities: { generate: true, edit: false, sizes: ['64x64'], maxImages: 1 } });
  res = await edit({ image: file(square) });
  expect(res.status()).toBe(400);
  expect((await res.json()).error.code).toBe('unsupported_operation');
});

test('chat models that read images get them inline or by file ID; web addresses are never fetched', async ({ request }) => {
  const ws = await apiWorkspace('imgchat');
  const { key } = await makeApiKey(ws, { scopes: ['chat', 'images'] });
  const png = await pngOf(request, key);
  const dataUrl = `data:image/png;base64,${png.toString('base64')}`;
  const ask = (model: string, parts: unknown[], extra: unknown[] = []) =>
    apiChat(request, key, { model, messages: [...extra, { role: 'user', content: [{ type: 'text', text: 'What is in this picture?' }, ...parts] }] });

  // Mock Reasoning reads attachments; the mock server reports the images it was sent.
  let res = await ask('mock-reasoning', [{ type: 'image_url', image_url: { url: dataUrl } }]);
  expect(res.status()).toBe(200);
  expect((await res.json()).choices[0].message.content).toContain('Images received: 1 (image/png).');

  const kept = (await (await generate(request, key, {})).json()).data[0];
  res = await ask('mock-reasoning', [{ type: 'image_file', image_file: { file_id: kept.id } }, { type: 'image_url', image_url: { url: dataUrl } }]);
  expect((await res.json()).choices[0].message.content).toContain('Images received: 2 (image/png, image/png).');

  // Refused before any model is called.
  const refusals: [string, unknown[], number, string, unknown[]?][] = [
    ['mock-fast', [{ type: 'image_url', image_url: { url: dataUrl } }], 400, 'unsupported_content'],
    ['mock-reasoning', [{ type: 'image_url', image_url: { url: 'https://example.com/cat.png' } }], 400, 'remote_url_not_allowed'],
    ['mock-reasoning', [{ type: 'image_url', image_url: { url: 'http://169.254.169.254/latest/meta-data' } }], 400, 'remote_url_not_allowed'],
    ['mock-reasoning', [{ type: 'image_url', image_url: { url: `data:image/png;base64,${Buffer.from('<svg/>').toString('base64')}` } }], 400, 'unsupported_image'],
    ['mock-reasoning', Array.from({ length: 9 }, () => ({ type: 'image_url', image_url: { url: dataUrl } })), 400, 'too_many_images'],
    ['mock-reasoning', [{ type: 'image_file', image_file: { file_id: '00000000-0000-4000-a000-000000000000' } }], 404, 'file_not_found'],
    ['mock-reasoning', [], 400, 'unsupported_content', [{ role: 'system', content: [{ type: 'image_url', image_url: { url: dataUrl } }] }]],
  ];
  for (const [model, parts, status, code, extra] of refusals) {
    res = await ask(model, parts, extra);
    expect(res.status(), code).toBe(status);
    expect((await res.json()).error.code).toBe(code);
  }

  // Another workspace can't point a chat request at this workspace's file.
  const other = await apiWorkspace('imgchatother');
  const { key: otherKey } = await makeApiKey(other, { scopes: ['chat'] });
  res = await apiChat(request, otherKey, { model: 'mock-reasoning', messages: [{ role: 'user', content: [{ type: 'image_file', image_file: { file_id: kept.id } }] }] });
  expect(res.status()).toBe(404);
});

test('image requests fail over to the same model on another deployment', async ({ request }) => {
  const ws = await apiWorkspace('imgfail');
  const { key } = await imageKey(ws);
  const providers = [
    { id: 'imgdead', label: 'Test imgdead', kind: 'self_hosted', base_url: 'http://127.0.0.1:4019/v1', secret_env: 'DAZUVO_PROVIDER_KEY_MOCK', data_handling: 'Nothing listens here.' },
    { id: 'imgsecond', label: 'Test imgsecond', kind: 'self_hosted', base_url: 'http://127.0.0.1:4012/v1', secret_env: 'DAZUVO_PROVIDER_KEY_MOCK', data_handling: 'Test server on this machine.' },
  ];
  expect((await service.from('ai_providers').insert(providers)).error).toBeNull();
  await imageModel({ provider: 'imgdead' });
  expect((await service.from('model_routes').insert({ model_id: IMAGE_MODEL, provider: 'imgsecond', provider_model_id: 'mock-image', priority: 10 })).error).toBeNull();

  const body = await (await generate(request, key, { response_format: 'b64_json' })).json();
  expect(body.dazuvo).toMatchObject({ served_by: 'dazuvo', deployment_fallback: true });
  expect(await firstPixel(Buffer.from(body.data[0].b64_json, 'base64'))).toEqual([200, 60, 40]);
  expect(await logOf(body.dazuvo.request_id)).toMatchObject({ provider: 'imgsecond', attempts: 2, deployment_fallback: true });

  // With failover off, the failed deployment ends the request. (Its failure is forgotten first:
  // a server that failed in the last minute is tried last, which would hide the setting.)
  await expect.poll(async () => (await service.from('provider_health').select('status').eq('provider_id', 'imgdead').maybeSingle()).data?.status).toBe('down');
  await service.from('provider_health').delete().eq('provider_id', 'imgdead');
  await service.from('ai_settings').update({ deployment_failover: false }).eq('id', true);
  const res = await generate(request, key, {});
  expect(res.status()).toBe(503);
  expect((await res.json()).error.code).toBe('upstream_unavailable');
});

async function makeAdmin(page: Page) {
  const { id } = await userWithWorkspace(page, 'imgadmin', 'Image Admin Co');
  await service.from('profiles').update({ platform_role: 'admin' }).eq('id', id);
}

test('admins register image models; they never appear among chat models', async ({ page }) => {
  const errors = collectErrors(page);
  await service.from('ai_models').delete().eq('id', IMAGE_MODEL);
  await makeAdmin(page);
  await page.goto('/admin/ai');
  const form = page.locator('details', { hasText: 'Add a model' });
  await form.locator('summary').click();
  await form.getByLabel('What it makes').selectOption('image');
  // Chat-only fields go; image fields come.
  await expect(form.getByLabel('Category')).toHaveCount(0);
  await expect(form.getByLabel(/Context window/)).toHaveCount(0);
  await expect(form.getByLabel(/Reads attached files/)).toHaveCount(0);
  // The form is filled in again for each attempt (it starts over after a refused one).
  const fill = async (o: { sizes?: string; generate: boolean; edit: boolean }) => {
    await form.getByLabel('Model ID on the provider').fill('mock-image');
    await form.getByLabel('Display name').fill('Mock Image');
    await form.getByLabel(/^Sizes it makes/).fill(o.sizes ?? '64x64, 96x64');
    await form.getByLabel(/^Most images per request/).fill('2');
    await form.getByLabel(/Makes images from a prompt/).setChecked(o.generate);
    await form.getByLabel(/Edits images/).setChecked(o.edit);
    await form.getByLabel(/^Switched on/).check();
  };
  await form.getByLabel('Model ID on the provider').fill('mock-image');
  await form.getByLabel('Display name').fill('Mock Image');
  await form.getByLabel(/^Sizes it makes/).fill('64x64, huge');
  await form.getByLabel(/^Most images per request/).fill('2');
  await form.getByLabel(/Edits images/).check();
  await form.getByLabel(/^Switched on/).check();
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText(/Write sizes as WIDTHxHEIGHT/)).toBeVisible();
  // A refused attempt keeps the model an image model: the choice and the fields shown still agree.
  await expect(form.getByLabel('What it makes')).toHaveValue('image');
  await expect(form.getByLabel(/^Sizes it makes/)).toBeVisible();
  // Neither making nor editing is refused.
  await fill({ generate: false, edit: false });
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Tick what the model can do')).toBeVisible();
  await fill({ generate: true, edit: true });
  await form.getByRole('button', { name: 'Add model' }).click();
  await expect(form.getByText('Mock Image added.')).toBeVisible();

  const { data: row } = await service.from('ai_models').select('modality, capabilities, context_window').eq('slug', 'mock-image').single();
  expect(row).toEqual({ modality: 'image', capabilities: { generate: true, edit: true, sizes: ['64x64', '96x64'], maxImages: 2 }, context_window: null });
  await page.reload();
  const tableRow = page.getByRole('row', { name: /Mock Image/ });
  await expect(tableRow.getByRole('cell').nth(1)).toHaveText('Image');
  await expect(tableRow.getByText('Available')).toBeVisible();
  // The routing form offers chat models only.
  await expect(page.getByLabel('Default for new conversations').locator('option', { hasText: 'Mock Image' })).toHaveCount(0);

  // People never see it among the models they can chat with.
  await page.goto('/app/settings?tab=ai');
  await expect(page.getByLabel('Default model').locator('option', { hasText: 'Mock Image' })).toHaveCount(0);
  await page.goto('/app');
  await page.getByRole('button', { name: /^Model: / }).click();
  await expect(page.getByRole('menuitemradio', { name: /Mock Fast/ }).or(page.getByRole('option', { name: /Mock Fast/ })).first()).toBeVisible();
  await expect(page.getByText('Mock Image')).toHaveCount(0);
  expect(errors).toEqual([]);
});
