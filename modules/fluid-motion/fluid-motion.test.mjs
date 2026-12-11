import assert from 'node:assert/strict';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';

const HTML = `<!doctype html><html><head></head><body>
<div id="root"><button id="btn">Go</button><div id="scroller"></div></div>
<div data-agy-powertools-root><button id="pt-btn">PT</button></div>
</body></html>`;

function setup({ reduced = false } = {}) {
  const anims = [];
  const env = createPageEnv({
    html: HTML,
    beforeRuntime(window) {
      window.matchMedia = q => ({ matches: reduced && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
      window.Element.prototype.animate = function (frames, opts) {
        const a = { el: this, frames, opts, cancelled: false, finished: new Promise(() => {}), cancel() { this.cancelled = true; } };
        anims.push(a);
        return a;
      };
    }
  });
  env.loadModule('fluid-motion');
  return { env, anims };
}

const fire = (env, el, type) => el.dispatchEvent(new env.window.MouseEvent(type, { bubbles: true, cancelable: true, button: 0 }));

test('fluid-motion: press, popover and scroll shadow effects mount', async () => {
  const { env, anims } = setup();
  const { document } = env;
  env.enable('fluid-motion');
  assert.deepEqual([...env.window.__ptmodPlus.mounted()], ['fluid-motion']);
  assert.ok(document.querySelector('style[data-ptmod-plus-style="fluid-motion"]'));

  const btn = document.getElementById('btn');
  fire(env, btn, 'pointerdown');
  assert.equal(anims.length, 1);
  assert.equal(anims[0].el, btn);
  assert.equal(anims[0].opts.composite, 'add');
  assert.equal(btn.getAttribute('style'), null, 'no inline style written on native button');
  fire(env, btn, 'pointerup');
  assert.equal(anims.length, 2, 'release plays the spring rebound');
  assert.ok(anims[0].cancelled, 'press-in is replaced by the rebound');

  fire(env, document.getElementById('pt-btn'), 'pointerdown');
  assert.equal(anims.length, 2, 'Powertools nodes are left alone');

  const wrap = document.createElement('div');
  wrap.setAttribute('data-radix-popper-content-wrapper', '');
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('data-side', 'top');
  wrap.append(menu);
  document.body.append(wrap);
  await env.tick(0);
  const popAnims = anims.filter(a => a.el === menu);
  assert.equal(popAnims.length, 2, 'transform + opacity animations');
  assert.equal(popAnims[0].frames[0].transformOrigin, 'bottom center');

  const scroller = document.getElementById('scroller');
  Object.defineProperty(scroller, 'clientHeight', { value: 400 });
  scroller.scrollTop = 60;
  scroller.getBoundingClientRect = () => ({ left: 10, top: 40, width: 300, height: 400, right: 310, bottom: 440 });
  scroller.dispatchEvent(new env.window.Event('scroll'));
  await env.tick(40);
  const shadow = document.querySelector('.ptmod-plus-fluid-motion-shadow');
  assert.ok(shadow, 'shadow strip created');
  assert.equal(shadow.hidden, false);
  assert.equal(shadow.style.top, '40px');
  assert.ok(Number(shadow.style.opacity) > 0);
  env.close();
});

test('fluid-motion: prefers-reduced-motion is a no-op', async () => {
  const { env, anims } = setup({ reduced: true });
  const { document } = env;
  env.enable('fluid-motion');
  fire(env, document.getElementById('btn'), 'pointerdown');
  fire(env, document.getElementById('btn'), 'pointerup');
  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  const scroller = document.getElementById('scroller');
  Object.defineProperty(scroller, 'clientHeight', { value: 400 });
  scroller.scrollTop = 60;
  scroller.dispatchEvent(new env.window.Event('scroll'));
  await env.tick(40);
  assert.equal(anims.length, 0);
  assert.equal(document.querySelector('.ptmod-plus-fluid-motion-shadow'), null);
  env.close();
});

test('fluid-motion: turning on reduced motion mid-press cancels held animations', () => {
  const anims = [];
  const mq = { matches: false, media: '', listeners: new Set(), addEventListener(_t, fn) { this.listeners.add(fn); }, removeEventListener(_t, fn) { this.listeners.delete(fn); } };
  const env = createPageEnv({
    html: HTML,
    beforeRuntime(window) {
      window.matchMedia = () => mq;
      window.Element.prototype.animate = function (frames, opts) {
        const a = { el: this, frames, opts, cancelled: false, finished: new Promise(() => {}), cancel() { this.cancelled = true; } };
        anims.push(a);
        return a;
      };
    }
  });
  env.loadModule('fluid-motion');
  env.enable('fluid-motion');
  const btn = env.document.getElementById('btn');
  fire(env, btn, 'pointerdown');
  assert.equal(anims.length, 1);
  mq.matches = true;
  for (const fn of mq.listeners) fn({ matches: true });
  assert.ok(anims[0].cancelled, 'held press released immediately');
  fire(env, btn, 'pointerup');
  assert.equal(anims.length, 1, 'no rebound once motion is reduced');
  env.disable('fluid-motion');
  assert.equal(mq.listeners.size, 0, 'media listener removed on dispose');
  env.close();
});

test('fluid-motion: dispose leaves zero residue and cancels held animations', async () => {
  const { env, anims } = setup();
  const { document } = env;
  env.enable('fluid-motion', { intensity: 2 });
  const btn = document.getElementById('btn');
  const before = btn.getAttribute('style');
  fire(env, btn, 'pointerdown');
  const held = anims[0];
  assert.equal(held.opts.fill, 'forwards');
  env.disable('fluid-motion');
  assert.equal(env.residue(), 0);
  assert.ok(held.cancelled, 'forwards-filled press animation cancelled');
  assert.equal(btn.getAttribute('style'), before);
  assert.equal(btn.className, '');
  fire(env, btn, 'pointerdown');
  assert.equal(anims.length, 1, 'listeners removed');
  env.close();
});
