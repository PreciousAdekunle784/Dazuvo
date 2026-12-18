// A stand-in for DAZUVO's own model server, used only by the end-to-end tests.
//
// It implements the same OpenAI-style HTTP API the real server exposes
// (chat completions with streaming, transcriptions, speech, image generation and
// edits, model list), so the
// tests exercise the real adapter, routing and streaming code. It is not AI:
// every reply says so and echoes the model it was asked for, which is how the
// tests prove that the selected model reached the backend. Its "images" are
// plain single-colour PNGs of the requested size, not generated pictures.
//
//   node tests/mock-model-server.mjs          (port 4010, key "test-key")
//   MOCK_MODEL_PORT=4012 MOCK_SERVER_LABEL=second node tests/mock-model-server.mjs   (a second, labelled server)
//
// Like vLLM it also serves /health and Prometheus /metrics at its root. Tests set
// what those report, and make chat replies stall, through POST /__mock/state
// (with the same key); POST /__mock/reset puts everything back.

import { createServer } from 'node:http';
import { deflateSync } from 'node:zlib';

const PORT = Number(process.env.MOCK_MODEL_PORT ?? 4010);
const KEY = process.env.MOCK_MODEL_KEY ?? 'test-key';
// Set when a second instance runs, so tests can tell which server answered.
const LABEL = process.env.MOCK_SERVER_LABEL ?? '';
const MODELS = ['mock-fast', 'mock-reasoning', 'mock-creative', 'mock-deep', 'mock-whisper', 'mock-tts', 'mock-image'];
export const MOCK_TRANSCRIPT = 'Draft a short note to the team about Friday.';

/** A short, quiet tone as a WAV file: real playable audio for the speech endpoint. */
function tone(ms = 350) {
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
  for (let i = 0; i < n; i++) buf.writeInt16LE(Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 2000), 44 + i * 2);
  return buf;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc32 = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};

/** A valid single-colour RGB PNG of the given size. */
function png(width, height, [r, g, b] = [40, 90, 200]) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(body));
    return Buffer.concat([len, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const row = Buffer.alloc(1 + width * 3);
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: height }, () => row));
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

/** Answers an image request the way an OpenAI-style server does. Control words in the prompt test DAZUVO's checks. */
function images(res, { model, prompt = '', n = 1, size = '', format = 'b64_json', masked = false }) {
  if (model !== 'mock-image') return json(res, 404, { error: { message: `Model ${model} not found.` } });
  if (prompt.includes('[server-error]')) return json(res, 500, { error: { message: 'Mock failure.' } });
  // A server that hands back links: DAZUVO must not fetch them.
  if (prompt.includes('[url-only]') || format !== 'b64_json') return json(res, 200, { created: 1, data: [{ url: 'http://127.0.0.1:9/internal.png' }] });
  // A server that returns something that isn't an image.
  if (prompt.includes('[not-image]')) return json(res, 200, { created: 1, data: [{ b64_json: Buffer.from('<html>not an image</html>').toString('base64') }] });
  const [w, h] = /^\d+x\d+$/.test(size) ? size.split('x').map(Number) : [64, 64];
  // A different colour from the second server, and green for an edit that came with a mask, so tests can tell them apart.
  const colour = masked ? [40, 160, 60] : LABEL ? [200, 60, 40] : [40, 90, 200];
  return json(res, 200, { created: 1, data: Array.from({ length: Number(n) || 1 }, () => ({ b64_json: png(w, h, colour).toString('base64') })) });
}

const read = (req) =>
  new Promise((resolve) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks)));
  });

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json' });
  res.end(JSON.stringify(body));
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const INITIAL = { healthy: true, running: 0, waiting: 0, kv: 0.12, stallMs: 0 };
let state = { ...INITIAL };

/** The metrics a vLLM server reports, in Prometheus text format, from the test-controlled state. */
function metrics() {
  const label = '{model_name="mock-fast"}';
  return [
    '# HELP vllm:num_requests_running Number of requests in model execution batches.',
    '# TYPE vllm:num_requests_running gauge',
    `vllm:num_requests_running${label} ${state.running}`,
    '# HELP vllm:num_requests_waiting Number of requests waiting to be processed.',
    '# TYPE vllm:num_requests_waiting gauge',
    `vllm:num_requests_waiting${label} ${state.waiting}`,
    '# HELP vllm:kv_cache_usage_perc KV-cache usage. 1 means 100 percent usage.',
    '# TYPE vllm:kv_cache_usage_perc gauge',
    `vllm:kv_cache_usage_perc${label} ${state.kv}`,
    '',
  ].join('\n');
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  // Unauthenticated, as Playwright waits on it to start the server. vLLM answers 200 with an empty body.
  if (url.pathname === '/health') return state.healthy ? json(res, 200, {}) : json(res, 503, { error: { message: 'Engine is dead.' } });
  if (req.headers.authorization !== `Bearer ${KEY}`) return json(res, 401, { error: { message: 'Invalid API key.' } });

  if (req.method === 'POST' && url.pathname === '/__mock/state') {
    state = { ...state, ...JSON.parse((await read(req)).toString() || '{}') };
    return json(res, 200, state);
  }
  if (req.method === 'POST' && url.pathname === '/__mock/reset') {
    state = { ...INITIAL };
    return json(res, 200, state);
  }
  // Behind the runbook's reverse proxy, /metrics needs the same key as the API.
  if (req.method === 'GET' && url.pathname === '/metrics') {
    res.writeHead(200, { 'content-type': 'text/plain; version=0.0.4' });
    return res.end(metrics());
  }
  if (!state.healthy) return json(res, 503, { error: { message: 'Engine is dead.' } });

  if (req.method === 'GET' && url.pathname === '/v1/models') {
    return json(res, 200, { object: 'list', data: MODELS.map((id) => ({ id, object: 'model', owned_by: 'dazuvo-mock' })) });
  }

  if (req.method === 'POST' && url.pathname === '/v1/chat/completions') {
    const body = JSON.parse((await read(req)).toString() || '{}');
    if (!MODELS.includes(body.model)) return json(res, 404, { error: { message: `Model ${body.model} not found.` } });
    const last = [...(body.messages ?? [])].reverse().find((m) => m.role === 'user');
    const text = typeof last?.content === 'string' ? last.content : (last?.content ?? []).map((p) => p.text ?? '').join(' ');
    // Images the model was sent, across the conversation, so tests can check what reached it.
    const imageParts = (body.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((p) => p.type === 'image_url');
    const seen = imageParts.length ? ` Images received: ${imageParts.length} (${imageParts.map((p) => p.image_url.url.slice(5, p.image_url.url.indexOf(';'))).join(', ')}).` : '';
    if (text.includes('[server-error]')) return json(res, 500, { error: { message: 'Mock failure.' } });
    // A model name this server doesn't have, as a hosted provider answers it.
    if (String(body.model).includes('missing')) return json(res, 404, { error: { message: `Model ${body.model} not found.` } });
    // A stalled server: headers and the first token arrive only after stallMs.
    if (state.stallMs > 0) {
      await sleep(state.stallMs);
      if (res.destroyed || req.destroyed) return;
    }
    // Says whether the prompt carried a workspace's Business Brain, and whose, so tests can check what reached the model.
    const system = (body.messages ?? []).filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    const business = system.includes('# Business context for workspace') ? (system.match(/^Name: (.+)$/m)?.[1] ?? 'unnamed') : null;
    const context = business ? ` Business context: “${business}”.` : '';
    const reply = `Mock model server reply (not AI). Model: ${body.model}.${LABEL ? ` Server: ${LABEL}.` : ''}${context}${seen} You said: “${text.slice(0, 120)}”. This is the second sentence of the reply.`;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const chunk = (delta, extra = {}) =>
      res.write(`data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`);
    chunk({ role: 'assistant' });
    // [empty]: the stream ends without any text, as a provider might after spending its whole budget elsewhere.
    const words = text.includes('[empty]') ? [] : reply.split(/(?<= )/);
    const slow = text.includes('[slow]');
    for (const w of words) {
      if (res.destroyed) return;
      chunk({ content: w });
      await sleep(slow ? 120 : 8);
    }
    res.write(`data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', model: body.model, choices: [], usage: { prompt_tokens: 42, completion_tokens: words.length } })}\n\n`);
    res.write('data: [DONE]\n\n');
    return res.end();
  }

  if (req.method === 'POST' && url.pathname === '/v1/audio/transcriptions') {
    const raw = await read(req);
    if (!raw.includes('name="file"')) return json(res, 400, { error: { message: 'No audio file.' } });
    const model = raw.toString('latin1').match(/name="model"\r\n\r\n([^\r]+)/)?.[1];
    if (model !== 'mock-whisper') return json(res, 404, { error: { message: `Model ${model} not found.` } });
    // Control word inside the uploaded bytes: [server-error] makes this server fail, to test failover.
    if (raw.includes('[server-error]')) return json(res, 500, { error: { message: 'Mock failure.' } });
    const language = raw.toString('latin1').match(/name="language"\r\n\r\n([^\r]+)/)?.[1];
    // The transcript stays exactly MOCK_TRANSCRIPT when no language is sent: the dashboard voice tests rely on it.
    const text = `${MOCK_TRANSCRIPT}${language ? ` (language: ${language})` : ''}${LABEL ? ` (server: ${LABEL})` : ''}`;
    return json(res, 200, { text, duration: 1.5 });
  }

  if (req.method === 'POST' && url.pathname === '/v1/audio/speech') {
    const body = JSON.parse((await read(req)).toString() || '{}');
    if (body.model !== 'mock-tts') return json(res, 404, { error: { message: `Model ${body.model} not found.` } });
    if (!body.input) return json(res, 400, { error: { message: 'No input.' } });
    // Control words: [server-error] fails; [not-audio] answers with a web page instead of audio.
    if (body.input.includes('[server-error]')) return json(res, 500, { error: { message: 'Mock failure.' } });
    if (body.input.includes('[not-audio]')) {
      res.writeHead(200, { 'content-type': 'audio/wav' });
      return res.end('<!doctype html><title>Not audio</title>');
    }
    const audio = tone(LABEL ? 500 : 350);
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length });
    return res.end(audio);
  }

  if (req.method === 'POST' && url.pathname === '/v1/images/generations') {
    const body = JSON.parse((await read(req)).toString() || '{}');
    return images(res, { model: body.model, prompt: body.prompt, n: body.n, size: body.size, format: body.response_format });
  }

  if (req.method === 'POST' && url.pathname === '/v1/images/edits') {
    const raw = (await read(req)).toString('latin1');
    const field = (name) => raw.match(new RegExp(`name="${name}"\r\n\r\n([^\r]*)`))?.[1];
    if (!raw.includes('name="image"; filename=')) return json(res, 400, { error: { message: 'No image.' } });
    const masked = raw.includes('name="mask"; filename=');
    return images(res, { model: field('model'), prompt: field('prompt') ?? '', n: field('n'), size: field('size') ?? '', format: field('response_format'), masked });
  }

  json(res, 404, { error: { message: 'Not found.' } });
});

server.listen(PORT, '127.0.0.1', () => console.log(`Mock model server on http://127.0.0.1:${PORT}/v1`));
