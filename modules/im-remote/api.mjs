import { randomUUID } from 'node:crypto';
import { createAgentApi, createConversationService } from './lib/agentapi.mjs';
import { DirectWebSocket } from './lib/direct-ws.mjs';
import { createManager, PLATFORMS } from './lib/manager.mjs';

const ACTION_KINDS = new Set(['snapshot', 'send', 'switch', 'new', 'shotLayout', 'shotBegin', 'shotScroll', 'shotEnd', 'stitch']);
const str = (v, max = 256) => (typeof v === 'string' ? v.trim().slice(0, max) : undefined);
const platformOf = body => {
  const p = String(body?.platform || '');
  if (!PLATFORMS.includes(p)) throw Object.assign(new Error('unknown platform'), { status: 400 });
  return p;
};

export default function createApi(ctx, deps = {}) {
  const pending = new Map();

  // Page actions run in the primary window only: the request is delivered with __emit on that one client and the
  // page answers through the actionResult rpc.
  const pageAction = (kind, args = {}, timeoutMs = 8000) => {
    if (!ACTION_KINDS.has(kind)) return Promise.reject(new Error('bad action'));
    const id = randomUUID();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`page action ${kind} timeout`));
      }, timeoutMs);
      timer.unref?.();
      pending.set(id, { resolve, reject, timer });
      const mid = JSON.stringify(ctx.id);
      const expr = `(() => { const r = globalThis.__ptmodPlus; if (!r || !r.mounted().includes(${mid})) return false; r.__emit(${mid}, 'action', ${JSON.stringify({ id, kind, args })}); return true; })()`;
      Promise.resolve(ctx.cdp.evaluate(expr)).then(ok => {
        if (ok === true || !pending.has(id)) return;
        clearTimeout(timer);
        pending.delete(id);
        reject(new Error('page bridge not ready'));
      }, err => {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      });
    });
  };

  const manager = createManager({
    dataDir: ctx.dataDir,
    fetchImpl: deps.fetchImpl || globalThis.fetch,
    WebSocketImpl: deps.WebSocketImpl || DirectWebSocket,
    pageAction,
    cdpClient: () => ctx.cdp.client(),
    agentapi: deps.agentapi || createAgentApi({ appDataDir: ctx.appDataDir, spawnImpl: deps.spawnImpl }),
    convService: deps.convService || createConversationService({ env: deps.env || process.env, fetchImpl: deps.loopbackFetch || globalThis.fetch }),
    getOptions: () => ctx.getOptions() || {},
    getLang: () => ctx.lang(),
    log: msg => ctx.log(msg),
    now: deps.now,
    setTimer: deps.setTimer,
    clearTimer: deps.clearTimer
  });

  return {
    manager,
    rpc: {
      async actionResult(payload) {
        const p = pending.get(String(payload?.id || ''));
        if (!p) return { ok: false };
        pending.delete(payload.id);
        clearTimeout(p.timer);
        if (payload.ok === false) p.reject(new Error(String(payload.error || 'page action failed').slice(0, 200)));
        else p.resolve(payload.value ?? null);
        return { ok: true };
      }
    },
    routes: {
      'GET /status': async () => manager.snapshot(),
      'POST /creds': async ({ body }) => {
        const platform = platformOf(body);
        const patch = platform === 'feishu'
          ? { appId: str(body.appId, 64), appSecret: str(body.appSecret), domain: str(body.domain, 16), verificationToken: str(body.verificationToken), encryptKey: str(body.encryptKey) }
          : { botId: str(body.botId, 128), secret: str(body.secret) };
        // A blank secret field in the form means "keep the stored value".
        for (const k of Object.keys(patch)) if (patch[k] === undefined || (patch[k] === '' && /secret|token|key/i.test(k))) delete patch[k];
        return manager.setCreds(platform, patch);
      },
      'POST /clear': async ({ body }) => manager.clearCreds(platformOf(body)),
      'POST /reconnect': async ({ body }) => manager.reconnect(body?.platform ? platformOf(body) : ''),
      'POST /qr/start': async ({ body }) => manager.startQr(platformOf(body), body?.domain === 'lark' ? 'lark' : 'feishu'),
      'POST /qr/cancel': async () => manager.cancelQr(),
      'POST /pair': async () => manager.pair(),
      'POST /owners/remove': async ({ body }) => manager.removeOwner(platformOf(body), Number(body?.index)),
      'POST /unpin': async ({ body }) => manager.unpin(platformOf(body)),
      'POST /test': async ({ body }) => manager.test(body?.platform ? platformOf(body) : '')
    },
    async start() {
      manager.start();
    },
    async stop() {
      manager.stop();
      for (const p of pending.values()) {
        clearTimeout(p.timer);
        p.reject(new Error('stopped'));
      }
      pending.clear();
    },
    onOptions() {
      manager.onOptions();
    }
  };
}
