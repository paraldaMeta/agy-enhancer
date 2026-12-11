import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi, { ICON_NAMES, createProjectStore, validStyle } from './api.mjs';

const HTML = `<!doctype html><html><head></head><body>
<nav role="navigation" aria-label="Sidebar"><div data-testid="sidebar-navigation-items">
  <div data-index="0" data-sidebar-section-drop-id="proj-a">
    <div data-testid="project-header-container">
      <button data-testid="project-header" data-project-label="Alpha"><span data-testid="project-header-icon"><span><svg id="native-a"></svg></span></span><span class="truncate">Alpha</span></button>
      <div data-testid="project-header-actions"><button id="trigger-a" aria-haspopup="menu" aria-expanded="false">⋯</button></div>
    </div>
  </div>
  <div data-index="1"><div data-testid="project-header-container">
    <button data-testid="project-header"><div class="w-6 h-6"><div><svg></svg></div></div><span class="truncate">Beta</span></button>
    <a href="/?project=proj-b">new</a>
  </div></div>
</div></nav>
<div data-agy-powertools-root="running"><div data-sidebar-section-drop-id="pt"><button data-testid="project-header">PT</button><div data-testid="project-header-actions"></div></div></div>
</body></html>`;

function setup(rpcImpl) {
  const calls = [];
  const state = { version: 1, projects: { 'proj-a': { kind: 'emoji', icon: 'folder', emoji: '🚀', color: '#ff666a' } } };
  const env = createPageEnv({
    html: HTML,
    rpc: rpcImpl || (async (mod, method, payload) => {
      calls.push([method, payload]);
      if (method === 'get') return state;
      if (method === 'set') {
        if (payload.style) state.projects[payload.projectId] = payload.style;
        else delete state.projects[payload.projectId];
        return state;
      }
      return null;
    })
  });
  env.loadModule('project-icons');
  return { env, calls, state };
}

test('project-icons: decorates saved projects, adds hover buttons, ignores Powertools nodes', async () => {
  const { env } = setup();
  const doc = env.document;
  env.enable('project-icons', { hoverButton: true, menuItem: true });
  await env.tick(5);
  const holder = doc.querySelector('[data-sidebar-section-drop-id="proj-a"] [data-testid="project-header-icon"]');
  const glyph = holder.querySelector('.ptmod-plus-project-icons-glyph');
  assert.ok(glyph, 'glyph added');
  assert.equal(glyph.textContent, '🚀');
  assert.ok(holder.hasAttribute('data-ptmod-plus-project-icons'));
  assert.ok(doc.getElementById('native-a').isConnected, 'native svg kept in place');
  assert.equal(doc.querySelectorAll('.ptmod-plus-project-icons-hover').length, 1, 'only the project with an actions bar gets a hover button');
  assert.equal(doc.querySelector('[data-agy-powertools-root] .ptmod-plus-project-icons-hover'), null);
  assert.equal(doc.querySelector('[data-index="1"] .ptmod-plus-project-icons-glyph'), null, 'unstyled project untouched');

  env.enable('project-icons', { hoverButton: false, menuItem: true });
  await env.tick(5);
  assert.equal(doc.querySelectorAll('.ptmod-plus-project-icons-hover').length, 0);

  env.disable('project-icons');
  assert.equal(env.residue(), 0);
  assert.equal(holder.hasAttribute('data-ptmod-plus-project-icons'), false);
  env.close();
});

test('project-icons: menu entry opens the picker and saving persists via rpc', async () => {
  const { env, calls } = setup();
  const doc = env.document;
  env.enable('project-icons', { hoverButton: true, menuItem: true }, 'en');
  await env.tick(5);

  const menu = doc.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('data-open', '');
  menu.setAttribute('aria-labelledby', 'trigger-a');
  const ref = doc.createElement('div');
  ref.setAttribute('role', 'menuitem');
  ref.setAttribute('data-testid', 'group-header-settings-item');
  ref.className = 'native-item';
  menu.append(ref);
  doc.body.append(menu);
  await env.tick(5);
  const item = menu.querySelector('.ptmod-plus-project-icons-menu-item');
  assert.ok(item, 'menu entry injected');
  assert.ok(item.classList.contains('native-item'), 'reuses native menu item styling');
  assert.equal(item.textContent, 'Change icon…');

  item.click();
  const dialog = doc.querySelector('dialog.ptmod-plus-project-icons-dialog');
  assert.ok(dialog, 'picker opened');
  const iconTab = [...dialog.querySelectorAll('[role=tab]')].find(b => b.textContent === 'Icons');
  iconTab.click();
  const rocket = dialog.querySelector('.ptmod-plus-project-icons-choice[aria-label="rocket"]');
  rocket.click();
  dialog.querySelectorAll('.ptmod-plus-project-icons-swatch')[4].click();
  dialog.querySelector('.ptmod-plus-project-icons-save').click();
  await env.tick(10);
  const set = calls.find(c => c[0] === 'set');
  assert.deepEqual(set[1], { projectId: 'proj-a', style: { kind: 'icon', icon: 'rocket', emoji: '🚀', color: '#41c878' } });
  assert.equal(doc.querySelector('dialog.ptmod-plus-project-icons-dialog'), null, 'picker closed after save');
  const glyph = doc.querySelector('[data-sidebar-section-drop-id="proj-a"] .ptmod-plus-project-icons-glyph');
  assert.ok(glyph.querySelector('svg'), 'icon replaced the emoji');

  item.click();
  const d2 = doc.querySelector('dialog.ptmod-plus-project-icons-dialog');
  d2.querySelector('.ptmod-plus-project-icons-reset').click();
  d2.querySelector('.ptmod-plus-project-icons-save').click();
  await env.tick(10);
  assert.deepEqual(calls.filter(c => c[0] === 'set').at(-1)[1], { projectId: 'proj-a', style: null });
  assert.equal(doc.querySelector('[data-sidebar-section-drop-id="proj-a"] .ptmod-plus-project-icons-glyph'), null);

  env.disable('project-icons');
  assert.equal(env.residue(), 0);
  env.close();
});

test('project-icons: failed save keeps the picker open with an error', async () => {
  const { env } = setup(async (mod, method) => {
    if (method === 'get') return { version: 1, projects: {} };
    throw new Error('offline');
  });
  env.enable('project-icons', {}, 'zh-CN');
  await env.tick(5);
  env.document.querySelector('.ptmod-plus-project-icons-hover').click();
  const dialog = env.document.querySelector('dialog.ptmod-plus-project-icons-dialog');
  dialog.querySelector('.ptmod-plus-project-icons-save').click();
  await env.tick(10);
  assert.ok(dialog.isConnected);
  assert.match(dialog.querySelector('.ptmod-plus-project-icons-status').textContent, /保存失败/);
  env.disable('project-icons');
  assert.equal(env.residue(), 0);
  env.close();
});

test('project-icons api: validates and persists projects.json atomically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-icons-'));
  try {
    const events = [];
    const api = createApi({ dataDir: dir, emit: (n, p) => events.push([n, p]) });
    assert.deepEqual(await api.rpc.get(), { version: 1, projects: {} });
    const next = await api.rpc.set({ projectId: 'p1', style: { kind: 'icon', icon: 'rocket', emoji: '📁', color: '#ABCDEF' } });
    assert.equal(next.projects.p1.color, '#abcdef');
    assert.equal(events[0][0], 'changed');
    const disk = JSON.parse(readFileSync(join(dir, 'projects.json'), 'utf8'));
    assert.deepEqual(disk, next);
    await assert.rejects(api.rpc.set({ projectId: '../x', style: null }));
    await assert.rejects(api.rpc.set({ projectId: 'p1', style: { kind: 'icon', icon: 'nope', emoji: 'x' } }));
    await api.rpc.set({ projectId: 'p1', style: null });
    assert.deepEqual((await api.rpc.get()).projects, {});
    assert.ok(ICON_NAMES.includes('folder'));
    assert.equal(validStyle(null), null);

    writeFileSync(join(dir, 'projects.json'), '{"version":2}');
    await assert.rejects(createProjectStore(dir).read());
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('project-icons: page icon catalogue matches the api whitelist', () => {
  const src = readFileSync(new URL('./page.js', import.meta.url), 'utf8');
  const block = src.slice(src.indexOf('const PATHS = {'), src.indexOf('const COLORS'));
  const names = [...block.matchAll(/^\s{4}([a-z]+): \[/gm)].map(m => m[1]);
  assert.deepEqual(names, [...ICON_NAMES]);
});
