import { createLibrary, TYPES } from './library.mjs';

const brief = e => ({
  id: e.id,
  name: e.name,
  path: e.path,
  type: e.category,
  size: e.size,
  modified: new Date(e.modified).toISOString(),
  conversationId: e.conversationId,
  source: e.source,
  summary: e.summary || undefined
});

export default function tools(ctx, { library } = {}) {
  const lib = library || createLibrary({
    brainDir: ctx.brainDir,
    dataDir: ctx.dataDir,
    getOptions: () => ctx.options || ctx.getOptions?.() || {}
  });
  return [
    {
      name: 'search_library',
      description: 'Search the offline Library of artifacts and generated files across Antigravity conversations (read-only). Returns ids, names, absolute paths and metadata.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Case-insensitive match against file name, summary or conversation id.' },
          type: { type: 'string', enum: ['all', ...Object.keys(TYPES)] },
          conversationId: { type: 'string' },
          source: { type: 'string', enum: ['all', 'generated', 'uploaded', 'referenced'] },
          sinceDays: { type: 'number', description: 'Only files modified in the last N days.' },
          limit: { type: 'number', minimum: 1, maximum: 100, default: 20 }
        }
      },
      handler: async (args = {}) => {
        const days = Number(args.sinceDays);
        const res = await lib.list({
          query: typeof args.query === 'string' ? args.query : '',
          type: args.type || 'all',
          conversationId: typeof args.conversationId === 'string' ? args.conversationId : '',
          source: args.source || 'all',
          since: days > 0 ? Date.now() - days * 86400000 : 0,
          limit: Math.min(100, Math.max(1, Number(args.limit) || 20))
        });
        return { total: res.total, truncated: res.truncated, unavailable: res.unavailable, items: res.items.map(brief) };
      }
    },
    {
      name: 'get_artifact_path',
      description: 'Resolve a Library item to its absolute path, by id (from search_library) or by exact file name, optionally within one conversation.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string' },
          name: { type: 'string' },
          conversationId: { type: 'string' }
        }
      },
      handler: async (args = {}) => {
        if (typeof args.id === 'string' && args.id) return brief(await lib.item(args.id));
        if (typeof args.name !== 'string' || !args.name) throw new Error('id or name is required');
        const res = await lib.list({ query: args.name, conversationId: args.conversationId || '', limit: 500 });
        const hits = res.items.filter(e => e.name === args.name);
        if (!hits.length) throw new Error(`No library item named ${args.name}`);
        return { ...brief(hits[0]), otherMatches: hits.slice(1, 10).map(brief) };
      }
    }
  ];
}
