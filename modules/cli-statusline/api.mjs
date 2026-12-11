// Install logic adapted from wycocoyu/agy-context-dashboard manage.py install-cli / cli/lifecycle.py
// (MIT, Copyright (c) 2026 AG Pulse contributors).
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createLifecycle } from './lifecycle.mjs';
import { previewPayload, renderStatus } from './statusline.mjs';

export const SCRIPT = fileURLToPath(new URL('./statusline.mjs', import.meta.url));

const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };

export function findNode({ execPath = process.execPath, env = process.env, platform = process.platform } = {}) {
  if (/^node(?:\.exe)?$/i.test(basename(execPath)) && isFile(execPath)) return execPath;
  const names = platform === 'win32' ? ['node.exe'] : ['node'];
  for (const dir of String(env.PATH || env.Path || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    for (const name of names) if (isFile(join(dir, name))) return join(dir, name);
  }
  throw Object.assign(new Error('Node.js 20+ not found on PATH; pass an absolute node path'), { status: 400 });
}

export default function createApi(ctx, { home = homedir(), resolveNode = () => findNode(), platform = process.platform, script = SCRIPT } = {}) {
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

  const nodeOverride = raw => {
    if (raw === undefined || raw === null || raw === '') return null;
    if (typeof raw !== 'string' || !isAbsolute(raw) || !existsSync(raw)) throw Object.assign(new Error('node must be an absolute path to an existing executable'), { status: 400 });
    return raw;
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
    async onOptions() {
      try { await lc.sync(cliOptions()); } catch (err) { ctx.log?.('statusLine sync failed', err.message); }
    }
  };
}
