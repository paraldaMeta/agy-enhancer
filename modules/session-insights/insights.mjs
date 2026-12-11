// Cross-session insights: per-transcript summaries with an mtime/size cache, then
// KPIs, 7-day trends, an hour x weekday heatmap and top distributions.
// Summary extraction, project/skill/command inference and aggregation adapted from
// wycocoyu/agy-context-dashboard sidecars/panel/insights.mjs
// (MIT, Copyright (c) 2026 AG Pulse contributors). Pricing / cost estimation is omitted.
import { lstat, mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { formatModel } from './request-logs.mjs';
import { cleanText, discoverSessions, streamJsonl } from './sources.mjs';

const SCHEMA = 1;
const CACHE_FILE = 'insights-cache-v1.json';
const ACTIVE_GAP_CAP_MS = 15 * 60 * 1000;
const PARSE_CONCURRENCY = 2;

const stripQuotes = value => {
  let text = typeof value === 'string' ? value.trim() : '';
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) text = text.slice(1, -1).trim();
  return text;
};

const countOrZero = value => {
  if (typeof value === 'number') return Number.isSafeInteger(value) && value >= 0 ? value : 0;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const n = Number(value.trim());
    return Number.isSafeInteger(n) && n >= 0 ? n : 0;
  }
  return 0;
};

export function extractBaseCommand(commandLine) {
  const text = cleanText(stripQuotes(commandLine), 512);
  if (!text) return null;
  for (let token of text.split(/\s+/)) {
    if (!token) continue;
    if (/^[A-Za-z_][A-Za-z0-9_]*=/.test(token)) continue;
    if (/^(?:env|sudo|command|time|nohup)$/i.test(token)) continue;
    token = token.replace(/^["']|["']$/g, '');
    const base = basename(token).replace(/[^A-Za-z0-9._-]/g, '').slice(0, 32);
    if (base) return base;
  }
  return null;
}

export function extractSkillName(filePath) {
  const match = stripQuotes(filePath).match(/(?:^|[\\/])skills[\\/](?:shared[\\/])?([^\\/]+)[\\/]SKILL\.md$/i);
  return match ? cleanText(match[1], 64) || null : null;
}

export function inferProjectName(pathValue, isCwd = false) {
  const raw = stripQuotes(pathValue);
  if (!raw) return null;
  const clean = raw.replace(/^file:\/\//, '').replace(/\\/g, '/');
  if (!clean || clean === '/' || clean.startsWith('/tmp/')) return null;
  if (/\/\.gemini\/(?:config|antigravity\/brain|antigravity\/daemon)\b/i.test(clean)) return null;
  const repoWt = clean.match(/\/([^/.][^/]*)\/\.worktrees\/[^/]+/);
  if (repoWt?.[1] && !/^(?:Code|dev|projects|repos|workspace)$/i.test(repoWt[1])) return cleanText(repoWt[1], 64);
  const agWt = clean.match(/\/\.gemini\/antigravity\/worktrees\/[^/]+\/([^/.][^/]*)/i);
  if (agWt?.[1]) return cleanText(agWt[1], 64);
  const known = clean.match(/\/(?:Code|dev|projects|repos|workspace)\/([^/.][^/]*)/);
  if (known?.[1]) return cleanText(known[1], 64);
  if (isCwd) {
    const base = basename(clean);
    if (base && !base.startsWith('.') && !['mac', 'Users', 'home'].includes(base)) return cleanText(base, 64);
  }
  return null;
}

const topRecord = (map, limit = 32) => Object.fromEntries([...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, limit));
const addMap = (map, key, inc = 1) => { if (key) map.set(key, (map.get(key) || 0) + inc); };

const WEEKDAY = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
const formatters = new Map();
/** Local calendar parts for a timestamp in `timeZone`: { date: 'YYYY-MM-DD', hour: 0-23, weekday: 0(Sun)-6 }. */
export function localParts(ms, timeZone) {
  let fmt = formatters.get(timeZone);
  if (!fmt) {
    try {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });
    } catch {
      fmt = new Intl.DateTimeFormat('en-US', { timeZone: 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hourCycle: 'h23', weekday: 'short' });
    }
    formatters.set(timeZone, fmt);
  }
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map(x => [x.type, x.value]));
  return { date: `${p.year}-${p.month}-${p.day}`, hour: Number(p.hour) % 24, weekday: WEEKDAY[p.weekday] ?? 0 };
}

export const systemTimeZone = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

/** Stream one transcript into a compact numeric summary (no prompt or tool bodies are kept). */
export async function summarizeTranscript(filePath, sessionId, { timeZone = systemTimeZone(), maxBytes } = {}) {
  let steps = 0, rounds = 0, modelCalls = 0, toolCalls = 0, compactions = 0;
  let firstAtMs = null, lastAtMs = null, prevAtMs = null, activeMs = 0, lastContextTokens = 0;
  const tokens = { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, total: 0 };
  const models = new Map();
  const days = {};
  const hours = {};
  const tools = new Map();
  const commands = new Map();
  const skills = new Map();
  const projects = new Map();

  const { truncated } = await streamJsonl(filePath, obj => {
    if (!obj || typeof obj !== 'object') return;
    steps++;
    const type = typeof obj.type === 'string' ? obj.type.replace(/^CORTEX_STEP_TYPE_/, '') : '';
    const ts = typeof obj.created_at === 'string' ? Date.parse(obj.created_at) : NaN;
    if (Number.isFinite(ts)) {
      if (firstAtMs === null || ts < firstAtMs) firstAtMs = ts;
      if (lastAtMs === null || ts > lastAtMs) lastAtMs = ts;
      if (prevAtMs !== null && ts > prevAtMs) activeMs += Math.min(ACTIVE_GAP_CAP_MS, ts - prevAtMs);
      prevAtMs = ts;
    }
    if (/^(?:COMPACTION|CONTEXT_COMPACTION)$/.test(type)) compactions++;
    if (type === 'USER_INPUT') rounds++;
    else if (type === 'PLANNER_RESPONSE') modelCalls++;

    const inTok = countOrZero(obj.input_tokens);
    const readTok = countOrZero(obj.cache_read_tokens);
    const writeTok = countOrZero(obj.cache_write_tokens);
    const outTok = countOrZero(obj.output_tokens);
    const parts = Number.isFinite(ts) ? localParts(ts, timeZone) : null;
    if (inTok || readTok || writeTok || outTok) {
      const sum = inTok + readTok + writeTok + outTok;
      tokens.uncached += inTok;
      tokens.cacheRead += readTok;
      tokens.cacheWrite += writeTok;
      tokens.output += outTok;
      tokens.total += sum;
      if (inTok + readTok + writeTok > 0) lastContextTokens = inTok + readTok + writeTok;
      const name = formatModel(obj.model);
      const m = models.get(name) || { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, requests: 0 };
      m.uncached += inTok; m.cacheRead += readTok; m.cacheWrite += writeTok; m.output += outTok; m.requests++;
      models.set(name, m);
      if (parts) {
        const d = days[parts.date] ||= { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, requests: 0 };
        d.uncached += inTok; d.cacheRead += readTok; d.cacheWrite += writeTok; d.output += outTok; d.requests++;
        const key = `${parts.weekday}-${parts.hour}`;
        const h = hours[key] ||= [0, 0];
        h[0] += 1;
        h[1] += sum;
      }
    } else if (parts) {
      days[parts.date] ||= { uncached: 0, cacheRead: 0, cacheWrite: 0, output: 0, requests: 0 };
    }

    if (Array.isArray(obj.tool_calls)) {
      for (const tc of obj.tool_calls) {
        if (!tc || typeof tc !== 'object') continue;
        const name = cleanText(tc.name, 64);
        if (name) { toolCalls++; addMap(tools, name); }
        const args = tc.args && typeof tc.args === 'object' ? tc.args : null;
        if (!args) continue;
        if (args.CommandLine) addMap(commands, extractBaseCommand(args.CommandLine));
        const candidate = args.Path || args.AbsolutePath || args.TargetFile || args.DirectoryPath || args.SearchPath;
        addMap(skills, extractSkillName(candidate));
        addMap(projects, inferProjectName(args.Cwd || args.cwd, true) || inferProjectName(candidate, false));
      }
    }
  }, { maxBytes });

  let primaryModel = null, maxReq = -1;
  for (const [name, b] of models) if (b.requests > maxReq) { maxReq = b.requests; primaryModel = name; }
  let project = null, maxProj = -1;
  for (const [name, hits] of projects) if (hits > maxProj) { maxProj = hits; project = name; }

  return {
    id: sessionId.toLowerCase(),
    firstAt: firstAtMs !== null ? new Date(firstAtMs).toISOString() : null,
    lastAt: lastAtMs !== null ? new Date(lastAtMs).toISOString() : null,
    activeMs,
    steps,
    rounds,
    modelCalls,
    toolCalls,
    compactions,
    lastContextTokens,
    primaryModel,
    project,
    tokens,
    models: Object.fromEntries(models),
    days,
    hours,
    tools: topRecord(tools),
    commands: topRecord(commands),
    skills: topRecord(skills),
    ...(truncated ? { truncated: true } : {})
  };
}

function lastNDays(today, count) {
  const end = Date.parse(`${today}T00:00:00Z`);
  return Array.from({ length: count }, (_, i) => new Date(end - (count - 1 - i) * 86400000).toISOString().slice(0, 10));
}

const pctChange = (cur, prev) => (prev > 0 ? (cur - prev) / prev : null);

/** Aggregate session summaries into the overview payload. `titles` maps id → { title, ... }. */
export function buildOverview(summaries, { titles = null, query = '', sort = 'recent', now = Date.now(), timeZone = systemTimeZone(), cacheInfo = null } = {}) {
  const today = localParts(now, timeZone).date;
  const q = cleanText(query, 80).toLowerCase();
  const k = { totalSessions: 0, totalTokens: 0, uncachedTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalRounds: 0, totalModelCalls: 0, totalToolCalls: 0, totalActiveMs: 0, compactions: 0 };
  const daily = new Map();
  const grid = Array.from({ length: 7 }, () => Array.from({ length: 24 }, () => ({ requests: 0, tokens: 0 })));
  const projectMap = new Map();
  const skillMap = new Map();
  const toolMap = new Map();
  const commandMap = new Map();
  const modelMap = new Map();
  const rows = [];

  for (const item of summaries) {
    if (!item || typeof item !== 'object') continue;
    const id = String(item.id || '').toLowerCase();
    const tok = item.tokens || {};
    k.totalSessions++;
    k.totalTokens += tok.total || 0;
    k.uncachedTokens += tok.uncached || 0;
    k.cacheReadTokens += tok.cacheRead || 0;
    k.cacheWriteTokens += tok.cacheWrite || 0;
    k.outputTokens += tok.output || 0;
    k.totalRounds += item.rounds || 0;
    k.totalModelCalls += item.modelCalls || 0;
    k.totalToolCalls += item.toolCalls || 0;
    k.totalActiveMs += item.activeMs || 0;
    k.compactions += item.compactions || 0;

    for (const [day, d] of Object.entries(item.days || {})) {
      const b = daily.get(day) || { date: day, sessions: 0, requests: 0, uncachedTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 };
      b.sessions++;
      b.requests += d.requests || 0;
      b.uncachedTokens += d.uncached || 0;
      b.cacheReadTokens += d.cacheRead || 0;
      b.cacheWriteTokens += d.cacheWrite || 0;
      b.outputTokens += d.output || 0;
      b.totalTokens += (d.uncached || 0) + (d.cacheRead || 0) + (d.cacheWrite || 0) + (d.output || 0);
      daily.set(day, b);
    }
    for (const [key, [reqs, toks]] of Object.entries(item.hours || {})) {
      const [wd, hr] = key.split('-').map(Number);
      if (!(wd >= 0 && wd < 7 && hr >= 0 && hr < 24)) continue;
      grid[wd][hr].requests += reqs || 0;
      grid[wd][hr].tokens += toks || 0;
    }
    if (item.project) {
      const p = projectMap.get(item.project) || { name: item.project, sessions: 0, tokens: 0 };
      p.sessions++;
      p.tokens += tok.total || 0;
      projectMap.set(item.project, p);
    }
    for (const [name, count] of Object.entries(item.skills || {})) {
      const s = skillMap.get(name) || { name, count: 0, sessions: 0 };
      s.count += count;
      s.sessions++;
      skillMap.set(name, s);
    }
    for (const [name, count] of Object.entries(item.tools || {})) toolMap.set(name, (toolMap.get(name) || 0) + count);
    for (const [name, count] of Object.entries(item.commands || {})) commandMap.set(name, (commandMap.get(name) || 0) + count);
    for (const [name, mb] of Object.entries(item.models || {})) {
      const m = modelMap.get(name) || { name, requests: 0, totalTokens: 0, outputTokens: 0, cacheReadTokens: 0, inputTokens: 0 };
      const input = (mb.uncached || 0) + (mb.cacheRead || 0) + (mb.cacheWrite || 0);
      m.requests += mb.requests || 0;
      m.inputTokens += input;
      m.cacheReadTokens += mb.cacheRead || 0;
      m.outputTokens += mb.output || 0;
      m.totalTokens += input + (mb.output || 0);
      modelMap.set(name, m);
    }

    const meta = titles?.get?.(id) || null;
    const title = meta?.title || (item.project ? `${item.project} · ${id.slice(0, 8)}` : `Session ${id.slice(0, 8)}`);
    const input = (tok.uncached || 0) + (tok.cacheRead || 0) + (tok.cacheWrite || 0);
    const modifiedAt = meta?.modifiedAt || item.lastAt || item.firstAt || null;
    if (q && ![title, item.project || '', item.primaryModel || '', id].some(s => s.toLowerCase().includes(q))) continue;
    rows.push({
      id,
      title,
      project: item.project || null,
      model: item.primaryModel || null,
      role: meta?.role || null,
      modifiedAt,
      modifiedMs: modifiedAt ? Date.parse(modifiedAt) || 0 : 0,
      rounds: item.rounds || 0,
      steps: Math.max(item.steps || 0, meta?.steps || 0),
      totalTokens: tok.total || 0,
      currentContextTokens: item.lastContextTokens || 0,
      cacheHitRate: input > 0 ? (tok.cacheRead || 0) / input : null,
      toolCalls: item.toolCalls || 0,
      activeMs: item.activeMs || 0
    });
  }

  rows.sort((a, b) => {
    if (sort === 'tokens') return b.totalTokens - a.totalTokens || b.modifiedMs - a.modifiedMs;
    if (sort === 'context') return b.currentContextTokens - a.currentContextTokens || b.modifiedMs - a.modifiedMs;
    return b.modifiedMs - a.modifiedMs;
  });

  const blankDay = date => ({ date, sessions: 0, requests: 0, uncachedTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0, outputTokens: 0, totalTokens: 0 });
  const dates = lastNDays(today, 14);
  const last14 = dates.map(date => daily.get(date) || blankDay(date));
  const last7Days = last14.slice(7);
  const prev7 = last14.slice(0, 7);
  const sum = (list, key) => list.reduce((n, d) => n + d[key], 0);
  const trend = {};
  for (const key of ['sessions', 'requests', 'totalTokens', 'outputTokens']) {
    const current = sum(last7Days, key);
    const previous = sum(prev7, key);
    trend[key] = { current, previous, change: pctChange(current, previous) };
  }
  const curIn = sum(last7Days, 'uncachedTokens') + sum(last7Days, 'cacheReadTokens') + sum(last7Days, 'cacheWriteTokens');
  const prevIn = sum(prev7, 'uncachedTokens') + sum(prev7, 'cacheReadTokens') + sum(prev7, 'cacheWriteTokens');
  trend.cacheHitRate = {
    current: curIn > 0 ? sum(last7Days, 'cacheReadTokens') / curIn : null,
    previous: prevIn > 0 ? sum(prev7, 'cacheReadTokens') / prevIn : null
  };

  let maxRequests = 0;
  let maxTokens = 0;
  for (const row of grid) for (const cell of row) { maxRequests = Math.max(maxRequests, cell.requests); maxTokens = Math.max(maxTokens, cell.tokens); }

  const totalInput = k.uncachedTokens + k.cacheReadTokens + k.cacheWriteTokens;
  return {
    version: 1,
    today,
    timeZone,
    kpis: { ...k, avgCacheHitRate: totalInput > 0 ? k.cacheReadTokens / totalInput : null, activeDays: [...daily.values()].filter(d => d.requests > 0).length },
    last7Days,
    trend,
    heatmap: {
      weekdays: grid.map(row => row.map(c => c.requests)),
      tokens: grid.map(row => row.map(c => c.tokens)),
      maxRequests,
      maxTokens
    },
    distributions: {
      projects: [...projectMap.values()].sort((a, b) => b.tokens - a.tokens || b.sessions - a.sessions).slice(0, 10),
      skills: [...skillMap.values()].sort((a, b) => b.count - a.count || b.sessions - a.sessions).slice(0, 10),
      tools: [...toolMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 12),
      commands: [...commandMap.entries()].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count).slice(0, 12),
      models: [...modelMap.values()].sort((a, b) => b.totalTokens - a.totalTokens).slice(0, 10)
    },
    totalMatchingSessions: rows.length,
    sessions: rows.slice(0, 200).map(({ modifiedMs: _drop, ...row }) => row),
    cacheInfo
  };
}

async function runPool(items, concurrency, fn) {
  let cursor = 0;
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      await fn(items[idx], idx);
    }
  }));
}

/**
 * Lazy scanner. Nothing runs until overview() is called; each transcript is re-parsed
 * only when its size or mtime changes. The cache lives in `dataDir/insights-cache-v1.json`.
 */
export function createInsightsScanner({ brainDir, dataDir, timeZone = systemTimeZone(), now = Date.now, cacheTtlMs = 30_000, maxSessions = () => 1000, maxBytesPerSession = 64 * 1024 * 1024 }) {
  const cachePath = dataDir ? join(dataDir, CACHE_FILE) : null;
  let disk = null;
  let memory = null;
  let scannedAt = 0;
  let inflight = null;
  let disposed = false;

  const loadDisk = async () => {
    if (disk) return disk;
    disk = { schema: SCHEMA, timeZone, entries: {} };
    if (!cachePath) return disk;
    try {
      const info = await lstat(cachePath);
      if (!info.isFile() || info.size > 64 * 1024 * 1024) return disk;
      const parsed = JSON.parse(await readFile(cachePath, 'utf8'));
      if (parsed?.schema === SCHEMA && parsed.timeZone === timeZone && parsed.entries && typeof parsed.entries === 'object') disk = parsed;
    } catch {}
    return disk;
  };

  const saveDisk = async () => {
    if (!cachePath || disposed) return;
    await mkdir(dataDir, { recursive: true });
    const tmp = `${cachePath}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    try {
      await writeFile(tmp, JSON.stringify(disk), { mode: 0o600 });
      await rename(tmp, cachePath);
    } finally {
      await unlink(tmp).catch(() => {});
    }
  };

  const scan = async ({ force = false } = {}) => {
    if (!force && memory && now() - scannedAt < cacheTtlMs) return memory;
    if (inflight) return inflight;
    inflight = (async () => {
      const started = now();
      const limit = Math.max(1, Number(maxSessions()) || 1000);
      const targets = await discoverSessions(brainDir, { limit: limit + 1 });
      const truncated = targets.length > limit;
      const list = targets.slice(0, limit);
      const store = await loadDisk();
      const next = {};
      const summaries = [];
      let parsedNow = 0;
      let cacheHits = 0;
      await runPool(list, PARSE_CONCURRENCY, async t => {
        if (disposed) return;
        const prev = store.entries[t.id];
        if (!force && prev?.size === t.size && prev?.mtimeMs === t.mtimeMs && prev.summary) {
          cacheHits++;
          next[t.id] = prev;
          summaries.push(prev.summary);
          return;
        }
        try {
          const summary = await summarizeTranscript(t.path, t.id, { timeZone, maxBytes: maxBytesPerSession });
          parsedNow++;
          next[t.id] = { size: t.size, mtimeMs: t.mtimeMs, summary };
          summaries.push(summary);
        } catch {}
      });
      const changed = parsedNow > 0 || Object.keys(store.entries).length !== Object.keys(next).length;
      store.entries = next;
      if (changed) await saveDisk().catch(() => {});
      memory = { summaries, cacheInfo: { totalScanned: list.length, parsedNow, cacheHits, truncated, scanMs: Math.max(0, Math.round(now() - started)) } };
      scannedAt = now();
      return memory;
    })().finally(() => { inflight = null; });
    return inflight;
  };

  return {
    scan,
    async overview({ force = false, titles = null, query = '', sort = 'recent' } = {}) {
      const { summaries, cacheInfo } = await scan({ force });
      return buildOverview(summaries, { titles, query, sort, now: now(), timeZone, cacheInfo });
    },
    dispose() {
      disposed = true;
      memory = null;
      disk = null;
    }
  };
}
