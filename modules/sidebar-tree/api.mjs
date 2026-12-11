// Pinned-project validation adapted from heekkll/AgyThemeOverview preferences.mjs
// (MIT, Copyright (c) 2026 imhanjie).
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const MAX_PINNED = 50;
const ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_BYTES = 64_000;

export function validatePinned(list) {
  if (!Array.isArray(list) || list.length > MAX_PINNED || !list.every(id => typeof id === 'string' && ID_RE.test(id))) {
    throw new Error('Invalid pinned projects.');
  }
  return [...new Set(list)];
}

export function createTreeStore(dir) {
  const file = join(dir, 'sidebar-tree.json');
  let chain = Promise.resolve();

  async function read() {
    try {
      const info = await stat(file);
      if (info.size > MAX_BYTES) throw new Error('Sidebar preferences are too large.');
      const data = JSON.parse(await readFile(file, 'utf8'));
      if (data?.version !== 1) throw new Error('Unsupported sidebar preferences.');
      return { version: 1, pinned: validatePinned(data.pinned ?? []) };
    } catch (err) {
      if (err.code === 'ENOENT') return { version: 1, pinned: [] };
      throw err;
    }
  }

  async function write(next) {
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.sidebar-tree-${process.pid}-${Date.now()}.tmp`);
    try {
      const fh = await open(tmp, 'w', 0o600);
      try {
        await fh.writeFile(JSON.stringify(next, null, 2) + '\n');
        await fh.sync();
      } finally {
        await fh.close();
      }
      await rename(tmp, file);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    return next;
  }

  function serial(fn) {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  }

  return {
    file,
    read: () => serial(read),
    set: pinned => serial(() => write({ version: 1, pinned: validatePinned(pinned) })),
    toggle: (projectId, want) => serial(async () => {
      if (!ID_RE.test(projectId || '')) throw new Error('Invalid project identifier.');
      const current = await read();
      const has = current.pinned.includes(projectId);
      const pin = typeof want === 'boolean' ? want : !has;
      if (pin === has) return current;
      const pinned = pin ? [...current.pinned, projectId] : current.pinned.filter(id => id !== projectId);
      return write({ version: 1, pinned: validatePinned(pinned) });
    })
  };
}

export default function createApi(ctx) {
  const store = createTreeStore(ctx.dataDir);
  const changed = next => {
    ctx.emit?.('changed', next);
    return next;
  };
  return {
    rpc: {
      async get() {
        return store.read();
      },
      async toggle(payload) {
        return changed(await store.toggle(payload?.projectId, payload?.pinned));
      },
      async set(payload) {
        return changed(await store.set(payload?.pinned));
      }
    },
    routes: {
      'GET /pinned': async () => store.read()
    }
  };
}
