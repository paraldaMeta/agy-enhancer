import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { readJson, writeJsonAtomic } from '../lib/atomic-fs.mjs';
import { dataDir, hostConfigFile, PLUGIN_ID, pluginsDir } from '../lib/paths.mjs';

export function uninstall({ home, env, purge = false } = {}) {
  rmSync(join(pluginsDir({ home }), PLUGIN_ID), { recursive: true, force: true });
  const cfgPath = hostConfigFile({ home });
  const cfg = readJson(cfgPath, null);
  if (cfg?.plugins?.[PLUGIN_ID]) {
    delete cfg.plugins[PLUGIN_ID];
    writeJsonAtomic(cfgPath, cfg, { mode: 0o644 });
  }
  if (purge) rmSync(dataDir({ home, env }), { recursive: true, force: true });
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  uninstall({ purge: process.argv.includes('--purge') });
  process.stdout.write(`Removed ${PLUGIN_ID}. Restart Antigravity to unload it.\n`);
}
