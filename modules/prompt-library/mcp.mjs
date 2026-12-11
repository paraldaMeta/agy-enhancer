import { MAX_TEXT, createPromptStore } from './store.mjs';

export default function tools(ctx) {
  const store = createPromptStore(ctx.dataDir);
  return [
    {
      name: 'list',
      description: 'List the saved prompt snippets from the Agy Enhancer prompt library (the lightbulb button next to the Antigravity composer). Optional case-insensitive filter.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Only return prompts containing this text.' },
          limit: { type: 'number', minimum: 1, maximum: 500, default: 100 }
        }
      },
      handler: async (args = {}) => {
        const items = await store.request({ action: 'list' });
        const q = typeof args.query === 'string' ? args.query.trim().toLowerCase() : '';
        const limit = Math.max(1, Math.min(500, Number(args.limit) || 100));
        const hits = q ? items.filter(item => item.text.toLowerCase().includes(q)) : items;
        return { total: items.length, items: hits.slice(0, limit) };
      }
    },
    {
      name: 'add',
      description: 'Save a new reusable prompt snippet to the Agy Enhancer prompt library so the user can insert it from the composer lightbulb menu.',
      inputSchema: {
        type: 'object',
        properties: { text: { type: 'string', description: `Prompt text (max ${MAX_TEXT} characters).` } },
        required: ['text']
      },
      handler: async (args = {}) => {
        const items = await store.request({ action: 'add', text: args.text });
        return { added: items[items.length - 1], total: items.length };
      }
    }
  ];
}
