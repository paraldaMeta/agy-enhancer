import { cpSync, existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { readJson, writeJsonAtomic } from '../lib/atomic-fs.mjs';
import { hostConfigFile, PLUGIN_ID, pluginRoot, pluginsDir } from '../lib/paths.mjs';

const SHIP = ['plugin.json', 'package.json', 'hooks.json', 'mcp_config.json', 'subagent-adapter.json', 'LICENSE', 'NOTICE.md', 'lib', 'page', 'scripts', 'sidecars', 'modules', 'skills', 'adapters', 'vendors'];
const SKIP_FILE = /\.test\.mjs$|(^|\/)fixtures\//;

export function install({ root = pluginRoot(), home, enable = true } = {}) {
  const target = join(pluginsDir({ home }), PLUGIN_ID);
  const staging = `${target}.staging-${process.pid}`;
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  for (const entry of SHIP) {
    const src = join(root, entry);
    if (!existsSync(src)) continue;
    cpSync(src, join(staging, entry), {
      recursive: true,
      filter: p => !SKIP_FILE.test(relative(root, p)) && !(statSync(p).isDirectory() && /node_modules$/.test(p))
    });
  }
  rmSync(target, { recursive: true, force: true });
  cpSync(staging, target, { recursive: true });
  rmSync(staging, { recursive: true, force: true });

  if (enable) {
    const cfgPath = hostConfigFile({ home });
    const cfg = readJson(cfgPath, {}) || {};
    cfg.plugins = cfg.plugins || {};
    cfg.plugins[PLUGIN_ID] = { ...(cfg.plugins[PLUGIN_ID] || {}), enabled: true };
    writeJsonAtomic(cfgPath, cfg, { mode: 0o644 });
  }
  return { target, files: readdirSync(target) };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const { target } = install({ enable: !process.argv.includes('--no-enable') });
  process.stdout.write(`Installed ${PLUGIN_ID} to ${target}\nRestart Antigravity, then open the "Agy Enhancer" side pane and enable modules.\n`);
}
