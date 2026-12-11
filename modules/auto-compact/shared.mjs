// Portions adapted from FableFatale/antigravity-context-monitor (MIT, Copyright (c) 2026 FableFatale):
// hooks/context-guard.mjs (analyzeTranscript, ledger extraction) and
// sidecars/context-monitor/server.mjs (computeThresholdAdvice, idle guard defaults).
import { appendFileSync, closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, readSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const MODES = Object.freeze(['toast_confirm', 'ui_send', 'hook_block', 'auto_handoff']);
export const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
export const HISTORY_LIMIT = 20;
const DEFAULT_CEILING = 256000;

export const safeId = raw => {
  const s = String(raw || '').trim();
  return SAFE_ID_RE.test(s) ? s : '';
};

export function readJson(path, fallback = null) {
  try {
    if (!existsSync(path)) return fallback;
    const v = JSON.parse(readFileSync(path, 'utf8'));
    return v && typeof v === 'object' ? v : fallback;
  } catch {
    return fallback;
  }
}

export function writeJsonAtomic(path, value) {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, path);
    return true;
  } catch {
    return false;
  }
}

export function readTail(filePath, maxBytes = 512 * 1024) {
  const size = statSync(filePath).size;
  const start = Math.max(0, size - maxBytes);
  const len = size - start;
  const buf = Buffer.alloc(len);
  const fd = openSync(filePath, 'r');
  try {
    readSync(fd, buf, 0, len, start);
  } finally {
    closeSync(fd);
  }
  return buf.toString('utf8');
}

export function unquoteArg(val) {
  if (val === undefined || val === null) return '';
  if (typeof val !== 'string') return String(val);
  const s = val.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try {
      return JSON.parse(s);
    } catch {
      return s.slice(1, -1);
    }
  }
  return s;
}

export const fmtK = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n));

export function langOf(raw) {
  const v = typeof raw === 'function' ? raw() : raw;
  return v === 'zh-CN' || v === 'zh-TW' ? v : 'en';
}

export function tr(dict, lang, vars = {}) {
  const s = dict?.[lang] ?? (lang === 'zh-TW' ? dict?.['zh-CN'] : undefined) ?? dict?.en ?? '';
  return s.replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
}

export function resolveTranscriptPath(payload, brainDir) {
  const given = typeof payload?.transcriptPath === 'string' ? payload.transcriptPath.trim() : '';
  if (given && existsSync(given)) return given;
  const id = safeId(payload?.conversationId);
  if (id && brainDir) {
    const p = join(brainDir, id, '.system_generated', 'logs', 'transcript.jsonl');
    if (existsSync(p)) return p;
  }
  return given;
}

export function normalizeModel(raw) {
  return String(raw || '').trim().toLowerCase().replace(/\s+/g, ' ').slice(0, 80);
}

function parseLines(text) {
  const out = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || !line.startsWith('{')) continue;
    try {
      out.push(JSON.parse(line));
    } catch {}
  }
  return out;
}

function extractSegmentLedger(objs, startIdx, endIdx, checkpointStep = 0) {
  const editedMap = new Map();
  const readMap = new Map();
  const commands = [];
  let lastSteps = null;
  let lastFocus = '';

  for (let i = Math.max(0, startIdx); i < Math.min(objs.length, endIdx); i++) {
    const o = objs[i];
    if (!Array.isArray(o.tool_calls)) continue;
    for (const tc of o.tool_calls) {
      const name = tc?.name || '';
      const args = tc?.args || {};
      if (name === 'write_file' || name === 'edit_file') {
        const p = unquoteArg(args.Path);
        if (p) {
          editedMap.delete(p);
          editedMap.set(p, name === 'write_file' ? 'write' : 'edit');
        }
      } else if (name === 'read_file') {
        const p = unquoteArg(args.Path);
        if (p) {
          const sLine = unquoteArg(args.StartLine);
          const eLine = unquoteArg(args.EndLine);
          readMap.delete(p);
          readMap.set(p, sLine || eLine ? `L${sLine || 1}-${eLine || 'end'}` : 'full');
        }
      } else if (name === 'run_command') {
        const sum = unquoteArg(args.toolSummary) || unquoteArg(args.CommandLine).split(/\r?\n/)[0].slice(0, 72);
        if (sum) commands.push(sum);
      } else if (name === 'update_steps') {
        const rawSteps = unquoteArg(args.steps);
        try {
          const parsed = typeof rawSteps === 'string' ? JSON.parse(rawSteps) : rawSteps;
          if (Array.isArray(parsed) && parsed.length > 0) lastSteps = parsed;
        } catch {}
      } else if (name === 'update_focus') {
        const f = unquoteArg(args.focus);
        if (f) lastFocus = f;
      }
    }
  }

  const editedFiles = [...editedMap.entries()].reverse().slice(0, 10).map(([p, op]) => `${p} (${op})`);
  const readFiles = [...readMap.entries()].reverse().filter(([p]) => !editedMap.has(p)).slice(0, 8).map(([p, r]) => `${p} [${r}]`);
  const recentCommands = [...new Set(commands.reverse())].slice(0, 5);
  if (!editedFiles.length && !readFiles.length && !recentCommands.length && !lastSteps) return null;
  return { checkpointStep, editedFiles, readFiles, recentCommands, lastSteps, lastFocus };
}

export function analyzeTranscript(transcriptPath, { maxBytes = 512 * 1024 } = {}) {
  if (!transcriptPath || !existsSync(transcriptPath)) return null;
  let objs;
  try {
    objs = parseLines(readTail(transcriptPath, maxBytes));
  } catch {
    return null;
  }
  if (!objs.length) return null;

  let latestStep = 0;
  let lastCpIdx = -1;
  let lastCpStep = 0;
  let prevCpIdx = -1;
  let model = '';
  let lastEventTs = 0;
  for (let i = 0; i < objs.length; i++) {
    const o = objs[i];
    const step = Number(o.step_index) || i;
    if (step > latestStep) latestStep = step;
    if (typeof o.model === 'string' && o.model.trim()) model = normalizeModel(o.model);
    const ts = o.created_at ? Date.parse(o.created_at) : NaN;
    if (Number.isFinite(ts) && ts > lastEventTs) lastEventTs = ts;
    if (o.type === 'CHECKPOINT') {
      prevCpIdx = lastCpIdx;
      lastCpIdx = i;
      lastCpStep = step;
    }
  }

  let snap = null;
  for (let i = objs.length - 1; i >= 0; i--) {
    const o = objs[i];
    if (o.type === 'CHECKPOINT') {
      snap = { type: 'CHECKPOINT', step: Number(o.step_index) || 0, contextTotal: 0, cacheRead: 0, input: 0, hitRate: 0 };
      break;
    }
    if (typeof o.input_tokens !== 'number' && typeof o.cache_read_tokens !== 'number') continue;
    const input = o.input_tokens ?? 0;
    const cacheRead = o.cache_read_tokens ?? 0;
    const contextTotal = input + cacheRead;
    snap = {
      type: o.type || 'PLANNER_RESPONSE',
      step: Number(o.step_index) || 0,
      contextTotal,
      cacheRead,
      input,
      hitRate: contextTotal > 0 ? Math.round((cacheRead / contextTotal) * 1000) / 10 : 0
    };
    break;
  }

  let ledger = null;
  if (lastCpIdx >= 0 && latestStep - lastCpStep <= 15) {
    const startIdx = Math.max(0, prevCpIdx + 1, lastCpIdx - 180);
    ledger = extractSegmentLedger(objs, startIdx, lastCpIdx, lastCpStep);
  }
  const activeLedger = extractSegmentLedger(objs, Math.max(0, lastCpIdx + 1, objs.length - 180), objs.length, latestStep);
  const last = objs[objs.length - 1];
  return {
    snap,
    latestStep,
    lastCpStep,
    ledger,
    activeLedger,
    model,
    lastEventType: last?.type || '',
    lastEventTs
  };
}

export function buildLedgerMessage(ledger) {
  const lines = [
    `[Auto-Compact · Post-Compaction Deterministic State Ledger (Checkpoint Step #${ledger.checkpointStep})]`,
    `IMPORTANT WORKING-MEMORY NOTICE: Context compaction just occurred. Raw file contents and tool outputs prior to Step #${ledger.checkpointStep} were evicted from active context. You MUST re-read files via \`read_file\` before quoting exact line numbers, symbols, or applying edits.`
  ];
  if (ledger.lastFocus) lines.push(`- Last Active Focus before compaction: ${ledger.lastFocus}`);
  if (ledger.lastSteps?.length) {
    lines.push(`- Pre-Compaction Task Checklist: ${ledger.lastSteps.map(s => `[${s.status === 'done' ? 'x' : s.status === 'in_progress' ? '/' : ' '}] ${s.title}`).join(' | ')}`);
  }
  if (ledger.editedFiles.length) lines.push(`- Modified / Created Files prior to checkpoint (${ledger.editedFiles.length}):\n  ${ledger.editedFiles.join('\n  ')}`);
  if (ledger.readFiles.length) lines.push(`- Inspected Files prior to checkpoint (${ledger.readFiles.length}):\n  ${ledger.readFiles.join('\n  ')}`);
  if (ledger.recentCommands.length) lines.push(`- Recent Shell Commands prior to checkpoint: ${ledger.recentCommands.join(' ; ')}`);
  return lines.join('\n');
}

// ---- adaptive threshold (per model) ----

export function collectTokenEvents(transcriptPath, { maxBytes = 2 * 1024 * 1024 } = {}) {
  let objs;
  try {
    objs = parseLines(readTail(transcriptPath, maxBytes));
  } catch {
    return [];
  }
  const events = [];
  let model = '';
  let prev = null;
  let sawCheckpoint = false;
  for (const o of objs) {
    if (typeof o.model === 'string' && o.model.trim()) model = normalizeModel(o.model);
    const ts = o.created_at ? Date.parse(o.created_at) : 0;
    if (o.type === 'CHECKPOINT') {
      const own = (o.input_tokens ?? 0) + (o.cache_read_tokens ?? 0);
      events.push({ type: 'CHECKPOINT', contextTotal: Math.max(own, prev?.contextTotal || 0), input: 0, cacheRead: 0, ts, model, cacheDrop: false, unexpected: false });
      sawCheckpoint = true;
      continue;
    }
    if (typeof o.input_tokens !== 'number' && typeof o.cache_read_tokens !== 'number') continue;
    const input = o.input_tokens ?? 0;
    const cacheRead = o.cache_read_tokens ?? 0;
    let cacheDrop = false;
    let unexpected = false;
    if (!sawCheckpoint && prev && prev.cacheRead > 10000 && cacheRead < prev.cacheRead * 0.5) {
      cacheDrop = true;
      const gapSec = ts && prev.ts ? (ts - prev.ts) / 1000 : null;
      unexpected = prev.model === model && gapSec !== null && gapSec < 180;
    }
    const ev = { type: o.type || 'PLANNER_RESPONSE', contextTotal: input + cacheRead, input, cacheRead, ts, model, cacheDrop, unexpected, isError: o.status === 'ERROR' };
    events.push(ev);
    prev = ev;
    sawCheckpoint = false;
  }
  return events;
}

export function computeThresholdAdvice(events, now = Date.now()) {
  const recentCutoff = now - 14 * 24 * 60 * 60 * 1000;
  const recentEvs = events.filter(e => (e.ts || 0) >= recentCutoff);
  const activeEvs = recentEvs.length >= 10 ? recentEvs : events;
  const allCp = events.filter(e => e.type === 'CHECKPOINT' && e.contextTotal > 50000);
  const recentCp = activeEvs.filter(e => e.type === 'CHECKPOINT' && e.contextTotal > 50000);
  const cps = recentCp.length >= 3 ? recentCp : allCp;
  const maxObserved = activeEvs.reduce((m, e) => Math.max(m, e.contextTotal || 0), 0);

  let ceiling;
  if (cps.length >= 4) {
    const sorted = cps.map(e => e.contextTotal).sort((a, b) => a - b);
    ceiling = Math.round(sorted[Math.min(sorted.length - 1, Math.floor((sorted.length - 1) * 0.75))]);
  } else if (cps.length > 0) {
    ceiling = Math.round(cps.reduce((s, e) => s + e.contextTotal, 0) / cps.length);
  } else {
    ceiling = Math.max(DEFAULT_CEILING, maxObserved);
  }

  const drops = activeEvs.filter(e => e.cacheDrop);
  const unexpectedDrops = drops.filter(e => e.unexpected);
  const llmSteps = activeEvs.filter(e => e.type !== 'CHECKPOINT' && !e.isError).length;
  const rate = llmSteps > 0 ? unexpectedDrops.length / llmSteps : 0;
  const avgRewarm = unexpectedDrops.length ? unexpectedDrops.reduce((s, e) => s + e.input, 0) / unexpectedDrops.length : 0;
  let ratio = 0.78;
  if (unexpectedDrops.length >= 5 && (rate >= 0.03 || avgRewarm >= 80000)) ratio = 0.74;
  if (unexpectedDrops.length >= 5 && (rate >= 0.06 || avgRewarm >= 120000)) ratio = 0.7;

  const raw = Math.max(120000, Math.min(ceiling - 30000, ceiling * ratio));
  const recommendedCompact = Math.round(raw / 10000) * 10000;
  return { recommendedCompact, observedCeiling: ceiling, maxObserved, cpSampleCount: cps.length, unexpectedDropCount: unexpectedDrops.length };
}

export function computeAutoThresholds(brainDir, { now = Date.now(), maxConversations = 60 } = {}) {
  const out = { computedAt: now, globalK: 0, byModel: {}, samples: 0 };
  if (!brainDir || !existsSync(brainDir)) return out;
  const cutoff = now - 30 * 24 * 60 * 60 * 1000;
  const files = [];
  try {
    for (const ent of readdirSync(brainDir, { withFileTypes: true })) {
      if (!ent.isDirectory() || !safeId(ent.name)) continue;
      const p = join(brainDir, ent.name, '.system_generated', 'logs', 'transcript.jsonl');
      try {
        const st = statSync(p);
        if (st.mtimeMs >= cutoff) files.push({ p, m: st.mtimeMs });
      } catch {}
    }
  } catch {
    return out;
  }
  files.sort((a, b) => b.m - a.m);
  const all = [];
  for (const f of files.slice(0, maxConversations)) all.push(...collectTokenEvents(f.p));
  out.samples = all.length;
  if (!all.length) return out;
  const toK = adv => Math.max(80, Math.round(adv.recommendedCompact / 1000));
  out.globalK = toK(computeThresholdAdvice(all, now));
  const groups = new Map();
  for (const e of all) {
    if (!e.model) continue;
    if (!groups.has(e.model)) groups.set(e.model, []);
    groups.get(e.model).push(e);
  }
  for (const [model, evs] of groups) {
    if (evs.length >= 10) out.byModel[model] = toK(computeThresholdAdvice(evs, now));
  }
  return out;
}

export function resolveThresholdK(options, cache, model) {
  const manual = Math.max(50, Number(options?.thresholdK) || 180);
  if (options?.thresholdMode !== 'auto') return { k: manual, basis: 'manual' };
  const m = normalizeModel(model);
  if (m && cache?.byModel?.[m]) return { k: cache.byModel[m], basis: 'model' };
  if (cache?.globalK) return { k: cache.globalK, basis: 'recent' };
  return { k: manual, basis: 'fallback' };
}

export function idleGuardFor(thresholdK, idleTtlMinutes) {
  const rawMinK = Math.round((thresholdK * 0.65) / 10) * 10;
  const minK = Math.max(80, Math.min(Math.max(90, thresholdK - 20), rawMinK));
  const resetMin = Math.max(0, Number(idleTtlMinutes) || 0);
  const maxPerHour = Math.max(2, Math.min(12, Math.floor(60 / Math.max(3, resetMin || 3) / 2)));
  return { enabled: resetMin > 0, minK, minTokens: minK * 1000, resetMs: resetMin * 60000, maxPerHour };
}

// ---- persistence (shared by hook process and sidecar) ----

export function convStore(dataDir) {
  const dir = join(dataDir, 'conv');
  const file = id => join(dir, `${id}.json`);
  return {
    dir,
    read(id) {
      return readJson(file(id), {}) || {};
    },
    write(id, value) {
      if (!writeJsonAtomic(file(id), { ...value, id, updatedAt: Date.now() })) {
        throw new Error('conv store write failed');
      }
      return true;
    },
    list() {
      if (!existsSync(dir)) return [];
      const out = [];
      for (const name of readdirSync(dir)) {
        if (!name.endsWith('.json')) continue;
        const id = safeId(name.slice(0, -5));
        if (!id) continue;
        const v = readJson(join(dir, name), null);
        if (v) out.push({ ...v, id });
      }
      return out.sort((a, b) => (b.updatedAt || 0) - (a.updatedAt || 0));
    }
  };
}

export const thresholdCachePath = dataDir => join(dataDir, 'threshold.json');
export const readThresholdCache = dataDir => readJson(thresholdCachePath(dataDir), null);

export function historyStore(dataDir) {
  const file = join(dataDir, 'history.jsonl');
  const readAll = () => {
    try {
      if (!existsSync(file)) return [];
      return readFileSync(file, 'utf8').split('\n').filter(Boolean).map(l => {
        try { return JSON.parse(l); } catch { return null; }
      }).filter(Boolean);
    } catch {
      return [];
    }
  };
  return {
    file,
    append(entry) {
      try {
        mkdirSync(dataDir, { recursive: true });
        appendFileSync(file, JSON.stringify({ ts: Date.now(), ...entry }) + '\n', { mode: 0o600 });
        return true;
      } catch {
        return false;
      }
    },
    list(limit = HISTORY_LIMIT) {
      return readAll().slice(-limit).reverse();
    },
    compact(keep = 200) {
      const all = readAll();
      if (all.length <= keep) return;
      const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
      try {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(tmp, all.slice(-keep).map(e => JSON.stringify(e)).join('\n') + '\n', { mode: 0o600 });
        renameSync(tmp, file);
      } catch {
        try { renameSync(tmp, file); } catch {}
        throw new Error('history compact failed');
      }
    },
    clear() {
      try { writeFileSync(file, '', { mode: 0o600 }); } catch {}
    }
  };
}

export const STR = {
  blocked: {
    'zh-CN': '[自动压缩] 当前上下文占用 {cur} 已达到阈值 {th}（{pct}%，缓存命中 {hit}）。\n请先发送 /compact 压缩上下文再继续，或在 mods-plus 面板调整阈值和模式。',
    'zh-TW': '[自動壓縮] 目前上下文佔用 {cur} 已達到閾值 {th}（{pct}%，快取命中 {hit}）。\n請先傳送 /compact 壓縮上下文再繼續，或在 mods-plus 面板調整閾值和模式。',
    en: '[Auto-compact] Context {cur} reached the threshold {th} ({pct}%, cache hit {hit}).\nSend /compact before continuing, or adjust the threshold and mode in the mods-plus panel.'
  }
};
