import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi from './api.mjs';

const HTML = `<!doctype html><html><head></head><body><div id="root"><div data-testid="agent-input-box"><textarea id="draft"></textarea></div></div></body></html>`;
const P = 'ptmod-plus-clawd-pet';

function setup({ reduced = false, stored = null } = {}) {
  const anims = [];
  const stats = { raf: 0 };
  const saves = [];
  const env = createPageEnv({
    html: HTML,
    rpc: async (mod, method, payload) => {
      if (mod !== 'clawd-pet') return null;
      if (method === 'load') return stored;
      if (method === 'save') saves.push(payload);
      return { ok: true };
    },
    beforeRuntime(window) {
      window.matchMedia = q => ({ matches: reduced && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
      window.HTMLCanvasElement.prototype.getContext = () => null;
      window.Element.prototype.animate = function (frames, opts) {
        const a = { el: this, frames, opts, cancelled: false, finished: new Promise(() => {}), cancel() { this.cancelled = true; } };
        anims.push(a);
        return a;
      };
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = fn => { stats.raf++; return raf(fn); };
    }
  });
  env.loadModule('clawd-pet');
  return { env, anims, stats, saves };
}

const ptr = (env, el, type, x = 0, y = 0, extra = {}) =>
  el.dispatchEvent(new env.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...extra }));
const q = (env, sel) => env.document.querySelector(sel);

test('clawd-pet: mounts, restores position, reacts to pokes, drags, menu and agent activity', async () => {
  const { env, anims, stats, saves } = setup({ stored: { pos: { right: 100, bottom: 200 }, profile: { affinity: 3, unlocked: ['duck-buddy'] } } });
  try {
    env.enable('clawd-pet', { accessory: 'auto' }, 'en');
    const root = q(env, '[data-ptmod-plus="clawd-pet"]');
    assert.ok(root && root.parentElement === env.document.body);
    const crab = q(env, `.${P}-crab`);
    assert.equal(crab.getAttribute('data-animation'), 'idle');
    assert.ok(crab.hasAttribute('data-ready'));
    assert.ok(crab.style.getPropertyValue(`--${P}-sheet`).startsWith('url("data:image/png;base64,'));
    assert.ok(anims.some(a => a.el.classList.contains(`${P}-strip`)), 'sprite animated via WAAPI on own node');
    await env.tick(10);
    assert.equal(root.style.right, '100px');
    assert.equal(root.style.bottom, '200px');
    assert.equal(q(env, `.${P}-acc`).hidden, false, 'unlocked accessory restored');

    const hit = q(env, `.${P}-hit`);
    assert.equal(hit.getAttribute('aria-label').startsWith('Clawd'), true);
    ptr(env, hit, 'pointerdown', 5, 5);
    ptr(env, hit, 'pointerup', 5, 5);
    assert.match(crab.getAttribute('data-animation'), /^poke-(left|right)$/);

    ptr(env, hit, 'pointerdown', 10, 10);
    ptr(env, hit, 'pointermove', -50, -30);
    assert.equal(crab.getAttribute('data-animation'), 'drag');
    assert.equal(root.style.right, '160px');
    assert.equal(root.style.bottom, '240px');
    ptr(env, hit, 'pointerup', -50, -30);
    await env.tick(700);
    assert.deepEqual({ ...saves.at(-1).pos }, { right: 160, bottom: 240 });

    hit.dispatchEvent(new env.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    const menu = q(env, `.${P}-menu`);
    assert.equal(menu.hidden, false);
    menu.querySelector('[data-act="game"]').click();
    assert.equal(q(env, `.${P}-game`).hidden, false);
    assert.ok(stats.raf > 0, 'mini game loop running');
    env.document.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.equal(q(env, `.${P}-game`).hidden, true);

    const stop = env.document.createElement('button');
    stop.setAttribute('data-testid', 'stop-button');
    q(env, '[data-testid="agent-input-box"]').append(stop);
    env.document.dispatchEvent(new env.window.Event('visibilitychange'));
    await env.tick(1100);
    env.document.dispatchEvent(new env.window.Event('visibilitychange'));
    assert.equal(crab.getAttribute('data-animation'), 'typing');
    stop.remove();
    env.document.dispatchEvent(new env.window.Event('visibilitychange'));
    await env.tick(1100);
    env.document.dispatchEvent(new env.window.Event('visibilitychange'));
    assert.equal(crab.getAttribute('data-animation'), 'happy', 'celebrates when the run finishes');
  } finally {
    env.close();
  }
});

test('clawd-pet: hidden when the window is narrower than minWindowWidth', () => {
  const { env } = setup();
  try {
    env.enable('clawd-pet', { minWindowWidth: 5000 });
    assert.equal(q(env, '[data-ptmod-plus="clawd-pet"]').hidden, true);
  } finally {
    env.close();
  }
});

test('clawd-pet: prefers-reduced-motion shows still frames without animations or particles', async () => {
  const { env, anims, stats } = setup({ reduced: true });
  try {
    env.enable('clawd-pet');
    const strip = q(env, `.${P}-strip`);
    assert.match(strip.style.transform, /^translate\(/);
    const hit = q(env, `.${P}-hit`);
    for (let i = 0; i < 4; i++) {
      ptr(env, hit, 'pointerdown', 5, 5);
      ptr(env, hit, 'pointerup', 5, 5);
    }
    await env.tick(30);
    assert.equal(anims.length, 0, 'no Web Animations under reduced motion');
    assert.equal(stats.raf, 0, 'no animation frames under reduced motion');
    assert.equal(env.document.querySelectorAll(`.${P}-particle`).length, 0);
  } finally {
    env.close();
  }
});

test('clawd-pet: dispose leaves zero residue and stops loops', async () => {
  const { env, anims, stats, saves } = setup();
  try {
    env.enable('clawd-pet');
    const hit = q(env, `.${P}-hit`);
    hit.dispatchEvent(new env.window.MouseEvent('contextmenu', { bubbles: true, cancelable: true }));
    q(env, `.${P}-menu [data-act="game"]`).click();
    ptr(env, hit, 'pointerdown', 10, 10);
    ptr(env, hit, 'pointermove', 40, 40);
    ptr(env, hit, 'pointerup', 40, 40);
    env.disable('clawd-pet');
    assert.equal(env.residue(), 0);
    assert.ok(anims.at(-1).cancelled, 'current sprite animation cancelled');
    await env.tick(5);
    assert.equal(saves.length, 1, 'pending position save flushed on dispose');
    const raf = stats.raf;
    await env.tick(60);
    assert.equal(stats.raf, raf, 'game loop stopped');
    env.document.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  } finally {
    env.close();
  }
});

test('clawd-pet api: save/load round-trips sanitized state in dataDir', async () => {
  const dataDir = mkdtempSync(join(tmpdir(), 'clawd-pet-'));
  try {
    const api = createApi({ dataDir });
    assert.deepEqual(await api.rpc.load(), { pos: null, profile: null });
    await api.rpc.save({ pos: { right: 12.4, bottom: -5 }, profile: { affinity: 7, unlocked: ['duck-buddy', 'BAD id', 3], highScoreBugCatcher: 4 } });
    await api.rpc.save({ pos: { right: 'x' } });
    const out = await api.rpc.load();
    assert.deepEqual(out.pos, { right: 12, bottom: 0 });
    assert.equal(out.profile.affinity, 7);
    assert.deepEqual(out.profile.unlocked, ['duck-buddy']);
    assert.ok(JSON.parse(readFileSync(join(dataDir, 'state.json'), 'utf8')).profile);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
