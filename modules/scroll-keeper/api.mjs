import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const MAX_RECORDS = 500;
export const FILE_NAME = 'positions.json';
const CID_RE = /^[A-Za-z0-9_-]{8,128}$/;
const MAX_PX = 1e8;

const finite = (v, lo, hi) => typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;

export function sanitizeRecord(raw, now = Date.now()) {
  if (!raw || typeof raw !== 'object' || !CID_RE.test(String(raw.cid || ''))) return null;
  const rec = { cid: String(raw.cid), atBottom: raw.atBottom === true };
  for (const k of ['scrollTop', 'scrollHeight', 'clientHeight']) {
    if (!finite(raw[k], 0, MAX_PX)) return null;
    rec[k] = Math.round(raw[k]);
  }
  if (rec.scrollTop > rec.scrollHeight) return null;
  rec.ratio = finite(raw.ratio, 0, 1) ? raw.ratio : 0;
  rec.anchor = Number.isSafeInteger(raw.anchor) && raw.anchor >= 0 ? raw.anchor : null;
  rec.offset = rec.anchor === null ? 0 : finite(raw.offset, -MAX_PX, MAX_PX) ? Math.round(raw.offset * 100) / 100 : 0;
  const t = Number.isSafeInteger(raw.t) && raw.t > 0 ? raw.t : now;
  rec.t = t > now + 60_000 ? now : t;
  return rec;
}

export function createStore(dir, { max = MAX_RECORDS, delayMs = 400, log = () => {} } = {}) {
  const file = join(dir, FILE_NAME);
  let map = new Map();
  let timer = null;
  let loaded = false;

  const prune = () => {
    if (map.size <= max) return;
    const sorted = [...map.values()].sort((a, b) => a.t - b.t);
    map = new Map(sorted.slice(sorted.length - max).map(r => [r.cid, r]));
  };

  const load = () => {
    if (loaded) return;
    loaded = true;
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      const list = Array.isArray(data?.records) ? data.records : [];
      for (const raw of list) {
        const rec = sanitizeRecord(raw);
        if (rec && !(map.get(rec.cid)?.t > rec.t)) map.set(rec.cid, rec);
      }
      prune();
    } catch (err) {
      if (err?.code !== 'ENOENT') log('positions.json unreadable, starting fresh', String(err?.message || err));
    }
  };

  const writeNow = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    mkdirSync(dir, { recursive: true });
    const records = [...map.values()].sort((a, b) => a.t - b.t);
    const tmp = `${file}.${process.pid}.tmp`;
    writeFileSync(tmp, JSON.stringify({ version: 1, records }));
    renameSync(tmp, file);
  };

  const schedule = () => {
    if (timer) return;
    timer = setTimeout(() => {
      timer = null;
      try { writeNow(); } catch (err) { log('save failed', String(err?.message || err)); }
    }, delayMs);
    timer.unref?.();
  };

  return {
    file,
    load,
    list() {
      load();
      return [...map.values()].sort((a, b) => a.t - b.t);
    },
    get(cid) {
      load();
      return map.get(cid) || null;
    },
    put(items) {
      load();
      let count = 0;
      for (const raw of Array.isArray(items) ? items : []) {
        const rec = sanitizeRecord(raw);
        if (!rec) continue;
        const prev = map.get(rec.cid);
        if (prev && prev.t > rec.t) continue;
        map.delete(rec.cid);
        map.set(rec.cid, rec);
        count++;
      }
      if (count) {
        prune();
        schedule();
      }
      return count;
    },
    clear({ cid, all } = {}) {
      load();
      let removed = 0;
      if (all) {
        removed = map.size;
        map.clear();
      } else if (typeof cid === 'string' && map.delete(cid)) removed = 1;
      if (removed) schedule();
      return removed;
    },
    flush() {
      if (!timer) return;
      try { writeNow(); } catch (err) { log('save failed', String(err?.message || err)); }
    }
  };
}

export default function createApi(ctx) {
  const store = createStore(ctx.dataDir, { log: (...a) => ctx.log?.(...a) });
  const clear = payload => {
    const removed = store.clear({ cid: payload?.cid, all: payload?.all === true });
    if (removed) ctx.emit?.('cleared', { cid: payload?.all === true ? null : payload?.cid ?? null });
    return { removed };
  };
  return {
    rpc: {
      async load() {
        return { records: store.list(), max: MAX_RECORDS };
      },
      async save(payload) {
        return { saved: store.put(payload?.items) };
      },
      async clear(payload) {
        return clear(payload);
      }
    },
    routes: {
      'GET /list': async () => ({ records: store.list().reverse().map(({ cid, atBottom, anchor, t }) => ({ cid, atBottom, anchor, t })) }),
      'POST /clear': async ({ body }) => clear(body)
    },
    async start() {
      store.load();
    },
    async stop() {
      store.flush();
    }
  };
}
