import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi from './api.mjs';
import tools from './mcp.mjs';

const HTML = `<!doctype html><html><head></head><body>
<div class="surface-composer-card">
  <div data-agy-powertools-root="composer-git"></div>
  <div data-testid="agent-input-box">
    <div contenteditable="true" data-lexical-editor="true" id="ed">Hello world</div>
    <div class="agy-composer-footer"><div><div><button data-testid="permissions-selector-trigger" id="mode">Mode</button></div></div>
      <div><button data-testid="model-selector-trigger">Model</button><span data-agy-powertools-root="ring"></span></div></div>
  </div>
</div>
<div data-agy-powertools-root="side"><div data-testid="agent-input-box"><div contenteditable="true" data-lexical-editor="true"></div><button data-testid="permissions-selector-trigger"></button></div></div>
</body></html>`;

// Minimal stand-in for Lexical: a single text node whose content is the draft.
function fakeLexical(el, initial, caretOffset) {
  const text = { key: '2', value: initial, getTextContentSize: () => text.value.length, select: (a, b) => ({ insertRawText: s => { text.value = text.value.slice(0, a) + s + text.value.slice(b); el.textContent = text.value; } }) };
  const root = { selectEnd: () => text.select(text.value.length, text.value.length) };
  const nodes = new Map([['root', root], ['2', text]]);
  const state = { _nodeMap: nodes, _selection: { anchor: { key: '2', offset: caretOffset }, focus: { key: '2', offset: caretOffset }, isBackward: () => false }, read: fn => fn() };
  const updates = [];
  el.__lexicalEditor = { isEditable: () => true, getEditorState: () => state, update: (fn, opts) => { updates.push(opts); fn(); } };
  return { text, state, updates };
}

function setup(initialItems = [{ id: 'p1', text: 'Review this diff' }]) {
  let items = [...initialItems];
  const calls = [];
  const env = createPageEnv({
    html: HTML,
    rpc: async (mod, method, payload) => {
      calls.push([method, payload]);
      if (method === 'list') return { items };
      if (method === 'add') { items = [...items, { id: `p${items.length + 1}`, text: payload.text }]; return { items }; }
      if (method === 'edit') { if (items.find(i => i.id === payload.id)?.text !== payload.previous) throw new Error('Prompt changed'); items = items.map(i => i.id === payload.id ? { ...i, text: payload.text } : i); return { items }; }
      if (method === 'delete') { items = items.filter(i => i.id !== payload.id); return { items }; }
      return null;
    }
  });
  env.loadModule('prompt-library');
  return { env, calls };
}

const click = (env, el) => {
  el.dispatchEvent(new env.window.MouseEvent('mousedown', { bubbles: true, cancelable: true }));
  el.click();
};

test('prompt-library: bulb sits before the permissions trigger, away from Powertools roots', async () => {
  const { env } = setup();
  env.enable('prompt-library', {}, 'en');
  await env.tick(5);
  const doc = env.document;
  const bulbs = doc.querySelectorAll('.ptmod-plus-prompt-library-bulb');
  assert.equal(bulbs.length, 1, 'not added to composers inside Powertools roots');
  assert.equal(bulbs[0].nextElementSibling, doc.getElementById('mode'));
  assert.equal(bulbs[0].closest('[data-agy-powertools-root]'), null);
  assert.equal(doc.querySelector('[data-agy-powertools-root="ring"]').previousElementSibling.dataset.testid, 'model-selector-trigger', 'ring neighbourhood untouched');
  assert.equal(bulbs[0].getAttribute('aria-label'), 'Saved prompts');
  env.disable('prompt-library');
  assert.equal(env.residue(), 0);
  env.close();
});

test('prompt-library: inserts at the remembered caret and keeps the draft', async () => {
  const { env } = setup();
  env.enable('prompt-library', {}, 'zh-CN');
  await env.tick(5);
  const doc = env.document;
  const ed = doc.getElementById('ed');
  const lex = fakeLexical(ed, 'Hello world', 5);
  const bulb = doc.querySelector('.ptmod-plus-prompt-library-bulb');
  click(env, bulb);
  await env.tick(5);
  const panel = doc.querySelector('.ptmod-plus-prompt-library-panel');
  assert.equal(panel.hidden, false);
  assert.equal(bulb.getAttribute('aria-expanded'), 'true');
  const entry = panel.querySelector('.ptmod-plus-prompt-library-entry');
  assert.equal(entry.textContent, 'Review this diff');
  lex.state._selection = null; // focus moved into the panel; the stored caret must be used
  entry.click();
  assert.equal(lex.text.value, 'HelloReview this diff world');
  assert.equal(JSON.stringify(lex.updates[0]), JSON.stringify({ tag: 'history-push', discrete: true }));
  assert.equal(panel.hidden, true);
  assert.equal(bulb.getAttribute('aria-expanded'), 'false');
  env.disable('prompt-library');
  assert.equal(env.residue(), 0);
  env.close();
});

test('prompt-library: add, edit and delete go through rpc; Escape closes', async () => {
  const { env, calls } = setup([]);
  env.enable('prompt-library', {}, 'en');
  await env.tick(5);
  const doc = env.document;
  fakeLexical(doc.getElementById('ed'), '', 0);
  const bulb = doc.querySelector('.ptmod-plus-prompt-library-bulb');
  click(env, bulb);
  await env.tick(5);
  const panel = doc.querySelector('.ptmod-plus-prompt-library-panel');
  assert.match(panel.textContent, /No saved prompts yet/);

  panel.querySelector('.ptmod-plus-prompt-library-add').click();
  const field = panel.querySelector('textarea');
  const save = panel.querySelector('.ptmod-plus-prompt-library-primary');
  assert.equal(save.disabled, true);
  field.value = 'Write tests first';
  field.dispatchEvent(new env.window.Event('input'));
  assert.equal(save.disabled, false);
  save.click();
  await env.tick(5);
  assert.deepEqual(calls.find(c => c[0] === 'add')[1].text, 'Write tests first');
  assert.equal(panel.querySelectorAll('.ptmod-plus-prompt-library-entry').length, 1);

  panel.querySelector('.ptmod-plus-prompt-library-icon[aria-label="Edit"]').click();
  const f2 = panel.querySelector('textarea');
  assert.equal(f2.value, 'Write tests first');
  f2.value = 'Write tests first, then code';
  f2.dispatchEvent(new env.window.Event('input'));
  panel.querySelector('.ptmod-plus-prompt-library-primary').click();
  await env.tick(5);
  assert.deepEqual(calls.find(c => c[0] === 'edit')[1], { id: 'p1', previous: 'Write tests first', text: 'Write tests first, then code' });

  panel.querySelector('.ptmod-plus-prompt-library-icon[aria-label="Delete"]').click();
  assert.match(panel.textContent, /Delete this prompt\?/);
  panel.querySelector('.ptmod-plus-prompt-library-primary').click();
  await env.tick(5);
  assert.equal(calls.find(c => c[0] === 'delete')[1].id, 'p1');
  assert.match(panel.textContent, /No saved prompts yet/);

  let leaked = 0;
  env.window.addEventListener('keydown', () => leaked++);
  panel.dispatchEvent(new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(panel.hidden, true);
  assert.equal(leaked, 0, 'panel keys do not reach host shortcuts');
  env.disable('prompt-library');
  assert.equal(env.residue(), 0);
  env.close();
});

test('prompt-library: re-attaches when the composer re-renders', async () => {
  const { env } = setup();
  env.enable('prompt-library', {}, 'en');
  await env.tick(5);
  const doc = env.document;
  const box = doc.querySelector('.surface-composer-card [data-testid="agent-input-box"]');
  const fresh = box.cloneNode(true);
  fresh.querySelectorAll('[data-ptmod-plus]').forEach(n => n.remove());
  box.replaceWith(fresh);
  await env.tick(5);
  assert.equal(doc.querySelectorAll('.ptmod-plus-prompt-library-bulb').length, 1);
  assert.ok(fresh.querySelector('.ptmod-plus-prompt-library-bulb'));
  env.disable('prompt-library');
  assert.equal(env.residue(), 0);
  env.close();
});

test('prompt-library api + mcp: persist prompts.json and reject stale edits', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-prompts-'));
  try {
    const events = [];
    const api = createApi({ dataDir: dir, emit: n => events.push(n) });
    assert.deepEqual(await api.rpc.list(), { items: [] });
    const { items } = await api.rpc.add({ text: 'one' });
    assert.equal(items.length, 1);
    await assert.rejects(api.rpc.add({ text: '   ' }), /Empty/);
    await assert.rejects(api.rpc.edit({ id: items[0].id, previous: 'stale', text: 'two' }), /changed/);
    await api.rpc.edit({ id: items[0].id, previous: 'one', text: 'two' });
    const [list, add] = tools({ dataDir: dir });
    assert.equal(list.name, 'list');
    assert.equal(add.name, 'add');
    const added = await add.handler({ text: 'from mcp' });
    assert.equal(added.total, 2);
    assert.deepEqual((await list.handler({ query: 'MCP' })).items.map(i => i.text), ['from mcp']);
    const disk = JSON.parse(readFileSync(join(dir, 'prompts.json'), 'utf8'));
    assert.deepEqual(disk.map(i => i.text), ['two', 'from mcp']);
    await api.rpc.delete({ id: disk[0].id, previous: 'two' });
    assert.deepEqual((await api.rpc.list()).items.map(i => i.text), ['from mcp']);
    assert.deepEqual(events, ['changed', 'changed', 'changed']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
