import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { diagnose } from '../lib/conflicts.mjs';
import { createCore, mergeHookOutputs } from '../lib/core.mjs';
import { coerceOptions, loadModules, validateManifest } from '../lib/registry.mjs';

function fakeHome({ plugins = {}, ptSettings } = {}) {
  const home = mkdtempSync(join(tmpdir(), 'ptmod-home-'));
  const pdir = join(home, '.gemini', 'config', 'plugins');
  mkdirSync(pdir, { recursive: true });
  const flags = {};
  for (const [id, enabled] of Object.entries(plugins)) {
    mkdirSync(join(pdir, id), { recursive: true });
    writeFileSync(join(pdir, id, 'plugin.json'), JSON.stringify({ name: id, version: '9.9.9' }));
    flags[id] = { enabled };
  }
  writeFileSync(join(home, '.gemini', 'config', 'config.json'), JSON.stringify({ plugins: flags }));
  if (ptSettings) {
    const d = join(home, '.gemini', 'antigravity', 'plugin_data', 'agy-powertools');
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'settings.json'), JSON.stringify(ptSettings));
  }
  return home;
}

test('every shipped module manifest is valid and has its surface files', () => {
  const mods = loadModules();
  assert.ok(mods.length >= 1);
  const ids = new Set();
  for (const m of mods) {
    assert.ok(!ids.has(m.id), `duplicate ${m.id}`);
    ids.add(m.id);
  }
});

test('manifest validation rejects bad licenses and surfaces', () => {
  const base = { id: 'x-mod', wave: 1, name: { 'zh-CN': 'x', en: 'x' }, source: [{ repo: 'https://github.com/a/b', license: 'MIT' }] };
  assert.doesNotThrow(() => validateManifest(base, 'x-mod'));
  assert.throws(() => validateManifest({ ...base, source: [{ repo: 'https://github.com/a/b', license: 'GPL-3.0' }] }, 'x-mod'));
  assert.throws(() => validateManifest({ ...base, surfaces: { page: '../evil.js' } }, 'x-mod'));
  assert.throws(() => validateManifest({ ...base, hookEvents: ['Stop'] }, 'x-mod'));
});

test('option coercion clamps and filters', () => {
  const mod = { options: { n: { type: 'number', default: 5, min: 1, max: 10 }, e: { type: 'enum', values: ['a', 'b'], default: 'a' } } };
  assert.deepEqual(coerceOptions(mod, { n: 99, e: 'zzz' }), { n: 10, e: 'a' });
});

test('overlapping plugin blocks module and is reported', () => {
  const home = fakeHome({ plugins: { 'agy-powertools': true, 'agy-claude-style': true }, ptSettings: { language: 'zh-CN' } });
  const mods = [{ id: 'hide-on-close', conflictsWith: ['agy-claude-style'], powertoolsKeys: [], keys: [], platforms: null }];
  const d = diagnose({ modules: mods, settings: { modules: { 'hide-on-close': { enabled: true } } }, home });
  assert.equal(d.blocked['hide-on-close'][0].plugin, 'agy-claude-style');
  assert.ok(d.findings.some(f => f.code === 'overlapping-plugin'));
  assert.equal(d.powertools.installed, true);
});

test('module suspends itself once Powertools ships the same setting', () => {
  const home = fakeHome({ plugins: { 'agy-powertools': true }, ptSettings: { hideOnClose: true } });
  const mods = [{ id: 'hide-on-close', conflictsWith: [], powertoolsKeys: ['hideOnClose'], keys: [], platforms: null }];
  const d = diagnose({ modules: mods, settings: { modules: {} }, home });
  assert.equal(d.blocked['hide-on-close'][0].code, 'powertools-native');
});

test('settings default to disabled and persist', () => {
  const home = fakeHome({ plugins: { 'agy-powertools': true } });
  const dir = mkdtempSync(join(tmpdir(), 'ptmod-data-'));
  const core = createCore({ dir, home, env: {} });
  const id = core.modules[0].id;
  assert.equal(core.effectiveConfig().modules[id].enabled, false);
  core.settings.update(id, { enabled: true });
  const again = createCore({ dir, home, env: {} });
  assert.equal(again.settings.module(id).enabled, true);
});

test('hook outputs merge and termination wins', () => {
  const out = mergeHookOutputs([
    { injectSteps: [{ systemMessage: { systemMessage: 'a' } }] },
    null,
    { injectSteps: [{ errorMessage: { userMessage: 'b' } }], terminationBehavior: 'terminate' }
  ]);
  assert.equal(out.injectSteps.length, 2);
  assert.equal(out.terminationBehavior, 'terminate');
});
