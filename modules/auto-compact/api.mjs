// Trigger evaluation adapted from FableFatale/antigravity-context-monitor sidecars/context-monitor/server.mjs
// (evaluateAutoCompact / resolveEffectiveThreshold / resolveEffectiveIdleGuard; MIT, Copyright (c) 2026 FableFatale).
// The OS-automation senders (PowerShell / AppleScript / clipboard) are replaced by page.js, which types
// /compact into the composer of the matching conversation.
import { randomUUID } from 'node:crypto';
import { statSync } from 'node:fs';
import { join } from 'node:path';
import {
  analyzeTranscript, computeAutoThresholds, convStore, historyStore, idleGuardFor, MODES,
  readJson, readThresholdCache, resolveThresholdK, safeId, thresholdCachePath, writeJsonAtomic
} from './shared.mjs';

const TICK_MS = 3000;
const THRESHOLD_REFRESH_MS = 10 * 60 * 1000;
const PENDING_TTL_MS = 2 * 60 * 1000;
const RETRY_MS = 60 * 1000;
const RECENT_STOP_MS = 30 * 60 * 1000;
const BUSY_STALE_MS = 10 * 60 * 1000;
const SKIP_REPORTS = new Set(['NOT_ACTIVE_CONVERSATION', 'NO_COMPOSER', 'UNKNOWN_CONVERSATION']);

export function createAutoCompactApi(ctx, { now = () => Date.now(), tickMs = TICK_MS, computeThresholds = computeAutoThresholds } = {}) {
  const store = convStore(ctx.dataDir);
  const history = historyStore(ctx.dataDir);
  const runtimePath = join(ctx.dataDir, 'runtime.json');
  const pending = new Map();
  const analysisCache = new Map();
  let timer = null;
  let ticking = false;
  let lastThresholdAt = 0;

  const opts = () => ctx.getOptions?.() || {};
  const mode = () => (MODES.includes(opts().mode) ? opts().mode : 'toast_confirm');
  const readRuntime = () => {
    const r = readJson(runtimePath, {}) || {};
    return { lastTriggeredAt: 0, convs: {}, ...r, convs: r.convs && typeof r.convs === 'object' ? r.convs : {} };
  };
  const writeRuntime = r => writeJsonAtomic(runtimePath, r);

  const analyze = path => {
    if (!path) return null;
    let st;
    try { st = statSync(path); } catch { return null; }
    const hit = analysisCache.get(path);
    if (hit && hit.mtimeMs === st.mtimeMs && hit.size === st.size) return hit.value;
    const value = analyzeTranscript(path);
    analysisCache.set(path, { mtimeMs: st.mtimeMs, size: st.size, value });
    if (analysisCache.size > 64) analysisCache.delete(analysisCache.keys().next().value);
    return value;
  };

  const refreshThresholds = (force = false) => {
    const t = now();
    if (!force && t - lastThresholdAt < THRESHOLD_REFRESH_MS) return readThresholdCache(ctx.dataDir);
    lastThresholdAt = t;
    const cache = computeThresholds(ctx.brainDir, { now: t });
    writeJsonAtomic(thresholdCachePath(ctx.dataDir), cache);
    return cache;
  };

  function describe(conv, cache, t = now()) {
    const a = analyze(conv.transcriptPath);
    const model = a?.model || conv.model || '';
    const th = resolveThresholdK(opts(), cache, model);
    const contextTotal = a?.snap?.contextTotal ?? conv.lastContextTotal ?? 0;
    const busy = Boolean(conv.turnActive && (conv.startedAt || 0) > (conv.stoppedAt || 0) && t - (conv.startedAt || 0) < BUSY_STALE_MS);
    return {
      convId: conv.id,
      title: conv.title || conv.id.slice(0, 8),
      model,
      contextTotal,
      thresholdK: th.k,
      thresholdBasis: th.basis,
      thresholdTokens: th.k * 1000,
      pct: th.k ? Math.round((contextTotal / (th.k * 1000)) * 100) : 0,
      compacted: a?.lastEventType === 'CHECKPOINT',
      latestStep: a?.latestStep || 0,
      busy,
      fullyIdle: conv.fullyIdle !== false && !busy,
      startedAt: conv.startedAt || 0,
      stoppedAt: conv.stoppedAt || 0,
      lastLedgerCheckpointStep: conv.lastLedgerCheckpointStep || 0
    };
  }

  function decide(d, rt, t) {
    const o = opts();
    const crt = rt.convs[d.convId] || {};
    if (d.busy || !d.stoppedAt || !d.fullyIdle) return { skip: 'AGENT_WORKING' };
    if (d.compacted) return { skip: 'ALREADY_COMPACTED' };
    if (crt.lastTriggerStep && crt.lastTriggerStep === d.latestStep) return { skip: 'ALREADY_TRIGGERED_FOR_TURN' };
    if (t < (crt.snoozedUntil || 0)) return { skip: 'SNOOZED' };
    if ([...pending.values()].some(p => p.convId === d.convId)) return { skip: 'PENDING' };
    if (t - (crt.lastAttemptAt || 0) < RETRY_MS) return { skip: 'RETRY_WAIT' };
    const settleMs = Math.max(0, Number(o.settleSeconds ?? 8)) * 1000;
    const sinceStop = t - d.stoppedAt;
    if (sinceStop < settleMs) return { skip: 'SETTLING' };
    const over = d.contextTotal >= d.thresholdTokens;
    const guard = idleGuardFor(d.thresholdK, o.idleTtlMinutes);
    let reason = '';
    if (over && sinceStop <= RECENT_STOP_MS) reason = 'threshold';
    else if (!over && guard.enabled && d.contextTotal >= guard.minTokens && sinceStop >= guard.resetMs) {
      const hourAgo = t - 3600 * 1000;
      const recent = history.list(200).filter(h => h.triggerReason === 'idle_ttl' && h.ok && (h.ts || 0) >= hourAgo).length;
      if (recent >= guard.maxPerHour) return { skip: 'IDLE_LIMIT_REACHED' };
      reason = 'idle_ttl';
    }
    if (!reason) return { skip: 'BELOW_THRESHOLD' };
    const cooldownMs = Math.max(15, Number(o.cooldownSeconds ?? 120)) * 1000;
    if (t - (rt.lastTriggeredAt || 0) < cooldownMs) return { skip: 'COOLDOWN' };
    return { reason };
  }

  function fire(d, reason, { manual = false } = {}) {
    const t = now();
    const m = mode();
    const triggerId = randomUUID();
    const kind = manual || m === 'ui_send' ? 'compact' : 'toast';
    pending.set(triggerId, { triggerId, convId: d.convId, title: d.title, step: d.latestStep, reason, mode: manual ? 'manual' : m, contextTotal: d.contextTotal, thresholdTokens: d.thresholdTokens, at: t });
    const rt = readRuntime();
    rt.convs[d.convId] = { ...(rt.convs[d.convId] || {}), lastAttemptAt: t };
    writeRuntime(rt);
    const payload = { triggerId, convId: d.convId, title: d.title, reason, manual, contextTotal: d.contextTotal, thresholdTokens: d.thresholdTokens, pct: d.pct };
    Promise.resolve(ctx.emit?.(kind, payload)).catch(() => {});
    return { triggerId, kind };
  }

  async function tick() {
    if (ticking) return [];
    ticking = true;
    try {
      const t = now();
      for (const [id, p] of pending) if (t - p.at > PENDING_TTL_MS) pending.delete(id);
      const cache = refreshThresholds();
      if (!['ui_send', 'toast_confirm'].includes(mode())) return [];
      const rt = readRuntime();
      const fired = [];
      for (const conv of store.list().slice(0, 20)) {
        if (!conv.transcriptPath) continue;
        const d = describe(conv, cache, t);
        const verdict = decide(d, rt, t);
        if (verdict.reason) {
          fired.push({ convId: d.convId, reason: verdict.reason, ...fire(d, verdict.reason) });
          break;
        }
      }
      return fired;
    } finally {
      ticking = false;
    }
  }

  function report({ triggerId, ok, reason, message } = {}) {
    const p = pending.get(String(triggerId || ''));
    if (!p) return { ok: false, error: 'unknown trigger' };
    const code = String(reason || (ok ? 'SENT' : 'FAILED')).slice(0, 40);
    if (!ok && SKIP_REPORTS.has(code)) return { ok: true, ignored: true };
    const t = now();
    const rt = readRuntime();
    const crt = rt.convs[p.convId] || {};
    if (code === 'TOAST_SHOWN') {
      crt.lastTriggerStep = p.step;
      rt.convs[p.convId] = crt;
      writeRuntime(rt);
      p.at = t;
      return { ok: true };
    }
    pending.delete(p.triggerId);
    if (ok) {
      crt.lastTriggerStep = p.step;
      rt.lastTriggeredAt = t;
    } else if (code === 'TOAST_DISMISSED' || code === 'TOAST_TIMEOUT') {
      crt.snoozedUntil = t + Math.max(15, Number(opts().cooldownSeconds ?? 120)) * 1000;
    }
    rt.convs[p.convId] = crt;
    writeRuntime(rt);
    history.append({ ts: t, convId: p.convId, convTitle: p.title, contextTotal: p.contextTotal, thresholdTokens: p.thresholdTokens, mode: p.mode, triggerReason: p.reason, ok: Boolean(ok), reason: code, message: String(message || '').slice(0, 200) });
    return { ok: true };
  }

  function stateView() {
    const cache = readThresholdCache(ctx.dataDir);
    const rt = readRuntime();
    const t = now();
    const o = opts();
    return {
      mode: mode(),
      thresholdMode: o.thresholdMode === 'auto' ? 'auto' : 'manual',
      manualK: Number(o.thresholdK) || 180,
      auto: cache ? { globalK: cache.globalK || 0, byModel: cache.byModel || {}, samples: cache.samples || 0, computedAt: cache.computedAt || 0 } : null,
      idleTtlMinutes: Number(o.idleTtlMinutes) || 0,
      lastTriggeredAt: rt.lastTriggeredAt || 0,
      pending: [...pending.values()].map(p => ({ convId: p.convId, reason: p.reason, at: p.at })),
      conversations: store.list().slice(0, 20).map(c => {
        const d = describe(c, cache, t);
        const crt = rt.convs[c.id] || {};
        return { ...d, snoozedUntil: crt.snoozedUntil || 0, lastTriggerStep: crt.lastTriggerStep || 0, verdict: ['ui_send', 'toast_confirm'].includes(mode()) ? (decide(d, rt, t).skip || 'READY') : 'HANDLED_BY_HOOK' };
      })
    };
  }

  return {
    tick,
    report,
    stateView,
    refreshThresholds,
    pending,
    rpc: {
      async report(payload) {
        return report(payload || {});
      },
      async snooze({ convId, minutes } = {}) {
        const id = safeId(convId);
        if (!id) return { ok: false };
        const rt = readRuntime();
        rt.convs[id] = { ...(rt.convs[id] || {}), snoozedUntil: now() + Math.max(1, Math.min(240, Number(minutes) || 10)) * 60000 };
        writeRuntime(rt);
        return { ok: true };
      }
    },
    routes: {
      'GET /state': async () => stateView(),
      'GET /history': async () => ({ items: history.list(20) }),
      'POST /history/clear': async () => {
        history.clear();
        return {};
      },
      'POST /trigger': async ({ body }) => {
        const id = safeId(body?.convId);
        const conv = id ? store.list().find(c => c.id === id) : null;
        if (!conv) return { triggered: false, error: 'unknown conversation' };
        const d = describe(conv, readThresholdCache(ctx.dataDir));
        if (d.busy) return { triggered: false, error: 'AGENT_WORKING' };
        return { triggered: true, ...fire(d, 'manual', { manual: true }) };
      },
      'POST /thresholds/refresh': async () => ({ auto: refreshThresholds(true) })
    },
    async start() {
      clearInterval(timer);
      history.compact();
      timer = setInterval(() => { void tick().catch(err => ctx.log?.('tick failed', err?.message)); }, tickMs);
      timer.unref?.();
    },
    async stop() {
      clearInterval(timer);
      timer = null;
      pending.clear();
      analysisCache.clear();
    },
    onOptions() {
      lastThresholdAt = 0;
    }
  };
}

export default function createApi(ctx) {
  return createAutoCompactApi(ctx);
}
