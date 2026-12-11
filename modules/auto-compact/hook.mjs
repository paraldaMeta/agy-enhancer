// Adapted from FableFatale/antigravity-context-monitor hooks/context-guard.mjs
// (MIT, Copyright (c) 2026 FableFatale).
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  analyzeTranscript, buildLedgerMessage, convStore, fmtK, historyStore, langOf, MODES,
  readThresholdCache, resolveThresholdK, resolveTranscriptPath, safeId, STR, tr
} from './shared.mjs';

export const HANDOFF_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'handoff.mjs');

const OFFLOAD_INTERVAL_MS = 180 * 1000;
const OFFLOAD_GROWTH_TOKENS = 20000;
const WARN_INTERVAL_MS = 60 * 1000;

export const handoffDoneMarker = (dataDir, convId) => join(dataDir, 'handoff', `${convId}.done.json`);

const sys = text => ({ injectSteps: [{ systemMessage: { systemMessage: text } }] });

function offloadMessage(curStr, thStr, pct, hitStr) {
  return `[Auto-Compact · Tiered Subagent Offloading (${curStr} / ${thStr}, ${pct}% of threshold, cache hit ${hitStr})] ` +
    'Active context has entered the Soft Warning zone (70%-99% of compaction threshold). To preserve the main thread\'s prefix cache and avoid premature compaction: ' +
    '(1) Delegate multi-file searches, broad codebase exploration, or verbose test/build runs to `invoke_subagent` (`research` for read-only surveys, `self` for isolated sub-tasks) so bulky tool outputs stay in the subagent\'s isolated window and only a concise summary returns here; once a one-shot `research`/`self` subagent finishes and returns its result, immediately dispose of it via `manage_subagents({ Action: "kill", ConversationIds: ["<id>"] })` (leave `browser` subagents idle if follow-ups are expected). ' +
    '(2) When reading files directly in the main thread, always pass narrow `StartLine`/`EndLine` ranges. ' +
    '(3) Keep shell output compact with flags like `git status -sb`, `git diff --stat`, `-n 40`, or targeted failing tests so raw logs do not bloat active context.';
}

function uiSendMessage(cur, th, softWarning, activeLedger) {
  const lines = [
    `[Auto-Compact · Threshold Reached (${fmtK(cur)} / ${fmtK(th)})]`,
    'Active context has reached the compaction threshold. /compact will be sent automatically as soon as this turn ends (Stop hook with fullyIdle=true).'
  ];
  if (softWarning) {
    lines.push(
      'AUTO-BRANCH SESSION HANDOFF DIRECTIVE: If the user\'s request requires multi-step implementation, code edits, or test runs before this turn ends, you SHOULD immediately spawn a clean branched session via `invoke_subagent({ TypeName: "self", Workspace: "inherit", Role: "Branched Session Executor", Prompt: "<Compact Task Brief + Active File Ledger>" })`. ' +
      'The branched session starts with a fresh context window and full write/command capabilities, returning only the compact result here — immediately dispose of the finished one-shot subagent via `manage_subagents({ Action: "kill", ConversationIds: ["<id>"] })` so this parent session terminates quickly and compacts cleanly.'
    );
    if (activeLedger?.editedFiles?.length) lines.push(`- Active Modified Files to include in subagent handoff: ${activeLedger.editedFiles.slice(0, 6).join(', ')}`);
    if (activeLedger?.readFiles?.length) lines.push(`- Active Inspected Files: ${activeLedger.readFiles.slice(0, 5).join(', ')}`);
  } else {
    lines.push('Finish the current atomic step cleanly, avoid starting large broad searches or reading huge files inline, and keep output concise so compaction can run smoothly.');
  }
  lines.push('- Output budget: keep any final shell command output compact (`--stat`, `-n 30`, targeted tests only) before compaction.');
  return lines.join('\n');
}

function handoffMessage(cur, th, { briefFile, dataDir, brainDir, archiveOld }) {
  const q = s => String(s).replace(/\\/g, '/');
  const cmd = `node "${q(HANDOFF_SCRIPT)}" --brief-file "${q(briefFile)}" --data-dir "${q(dataDir)}" --brain-dir "${q(brainDir)}"${archiveOld ? ' --archive-old' : ''}`;
  return `[Auto-Compact · Non-Intrusive Auto-Handoff (${fmtK(cur)} / ${fmtK(th)})]\n` +
    'Active context has reached the compaction threshold. Execute a lossless non-intrusive session handoff once the current atomic step is done:\n' +
    `1. Write a concise semantic handoff brief to \`${q(briefFile)}\` via \`write_file\` (target total <= 6,000 chars; covering: Core Goal, Key Decisions Made, Pending Proposals / Unexecuted Recommendations, Ruled-Out Options, Active User Constraints, Next Pending Steps, and a REQUIRED \`## Persistent Invariants\` section). IMPORTANT: If the last 1-2 assistant turns presented numbered suggestions, audit checklists, or option lists not yet executed by the user, preserve EVERY item's number and title verbatim under \`## Pending Proposals / Unexecuted Recommendations\`. Cap \`## 2. Key Decisions Made & Completed Work\` to <= 1,500 chars. Keep \`## Persistent Invariants\` compact and lossless with 3 subsections: (a) Runtime & Dependencies; (b) Script & Business Invariants; (c) Active Data Scope & Hard Boundaries (carry date ranges, entity lists, output schemas and explicit "do not exceed / do not modify" boundaries verbatim).\n` +
    `2. Run \`${cmd}\` via \`run_command\` (which has ANTIGRAVITY_LS_ADDRESS & ANTIGRAVITY_CSRF_TOKEN).\n` +
    '3. Present the returned `newConvId` to the user as `[Continue in new conversation](conversation://<newConvId>)`.';
}

export default async function handle(ctx, { now = Date.now() } = {}) {
  const { event, payload = {}, dataDir, brainDir } = ctx;
  const options = ctx.options || {};
  const convId = safeId(payload.conversationId);
  if (!convId || !dataDir) return null;
  const store = convStore(dataDir);
  const conv = store.read(convId);
  const transcriptPath = resolveTranscriptPath(payload, brainDir);
  if (transcriptPath) conv.transcriptPath = transcriptPath;
  if (payload.conversationTitle) conv.title = String(payload.conversationTitle).slice(0, 80);

  if (event === 'Stop') {
    conv.turnActive = false;
    conv.fullyIdle = payload.fullyIdle !== false;
    conv.stoppedAt = now;
    conv.terminationReason = String(payload.terminationReason || '').slice(0, 40);
    store.write(convId, conv);
    return null;
  }
  if (event !== 'PreInvocation') return null;

  conv.turnActive = true;
  conv.fullyIdle = false;
  conv.startedAt = now;
  const save = () => store.write(convId, conv);

  if (/^\/compact\b/i.test(String(payload.lastUserInput || '').trim())) {
    conv.compactRequestedAt = now;
    save();
    return null;
  }

  const analysis = analyzeTranscript(transcriptPath);
  if (!analysis) {
    save();
    return null;
  }
  const { snap, lastCpStep, ledger, activeLedger, model } = analysis;
  if (model) conv.model = model;
  if (snap) conv.lastContextTotal = snap.contextTotal;

  if (options.ledger !== false && ledger && lastCpStep > 0 && Number(conv.lastLedgerCheckpointStep || 0) !== lastCpStep) {
    conv.lastLedgerCheckpointStep = lastCpStep;
    conv.lastLedgerAt = now;
    save();
    historyStore(dataDir).append({ ts: now, convId, convTitle: conv.title || convId.slice(0, 8), mode: 'ledger', triggerReason: 'checkpoint', ok: true, reason: 'LEDGER_INJECTED', contextTotal: 0, step: lastCpStep });
    return sys(buildLedgerMessage(ledger));
  }

  const { k } = resolveThresholdK(options, readThresholdCache(dataDir), model);
  const thresholdTokens = k * 1000;
  conv.thresholdTokens = thresholdTokens;
  const softTokens = Math.round(thresholdTokens * 0.7);
  if (!snap || snap.type === 'CHECKPOINT' || snap.contextTotal < softTokens) {
    save();
    return null;
  }

  const mode = MODES.includes(options.mode) ? options.mode : 'toast_confirm';
  const pct = Math.round((snap.contextTotal / thresholdTokens) * 100);
  const curStr = fmtK(snap.contextTotal);
  const thStr = fmtK(thresholdTokens);
  const hitStr = `${snap.hitRate}%`;

  if (snap.contextTotal < thresholdTokens) {
    if (options.softWarning === false) {
      save();
      return null;
    }
    const lastAt = Number(conv.lastOffloadAt || 0);
    const lastTokens = Number(conv.lastOffloadTokens || 0);
    if (now - lastAt < OFFLOAD_INTERVAL_MS && snap.contextTotal - lastTokens < OFFLOAD_GROWTH_TOKENS) {
      save();
      return null;
    }
    conv.lastOffloadAt = now;
    conv.lastOffloadTokens = snap.contextTotal;
    save();
    return sys(offloadMessage(curStr, thStr, pct, hitStr));
  }

  const lang = langOf(ctx.lang);
  if (mode === 'hook_block') {
    if (now - Number(conv.lastBlockHistoryAt || 0) >= WARN_INTERVAL_MS) {
      conv.lastBlockHistoryAt = now;
      historyStore(dataDir).append({ ts: now, convId, convTitle: conv.title || convId.slice(0, 8), contextTotal: snap.contextTotal, thresholdTokens, mode, triggerReason: 'threshold', ok: true, reason: 'HOOK_BLOCKED' });
    }
    save();
    return {
      injectSteps: [{ errorMessage: { userMessage: tr(STR.blocked, lang, { cur: curStr, th: thStr, pct, hit: hitStr }) } }],
      terminationBehavior: 'terminate'
    };
  }

  if (now - Number(conv.lastWarnAt || 0) < WARN_INTERVAL_MS) {
    save();
    return null;
  }

  if (mode === 'ui_send') {
    conv.lastWarnAt = now;
    save();
    return sys(uiSendMessage(snap.contextTotal, thresholdTokens, options.softWarning !== false, activeLedger));
  }

  if (mode === 'auto_handoff') {
    if (existsSync(handoffDoneMarker(dataDir, convId)) || !brainDir) {
      save();
      return null;
    }
    conv.lastWarnAt = now;
    save();
    const briefFile = join(brainDir, convId, 'scratch', 'handoff-brief.md');
    return sys(handoffMessage(snap.contextTotal, thresholdTokens, { briefFile, dataDir, brainDir, archiveOld: options.handoffArchiveOld !== false }));
  }

  // toast_confirm: the sidecar shows the in-page toast after the turn stops.
  save();
  return null;
}
