import { cpSync, existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createCore } from '../lib/core.mjs';
import { changeInstallation } from '../lib/installation.mjs';
import { PLUGIN_ID, pluginRoot } from '../lib/paths.mjs';
import { syncRegistrations } from '../lib/registration.mjs';

const SHIP = ['plugin.json', 'package.json', 'mcp_config.json', 'subagent-adapter.json', 'LICENSE', 'NOTICE.md',
  'lib', 'page', 'scripts', 'sidecars', 'modules', 'adapters', 'vendors'];

export function install({ root = pluginRoot(), home, enable = true, env = process.env } = {}) {
  const target = changeInstallation({ home, updateConfig: enable, prepare(stage) {
    for (const entry of SHIP) {
      cpSync(join(root, entry), join(stage, entry), {
        recursive: true,
        filter(p) {
          if (lstatSync(p).isSymbolicLink()) throw new Error('Unexpected symlink in runtime package');
          const parts = relative(root, p).split(sep);
          if (parts[1] === 'agy-dart' && parts[2] === 'hooks' && parts[3] && parts[3] !== 'compile-cache.mjs') return false;
          if (parts[0] === 'vendors' && parts[1] === 'agy-fast' && ['updater.mjs', 'benchmark.mjs'].includes(parts.at(-1))) return false;
          return !parts.some(x => x === 'fixtures' || x === 'node_modules' || x === 'AGENTS.md' || x.endsWith('.test.mjs'));
        }
      });
    }
    if (JSON.parse(readFileSync(join(stage, 'plugin.json'))).name !== PLUGIN_ID) throw new Error('Invalid plugin manifest');
    for (const file of ['scripts/mcp.mjs', 'sidecars/plus/server.mjs', 'vendors/agy-fast/dist/mcp-server.mjs',
      'vendors/agy-dart/context/server.js', 'vendors/agy-dart/hooks/compile-cache.mjs',
      'vendors/agy-hud/dist/agy-hud.js', 'vendors/agy-hud/package.json', 'scripts/fast-session-start.mjs',
      'scripts/hook.mjs', 'scripts/hook-worker.mjs', 'vendors/agy-fast/dist/session-start.mjs']) {
      if (!existsSync(join(stage, file))) throw new Error('Missing packaged file ' + file);
    }
    const core = createCore({ root: stage, home, env, resolveDart: null });
    if (!core.modules.length) throw new Error('Missing modules');
    syncRegistrations(core, stage);
  } });
  return { target, files: readdirSync(target) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { target } = install({ enable: !process.argv.includes('--no-enable') });
  console.log('Installed ' + PLUGIN_ID + ' to ' + target + '. Reload Antigravity to pick up the new package.');
}
