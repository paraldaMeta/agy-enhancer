import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLifecycle, findNode, nodeOverride } from '../../lib/cli.mjs';

const SCRIPT = join(fileURLToPath(new URL('../../vendors/agy-hud/dist/agy-hud.js', import.meta.url)));

export default function createApi(ctx, deps = {}) {
  const lc = createLifecycle({
    home: deps.home || ctx.home || homedir(),
    dataDir: join(ctx.dataDir, 'cli-hud'),
    script: SCRIPT,
    resolveNode: deps.resolveNode || (() => findNode()),
    platform: deps.platform || process.platform,
    name: 'ptmod-plus-cli-hud',
    flagsFor: () => []
  });

  return {
    deactivate: () => lc.uninstall(),
    routes: {
      'GET /status': async () => lc.status({}),
      'POST /install': async ({ body }) => lc.install({ force: body?.force === true, options: {}, node: nodeOverride(body?.node) }),
      'POST /uninstall': async () => lc.uninstall()
    }
  };
}