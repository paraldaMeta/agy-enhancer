import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';
import { JSDOM } from 'jsdom';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import createApi, { openExpression } from './api.mjs';
import { buildAuditFromTranscript, classifyFileOperation } from './audit.mjs';
import { createInsightsScanner, extractBaseCommand, localParts } from './insights.mjs';
import tools from './mcp.mjs';
import { decodeGeneratorMetadata } from './protobuf.mjs';
import { formatModel, queryRows, readSessionRequests } from './request-logs.mjs';
import { createService, filterAuditSteps } from './service.mjs';
import { loadSqlite } from './sources.mjs';

const A = '11111111-2222-3333-4444-555555555555';
const B = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';

function transcriptLines(day = '2026-12-07') {
  return [
    { step_index: 0, type: 'USER_INPUT', created_at: `${day}T09:00:00Z`, content: 'fix the bug' },
    { step_index: 1, type: 'PLANNER_RESPONSE', created_at: `${day}T09:00:05Z`, model: 'gemini-4-neon-high', input_tokens: 20000, cache_read_tokens: 0, output_tokens: 300, thinking: 'hmm', tool_calls: [
      { name: 'view_file', args: { AbsolutePath: '/Users/me/projects/app/src/a.js' } },
      { name: 'run_command', args: { CommandLine: 'FOO=1 npm test', Cwd: '/Users/me/projects/app' } }
    ] },
    { step_index: 2, type: 'RUN_COMMAND', created_at: `${day}T09:00:09Z` },
    ...Array.from({ length: 5 }, (_, i) => ({ step_index: 3 + i, type: 'PLANNER_RESPONSE', created_at: `${day}T09:01:0${i}Z`, model: 'gemini-4-neon-high', input_tokens: 500, cache_read_tokens: 20000 + i * 100, output_tokens: 120, tool_calls: [{ name: 'replace_file_content', args: { TargetFile: '/Users/me/projects/app/src/a.js' } }] })),
    { step_index: 8, type: 'PLANNER_RESPONSE', created_at: `${day}T14:30:00Z`, model: 'claude-sonnet-4-6', input_tokens: 90000, cache_read_tokens: 1000, output_tokens: 50, content: 'done' }
  ];
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), 'ptmod-si-'));
  const brain = join(root, 'brain');
  const app = join(root, 'app');
  const data = join(root, 'data');
  for (const [id, day] of [[A, '2026-12-07'], [B, '2026-12-10']]) {
    const dir = join(brain, id, '.system_generated', 'logs');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'transcript.jsonl'), transcriptLines(day).map(l => JSON.stringify(l)).join('\n') + '\n{bad json\n');
  }
  mkdirSync(join(brain, 'not-a-guid'), { recursive: true });
  mkdirSync(app, { recursive: true });
  mkdirSync(data, { recursive: true });
  return { root, brain, app, data, transcript: id => join(brain, id, '.system_generated', 'logs', 'transcript.jsonl') };
}

// Minimal protobuf writer mirroring the field layout documented in protobuf.mjs.
const varint = n => { const out = []; do { let b = n % 128; n = Math.floor(n / 128); if (n) b |= 0x80; out.push(b); } while (n); return Buffer.from(out); };
const field = (no, wire, payload) => Buffer.concat([varint(no * 8 + wire), wire === 2 ? Buffer.concat([varint(payload.length), payload]) : varint(payload)]);
const msg = (...parts) => Buffer.concat(parts);
const durationMsg = s => msg(field(1, 0, Math.floor(s)), field(2, 0, Math.round((s % 1) * 1e9)));
function generatorBlob({ steps, uncached, output, cacheRead, ttft, duration, display }) {
  const usage = msg(field(2, 0, uncached), field(3, 0, output), field(5, 0, cacheRead));
  const chat = msg(field(4, 2, usage), field(11, 2, durationMsg(ttft)), field(12, 2, durationMsg(duration)), field(21, 2, Buffer.from(display)));
  return msg(field(1, 2, chat), field(2, 2, Buffer.concat(steps.map(varint))));
}

test('formatModel and command helpers', () => {
  assert.equal(formatModel('gemini-4-neon-high'), 'Gemini 4 Neon (High)');
  assert.equal(formatModel('model_placeholder_m533'), 'Gemini 4 Neon (Medium)');
  assert.equal(formatModel('Claude Sonnet 4.6 (Thinking)'), 'Claude Sonnet 4.6 (Thinking)');
  assert.equal(extractBaseCommand('FOO=1 sudo /usr/bin/git status'), 'git');
  assert.deepEqual(classifyFileOperation('write_to_file', { TargetFile: 'file:///tmp/x.md' }), { path: '/tmp/x.md', op: 'write' });
});

test('protobuf generator metadata decodes usage and timing', () => {
  const gen = decodeGeneratorMetadata(generatorBlob({ steps: [1, 2], uncached: 20000, output: 300, cacheRead: 0, ttft: 4.5, duration: 2, display: 'Gemini 4 Neon (High)' }));
  assert.deepEqual(gen.stepIndices, [1, 2]);
  assert.equal(gen.uncached, 20000);
  assert.equal(gen.output, 300);
  assert.equal(gen.ttft, 4.5);
  assert.equal(gen.duration, 2);
  assert.equal(gen.modelDisplay, 'Gemini 4 Neon (High)');
  assert.equal(decodeGeneratorMetadata(Buffer.from([0xff, 0xff])), null);
});

test('request rows from transcript, paging, filters and speed classification', async () => {
  const fx = fixture();
  const rows = await readSessionRequests(fx.transcript(A), A, [
    { index: 0, stepIndices: [1, 2], modelDisplay: 'Gemini 4 Neon (High)', uncached: 20000, output: 300, cacheRead: 0, cacheWrite: 0, ttft: 4.5, duration: 2 },
    { index: 1, stepIndices: [8], modelDisplay: 'Claude Sonnet 4.6', uncached: 90000, output: 50, cacheRead: 1000, cacheWrite: 0, ttft: 3, duration: 0.2 }
  ]);
  assert.equal(rows.length, 7);
  const res = queryRows(rows, { pageSize: 10 });
  assert.equal(res.total, 7);
  assert.equal(res.items[0].stepIndex, 8, 'newest first');
  assert.equal(res.items[0].rateStatus, 'buffered');
  assert.equal(res.items[0].tps, null);
  const first = res.items.find(r => r.stepIndex === 1);
  assert.equal(first.ttft, 4.5);
  assert.equal(first.tps, 150);
  assert.equal(first.inputTokens, 20000);
  assert.ok(res.models.includes('Gemini 4 Neon (High)'));
  const neon = queryRows(rows, { model: 'gemini-4-neon-high' });
  assert.equal(neon.total, 6);
  assert.equal(neon.summary.medianTps, 150);
  const paged = queryRows(rows, { pageSize: 10, page: 99 });
  assert.equal(paged.page, 1);
});

test('generator timing is merged from conversations/<id>.db when node:sqlite exists', async t => {
  const Database = await loadSqlite();
  if (!Database) return t.skip('node:sqlite unavailable');
  const fx = fixture();
  mkdirSync(join(fx.app, 'conversations'), { recursive: true });
  const db = new Database(join(fx.app, 'conversations', `${A}.db`));
  db.exec('CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB)');
  db.prepare('INSERT INTO gen_metadata (idx, data) VALUES (?, ?)').run(0, generatorBlob({ steps: [1], uncached: 20000, output: 300, cacheRead: 0, ttft: 4.5, duration: 2, display: 'Gemini 4 Neon (High)' }));
  db.close();
  const svc = createService({ brainDir: fx.brain, appDataDir: fx.app, dataDir: fx.data });
  const res = await svc.requests({ conversationId: A });
  assert.equal(res.scope, 'session');
  assert.equal(res.timingAvailable, true);
  const row = res.items.find(r => r.stepIndex === 1);
  assert.equal(row.ttft, 4.5);
  assert.equal(row.duration, 2);
  assert.equal(row.tps, 150);
  const merged = await svc.requests({});
  assert.equal(merged.scope, 'recent');
  assert.equal(merged.sessionsScanned, 2);
  assert.equal(merged.total, 14);
  svc.dispose();
});

test('audit collects files, commands, thrashing and filterable steps', async () => {
  const fx = fixture();
  const audit = await buildAuditFromTranscript(fx.transcript(A), A);
  assert.equal(audit.totalSteps, 9);
  assert.equal(audit.totalCommands, 1);
  assert.equal(audit.commands[0].command, 'FOO=1 npm test');
  assert.equal(audit.commands[0].stepIndex, 1);
  const file = audit.files[0];
  assert.equal(file.name, 'a.js');
  assert.equal(file.edits, 5);
  assert.equal(file.thrashing, true);
  assert.deepEqual(file.ops, ['edit', 'read']);
  assert.equal(audit.counts.user, 1);
  assert.ok(audit.steps.find(s => s.index === 8).categories.includes('spikes'), 'big uncached jump is flagged');
  assert.equal(filterAuditSteps(audit, { category: 'user' }).length, 1);
  assert.deepEqual(filterAuditSteps(audit, { query: 'npm' }).map(s => s.index), [1]);
  assert.deepEqual(filterAuditSteps(audit, { fromStep: 7 }).map(s => s.index), [7, 8]);
});

test('insights: KPIs, heatmap, 7-day trend and mtime cache in dataDir', async () => {
  const fx = fixture();
  const now = Date.parse('2026-12-11T12:00:00Z');
  const scanner = createInsightsScanner({ brainDir: fx.brain, dataDir: fx.data, timeZone: 'UTC', now: () => now, cacheTtlMs: 0 });
  const o = await scanner.overview();
  assert.equal(o.kpis.totalSessions, 2);
  assert.equal(o.kpis.totalModelCalls, 14);
  assert.equal(o.kpis.totalRounds, 2);
  assert.equal(o.today, '2026-12-11');
  assert.equal(o.last7Days.length, 7);
  assert.equal(o.last7Days.at(-1).date, '2026-12-11');
  const dec7 = o.last7Days.find(d => d.date === '2026-12-07');
  assert.equal(dec7.requests, 7);
  // 2026-12-07 is a Monday, 2026-12-10 a Thursday.
  assert.equal(o.heatmap.weekdays[1][9], 6);
  assert.equal(o.heatmap.weekdays[1][14], 1);
  assert.equal(o.heatmap.weekdays[4][9], 6);
  assert.equal(o.heatmap.maxRequests, 6);
  assert.equal(o.trend.requests.current, 14);
  assert.equal(o.distributions.commands[0].name, 'npm');
  assert.equal(o.distributions.projects[0].name, 'app');
  assert.equal(o.cacheInfo.parsedNow, 2);
  assert.ok(existsSync(join(fx.data, 'insights-cache-v1.json')));
  assert.ok(!('estimatedCostUsd' in o.kpis));

  const again = await scanner.overview();
  assert.equal(again.cacheInfo.cacheHits, 2);
  assert.equal(again.cacheInfo.parsedNow, 0);

  writeFileSync(fx.transcript(B), JSON.stringify({ step_index: 0, type: 'USER_INPUT', created_at: '2026-12-11T01:00:00Z' }) + '\n');
  utimesSync(fx.transcript(B), new Date(), new Date(Date.now() + 5000));
  const changed = await scanner.overview();
  assert.equal(changed.cacheInfo.parsedNow, 1);
  assert.equal(changed.kpis.totalModelCalls, 7);

  const fresh = createInsightsScanner({ brainDir: fx.brain, dataDir: fx.data, timeZone: 'UTC', now: () => now, cacheTtlMs: 0 });
  assert.equal((await fresh.overview()).cacheInfo.cacheHits, 2, 'disk cache reused across instances');
  const capped = createInsightsScanner({ brainDir: fx.brain, dataDir: fx.data, timeZone: 'UTC', now: () => now, maxSessions: () => 1 });
  assert.equal((await capped.overview()).cacheInfo.truncated, true);
  assert.equal(localParts(Date.parse('2026-12-07T23:30:00Z'), 'Asia/Shanghai').date, '2026-12-08');
});

test('insights degrade gracefully without a brain dir', async () => {
  const scanner = createInsightsScanner({ brainDir: join(tmpdir(), 'ptmod-si-missing-' + Date.now()), dataDir: null });
  const o = await scanner.overview();
  assert.equal(o.kpis.totalSessions, 0);
  assert.equal(o.heatmap.maxRequests, 0);
});

test('api routes and jump-to-step', async () => {
  const fx = fixture();
  const evaluated = [];
  let cdpUp = true;
  const ctx = {
    brainDir: fx.brain, appDataDir: fx.app, dataDir: fx.data, getOptions: () => ({ recentSessions: 5 }),
    cdp: { evaluate: async expr => { if (!cdpUp) throw new Error('cdp off'); evaluated.push(expr); return true; } }
  };
  const api = createApi(ctx);
  const get = (path, params = {}) => api.routes[`GET ${path}`]({ url: new URL(`http://x/api/m/session-insights${path}?${new URLSearchParams(params)}`) });
  assert.equal((await get('/sessions')).items.length, 2);
  assert.equal((await get('/requests', { conversationId: A, pageSize: '10' })).total, 7);
  const audit = await get('/audit', { conversationId: A, category: 'tools' });
  assert.ok(audit.steps.every(s => s.categories.includes('tools')));
  await assert.rejects(get('/audit', { conversationId: '../etc' }), /invalid/);
  await assert.rejects(get('/audit', { conversationId: '99999999-2222-3333-4444-555555555555' }), /not found/);
  assert.equal((await get('/insights')).kpis.totalSessions, 2);

  const opened = await api.routes['POST /open']({ body: { conversationId: A.toUpperCase(), stepIndex: 3 } });
  assert.equal(opened.delivered, true);
  assert.match(evaluated[0], /"conversationId":"11111111-2222-3333-4444-555555555555","stepIndex":3/);
  cdpUp = false;
  assert.equal((await api.routes['POST /open']({ body: { conversationId: A } })).delivered, false);
  await assert.rejects(api.routes['POST /open']({ body: { conversationId: 'nope' } }), /invalid/);
  await api.stop();
});

test('mcp tools are read-only queries', async () => {
  const fx = fixture();
  const list = tools({ brainDir: fx.brain, appDataDir: fx.app, dataDir: fx.data, options: {} });
  assert.deepEqual(list.map(t => t.name), ['list_sessions', 'request_log', 'session_audit', 'insights_overview']);
  const byName = Object.fromEntries(list.map(t => [t.name, t]));
  assert.equal((await byName.list_sessions.handler({})).items.length, 2);
  const log = await byName.request_log.handler({ conversationId: A });
  assert.equal(log.total, 7);
  assert.ok('ttftSeconds' in log.items[0]);
  const audit = await byName.session_audit.handler({ conversationId: A, category: 'user' });
  assert.equal(audit.steps.length, 1);
  const ins = await byName.insights_overview.handler({ sessions: 1 });
  assert.equal(ins.sessions.length, 1);
});

test('page: open event clicks the conversation link and scrolls to the step; no residue', async () => {
  const scrolled = [];
  const html = `<!doctype html><html><head></head><body>
    <nav><div data-testid="conversation-row-sidebar" data-cascade-id="${B}"><button id="row">B</button></div></nav>
    <main><div data-step-index="4" id="s4">step</div></main></body></html>`;
  const env = createPageEnv({ html, url: `https://127.0.0.1:9999/c/${A}`, beforeRuntime: w => { w.Element.prototype.scrollIntoView = function () { scrolled.push(this.id); }; } });
  let clicked = 0;
  env.document.getElementById('row').addEventListener('click', () => clicked++);
  env.loadModule('session-insights');
  env.enable('session-insights');
  env.window.__ptmodPlus.__emit('session-insights', 'open', { conversationId: B, stepIndex: 4 });
  assert.equal(clicked, 1);
  assert.deepEqual(scrolled, ['s4']);
  env.window.__ptmodPlus.__emit('session-insights', 'open', { conversationId: A, stepIndex: 99 });
  assert.equal(clicked, 1, 'already on that conversation');
  env.window.__ptmodPlus.__emit('session-insights', 'open', { conversationId: 'x' });
  const run = expr => vm.runInContext(expr, env.dom.getInternalVMContext());
  assert.equal(run(openExpression({ conversationId: A, stepIndex: null })), true);
  await env.tick(500);
  env.disable('session-insights');
  assert.equal(run(openExpression({ conversationId: A, stepIndex: null })), false);
  assert.equal(env.residue(), 0);
  env.close();
});

test('panel renders all three views without HTML sinks', async () => {
  const fx = fixture();
  const api0 = createApi({ brainDir: fx.brain, appDataDir: fx.app, dataDir: fx.data, getOptions: () => ({}), cdp: { evaluate: async () => false } });
  const dom = new JSDOM('<!doctype html><body><div id="host"></div></body>', { runScripts: 'outside-only', url: 'http://127.0.0.1/' });
  const w = dom.window;
  w.Element.prototype.scrollIntoView = () => {};
  let render = null;
  w.PlusPanels = { register: (id, fn) => { assert.equal(id, 'session-insights'); render = fn; } };
  vm.runInContext(readFileSync(new URL('./panel.js', import.meta.url), 'utf8'), dom.getInternalVMContext());
  const el = (tag, props = {}, children = []) => {
    const n = w.document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === undefined || v === null || v === false) continue;
      if (k === 'text') n.textContent = v; else if (k === 'class') n.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else n.setAttribute(k, v === true ? '' : v);
    }
    for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) n.append(c instanceof w.Node ? c : w.document.createTextNode(String(c)));
    return n;
  };
  const call = async (method, sub, body) => {
    const url = new URL(`http://x${sub}`);
    const fn = api0.routes[`${method} ${url.pathname}`];
    return fn({ url, body });
  };
  const host = w.document.getElementById('host');
  render(host, { lang: 'en', el, t: (d, vars = {}) => (d.en || '').replace(/\{(\w+)\}/g, (_, k) => vars[k] ?? ''), get: sub => call('GET', sub), post: (sub, body) => call('POST', sub, body) });
  const settle = () => new Promise(r => setTimeout(r, 80));
  await settle();
  assert.match(host.textContent, /7 requests|14 requests/);
  const tab = name => [...host.querySelectorAll('button')].find(b => b.textContent === name);
  tab('Session audit').click();
  await settle();
  assert.ok(host.querySelector('[data-step-index="8"]'));
  assert.match(host.textContent, /thrashing/);
  tab('Insights').click();
  await settle();
  assert.match(host.textContent, /Active days/);
  assert.equal(host.querySelectorAll('.ptmod-plus-session-insights-heat span.on').length, 4);
  await api0.stop();
  w.close();
});
