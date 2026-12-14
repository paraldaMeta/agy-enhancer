import test from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, readFileSync, statSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { changeInstallation, editConfig } from '../lib/installation.mjs';
import { PLUGIN_ID } from '../lib/paths.mjs';
import { uninstall } from '../scripts/uninstall.mjs';
import { fixture, put, read } from './helpers/installation.mjs';
import { importSurface } from '../lib/core.mjs';

test('install preserves BOM-encoded settings, other plugins and mode; idempotent updates skip config', t => {
  const f = fixture(t);
  const old = { plugins: { other: { enabled: true } }, sidecars: { other: { id: 2 } }, userSettings: { theme: 'x' } };
  put(f.cfg, '\uFEFF' + JSON.stringify(old));
  chmodSync(f.cfg, 0o600);
  f.deploy();
  assert.deepEqual(read(f.cfg), { ...old, plugins: { ...old.plugins, [PLUGIN_ID]: { enabled: true } } });
  const inode = statSync(f.cfg).ino;
  f.deploy();
  assert.equal(statSync(f.cfg).ino, inode);
  if (process.platform !== 'win32') assert.equal(statSync(f.cfg).mode & 0o777, 0o600);
  uninstall(f);
  assert.deepEqual(read(f.cfg), old);
});

test('invalid host configuration cannot replace files, even on uninstall', t => {
  const f = fixture(t);
  f.deploy();
  const canary = join(f.target, 'existing');
  put(canary, 'previous');
  for (const bad of ['{"other":', 'null', '[]', '{"plugins":[]}', '{"plugins":null}', '']) {
    put(f.cfg, bad);
    assert.throws(f.deploy, /config.json/);
    assert.throws(() => uninstall(f), /config.json/);
    assert.equal(readFileSync(f.cfg, 'utf8'), bad);
    assert.equal(readFileSync(canary, 'utf8'), 'previous');
  }
});

test('staging failures and late concurrent edits preserve the old tree and the concurrent config', t => {
  const f = fixture(t);
  f.deploy();
  const previous = join(f.target, 'previous');
  put(previous, 'original');
  const cfg = editConfig(f.home);
  put(f.cfg, { plugins: { other: {} } });
  assert.throws(() => cfg.save(), /changed/);
  assert.throws(() => changeInstallation({ home: f.home, prepare() { throw Error('staging failed'); } }), /staging failed/);
  assert.throws(() => changeInstallation({ home: f.home, prepare(stage) { put(join(stage, 'new'), 'next'); },
    beforeSwap() { put(f.cfg, { plugins: { newTool: { enabled: true } } }); } }), /changed/);
  assert.equal(readFileSync(previous, 'utf8'), 'original');
  assert.deepEqual(read(f.cfg), { plugins: { newTool: { enabled: true } } });
});

test('host config symlinks fail closed', t => {
  const f = fixture(t);
  const real = join(f.home, 'dotfile.json');
  put(real, { plugins: {} });
  put(join(f.plugins, 'other/plugin.json'), { name: 'other' });
  symlinkSync(real, f.cfg);
  assert.throws(f.deploy, /non-regular/);
  assert.deepEqual(read(real), { plugins: {} });
});

for (const id of ['cli-hud', 'cli-statusline']) {
  test('whole plugin purge restores the previous CLI command for ' + id, async t => {
    const f = fixture(t);
    f.deploy();
    const core = f.core();
    const mod = core.modules.find(m => m.id === id);
    const factory = await importSurface(mod, 'api');
    const api = factory(core.baseCtx(mod));
    const original = { statusLine: { type: 'command', command: 'existing' }, other: true };
    put(f.cli, original);
    await api.routes['POST /install']({ body: { force: true, node: process.execPath } });
    assert.ok(read(f.cli).statusLine.command.includes(f.target) || process.platform === 'win32');
    uninstall({ ...f, purge: true });
    assert.deepEqual(read(f.cli), original);
    assert.equal(existsSync(core.dir), false);
    assert.equal(existsSync(f.target), false);
  });
}

test('a damaged CLI backup prevents a destructive purge', async t => {
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  const mod = core.modules.find(m => m.id === 'cli-statusline');
  const ctx = core.baseCtx(mod);
  const api = (await importSurface(mod, 'api'))(ctx);
  await api.routes['POST /install']({ body: { node: process.execPath } });
  const backup = join(ctx.dataDir, 'statusline-backup.json');
  put(backup, '{');
  assert.throws(() => uninstall({ ...f, purge: true }), /backup/);
  assert.ok(existsSync(backup) && existsSync(f.target));
});

test('file-only update keeps host bytes, module settings and Powertools intact', async t => {
  const { install } = await import('../scripts/install.mjs');
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  core.settings.update('fast-batch', { enabled: true });
  const pt = join(f.plugins, 'agy-powertools/plugin.json');
  put(pt, { name: 'agy-powertools', version: '2.20.6' });
  const host = '  ' + JSON.stringify({ plugins: { 'agy-powertools': {}, [PLUGIN_ID]: { enabled: true } } }) + '\n';
  put(f.cfg, host);
  const before = [f.cfg, core.settings.path, pt].map(p => [p, statSync(p).ino, readFileSync(p)]);
  install({ ...f, enable: false });
  for (const [p, inode, bytes] of before) {
    assert.equal(statSync(p).ino, inode);
    assert.deepEqual(readFileSync(p), bytes);
  }
  assert.ok(read(join(f.target, 'hooks.json'))['ptmod-plus/dispatch'].SessionStart);
  for (const rel of ['agy-fast/dist/updater.mjs', 'agy-fast/dist/benchmark.mjs', 'agy-dart/hooks/pre-tool-use.mjs']) {
    assert.equal(existsSync(join(f.target, 'vendors', rel)), false);
  }
  for (const name of ['agy-fast', 'agy-dart', 'agy-hud']) {
    assert.ok(existsSync(join(f.target, 'vendors', name, 'LICENSE')));
  }
});

test('module writes preserve unknown preferences and reject malformed input', t => {
  const f = fixture(t);
  f.deploy();
  const { settings } = f.core();
  put(settings.path, { future: 2, modules: { other: { enabled: true }, rewind: { options: { extra: 'ok' } } } });
  settings.update('rewind', { enabled: true });
  const saved = read(settings.path);
  assert.equal(saved.future, 2);
  assert.equal(saved.modules.other.enabled, true);
  assert.equal(saved.modules.rewind.options.extra, 'ok');
  put(settings.path, '{"modules":');
  assert.throws(() => settings.update('rewind', { enabled: false }), /Invalid/);
  assert.equal(readFileSync(settings.path, 'utf8'), '{"modules":');
});
