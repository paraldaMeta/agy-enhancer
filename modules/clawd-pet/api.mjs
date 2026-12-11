import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FILE = 'state.json';
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function sanitizePos(p) {
  const right = Number(p?.right);
  const bottom = Number(p?.bottom);
  if (!Number.isFinite(right) || !Number.isFinite(bottom)) return null;
  return { right: clamp(Math.round(right), 0, 10000), bottom: clamp(Math.round(bottom), 0, 10000) };
}

export function sanitizeProfile(p) {
  if (!p || typeof p !== 'object') return null;
  const n = key => clamp(Math.floor(Number(p[key]) || 0), 0, 1e12);
  return {
    version: 1,
    affinity: n('affinity'),
    snacksFed: n('snacksFed'),
    pokes: n('pokes'),
    pets: n('pets'),
    unlocked: Array.isArray(p.unlocked) ? [...new Set(p.unlocked.filter(s => typeof s === 'string' && /^[a-z][a-z-]{0,31}$/.test(s)))].slice(0, 32) : [],
    highScoreBugCatcher: n('highScoreBugCatcher'),
    updatedAtMs: n('updatedAtMs')
  };
}

export default function createApi(ctx) {
  const file = () => join(ctx.dataDir, FILE);
  const read = () => {
    try {
      const v = JSON.parse(readFileSync(file(), 'utf8'));
      return v && typeof v === 'object' ? v : {};
    } catch {
      return {};
    }
  };
  return {
    rpc: {
      async load() {
        const s = read();
        return { pos: sanitizePos(s.pos), profile: sanitizeProfile(s.profile) };
      },
      async save(payload) {
        const cur = read();
        const next = {
          pos: sanitizePos(payload?.pos) ?? sanitizePos(cur.pos),
          profile: sanitizeProfile(payload?.profile) ?? sanitizeProfile(cur.profile)
        };
        mkdirSync(ctx.dataDir, { recursive: true });
        const tmp = `${file()}.${process.pid}.tmp`;
        writeFileSync(tmp, JSON.stringify(next), { mode: 0o600 });
        renameSync(tmp, file());
        return { ok: true };
      }
    }
  };
}
