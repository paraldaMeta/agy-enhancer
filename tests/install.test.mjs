import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { install } from '../scripts/install.mjs';
import { uninstall } from '../scripts/uninstall.mjs';

test('install copies runtime files, registers only our key, uninstall reverts', () => {
  const home = mkdtempSync(join(tmpdir(), 'ptmod-inst-'));
  mkdirSync(join(home, '.gemini', 'config', 'plugins', 'agy-powertools'), { recursive: true });
  writeFileSync(join(home, '.gemini', 'config', 'plugins', 'agy-powertools', 'plugin.json'), '{"name":"agy-powertools"}');
  const cfgPath = join(home, '.gemini', 'config', 'config.json');
  writeFileSync(cfgPath, JSON.stringify({ plugins: { 'agy-powertools': { enabled: true } }, userSettings: { a: 1 } }));

  const { target } = install({ home });
  assert.ok(existsSync(join(target, 'plugin.json')));
  assert.ok(existsSync(join(target, 'sidecars', 'plus', 'server.mjs')));
  assert.ok(!existsSync(join(target, 'tests')));
  const cfg = JSON.parse(readFileSync(cfgPath, 'utf8'));
  assert.deepEqual(cfg.plugins['agy-powertools'], { enabled: true });
  assert.equal(cfg.plugins['agy-powertools-mods-plus'].enabled, true);
  assert.deepEqual(cfg.userSettings, { a: 1 });
  assert.equal(readFileSync(join(home, '.gemini', 'config', 'plugins', 'agy-powertools', 'plugin.json'), 'utf8'), '{"name":"agy-powertools"}');

  uninstall({ home, env: {} });
  assert.ok(!existsSync(target));
  assert.equal(JSON.parse(readFileSync(cfgPath, 'utf8')).plugins['agy-powertools-mods-plus'], undefined);
});
