import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createCore } from '../../lib/core.mjs';
import { PLUGIN_ID } from '../../lib/paths.mjs';
import { install } from '../../scripts/install.mjs';

export function read(file) { return JSON.parse(readFileSync(file, 'utf8')); }
export function put(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof value === 'string' ? value : JSON.stringify(value));
}
export function fixture(t) {
  const home = mkdtempSync(join(tmpdir(), 'plus-test-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const cfg = join(home, '.gemini/config/config.json');
  const plugins = join(home, '.gemini/config/plugins');
  const data = join(home, '.gemini/antigravity/plugin_data');
  const target = join(plugins, PLUGIN_ID);
  const cli = join(home, '.gemini/antigravity-cli/settings.json');
  const env = { PATH: process.env.PATH, PTMOD_PLUS_DART_NODE: process.env.PTMOD_PLUS_DART_NODE, HOME: home, USERPROFILE: home, SystemRoot: process.env.SystemRoot,
    TMPDIR: home, TMP: home, TEMP: home, XDG_CACHE_HOME: join(home, 'cache'), XDG_CONFIG_HOME: join(home, 'config'),
    AGY_DART_DISABLE_COMPILE_CACHE: '1', AGY_FAST_AUTO_UPDATE: 'off' };
  const deploy = () => install({ home, env });
  const core = () => createCore({ root: target, home, env });
  return { home, cfg, plugins, target, data, cli, env, deploy, core };
}
