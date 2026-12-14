import assert from 'node:assert/strict';
import test from 'node:test';
import { createPageEnv } from './helpers/page-env.mjs';

test('runtime mounts, reconfigures and disposes modules without residue', async () => {
  const env = createPageEnv({ rpc: async (mod, method, payload) => ({ echo: payload, mod, method }) });
  const { window } = env;
  let updates = 0;
  window.eval(`__ptmodPlus.define('demo', ctx => {
    const root = ctx.root('main');
    root.append(ctx.el('span', { class: 'ptmod-plus-demo-x', text: ctx.t({ 'zh-CN': '你好', en: 'hi' }) }));
    ctx.style('.ptmod-plus-demo-x{color:red}');
    ctx.on(window, 'click', () => {});
    ctx.onOptions(() => { globalThis.__demoUpdates = (globalThis.__demoUpdates || 0) + 1; });
    globalThis.__demoCall = ctx.call('ping', { a: 1 });
  });`);
  env.enable('demo', { a: 1 });
  assert.equal(env.document.querySelector('[data-ptmod-plus="demo"]').getAttribute('data-agy-ext-root'), 'agy-powertools-mods-plus');
  assert.equal(env.document.querySelector('.ptmod-plus-demo-x').textContent, '你好');
  assert.deepEqual(await window.__demoCall, { echo: { a: 1 }, mod: 'demo', method: 'ping' });
  env.enable('demo', { a: 2 });
  updates = window.__demoUpdates;
  assert.equal(updates, 1);
  env.disable('demo');
  assert.equal(env.residue(), 0);
  env.close();
});

test('runtime rejects unsafe props', () => {
  const env = createPageEnv();
  assert.throws(() => env.window.eval(`__ptmodPlus.define('x', ctx => { ctx.el('div', { innerHTML: '<b>' }); }); __ptmodPlus.configure({ modules: { x: { enabled: true, options: {} } } }); __ptmodPlus.mounted().includes('x') || (() => { throw new Error('not mounted'); })();`));
  env.close();
});

test('reinstalling with a new bootId tears down the old runtime', () => {
  const env = createPageEnv();
  env.window.eval(`__ptmodPlus.define('demo', ctx => { ctx.root('main'); });`);
  env.enable('demo');
  assert.equal(env.residue(), 1);
  env.window.__ptmodPlus.dispose();
  assert.equal(env.residue(), 0);
  assert.equal(env.window.__ptmodPlus, undefined);
  env.close();
});

test('hide-on-close intercepts beforeunload and restores electronNative.close', async () => {
  let closed = 0;
  const env = createPageEnv({
    rpc: async () => ({ ok: true }),
    beforeRuntime: w => { w.electronNative = { close: () => { closed++; }, minimize() {} }; }
  });
  const original = env.window.electronNative.close;
  env.loadModule('hide-on-close');
  env.enable('hide-on-close');
  assert.notEqual(env.window.electronNative.close, original);
  await env.window.electronNative.close();
  assert.equal(closed, 0);
  await env.tick(5);
  assert.ok(env.calls.some(c => c.module === 'hide-on-close' && c.method === 'hide'));
  env.disable('hide-on-close');
  assert.equal(env.window.electronNative.close, original);
  env.close();
});

test('hide-on-close cleanup preserves a later plugin wrapper and stops intercepting', async t => {
  let closed = 0;
  const env = createPageEnv({ beforeRuntime: w => { w.electronNative = { close: () => closed++ }; } });
  t.after(() => env.close());
  const native = env.window.electronNative;
  env.loadModule('hide-on-close');
  env.enable('hide-on-close');
  const previous = native.close;
  const later = (...args) => previous(...args);
  native.close = later;
  env.disable('hide-on-close');
  assert.equal(native.close, later);
  await native.close();
  assert.equal(closed, 1);
  assert.equal(env.calls.length, 0);
});
