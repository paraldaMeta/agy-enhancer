// Install logic adapted from wycocoyu/agy-context-dashboard manage.py install-cli / cli/lifecycle.py
// (MIT, Copyright (c) 2026 AG Pulse contributors).
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { createLifecycle, findNode, nodeOverride } from '../../lib/cli.mjs';
import { previewPayload, renderStatus } from './statusline.mjs';

export const SCRIPT = fileURLToPath(new URL('./statusline.mjs', import.meta.url));

export { findNode };

export default function createApi(ctx, { home = ctx.home || homedir(), resolveNode = () => findNode(), platform = process.platform, script = SCRIPT } = {}) {
  const lc = createLifecycle({ home, dataDir: ctx.dataDir, script, resolveNode, platform });

  const cliOptions = () => {
    const o = ctx.getOptions?.() || {};
    return {
      language: o.language && o.language !== 'auto' ? o.language : null,
      details: Boolean(o.details),
      showQuota: o.showQuota !== false,
      hideClaude: Boolean(o.hideClaude),
      showModel: Boolean(o.showModel),
      resetTime: o.resetTime === 'exact' ? 'exact' : 'countdown'
    };
  };


  return {
    routes: {
      'GET /status': async () => lc.status(cliOptions()),
      'GET /preview': async () => {
        const o = cliOptions();
        const text = renderStatus(previewPayload(), {
          language: o.language || ctx.lang?.() || 'en',
          width: 90,
          details: o.details,
          'hide-claude': o.hideClaude,
          'show-model': o.showModel,
          'no-quota': !o.showQuota,
          resetTime: o.resetTime,
          'no-color': true
        }, {});
        return { text };
      },
      'POST /install': async ({ body }) => lc.install({ force: body?.force === true, options: cliOptions(), node: nodeOverride(body?.node) }),
      'POST /uninstall': async () => lc.uninstall()
    },
    deactivate: () => lc.uninstall(),
    async onOptions() {
      try { await lc.sync(cliOptions()); } catch (err) { ctx.log?.('statusLine sync failed', err.message); }
    }
  };
}
