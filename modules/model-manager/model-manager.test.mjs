import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi, { normalizeChord, reservedChords } from './api.mjs';
import { applyChange, createStore, emptyPrefs, validate } from './prefs.mjs';

const HTML = `<!doctype html><html><head></head><body>
<div class="surface-composer-card"><div class="footer"><span id="model-holder"><button data-testid="model-selector-trigger" aria-expanded="false"></button></span></div></div>
<div data-agy-powertools-root><span id="pt">PT</span></div>
</body></html>`;

const MODELS = [
  { base: 'Gemini 4 Neon', levels: [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']] },
  { base: 'Gemini 4 Hydrogen', levels: [['low', 'Low'], ['high', 'High']] },
  { base: 'Claude Fixture' },
  { base: 'Context Fixture', levels: [['low', 'Low'], ['high', 'High']], context: true },
  { orchestrator: true, base: 'Orchestrator', masters: [['Gemini 4 Neon', [['low', 'Low'], ['high', 'High']]], ['Gemini 4 Argon', [['low', 'Low'], ['high', 'High']]]] }
];

// A small stand-in for the native Base UI model menu: rows open effort submenus on ArrowRight.
function installFixture(window, models = MODELS) {
  const d = window.document;
  const trigger = d.querySelector('[data-testid=model-selector-trigger]');
  let selected = { base: 'Gemini 4 Neon', effort: 'high' };
  let menu = null;
  let changes = 0;
  let seq = 0;
  const subs = new Set();
  const el = (tag, attrs = {}, text) => {
    const n = d.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
    if (text) n.textContent = text;
    return n;
  };
  const levelLabel = (levels, v) => levels.find(([x]) => x === v)?.[1] || '';
  function render() {
    const label = el('span');
    label.append(d.createTextNode(selected.base));
    const m = models.find(x => x.base === selected.base);
    if (m?.orchestrator) {
      const master = m.masters.find(([n]) => n === selected.master);
      label.append(el('span', {}, ` ${selected.master} ${levelLabel(master[1], selected.effort)}`));
    } else if (m?.levels) label.append(el('span', {}, ` ${levelLabel(m.levels, selected.effort)}`));
    trigger.replaceChildren(label);
  }
  function closeSubs(except) {
    for (const s of [...subs]) if (s !== except && !s.contains(except)) { s.remove(); subs.delete(s); }
  }
  function close() {
    closeSubs();
    menu?.remove();
    menu = null;
    trigger.setAttribute('aria-expanded', 'false');
  }
  function choose(next) {
    selected = next;
    changes++;
    render();
    close();
  }
  function submenu(owner, build) {
    const sub = el('div', { role: 'menu', 'aria-labelledby': owner.id });
    build(sub);
    sub.addEventListener('keydown', ev => {
      if (ev.key !== 'ArrowLeft') return;
      sub.remove();
      subs.delete(sub);
    });
    d.body.append(sub);
    subs.add(sub);
    return sub;
  }
  function effortRows(sub, levels, testid, isChecked, onPick, context = false) {
    for (const [value, text] of levels) {
      const item = el('div', { role: context ? 'menuitem' : 'menuitemradio', 'aria-checked': String(isChecked(value)) });
      if (context) item.setAttribute('aria-haspopup', 'menu');
      const name = el('span', { 'data-testid': testid, 'data-effort': value }, text);
      item.append(name);
      item.addEventListener('click', () => onPick(value));
      sub.append(item);
    }
  }
  function open() {
    close();
    trigger.setAttribute('aria-expanded', 'true');
    menu = el('div', { role: 'menu', 'data-open': '' });
    const panel = el('div', { 'data-testid': 'model-selector-panel' });
    const holder = el('div', { class: 'list' });
    holder.append(el('div', { 'data-testid': 'model-selector-header' }, 'Models'));
    for (const m of models) {
      const row = el('div', { role: 'menuitem', id: `row-${++seq}` });
      if (m.orchestrator) {
        const label = el('span', { 'data-testid': 'model-selector-orchestrator' }, 'Orchestrator');
        row.append(label);
        row.setAttribute('aria-haspopup', 'menu');
        row.addEventListener('keydown', ev => {
          if (ev.key !== 'ArrowRight') return;
          closeSubs();
          submenu(row, sub => {
            for (const [master, levels] of m.masters) {
              const mrow = el('div', { role: 'menuitem', id: `row-${++seq}`, 'data-testid': 'orchestrator-picker-row', 'data-model-base': master });
              mrow.append(el('span', {}, el('span', {}, master)));
              mrow.addEventListener('click', () => choose({ base: 'Orchestrator', master, effort: levels[0][0] }));
              mrow.addEventListener('keydown', e2 => {
                if (e2.key !== 'ArrowRight') return;
                e2.stopPropagation();
                submenu(mrow, s2 => effortRows(s2, levels, 'orchestrator-picker-effort',
                  v => selected.base === 'Orchestrator' && selected.master === master && selected.effort === v,
                  v => choose({ base: 'Orchestrator', master, effort: v })));
              });
              sub.append(mrow);
            }
          });
        });
      } else if (m.levels) {
        const label = el('span', { 'data-testid': 'model-selector-effort-group', 'data-model-base': m.base }, m.base);
        row.append(label);
        row.setAttribute('aria-haspopup', 'menu');
        row.addEventListener('click', () => choose({ base: m.base, effort: m.levels[1]?.[0] || m.levels[0][0] }));
        row.addEventListener('keydown', ev => {
          if (ev.key !== 'ArrowRight') return;
          closeSubs();
          submenu(row, sub => effortRows(sub, m.levels, 'model-selector-effort-option',
            v => selected.base === m.base && selected.effort === v, v => choose({ base: m.base, effort: v }), m.context));
        });
      } else {
        row.append(el('span', { 'data-testid': 'model-selector-item', 'data-model-label': m.base }, m.base));
        row.addEventListener('click', () => choose({ base: m.base }));
      }
      holder.append(row);
    }
    panel.append(holder);
    menu.append(panel);
    d.body.append(menu);
  }
  trigger.addEventListener('click', () => (menu ? close() : open()));
  render();
  return {
    trigger,
    open,
    close,
    get panel() { return d.querySelector('[data-testid=model-selector-panel]'); },
    get selected() { return selected; },
    get changes() { return changes; },
    set(next) { selected = next; render(); },
    row(name) { return [...d.querySelectorAll('[data-ptmod-plus-mm-key]')].find(r => r.getAttribute('data-ptmod-plus-mm-key') === name); }
  };
}

function setup({ prefs = emptyPrefs(), reserved = [], models = MODELS, options = {} } = {}) {
  const store = { prefs: validate(prefs) };
  const updates = [];
  const env = createPageEnv({
    html: HTML,
    rpc: async (mod, method, payload) => {
      assert.equal(mod, 'model-manager');
      if (method === 'load') return { prefs: store.prefs, reserved };
      if (method === 'update') {
        updates.push(payload);
        store.prefs = applyChange(store.prefs, payload);
        return store.prefs;
      }
      throw new Error(`unexpected ${method}`);
    }
  });
  const fx = installFixture(env.window, models);
  env.loadModule('model-manager');
  env.enable('model-manager', { periodicView: true, effortSlider: true, showPrice: true, ...options }, 'en');
  return { env, fx, store, updates };
}

async function waitFor(env, read, ms = 2000) {
  const start = Date.now();
  for (;;) {
    const v = read();
    if (v) return v;
    if (Date.now() - start > ms) throw new Error('timeout waiting for condition');
    await env.tick(10);
  }
}

const q = (env, sel) => env.document.querySelector(sel);
const click = (env, node) => node.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true, cancelable: true }));

test('model-manager: star, hide and order decorate native rows and persist', async () => {
  const { env, fx, store, updates } = setup({ options: { effortSlider: false } });
  await env.tick(30);
  fx.open();
  const claude = await waitFor(env, () => fx.row('Claude Fixture'));
  const star = claude.querySelector('.ptmod-plus-model-manager-star');
  assert.ok(star, 'star button added');
  assert.equal(star.closest('[data-ptmod-plus]').getAttribute('data-agy-ext-root'), 'agy-powertools-mods-plus', 'own nodes are skipped by Powertools i18n');
  assert.equal(claude.parentElement.getAttribute('data-ptmod-plus-mm-groups'), '');

  click(env, star);
  await waitFor(env, () => store.prefs.models['Claude Fixture']?.favorite);
  assert.equal(fx.changes, 0, 'clicking the star never selects the row');
  await waitFor(env, () => fx.row('Claude Fixture').querySelector('.ptmod-plus-model-manager-star[aria-pressed=true]'));
  const orders = name => Number(fx.row(name).style.order);
  assert.ok(orders('Claude Fixture') < orders('Gemini 4 Neon'), 'favorite sorts first');

  click(env, fx.row('Gemini 4 Hydrogen').querySelector('.ptmod-plus-model-manager-eye'));
  await waitFor(env, () => fx.row('Gemini 4 Hydrogen').hasAttribute('data-ptmod-plus-mm-hidden'));
  const more = q(env, '.ptmod-plus-model-manager-more');
  assert.match(more.textContent, /Hidden \(1\)/);
  click(env, more);
  await waitFor(env, () => !fx.row('Gemini 4 Hydrogen').hasAttribute('data-ptmod-plus-mm-hidden'));
  assert.ok(orders('Gemini 4 Hydrogen') > Number(more.style.order), 'hidden models sort after the toggle');
  assert.deepEqual(updates.find(u => u.field === 'known').value.slice(0, 2), ['Gemini 4 Neon', 'Gemini 4 Hydrogen']);

  const neon = fx.row('Gemini 4 Neon');
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  assert.equal(env.document.querySelectorAll('[data-ptmod-plus-mm-key],[data-ptmod-plus-mm-groups],[data-ptmod-plus-mm-hidden]').length, 0);
  assert.equal(neon.getAttribute('style'), null, 'native inline style restored');
  env.close();
});

test('model-manager: manage dialog reorders, assigns shortcuts and respects Powertools hotkeys', async () => {
  const { env, fx, store } = setup({ reserved: ['Ctrl+Alt+P'], options: { effortSlider: false } });
  await env.tick(30);
  fx.open();
  await waitFor(env, () => fx.row('Claude Fixture'));
  click(env, q(env, '.ptmod-plus-model-manager-manage-open'));
  const dialog = await waitFor(env, () => q(env, '.ptmod-plus-model-manager-dialog'));
  assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false', 'native menu closes before the dialog');
  const rows = [...dialog.querySelectorAll('.ptmod-plus-model-manager-mrow')];
  assert.equal(rows.length, 5);
  const select = rows[2].querySelector('select');
  const reservedOpt = [...select.options].find(o => o.value === 'Ctrl+Alt+P');
  assert.ok(reservedOpt.disabled, 'Powertools hotkey is not offered');
  select.value = 'Ctrl+Alt+C';
  select.dispatchEvent(new env.window.Event('change', { bubbles: true }));
  await waitFor(env, () => store.prefs.models['Claude Fixture']?.shortcut === 'Ctrl+Alt+C');

  const down = q(env, '.ptmod-plus-model-manager-mrow .ptmod-plus-model-manager-move:last-child');
  click(env, down);
  await waitFor(env, () => store.prefs.order[0] === 'Gemini 4 Hydrogen');
  const esc = new env.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true });
  q(env, '.ptmod-plus-model-manager-dialog').dispatchEvent(esc);
  assert.equal(q(env, '.ptmod-plus-model-manager-dialog'), null);
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  env.close();
});

test('model-manager: Ctrl+Alt shortcut selects the model with its remembered effort', async () => {
  const prefs = {
    ...emptyPrefs(),
    models: { 'Gemini 4 Hydrogen': { favorite: false, hidden: false, shortcut: 'Ctrl+Alt+H', effort: 'low' }, 'Claude Fixture': { favorite: false, hidden: false, shortcut: 'Ctrl+Alt+P' } }
  };
  const { env, fx } = setup({ prefs, reserved: ['Ctrl+Alt+P'], options: { effortSlider: false } });
  await env.tick(30);
  const press = code => env.window.dispatchEvent(new env.window.KeyboardEvent('keydown', { code, key: code.slice(3).toLowerCase(), ctrlKey: true, altKey: true, bubbles: true, cancelable: true }));
  press('KeyH');
  await waitFor(env, () => fx.selected.base === 'Gemini 4 Hydrogen');
  assert.equal(fx.selected.effort, 'low', 'remembered effort applied through the native submenu');
  assert.equal(fx.trigger.getAttribute('aria-expanded'), 'false');

  press('KeyP');
  await env.tick(80);
  assert.equal(fx.selected.base, 'Gemini 4 Hydrogen', 'chord reserved by Powertools is ignored');
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  env.close();
});

function nestModelList(env, fx) {
  const wrapper = env.document.createElement('div');
  const list = fx.panel.querySelector('.list');
  list.replaceWith(wrapper);
  wrapper.append(list, env.document.createElement('footer'));
  return wrapper;
}

test('model-manager: nested menus keep a single live effort slider during repeated updates', async t => {
  const { env, fx } = setup();
  t.after(() => env.close());
  fx.open();
  const wrapper = nestModelList(env, fx);
  const selector = '.ptmod-plus-model-manager-effort';
  const section = await waitFor(env, () => wrapper.querySelector(selector));
  const slider = section.querySelector('input[type=range]');
  const footer = wrapper.querySelector('footer');
  for (let i = 0; i < 8; i++) {
    footer.textContent = String(i);
    await env.tick(30);
  }
  assert.equal(fx.panel.querySelectorAll(selector).length, 1);
  assert.equal(wrapper.querySelector('input[type=range]'), slider, 'keep the original control during interaction');
  assert.equal(slider.getAttribute('aria-valuetext'), 'High');
  assert.equal(fx.changes, 0);
  fx.set({ base: 'Gemini 4 Neon', effort: 'low' });
  await waitFor(env, () => wrapper.querySelector('input[aria-valuetext="Low"]'));
  assert.equal(fx.panel.querySelectorAll(selector).length, 1);
  fx.set({ base: 'Claude Fixture' });
  await waitFor(env, () => !fx.panel.querySelector(selector));
});

test('model-manager: reconcile stale nested sliders without touching foreign controls or binding to old rows', async t => {
  const { env, fx } = setup();
  t.after(() => env.close());
  fx.open();
  const wrapper = nestModelList(env, fx);
  const selector = '.ptmod-plus-model-manager-effort';
  const original = await waitFor(env, () => wrapper.querySelector(selector));
  const foreign = env.document.createElement('div');
  foreign.className = original.className;
  foreign.setAttribute('data-agy-powertools-root', '');
  wrapper.prepend(foreign, original.cloneNode(true));
  fx.panel.append(original.cloneNode(true));
  const own = () => fx.panel.querySelectorAll(selector + '[data-ptmod-plus="model-manager"]');
  fx.trigger.setAttribute('aria-expanded', 'true');
  await waitFor(env, () => own().length === 1);
  assert.equal(own()[0], original);
  const row = fx.row('Gemini 4 Neon');
  const replacement = row.cloneNode(true);
  row.replaceWith(replacement);
  await waitFor(env, () => own().length === 1 && own()[0] !== original);
  env.enable('model-manager', { effortSlider: false }, 'en');
  await waitFor(env, () => !own().length);
  assert.ok(foreign.isConnected);
  env.enable('model-manager', { effortSlider: true }, 'en');
  await waitFor(env, () => own().length === 1);
  wrapper.querySelector('.list').remove();
  await waitFor(env, () => !own().length);
  assert.ok(foreign.isConnected);
});

test('model-manager: effort slider learns native levels and commits through the native submenu', async () => {
  const { env, fx, store } = setup();
  await env.tick(30);
  fx.open();
  const section = await waitFor(env, () => q(env, '.ptmod-plus-model-manager-effort'));
  assert.deepEqual(store.prefs.efforts['Gemini 4 Neon'].map(o => o.value), ['low', 'medium', 'high']);
  const range = section.querySelector('input[type=range]');
  assert.equal(range.value, '2', 'current native effort is preselected');
  assert.equal(env.document.querySelectorAll('[role=menu][aria-labelledby]').length, 0, 'probe closes the submenu again');
  const low = [...section.querySelectorAll('.ptmod-plus-model-manager-tick')].find(b => b.textContent === 'Low');
  click(env, low);
  await waitFor(env, () => fx.selected.effort === 'low');
  assert.equal(fx.selected.base, 'Gemini 4 Neon');
  await waitFor(env, () => store.prefs.models['Gemini 4 Neon']?.effort === 'low');

  fx.set({ base: 'Context Fixture', effort: 'low' });
  fx.open();
  await waitFor(env, () => fx.row('Context Fixture'));
  await env.tick(200);
  assert.equal(q(env, '.ptmod-plus-model-manager-effort'), null, 'context-window submenus keep the native UI');
  fx.close();

  fx.set({ base: 'Claude Fixture' });
  fx.open();
  await waitFor(env, () => fx.row('Claude Fixture'));
  await env.tick(60);
  assert.equal(q(env, '.ptmod-plus-model-manager-effort'), null, 'fixed models have no slider');
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  env.close();
});

test('model-manager: Orchestrator zone switches master and effort', async () => {
  const { env, fx, store } = setup();
  fx.set({ base: 'Orchestrator', master: 'Gemini 4 Neon', effort: 'high' });
  await env.tick(30);
  fx.open();
  const wrapper = nestModelList(env, fx);
  const section = await waitFor(env, () => q(env, '.ptmod-plus-model-manager-effort'), 4000);
  wrapper.querySelector('footer').textContent = 'Usage';
  await env.tick(50);
  assert.equal(wrapper.querySelectorAll('input[type=range]').length, 1);
  assert.ok(store.prefs.efforts['Orchestrator › Gemini 4 Neon']);
  const chips = [...section.querySelectorAll('.ptmod-plus-model-manager-chip')];
  assert.deepEqual(chips.map(c => c.textContent), ['Gemini 4 Neon', 'Gemini 4 Argon']);
  click(env, [...section.querySelectorAll('.ptmod-plus-model-manager-tick')].find(b => b.textContent === 'Low'));
  await waitFor(env, () => fx.selected.effort === 'low', 4000);
  assert.deepEqual(fx.selected, { base: 'Orchestrator', master: 'Gemini 4 Neon', effort: 'low' });

  fx.open();
  const again = await waitFor(env, () => q(env, '.ptmod-plus-model-manager-effort'), 4000);
  click(env, [...again.querySelectorAll('.ptmod-plus-model-manager-chip')].find(c => c.textContent === 'Gemini 4 Argon'));
  await waitFor(env, () => fx.selected.master === 'Gemini 4 Argon', 4000);
  assert.equal(fx.selected.effort, 'low', 'same effort label is kept when switching master');
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  env.close();
});

test('model-manager: periodic view overlays the native list and falls back without Gemini 4 models', async () => {
  const { env, fx, store } = setup({ options: { effortSlider: false } });
  await env.tick(30);
  fx.open();
  await waitFor(env, () => fx.row('Claude Fixture'));
  click(env, q(env, '.ptmod-plus-model-manager-view-toggle'));
  const view = await waitFor(env, () => q(env, '.ptmod-plus-model-manager-periodic'));
  await waitFor(env, () => store.prefs.view === 'periodic');
  assert.ok(fx.panel.querySelector('.list').hasAttribute('data-ptmod-plus-mm-off'), 'native list hidden while the table shows');
  const ne = view.querySelector('.ptmod-plus-model-manager-cell[data-symbol=Ne]');
  assert.ok(ne.hasAttribute('data-on'));
  assert.equal(ne.getAttribute('aria-current'), 'true');
  assert.ok(view.querySelector('.ptmod-plus-model-manager-cell[data-symbol=He]').disabled);
  ne.dispatchEvent(new env.window.Event('pointerenter'));
  assert.match(view.querySelector('.ptmod-plus-model-manager-price').textContent, /\$2 in .* \$12 out/);
  const chips = [...view.querySelectorAll('.ptmod-plus-model-manager-chip')].map(c => c.textContent);
  assert.deepEqual(chips, ['Claude Fixture', 'Context Fixture', 'Orchestrator']);
  click(env, view.querySelector('.ptmod-plus-model-manager-cell[data-symbol=H]'));
  await waitFor(env, () => fx.selected.base === 'Gemini 4 Hydrogen');
  env.disable('model-manager');
  assert.equal(env.residue(), 0);
  assert.equal(env.document.querySelectorAll('[data-ptmod-plus-mm-off]').length, 0);
  env.close();

  const other = setup({ prefs: { ...emptyPrefs(), view: 'periodic' }, models: [{ base: 'Claude Fixture' }, { base: 'GPT Fixture' }], options: { effortSlider: false } });
  other.fx.set({ base: 'Claude Fixture' });
  await other.env.tick(30);
  other.fx.open();
  await waitFor(other.env, () => other.fx.row('GPT Fixture'));
  await other.env.tick(40);
  assert.equal(q(other.env, '.ptmod-plus-model-manager-periodic'), null);
  assert.ok(!other.fx.panel.querySelector('.list').hasAttribute('data-ptmod-plus-mm-off'), 'native list stays when the table has nothing to show');
  other.env.disable('model-manager');
  assert.equal(other.env.residue(), 0);
  other.env.close();
});

test('model-manager: preference store validates, moves chords and stays in dataDir', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-mm-'));
  try {
    const store = createStore(dir);
    await store.update({ name: 'A', field: 'shortcut', value: 'Ctrl+Alt+A' });
    const next = await store.update({ name: 'B', field: 'shortcut', value: 'Ctrl+Alt+A' });
    assert.equal(next.models.B.shortcut, 'Ctrl+Alt+A');
    assert.equal(next.models.A, undefined, 'chord moved and empty entry dropped');
    await assert.rejects(store.update({ name: 'A', field: 'shortcut', value: 'Ctrl+Shift+A' }));
    await assert.rejects(store.update({ name: '__proto__', field: 'favorite', value: true }));
    await store.update({ field: 'order', value: ['A', 'B', 'C'] });
    const partial = await store.update({ field: 'order', value: ['C', 'A'] });
    assert.deepEqual(partial.order, ['C', 'B', 'A'], 'absent models keep their slot');
    assert.equal(JSON.parse(readFileSync(join(dir, 'models.json'), 'utf8')).version, 1);

    writeFileSync(join(dir, 'models.json'), 'not json');
    assert.deepEqual(store.reload(), emptyPrefs());
    assert.throws(() => applyChange(emptyPrefs(), { name: 'X', field: 'efforts', value: [{ value: 'low', label: 'Low' }] }), /effort/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('model-manager: api reports Powertools hotkeys and rejects them', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-mm-api-'));
  try {
    assert.equal(normalizeChord('control+option+k'), 'Ctrl+Alt+K');
    assert.equal(normalizeChord('Ctrl+Shift+K'), null);
    const readState = () => ({ settings: { betaPromptEnhanceHotkey: 'Alt+Ctrl+E' } });
    assert.deepEqual(reservedChords(readState), ['Ctrl+Alt+E']);
    const events = [];
    const api = createApi({ id: 'model-manager', dataDir: dir, emit: (n, p) => events.push([n, p]) }, { readState });
    const loaded = await api.rpc.load();
    assert.deepEqual(loaded.reserved, ['Ctrl+Alt+E']);
    await assert.rejects(api.rpc.update({ name: 'M', field: 'shortcut', value: 'Ctrl+Alt+E' }), /Powertools/);
    const res = await api.routes['POST /update']({ body: { name: 'M', field: 'favorite', value: true } });
    assert.equal(res.prefs.models.M.favorite, true);
    assert.equal(events.at(-1)[0], 'prefs', 'page is told about panel edits');
    const reset = await api.routes['POST /reset']({});
    assert.deepEqual(reset.prefs.models, {});
    assert.equal((await api.routes['GET /prefs']({})).prefs.view, 'native');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
