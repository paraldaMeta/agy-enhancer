import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import createApi, { findNode, SCRIPT } from './api.mjs';
import { buildCommand, createLifecycle, flagsFor } from './lifecycle.mjs';
import { normalize } from './metrics.mjs';
import { parseArgs, previewPayload, renderStatus } from './statusline.mjs';

const NODE = '/usr/local/bin/node';

function env(settings) {
  const home = mkdtempSync(join(tmpdir(), 'ptmod-cli-home-'));
  const dataDir = mkdtempSync(join(tmpdir(), 'ptmod-cli-data-'));
  const file = join(home, '.gemini', 'antigravity-cli', 'settings.json');
  if (settings !== undefined) {
    mkdirSync(join(home, '.gemini', 'antigravity-cli'), { recursive: true });
    writeFileSync(file, typeof settings === 'string' ? settings : JSON.stringify(settings, null, 2));
  }
  let options = {};
  const ctx = { dataDir, getOptions: () => options, lang: () => 'zh-CN', log: () => {} };
  const api = createApi(ctx, { home, resolveNode: () => NODE, platform: 'darwin' });
  const read = () => JSON.parse(readFileSync(file, 'utf8'));
  return { home, dataDir, file, api, read, setOptions: o => { options = o; } };
}

test('render: context, cache, state, quota toggle and languages', () => {
  const metrics = normalize(previewPayload());
  const en = renderStatus(previewPayload(), { language: 'en', 'no-color': true, width: 100 }, {});
  assert.match(en, /Context 44\.2%/);
  assert.match(en, /Cache 98\.9%/);
  assert.match(en, /Gemini/);
  const noQuota = renderStatus(previewPayload(), { language: 'zh-CN', 'no-color': true, 'no-quota': true, width: 100 }, {});
  assert.match(noQuota, /上下文 44\.2%/);
  assert.doesNotMatch(noQuota, /Gemini|Claude/);
  assert.equal(noQuota.split('\n').length, 1);
  assert.match(renderStatus(previewPayload(), { language: 'zh-TW', 'no-color': true }, {}), /快取/);
  assert.match(renderStatus(previewPayload(), { language: 'en' }, {}), /\x1b\[/);
  assert.doesNotMatch(renderStatus(previewPayload(), { language: 'en' }, { NO_COLOR: '1' }), /\x1b\[/);
  assert.equal(metrics.state, 'working');
  assert.deepEqual(parseArgs(['--language', 'en', '--no-quota', '--reset-time', 'exact']), { language: 'en', 'no-quota': true, resetTime: 'exact' });
  assert.throws(() => parseArgs(['--language', 'fr']));
});

test('statusline script reads stdin and never echoes bad input', () => {
  const ok = spawnSync(process.execPath, [SCRIPT, '--language', 'en', '--no-color', '--width', '80'], { input: JSON.stringify(previewPayload()), encoding: 'utf8' });
  assert.equal(ok.status, 0);
  assert.match(ok.stdout, /Context 44\.2%/);
  const bad = spawnSync(process.execPath, [SCRIPT, '--no-color'], { input: '{"secret": "tok_123"', encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.equal(bad.stdout, 'Agy Enhancer: --\n');
});

test('command quoting', () => {
  assert.equal(buildCommand('/usr/bin/node', '/a/b/statusline.mjs', ['--language', 'en'], 'darwin'), '/usr/bin/node /a/b/statusline.mjs --language en');
  assert.equal(buildCommand('/usr/bin/node', "/x y/it's.mjs", [], 'linux'), `/usr/bin/node '/x y/it'\\''s.mjs'`);
  const win = buildCommand('C:\\Program Files\\node\\node.exe', 'C:\\Users\\a b\\statusline.mjs', ['--no-quota'], 'win32');
  assert.match(win, /^powershell\.exe -NoProfile -NonInteractive -EncodedCommand [A-Za-z0-9+/=]+$/);
  const decoded = Buffer.from(win.split(' ').pop(), 'base64').toString('utf16le');
  assert.match(decoded, /& 'C:\\Program Files\\node\\node\.exe' 'C:\\Users\\a b\\statusline\.mjs' --no-quota; exit \$LASTEXITCODE$/);
  assert.deepEqual(flagsFor({ language: 'zh-CN', showQuota: false, hideClaude: true, showModel: true, details: true, resetTime: 'exact' }),
    ['--language', 'zh-CN', '--details', '--hide-claude', '--no-quota', '--show-model', '--reset-time', 'exact']);
});

test('install into empty HOME creates only the statusLine key; uninstall removes it', async () => {
  const e = env();
  assert.equal((await e.api.routes['GET /status']()).cliDetected, false);
  const res = await e.api.routes['POST /install']({ body: {} });
  assert.equal(res.installed, true);
  assert.deepEqual(Object.keys(e.read()), ['statusLine']);
  assert.deepEqual(e.read().statusLine, { type: 'command', command: `${NODE} ${SCRIPT}`, enabled: true });
  assert.ok(existsSync(join(e.dataDir, 'statusline-backup.json')));
  const un = await e.api.routes['POST /uninstall']();
  assert.equal(un.removed, true);
  assert.equal(un.restored, false);
  assert.deepEqual(e.read(), {});
  assert.ok(!existsSync(join(e.dataDir, 'statusline-backup.json')));
  assert.equal((await e.api.routes['POST /uninstall']()).reason, 'not-installed');
});

test('foreign statusLine is refused without force, backed up with force, restored on uninstall', async () => {
  const foreign = { type: 'command', command: 'starship prompt', enabled: true, padding: 1 };
  const e = env({ theme: 'dark', statusLine: foreign, nested: { a: [1, 2] } });
  const st = await e.api.routes['GET /status']();
  assert.equal(st.installed, false);
  assert.equal(st.foreign.command, 'starship prompt');
  await assert.rejects(e.api.routes['POST /install']({ body: {} }), err => err.status === 409 && err.code === 'foreign');
  await assert.rejects(e.api.routes['POST /install']({ body: { force: 'yes' } }), err => err.code === 'foreign');
  assert.deepEqual(e.read().statusLine, foreign, 'untouched after refusal');

  const res = await e.api.routes['POST /install']({ body: { force: true } });
  assert.equal(res.replacedForeign, true);
  const after = e.read();
  assert.equal(after.theme, 'dark');
  assert.deepEqual(after.nested, { a: [1, 2] });
  assert.equal(after.statusLine.command, `${NODE} ${SCRIPT}`);
  assert.equal(after.statusLine.padding, undefined, 'foreign extras are not inherited');

  // Reinstall while owned keeps the original backup.
  e.setOptions({ language: 'en', showQuota: false });
  await e.api.routes['POST /install']({ body: {} });
  assert.equal(e.read().statusLine.command, `${NODE} ${SCRIPT} --language en --no-quota`);

  const un = await e.api.routes['POST /uninstall']();
  assert.equal(un.restored, true);
  assert.deepEqual(e.read(), { theme: 'dark', statusLine: foreign, nested: { a: [1, 2] } });
});

test('uninstall preserves a statusLine the user configured after install', async () => {
  const e = env({ statusLine: { type: 'command', command: 'old' } });
  await e.api.routes['POST /install']({ body: { force: true } });
  const cfg = e.read();
  cfg.statusLine = { type: 'command', command: 'newer-tool' };
  writeFileSync(e.file, JSON.stringify(cfg));
  const un = await e.api.routes['POST /uninstall']();
  assert.equal(un.removed, false);
  assert.equal(un.preservedForeign, true);
  assert.equal(e.read().statusLine.command, 'newer-tool');
  assert.ok(!existsSync(join(e.dataDir, 'statusline-backup.json')));
});

test('option changes resync an owned command only', async () => {
  const e = env({});
  await e.api.routes['POST /install']({ body: {} });
  e.setOptions({ hideClaude: true });
  assert.equal((await e.api.routes['GET /status']()).stale, true);
  await e.api.onOptions();
  assert.equal(e.read().statusLine.command, `${NODE} ${SCRIPT} --hide-claude`);
  assert.equal((await e.api.routes['GET /status']()).stale, false);

  const f = env({ statusLine: { type: 'command', command: 'someone-else' } });
  f.setOptions({ hideClaude: true });
  await f.api.onOptions();
  assert.equal(f.read().statusLine.command, 'someone-else');
});

test('node override persists across option syncs; bad overrides rejected', async () => {
  const e = env({});
  await assert.rejects(e.api.routes['POST /install']({ body: { node: 'node' } }), err => err.status === 400);
  await e.api.routes['POST /install']({ body: { node: process.execPath } });
  e.setOptions({ details: true });
  await e.api.onOptions();
  assert.ok(e.read().statusLine.command.startsWith(process.execPath.includes(' ') ? `'${process.execPath}'` : process.execPath));
  assert.match(e.read().statusLine.command, /--details$/);
});

test('invalid or symlinked settings are never rewritten', async () => {
  const bad = env('{ not json');
  await assert.rejects(bad.api.routes['POST /install']({ body: { force: true } }), err => err.code === 'invalid-json');
  assert.equal(readFileSync(bad.file, 'utf8'), '{ not json');
  assert.match((await bad.api.routes['GET /status']()).error, /not valid JSON/);

  const arr = env('[1,2]');
  await assert.rejects(arr.api.routes['POST /install']({ body: {} }), err => err.code === 'invalid-json');

  const link = env();
  const real = join(link.home, 'dotfiles.json');
  writeFileSync(real, '{}');
  mkdirSync(join(link.home, '.gemini', 'antigravity-cli'), { recursive: true });
  symlinkSync(real, link.file);
  await assert.rejects(link.api.routes['POST /install']({ body: {} }), err => err.code === 'unsafe-path');
  assert.equal(readFileSync(real, 'utf8'), '{}');
});

test('ownership is recognised even if the backup was lost', async () => {
  const e = env({});
  await e.api.routes['POST /install']({ body: {} });
  const lc = createLifecycle({ home: e.home, dataDir: mkdtempSync(join(tmpdir(), 'ptmod-cli-data2-')), script: SCRIPT, resolveNode: () => NODE, platform: 'darwin' });
  assert.equal(lc.status().installed, true);
  const un = await lc.uninstall();
  assert.equal(un.removed, true);
  assert.deepEqual(e.read(), {});
});

test('preview route and node discovery', async () => {
  const e = env({});
  const { text } = await e.api.routes['GET /preview']();
  assert.match(text, /上下文 44\.2%/);
  assert.doesNotMatch(text, /\x1b\[/);
  assert.equal(findNode({ execPath: process.execPath }), process.execPath);
  assert.throws(() => findNode({ execPath: '/x/Antigravity Helper', env: { PATH: '' } }), /not found/);
});
