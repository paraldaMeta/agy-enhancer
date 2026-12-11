import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi, { MAX_PINNED, validatePinned } from './api.mjs';

const header = (i, y, id, name) => `<div data-index="${i}" data-sidebar-section-drop-id="${id}" style="position:absolute;transform:translateY(${y}px)">
  <div data-testid="project-header-container"><button data-testid="project-header"><span data-testid="project-header-icon"><svg></svg></span><span class="truncate">${name}</span></button>
  <div data-testid="project-header-actions"><button id="trigger-${id}" aria-haspopup="menu" aria-expanded="false">⋯</button></div></div></div>`;
const chat = (i, y, name) => `<div data-index="${i}" style="position:absolute;transform:translateY(${y}px)"><div data-sidebar-row-id="${name}"><div class="agy-sidebar-row" data-testid="conversation-row-sidebar">${name}</div></div></div>`;
const more = (i, y) => `<div data-index="${i}" style="position:absolute;transform:translateY(${y}px)"><button>Show more</button></div>`;
const spacer = (i, y) => `<div data-index="${i}" style="position:absolute;transform:translateY(${y}px)"></div>`;

const HTML = `<!doctype html><html><head></head><body>
<nav role="navigation" aria-label="Sidebar"><div id="list" style="position:relative">
${header(0, 0, 'alpha', 'Alpha')}${chat(1, 32, 'a1')}${chat(2, 64, 'a2')}${more(3, 96)}
${header(4, 128, 'beta', 'Beta')}${chat(5, 160, 'b1')}
${header(6, 192, 'gamma', 'Gamma')}${chat(7, 224, 'g1')}${chat(8, 256, 'g2')}
${spacer(9, 288)}
</div>
<div class="pt-run-group"><div data-index="0"><div data-testid="project-header">Running</div></div></div>
</nav></body></html>`;

function setup(initial = []) {
  const calls = [];
  let pinned = [...initial];
  const env = createPageEnv({
    html: HTML,
    rpc: async (mod, method, payload) => {
      calls.push([method, payload]);
      if (method === 'get') return { version: 1, pinned };
      if (method === 'toggle') {
        pinned = payload.pinned ? [...pinned.filter(x => x !== payload.projectId), payload.projectId] : pinned.filter(x => x !== payload.projectId);
        return { version: 1, pinned };
      }
      return null;
    }
  });
  env.loadModule('sidebar-tree');
  return { env, calls };
}

const frames = env => env.tick(40);
const row = (env, i) => env.document.querySelector(`#list > [data-index="${i}"]`);

test('sidebar-tree: marks folder/chat hierarchy without moving native nodes', async () => {
  const { env } = setup();
  const before = [...env.document.querySelectorAll('#list > [data-index]')];
  env.enable('sidebar-tree', {});
  await frames(env);
  assert.equal(row(env, 0).getAttribute('data-ptmod-plus-sidebar-tree'), 'header');
  assert.equal(row(env, 1).getAttribute('data-ptmod-plus-sidebar-tree'), 'child');
  assert.equal(row(env, 3).getAttribute('data-ptmod-plus-sidebar-tree'), 'more');
  assert.equal(row(env, 9).hasAttribute('data-ptmod-plus-sidebar-tree'), false, 'spacer is not a child');
  assert.deepEqual([...env.document.querySelectorAll('#list > [data-index]')], before, 'native order and parents unchanged');
  assert.equal(env.document.querySelector('.pt-run-group [data-ptmod-plus-sidebar-tree]'), null, 'Powertools running group untouched');
  assert.equal(env.document.querySelectorAll('.ptmod-plus-sidebar-tree-pin').length, 3);
  assert.match([...env.document.querySelectorAll('[data-ptmod-plus-style="sidebar-tree"]')].map(s => s.textContent).join(''), /margin-inline-start:22px/);
  env.disable('sidebar-tree');
  assert.equal(env.residue(), 0);
  assert.equal(env.document.querySelector('[data-ptmod-plus-sidebar-tree]'), null);
  env.close();
});

test('sidebar-tree: pinning floats a project group with CSS translate and restores on dispose', async () => {
  const { env, calls } = setup(['gamma']);
  env.enable('sidebar-tree', {}, 'en');
  await frames(env);
  // gamma (rows 6-8, 96px) moves to top; alpha (0-3, 128px) and beta (4-5, 64px) shift down by 96px.
  assert.equal(row(env, 6).style.translate, '0px -192px');
  assert.equal(row(env, 8).style.translate, '0px -192px');
  assert.equal(row(env, 0).style.translate, '0px 96px');
  assert.equal(row(env, 5).style.translate, '0px 96px');
  assert.equal(row(env, 6).style.transform, 'translateY(192px)', 'React transform untouched');
  assert.equal(row(env, 6).getAttribute('data-ptmod-plus-sidebar-tree-pinned'), 'true');
  assert.ok(row(env, 6).querySelector('.ptmod-plus-sidebar-tree-badge'));

  const btn = row(env, 4).querySelector('.ptmod-plus-sidebar-tree-pin');
  assert.equal(btn.getAttribute('aria-label'), 'Pin project');
  btn.click();
  await frames(env);
  assert.deepEqual(calls.find(c => c[0] === 'toggle')[1], { projectId: 'beta', pinned: true });
  // order: gamma, beta, alpha
  assert.equal(row(env, 6).style.translate, '0px -192px');
  assert.equal(row(env, 4).style.translate, '0px -32px');
  assert.equal(row(env, 0).style.translate, '0px 160px');
  assert.equal(row(env, 4).querySelector('.ptmod-plus-sidebar-tree-pin').getAttribute('aria-label'), 'Unpin project');

  env.enable('sidebar-tree', { reorder: false }, 'en');
  await frames(env);
  assert.equal(row(env, 6).style.translate, '', 'badge-only mode clears offsets');
  assert.ok(row(env, 6).querySelector('.ptmod-plus-sidebar-tree-badge'));

  env.enable('sidebar-tree', {}, 'en');
  await frames(env);
  assert.equal(row(env, 0).style.translate, '0px 160px');
  env.disable('sidebar-tree');
  for (const r of env.document.querySelectorAll('#list > [data-index]')) assert.equal(r.style.translate, '');
  assert.equal(env.residue(), 0);
  env.close();
});

test('sidebar-tree: project menu gets a Pin entry', async () => {
  const { env, calls } = setup();
  env.enable('sidebar-tree', {}, 'zh-TW');
  await frames(env);
  const menu = env.document.createElement('div');
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', 'trigger-alpha');
  const ref = env.document.createElement('div');
  ref.setAttribute('data-testid', 'group-header-copy-item');
  ref.className = 'native';
  menu.append(ref);
  env.document.body.append(menu);
  await frames(env);
  const item = menu.querySelector('.ptmod-plus-sidebar-tree-menu-item');
  assert.ok(item);
  assert.equal(item.textContent, '置頂專案');
  item.click();
  await frames(env);
  assert.deepEqual(calls.find(c => c[0] === 'toggle')[1], { projectId: 'alpha', pinned: true });
  env.disable('sidebar-tree');
  assert.equal(env.residue(), 0);
  env.close();
});

test('sidebar-tree api: persists pinned ids atomically', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-tree-'));
  try {
    const events = [];
    const api = createApi({ dataDir: dir, emit: (n, p) => events.push(n) });
    assert.deepEqual(await api.rpc.get(), { version: 1, pinned: [] });
    await api.rpc.toggle({ projectId: 'a' });
    await api.rpc.toggle({ projectId: 'b', pinned: true });
    await api.rpc.toggle({ projectId: 'b', pinned: true });
    assert.deepEqual((await api.rpc.get()).pinned, ['a', 'b']);
    await api.rpc.toggle({ projectId: 'a' });
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'sidebar-tree.json'), 'utf8')), { version: 1, pinned: ['b'] });
    assert.equal(events.length, 4);
    await assert.rejects(api.rpc.toggle({ projectId: '../etc' }));
    await assert.rejects(api.rpc.set({ pinned: Array.from({ length: MAX_PINNED + 1 }, (_, i) => `p${i}`) }));
    assert.deepEqual(validatePinned(['x', 'x']), ['x']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
