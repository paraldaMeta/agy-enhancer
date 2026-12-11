// Adapted from L245T/antigravity-plugin common/daemon.cjs and common/workspace-preferences.cjs
// (0BSD, Copyright (c) 2026 Antigravity Plugin contributors).
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const ICON_NAMES = Object.freeze([
  'folder', 'terminal', 'code', 'monitor', 'server', 'chip', 'cloud', 'robot', 'settings', 'wrench', 'briefcase', 'book',
  'notebook', 'graduation', 'pencil', 'pen', 'music', 'film', 'atom', 'palette', 'stethoscope', 'puzzle', 'leaf', 'shopping',
  'chart', 'money', 'dumbbell', 'scales', 'globe', 'plane', 'heart', 'paw', 'flask', 'brain', 'flower', 'home', 'camera',
  'phone', 'shield', 'rocket', 'gamepad', 'coffee', 'bicycle', 'lightbulb', 'flag', 'tree', 'mail', 'star'
]);
const ICONS = new Set(ICON_NAMES);
export const PROJECT_ID_RE = /^[a-zA-Z0-9_-]{1,160}$/;
const MAX_PROJECTS = 10000;
const MAX_BYTES = 2_000_000;

export function validStyle(value) {
  if (value === null) return null;
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Invalid appearance.');
  if (!['icon', 'emoji'].includes(value.kind)) throw new Error('Invalid icon type.');
  if (!ICONS.has(value.icon)) throw new Error('Unknown icon.');
  if (typeof value.emoji !== 'string' || !value.emoji.trim() || Array.from(value.emoji).length > 16 || /[\u0000-\u001f\u007f]/.test(value.emoji)) {
    throw new Error('Invalid emoji.');
  }
  if (value.color !== null && value.color !== undefined && (typeof value.color !== 'string' || !/^#[\da-f]{6}$/i.test(value.color))) {
    throw new Error('Invalid color.');
  }
  return { kind: value.kind, icon: value.icon, emoji: value.emoji, color: value.color ? value.color.toLowerCase() : null };
}

export function validateConfig(data) {
  if (data?.version !== 1 || !data.projects || typeof data.projects !== 'object' || Array.isArray(data.projects)) {
    throw new Error('Unsupported appearance configuration.');
  }
  if (Object.keys(data.projects).length > MAX_PROJECTS) throw new Error('Too many project styles.');
  const next = { version: 1, projects: {} };
  for (const [id, value] of Object.entries(data.projects)) {
    if (!PROJECT_ID_RE.test(id)) throw new Error('Invalid project identifier in configuration.');
    const style = validStyle(value);
    if (style) next.projects[id] = style;
  }
  return next;
}

export function createProjectStore(dir) {
  const file = join(dir, 'projects.json');
  let chain = Promise.resolve();

  async function read() {
    try {
      const info = await stat(file);
      if (info.size > MAX_BYTES) throw new Error('Configuration is too large.');
      return validateConfig(JSON.parse(await readFile(file, 'utf8')));
    } catch (err) {
      if (err.code === 'ENOENT') return { version: 1, projects: {} };
      throw err;
    }
  }

  async function write(next) {
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.projects-${process.pid}-${Date.now()}.tmp`);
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
  }

  function serial(fn) {
    const run = chain.then(fn);
    chain = run.catch(() => {});
    return run;
  }

  return {
    file,
    read: () => serial(read),
    set(projectId, style) {
      return serial(async () => {
        if (!PROJECT_ID_RE.test(projectId || '')) throw new Error('Invalid project identifier.');
        const current = await read();
        const next = { version: 1, projects: { ...current.projects } };
        const clean = validStyle(style ?? null);
        if (clean) next.projects[projectId] = clean;
        else delete next.projects[projectId];
        await write(next);
        return next;
      });
    }
  };
}

export default function createApi(ctx) {
  const store = createProjectStore(ctx.dataDir);
  return {
    rpc: {
      async get() {
        return store.read();
      },
      async set(payload) {
        const next = await store.set(payload?.projectId, payload?.style ?? null);
        ctx.emit?.('changed', next);
        return next;
      }
    },
    routes: {
      'GET /projects': async () => store.read()
    }
  };
}
