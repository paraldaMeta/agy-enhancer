import { spawn } from 'node:child_process';
import { dirname, join } from 'node:path';
import { createLibrary } from './library.mjs';

// Raw responses use the proposed framework contract: { $raw: { contentType, body, filename, csp } }.
const IMAGE_CSP = "default-src 'none'; style-src 'unsafe-inline'";

export function systemCommand(action, path, { platform = process.platform, env = process.env } = {}) {
  if (platform === 'darwin') return action === 'reveal' ? ['/usr/bin/open', ['-R', path]] : ['/usr/bin/open', [path]];
  if (platform === 'win32') {
    const explorer = join(env.SystemRoot || env.windir || 'C:\\Windows', 'explorer.exe');
    return action === 'reveal' ? [explorer, ['/select,', path]] : [explorer, [path]];
  }
  return ['xdg-open', [action === 'reveal' ? dirname(path) : path]];
}

function queryOf(url) {
  const p = url?.searchParams || new URLSearchParams();
  return {
    query: p.get('q') || '',
    type: p.get('type') || 'all',
    source: p.get('source') || 'all',
    conversationId: p.get('conversation') || '',
    since: Number(p.get('since')) || 0,
    until: Number(p.get('until')) || 0,
    favorites: p.get('favorites') === '1',
    sort: p.get('sort') || 'newest',
    offset: Number(p.get('offset')) || 0,
    limit: Number(p.get('limit')) || 100,
    refresh: p.get('refresh') === '1'
  };
}

const publicError = err => (['tooLarge', 'unsupported'].includes(err?.message) ? err.message : 'unavailable');

export default function createApi(ctx, { spawnImpl = spawn, platform = process.platform, env = process.env, library } = {}) {
  const lib = library || createLibrary({ brainDir: ctx.brainDir, dataDir: ctx.dataDir, getOptions: ctx.getOptions });

  const guard = fn => async (...args) => {
    try {
      return await fn(...args);
    } catch (err) {
      const code = publicError(err);
      throw Object.assign(new Error(code), { status: { unavailable: 404, tooLarge: 413, unsupported: 415 }[code] });
    }
  };

  const launch = action => guard(async ({ body }) => {
    const { entry } = await lib.resolveEntry(body?.id);
    const [cmd, args] = systemCommand(action, entry.path, { platform, env });
    const child = spawnImpl(cmd, args, { shell: false, detached: true, stdio: 'ignore', windowsHide: true });
    child.on?.('error', err => ctx.log?.(`${action} failed: ${err.message}`));
    child.unref?.();
    return { opened: true };
  });

  const routes = {
    'GET /list': guard(({ url }) => lib.list(queryOf(url))),
    'GET /item': guard(async ({ url }) => ({ item: await lib.item(url.searchParams.get('id')) })),
    'GET /text': guard(({ url }) => lib.readText(url.searchParams.get('id'))),
    'GET /file': guard(async ({ url }) => {
      const { entry, contentType, body } = await lib.readFile(url.searchParams.get('id'));
      return { $raw: { contentType, body, filename: entry.name, ...(entry.extension === 'svg' ? { csp: IMAGE_CSP } : {}) } };
    }),
    'POST /open': launch('open'),
    'POST /reveal': launch('reveal'),
    'POST /favorite': guard(({ body }) => lib.favorite(body?.id, body?.value)),
    'POST /refresh': guard(() => lib.list({ refresh: true, limit: 1 }))
  };

  return {
    routes,
    rpc: {
      list: payload => lib.list(payload || {}),
      item: payload => lib.item(payload?.id)
    },
    async start() {},
    async stop() { lib.reset(); },
    onOptions() { lib.reset(); }
  };
}
