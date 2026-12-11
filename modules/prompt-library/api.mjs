import { createPromptStore } from './store.mjs';

export default function createApi(ctx) {
  const store = createPromptStore(ctx.dataDir);
  const mutate = async req => {
    const items = await store.request(req);
    ctx.emit?.('changed', { items });
    return { items };
  };
  return {
    rpc: {
      async list() {
        return { items: await store.request({ action: 'list' }) };
      },
      add: payload => mutate({ action: 'add', text: payload?.text }),
      edit: payload => mutate({ action: 'edit', id: payload?.id, previous: payload?.previous, text: payload?.text }),
      delete: payload => mutate({ action: 'delete', id: payload?.id, previous: payload?.previous })
    },
    routes: {
      'GET /prompts': async () => ({ items: await store.request({ action: 'list' }) })
    }
  };
}
