#!/usr/bin/env node
// Adapted from FableFatale/antigravity-context-monitor hooks/handoff.mjs
// (MIT, Copyright (c) 2026 FableFatale).
// Run by the agent through run_command when auto_handoff mode asks for it: creates a fresh conversation
// through the local ConversationService API, seeded with a lossless handoff prompt.
import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { unquoteArg } from './shared.mjs';

function argValue(args, name) {
  const i = args.indexOf(name);
  return i >= 0 && args[i + 1] ? args[i + 1] : '';
}

async function callConversationApi(addr, csrf, method, body, fetchImpl = fetch) {
  const res = await fetchImpl(`http://${addr}/product.v1.ConversationService/${method}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'Connect-Protocol-Version': '1', 'x-antigravity-csrf-token': csrf },
    body: JSON.stringify(body)
  });
  const text = await res.text();
  let data;
  try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) throw new Error(`${method} failed (HTTP ${res.status}): ${text.slice(0, 300)}`);
  return data;
}

function fmtSize(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function runGit(cwd, args) {
  try {
    return execFileSync('git', ['-C', cwd, ...args], { encoding: 'utf8', timeout: 2000, stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return '';
  }
}

function seedDirs(editedPaths) {
  const homeNorm = resolve(homedir()).toLowerCase();
  const dirs = [];
  for (const p of editedPaths || []) {
    const d = dirname(p);
    if (d && existsSync(d)) dirs.push(d);
  }
  if (process.cwd() && resolve(process.cwd()).toLowerCase() !== homeNorm) dirs.push(process.cwd());
  return { dirs, homeNorm };
}

export function collectGitSnapshots(editedPaths) {
  const { dirs, homeNorm } = seedDirs(editedPaths);
  const seen = new Set();
  const out = [];
  for (const dir of dirs) {
    if (out.length >= 2) break;
    const root = runGit(dir, ['rev-parse', '--show-toplevel']);
    if (!root) continue;
    const key = resolve(root).toLowerCase();
    if (key === homeNorm || seen.has(key)) continue;
    seen.add(key);
    const status = runGit(root, ['status', '--short']);
    const log = runGit(root, ['log', '-n', '3', '--oneline']);
    out.push({
      root: resolve(root),
      branch: runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']) || 'detached',
      statusLines: status ? status.split(/\r?\n/).filter(Boolean).slice(0, 15) : [],
      recentCommits: log ? log.split(/\r?\n/).filter(Boolean) : []
    });
  }
  return out;
}

export function collectProjectDocs(editedPaths) {
  const DOC_NAMES = ['AGENTS.md', 'HANDOFF_MEMORY.md', 'CLAUDE.md', 'SPEC.md'];
  const { dirs, homeNorm } = seedDirs(editedPaths);
  const dirMap = new Map();
  const addDir = dir => {
    try {
      if (!dir || !existsSync(dir)) return;
      const abs = resolve(dir);
      const norm = abs.toLowerCase();
      if (norm !== homeNorm && !dirMap.has(norm)) dirMap.set(norm, abs);
    } catch {}
  };
  for (const dir of dirs) {
    const root = runGit(dir, ['rev-parse', '--show-toplevel']);
    if (root) addDir(root);
  }
  for (const p of editedPaths || []) {
    let cur = dirname(p);
    for (let depth = 0; depth < 6 && cur; depth++) {
      const abs = resolve(cur);
      if (abs.toLowerCase() === homeNorm) break;
      addDir(abs);
      const parent = dirname(abs);
      if (!parent || parent === abs) break;
      cur = parent;
    }
  }
  const found = [];
  for (const dir of dirMap.values()) {
    for (const name of DOC_NAMES) {
      const full = join(dir, name);
      try {
        if (existsSync(full) && statSync(full).isFile() && !found.includes(resolve(full))) found.push(resolve(full));
        if (found.length >= 6) return found;
      } catch {}
    }
  }
  return found;
}

function extractSection(md, headingRegex, stopRe = /^##\s+/) {
  const lines = String(md || '').split(/\r?\n/);
  const start = lines.findIndex(l => headingRegex.test(l));
  if (start === -1) return '';
  const body = [];
  for (let i = start + 1; i < lines.length; i++) {
    if (stopRe.test(lines[i])) break;
    body.push(lines[i]);
  }
  return body.join('\n').trim();
}

const capText = (text, max) => {
  const s = String(text || '').trim();
  return s.length <= max ? s : `${s.slice(0, max).trimEnd()}\n...(truncated)`;
};

export function extractCarriedInvariants(brainDir, handoffChain, currentBrief) {
  const cur = String(currentBrief || '').trim();
  const hasPersistent = /^##\s+Persistent Invariants\b/mi.test(cur);
  const curScope = extractSection(cur, /^###\s+(?:\(c\)\s*)?Active Data Scope\b/i, /^#{2,3}\s+/);
  let carriedInvariants = '';
  let carriedDataScope = '';
  for (let i = (handoffChain || []).length - 1; i >= 0; i--) {
    const file = join(brainDir, handoffChain[i], 'scratch', 'handoff-brief.md');
    if (!existsSync(file)) continue;
    let content = '';
    try { content = readFileSync(file, 'utf8').trim(); } catch { continue; }
    if (!content || content === cur) continue;
    if (!hasPersistent && !carriedInvariants) {
      const persistent = extractSection(content, /^##\s+Persistent Invariants\b/i);
      if (persistent) carriedInvariants = capText(persistent, 2000);
    }
    if (!curScope && !carriedDataScope) {
      const scope = extractSection(content, /^###\s+(?:\(c\)\s*)?Active Data Scope\b/i, /^#{2,3}\s+/);
      if (scope) carriedDataScope = capText(scope, 1500);
    }
    if ((hasPersistent || carriedInvariants) && (curScope || carriedDataScope)) break;
  }
  return { carriedInvariants, carriedDataScope };
}

function collectBrainArtifacts(brainDir, convId, briefPath) {
  const root = join(brainDir, convId);
  if (!existsSync(root)) return [];
  const normBrief = briefPath ? resolve(briefPath).toLowerCase() : '';
  const items = [];
  const scan = dir => {
    let entries = [];
    try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const ent of entries) {
      if (ent.name.startsWith('.')) continue;
      const full = join(dir, ent.name);
      if (ent.isDirectory()) {
        if (ent.name === 'scratch' || ent.name === 'browser_sandbox') scan(full);
        continue;
      }
      if (normBrief && resolve(full).toLowerCase() === normBrief) continue;
      try { items.push(`${full} (${fmtSize(statSync(full).size)})`); } catch { items.push(full); }
    }
  };
  scan(root);
  return items.slice(0, 12);
}

function copyBrainArtifacts(brainDir, sourceId, targetId) {
  if (!sourceId || !targetId || sourceId === targetId) return [];
  const src = join(brainDir, sourceId);
  if (!existsSync(src)) return [];
  const dst = join(brainDir, targetId);
  const copied = [];
  let entries = [];
  try {
    entries = readdirSync(src, { withFileTypes: true });
    mkdirSync(dst, { recursive: true });
  } catch {
    return [];
  }
  for (const ent of entries) {
    if (!ent.isFile() || ent.name.startsWith('.') || ent.name.startsWith('handoff-summary.md')) continue;
    if (existsSync(join(dst, ent.name))) continue;
    try {
      copyFileSync(join(src, ent.name), join(dst, ent.name));
      copied.push(ent.name);
    } catch {}
  }
  return copied;
}

function writeHandoffSummaryArtifact(brainDir, targetId, info) {
  try {
    const dst = join(brainDir, targetId);
    mkdirSync(dst, { recursive: true });
    const nowIso = new Date().toISOString();
    const srcShort = String(info.sourceConvId).slice(0, 8);
    const lines = [
      `# Handoff Summary — ${info.cleanTitle} (Hop #${info.hopCount})`,
      '',
      `- **Source Conversation**: [${srcShort}](conversation://${info.sourceConvId}) (\`~${Math.round((info.sourceTokens || 0) / 1000)}K\` tokens, \`${info.userTurns || 0}\` user turns)`,
      `- **Model**: \`${info.model || 'unknown'}\``,
      `- **Handoff Time**: \`${nowIso}\``,
      `- **Source Transcript**: \`${info.sourceTranscriptPath || ''}\``
    ];
    if (info.handoffChain?.length) {
      lines.push(`- **Handoff Chain**: ${info.handoffChain.map((id, i) => `[Hop ${i + 1}: ${String(id).slice(0, 8)}](conversation://${id})`).join(' → ')}`);
    }
    if (info.semanticBrief) lines.push('', '---', '', info.semanticBrief);
    if (info.lastAssistantConclusion) lines.push('', '## Last Substantive Assistant Reply', '', info.lastAssistantConclusion);
    if (info.carriedInvariants) lines.push('', '## Persistent Invariants (Carried Forward Verbatim)', '', info.carriedInvariants);
    if (info.carriedDataScope) lines.push('', '## Inherited Data Scope & Hard Boundaries (Auto-Carried)', '', info.carriedDataScope);
    if (info.projectDocs?.length) lines.push('', '## Project Memory & Anchor Docs', ...info.projectDocs.map(p => `- \`${p}\``));
    if (info.editedFiles?.length) lines.push('', '## Recent Modified Files', ...info.editedFiles.map(f => `- \`${f}\``));
    writeFileSync(join(dst, 'handoff-summary.md'), `${lines.join('\n')}\n`, 'utf8');
    writeFileSync(join(dst, 'handoff-summary.md.metadata.json'), JSON.stringify({ summary: `Auto-Handoff Summary (Hop #${info.hopCount}) from ${srcShort}`, updatedAt: nowIso, userFacing: true }, null, 2), 'utf8');
    return true;
  } catch {
    return false;
  }
}

export function parseHandoffTranscript(logPath) {
  if (!existsSync(logPath)) throw new Error(`Transcript not found: ${logPath}`);
  const lines = readFileSync(logPath, 'utf8').split('\n').filter(Boolean);
  const MAX_REPLY = 3500;
  const out = {
    logPath, lastModel: '', lastTokens: 0, userTurns: 0, handoffChain: [], recentUserTurns: [],
    lastAssistantConclusion: '', lastAssistantLine: 0, lastFocus: '', lastSteps: null,
    recentCommands: [], webSearches: [], recentErrors: []
  };
  const edited = new Map();
  const read = new Map();
  const searches = new Set();
  let lastOrigChars = 0;
  for (let idx = 0; idx < lines.length; idx++) {
    let o;
    try { o = JSON.parse(lines[idx]); } catch { continue; }
    if (o.type === 'GENERIC' && typeof o.content === 'string') {
      const exit = o.content.match(/Command exited with code (\d+)/);
      if (exit && Number(exit[1]) !== 0) {
        const part = (o.content.split(/Command output:\s*/i)[1] || o.content).replace(/\s+/g, ' ').trim().slice(0, 180);
        if (part) out.recentErrors.push({ idx, text: `[exit ${exit[1]}] ${part}` });
      }
    }
    if (o.type === 'USER_INPUT') {
      out.userTurns++;
      const m = String(o.content || '').match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
      const req = (m?.[1] || '').trim();
      if (req.startsWith('[Auto-Handoff Summary from conversation ')) {
        const chain = req.match(/^- Handoff chain:\s*(.+)$/m);
        const ids = chain ? chain[1].split('->').map(s => s.trim()) : [req.match(/^\[Auto-Handoff Summary from conversation ([^\]]+)\]/)?.[1]?.trim()];
        for (const id of ids) if (id && !out.handoffChain.includes(id)) out.handoffChain.push(id);
      } else if (req) {
        out.recentUserTurns.push(req.replace(/\s+/g, ' ').slice(0, 200));
      }
    }
    if (o.type === 'PLANNER_RESPONSE') {
      if (o.model) out.lastModel = o.model;
      if (typeof o.input_tokens === 'number' || typeof o.cache_read_tokens === 'number') out.lastTokens = (o.input_tokens || 0) + (o.cache_read_tokens || 0);
      if (typeof o.content === 'string' && o.content.trim()) {
        const text = o.content.trim().replace(/\r?\n{3,}/g, '\n\n');
        if (text.length >= 120 || !out.lastAssistantConclusion || lastOrigChars < 200) {
          out.lastAssistantLine = idx + 1;
          lastOrigChars = text.length;
          out.lastAssistantConclusion = text.length <= MAX_REPLY
            ? text
            : `${text.slice(0, MAX_REPLY)}\n...[truncated; read line ${idx + 1} of ${logPath} for full text]`;
        }
      }
    }
    if (o.type === 'ERROR_MESSAGE' && o.error) {
      const t = String(o.error).replace(/\s+/g, ' ').trim().slice(0, 180);
      if (t && !/^API error \(attempt \d+\):/i.test(t)) out.recentErrors.push({ idx, text: t });
    }
    for (const tc of Array.isArray(o.tool_calls) ? o.tool_calls : []) {
      const name = tc?.name || '';
      const args = tc?.args || {};
      if ((name === 'write_file' || name === 'edit_file') && args.Path) {
        const p = unquoteArg(args.Path);
        edited.delete(p);
        edited.set(p, name === 'write_file' ? 'write' : 'edit');
      } else if (name === 'read_file' && args.Path) {
        const p = unquoteArg(args.Path);
        const s = unquoteArg(args.StartLine);
        const e = unquoteArg(args.EndLine);
        read.delete(p);
        read.set(p, s || e ? `L${s || 1}-${e || 'end'}` : 'full');
      } else if (name === 'run_command') {
        const sum = unquoteArg(args.toolSummary) || unquoteArg(args.CommandLine).split(/\r?\n/)[0].slice(0, 72);
        if (sum) out.recentCommands.push(sum);
      } else if (name === 'search_web' && args.query) {
        searches.add(unquoteArg(args.query).replace(/\s+/g, ' ').trim().slice(0, 120));
      } else if (name === 'update_steps' && args.steps) {
        try {
          const raw = unquoteArg(args.steps);
          const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
          if (Array.isArray(parsed) && parsed.length) out.lastSteps = parsed;
        } catch {}
      } else if (name === 'update_focus' && args.focus) {
        out.lastFocus = unquoteArg(args.focus) || out.lastFocus;
      }
    }
  }
  const cutoff = Math.max(0, lines.length - 20);
  out.recentErrors = out.recentErrors.filter(e => e.idx >= cutoff).slice(-3).map(e => e.text);
  out.rawEditedPaths = [...edited.keys()];
  out.editedFiles = [...edited.entries()].slice(-12).map(([p, op]) => `${p} (${op})`);
  out.readFiles = [...read.entries()].slice(-10).map(([p, r]) => `${p} [${r}]`);
  out.recentUserTurns = out.recentUserTurns.slice(-4);
  out.recentCommands = out.recentCommands.slice(-8);
  out.webSearches = [...searches].slice(-5);
  return out;
}

export function buildHandoffPrompt(convId, summary, extras = {}) {
  const { semanticBrief = '', carriedInvariants = '', carriedDataScope = '', projectDocs = [], gitSnapshots = [], brainArtifacts = [], extraNote = '' } = extras;
  const chain = summary.handoffChain.includes(convId) ? summary.handoffChain : [...summary.handoffChain, convId];
  const lines = [
    `[Auto-Handoff Summary from conversation ${convId}]`,
    `- Source context size: ~${Math.round(summary.lastTokens / 1000)}K tokens (${summary.userTurns} user turns)`,
    `- Source model: ${summary.lastModel || 'unknown'}`,
    `- Full source transcript (for on-demand lookup via read_file if any detail is missing): ${summary.logPath}`
  ];
  if (chain.length > 1) lines.push(`- Handoff chain: ${chain.join(' -> ')}`);
  if (summary.lastFocus) lines.push(`- Last active focus: ${summary.lastFocus}`);
  if (summary.lastSteps?.length) lines.push(`- Task checklist: ${summary.lastSteps.map(s => `[${s.status === 'done' ? 'x' : s.status === 'in_progress' ? '/' : ' '}] ${s.title}`).join(' | ')}`);
  if (summary.recentUserTurns.length) lines.push(`- Recent user turns (last ${summary.recentUserTurns.length}):`, ...summary.recentUserTurns.map((t, i) => `  ${i + 1}. ${t}`));
  if (summary.lastAssistantConclusion) lines.push('', `## Last Substantive Assistant Reply (Source Transcript L${summary.lastAssistantLine})`, summary.lastAssistantConclusion);
  if (semanticBrief) lines.push('', '## Semantic Handoff Brief (Decisions, Constraints & Next Steps)', semanticBrief);
  if (carriedInvariants) lines.push('', '## Persistent Invariants (Carried Forward Verbatim)', carriedInvariants);
  if (carriedDataScope) lines.push('', '## Inherited Data Scope & Hard Boundaries (Auto-Carried)', carriedDataScope);
  if (projectDocs.length) lines.push('', '## Project Memory & Anchor Docs (Read Before Editing)', ...projectDocs.map(p => `- ${p}`));
  if (extraNote) lines.push('', `- Additional handoff note: ${extraNote}`);
  if (gitSnapshots.length) {
    lines.push('', '## Git Repository State');
    for (const g of gitSnapshots) {
      lines.push(`- Repo: ${g.root} (branch: ${g.branch})`);
      if (g.recentCommits.length) lines.push(`  Recent commits: ${g.recentCommits.join(' | ')}`);
      lines.push(g.statusLines.length ? `  Working tree (${g.statusLines.length} changed):\n    ${g.statusLines.join('\n    ')}` : '  Working tree: clean');
    }
  }
  if (brainArtifacts.length) lines.push('', `- Source session artifacts & scratch files (${brainArtifacts.length}):\n  ${brainArtifacts.join('\n  ')}`);
  if (summary.editedFiles.length) lines.push('', `- Modified files (${summary.editedFiles.length}):\n  ${summary.editedFiles.join('\n  ')}`);
  if (summary.readFiles.length) lines.push(`- Inspected files (${summary.readFiles.length}):\n  ${summary.readFiles.join('\n  ')}`);
  if (summary.recentCommands.length) lines.push(`- Recent commands: ${summary.recentCommands.join(' | ')}`);
  if (summary.webSearches.length) lines.push(`- Recent web searches: ${summary.webSearches.join(' | ')}`);
  if (summary.recentErrors.length) lines.push(`- Recent errors / blockers (${summary.recentErrors.length}):\n  ${summary.recentErrors.join('\n  ')}`);
  lines.push(
    '',
    'IMPORTANT: Re-read any modified/inspected file via read_file before quoting exact line numbers or applying edits. When the user refers to previous suggestions/proposals, check EVERY item in "## Last Substantive Assistant Reply" (and read the cited transcript line if truncated) rather than relying only on the short brief.',
    'Acknowledge receipt of this handoff briefly and wait for the user to continue.'
  );
  return { text: lines.join('\n'), chain };
}

export async function runHandoff(argv, { env = process.env, fetchImpl = fetch, log = s => console.log(s) } = {}) {
  const appData = env.ANTIGRAVITY_APP_DATA_DIR || join(homedir(), '.gemini', 'antigravity');
  const brainDir = argValue(argv, '--brain-dir') || join(appData, 'brain');
  const dataDir = argValue(argv, '--data-dir') || join(appData, 'plugin_data', 'agy-powertools-mods-plus', 'modules', 'auto-compact');
  const briefPath = argValue(argv, '--brief-file');
  const dryRun = argv.includes('--dry-run');
  const archiveOld = argv.includes('--archive-old');
  const extraNote = argValue(argv, '--note');
  if (briefPath && !existsSync(briefPath)) throw new Error(`Brief file not found: ${briefPath}`);
  const semanticBrief = briefPath ? readFileSync(briefPath, 'utf8').trim() : '';

  const addr = env.ANTIGRAVITY_LS_ADDRESS;
  const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
  const convId = argValue(argv, '--conv-id') || env.ANTIGRAVITY_CONVERSATION_ID;
  if (!addr || !csrf || !convId) throw new Error('Missing ANTIGRAVITY_LS_ADDRESS, ANTIGRAVITY_CSRF_TOKEN, or ANTIGRAVITY_CONVERSATION_ID. Must be executed from Agent run_command.');

  const current = await callConversationApi(addr, csrf, 'GetConversation', { conversationId: convId }, fetchImpl);
  const meta = current.metadata || {};
  const oldTitle = current.annotations?.title || current.state?.summary || convId.slice(0, 8);
  const rawProjectId = env.ANTIGRAVITY_PROJECT_ID || meta.projectId || '';
  const projectId = rawProjectId && rawProjectId !== 'outside-of-project' ? rawProjectId : '';

  const summary = parseHandoffTranscript(join(brainDir, convId, '.system_generated', 'logs', 'transcript.jsonl'));
  const projectDocs = collectProjectDocs(summary.rawEditedPaths);
  const { carriedInvariants, carriedDataScope } = extractCarriedInvariants(brainDir, summary.handoffChain, semanticBrief);
  const prompt = buildHandoffPrompt(convId, summary, {
    semanticBrief, carriedInvariants, carriedDataScope, projectDocs, extraNote,
    gitSnapshots: collectGitSnapshots(summary.rawEditedPaths),
    brainArtifacts: collectBrainArtifacts(brainDir, convId, briefPath)
  });
  const model = summary.lastModel || 'flash';
  const cleanTitle = oldTitle.replace(/^(\[(接力|已接力|Handoff|Handed off)\]\s*)+/, '').trim();
  const body = { title: `[Handoff] ${cleanTitle}`, model, tags: ['auto-handoff'], prompt: [{ text: prompt.text }] };
  if (projectId) body.projectId = projectId;

  if (dryRun) {
    log(JSON.stringify({ dryRun: true, convId, model, title: body.title, archiveOld, handoffChain: prompt.chain, promptChars: prompt.text.length }, null, 2));
    return { dryRun: true };
  }

  const created = await callConversationApi(addr, csrf, 'CreateConversation', body, fetchImpl);
  const newConvId = created.conversation?.id;
  if (!newConvId) throw new Error(`CreateConversation did not return conversation.id: ${JSON.stringify(created).slice(0, 300)}`);

  const copied = copyBrainArtifacts(brainDir, convId, newConvId);
  const summaryArtifact = writeHandoffSummaryArtifact(brainDir, newConvId, {
    sourceConvId: convId, cleanTitle, hopCount: prompt.chain.length + 1, sourceTokens: summary.lastTokens, userTurns: summary.userTurns,
    model, sourceTranscriptPath: summary.logPath, handoffChain: prompt.chain, semanticBrief,
    lastAssistantConclusion: summary.lastAssistantConclusion, carriedInvariants, carriedDataScope, projectDocs, editedFiles: summary.editedFiles
  });
  const annotations = { title: oldTitle.startsWith('[Handed off]') ? oldTitle : `[Handed off] ${cleanTitle}`, tags: ['handoff-done'] };
  if (archiveOld) annotations.archived = true;
  await callConversationApi(addr, csrf, 'UpdateConversation', { conversationId: convId, annotations }, fetchImpl);

  const record = { ts: Date.now(), convId, convTitle: cleanTitle, contextTotal: summary.lastTokens, mode: 'auto_handoff', triggerReason: 'threshold', ok: true, reason: 'AUTO_HANDOFF', newConvId, archivedOld: archiveOld };
  try {
    mkdirSync(join(dataDir, 'handoff'), { recursive: true });
    writeFileSync(join(dataDir, 'handoff', `${convId}.done.json`), JSON.stringify({ sourceConvId: convId, newConvId, archived: archiveOld, completedAt: new Date().toISOString() }, null, 2), { mode: 0o600 });
    appendFileSync(join(dataDir, 'history.jsonl'), JSON.stringify(record) + '\n', { mode: 0o600 });
  } catch {}

  const result = { ok: true, sourceConvId: convId, newConvId, model, archivedOld: archiveOld, copiedArtifactsCount: copied.length, handoffSummaryArtifact: summaryArtifact, promptChars: prompt.text.length };
  log(JSON.stringify(result, null, 2));
  return result;
}

const isMain = process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1]);
if (isMain) {
  runHandoff(process.argv.slice(2)).catch(err => {
    console.error(JSON.stringify({ ok: false, error: err.message }));
    process.exit(1);
  });
}
