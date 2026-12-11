import assert from 'node:assert/strict';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';

const HTML = `<!doctype html><html><head></head><body>
<div id="root"><main class="agy-home"><div data-testid="home-greeting">Hi</div><div id="composer"></div></main></div>
</body></html>`;

function setup({ reduced = false } = {}) {
  const stats = { raf: 0, getContext: 0 };
  const env = createPageEnv({
    html: HTML,
    beforeRuntime(window) {
      window.matchMedia = q => ({ matches: reduced && /reduce/.test(q), media: q, addEventListener() {}, removeEventListener() {} });
      window.HTMLCanvasElement.prototype.getContext = () => { stats.getContext++; return null; };
      const raf = window.requestAnimationFrame.bind(window);
      window.requestAnimationFrame = fn => { stats.raf++; return raf(fn); };
    }
  });
  const home = env.document.querySelector('.agy-home');
  Object.defineProperty(home, 'clientWidth', { configurable: true, value: 700 });
  Object.defineProperty(home, 'clientHeight', { configurable: true, value: 300 });
  env.loadModule('home-ripple');
  return { env, stats, home };
}

const press = (env, el) => el.dispatchEvent(new env.window.MouseEvent('pointerdown', { bubbles: true, button: 0, clientX: 50, clientY: 50 }));

test('home-ripple: mounts behind the home view and animates on click', async () => {
  const { env, stats, home } = setup();
  try {
    env.enable('home-ripple', { opacity: 0.5 });
    const host = home.firstElementChild;
    assert.ok(host.matches('[data-ptmod-plus="home-ripple"]'), 'host inserted as first child of .agy-home');
    assert.equal(host.style.opacity, '0.5');
    assert.equal(host.getAttribute('aria-hidden'), 'true');
    assert.ok(host.querySelector('canvas.ptmod-plus-home-ripple-canvas'));
    assert.ok(home.classList.contains('ptmod-plus-home-ripple-anchor'));
    assert.ok(stats.getContext > 0, 'renderer tried even though jsdom has no canvas');
    assert.ok(stats.raf >= 1, 'first frame requested');
    await env.tick(40);
    const before = stats.raf;
    press(env, env.document.getElementById('composer'));
    assert.ok(stats.raf > before, 'click wakes the animation loop');

    home.remove();
    const conv = env.document.createElement('div');
    conv.setAttribute('data-testid', 'conversation-view');
    env.document.getElementById('root').append(conv);
    env.window.dispatchEvent(new env.window.Event('resize'));
    assert.equal(env.document.querySelector('[data-ptmod-plus="home-ripple"]'), null, 'unmounted outside the home view');
  } finally {
    env.close();
  }
});

test('home-ripple: prefers-reduced-motion draws no animation loop', async () => {
  const { env, stats, home } = setup({ reduced: true });
  try {
    env.enable('home-ripple');
    assert.ok(home.querySelector('[data-ptmod-plus="home-ripple"]'));
    press(env, env.document.getElementById('composer'));
    await env.tick(40);
    assert.equal(stats.raf, 0, 'no requestAnimationFrame under reduced motion');
  } finally {
    env.close();
  }
});

test('home-ripple: dispose leaves zero residue', async () => {
  const { env, stats, home } = setup();
  try {
    env.enable('home-ripple');
    await env.tick(20);
    env.disable('home-ripple');
    assert.equal(env.residue(), 0);
    assert.equal(home.getAttribute('class'), 'agy-home');
    const after = stats.raf;
    press(env, env.document.getElementById('composer'));
    await env.tick(40);
    assert.equal(stats.raf, after, 'no loop after dispose');
  } finally {
    env.close();
  }
});
