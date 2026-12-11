// Read-only access to local Antigravity session files.
// Transcript streaming and path confinement adapted from wycocoyu/agy-context-dashboard
// (MIT, Copyright (c) 2026 AG Pulse contributors).
import { lstat, open, readdir, realpath, stat } from 'node:fs/promises';
import { isAbsolute, join, relative } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { setImmediate as yieldLoop } from 'node:timers/promises';
import { decodeGeneratorMetadata } from './protobuf.mjs';

export const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TRANSCRIPTS = ['transcript.jsonl', 'transcript_full.jsonl'];

export const cleanText = (value, max = 200) => typeof value === 'string'
  ? value.replace(/[\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  : '';

async function regularFile(path) {
  try {
    const info = await lstat(path);
    return info.isFile() ? info : null;
  } catch {
    return null;
  }
}

export async function locateTranscript(brainDir, id) {
  if (!brainDir || !GUID.test(id || '')) return null;
  let root;
  try { root = await realpath(brainDir); } catch { return null; }
  const lower = id.toLowerCase();
  for (const name of TRANSCRIPTS) {
    const candidate = join(root, lower, '.system_generated', 'logs', name);
    try {
      const real = await realpath(candidate);
      const rel = relative(root, real);
      if (!rel || rel.startsWith('..') || isAbsolute(rel) || real !== candidate) continue;
      const info = await stat(real);
      if (info.isFile()) return { path: real, size: info.size, mtimeMs: Math.round(info.mtimeMs) };
    } catch {}
  }
  return null;
}

async function runPool(items, concurrency, fn) {
  const results = new Array(items.length);
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await fn(items[idx], idx);
    }
  }));
  return results;
}

/** Newest-first list of sessions that have a local transcript, capped at `limit`. */
export async function discoverSessions(brainDir, { limit = 300, maxEntries = 20000 } = {}) {
  let entries;
  try { entries = await readdir(brainDir, { withFileTypes: true }); } catch { return []; }
  const ids = entries
    .slice(0, maxEntries)
    .filter(d => d.isDirectory() && !d.isSymbolicLink() && GUID.test(d.name))
    .map(d => d.name.toLowerCase());
  const located = await runPool(ids, 16, async id => {
    const file = await locateTranscript(brainDir, id);
    return file ? { id, ...file } : null;
  });
  return located.filter(Boolean).sort((a, b) => b.mtimeMs - a.mtimeMs).slice(0, Math.max(1, limit));
}

/**
 * Stream a JSONL file line by line. Lines longer than maxLineBytes are skipped,
 * and reading stops after maxBytes. Returns { truncated, bytesRead }.
 */
export async function streamJsonl(path, onRecord, { maxBytes = 64 * 1024 * 1024, maxLineBytes = 8 * 1024 * 1024 } = {}) {
  const handle = await open(path, 'r');
  const buf = Buffer.allocUnsafe(65536);
  const decoder = new StringDecoder('utf8');
  let pending = '';
  let skipping = false;
  let total = 0;
  let truncated = false;
  const flush = line => {
    if (!line.trim()) return;
    let obj;
    try { obj = JSON.parse(line); } catch { return; }
    try { onRecord(obj); } catch {}
  };
  try {
    for (;;) {
      if (total >= maxBytes) { truncated = true; break; }
      const { bytesRead } = await handle.read(buf, 0, Math.min(buf.length, maxBytes - total), null);
      if (!bytesRead) break;
      total += bytesRead;
      const text = decoder.write(buf.subarray(0, bytesRead));
      let start = 0;
      for (let nl = text.indexOf('\n'); nl !== -1; nl = text.indexOf('\n', start)) {
        const part = text.slice(start, nl);
        start = nl + 1;
        if (!skipping) flush(pending + part);
        pending = '';
        skipping = false;
      }
      if (!skipping) {
        pending += text.slice(start);
        if (pending.length > maxLineBytes) { pending = ''; skipping = true; }
      }
      await yieldLoop();
    }
    if (!truncated && !skipping) flush(pending + decoder.end());
  } finally {
    await handle.close();
  }
  return { truncated, bytesRead: total };
}

// node:sqlite is optional (Node >= 22.13 without flags). Without it the module
// still works from transcripts alone; TTFT, duration and titles become unavailable.
let sqliteLoad = null;
export function loadSqlite() {
  sqliteLoad ||= (async () => {
    const quiet = process.emitWarning;
    process.emitWarning = (w, ...rest) => (/SQLite/i.test(String(w?.message || w)) ? undefined : quiet.call(process, w, ...rest));
    try { return (await import('node:sqlite')).DatabaseSync || null; } catch { return null; } finally { process.emitWarning = quiet; }
  })();
  return sqliteLoad;
}

async function withReadOnlyDb(file, fn) {
  const Database = await loadSqlite();
  if (!Database || !await regularFile(file)) return null;
  let db = null;
  try {
    db = new Database(file, { readOnly: true, timeout: 250 });
    return fn(db);
  } catch {
    return null;
  } finally {
    try { db?.close(); } catch {}
  }
}

export async function fileMark(file) {
  const parts = [];
  for (const p of [file, `${file}-wal`]) {
    const info = await regularFile(p);
    parts.push(info ? `${info.size}:${Math.round(info.mtimeMs)}` : '-');
  }
  return parts.join('|');
}

/** Titles/status from conversation_summaries.db. Only short metadata columns are selected. */
export async function readConversationSummaries(appDataDir, { limit = 5000 } = {}) {
  const file = join(appDataDir, 'conversation_summaries.db');
  const rows = await withReadOnlyDb(file, db => db.prepare(
    `SELECT conversation_id AS id, title, preview, step_count AS steps, CAST(last_modified_time AS TEXT) AS modified,
            status, parent_conversation_id AS parent, CAST(workspace_uris AS TEXT) AS workspaces
       FROM conversation_summaries ORDER BY last_modified_time DESC LIMIT ?`
  ).all(limit));
  const map = new Map();
  for (const r of rows || []) {
    if (!GUID.test(String(r.id || ''))) continue;
    let workspace = null;
    try {
      const list = JSON.parse(r.workspaces || '[]');
      if (Array.isArray(list) && typeof list[0] === 'string') workspace = cleanText(decodeURIComponent(list[0].replace(/^file:\/\//, '')), 300);
    } catch {}
    const modifiedMs = Date.parse(String(r.modified || '').replace(' ', 'T').replace(/(\.\d{3})\d+/, '$1'));
    map.set(String(r.id).toLowerCase(), {
      title: cleanText(r.title, 120) || cleanText(r.preview, 120) || null,
      steps: Number.isSafeInteger(Number(r.steps)) ? Number(r.steps) : null,
      modifiedAt: Number.isFinite(modifiedMs) ? new Date(modifiedMs).toISOString() : null,
      status: cleanText(String(r.status || '').replace(/^CASCADE_RUN_STATUS_/, ''), 32) || null,
      role: GUID.test(String(r.parent || '')) ? 'worker' : 'main',
      workspace
    });
  }
  return map;
}

/** Generator metadata (per-request usage + timing) from conversations/<id>.db. */
export async function readGenerators(appDataDir, id, { maxRows = 16384 } = {}) {
  if (!GUID.test(id || '')) return null;
  const file = join(appDataDir, 'conversations', `${id.toLowerCase()}.db`);
  const rows = await withReadOnlyDb(file, db => db.prepare('SELECT idx, data FROM gen_metadata ORDER BY idx LIMIT ?').all(maxRows));
  if (!rows) return null;
  const out = [];
  for (const row of rows) {
    if (!(row.data instanceof Uint8Array)) continue;
    const gen = decodeGeneratorMetadata(Buffer.from(row.data.buffer, row.data.byteOffset, row.data.byteLength));
    if (gen) out.push({ index: Number(row.idx), ...gen });
  }
  return out;
}
