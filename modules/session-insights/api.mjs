import { createService, normalizeId } from './service.mjs';

const MODULE = 'session-insights';

export function openExpression(payload) {
  return `(() => { const p = globalThis.__ptmodPlus; if (!p || typeof p.mounted !== 'function' || !p.mounted().includes(${JSON.stringify(MODULE)})) return false; p.__emit(${JSON.stringify(MODULE)}, 'open', ${JSON.stringify(payload)}); return true; })()`;
}

export default function createApi(ctx, { service: injected } = {}) {
  let service = injected || null;
  const svc = () => (service ||= createService({ brainDir: ctx.brainDir, appDataDir: ctx.appDataDir, dataDir: ctx.dataDir, getOptions: ctx.getOptions }));
  const q = (url, key, fallback = '') => url.searchParams.get(key) ?? fallback;

  return {
    routes: {
      'GET /status': async () => svc().status(),
      'GET /sessions': async ({ url }) => svc().listSessions({ query: q(url, 'q'), limit: q(url, 'limit', 100) }),
      'GET /requests': async ({ url }) => svc().requests({
        conversationId: q(url, 'conversationId'),
        model: q(url, 'model'),
        page: q(url, 'page', 1),
        pageSize: q(url, 'pageSize', 50)
      }),
      'GET /audit': async ({ url }) => svc().audit({
        conversationId: q(url, 'conversationId'),
        category: q(url, 'category', 'all'),
        query: q(url, 'q'),
        fromStep: q(url, 'fromStep', null)
      }),
      'GET /insights': async ({ url }) => svc().insights({ force: q(url, 'force') === '1', query: q(url, 'q'), sort: q(url, 'sort', 'recent') }),
      // Ask the main window to open the conversation and scroll to the step (best effort).
      'POST /open': async ({ body }) => {
        const conversationId = normalizeId(body?.conversationId);
        if (!conversationId) throw Object.assign(new Error('invalid conversationId'), { status: 400 });
        const stepIndex = Number.isSafeInteger(body?.stepIndex) && body.stepIndex >= 0 ? body.stepIndex : null;
        try {
          const delivered = await ctx.cdp.evaluate(openExpression({ conversationId, stepIndex }));
          return { delivered: delivered === true, link: `conversation://${conversationId}` };
        } catch {
          return { delivered: false, link: `conversation://${conversationId}` };
        }
      }
    },
    async stop() {
      service?.dispose();
      if (!injected) service = null;
    }
  };
}
