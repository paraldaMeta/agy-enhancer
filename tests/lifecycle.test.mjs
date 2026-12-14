import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { setTimeout as wait } from 'node:timers/promises';
import { JSDOM } from 'jsdom';
import { probeVersion } from '../adapters/dsh/dsh.mjs';
import { createSupervisor } from '../lib/cdp/supervisor.mjs';
import { createGit } from '../modules/cockpit-guard/guard.mjs';
import { runHook } from '../scripts/hook.mjs';
import { createPlusServer } from '../sidecars/plus/server.mjs';
import { createFakeCdpPage } from './helpers/fake-cdp.mjs';
import { fixture, put, read } from './helpers/installation.mjs';
import { createPageEnv } from './helpers/page-env.mjs';

test('idle CDP does no work; losing a live lock releases the runtime without touching the successor', async t => {
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  const page = createFakeCdpPage();
  const lock = join(core.dir, 'cdp.lock');
  let probe = 0;
  const options = {
    dataDir: core.dir, modules: core.modules, getConfig: core.effectiveConfig,
    connectImpl: page.connectImpl, listImpl: page.listImpl,
    readPort() { probe++; return 5555; }
  };
  const sup = createSupervisor(options);
  const other = createSupervisor(options);
  t.after(async () => { await sup.stop(); await other.stop(); page.window.close(); });
  await sup.start();
  await sup.refresh();
  assert.equal(probe, 0);
  assert.equal(existsSync(lock), false);
  core.settings.update('scroll-keeper', { enabled: true });
  put(lock, 'stale');
  await sup.refresh();
  assert.equal(page.window.__ptmodPlus?.bootId, sup.bootId);
  assert.deepEqual([...sup.status().windows[0].modules], ['scroll-keeper']);
  await other.start();
  assert.equal(other.status().owner, false);
  assert.equal(probe, 1);
  put(lock, String(process.ppid));
  await sup.refresh();
  assert.equal(page.client.closed, true);
  assert.equal(page.window.__ptmodPlus, undefined);
  assert.equal(page.window.__ptmodPlusBridge, undefined);
  assert.equal(sup.status().windows.length, 0);
  assert.equal(readFileSync(lock, 'utf8'), String(process.ppid));
  await assert.rejects(sup.primaryClient(), /no attached/);
});

test('foreign plugin controls are left intact during and after mounting', t => {
  const env = createPageEnv({ html: '<div data-agy-ext-root="another"><button>Test</button></div>' });
  t.after(() => env.close());
  const button = env.document.querySelector('button');
  const before = env.document.body.innerHTML;
  let clicks = 0, signals = 0;
  env.window.__ptmodPlus.define('test', ctx => {
    ctx.root('foreign', { parent: button });
    ctx.mark(button);
    ctx.on(env.window, 'click', () => clicks++);
    ctx.onForeignInput(() => signals++);
  });
  env.enable('test');
  button.click();
  button.dispatchEvent(new env.window.MouseEvent('pointerdown', { bubbles: true }));
  assert.equal(clicks, 0);
  assert.equal(signals, 1);
  assert.equal(env.document.body.innerHTML, before);
  env.disable('test');
  assert.equal(env.document.body.innerHTML, before);
  button.dispatchEvent(new env.window.MouseEvent('pointerdown', { bubbles: true }));
  assert.equal(signals, 1);
});

test('hook worker runs the packaged guard and cuts off synchronous subscribers at the common deadline', async t => {
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  const mod = core.modules.find(m => m.id === 'cockpit-guard');
  core.settings.update(mod.id, { enabled: true });
  assert.deepEqual(await runHook('PostToolUse', { conversationId: 'test' }, { core }), {});
  assert.equal(read(join(core.dir, 'modules', mod.id, 'state.json')).lastTool.conversationId, 'test');
  put(join(mod.dir, 'slow.mjs'), 'export default () => { const end = Date.now() + 4000; while (Date.now() < end) {} return { reason: "late" }; };');
  mod.surfaces.hook = 'slow.mjs';
  const start = Date.now();
  const result = await runHook('PreInvocation', {}, { core, deadline: start + 250 });
  assert.deepEqual(result, {});
  assert.ok(Date.now() - start < 2500);
});

test('each Git subprocess receives only the remaining budget', () => {
  let now = 100;
  const seen = [];
  const git = createGit({ deadline: 200, clock: () => now, execFn: (_, args, opts) => { seen.push(opts.timeout); } });
  git('.', ['status']);
  now += 90;
  git('.', ['status']);
  now += 10;
  assert.throws(() => git('.', ['status']), /deadline/);
  assert.deepEqual(seen, [100, 10]);
});

test('DSH timeout and empty output report explicit errors', async () => {
  const child = new EventEmitter();
  let killed = false;
  child.kill = () => { killed = true; };
  const probe = () => probeVersion({ binPath: '/fake' }, { timeoutMs: 30, spawnImpl: () => child });
  const result = await probe();
  assert.equal(result.ok, false);
  assert.match(result.error, /timed out/);
  assert.equal(killed, true);
  const empty = probe();
  child.emit('close', 0);
  assert.equal((await empty).ok, false);
});

test('all four classic panels load and HUD buttons reach the real installed routes', async t => {
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  const ids = ['dart-context', 'fast-batch', 'tokless-skills', 'cli-hud'];
  for (const id of ids) core.settings.update(id, { enabled: true });
  const side = await createPlusServer({ core, startCdp: false, token: 'test' });
  const ui = file => readFileSync(join(f.target, 'sidecars/plus/ui', file), 'utf8');
  const dom = new JSDOM(ui('index.html'), { runScripts: 'outside-only', url: 'http://localhost/?token=test' });
  t.after(async () => { dom.window.close(); await side.close(); });
  const { window } = dom;
  const calls = [];
  window.fetch = async (url, opts = {}) => {
    calls.push(url);
    const req = Object.assign(Readable.from(opts.body ? [Buffer.from(opts.body)] : []),
      { url, method: opts.method || 'GET', headers: opts.headers });
    let status, response;
    await side.handler(req, { writeHead(n) { status = n; }, end(data) { response = data; } });
    assert.equal(status, 200, url + ' ' + response);
    return { json: () => JSON.parse(response) };
  };
  window.eval(ui('app.js'));
  const { document } = window;
  const until = async check => {
    for (let n = 0; n < 150; n++) { if (check()) return; await wait(10); }
    assert.fail('Panel did not complete: ' + document.querySelector('main').textContent.slice(0, 140));
  };
  await until(() => document.querySelectorAll('nav button').length === 5);
  for (const id of ids) {
    const name = core.modules.find(m => m.id === id).name[core.lang()];
    [...document.querySelectorAll('nav button')].find(b => b.textContent === name).click();
    assert.ok(document.querySelector('script[src="/m/' + id + '/panel.js"]'));
    window.eval(readFileSync(join(f.target, 'modules', id, 'panel.js'), 'utf8'));
    assert.ok(document.querySelector('main p')?.textContent);
  }
  await until(() => document.querySelector('main pre')?.textContent.includes('"installed": false'));
  const buttons = document.querySelectorAll('main button');
  buttons[0].click();
  await until(() => document.querySelector('main pre').textContent.includes('"installed": true'));
  const child = spawnSync(process.execPath, ['vendors/agy-hud/dist/agy-hud.js'], {
    cwd: f.target, env: f.env, input: '{}', encoding: 'utf8', timeout: 5000
  });
  assert.equal(child.status, 0, child.stderr);
  assert.ok(child.stdout.trim().length > 0);
  buttons[1].click();
  await until(() => document.querySelector('main pre').textContent.includes('"installed": false'));
  assert.ok(calls.includes('/api/m/cli-hud/install') && calls.includes('/api/m/cli-hud/uninstall'));
  assert.equal(read(f.cli).statusLine, undefined);
});
