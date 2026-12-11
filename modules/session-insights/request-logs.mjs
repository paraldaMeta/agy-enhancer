// Per-request log rows. Enrichment, sparse-row merge, ordering and paging adapted from
// wycocoyu/agy-context-dashboard sidecars/panel/request-logs.mjs and rate-quality.mjs
// (MIT, Copyright (c) 2026 AG Pulse contributors). Cost estimation is intentionally omitted.
import { cleanText, streamJsonl } from './sources.mjs';

const HOST_MODEL_PLACEHOLDERS = new Map([
  ['model_placeholder_m525', 'Gemini 4 Hydrogen (High)'],
  ['model_placeholder_m526', 'Gemini 4 Hydrogen (Medium)'],
  ['model_placeholder_m527', 'Gemini 4 Hydrogen (Low)'],
  ['model_placeholder_m528', 'Gemini 4 Hydrogen (XHigh)'],
  ['model_placeholder_m532', 'Gemini 4 Neon (High)'],
  ['model_placeholder_m533', 'Gemini 4 Neon (Medium)'],
  ['model_placeholder_m534', 'Gemini 4 Neon (Low)'],
  ['model_placeholder_m535', 'Gemini 4 Neon (XHigh)'],
  ['model_placeholder_m427', 'Gemini 4 Carbon (High)'],
  ['model_placeholder_m437', 'Gemini 4 Carbon (Medium)'],
  ['model_placeholder_m438', 'Gemini 4 Carbon (Low)'],
  ['model_placeholder_m417', 'Gemini 4 Argon (High)'],
  ['model_placeholder_m418', 'Gemini 4 Argon (Medium)'],
  ['model_placeholder_m419', 'Gemini 4 Argon (Low)'],
  ['model_placeholder_m537', 'Orchestrator (Neon)'],
  ['model_placeholder_m667', 'Orchestrator (Carbon)'],
  ['model_placeholder_m681', 'Orchestrator (Argon)']
]);
const EFFORTS = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'XHigh', max: 'Max', thinking: 'Thinking' };
const title = s => s.split('-').filter(Boolean).map(p => /^\d/.test(p) ? p : p[0].toUpperCase() + p.slice(1)).join(' ');

/** "gemini-4-neon-high" → "Gemini 4 Neon (High)"; display names pass through. */
export function formatModel(raw) {
  const text = cleanText(String(raw || '').replace(/^word\//i, ''), 120);
  if (!text) return 'Unknown';
  const mapped = HOST_MODEL_PLACEHOLDERS.get(text.toLowerCase());
  if (mapped) return mapped;
  if (/[A-Z ]/.test(text)) return text;
  const norm = text.toLowerCase().replace(/@(?:default|\d{8})$/, '').replace(/(\d)[._-](\d)/g, '$1.$2');
  const m = norm.match(/^(.*?)-(low|medium|high|xhigh|max|thinking)$/);
  const base = m ? m[1] : norm;
  return `${title(base)}${m ? ` (${EFFORTS[m[2]]})` : ''}`;
}

// Same thresholds as upstream classifySample: short or tiny streams are not a decode rate.
export function classifyRate({ duration, ttft, output }) {
  if (duration === null || output === null) return { status: 'unavailable', reasons: [] };
  const reasons = [];
  if (duration > 0 && duration < 0.3 && output >= 30 && ttft >= 2 && ttft / duration >= 15) reasons.push('short-burst');
  if (duration > 0 && (duration < 1 || output < 30)) reasons.push('short-window');
  if (!reasons.length) return { status: duration > 0 ? 'ok' : 'missing', reasons };
  return { status: reasons.includes('short-burst') ? 'buffered' : 'short', reasons };
}

const nonNegInt = v => (Number.isSafeInteger(v) && v >= 0 ? v : null);
const nonNegNum = v => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null);

export function enrichRequestRow(row) {
  const uncached = nonNegInt(row.uncached);
  const cacheRead = nonNegInt(row.cacheRead);
  const cacheWrite = nonNegInt(row.cacheWrite);
  const output = nonNegInt(row.output);
  const duration = nonNegNum(row.duration);
  const ttft = nonNegNum(row.ttft);
  const hasInput = uncached !== null || cacheRead !== null || cacheWrite !== null;
  const inputTokens = hasInput ? (uncached ?? 0) + (cacheRead ?? 0) + (cacheWrite ?? 0) : null;
  const rate = classifyRate({ duration, ttft, output });
  const rawTps = duration && output !== null ? output / duration : null;
  return {
    id: row.id,
    at: Number.isSafeInteger(row.at) ? row.at : null,
    conversationId: row.conversationId || null,
    sessionTitle: row.sessionTitle || null,
    model: formatModel(row.model),
    stepIndex: nonNegInt(row.stepIndex),
    uncached,
    cacheRead,
    cacheWrite,
    inputTokens,
    output,
    thinkingOutput: nonNegInt(row.thinkingOutput),
    responseOutput: nonNegInt(row.responseOutput),
    totalTokens: (inputTokens ?? 0) + (output ?? 0),
    cacheHitRate: inputTokens ? (cacheRead ?? 0) / inputTokens : null,
    ttft,
    duration,
    tps: rate.status === 'ok' && rawTps > 0 ? Math.round(rawTps * 10) / 10 : null,
    rawTps: rawTps > 0 ? Math.round(rawTps * 10) / 10 : null,
    rateStatus: rate.status,
    timed: duration !== null || ttft !== null
  };
}

export function mergeSparseRequestRow(incoming, existing) {
  if (!existing) return incoming;
  const keys = ['uncached', 'cacheRead', 'cacheWrite', 'output'];
  const tot = r => keys.reduce((n, k) => n + (r[k] ?? 0), 0);
  const primary = tot(incoming) >= tot(existing) ? incoming : existing;
  const secondary = primary === incoming ? existing : incoming;
  const out = { ...secondary, ...primary };
  for (const k of [...keys, 'responseOutput', 'thinkingOutput', 'duration', 'ttft', 'stepIndex', 'at', 'model']) {
    const val = primary[k] ?? secondary[k];
    if (val !== undefined && val !== null) out[k] = val;
  }
  return out;
}

export function compareRequestOrder(a, b) {
  const aNull = a.at === null || a.at === undefined ? 1 : 0;
  const bNull = b.at === null || b.at === undefined ? 1 : 0;
  if (aNull !== bNull) return aNull - bNull;
  if ((b.at ?? 0) !== (a.at ?? 0)) return (b.at ?? 0) - (a.at ?? 0);
  return (b.stepIndex ?? 0) - (a.stepIndex ?? 0);
}

/**
 * Build raw request rows for one conversation from transcript usage lines,
 * merged with generator timing (TTFT/duration) when the SQLite store is readable.
 */
export async function readSessionRequests(transcriptPath, conversationId, generators = null, { maxBytes } = {}) {
  const rows = new Map();
  const stepTimes = new Map();
  if (transcriptPath) {
    await streamJsonl(transcriptPath, obj => {
      const idx = nonNegInt(obj?.step_index);
      const at = typeof obj?.created_at === 'string' ? Date.parse(obj.created_at) : NaN;
      if (idx !== null && Number.isFinite(at)) stepTimes.set(idx, at);
      const usage = ['input_tokens', 'cache_read_tokens', 'cache_write_tokens', 'output_tokens'].some(k => Number(obj?.[k]) > 0);
      if (idx === null || !usage) return;
      rows.set(`s${idx}`, {
        id: `${conversationId}:${idx}`,
        conversationId,
        stepIndex: idx,
        at: Number.isFinite(at) ? at : null,
        model: cleanText(obj.model || '', 120),
        uncached: nonNegInt(obj.input_tokens),
        cacheRead: nonNegInt(obj.cache_read_tokens) ?? 0,
        cacheWrite: nonNegInt(obj.cache_write_tokens) ?? 0,
        output: nonNegInt(obj.output_tokens)
      });
    }, { maxBytes });
  }
  for (const g of generators || []) {
    const idx = g.stepIndices.find(i => rows.has(`s${i}`)) ?? g.stepIndices[0] ?? null;
    const key = idx !== null ? `s${idx}` : `g${g.index}`;
    const at = idx !== null ? stepTimes.get(idx) ?? null : null;
    const genRow = {
      id: `${conversationId}:${idx ?? `g${g.index}`}`,
      conversationId,
      stepIndex: idx,
      at,
      model: g.modelDisplay || g.model || '',
      uncached: g.uncached,
      cacheRead: g.cacheRead ?? 0,
      cacheWrite: g.cacheWrite ?? 0,
      output: g.output,
      thinkingOutput: g.thinkingOutput,
      responseOutput: g.responseOutput,
      ttft: g.ttft,
      duration: g.duration
    };
    const existing = rows.get(key);
    // Generator display names beat transcript ids; transcript token counts win ties.
    rows.set(key, existing ? { ...mergeSparseRequestRow(existing, genRow), model: genRow.model || existing.model } : genRow);
  }
  return [...rows.values()];
}

export function queryRows(allRows, { model = '', page = 1, pageSize = 50 } = {}) {
  const models = new Set();
  const matched = [];
  const wanted = model ? formatModel(model) : '';
  for (const row of allRows) {
    const name = formatModel(row.model);
    models.add(name);
    if (wanted && name !== wanted) continue;
    matched.push(row);
  }
  matched.sort(compareRequestOrder);
  const size = Math.max(10, Math.min(100, Number.isInteger(pageSize) ? pageSize : 50));
  const total = matched.length;
  const totalPages = Math.max(1, Math.ceil(total / size));
  const safePage = Math.max(1, Math.min(totalPages, Number.isInteger(page) ? page : 1));
  const items = matched.slice((safePage - 1) * size, safePage * size).map(enrichRequestRow);
  const timed = matched.filter(r => r.duration > 0 || r.ttft > 0);
  const okRates = matched.map(enrichRequestRow).filter(r => r.tps !== null);
  const median = list => {
    if (!list.length) return null;
    const s = [...list].sort((a, b) => a - b);
    const mid = s.length >> 1;
    return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
  };
  return {
    total,
    page: safePage,
    pageSize: size,
    totalPages,
    models: [...models].sort().slice(0, 256),
    summary: {
      requests: total,
      timedRequests: timed.length,
      inputTokens: matched.reduce((n, r) => n + (r.uncached ?? 0) + (r.cacheRead ?? 0) + (r.cacheWrite ?? 0), 0),
      outputTokens: matched.reduce((n, r) => n + (r.output ?? 0), 0),
      cacheReadTokens: matched.reduce((n, r) => n + (r.cacheRead ?? 0), 0),
      medianTtft: median(timed.map(r => r.ttft).filter(v => v > 0)),
      medianTps: median(okRates.map(r => r.tps))
    },
    items
  };
}
