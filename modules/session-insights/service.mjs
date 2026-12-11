// Read-only query layer shared by api.mjs and mcp.mjs. All caches are bounded and in-memory,
// except the insights summary cache which lives in the module's own dataDir.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { buildAuditFromTranscript } from './audit.mjs';
import { createInsightsScanner } from './insights.mjs';
import { queryRows, readSessionRequests } from './request-logs.mjs';
import { cleanText, discoverSessions, fileMark, GUID, loadSqlite, locateTranscript, readConversationSummaries, readGenerators } from './sources.mjs';

const AUDIT_CATEGORIES = ['all', 'user', 'thinking', 'tools', 'answer', 'spikes'];

class Lru {
  constructor(max) { this.max = max; this.map = new Map(); }
  get(key) {
    if (!this.map.has(key)) return undefined;
    const v = this.map.get(key);
    this.map.delete(key);
    this.map.set(key, v);
    return v;
  }
  set(key, value) {
    this.map.delete(key);
    this.map.set(key, value);
    while (this.map.size > this.max) this.map.delete(this.map.keys().next().value);
  }
  clear() { this.map.clear(); }
}

const intArg = (v, fallback, min, max) => {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.trunc(n))) : fallback;
};

export function normalizeId(id) {
  const text = typeof id === 'string' ? id.trim().toLowerCase() : '';
  return GUID.test(text) ? text : null;
}

/** Filter audit steps by category and free text (label, tool names, model, type). */
export function filterAuditSteps(audit, { category = 'all', query = '', fromStep = null, limit = 1000 } = {}) {
  const cat = AUDIT_CATEGORIES.includes(category) ? category : 'all';
  const q = cleanText(query, 120).toLowerCase();
  const out = [];
  for (const step of audit.steps || []) {
    if (cat !== 'all' && !step.categories.includes(cat)) continue;
    if (fromStep !== null && step.index < fromStep) continue;
    if (q && ![step.label, step.type, step.model || '', ...(step.toolNames || [])].some(s => String(s).toLowerCase().includes(q))) continue;
    out.push(step);
    if (out.length >= limit) break;
  }
  return out;
}

export function createService({ brainDir, appDataDir, dataDir, getOptions = () => ({}), now = Date.now }) {
  const requestCache = new Lru(200);
  const auditCache = new Lru(16);
  let summariesCache = { mark: null, map: new Map() };
  const opt = (key, fallback) => {
    const v = getOptions()?.[key];
    return v === undefined || v === null ? fallback : v;
  };
  const insights = createInsightsScanner({ brainDir, dataDir, now, maxSessions: () => opt('maxScanSessions', 1000) });

  const summaries = async () => {
    const file = join(appDataDir || '', 'conversation_summaries.db');
    const mark = await fileMark(file);
    if (mark !== summariesCache.mark) summariesCache = { mark, map: await readConversationSummaries(appDataDir) };
    return summariesCache.map;
  };

  const sessionRows = async (session, title) => {
    const dbMark = await fileMark(join(appDataDir || '', 'conversations', `${session.id}.db`));
    const mark = `${session.size}:${session.mtimeMs}|${dbMark}`;
    const hit = requestCache.get(session.id);
    if (hit?.mark === mark) return hit.rows.map(r => ({ ...r, sessionTitle: title }));
    const gens = await readGenerators(appDataDir, session.id);
    const rows = await readSessionRequests(session.path, session.id, gens);
    requestCache.set(session.id, { mark, rows });
    return rows.map(r => ({ ...r, sessionTitle: title }));
  };

  const locate = async id => {
    const norm = normalizeId(id);
    if (!norm) throw Object.assign(new Error('invalid conversationId'), { status: 400 });
    const file = await locateTranscript(brainDir, norm);
    if (!file) throw Object.assign(new Error('transcript not found'), { status: 404 });
    return { id: norm, ...file };
  };

  return {
    async status() {
      return {
        brainDir: Boolean(brainDir && existsSync(brainDir)),
        sqlite: Boolean(await loadSqlite()),
        summariesDb: existsSync(join(appDataDir || '', 'conversation_summaries.db'))
      };
    },

    async listSessions({ query = '', limit = 100 } = {}) {
      const max = intArg(limit, 100, 1, 500);
      const q = cleanText(query, 80).toLowerCase();
      const meta = await summaries();
      const found = await discoverSessions(brainDir, { limit: q ? 2000 : max });
      const items = [];
      for (const s of found) {
        const m = meta.get(s.id) || {};
        const title = m.title || `Session ${s.id.slice(0, 8)}`;
        if (q && !title.toLowerCase().includes(q) && !s.id.includes(q) && !(m.workspace || '').toLowerCase().includes(q)) continue;
        items.push({
          id: s.id,
          title,
          modifiedAt: m.modifiedAt || new Date(s.mtimeMs).toISOString(),
          sizeBytes: s.size,
          steps: m.steps ?? null,
          status: m.status || null,
          role: m.role || null,
          workspace: m.workspace || null
        });
        if (items.length >= max) break;
      }
      return { items };
    },

    /** Request log for one conversation, or merged across the N most recent sessions. */
    async requests({ conversationId = '', model = '', page = 1, pageSize = 50, sessions = null } = {}) {
      const meta = await summaries();
      let targets;
      if (conversationId) targets = [await locate(conversationId)];
      else targets = await discoverSessions(brainDir, { limit: intArg(sessions ?? opt('recentSessions', 20), 20, 1, 100) });
      const all = [];
      for (const s of targets) {
        try { all.push(...await sessionRows(s, meta.get(s.id)?.title || null)); } catch {}
      }
      const result = queryRows(all, { model: cleanText(model, 120), page: intArg(page, 1, 1, 100000), pageSize: intArg(pageSize, 50, 10, 100) });
      return { ...result, scope: conversationId ? 'session' : 'recent', sessionsScanned: targets.length, timingAvailable: Boolean(await loadSqlite()) };
    },

    async audit({ conversationId, category = 'all', query = '', fromStep = null, limit = 1000 } = {}) {
      const s = await locate(conversationId);
      const mark = `${s.size}:${s.mtimeMs}`;
      let audit = auditCache.get(s.id);
      if (audit?.mark !== mark) {
        audit = { mark, data: await buildAuditFromTranscript(s.path, s.id) };
        auditCache.set(s.id, audit);
      }
      const meta = (await summaries()).get(s.id) || {};
      const steps = filterAuditSteps(audit.data, { category, query, fromStep: fromStep === null || fromStep === '' ? null : intArg(fromStep, 0, 0, 1e9), limit: intArg(limit, 1000, 1, 1000) });
      return { ...audit.data, title: meta.title || null, workspace: meta.workspace || null, filter: { category, query }, matchedSteps: steps.length, steps };
    },

    async insights({ force = false, query = '', sort = 'recent' } = {}) {
      const titles = await summaries();
      return insights.overview({ force: Boolean(force), titles, query, sort: ['recent', 'tokens', 'context'].includes(sort) ? sort : 'recent' });
    },

    dispose() {
      insights.dispose();
      requestCache.clear();
      auditCache.clear();
    }
  };
}
