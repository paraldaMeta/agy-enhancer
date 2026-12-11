// Adapted from L245T/antigravity-plugin common/library.cjs
// Copyright (c) 2026 Antigravity Plugin contributors — BSD Zero Clause License (0BSD)
//
// Read-only artifact discovery over ~/.gemini/antigravity/brain. Never edits the
// official profile or transcripts; the only writes go to the module's dataDir.
import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import { basename, extname, isAbsolute, join, relative, resolve } from 'node:path';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';

export const TYPES = Object.freeze({
  images: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'],
  documents: ['md', 'markdown', 'txt', 'tex', 'rtf', 'docx', 'odt'],
  data: ['csv', 'tsv', 'json', 'yaml', 'yml', 'xlsx', 'ods'],
  presentations: ['pptx', 'odp'],
  pdf: ['pdf'],
  models: ['glb', 'gltf', 'stl', 'obj', 'ply'],
  interactive: ['html', 'htm'],
  media: ['mp4', 'webm', 'mp3', 'wav', 'ogg', 'm4a']
});

const TEXT_EXT = new Set(['md', 'markdown', 'txt', 'tex', 'csv', 'tsv', 'json', 'yaml', 'yml']);
const MIME = Object.freeze({
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif',
  avif: 'image/avif', bmp: 'image/bmp', svg: 'image/svg+xml', pdf: 'application/pdf',
  mp4: 'video/mp4', webm: 'video/webm', mp3: 'audio/mpeg', wav: 'audio/wav', ogg: 'audio/ogg', m4a: 'audio/mp4'
});

const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const ID_RE = /^[a-f0-9]{32}$/;
export const MAX_FILE = 25 * 1024 * 1024;
export const MAX_TEXT = 1024 * 1024;
const MAX_TRANSCRIPT = 16 * 1024 * 1024;
const MAX_LINE = 2 * 1024 * 1024;
const MAX_DIR_ENTRIES = 2000;
const MAX_DEPTH = 5;
const INDEX_VERSION = 1;

export function category(file) {
  const ext = extname(String(file)).slice(1).toLowerCase();
  return Object.keys(TYPES).find(k => TYPES[k].includes(ext)) || null;
}

export function previewKind(ext) {
  if (TEXT_EXT.has(ext)) return 'text';
  if (ext === 'pdf') return 'pdf';
  if (TYPES.images.includes(ext)) return 'image';
  if (TYPES.media.includes(ext)) return 'media';
  return 'none';
}

export function contentTypeFor(ext) {
  return MIME[ext] || 'application/octet-stream';
}

// Transcript tool args arrive either raw or JSON-encoded ("\"/abs/path\"").
export function parsePathArg(value) {
  if (typeof value !== 'string') return null;
  let v = value.trim();
  if (v.length > 2 && v.startsWith('"') && v.endsWith('"')) {
    try { v = JSON.parse(v); } catch { return null; }
    if (typeof v !== 'string') return null;
  }
  if (!v || v.includes('\0')) return null;
  try {
    if (v.startsWith('file:')) return fileURLToPath(v);
  } catch {
    return null;
  }
  return isAbsolute(v) ? resolve(v) : null;
}

export const idFor = file => createHash('sha256').update(file).digest('hex').slice(0, 32);

export function isInside(root, target) {
  const rel = relative(root, target);
  return Boolean(rel) && !rel.startsWith('..') && !isAbsolute(rel);
}

export function isInsideAny(roots, target) {
  for (const root of roots) {
    if (root && isInside(root, target)) return true;
  }
  return false;
}

async function regular(file, max = Infinity) {
  const s = await fs.lstat(file);
  if (!s.isFile() || s.isSymbolicLink() || s.size > max) throw new Error('unavailable');
  return s;
}

async function readBounded(file, max, expect) {
  const handle = await fs.open(file, 'r');
  try {
    const st = await handle.stat();
    if (!st.isFile() || (expect && (st.ino !== expect.ino || st.dev !== expect.dev))) throw new Error('unavailable');
    const len = Math.min(st.size, max);
    const buf = Buffer.alloc(len);
    let used = 0;
    while (used < len) {
      const { bytesRead } = await handle.read(buf, used, len - used, used);
      if (!bytesRead) break;
      used += bytesRead;
    }
    return { bytes: buf.subarray(0, used), truncated: st.size > max };
  } finally {
    await handle.close();
  }
}

export function filterItems(items, q = {}) {
  const search = String(q.query || '').toLocaleLowerCase().trim();
  const since = Number(q.since) || 0;
  const until = Number(q.until) || 0;
  const out = items.filter(item =>
    (!q.type || q.type === 'all' || item.category === q.type) &&
    (!q.source || q.source === 'all' || item.source === q.source) &&
    (!q.conversationId || item.conversationId === q.conversationId) &&
    (!since || item.modified >= since) &&
    (!until || item.modified <= until) &&
    (!q.favorites || item.favorite) &&
    (!search || [item.name, item.summary, item.conversationId].some(v => v?.toLocaleLowerCase().includes(search))));
  const sort = q.sort || 'newest';
  if (sort === 'oldest') out.sort((a, b) => a.modified - b.modified);
  else if (sort === 'name') out.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
  else if (sort === 'size') out.sort((a, b) => b.size - a.size);
  else out.sort((a, b) => b.modified - a.modified);
  return out;
}

async function writeJsonAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fs.writeFile(tmp, JSON.stringify(data), { mode: 0o600 });
    await fs.rename(tmp, file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

async function readJsonFile(file, max) {
  try {
    await regular(file, max);
    return JSON.parse(await fs.readFile(file, 'utf8'));
  } catch {
    return null;
  }
}

export function createLibrary({
  brainDir,
  dataDir,
  getOptions = () => ({}),
  throttleMs = 20000,
  budgetMs = 15000,
  now = () => Date.now(),
  onScanFolder = () => {}
} = {}) {
  const indexFile = join(dataDir, 'index.json');
  const prefsFile = join(dataDir, 'prefs.json');
  let folders = null;          // uuid -> { sig, entries }
  let entries = new Map();     // id -> entry
  let favorites = new Set();
  let realBrain = null;
  let scanning = null;
  let lastScan = 0;
  let truncated = false;
  let unavailable = false;
  let epoch = 0;
  let workspaceRootsResolved = [];

  const opts = () => {
    const o = getOptions() || {};
    const fromEnv = String(process.env.PTMOD_PLUS_LIBRARY_ROOTS || '')
      .split(/[:\n]+/)
      .map(s => s.trim())
      .filter(Boolean);
    const fromOpt = Array.isArray(o.workspaceRoots) ? o.workspaceRoots.map(String) : [];
    return {
      includeReferenced: o.includeReferenced !== false,
      maxItems: Math.min(20000, Math.max(100, Number(o.maxItems) || 5000)),
      workspaceRoots: [...new Set([...fromOpt, ...fromEnv])]
    };
  };

  async function refreshWorkspaceRoots() {
    const next = [];
    for (const raw of opts().workspaceRoots) {
      try {
        const p = resolve(String(raw));
        next.push(await fs.realpath(p));
      } catch {}
    }
    workspaceRootsResolved = next;
    return next;
  }

  async function loadState() {
    if (folders) return;
    const idx = await readJsonFile(indexFile, 64 * 1024 * 1024);
    folders = new Map();
    if (idx?.version === INDEX_VERSION && idx.folders && typeof idx.folders === 'object') {
      for (const [id, f] of Object.entries(idx.folders)) {
        if (UUID.test(id) && typeof f?.sig === 'string' && Array.isArray(f.entries)) folders.set(id, f);
      }
    }
    const prefs = await readJsonFile(prefsFile, 1024 * 1024);
    favorites = new Set((prefs?.favorites || []).filter(x => typeof x === 'string' && ID_RE.test(x)));
  }

  async function statSig(p) {
    try {
      const s = await fs.lstat(p);
      return s.isSymbolicLink() ? 'L' : `${Math.trunc(s.mtimeMs)}:${s.size}`;
    } catch {
      return '-';
    }
  }

  // Cheap change detector: the folder, its direct files and subfolders, uploads and transcript.
  // Files rewritten in place deeper than one level are picked up on the next forced rescan.
  async function folderSig(folder, includeReferenced) {
    const parts = [await statSig(folder), includeReferenced ? 'r' : 'n'];
    let list = [];
    try { list = await fs.readdir(folder, { withFileTypes: true }); } catch {}
    for (const e of list.slice(0, MAX_DIR_ENTRIES)) {
      if (e.name.startsWith('.') || e.name === 'scratch') continue;
      if (e.isDirectory() || (e.isFile() && (category(e.name) || e.name.endsWith('.metadata.json')))) {
        parts.push(`${e.name}=${await statSig(join(folder, e.name))}`);
      }
    }
    parts.push(await statSig(join(folder, '.user_uploaded')));
    if (includeReferenced) parts.push(await statSig(join(folder, '.system_generated', 'logs', 'transcript.jsonl')));
    return createHash('sha1').update(parts.join('|')).digest('hex');
  }

  async function makeEntry(file, conversationId, source, summary) {
    if (!file || file.includes('\0') || !category(file)) return null;
    try {
      const st = await regular(file);
      const real = await fs.realpath(file);
      if (basename(real) !== basename(file)) return null;
      const ext = extname(real).slice(1).toLowerCase();
      return {
        id: idFor(real),
        name: basename(real),
        path: real,
        category: category(real),
        extension: ext,
        preview: st.size <= MAX_FILE ? previewKind(ext) : 'none',
        size: st.size,
        modified: Math.trunc(st.mtimeMs),
        conversationId: conversationId || null,
        source,
        summary: String(summary || '').slice(0, 500)
      };
    } catch {
      return null;
    }
  }

  async function discover(out, folder, cid, source, depth, ctl) {
    if (depth > MAX_DEPTH || ctl.stop()) return;
    let list;
    try { list = await fs.readdir(folder, { withFileTypes: true }); } catch { return; }
    if (list.length > MAX_DIR_ENTRIES) { truncated = true; list = list.slice(0, MAX_DIR_ENTRIES); }
    for (const e of list) {
      if (ctl.stop()) return;
      if (e.name.startsWith('.') || e.name === 'scratch' || e.isSymbolicLink()) continue;
      const file = join(folder, e.name);
      if (e.isDirectory()) { await discover(out, file, cid, source, depth + 1, ctl); continue; }
      if (!e.isFile() || !category(e.name) || e.name.endsWith('.metadata.json')) continue;
      const meta = await readJsonFile(`${file}.metadata.json`, 65536);
      if (meta?.userFacing === false) continue;
      const entry = await makeEntry(file, cid, source, meta?.summary);
      if (entry && realBrain && isInside(realBrain, entry.path)) out.push(entry);
    }
  }

  async function references(file, ctl) {
    try { await regular(file, MAX_TRANSCRIPT); } catch (err) {
      if (err.message === 'unavailable') truncated = true;
      return [];
    }
    const found = new Set();
    const input = createReadStream(file, { encoding: 'utf8' });
    const lines = createInterface({ input, crlfDelay: Infinity });
    try {
      for await (const line of lines) {
        if (ctl.stop()) break;
        if (line.length > MAX_LINE) continue;
        let d;
        try { d = JSON.parse(line); } catch { continue; }
        for (const t of Array.isArray(d?.tool_calls) ? d.tool_calls : []) {
          if (!/^(?:write_file|write_to_file|edit_file|create_file)$/.test(t?.name || '')) continue;
          const a = t.args || {};
          const p = parsePathArg(a.Path || a.TargetFile || a.path || a.file_path);
          if (p && category(p)) found.add(p);
        }
        if (/assistant|model/i.test(d?.source || '') && typeof d.content === 'string') {
          for (const m of d.content.matchAll(/\]\((file:\/\/\/[^)\n]+|\/[^)\n]+|[A-Za-z]:[\\/][^)\n]+)\)/g)) {
            const p = parsePathArg(m[1]);
            if (p && category(p)) found.add(p);
          }
        }
        if (found.size >= 2000) break;
      }
    } finally {
      lines.close();
      input.destroy();
    }
    return [...found];
  }

  async function scanFolder(id, includeReferenced, ctl) {
    onScanFolder(id);
    const folder = join(realBrain, id);
    const out = [];
    await discover(out, folder, id, 'generated', 0, ctl);
    const uploads = join(folder, '.user_uploaded');
    const up = await fs.lstat(uploads).catch(() => null);
    if (up?.isDirectory() && !up.isSymbolicLink()) await discover(out, uploads, id, 'uploaded', 0, ctl);
    if (includeReferenced) {
      const roots = workspaceRootsResolved.length ? workspaceRootsResolved : await refreshWorkspaceRoots();
      const seen = new Set(out.map(e => e.path));
      for (const p of await references(join(folder, '.system_generated', 'logs', 'transcript.jsonl'), ctl)) {
        if (ctl.stop()) break;
        const entry = await makeEntry(p, id, 'referenced', '');
        // Brain paths not found by discovery are hidden or scratch files; keep them out.
        if (!entry || seen.has(entry.path) || isInside(realBrain, entry.path)) continue;
        if (!roots.length || !isInsideAny(roots, entry.path)) continue;
        seen.add(entry.path);
        out.push(entry);
      }
    }
    return out;
  }

  async function doRefresh(force) {
    const myEpoch = epoch;
    const { includeReferenced, maxItems } = opts();
    const started = now();
    truncated = false;
    unavailable = false;
    let names = [];
    try {
      const root = await fs.lstat(brainDir);
      if (!root.isDirectory() || root.isSymbolicLink()) throw new Error('unavailable');
      realBrain = await fs.realpath(brainDir);
      await refreshWorkspaceRoots();
      names = (await fs.readdir(brainDir, { withFileTypes: true }))
        .filter(d => UUID.test(d.name) && d.isDirectory() && !d.isSymbolicLink())
        .map(d => d.name);
    } catch {
      unavailable = true;
      realBrain = null;
    }
    const ctl = { stop: () => epoch !== myEpoch || now() - started > budgetMs };
    const next = new Map();
    for (const id of names) {
      if (epoch !== myEpoch) return;
      const cached = folders.get(id);
      if (now() - started > budgetMs) {
        truncated = true;
        if (cached) next.set(id, cached);
        continue;
      }
      const sig = await folderSig(join(realBrain, id), includeReferenced);
      if (!force && cached?.sig === sig) { next.set(id, cached); continue; }
      const scanned = await scanFolder(id, includeReferenced, ctl);
      if (ctl.stop()) { truncated = true; if (cached) next.set(id, cached); continue; }
      next.set(id, { sig, entries: scanned });
    }
    if (epoch !== myEpoch) return;
    folders = next;
    const merged = new Map();
    for (const { entries: list } of folders.values()) {
      for (const e of list) {
        if (merged.size >= maxItems) { truncated = true; break; }
        if (!merged.has(e.id)) merged.set(e.id, e);
      }
    }
    entries = merged;
    lastScan = now();
    try {
      await fs.mkdir(dataDir, { recursive: true });
      await writeJsonAtomic(indexFile, { version: INDEX_VERSION, savedAt: lastScan, folders: Object.fromEntries(folders) });
    } catch {
      unavailable = true;
    }
  }

  async function refresh(force = false) {
    await loadState();
    if (scanning) {
      await scanning;
      if (!force) return;
    }
    if (!force && lastScan && now() - lastScan < throttleMs) return;
    const job = scanning = doRefresh(force);
    try { await job; } finally { if (scanning === job) scanning = null; }
  }

  const withFav = e => ({ ...e, favorite: favorites.has(e.id) });

  function conversations(items) {
    const map = new Map();
    for (const e of items) {
      if (!e.conversationId) continue;
      const c = map.get(e.conversationId) || { id: e.conversationId, count: 0, latest: 0, label: '' };
      c.count++;
      if (e.modified > c.latest) { c.latest = e.modified; c.label = e.name; }
      map.set(e.conversationId, c);
    }
    return [...map.values()].sort((a, b) => b.latest - a.latest).slice(0, 300);
  }

  async function list(q = {}) {
    await refresh(Boolean(q.refresh));
    const all = [...entries.values()].map(withFav);
    const filtered = filterItems(all, q);
    const offset = Math.max(0, Math.trunc(Number(q.offset) || 0));
    const limit = Math.min(500, Math.max(1, Math.trunc(Number(q.limit) || 100)));
    const counts = {};
    for (const e of all) counts[e.category] = (counts[e.category] || 0) + 1;
    return {
      items: filtered.slice(offset, offset + limit),
      total: filtered.length,
      all: all.length,
      counts,
      conversations: conversations(all),
      truncated,
      unavailable,
      scannedAt: lastScan
    };
  }

  // Every file access goes through the catalog and is re-validated on disk.
  async function resolveEntry(id) {
    if (typeof id !== 'string' || !ID_RE.test(id)) throw new Error('unavailable');
    if (!lastScan) await refresh();
    const e = entries.get(id);
    if (!e) throw new Error('unavailable');
    const st = await regular(e.path);
    const real = await fs.realpath(e.path);
    if (real !== e.path) throw new Error('unavailable');
    if (e.source === 'referenced') {
      if (!opts().includeReferenced) throw new Error('unavailable');
      const roots = workspaceRootsResolved.length ? workspaceRootsResolved : await refreshWorkspaceRoots();
      if (!roots.length || !isInsideAny(roots, real)) throw new Error('unavailable');
    } else {
      const root = realBrain || await fs.realpath(brainDir);
      if (!isInside(root, real)) throw new Error('unavailable');
    }
    return { entry: e, stat: st };
  }

  async function item(id) {
    return withFav((await resolveEntry(id)).entry);
  }

  async function readText(id) {
    const { entry, stat } = await resolveEntry(id);
    if (entry.preview !== 'text') throw new Error('unsupported');
    const { bytes, truncated: cut } = await readBounded(entry.path, MAX_TEXT, stat);
    return { id: entry.id, name: entry.name, extension: entry.extension, text: bytes.toString('utf8'), truncated: cut };
  }

  async function readFile(id) {
    const { entry, stat } = await resolveEntry(id);
    if (!['image', 'pdf', 'media', 'text'].includes(entry.preview)) throw new Error('unsupported');
    if (stat.size > MAX_FILE) throw new Error('tooLarge');
    const { bytes, truncated: cut } = await readBounded(entry.path, MAX_FILE, stat);
    if (cut) throw new Error('tooLarge');
    const contentType = entry.preview === 'text' ? 'text/plain; charset=utf-8' : contentTypeFor(entry.extension);
    return { entry, contentType, body: bytes };
  }

  async function favorite(id, value) {
    await resolveEntry(id);
    if (typeof value !== 'boolean') throw new Error('unavailable');
    if (value) favorites.add(id); else favorites.delete(id);
    await fs.mkdir(dataDir, { recursive: true });
    await writeJsonAtomic(prefsFile, { version: 1, favorites: [...favorites].slice(0, 5000) });
    return { id, favorite: value };
  }

  function reset() {
    epoch++;
    entries = new Map();
    folders = null;
    lastScan = 0;
  }

  return { list, refresh, item, readText, readFile, favorite, resolveEntry, reset };
}
