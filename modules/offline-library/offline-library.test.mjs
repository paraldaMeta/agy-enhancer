import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import createApi, { systemCommand } from './api.mjs';
import { createLibrary, filterItems, parsePathArg } from './library.mjs';
import tools from './mcp.mjs';

const CONV_A = '11111111-2222-3333-4444-555555555555';
const CONV_B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex');

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'ptmod-lib-'));
  const brain = join(root, 'brain');
  const data = join(root, 'data');
  const work = join(root, 'workspace');
  const a = join(brain, CONV_A);
  const b = join(brain, CONV_B);
  mkdirSync(join(a, 'scratch'), { recursive: true });
  mkdirSync(join(a, '.user_uploaded'), { recursive: true });
  mkdirSync(join(a, '.system_generated', 'logs'), { recursive: true });
  mkdirSync(join(a, 'nested'), { recursive: true });
  mkdirSync(b, { recursive: true });
  mkdirSync(work, { recursive: true });
  mkdirSync(join(brain, 'not-a-uuid'), { recursive: true });

  writeFileSync(join(a, 'plan.md'), '# Plan\n\n- one\n- **two**\n');
  writeFileSync(join(a, 'plan.md.metadata.json'), JSON.stringify({ summary: 'Implementation plan' }));
  writeFileSync(join(a, 'chart.png'), PNG);
  writeFileSync(join(a, 'hidden.md'), 'internal');
  writeFileSync(join(a, 'hidden.md.metadata.json'), JSON.stringify({ userFacing: false }));
  writeFileSync(join(a, 'scratch', 'tmp.md'), 'scratch');
  writeFileSync(join(a, 'nested', 'report.pdf'), '%PDF-1.4\n');
  writeFileSync(join(a, 'notes.xyz'), 'unknown type');
  writeFileSync(join(a, '.user_uploaded', 'photo.jpg'), PNG);
  writeFileSync(join(b, 'model.glb'), 'glTF');
  writeFileSync(join(brain, 'not-a-uuid', 'x.md'), 'ignored');

  writeFileSync(join(work, 'out.csv'), 'a,b\n1,2\n');
  writeFileSync(join(root, 'secret.txt'), 'outside');
  symlinkSync(join(root, 'secret.txt'), join(a, 'link.txt'));
  writeFileSync(join(a, '.system_generated', 'logs', 'transcript.jsonl'), [
    JSON.stringify({ source: 'MODEL', tool_calls: [{ name: 'write_to_file', args: { TargetFile: JSON.stringify(join(work, 'out.csv')) } }] }),
    JSON.stringify({ source: 'MODEL', content: `See [notes](${join(work, 'missing.md')})` }),
    JSON.stringify({ source: 'USER', content: `[x](${join(root, 'secret.txt')})` }),
    'not json'
  ].join('\n'));

  const old = new Date('2025-01-01T00:00:00Z');
  utimesSync(join(b, 'model.glb'), old, old);
  return { root, brain, data, work, a, b, cleanup: () => rmSync(root, { recursive: true, force: true }) };
}

const makeLib = (fx, extra = {}) => {
  const { getOptions: optFn, ...rest } = extra;
  return createLibrary({
    brainDir: fx.brain,
    dataDir: fx.data,
    throttleMs: 0,
    getOptions: () => ({ workspaceRoots: [fx.work], ...(typeof optFn === 'function' ? optFn() : {}) }),
    ...rest
  });
};
const urlOf = path => new URL(`http://127.0.0.1/api/m/offline-library${path}`);

test('indexes artifacts, uploads and workspace writes read-only', async () => {
  const fx = fixture();
  try {
    const res = await makeLib(fx).list({ limit: 500 });
    const names = res.items.map(i => i.name).sort();
    assert.deepEqual(names, ['chart.png', 'model.glb', 'out.csv', 'photo.jpg', 'plan.md', 'report.pdf']);
    const by = Object.fromEntries(res.items.map(i => [i.name, i]));
    assert.equal(by['plan.md'].summary, 'Implementation plan');
    assert.equal(by['plan.md'].preview, 'text');
    assert.equal(by['chart.png'].preview, 'image');
    assert.equal(by['report.pdf'].preview, 'pdf');
    assert.equal(by['model.glb'].preview, 'none');
    assert.equal(by['photo.jpg'].source, 'uploaded');
    assert.equal(by['out.csv'].source, 'referenced');
    assert.equal(by['out.csv'].conversationId, CONV_A);
    assert.equal(res.unavailable, false);
    assert.equal(res.counts.images, 2);
    assert.equal(res.conversations.length, 2);
    assert.equal(readFileSync(join(fx.a, 'plan.md'), 'utf8').startsWith('# Plan'), true);
  } finally {
    fx.cleanup();
  }
});

test('workspace references can be turned off', async () => {
  const fx = fixture();
  try {
    const res = await makeLib(fx, { getOptions: () => ({ includeReferenced: false }) }).list({ limit: 500 });
    assert.ok(!res.items.some(i => i.source === 'referenced'));
  } finally {
    fx.cleanup();
  }
});

test('filters by type, conversation, date, source and query', async () => {
  const fx = fixture();
  try {
    const lib = makeLib(fx);
    assert.deepEqual((await lib.list({ type: 'images' })).items.map(i => i.name).sort(), ['chart.png', 'photo.jpg']);
    assert.deepEqual((await lib.list({ conversationId: CONV_B })).items.map(i => i.name), ['model.glb']);
    assert.ok(!(await lib.list({ since: Date.parse('2025-06-01') })).items.some(i => i.name === 'model.glb'));
    assert.deepEqual((await lib.list({ until: Date.parse('2025-06-01') })).items.map(i => i.name), ['model.glb']);
    assert.deepEqual((await lib.list({ source: 'uploaded' })).items.map(i => i.name), ['photo.jpg']);
    assert.deepEqual((await lib.list({ query: 'implementation' })).items.map(i => i.name), ['plan.md']);
    const sorted = filterItems([{ name: 'b', modified: 1, size: 5 }, { name: 'a', modified: 2, size: 9 }], { sort: 'name' });
    assert.deepEqual(sorted.map(i => i.name), ['a', 'b']);
    const page = await lib.list({ limit: 2, offset: 1 });
    assert.equal(page.items.length, 2);
    assert.equal(page.total, 6);
  } finally {
    fx.cleanup();
  }
});

test('mtime cache skips unchanged folders and survives restarts', async () => {
  const fx = fixture();
  try {
    const scanned = [];
    const lib = makeLib(fx, { onScanFolder: id => scanned.push(id) });
    await lib.list();
    assert.deepEqual(scanned.sort(), [CONV_A, CONV_B]);
    scanned.length = 0;
    await lib.list();
    assert.deepEqual(scanned, []);

    writeFileSync(join(fx.b, 'extra.txt'), 'new');
    const res = await lib.list({ conversationId: CONV_B });
    assert.deepEqual(scanned, [CONV_B]);
    assert.ok(res.items.some(i => i.name === 'extra.txt'));

    const future = new Date(Date.now() + 60000);
    writeFileSync(join(fx.a, 'plan.md'), '# Plan v2, longer\n');
    utimesSync(join(fx.a, 'plan.md'), future, future);
    scanned.length = 0;
    await lib.list();
    assert.deepEqual(scanned, [CONV_A]);

    const index = JSON.parse(readFileSync(join(fx.data, 'index.json'), 'utf8'));
    assert.equal(index.version, 1);
    assert.ok(index.folders[CONV_A]);
    const fresh = [];
    const again = await makeLib(fx, { onScanFolder: id => fresh.push(id) }).list({ limit: 500 });
    assert.deepEqual(fresh, []);
    assert.equal(again.total, 7);

    await lib.list({ refresh: true });
  } finally {
    fx.cleanup();
  }
});

test('missing brain directory reports unavailable', async () => {
  const fx = fixture();
  try {
    const res = await createLibrary({ brainDir: join(fx.root, 'nope'), dataDir: fx.data, throttleMs: 0 }).list();
    assert.equal(res.unavailable, true);
    assert.equal(res.total, 0);
  } finally {
    fx.cleanup();
  }
});

test('parsePathArg accepts JSON-quoted and file URLs, rejects relative paths', () => {
  assert.equal(parsePathArg('"/tmp/a.md"'), '/tmp/a.md');
  assert.equal(parsePathArg('file:///tmp/b.md'), '/tmp/b.md');
  assert.equal(parsePathArg('relative/c.md'), null);
  assert.equal(parsePathArg('/tmp/\0x'), null);
  assert.equal(parsePathArg(42), null);
});

test('routes stream files raw and validate ids', async () => {
  const fx = fixture();
  try {
    const lib = makeLib(fx);
    const api = createApi({ brainDir: fx.brain, dataDir: fx.data, getOptions: () => ({}) }, { library: lib });
    const { items } = await api.routes['GET /list']({ url: urlOf('/list?type=images&limit=10') });
    const png = items.find(i => i.name === 'chart.png');

    const raw = await api.routes['GET /file']({ url: urlOf(`/file?id=${png.id}`) });
    assert.equal(raw.$raw.contentType, 'image/png');
    assert.ok(Buffer.isBuffer(raw.$raw.body));
    assert.deepEqual(raw.$raw.body, PNG);

    const md = (await lib.list({ query: 'plan.md' })).items[0];
    const text = await api.routes['GET /text']({ url: urlOf(`/text?id=${md.id}`) });
    assert.match(text.text, /^# Plan/);
    assert.equal(text.truncated, false);
    const mdRaw = await api.routes['GET /file']({ url: urlOf(`/file?id=${md.id}`) });
    assert.equal(mdRaw.$raw.contentType, 'text/plain; charset=utf-8');

    const pdf = (await lib.list({ type: 'pdf' })).items[0];
    assert.equal((await api.routes['GET /file']({ url: urlOf(`/file?id=${pdf.id}`) })).$raw.contentType, 'application/pdf');

    const glb = (await lib.list({ type: 'models' })).items[0];
    await assert.rejects(api.routes['GET /file']({ url: urlOf(`/file?id=${glb.id}`) }), e => e.status === 415);
    await assert.rejects(api.routes['GET /text']({ url: urlOf(`/text?id=${png.id}`) }), e => e.status === 415);
    await assert.rejects(api.routes['GET /file']({ url: urlOf('/file?id=../../etc/passwd') }), e => e.status === 404 && e.message === 'unavailable');
    await assert.rejects(api.routes['GET /file']({ url: urlOf(`/file?id=${'0'.repeat(32)}`) }), e => e.status === 404);

    rmSync(join(fx.a, 'chart.png'));
    symlinkSync(join(fx.root, 'secret.txt'), join(fx.a, 'chart.png'));
    await assert.rejects(api.routes['GET /file']({ url: urlOf(`/file?id=${png.id}`) }), e => e.status === 404);

    const item = await api.routes['GET /item']({ url: urlOf(`/item?id=${md.id}`) });
    assert.equal(item.item.name, 'plan.md');
  } finally {
    fx.cleanup();
  }
});

test('open and reveal spawn the system handler without a shell', async () => {
  const fx = fixture();
  try {
    const spawned = [];
    const spawnImpl = (cmd, args, opts) => {
      spawned.push({ cmd, args, opts });
      return { on() {}, unref() {} };
    };
    const lib = makeLib(fx);
    const api = createApi({ brainDir: fx.brain, dataDir: fx.data, getOptions: () => ({}), log() {} }, { library: lib, spawnImpl, platform: 'darwin' });
    const md = (await lib.list({ query: 'plan.md' })).items[0];
    assert.deepEqual(await api.routes['POST /open']({ body: { id: md.id } }), { opened: true });
    await api.routes['POST /reveal']({ body: { id: md.id } });
    assert.deepEqual(spawned.map(s => [s.cmd, s.args]), [['/usr/bin/open', [md.path]], ['/usr/bin/open', ['-R', md.path]]]);
    assert.ok(spawned.every(s => s.opts.shell === false));
    await assert.rejects(api.routes['POST /open']({ body: { id: 'x; rm -rf /' } }), e => e.status === 404);
    assert.equal(spawned.length, 2);

    const [exe, args] = systemCommand('reveal', 'C:\\w\\a.md', { platform: 'win32', env: { SystemRoot: 'C:\\Windows' } });
    assert.match(exe, /explorer\.exe$/);
    assert.deepEqual(args, ['/select,', 'C:\\w\\a.md']);
    assert.deepEqual(systemCommand('reveal', '/x/y/a.md', { platform: 'linux' }), ['xdg-open', ['/x/y']]);
  } finally {
    fx.cleanup();
  }
});

test('favorites persist in dataDir', async () => {
  const fx = fixture();
  try {
    const lib = makeLib(fx);
    const api = createApi({ brainDir: fx.brain, dataDir: fx.data, getOptions: () => ({}) }, { library: lib });
    const md = (await lib.list({ query: 'plan.md' })).items[0];
    assert.deepEqual(await api.routes['POST /favorite']({ body: { id: md.id, value: true } }), { id: md.id, favorite: true });
    const prefs = JSON.parse(readFileSync(join(fx.data, 'prefs.json'), 'utf8'));
    assert.deepEqual(prefs.favorites, [md.id]);
    const fresh = await makeLib(fx).list({ favorites: true });
    assert.deepEqual(fresh.items.map(i => i.name), ['plan.md']);
    await assert.rejects(api.routes['POST /favorite']({ body: { id: md.id, value: 'yes' } }), e => e.status === 404);
    await api.stop();
  } finally {
    fx.cleanup();
  }
});

test('mcp tools search and resolve paths', async () => {
  const fx = fixture();
  try {
    const list = tools({ brainDir: fx.brain, dataDir: fx.data, options: {} }, { library: makeLib(fx) });
    const byName = Object.fromEntries(list.map(t => [t.name, t]));
    assert.deepEqual(Object.keys(byName).sort(), ['get_artifact_path', 'search_library']);
    const res = await byName.search_library.handler({ query: 'plan', limit: 5 });
    assert.equal(res.total, 1);
    assert.equal(res.items[0].path.endsWith('plan.md'), true);
    assert.equal(res.items[0].type, 'documents');
    const images = await byName.search_library.handler({ type: 'images' });
    assert.equal(images.total, 2);
    const recent = await byName.search_library.handler({ sinceDays: 30 });
    assert.ok(!recent.items.some(i => i.name === 'model.glb'));

    const byId = await byName.get_artifact_path.handler({ id: res.items[0].id });
    assert.equal(byId.name, 'plan.md');
    const byFile = await byName.get_artifact_path.handler({ name: 'model.glb', conversationId: CONV_B });
    assert.ok(byFile.path.endsWith('model.glb'));
    await assert.rejects(byName.get_artifact_path.handler({ name: 'none.md' }), /No library item/);
    await assert.rejects(byName.get_artifact_path.handler({}), /required/);
  } finally {
    fx.cleanup();
  }
});

function panelEnv(routes) {
  const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>', { url: 'http://127.0.0.1/?token=tk', runScripts: 'dangerously' });
  const { window } = dom;
  const calls = [];
  let render = null;
  window.PlusPanels = { register: (id, fn) => { assert.equal(id, 'offline-library'); render = fn; } };
  const el = (tag, props = {}, children = []) => {
    const node = window.document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') node.textContent = v;
      else if (k === 'class') node.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) node.addEventListener(ev, fn);
      else node.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(children)) if (c != null && c !== false) node.append(c instanceof window.Node ? c : window.document.createTextNode(String(c)));
    return node;
  };
  const api = {
    lang: 'en',
    t: d => d.en,
    el,
    get: async path => { calls.push(['GET', path]); return routes[path.split('?')[0]](path); },
    post: async (path, body) => { calls.push(['POST', path, body]); return routes[path](body); }
  };
  const script = window.document.createElement('script');
  script.textContent = readFileSync(new URL('./panel.js', import.meta.url), 'utf8');
  window.document.head.append(script);
  const host = window.document.getElementById('host');
  render(host, api);
  return { window, host, calls };
}

const tick = () => new Promise(r => setTimeout(r, 0));

test('panel lists items, previews markdown and images safely', async () => {
  const items = [
    { id: 'a'.repeat(32), name: 'plan.md', path: '/b/plan.md', category: 'documents', extension: 'md', preview: 'text', size: 10, modified: 1, summary: 'Plan', conversationId: CONV_A, source: 'generated' },
    { id: 'b'.repeat(32), name: 'chart.png', path: '/b/chart.png', category: 'images', extension: 'png', preview: 'image', size: 2048, modified: 2, conversationId: CONV_A, source: 'generated' }
  ];
  const env = panelEnv({
    '/list': () => ({ items, total: 2, counts: { documents: 1, images: 1 }, conversations: [{ id: CONV_A, count: 2, label: 'chart.png' }] }),
    '/text': () => ({ text: '# Title\n\n- item `code`\n\n<script>alert(1)</script>', truncated: false }),
    '/open': () => ({ opened: true })
  });
  await tick();
  const doc = env.window.document;
  const cards = doc.querySelectorAll('.ptmod-plus-offline-library-card');
  assert.equal(cards.length, 2);
  const img = cards[1].querySelector('img');
  assert.equal(img.getAttribute('src'), `/api/m/offline-library/file?id=${'b'.repeat(32)}&token=tk`);
  assert.ok([...doc.querySelectorAll('select option')].some(o => o.textContent.includes('11111111')));
  for (const node of env.host.querySelectorAll('[class]')) {
    for (const c of node.className.split(/\s+/)) assert.ok(c.startsWith('ptmod-plus-offline-library'), c);
  }

  cards[0].dispatchEvent(new env.window.Event('click'));
  await tick();
  const md = doc.querySelector('.ptmod-plus-offline-library-md');
  assert.equal(md.querySelector('h3').textContent, 'Title');
  assert.equal(md.querySelector('li code').textContent, 'code');
  assert.equal(env.host.querySelector('script'), null);
  assert.match(md.textContent, /<script>alert\(1\)<\/script>/);

  const open = [...doc.querySelectorAll('button')].find(b => b.textContent === 'Open in default app');
  open.dispatchEvent(new env.window.Event('click'));
  await tick();
  assert.deepEqual(JSON.parse(JSON.stringify(env.calls.at(-1))), ['POST', '/open', { id: 'a'.repeat(32) }]);

  const back = [...doc.querySelectorAll('button')].find(b => b.textContent === '← Back');
  back.dispatchEvent(new env.window.Event('click'));
  assert.equal(doc.querySelectorAll('.ptmod-plus-offline-library-card').length, 2);
});
