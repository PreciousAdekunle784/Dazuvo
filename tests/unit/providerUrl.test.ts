// Unit tests for provider address checks: run with `npm run test:unit`.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isInternalHost, normaliseProviderUrl, providerUrlProblem } from '../../src/server/ai/providerUrl.ts';

test('production accepts public https addresses', () => {
  assert.equal(providerUrlProblem('https://gpu-fra-1.example.com/v1', true), null);
  assert.equal(providerUrlProblem('https://203.0.113.10:8000/v1', true), null);
});

test('production refuses http, private networks, credentials and query strings', () => {
  assert.match(providerUrlProblem('http://models.example.com/v1', true)!, /https/);
  for (const url of [
    'https://localhost:8000/v1',
    'https://127.0.0.1/v1',
    'https://10.0.0.5/v1',
    'https://172.20.1.1/v1',
    'https://192.168.1.10/v1',
    'https://169.254.169.254/latest',
    'https://100.64.0.1/v1',
    'https://0.0.0.0/v1',
    'https://[::1]/v1',
    'https://[fd00::1]/v1',
    'https://[fe80::1]/v1',
    'https://metadata.google.internal/v1',
    'https://printer.local/v1',
  ]) {
    assert.match(providerUrlProblem(url, true) ?? 'accepted', /private or local/, url);
  }
  assert.match(providerUrlProblem('https://user:pass@models.example.com/v1', true)!, /credentials/);
  assert.match(providerUrlProblem('https://models.example.com/v1?key=x', true)!, /query/);
  assert.match(providerUrlProblem('ftp://models.example.com', true)!, /https/);
  assert.match(providerUrlProblem('not a url', true)!, /full address/);
});

test('development allows local http servers', () => {
  assert.equal(providerUrlProblem('http://127.0.0.1:8000/v1', false), null);
  assert.equal(providerUrlProblem('http://localhost:8000/v1', false), null);
});

test('public addresses that look private are not misread', () => {
  assert.equal(isInternalHost('172.32.0.1'), false);
  assert.equal(isInternalHost('11.0.0.1'), false);
  assert.equal(isInternalHost('192.169.0.1'), false);
  assert.equal(isInternalHost('local.example.com'), false);
});

test('addresses are stored without a trailing slash', () => {
  assert.equal(normaliseProviderUrl(' https://a.example.com/v1/ '), 'https://a.example.com/v1');
});
