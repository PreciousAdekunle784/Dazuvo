import { test } from 'node:test';
import assert from 'node:assert/strict';
import { runpodLoad, runpodRoot, runpodUrlProblem } from '../../src/server/ai/adapters/runpodRules.ts';

test('a RunPod Serverless address is the endpoint’s OpenAI address, on api.runpod.ai in production', () => {
  assert.equal(runpodUrlProblem('https://api.runpod.ai/v2/abc123xyz/openai/v1', true), null);
  assert.equal(runpodUrlProblem('https://api.runpod.ai/v2/abc123xyz/openai/v1/', true), null);
  assert.match(runpodUrlProblem('https://api.runpod.ai/v2/abc123xyz/runsync', true)!, /OpenAI address/);
  assert.match(runpodUrlProblem('https://abc-8000.proxy.runpod.net/v1', true)!, /OpenAI address/);
  assert.equal(runpodUrlProblem('https://evil.example.com/v2/abc/openai/v1', true), 'RunPod Serverless addresses are on api.runpod.ai.');
  assert.equal(runpodUrlProblem('http://127.0.0.1:4012/v2/abc/openai/v1', false), null);
  assert.match(runpodUrlProblem('not a url', true)!, /full address/);
});

test('the endpoint’s root is where /health is', () => {
  assert.equal(runpodRoot('https://api.runpod.ai/v2/abc123xyz/openai/v1'), 'https://api.runpod.ai/v2/abc123xyz');
  assert.equal(runpodRoot('https://api.runpod.ai/v2/abc123xyz/openai/v1/'), 'https://api.runpod.ai/v2/abc123xyz');
});

test('load comes from the jobs RunPod reports; odd values are not invented into numbers', () => {
  assert.deepEqual(runpodLoad({ jobs: { inProgress: 2, inQueue: 5 }, workers: { idle: 0, running: 1 } }), { running: 2, waiting: 5, kvCache: null });
  assert.deepEqual(runpodLoad({}), { running: null, waiting: null, kvCache: null });
  assert.deepEqual(runpodLoad({ jobs: { inProgress: -1, inQueue: 'x' } }), { running: null, waiting: null, kvCache: null });
});
