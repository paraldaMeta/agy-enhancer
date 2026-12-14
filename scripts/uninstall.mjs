import { rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename } from 'node:path';
import { pathToFileURL } from 'node:url';
import { restoreCli } from '../lib/cli.mjs';
import { changeInstallation } from '../lib/installation.mjs';
import { dataDir, PLUGIN_ID } from '../lib/paths.mjs';

export function uninstall({ home = homedir(), env = process.env, purge = false } = {}) {
  const dir = dataDir({ home, env });
  if (purge && basename(dir) !== PLUGIN_ID) throw new Error('Refusing to purge an unrelated data directory');
  changeInstallation({ home, remove: true, beforeSwap: target => restoreCli({ home, dir, target }) });
  if (purge) rmSync(dir, { recursive: true, force: true });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  uninstall({ purge: process.argv.includes('--purge') });
  console.log('Removed ' + PLUGIN_ID + '. Reload Antigravity to unload it.');
}
