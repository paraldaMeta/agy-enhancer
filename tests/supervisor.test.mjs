import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createSupervisor } from '../lib/cdp/supervisor.mjs';
import { loadModules } from '../lib/registry.mjs';
import { createFakeCdpPage } from './helpers/fake-cdp.mjs';

const wait = ms => new Promise(r => setTimeout(r, ms));

async function until(fn, ms = 3000) {
  const start = Date.now();
  while (Date.now() - start < ms) {
    if (await fn()) return true;
    await wait(20);
  }
  return false;
}

test('supervisor injects enabled page modules, routes rpc and cleans up', async () => {
  const page = createFakeCdpPage();
  page.window.electronNative = { close() {}, minimize() {} };
  const modules = loadModules().filter(m => m.id === 'hide-on-close');
  let enabled = true;
  const rpcCalls = [];
  const sup = createSupervisor({
    dataDir: mkdtempSync(join(tmpdir(), 'ptmod-sup-')),
    modules,
    getConfig: () => ({ lang: 'en', modules: { 'hide-on-close': { enabled, options: {} } } }),
    rpc: async (mod, method) => { rpcCalls.push(`${mod}.${method}`); return { ok: true }; },
    connectImpl: page.connectImpl,
    listImpl: page.listImpl,
    readPort: () => 5555
  });
  sup.start();
  try {
    assert.ok(await until(() => page.window.__ptmodPlus?.mounted().includes('hide-on-close')));
    await page.window.electronNative.close();
    assert.ok(await until(() => rpcCalls.includes('hide-on-close.hide')));

    page.reload();
    assert.ok(await until(() => page.window.__ptmodPlus?.mounted().includes('hide-on-close'), 5000), 'reinjects after reload');

    enabled = false;
    await sup.refresh();
    assert.equal(page.window.__ptmodPlus, undefined);
    assert.equal(sup.status().idle, true);
    assert.equal(sup.status().windows.length, 0);
  } finally {
    await sup.stop();
  }
  assert.equal(page.window.__ptmodPlus, undefined);
  assert.equal(page.window.document.querySelectorAll('[data-ptmod-plus]').length, 0);
});

test('second supervisor stays passive while the first holds the lock', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'ptmod-lock-'));
  const { acquireLock, releaseLock } = await import('../lib/cdp/supervisor.mjs');
  const lock = join(dataDir, 'cdp.lock');
  assert.equal(acquireLock(lock), true);
  const { writeFileSync } = await import('node:fs');
  writeFileSync(lock, String(process.ppid));
  assert.equal(acquireLock(lock), false);
  writeFileSync(lock, String(process.pid));
  releaseLock(lock);
  assert.equal(acquireLock(lock), true);
});

test('two separate sidecars race a stale lock and hand over to the waiting process', async t => {
  const { fork } = await import('node:child_process');
  const { once } = await import('node:events');
  const { fixture, put } = await import('./helpers/installation.mjs');
  const f = fixture(t);
  const lock = join(f.home, 'cdp.lock');
  put(lock, 'stale');
  const peers = [0, 1].map(() => fork(new URL('./helpers/lock-peer.mjs', import.meta.url), [lock], {
    env: f.env, execArgv: [], stdio: ['ignore', 'ignore', 'inherit', 'ipc']
  }));
  t.after(() => { for (const p of peers) if (p.connected) p.send('stop'); });
  const receive = async p => (await once(p, 'message', { signal: AbortSignal.timeout(5000) }))[0];
  const attempt = async p => { const result = receive(p); p.send('try'); return result; };
  const stop = async p => { const exit = once(p, 'exit'); p.send('stop'); assert.equal((await exit)[0], 0); };
  assert.deepEqual(await Promise.all(peers.map(receive)), ['ready', 'ready']);
  const results = await Promise.all(peers.map(attempt));
  assert.equal(results.filter(Boolean).length, 1);
  const winner = peers[results.indexOf(true)];
  const waiting = peers[results.indexOf(false)];
  assert.equal(await attempt(waiting), false);
  await stop(winner);
  assert.equal(await attempt(waiting), true);
  await stop(waiting);
});
