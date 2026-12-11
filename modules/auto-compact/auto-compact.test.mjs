import assert from 'node:assert/strict';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import { createAutoCompactApi } from './api.mjs';
import { buildHandoffPrompt, parseHandoffTranscript, runHandoff } from './handoff.mjs';
import handle from './hook.mjs';
import {
  analyzeTranscript, computeAutoThresholds, computeThresholdAdvice, convStore, historyStore,
  idleGuardFor, resolveThresholdK, resolveTranscriptPath, writeJsonAtomic, thresholdCachePath
} from './shared.mjs';

const FIX = fileURLToPath(new URL('./fixtures/', import.meta.url));
const CONV = '11111111-2222-3333-4444-555555555555';
const OTHER = '99999999-8888-7777-6666-555555555555';

function sandbox(fixture) {
  const root = mkdtempSync(join(tmpdir(), 'ptmod-ac-'));
  const dataDir = join(root, 'data');
  const brainDir = join(root, 'brain');
  mkdirSync(dataDir, { recursive: true });
  const logs = join(brainDir, CONV, '.system_generated', 'logs');
  mkdirSync(logs, { recursive: true });
  const transcript = join(logs, 'transcript.jsonl');
  if (fixture) copyFileSync(join(FIX, fixture), transcript);
  return { root, dataDir, brainDir, transcript };
}

const opts = (extra = {}) => ({
  mode: 'toast_confirm', thresholdMode: 'manual', thresholdK: 180, softWarning: true, ledger: true,
  idleTtlMinutes: 0, settleSeconds: 8, cooldownSeconds: 120, handoffArchiveOld: true, ...extra
});

const hook = (sb, event, payload, options, now) =>
  handle({ event, payload: { conversationId: CONV, ...payload }, options, dataDir: sb.dataDir, brainDir: sb.brainDir, lang: 'zh-CN' }, now ? { now } : undefined);

// ---- shared ----

test('analyzeTranscript reads latest context snapshot and model', () => {
  const a = analyzeTranscript(join(FIX, 'over-threshold.jsonl'));
  assert.equal(a.snap.contextTotal, 190000);
  assert.equal(a.model, 'claude opus 4.6');
  assert.equal(a.lastEventType, 'PLANNER_RESPONSE');
  assert.ok(a.activeLedger.editedFiles.some(f => f.includes('/repo/src/parser.ts')));
});

test('analyzeTranscript builds post-checkpoint ledger', () => {
  const a = analyzeTranscript(join(FIX, 'post-checkpoint.jsonl'));
  assert.equal(a.lastCpStep, 4);
  assert.equal(a.snap.type, 'CHECKPOINT');
  assert.equal(a.ledger.lastFocus, 'Fix tokenizer edge cases');
  assert.deepEqual(a.ledger.lastSteps.map(s => s.status), ['done', 'in_progress']);
  assert.ok(a.ledger.editedFiles[0].startsWith('/repo/src/tokenizer.ts'));
  assert.ok(a.ledger.recentCommands.includes('run unit tests'));
});

test('resolveTranscriptPath falls back to <brainDir>/<id>/.system_generated/logs', () => {
  const sb = sandbox('below-threshold.jsonl');
  assert.equal(resolveTranscriptPath({ conversationId: CONV }, sb.brainDir), sb.transcript);
  assert.equal(resolveTranscriptPath({ conversationId: CONV, transcriptPath: '/nope/x.jsonl' }, sb.brainDir), sb.transcript);
  assert.equal(resolveTranscriptPath({ conversationId: '../evil' }, sb.brainDir), '');
});

test('adaptive threshold: per-model, manual and fallback', () => {
  const now = Date.parse('2026-12-10T12:00:00Z');
  const events = [];
  for (let c = 0; c < 5; c++) {
    for (let i = 0; i < 6; i++) events.push({ type: 'PLANNER_RESPONSE', contextTotal: 100000 + i * 30000, input: 5000, cacheRead: 95000, ts: now - 3600e3, model: 'm', cacheDrop: false, unexpected: false });
    events.push({ type: 'CHECKPOINT', contextTotal: 250000, ts: now - 3600e3, model: 'm' });
  }
  const adv = computeThresholdAdvice(events, now);
  assert.equal(adv.observedCeiling, 250000);
  assert.equal(adv.recommendedCompact, 200000);
  const cache = { globalK: 170, byModel: { 'claude opus 4.6': 200 } };
  assert.deepEqual(resolveThresholdK({ thresholdMode: 'auto', thresholdK: 180 }, cache, 'Claude Opus 4.6'), { k: 200, basis: 'model' });
  assert.deepEqual(resolveThresholdK({ thresholdMode: 'auto', thresholdK: 180 }, cache, 'gemini'), { k: 170, basis: 'recent' });
  assert.deepEqual(resolveThresholdK({ thresholdMode: 'auto', thresholdK: 180 }, null, 'gemini'), { k: 180, basis: 'fallback' });
  assert.deepEqual(resolveThresholdK({ thresholdMode: 'manual', thresholdK: 150 }, cache, 'Claude Opus 4.6'), { k: 150, basis: 'manual' });
});

test('computeAutoThresholds scans brain transcripts', () => {
  const sb = sandbox();
  const lines = [];
  const t0 = Date.now() - 3600e3;
  for (let c = 0; c < 4; c++) {
    for (let i = 0; i < 5; i++) lines.push({ type: 'PLANNER_RESPONSE', model: 'Gemini 3 Pro', input_tokens: 4000, cache_read_tokens: 120000 + i * 30000, created_at: new Date(t0 + (c * 6 + i) * 1000).toISOString() });
    lines.push({ type: 'CHECKPOINT', created_at: new Date(t0 + (c * 6 + 5) * 1000).toISOString() });
  }
  writeFileSync(sb.transcript, lines.map(l => JSON.stringify(l)).join('\n') + '\n');
  const out = computeAutoThresholds(sb.brainDir);
  assert.ok(out.samples > 10);
  assert.ok(out.byModel['gemini 3 pro'] >= 80);
  assert.ok(out.globalK >= 80);
});

test('idle guard derives min tokens and hourly cap from the threshold', () => {
  const g = idleGuardFor(180, 5);
  assert.equal(g.enabled, true);
  assert.equal(g.minK, 120);
  assert.equal(g.resetMs, 300000);
  assert.equal(idleGuardFor(180, 0).enabled, false);
});

// ---- hook ----

test('Stop records fullyIdle; PreInvocation marks the turn active', async () => {
  const sb = sandbox('below-threshold.jsonl');
  assert.equal(await hook(sb, 'PreInvocation', {}, opts(), 1000), null);
  let conv = convStore(sb.dataDir).read(CONV);
  assert.equal(conv.turnActive, true);
  assert.equal(conv.transcriptPath, sb.transcript);
  await hook(sb, 'Stop', { fullyIdle: true, terminationReason: 'NO_TOOL_CALL' }, opts(), 2000);
  conv = convStore(sb.dataDir).read(CONV);
  assert.equal(conv.turnActive, false);
  assert.equal(conv.fullyIdle, true);
  assert.equal(conv.stoppedAt, 2000);
  await hook(sb, 'Stop', { fullyIdle: false }, opts(), 3000);
  assert.equal(convStore(sb.dataDir).read(CONV).fullyIdle, false);
});

test('explicit /compact input is never intercepted', async () => {
  const sb = sandbox('over-threshold.jsonl');
  assert.equal(await hook(sb, 'PreInvocation', { lastUserInput: '/compact' }, opts({ mode: 'hook_block' })), null);
});

test('soft warning nudges subagent offloading, throttled', async () => {
  const sb = sandbox('soft-warning.jsonl');
  const out = await hook(sb, 'PreInvocation', {}, opts(), 10_000);
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /Tiered Subagent Offloading/);
  assert.match(out.injectSteps[0].systemMessage.systemMessage, /invoke_subagent/);
  assert.equal(await hook(sb, 'PreInvocation', {}, opts(), 20_000), null);
  assert.ok(await hook(sb, 'PreInvocation', {}, opts(), 10_000 + 181_000));
  assert.equal(await hook(sb, 'PreInvocation', {}, opts({ softWarning: false }), 10_000 + 400_000), null);
});

test('hook_block terminates with a localized errorMessage and records history', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const out = await hook(sb, 'PreInvocation', { conversationTitle: 'Parser work' }, opts({ mode: 'hook_block' }), 500_000);
  assert.equal(out.terminationBehavior, 'terminate');
  assert.match(out.injectSteps[0].errorMessage.userMessage, /自动压缩.*190\.0K.*180\.0K/s);
  const hist = historyStore(sb.dataDir).list();
  assert.equal(hist.length, 1);
  assert.equal(hist[0].reason, 'HOOK_BLOCKED');
  assert.equal(hist[0].convTitle, 'Parser work');
  const again = await hook(sb, 'PreInvocation', {}, opts({ mode: 'hook_block' }), 510_000);
  assert.equal(again.terminationBehavior, 'terminate');
  assert.equal(historyStore(sb.dataDir).list().length, 1);
});

test('ui_send injects the threshold directive with the active ledger', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const out = await hook(sb, 'PreInvocation', {}, opts({ mode: 'ui_send' }), 70_000);
  const msg = out.injectSteps[0].systemMessage.systemMessage;
  assert.match(msg, /Threshold Reached \(190\.0K \/ 180\.0K\)/);
  assert.match(msg, /fullyIdle=true/);
  assert.match(msg, /parser\.ts/);
  assert.equal(await hook(sb, 'PreInvocation', {}, opts({ mode: 'ui_send' }), 80_000), null);
});

test('auto_handoff asks the agent to write a brief and run handoff.mjs once', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const out = await hook(sb, 'PreInvocation', {}, opts({ mode: 'auto_handoff' }), 90_000);
  const msg = out.injectSteps[0].systemMessage.systemMessage;
  assert.match(msg, /handoff-brief\.md/);
  assert.match(msg, /modules\/auto-compact\/handoff\.mjs/);
  assert.match(msg, /--archive-old/);
  mkdirSync(join(sb.dataDir, 'handoff'), { recursive: true });
  writeFileSync(join(sb.dataDir, 'handoff', `${CONV}.done.json`), '{}');
  assert.equal(await hook(sb, 'PreInvocation', {}, opts({ mode: 'auto_handoff' }), 300_000), null);
});

test('toast_confirm leaves the hook silent (sidecar shows the toast)', async () => {
  const sb = sandbox('over-threshold.jsonl');
  assert.equal(await hook(sb, 'PreInvocation', {}, opts(), 1000), null);
  assert.equal(convStore(sb.dataDir).read(CONV).lastContextTotal, 190000);
});

test('post-CHECKPOINT ledger is injected once per checkpoint', async () => {
  const sb = sandbox('post-checkpoint.jsonl');
  const out = await hook(sb, 'PreInvocation', {}, opts(), 1000);
  const msg = out.injectSteps[0].systemMessage.systemMessage;
  assert.match(msg, /Post-Compaction Deterministic State Ledger \(Checkpoint Step #4\)/);
  assert.match(msg, /tokenizer\.ts \(write\)/);
  assert.match(msg, /\[x\] Refactor parser \| \[\/\] Fix tokenizer/);
  assert.equal(historyStore(sb.dataDir).list()[0].reason, 'LEDGER_INJECTED');
  assert.equal(await hook(sb, 'PreInvocation', {}, opts(), 2000), null);
  const sb2 = sandbox('post-checkpoint.jsonl');
  assert.equal(await hook(sb2, 'PreInvocation', {}, opts({ ledger: false }), 1000), null);
});

test('hook ignores unsafe conversation ids', async () => {
  const sb = sandbox('over-threshold.jsonl');
  assert.equal(await handle({ event: 'PreInvocation', payload: { conversationId: '../../etc' }, options: opts({ mode: 'hook_block' }), dataDir: sb.dataDir, brainDir: sb.brainDir }), null);
});

// ---- api (sidecar) ----

function makeApi(sb, optionValues, clock) {
  const emitted = [];
  const ctx = { dataDir: sb.dataDir, brainDir: sb.brainDir, getOptions: () => optionValues, emit: (name, payload) => emitted.push({ name, payload }), log: () => {} };
  const api = createAutoCompactApi(ctx, { now: () => clock.t, computeThresholds: () => ({ computedAt: clock.t, globalK: 0, byModel: {}, samples: 0 }) });
  return { api, emitted };
}

async function stopped(sb, options, at) {
  await hook(sb, 'PreInvocation', { conversationTitle: 'Parser work' }, options, at - 5000);
  await hook(sb, 'Stop', { fullyIdle: true }, options, at);
}

test('ui_send: emits compact only after the Stop hook reported fullyIdle and settle elapsed', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts({ mode: 'ui_send' });
  const clock = { t: 1_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await hook(sb, 'PreInvocation', {}, o, clock.t - 5000);
  assert.deepEqual(await api.tick(), []);
  assert.equal(api.stateView().conversations[0].verdict, 'AGENT_WORKING');
  await hook(sb, 'Stop', { fullyIdle: true }, o, clock.t);
  assert.deepEqual(await api.tick(), []);
  clock.t += 9000;
  const fired = await api.tick();
  assert.equal(fired.length, 1);
  assert.equal(emitted[0].name, 'compact');
  assert.equal(emitted[0].payload.convId, CONV);
  assert.equal(emitted[0].payload.reason, 'threshold');
  assert.equal(emitted[0].payload.contextTotal, 190000);
  assert.deepEqual(await api.tick(), [], 'pending trigger blocks duplicates');
  await api.rpc.report({ triggerId: emitted[0].payload.triggerId, ok: true, reason: 'UI_SENT' });
  const hist = historyStore(sb.dataDir).list();
  assert.equal(hist[0].reason, 'UI_SENT');
  assert.equal(hist[0].mode, 'ui_send');
  clock.t += 200_000;
  assert.deepEqual(await api.tick(), [], 'same step is never re-triggered');
});

test('fullyIdle=false keeps ui_send waiting', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts({ mode: 'ui_send' });
  const clock = { t: 1_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await hook(sb, 'PreInvocation', {}, o, clock.t - 5000);
  await hook(sb, 'Stop', { fullyIdle: false }, o, clock.t);
  clock.t += 30_000;
  await api.tick();
  assert.equal(emitted.length, 0);
});

test('toast_confirm emits toast; dismissal snoozes and is logged', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts();
  const clock = { t: 2_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  clock.t += 10_000;
  await api.tick();
  assert.equal(emitted[0].name, 'toast');
  const id = emitted[0].payload.triggerId;
  await api.rpc.report({ triggerId: id, ok: false, reason: 'TOAST_SHOWN' });
  await api.rpc.report({ triggerId: id, ok: false, reason: 'TOAST_DISMISSED' });
  assert.equal(historyStore(sb.dataDir).list()[0].reason, 'TOAST_DISMISSED');
  assert.ok(api.stateView().conversations[0].snoozedUntil > clock.t);
});

test('non-active window reports are ignored so another window can answer', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts({ mode: 'ui_send' });
  const clock = { t: 3_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  clock.t += 10_000;
  await api.tick();
  const r = await api.rpc.report({ triggerId: emitted[0].payload.triggerId, ok: false, reason: 'NOT_ACTIVE_CONVERSATION' });
  assert.equal(r.ignored, true);
  assert.equal(api.pending.size, 1);
});

test('idle TTL fires below threshold once the conversation has been idle long enough', async () => {
  const sb = sandbox('soft-warning.jsonl');
  const o = opts({ mode: 'ui_send', idleTtlMinutes: 5 });
  const clock = { t: 4_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  clock.t += 60_000;
  await api.tick();
  assert.equal(emitted.length, 0);
  clock.t += 5 * 60_000;
  await api.tick();
  assert.equal(emitted[0].payload.reason, 'idle_ttl');
});

test('hook_block / auto_handoff are handled by the hook, not the sidecar', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts({ mode: 'hook_block' });
  const clock = { t: 5_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  clock.t += 20_000;
  await api.tick();
  assert.equal(emitted.length, 0);
  assert.equal(api.stateView().conversations[0].verdict, 'HANDLED_BY_HOOK');
});

test('manual trigger route and 20-entry history', async () => {
  const sb = sandbox('below-threshold.jsonl');
  const o = opts();
  const clock = { t: 6_000_000 };
  const { api, emitted } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  const r = await api.routes['POST /trigger']({ body: { convId: CONV } });
  assert.equal(r.triggered, true);
  assert.equal(emitted[0].name, 'compact');
  assert.equal(emitted[0].payload.manual, true);
  assert.equal((await api.routes['POST /trigger']({ body: { convId: OTHER } })).triggered, false);
  const h = historyStore(sb.dataDir);
  for (let i = 0; i < 30; i++) h.append({ convId: CONV, reason: `R${i}`, ok: true });
  const { items } = await api.routes['GET /history']();
  assert.equal(items.length, 20);
  assert.equal(items[0].reason, 'R29');
  await api.routes['POST /history/clear']();
  assert.equal((await api.routes['GET /history']()).items.length, 0);
});

test('state view reports auto threshold basis per model', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const o = opts({ thresholdMode: 'auto' });
  writeJsonAtomic(thresholdCachePath(sb.dataDir), { computedAt: 1, globalK: 150, byModel: { 'claude opus 4.6': 200 }, samples: 99 });
  const clock = { t: 7_000_000 };
  const { api } = makeApi(sb, o, clock);
  await stopped(sb, o, clock.t);
  const conv = (await api.routes['GET /state']()).conversations[0];
  assert.equal(conv.thresholdK, 200);
  assert.equal(conv.thresholdBasis, 'model');
  assert.equal(conv.verdict, 'SETTLING');
});

test('start/stop manage the background timer', async () => {
  const sb = sandbox();
  const clock = { t: 1 };
  const { api } = makeApi(sb, opts(), clock);
  await api.start();
  await api.stop();
  assert.equal(api.pending.size, 0);
});

// ---- handoff helper ----

test('handoff: parses the transcript and builds the seed prompt', () => {
  const s = parseHandoffTranscript(join(FIX, 'over-threshold.jsonl'));
  assert.equal(s.userTurns, 1);
  assert.equal(s.lastTokens, 190000);
  const p = buildHandoffPrompt(CONV, s, { semanticBrief: '## Core Goal\nShip it' });
  assert.match(p.text, /\[Auto-Handoff Summary from conversation 11111111/);
  assert.match(p.text, /Ship it/);
  assert.match(p.text, /parser\.ts \(edit\)/);
});

test('handoff: talks to the local ConversationService only through the injected fetch', async () => {
  const sb = sandbox('over-threshold.jsonl');
  const brief = join(sb.root, 'brief.md');
  writeFileSync(brief, '## Core Goal\nShip it\n## Persistent Invariants\n- node 22');
  const calls = [];
  const fetchImpl = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    const method = url.split('/').pop();
    const data = method === 'GetConversation' ? { annotations: { title: 'Parser work' }, metadata: {} }
      : method === 'CreateConversation' ? { conversation: { id: OTHER } } : {};
    return { ok: true, status: 200, text: async () => JSON.stringify(data) };
  };
  const env = { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:1', ANTIGRAVITY_CSRF_TOKEN: 'x', ANTIGRAVITY_CONVERSATION_ID: CONV };
  const res = await runHandoff(['--brief-file', brief, '--data-dir', sb.dataDir, '--brain-dir', sb.brainDir, '--archive-old'], { env, fetchImpl, log: () => {} });
  assert.equal(res.newConvId, OTHER);
  assert.deepEqual(calls.map(c => c.url.split('/').pop()), ['GetConversation', 'CreateConversation', 'UpdateConversation']);
  assert.equal(calls[1].body.title, '[Handoff] Parser work');
  assert.equal(calls[2].body.annotations.archived, true);
  assert.ok(existsSync(join(sb.dataDir, 'handoff', `${CONV}.done.json`)));
  assert.ok(existsSync(join(sb.brainDir, OTHER, 'handoff-summary.md')));
  assert.equal(historyStore(sb.dataDir).list()[0].reason, 'AUTO_HANDOFF');
});

// ---- page ----

const PAGE_HTML = `<!doctype html><html><head></head><body>
<div data-testid="conversation-view" data-cascade-id="${CONV}"></div>
<div data-testid="agent-input-box"><div contenteditable="true" data-lexical-editor="true"></div><button data-testid="send-button" type="button">send</button></div>
</body></html>`;

function pageEnv(html = PAGE_HTML) {
  const reports = [];
  const env = createPageEnv({ html, url: `https://127.0.0.1:9999/c/${CONV}`, rpc: async (mod, method, payload) => { reports.push(payload); return { ok: true }; } });
  env.loadModule('auto-compact');
  env.enable('auto-compact', opts());
  return { env, reports, emit: (name, p) => env.window.__ptmodPlus.__emit('auto-compact', name, p) };
}

const settle = env => env.tick(1000);

test('page: compact event types /compact into the composer and submits', async () => {
  const { env, reports, emit } = pageEnv();
  const ed = env.document.querySelector('[contenteditable]');
  let sent = '';
  env.document.querySelector('[data-testid="send-button"]').addEventListener('click', () => { sent = ed.textContent; ed.textContent = ''; });
  emit('compact', { triggerId: 't1', convId: CONV, title: 'Parser work', reason: 'threshold', contextTotal: 190000, thresholdTokens: 180000, pct: 106 });
  await settle(env);
  assert.equal(sent, '/compact');
  assert.deepEqual(reports.map(r => r.reason), ['UI_SENT']);
  assert.ok(env.document.querySelector('.ptmod-plus-auto-compact-toast'), 'shows a short confirmation');
  env.disable('auto-compact');
  assert.equal(env.residue(), 0);
  env.close();
});

test('page: prefers the native slash-command submit when React props expose it', async () => {
  const { env, reports, emit } = pageEnv();
  const box = env.document.querySelector('[data-testid="agent-input-box"]');
  const submitted = [];
  box.__reactFiber$test = { memoizedProps: { handleSubmit: async chunks => { submitted.push(chunks); }, slashCommandItems: [{ info: { name: 'compact' } }] }, return: null };
  let clicked = false;
  env.document.querySelector('[data-testid="send-button"]').addEventListener('click', () => { clicked = true; });
  emit('compact', { triggerId: 't2', convId: CONV, reason: 'threshold' });
  await settle(env);
  assert.equal(submitted.length, 1);
  assert.equal(submitted[0][0].chunk.value.scopeItem.case, 'slashCommand');
  assert.equal(clicked, false);
  assert.deepEqual(reports.map(r => r.reason), ['UI_SENT']);
  env.close();
});

test('page: never overwrites a draft; falls back to a toast', async () => {
  const { env, reports, emit } = pageEnv();
  env.document.querySelector('[contenteditable]').textContent = 'half-typed idea';
  emit('compact', { triggerId: 't3', convId: CONV, reason: 'threshold', contextTotal: 190000, thresholdTokens: 180000, pct: 106 });
  await settle(env);
  assert.equal(env.document.querySelector('[contenteditable]').textContent, 'half-typed idea');
  assert.deepEqual(reports.map(r => r.reason), ['TOAST_SHOWN']);
  assert.match(env.document.querySelector('.ptmod-plus-auto-compact-msg').textContent, /草稿/);
  env.close();
});

test('page: ignores triggers for a conversation that is not on screen', async () => {
  const { env, reports, emit } = pageEnv();
  emit('compact', { triggerId: 't4', convId: OTHER });
  await settle(env);
  assert.deepEqual(reports.map(r => r.reason), ['NOT_ACTIVE_CONVERSATION']);
  assert.equal(env.document.querySelector('[contenteditable]').textContent, '');
  env.close();
});

test('page: waits while the agent is running', async () => {
  const { env, reports, emit } = pageEnv(PAGE_HTML.replace('</body>', '<button data-testid="input-cancel-button"></button></body>'));
  emit('compact', { triggerId: 't5', convId: CONV });
  await settle(env);
  assert.deepEqual(reports.map(r => r.reason), ['AGENT_WORKING']);
  env.close();
});

test('page: toast_confirm toast, confirm sends and Later dismisses', async () => {
  const { env, reports, emit } = pageEnv();
  const ed = env.document.querySelector('[contenteditable]');
  env.document.querySelector('[data-testid="send-button"]').addEventListener('click', () => { ed.textContent = ''; });
  emit('toast', { triggerId: 't6', convId: CONV, title: 'Parser work', reason: 'threshold', contextTotal: 190000, thresholdTokens: 180000, pct: 106 });
  await env.tick(0);
  const toast = env.document.querySelector('.ptmod-plus-auto-compact-toast');
  assert.match(toast.textContent, /上下文已到压缩阈值/);
  assert.match(toast.textContent, /190\.0K/);
  env.document.querySelector('.ptmod-plus-auto-compact-primary').click();
  await settle(env);
  assert.deepEqual(reports.map(r => r.reason), ['TOAST_SHOWN', 'TOAST_CONFIRMED_SENT']);

  emit('toast', { triggerId: 't7', convId: CONV, reason: 'idle_ttl' });
  await env.tick(0);
  const later = [...env.document.querySelectorAll('.ptmod-plus-auto-compact-btn')].find(b => !b.classList.contains('ptmod-plus-auto-compact-primary'));
  later.click();
  await env.tick(0);
  assert.equal(reports.at(-1).reason, 'TOAST_DISMISSED');
  assert.equal(env.document.querySelector('.ptmod-plus-auto-compact-toast'), null);
  env.disable('auto-compact');
  assert.equal(env.residue(), 0);
  env.close();
});

test('page: quiet when no composer exists', async () => {
  const { env, reports, emit } = pageEnv('<!doctype html><html><head></head><body></body></html>');
  emit('compact', { triggerId: 't8', convId: CONV });
  await settle(env);
  assert.deepEqual(reports.map(r => r.reason), ['NO_COMPOSER']);
  env.disable('auto-compact');
  assert.equal(env.residue(), 0);
  env.close();
});

test('module.json declares the required conflicts and Powertools keys', () => {
  const m = JSON.parse(readFileSync(new URL('./module.json', import.meta.url), 'utf8'));
  assert.deepEqual(m.conflictsWith, ['context-monitor', 'agy-beautify', 'antigravity-pulse']);
  assert.deepEqual(m.powertoolsKeys, ['autoCompact', 'autoCompactThreshold']);
  assert.deepEqual(m.hookEvents, ['PreInvocation', 'Stop']);
});
