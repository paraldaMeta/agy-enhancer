// Session audit: files touched, commands run and a step browser.
// Accumulator, file classification and spike detection adapted from
// wycocoyu/agy-context-dashboard sidecars/panel/audit.mjs (MIT, Copyright (c) 2026 AG Pulse contributors).
// Only the local transcript path is ported; the language-server RPC path is not.
import { basename } from 'node:path';
import { formatModel } from './request-logs.mjs';
import { cleanText, streamJsonl } from './sources.mjs';

const tokenCount = v => {
  if (typeof v === 'string' && /^\d+$/.test(v.trim())) v = Number(v.trim());
  return Number.isSafeInteger(v) && v >= 0 ? v : null;
};

function stripQuotes(value) {
  let text = typeof value === 'string' ? value.trim() : '';
  if ((text.startsWith('"') && text.endsWith('"')) || (text.startsWith("'") && text.endsWith("'"))) {
    text = text.slice(1, -1).trim();
  }
  return text;
}

function normalizeFilePath(raw) {
  let text = stripQuotes(raw);
  if (!text) return '';
  if (text.startsWith('file://')) {
    text = text.slice(7);
    if (/^\/[A-Za-z]:/.test(text)) text = text.slice(1);
    try { text = decodeURIComponent(text); } catch {}
  }
  return cleanText(text, 300);
}

const OP_ORDER = ['edit', 'write', 'read', 'search'];

export function classifyFileOperation(toolName, args = {}) {
  const name = cleanText(toolName, 64);
  if (/^(?:read_file|view_file|view_file_outline|view_code_item)$/i.test(name)) {
    const path = normalizeFilePath(args.Path || args.AbsolutePath || args.File || args.TargetFile);
    return path ? { path, op: 'read' } : null;
  }
  if (/^(?:edit_file|write_file|replace_file_content|multi_replace_file_content|write_to_file)$/i.test(name)) {
    const path = normalizeFilePath(args.TargetFile || args.Path || args.AbsolutePath || args.File);
    return path ? { path, op: /write/i.test(name) ? 'write' : 'edit' } : null;
  }
  if (/^(?:grep_search|find_by_name|list_dir|codebase_search)$/i.test(name)) {
    const path = normalizeFilePath(args.SearchPath || args.DirectoryPath || args.Path || args.AbsolutePath);
    return path ? { path, op: 'search' } : null;
  }
  return null;
}

/** Observable cache-miss / context-jump flags; never attributes unobservable causes. */
export function classifyStepSpike({ reqMetrics, contextDeltaTokens, idleGapSec, sawCompaction, isCompaction }) {
  if (isCompaction) return null;
  if (!reqMetrics) {
    return contextDeltaTokens !== null && contextDeltaTokens >= 20_000 ? { kind: 'context-jump', cause: 'delta', deltaTokens: contextDeltaTokens } : null;
  }
  const { total, uncachedTokens, hitRatio, model, prev } = reqMetrics;
  const warmPrior = prev !== null && (prev.read >= 40_000 || prev.total >= 50_000);
  if (warmPrior && total >= 50_000 && uncachedTokens >= 50_000 && hitRatio !== null && hitRatio < 0.5) {
    if (sawCompaction) return { kind: 'cache-miss', cause: 'post-compaction', uncachedTokens };
    if (model && prev.model && model !== prev.model) return { kind: 'cache-miss', cause: 'model-switch', uncachedTokens, fromModel: prev.model, toModel: model };
    if (idleGapSec !== null && idleGapSec >= 120) return { kind: 'cache-miss', cause: 'idle-gap', uncachedTokens, idleSeconds: idleGapSec };
    return { kind: 'cache-miss', cause: 'uncached', uncachedTokens };
  }
  const isInitial = prev === null;
  if ((!isInitial && contextDeltaTokens !== null && contextDeltaTokens >= 20_000) || (isInitial && total >= 100_000)) {
    return { kind: 'context-jump', cause: 'delta', deltaTokens: contextDeltaTokens };
  }
  return null;
}

export function createAuditAccumulator({ conversationId = null, maxSteps = 1000, maxCommands = 500, maxFiles = 4096 } = {}) {
  const fileMap = new Map();
  const commands = [];
  const stepEntries = [];
  const counts = { user: 0, thinking: 0, tools: 0, answer: 0, compactions: 0 };
  let totalSteps = 0;
  let totalCommands = 0;
  let lastStepEndMs = null;
  let idleGapSinceReqSec = null;
  let sawCompactionSinceReq = false;
  let prevReq = null;

  const touchFile = (info, i) => {
    let entry = fileMap.get(info.path);
    if (!entry && fileMap.size < maxFiles) {
      entry = { path: info.path, name: basename(info.path) || info.path, ops: new Set(), reads: 0, edits: 0, writes: 0, searches: 0, stepIndices: [], lastStepIndex: i };
      fileMap.set(info.path, entry);
    }
    if (!entry) return;
    entry.ops.add(info.op);
    entry[{ read: 'reads', edit: 'edits', write: 'writes', search: 'searches' }[info.op]]++;
    if (entry.stepIndices.length < 32 && !entry.stepIndices.includes(i)) entry.stepIndices.push(i);
    entry.lastStepIndex = i;
  };

  /** One transcript line. Tool calls issued by the step are attributed to that step index. */
  const addRecord = (obj, i) => {
    totalSteps += 1;
    const type = cleanText(String(obj.type || '').replace(/^CORTEX_STEP_TYPE_/, ''), 64) || 'UNKNOWN';
    const createdAt = typeof obj.created_at === 'string' ? obj.created_at : null;
    const toolCalls = (Array.isArray(obj.tool_calls) ? obj.tool_calls : []).filter(tc => tc && typeof tc === 'object');
    const toolNames = [];
    let firstFile = null;
    let firstCommand = '';

    for (const tc of toolCalls) {
      const name = cleanText(tc.name || '', 64);
      if (!name) continue;
      if (!toolNames.includes(name)) toolNames.push(name);
      const args = tc.args && typeof tc.args === 'object' ? tc.args : {};
      const info = classifyFileOperation(name, args);
      if (info) { touchFile(info, i); firstFile ||= info; }
      if (/^run_command$/i.test(name)) {
        const command = cleanText(stripQuotes(args.CommandLine || ''), 240) || '(command)';
        firstCommand ||= command;
        totalCommands += 1;
        commands.push({
          stepIndex: i,
          command,
          cwd: cleanText(stripQuotes(args.Cwd || args.cwd || ''), 180) || null,
          createdAt
        });
        if (commands.length >= maxCommands * 2) commands.splice(0, commands.length - maxCommands);
      }
    }

    const inputTokens = tokenCount(obj.input_tokens);
    const cacheReadTokens = tokenCount(obj.cache_read_tokens);
    const cacheWriteTokens = tokenCount(obj.cache_write_tokens) ?? 0;
    const outputTokens = tokenCount(obj.output_tokens);
    const hasThinking = typeof obj.thinking === 'string' ? obj.thinking.trim().length > 0 : Boolean(obj.thinking);
    const hasContent = typeof obj.content === 'string' ? obj.content.trim().length > 0 : Boolean(obj.content);

    const isUser = type === 'USER_INPUT';
    const isThinking = type === 'PLANNER_RESPONSE' && hasThinking;
    const isAnswer = type === 'PLANNER_RESPONSE' && hasContent;
    const isTools = toolNames.length > 0 || !['USER_INPUT', 'PLANNER_RESPONSE', 'SYSTEM_MESSAGE', 'CHECKPOINT', 'COMPACTION', 'CONTEXT_COMPACTION', 'UNKNOWN'].includes(type);
    const isCompaction = /COMPACTION|CHECKPOINT/.test(type);
    if (isUser) counts.user++;
    if (isThinking) counts.thinking++;
    if (isTools) counts.tools++;
    if (isAnswer) counts.answer++;
    if (isCompaction) counts.compactions++;

    const atMs = Date.parse(createdAt || '');
    const gapSec = Number.isFinite(atMs) && lastStepEndMs !== null && atMs > lastStepEndMs ? Math.round((atMs - lastStepEndMs) / 1000) : null;
    if (gapSec !== null) idleGapSinceReqSec = Math.max(idleGapSinceReqSec ?? 0, gapSec);
    if (Number.isFinite(atMs) && (lastStepEndMs === null || atMs > lastStepEndMs)) lastStepEndMs = atMs;

    let reqMetrics = null;
    if (inputTokens !== null && (inputTokens > 0 || (cacheReadTokens ?? 0) > 0)) {
      const read = cacheReadTokens ?? 0;
      const total = inputTokens + read + cacheWriteTokens;
      const model = obj.model ? formatModel(obj.model) : null;
      reqMetrics = { delta: prevReq === null ? total : total - prevReq.total, total, uncachedTokens: inputTokens, hitRatio: total > 0 ? read / total : null, model, prev: prevReq };
      prevReq = { total, read, model };
    }
    const contextDeltaTokens = reqMetrics ? reqMetrics.delta : (outputTokens > 0 ? outputTokens : null);
    const spike = classifyStepSpike({ reqMetrics, contextDeltaTokens, idleGapSec: reqMetrics ? idleGapSinceReqSec ?? gapSec : gapSec, sawCompaction: sawCompactionSinceReq, isCompaction });
    if (isCompaction) sawCompactionSinceReq = true;
    else if (reqMetrics) { sawCompactionSinceReq = false; idleGapSinceReqSec = null; }

    const categories = [];
    if (isUser) categories.push('user');
    if (isThinking) categories.push('thinking');
    if (isTools) categories.push('tools');
    if (isAnswer) categories.push('answer');
    if (spike) categories.push('spikes');

    let label;
    if (firstCommand) label = `$ ${firstCommand.slice(0, 96)}`;
    else if (firstFile) label = `${firstFile.op}: ${basename(firstFile.path) || firstFile.path}`;
    else if (type === 'PLANNER_RESPONSE') label = toolNames.length ? `Tools: ${toolNames.slice(0, 3).join(', ')}${toolNames.length > 3 ? ` (+${toolNames.length - 3})` : ''}` : hasContent ? 'Assistant reply' : hasThinking ? 'Assistant thinking' : 'Planner response';
    else if (isUser) label = 'User message';
    else if (isCompaction) label = 'Context compaction';
    else label = type.toLowerCase().replace(/_/g, ' ');

    stepEntries.push({
      index: i,
      type,
      categories,
      status: cleanText(String(obj.status || '').replace(/^CORTEX_STEP_STATUS_/, ''), 32) || null,
      createdAt,
      model: obj.model ? formatModel(obj.model) : null,
      inputTokens,
      outputTokens,
      cacheReadTokens,
      contextDeltaTokens,
      ...(spike ? { spike } : {}),
      toolNames: toolNames.slice(0, 8),
      label
    });
    if (stepEntries.length >= maxSteps * 2) stepEntries.splice(0, stepEntries.length - maxSteps);
  };

  const finish = () => {
    const files = [...fileMap.values()]
      .map(item => ({ ...item, ops: OP_ORDER.filter(op => item.ops.has(op)), thrashing: item.edits >= 5 }))
      .sort((a, b) => {
        if (a.thrashing !== b.thrashing) return a.thrashing ? -1 : 1;
        if (a.thrashing) return b.edits - a.edits || b.lastStepIndex - a.lastStepIndex;
        return b.lastStepIndex - a.lastStepIndex;
      })
      .slice(0, 500);
    const steps = stepEntries.length > maxSteps ? stepEntries.slice(-maxSteps) : stepEntries;
    return {
      version: 1,
      conversationId: conversationId ? conversationId.toLowerCase() : null,
      totalSteps,
      totalFiles: fileMap.size,
      totalCommands,
      spikeCount: steps.filter(s => s.categories.includes('spikes')).length,
      counts,
      truncated: totalSteps > maxSteps || fileMap.size > 500 || totalCommands > maxCommands,
      files,
      commands: commands.slice(-maxCommands).reverse(),
      steps
    };
  };

  return { addRecord, finish };
}

export async function buildAuditFromTranscript(transcriptPath, conversationId, { maxBytes } = {}) {
  const acc = createAuditAccumulator({ conversationId });
  let lastIdx = -1;
  const { truncated } = await streamJsonl(transcriptPath, obj => {
    if (!obj || typeof obj !== 'object') return;
    const idx = Number.isSafeInteger(obj.step_index) && obj.step_index > lastIdx ? obj.step_index : lastIdx + 1;
    lastIdx = idx;
    acc.addRecord(obj, idx);
  }, { maxBytes });
  const audit = acc.finish();
  if (truncated) audit.truncated = true;
  return audit;
}
