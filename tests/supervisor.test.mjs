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
    assert.equal(page.window.__ptmodPlus.mounted().length, 0);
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
