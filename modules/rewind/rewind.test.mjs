import assert from 'node:assert/strict';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';

const CID = '11111111-2222-3333-4444-555555555555';
const HTML = `<!doctype html><html><head></head><body><div id="root">
<div data-testid="conversation-view" data-cascade-id="${CID}">
  <div class="turn"><div data-testid="user-input-step"><p>first line</p><p>second <span data-mention="1">app.ts</span></p></div><button id="u1" aria-label="Undo to this point"></button></div>
  <div class="turn"><div data-testid="user-input-step"><p>fix the bug</p></div><button id="u2" aria-label="撤回到此处"></button></div>
  <button id="revert-file">Revert file changes</button>
</div>
<div data-testid="agent-input-box"><div class="shell"><div class="surface-composer-card"><div id="ed" contenteditable="true" tabindex="0"></div></div></div></div>
<input id="search" value="">
</div></body></html>`;

function setup(options = {}) {
  const env = createPageEnv({ html: HTML, beforeRuntime(window) { window.TextEncoder = TextEncoder; } });
  env.loadModule('rewind');
  env.enable('rewind', { doubleEsc: true, undoConfirmMode: 'picker', ...options }, 'en');
  return env;
}

const key = (env, k, target) => {
  const ev = new env.window.KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true });
  (target || env.document.activeElement || env.document.body).dispatchEvent(ev);
  return ev;
};
const doubleEsc = env => {
  key(env, 'Escape');
  return key(env, 'Escape');
};
const picker = env => env.document.querySelector('.ptmod-plus-rewind-bar');
const flush = async (env, n = 4) => {
  for (let i = 0; i < n; i++) await env.tick(0);
};

function attachFiber(env, { previews } = {}) {
  const calls = { revert: [], write: [], previews: [] };
  const svc = {
    async getCascadeTrajectory({ cascadeId }) {
      assert.equal(cascadeId, CID);
      return {
        trajectory: {
          steps: [
            { step: { case: 'userInput', value: { items: [{ chunk: { case: 'text', value: 'first line\nsecond ' } }, { chunk: { case: 'item', value: { file: { uri: 'file:///w/src/app.ts' } } } }] } } },
            { step: { case: 'plannerResponse', value: {} } },
            { step: { case: 'userInput', value: { items: [{ chunk: { case: 'text', value: 'fix the bug' } }] } } }
          ]
        }
      };
    },
    async writeFile(arg) {
      calls.write.push({ uri: arg.uri, content: typeof arg.content === 'string' ? arg.content : new TextDecoder().decode(arg.content) });
    }
  };
  const stepHandler = {
    async revertToIndex(cid, idx, o) { calls.revert.push([cid, idx, o]); },
    async getRevertPreviews(cid, idx) {
      calls.previews.push(idx);
      return previews ? previews(idx) : idx === 1
        ? [{ fileUri: 'file:///w/src/a.ts?x=1', diff: { lines: [{ type: 1, text: 'a' }, { type: 2, text: 'b' }, { type: 0, text: 'c' }] } }]
        : [];
    }
  };
  const panel = env.document.querySelector('[data-testid="conversation-view"]');
  panel['__reactFiber$test'] = { dependencies: { firstContext: { memoizedValue: svc, next: { memoizedValue: { stepHandler }, next: null } } }, return: null };
  return calls;
}

test('rewind: double Esc on an empty composer opens the picker with trajectory turns and diff stats', async () => {
  const env = setup();
  const calls = attachFiber(env);
  env.document.getElementById('ed').focus();
  const second = doubleEsc(env);
  assert.ok(second.defaultPrevented, 'second Esc is consumed');
  const bar = picker(env);
  assert.ok(bar, 'picker mounted');
  assert.equal(bar.getAttribute('data-agy-ext-root'), 'agy-powertools-mods-plus');
  assert.equal(bar.nextElementSibling?.className, 'surface-composer-card', 'mounted above the composer card');
  await flush(env, 8);
  const items = bar.querySelectorAll('.ptmod-plus-rewind-item');
  assert.equal(items.length, 3, 'two turns + current');
  assert.equal(items[1].getAttribute('data-selected'), '1', 'latest turn preselected');
  assert.match(items[1].textContent, /a\.ts \+1 -1/);
  assert.deepEqual(calls.previews.sort(), [-1, 1]);

  key(env, 'Enter');
  assert.equal(bar.querySelectorAll('.ptmod-plus-rewind-opt').length, 4);
  assert.match(bar.querySelector('.ptmod-plus-rewind-impact').textContent, /\+1 -1 in a\.ts \(2 lines\)/);
  key(env, '1');
  await flush(env);
  assert.equal(picker(env), null, 'picker closes');
  assert.deepEqual(JSON.parse(JSON.stringify(calls.revert)), [[CID, 1, { conversationOnly: false }]]);
  assert.equal(env.document.getElementById('ed').textContent, 'fix the bug');

  env.disable('rewind');
  assert.equal(env.residue(), 0);
  env.close();
});

test('rewind: conversation-only restores the prompt with line breaks and @mentions', async () => {
  const env = setup();
  const calls = attachFiber(env);
  doubleEsc(env);
  await flush(env, 8);
  key(env, 'ArrowUp');
  key(env, 'Enter');
  await flush(env, 4);
  const labels = [...picker(env).querySelectorAll('.ptmod-plus-rewind-opt')].map(b => b.dataset.rewindOpt);
  assert.deepEqual(labels, ['conversation', 'nevermind'], 'code options hidden when the turn changed no code');
  key(env, '1');
  await flush(env);
  assert.deepEqual(JSON.parse(JSON.stringify(calls.revert)), [[CID, -1, { conversationOnly: true }]]);
  const ed = env.document.getElementById('ed');
  assert.equal(ed.querySelectorAll('br').length, 1, 'line break kept');
  assert.equal(ed.textContent, 'first linesecond @app.ts');
  env.disable('rewind');
  env.close();
});

test('rewind: code only writes reverted file contents and keeps the conversation', async () => {
  const env = setup();
  const calls = attachFiber(env);
  doubleEsc(env);
  await flush(env, 8);
  key(env, 'Enter');
  key(env, '3');
  await flush(env, 6);
  assert.deepEqual(calls.revert, []);
  assert.deepEqual(calls.write, [{ uri: 'file:///w/src/a.ts?x=1', content: 'a\nc' }]);
  env.disable('rewind');
  env.close();
});

test('rewind: Esc is left alone while overlays, Powertools popovers or text inputs are active', async () => {
  const env = setup();
  const { document } = env;

  const menu = document.createElement('div');
  menu.setAttribute('role', 'menu');
  document.body.append(menu);
  assert.equal(doubleEsc(env).defaultPrevented, false);
  assert.equal(picker(env), null, 'native menu open');
  menu.remove();

  const pt = document.createElement('div');
  pt.setAttribute('data-agy-powertools-root', 'quick-popover');
  document.body.append(pt);
  doubleEsc(env);
  assert.equal(picker(env), null, 'Powertools popover open');
  pt.remove();

  const search = document.getElementById('search');
  search.focus();
  doubleEsc(env);
  assert.equal(picker(env), null, 'focus in another editable');
  search.blur();

  const ed = document.getElementById('ed');
  ed.textContent = 'draft';
  ed.focus();
  doubleEsc(env);
  assert.equal(picker(env), null, 'composer has a draft');
  ed.textContent = '';

  key(env, 'Escape');
  key(env, 'a');
  key(env, 'Escape');
  assert.equal(picker(env), null, 'presses must be consecutive');
  key(env, 'a');

  doubleEsc(env);
  assert.ok(picker(env), 'opens once nothing blocks it');
  key(env, 'Escape');
  assert.equal(picker(env), null, 'Esc closes the picker');

  env.enable('rewind', { doubleEsc: false, undoConfirmMode: 'picker' }, 'en');
  doubleEsc(env);
  assert.equal(picker(env), null, 'doubleEsc off');
  env.disable('rewind');
  env.close();
});

test('rewind: native Undo click opens the picker, fallback path auto-confirms the native dialog', async () => {
  const env = setup();
  const { document } = env;
  let nativeClicks = 0;
  let revertFileClicks = 0;
  const u2 = document.getElementById('u2');
  u2.addEventListener('click', () => {
    nativeClicks++;
    const dlg = document.createElement('div');
    dlg.setAttribute('role', 'dialog');
    dlg.id = 'dlg';
    const h = document.createElement('h2');
    h.textContent = '确认撤回';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.checked = true;
    const cancel = document.createElement('button');
    cancel.textContent = '取消';
    const ok = document.createElement('button');
    ok.textContent = '确认';
    ok.addEventListener('click', () => { dlg.dataset.confirmed = '1'; });
    dlg.append(h, cb, cancel, ok);
    document.body.append(dlg);
  });
  document.getElementById('revert-file').addEventListener('click', () => revertFileClicks++);

  document.getElementById('revert-file').click();
  assert.equal(revertFileClicks, 1, '"Revert file changes" is not mistaken for Undo');
  assert.equal(picker(env), null);

  u2.click();
  assert.equal(nativeClicks, 0, 'native Undo intercepted in picker mode');
  const bar = picker(env);
  assert.ok(bar);
  assert.equal(bar.querySelector('.ptmod-plus-rewind-back'), null, 'no back button when preselected');
  assert.match(bar.querySelector('.ptmod-plus-rewind-quote-text').textContent, /fix the bug/);
  bar.querySelector('[data-rewind-opt="conversation"]').click();
  assert.equal(nativeClicks, 1, 'falls back to the native control');
  await env.tick(80);
  const dlg = document.getElementById('dlg');
  assert.equal(dlg.dataset.confirmed, '1', 'dialog confirmed automatically');
  assert.equal(dlg.querySelector('input').checked, false, 'file revert unchecked for conversation only');
  assert.equal(document.getElementById('ed').textContent, 'fix the bug');
  env.disable('rewind');
  assert.equal(env.residue(), 0);
  env.close();
});

test('rewind: auto-both mode lets the native click through and confirms with file revert', async () => {
  const env = setup({ undoConfirmMode: 'auto-both' });
  const { document } = env;
  const u1 = document.getElementById('u1');
  let clicks = 0;
  u1.addEventListener('click', () => {
    clicks++;
    const dlg = document.createElement('div');
    dlg.setAttribute('role', 'dialog');
    dlg.id = 'dlg';
    const h = document.createElement('h2');
    h.textContent = 'Confirm Undo';
    const cb = document.createElement('button');
    cb.setAttribute('role', 'checkbox');
    cb.setAttribute('aria-checked', 'false');
    cb.addEventListener('click', () => cb.setAttribute('aria-checked', 'true'));
    const ok = document.createElement('button');
    ok.textContent = 'Confirm';
    ok.addEventListener('click', () => { dlg.dataset.confirmed = '1'; });
    dlg.append(h, cb, ok);
    document.body.append(dlg);
  });
  u1.click();
  assert.equal(clicks, 1);
  assert.equal(picker(env), null);
  await env.tick(60);
  const dlg = document.getElementById('dlg');
  assert.equal(dlg.dataset.confirmed, '1');
  assert.equal(dlg.querySelector('[role="checkbox"]').getAttribute('aria-checked'), 'true');
  dlg.remove();
  env.disable('rewind');
  assert.equal(env.residue(), 0);
  env.close();
});

test('rewind: picker text follows the module language', async () => {
  const env = createPageEnv({ html: HTML });
  env.loadModule('rewind');
  env.enable('rewind', {}, 'zh-TW');
  doubleEsc(env);
  assert.match(picker(env).textContent, /選擇要回退到的訊息節點/);
  env.disable('rewind');
  env.close();
});
