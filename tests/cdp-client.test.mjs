import assert from 'node:assert/strict';
import test from 'node:test';
import { isLoopbackHubUrl, isMainWindowTarget } from '../lib/cdp/client.mjs';

test('isMainWindowTarget accepts loopback http and https (Antigravity 2.40+)', () => {
  for (const url of [
    'https://127.0.0.1:57700/c/abc',
    'http://127.0.0.1:50432/c/abc',
    'http://localhost:50432/automations'
  ]) {
    assert.equal(isMainWindowTarget({ type: 'page', url }), true, url);
  }
  assert.equal(isMainWindowTarget({ type: 'page', url: 'https://evil.com/c/x' }), false);
  assert.equal(isMainWindowTarget({ type: 'page', url: 'http://127.0.0.1:1/onboarding' }), false);
});

test('isLoopbackHubUrl', () => {
  assert.equal(isLoopbackHubUrl(new URL('http://127.0.0.1:1/')), true);
  assert.equal(isLoopbackHubUrl(new URL('https://[::1]:9/')), true);
  assert.equal(isLoopbackHubUrl(new URL('file:///tmp')), false);
});
test('CDP ignores Powertools, unrelated localhost pages and auth screens', () => {
  const target = { type: 'page', url: 'http://localhost:50432/', title: 'Antigravity' };
  assert.equal(isMainWindowTarget(target), true);
  for (const path of ['powertools', 'sidecar/plus', 'signin', 'login']) {
    assert.equal(isMainWindowTarget({ ...target, url: target.url + path }), false);
  }
  assert.equal(isMainWindowTarget({ ...target, title: 'Preview' }), false);
});
