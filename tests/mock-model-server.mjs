// A stand-in for DAZUVO's own model server, used only by the end-to-end tests.
//
// It implements the same OpenAI-style HTTP API the real server exposes
// (chat completions with streaming, transcriptions, speech, model list), so the
// tests exercise the real adapter, routing and streaming code. It is not AI:
// every reply says so and echoes the model it was asked for, which is how the
// tests prove that the selected model reached the backend.
//
//   node tests/mock-model-server.mjs          (port 4010, key "test-key")
//   MOCK_MODEL_PORT=4012 MOCK_SERVER_LABEL=second node tests/mock-model-server.mjs   (a second, labelled server)
//
// Like vLLM it also serves /health and Prometheus /metrics at its root. Tests set
// what those report, and make chat replies stall, through POST /__mock/state
// (with the same key); POST /__mock/reset puts everything back.

import { createServer } from 'node:http';

const PORT = Number(process.env.MOCK_MODEL_PORT ?? 4010);
const KEY = process.env.MOCK_MODEL_KEY ?? 'test-key';
// Set when a second instance runs, so tests can tell which server answered.
const LABEL = process.env.MOCK_SERVER_LABEL ?? '';
const MODELS = ['mock-fast', 'mock-reasoning', 'mock-creative', 'mock-deep', 'mock-whisper', 'mock-tts'];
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
    if (text.includes('[server-error]')) return json(res, 500, { error: { message: 'Mock failure.' } });
    // A stalled server: headers and the first token arrive only after stallMs.
    if (state.stallMs > 0) {
      await sleep(state.stallMs);
      if (res.destroyed || req.destroyed) return;
    }
    // Says whether the prompt carried a workspace's Business Brain, and whose, so tests can check what reached the model.
    const system = (body.messages ?? []).filter((m) => m.role === 'system').map((m) => (typeof m.content === 'string' ? m.content : '')).join('\n');
    const business = system.includes('# Business context for workspace') ? (system.match(/^Name: (.+)$/m)?.[1] ?? 'unnamed') : null;
    const context = business ? ` Business context: “${business}”.` : '';
    const reply = `Mock model server reply (not AI). Model: ${body.model}.${LABEL ? ` Server: ${LABEL}.` : ''}${context} You said: “${text.slice(0, 120)}”. This is the second sentence of the reply.`;
    res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-cache' });
    const chunk = (delta, extra = {}) =>
      res.write(`data: ${JSON.stringify({ id: 'mock', object: 'chat.completion.chunk', model: body.model, choices: [{ index: 0, delta, finish_reason: null }], ...extra })}\n\n`);
    chunk({ role: 'assistant' });
    const words = reply.split(/(?<= )/);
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
    return json(res, 200, { text: MOCK_TRANSCRIPT });
  }

  if (req.method === 'POST' && url.pathname === '/v1/audio/speech') {
    const body = JSON.parse((await read(req)).toString() || '{}');
    if (body.model !== 'mock-tts') return json(res, 404, { error: { message: `Model ${body.model} not found.` } });
    if (!body.input) return json(res, 400, { error: { message: 'No input.' } });
    const audio = tone();
    res.writeHead(200, { 'content-type': 'audio/wav', 'content-length': audio.length });
    return res.end(audio);
  }

  json(res, 404, { error: { message: 'Not found.' } });
});

server.listen(PORT, '127.0.0.1', () => console.log(`Mock model server on http://127.0.0.1:${PORT}/v1`));
