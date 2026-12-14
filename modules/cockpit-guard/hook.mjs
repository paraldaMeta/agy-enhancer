// Adapted from 0DNANCY/agy-claude-style hooks/cockpit-hook.mjs (MIT, Copyright (c) 2026 0DNANCY).
import {
  breakerMessage, convState, createShadowCheckpoint, inlineStatusMarkdown, isTestCommand,
  langOf, normalizeErrorSignature, normalizeToolCall, stateStore, toolError
} from './guard.mjs';

function workspaceOf(payload) {
  const cwd = String(payload.cwd || '').trim();
  if (cwd) return cwd;
  const ws = Array.isArray(payload.workspacePaths) ? payload.workspacePaths.find(p => typeof p === 'string' && p.trim()) : '';
  return ws ? ws.trim() : '';
}

export default async function handle(ctx, { now = Date.now(), execFn } = {}) {
  const { event, payload = {}, dataDir } = ctx;
  if (!dataDir || !payload || typeof payload !== 'object') return null;
  const options = ctx.options || {};
  const lang = langOf(ctx.lang);
  const threshold = Math.min(10, Math.max(2, Math.round(Number(options.loopBreakerThreshold) || 3)));
  const store = stateStore(dataDir);
  const state = store.load();
  const conv = convState(state, payload.conversationId, now);

  if (event === 'PostToolUse') {
    const toolCall = normalizeToolCall(payload);
    const err = toolError(payload);
    const isTest = isTestCommand(toolCall);
    state.lastTool = { name: toolCall.name, ok: !err, isTest, conversationId: String(payload.conversationId || '').slice(0, 96), ts: now };
    if (err) {
      const sig = normalizeErrorSignature(toolCall, err);
      if (conv.lastErrorSig === sig) conv.errorStreak += 1;
      else {
        conv.lastErrorSig = sig;
        conv.errorStreak = 1;
        conv.trippedSig = '';
      }
      conv.lastErrorTool = toolCall.name;
      conv.lastErrorSnippet = err.replace(/\s+/g, ' ').slice(0, 120);
      if (isTest) {
        conv.lastTestFailed = true;
        state.greenStreak = 0;
      }
    } else {
      conv.errorStreak = 0;
      conv.lastErrorSig = '';
      conv.trippedSig = '';
      if (isTest) {
        state.greenStreak = (Number(state.greenStreak) || 0) + 1;
        if (conv.lastTestFailed) {
          conv.lastTestFailed = false;
          state.totalRedToGreen = (Number(state.totalRedToGreen) || 0) + 1;
        }
      }
    }
    store.save(state, now);
    return null;
  }

  if (event === 'PreInvocation') {
    if (options.loopBreaker !== false && conv.errorStreak >= threshold && conv.lastErrorSig && conv.trippedSig !== conv.lastErrorSig) {
      conv.trippedSig = conv.lastErrorSig;
      const streak = conv.errorStreak;
      const tool = conv.lastErrorTool || 'tool';
      const snippet = conv.lastErrorSnippet || '';
      conv.errorStreak = 0;
      state.totalTrips = (Number(state.totalTrips) || 0) + 1;
      state.trips = [{ ts: now, conversationId: String(payload.conversationId || '').slice(0, 96), tool, streak, snippet }, ...(state.trips || [])];
      store.save(state, now);
      return {
        injectSteps: [{ errorMessage: { userMessage: breakerMessage(lang, streak, tool, snippet) } }],
        terminationBehavior: 'terminate'
      };
    }

    let checkpoint = null;
    if (options.shadowCheckpoint !== false) {
      const cwd = workspaceOf(payload);
      if (cwd) {
        checkpoint = createShadowCheckpoint(cwd, {
          conversationId: payload.conversationId,
          invocationNum: payload.invocationNum,
          lastUserInput: payload.lastUserInput
        }, {
          dataDir,
          execFn,
          deadline: ctx.deadline,
          now,
          includeUntracked: options.checkpointUntracked !== false,
          maxCheckpoints: options.maxCheckpoints
        });
      }
    }
    store.save(state, now);

    if (options.inlineStatus) {
      const md = inlineStatusMarkdown(lang, state, checkpoint);
      if (md) return { injectSteps: [{ systemMessage: { systemMessage: '', metadata: { user_markdown: md } } }] };
    }
    return null;
  }

  if (event === 'Stop') {
    conv.errorStreak = 0;
    conv.trippedSig = '';
    store.save(state, now);
  }
  return null;
}
