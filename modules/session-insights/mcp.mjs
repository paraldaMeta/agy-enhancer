import { createService } from './service.mjs';

const trimRequest = r => ({
  at: r.at ? new Date(r.at).toISOString() : null,
  conversationId: r.conversationId,
  sessionTitle: r.sessionTitle,
  stepIndex: r.stepIndex,
  model: r.model,
  inputTokens: r.inputTokens,
  uncachedTokens: r.uncached,
  cacheReadTokens: r.cacheRead,
  outputTokens: r.output,
  ttftSeconds: r.ttft,
  durationSeconds: r.duration,
  tokensPerSecond: r.tps
});

export default function tools(ctx, { service: injected } = {}) {
  const svc = injected || createService({
    brainDir: ctx.brainDir,
    appDataDir: ctx.appDataDir,
    dataDir: ctx.dataDir,
    getOptions: () => ctx.options || ctx.getOptions?.() || {}
  });
  const conv = { type: 'string', description: 'Conversation id (GUID).' };
  return [
    {
      name: 'list_sessions',
      description: 'List local Antigravity conversations that have a transcript, newest first (read-only). Returns ids, titles and modification times.',
      inputSchema: { type: 'object', properties: { query: { type: 'string' }, limit: { type: 'number', minimum: 1, maximum: 200, default: 20 } } },
      handler: async (args = {}) => svc.listSessions({ query: typeof args.query === 'string' ? args.query : '', limit: Math.min(200, Number(args.limit) || 20) })
    },
    {
      name: 'request_log',
      description: 'Per-request model log (time, model, input/output/cached tokens, TTFT, duration, tok/s) for one conversation, or merged across recent conversations when conversationId is omitted. Read-only.',
      inputSchema: {
        type: 'object',
        properties: {
          conversationId: conv,
          model: { type: 'string', description: 'Exact display name filter, e.g. "Gemini 4 Neon (High)".' },
          page: { type: 'number', minimum: 1, default: 1 },
          pageSize: { type: 'number', minimum: 10, maximum: 100, default: 20 }
        }
      },
      handler: async (args = {}) => {
        const res = await svc.requests({ conversationId: args.conversationId || '', model: args.model || '', page: args.page || 1, pageSize: args.pageSize || 20 });
        return { scope: res.scope, total: res.total, page: res.page, totalPages: res.totalPages, summary: res.summary, timingAvailable: res.timingAvailable, items: res.items.map(trimRequest) };
      }
    },
    {
      name: 'session_audit',
      description: 'Audit one conversation: files read/edited (with thrashing flags), commands run, and a step list with categories (user, thinking, tools, answer, spikes). Read-only.',
      inputSchema: {
        type: 'object',
        required: ['conversationId'],
        properties: {
          conversationId: conv,
          category: { type: 'string', enum: ['all', 'user', 'thinking', 'tools', 'answer', 'spikes'] },
          query: { type: 'string', description: 'Substring match on step label, tool names or model.' },
          fromStep: { type: 'number', minimum: 0 },
          limit: { type: 'number', minimum: 1, maximum: 500, default: 100 }
        }
      },
      handler: async (args = {}) => {
        const res = await svc.audit({ conversationId: args.conversationId, category: args.category || 'all', query: args.query || '', fromStep: args.fromStep ?? null, limit: Math.min(500, Number(args.limit) || 100) });
        return { ...res, files: res.files.slice(0, 100), commands: res.commands.slice(0, 100) };
      }
    },
    {
      name: 'insights_overview',
      description: 'Cross-session insights from local transcripts: KPIs, last-7-day trend vs the previous week, hour x weekday activity heatmap, top tools/commands/models/projects. Read-only; cached by file mtime.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string' },
          sort: { type: 'string', enum: ['recent', 'tokens', 'context'] },
          sessions: { type: 'number', minimum: 0, maximum: 200, default: 20, description: 'How many session rows to include.' }
        }
      },
      handler: async (args = {}) => {
        const res = await svc.insights({ query: args.query || '', sort: args.sort || 'recent' });
        const n = Math.min(200, Math.max(0, Number.isFinite(Number(args.sessions)) ? Number(args.sessions) : 20));
        return { ...res, sessions: res.sessions.slice(0, n) };
      }
    }
  ];
}
