import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parsePrometheus, serverRoot, vllmLoad } from '../../src/server/ai/prometheus.ts';

// The shape of vLLM's /metrics page: HELP and TYPE comments, labelled samples.
const SAMPLE = `# HELP vllm:num_requests_running Number of requests in model execution batches.
# TYPE vllm:num_requests_running gauge
vllm:num_requests_running{engine="0",model_name="Qwen/Qwen3-8B"} 3.0
# HELP vllm:num_requests_waiting Number of requests waiting to be processed.
# TYPE vllm:num_requests_waiting gauge
vllm:num_requests_waiting{engine="0",model_name="Qwen/Qwen3-8B"} 1.0
# HELP vllm:kv_cache_usage_perc KV-cache usage. 1 means 100 percent usage.
# TYPE vllm:kv_cache_usage_perc gauge
vllm:kv_cache_usage_perc{engine="0",model_name="Qwen/Qwen3-8B"} 0.4275
vllm:prompt_tokens_total{engine="0",model_name="Qwen/Qwen3-8B"} 12345.0 1734567890000
`;

test('reads the load figures routing uses', () => {
  assert.deepEqual(vllmLoad(SAMPLE), { running: 3, waiting: 1, kvCache: 0.4275 });
});

test('adds up requests across engines and takes the fullest cache', () => {
  const two = `vllm:num_requests_running{engine="0"} 2\nvllm:num_requests_running{engine="1"} 5\nvllm:kv_cache_usage_perc{engine="0"} 0.2\nvllm:kv_cache_usage_perc{engine="1"} 0.7\n`;
  assert.deepEqual(vllmLoad(two), { running: 7, waiting: null, kvCache: 0.7 });
});

test('accepts the older KV-cache metric name', () => {
  assert.equal(vllmLoad('vllm:gpu_cache_usage_perc{model_name="m"} 0.9\n').kvCache, 0.9);
});

test('never guesses a figure the server did not report', () => {
  assert.deepEqual(vllmLoad('# nothing here\nprocess_cpu_seconds_total 12\n'), { running: null, waiting: null, kvCache: null });
});

test('ignores malformed lines and keeps label values with spaces', () => {
  const m = parsePrometheus('broken line\nx{a="b c"} 4\ny NaN\nz 2 1700000000\n');
  assert.deepEqual(m.get('x'), [4]);
  assert.equal(m.has('y'), false);
  assert.deepEqual(m.get('z'), [2]);
});

test('clamps impossible values', () => {
  assert.deepEqual(vllmLoad('vllm:num_requests_running -2\nvllm:kv_cache_usage_perc 1.7\n'), { running: 0, waiting: null, kvCache: 1 });
});

test('finds the server root from its API address', () => {
  assert.equal(serverRoot('https://gpu.example.com/v1'), 'https://gpu.example.com');
  assert.equal(serverRoot('https://gpu.example.com/v1/'), 'https://gpu.example.com');
  assert.equal(serverRoot('https://gpu.example.com/llm/v1'), 'https://gpu.example.com/llm');
  assert.equal(serverRoot('http://127.0.0.1:8000'), 'http://127.0.0.1:8000');
});
