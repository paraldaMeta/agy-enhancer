import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi, { createStore, MAX_RECORDS, sanitizeRecord } from './api.mjs';

const A = 'aaaaaaaa-0000-4000-8000-000000000001';
const B = 'bbbbbbbb-0000-4000-8000-000000000002';
const STEP_H = 100;
const VIEW_H = 300;
const VP_TOP = 50;

// Minimal layout model: steps stack at STEP_H each inside a VIEW_H viewport.
function installLayout(window) {
  const proto = window.Element.prototype;
  const original = proto.getBoundingClientRect;
  proto.getBoundingClientRect = function () {
    const vp = this.closest?.('[data-testid="autoscroll-viewport"]');
    if (vp && vp === this) return { top: VP_TOP, bottom: VP_TOP + VIEW_H, height: VIEW_H, left: 0, right: 500, width: 500 };
    if (vp && this.hasAttribute('data-step-index')) {
      const steps = [...vp.querySelectorAll('[data-step-index]')];
      const i = steps.indexOf(this);
      const top = VP_TOP + i * STEP_H - vp.scrollTop;
      return { top, bottom: top + STEP_H, height: STEP_H, left: 0, right: 500, width: 500 };
    }
    return original.call(this);
  };
}

function makeViewport(window) {
  const vp = window.document.createElement('div');
  vp.setAttribute('data-testid', 'autoscroll-viewport');
  let top = 0;
  const count = () => vp.querySelectorAll('[data-step-index]').length;
  Object.defineProperty(vp, 'scrollHeight', { get: () => Math.max(VIEW_H, count() * STEP_H), configurable: true });
  Object.defineProperty(vp, 'clientHeight', { get: () => VIEW_H, configurable: true });
  Object.defineProperty(vp, 'scrollTop', {
    configurable: true,
    get: () => top,
    set: v => {
      const next = Math.max(0, Math.min(vp.scrollHeight - VIEW_H, Number(v) || 0));
      if (next === top) return;
      top = next;
      window.setTimeout(() => vp.dispatchEvent(new window.Event('scroll')), 0);
    }
  });
  return vp;
}

function addSteps(window, vp, from, to, { prepend = false } = {}) {
  const frag = window.document.createDocumentFragment();
  for (let i = from; i <= to; i++) {
    const s = window.document.createElement('div');
    s.setAttribute('data-step-index', String(i));
    s.textContent = `step ${i}`;
    frag.append(s);
  }
  if (prepend) vp.prepend(frag);
  else vp.append(frag);
}

function mountConversation(env, cid, { from = 0, to = 19, parent } = {}) {
  const { window, document } = env;
  const panel = document.createElement('div');
  panel.setAttribute('data-testid', 'conversation-view');
  panel.setAttribute('data-cascade-id', cid);
  const host = document.createElement('div');
  host.setAttribute('data-autoscroll-overlay-host', '');
  const vp = makeViewport(window);
  addSteps(window, vp, from, to);
  host.append(vp);
  panel.append(host);
  (parent || document.getElementById('main')).append(panel);
  vp.scrollTop = 1e9;
  return { panel, vp };
}

function setup({ records = [], options = {} } = {}) {
  const saved = [];
  const env = createPageEnv({
    html: '<!doctype html><html><head></head><body><div id="root"><nav id="sidebar"></nav><div id="main"></div><div data-agy-powertools-root="turn-nav"><button id="pt-jump">jump</button></div></div></body></html>',
    beforeRuntime: installLayout,
    rpc: async (mod, method, payload) => {
      if (mod !== 'scroll-keeper') return null;
      if (method === 'load') return { records };
      if (method === 'save') saved.push(...payload.items);
      return { saved: payload?.items?.length || 0 };
    }
  });
  env.loadModule('scroll-keeper');
  env.enable('scroll-keeper', { restoreWindowMs: 600, ...options });
  return { env, saved };
}

const wheel = (env, el) => el.dispatchEvent(new env.window.WheelEvent('wheel', { bubbles: true, deltaY: -40 }));
const userScroll = async (env, vp, top) => {
  wheel(env, vp);
  vp.scrollTop = top;
  await env.tick(5);
};
const anchorTop = (vp, idx) => vp.querySelector(`[data-step-index="${idx}"]`).getBoundingClientRect().top - VP_TOP;
const nativeBottom = vp => { vp.scrollTop = 1e9; };

test('scroll-keeper: records the reading anchor and restores it when switching back', async () => {
  const { env, saved } = setup();
  const a = mountConversation(env, A);
  await env.tick(40);
  await userScroll(env, a.vp, 750);
  await env.tick(300);
  const rec = saved.findLast(r => r.cid === A);
  assert.ok(rec, 'position saved through the api');
  assert.equal(rec.atBottom, false);
  assert.equal(rec.anchor, 7);
  assert.equal(rec.offset, -50);

  a.panel.remove();
  const b = mountConversation(env, B, { to: 9 });
  await env.tick(40);
  assert.equal(b.vp.scrollTop, 700, 'conversation without a record stays at the native bottom');

  b.panel.remove();
  const a2 = mountConversation(env, A);
  assert.equal(a2.vp.scrollTop, 1700, 'native mount snaps to bottom first');
  await env.tick(40);
  assert.equal(a2.vp.scrollTop, 750, 'restored to the same message and offset');

  nativeBottom(a2.vp);
  await env.tick(40);
  assert.equal(a2.vp.scrollTop, 750, 'native stick-to-bottom suppressed during the restore window');

  await env.tick(700);
  a2.vp.scrollTop = 400;
  await env.tick(300);
  assert.equal(saved.findLast(r => r.cid === A).anchor, 7, 'unattributed mid-page jumps are not recorded as reading positions');
  nativeBottom(a2.vp);
  await env.tick(40);
  assert.equal(a2.vp.scrollTop, 1700, 'after the window native behaviour is untouched');

  env.disable('scroll-keeper');
  assert.equal(env.residue(), 0);
  env.close();
});

test('scroll-keeper: user wheel yields immediately and at-bottom conversations are left alone', async () => {
  const records = [
    { cid: A, atBottom: false, scrollTop: 750, scrollHeight: 2000, clientHeight: 300, ratio: 0.44, anchor: 7, offset: -50, t: 1 },
    { cid: B, atBottom: true, scrollTop: 700, scrollHeight: 1000, clientHeight: 300, ratio: 1, anchor: null, offset: 0, t: 2 }
  ];
  const { env } = setup({ records });
  await env.tick(20);

  const b = mountConversation(env, B, { to: 9 });
  await env.tick(60);
  assert.equal(b.vp.scrollTop, 700, 'at-bottom record: native follow keeps control');
  b.panel.remove();

  const a = mountConversation(env, A);
  wheel(env, a.panel);
  await env.tick(60);
  assert.equal(a.vp.scrollTop, 1700, 'input during the bind frame cancels the restore');
  a.panel.remove();

  const a2 = mountConversation(env, A);
  await env.tick(40);
  assert.equal(a2.vp.scrollTop, 750);
  await userScroll(env, a2.vp, 200);
  await env.tick(80);
  assert.equal(a2.vp.scrollTop, 200, 'user scroll wins, no fighting');

  wheel(env, env.document.getElementById('sidebar'));
  env.disable('scroll-keeper');
  env.close();
});

test('scroll-keeper: pages native history until the saved anchor is rendered', async () => {
  const records = [{ cid: A, atBottom: false, scrollTop: 300, scrollHeight: 4000, clientHeight: 300, ratio: 0.08, anchor: 3, offset: 20, t: 1 }];
  const { env } = setup({ records, options: { restoreWindowMs: 800 } });
  await env.tick(20);
  const a = mountConversation(env, A, { from: 20, to: 39 });
  let pages = 0;
  a.vp.addEventListener('scroll', () => {
    if (a.vp.scrollTop !== 0) return;
    const first = Number(a.vp.querySelector('[data-step-index]').getAttribute('data-step-index'));
    if (first === 0) return;
    pages++;
    env.window.setTimeout(() => {
      const from = Math.max(0, first - 10);
      addSteps(env.window, a.vp, from, first - 1, { prepend: true });
      a.vp.scrollTop = (first - from) * STEP_H;
    }, 30);
  });
  await env.tick(1800);
  assert.equal(pages, 2, 'two history pages loaded (20→10→0)');
  assert.equal(anchorTop(a.vp, 3), 20, 'anchor 3 back at its saved offset');
  env.disable('scroll-keeper');
  env.close();
});

test('scroll-keeper: paging is bounded and falls back to ratio when history never arrives', async () => {
  const records = [{ cid: A, atBottom: false, scrollTop: 300, scrollHeight: 4000, clientHeight: 300, ratio: 0.5, anchor: 3, offset: 0, t: 1 }];
  const { env } = setup({ records, options: { maxPageSteps: 2 } });
  await env.tick(20);
  const a = mountConversation(env, A, { from: 20, to: 39 });
  await env.tick(2000);
  assert.equal(a.vp.scrollTop, 850, 'ratio fallback after giving up');
  env.disable('scroll-keeper');
  env.close();
});

test('scroll-keeper: split panes restore independently and Powertools jumps are respected', async () => {
  const records = [
    { cid: A, atBottom: false, scrollTop: 750, scrollHeight: 2000, clientHeight: 300, ratio: 0.44, anchor: 7, offset: -50, t: 1 },
    { cid: B, atBottom: false, scrollTop: 300, scrollHeight: 2000, clientHeight: 300, ratio: 0.18, anchor: 3, offset: 0, t: 2 }
  ];
  const { env, saved } = setup({ records });
  await env.tick(20);
  const a = mountConversation(env, A);
  const b = mountConversation(env, B);
  await env.tick(40);
  assert.equal(a.vp.scrollTop, 750);
  assert.equal(b.vp.scrollTop, 300);

  await userScroll(env, b.vp, 1000);
  await env.tick(300);
  assert.equal(a.vp.scrollTop, 750, 'input in pane B does not touch pane A');
  assert.equal(saved.findLast(r => r.cid === B).anchor, 10);
  assert.equal(saved.filter(r => r.cid === A).length, 0);

  a.panel.remove();
  const a2 = mountConversation(env, A);
  await env.tick(30);
  assert.equal(a2.vp.scrollTop, 750);
  env.document.getElementById('pt-jump').dispatchEvent(new env.window.MouseEvent('pointerdown', { bubbles: true }));
  a2.vp.scrollTop = 100;
  await env.tick(100);
  assert.equal(a2.vp.scrollTop, 100, 'Powertools jump-to-turn is not overridden');
  env.disable('scroll-keeper');
  assert.equal(env.residue(), 0);
  env.close();
});

test('scroll-keeper api: validates, keeps the newest 500 and persists to dataDir', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-sk-'));
  try {
    assert.equal(sanitizeRecord({ cid: 'x', scrollTop: 1, scrollHeight: 2, clientHeight: 1 }), null, 'bad cid');
    assert.equal(sanitizeRecord({ cid: A, scrollTop: 10, scrollHeight: 5, clientHeight: 1 }), null, 'scrollTop beyond height');
    const future = sanitizeRecord({ cid: A, scrollTop: 1, scrollHeight: 5, clientHeight: 1, anchor: 2, offset: 3.456, t: Date.now() + 1e9 });
    assert.ok(future.t <= Date.now());
    assert.equal(future.offset, 3.46);

    const store = createStore(dir, { delayMs: 5 });
    const items = Array.from({ length: MAX_RECORDS + 20 }, (_, i) => ({
      cid: `conv-${String(i).padStart(6, '0')}`, atBottom: false, scrollTop: i, scrollHeight: 10000, clientHeight: 300, ratio: 0.1, anchor: i, offset: 0, t: 1000 + i
    }));
    store.put(items);
    assert.equal(store.list().length, MAX_RECORDS);
    assert.equal(store.get('conv-000000'), null, 'oldest evicted');
    assert.equal(store.put([{ ...items[MAX_RECORDS + 19], scrollTop: 1, t: 5 }]), 0, 'stale writes ignored');
    store.flush();

    const api = createApi({ dataDir: dir, log() {}, emit() {} });
    await api.start();
    const { records } = await api.rpc.load();
    assert.equal(records.length, MAX_RECORDS);
    assert.equal(records.at(-1).cid, `conv-${String(MAX_RECORDS + 19).padStart(6, '0')}`);
    await api.rpc.save({ items: [{ cid: A, atBottom: true, scrollTop: 0, scrollHeight: 300, clientHeight: 300, ratio: 1, t: Date.now() }] });
    assert.equal((await api.rpc.clear({ cid: A })).removed, 1);
    await api.stop();
    const disk = JSON.parse(readFileSync(join(dir, 'positions.json'), 'utf8'));
    assert.equal(disk.version, 1);
    assert.equal(disk.records.length, MAX_RECORDS - 1, "saving A evicted the oldest, clearing A removed it");
    assert.ok(!disk.records.some(r => r.cid === A));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
