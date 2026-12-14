import { randomBytes, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { extname, join } from 'node:path';
import { syncRegistrations } from '../../lib/registration.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createSupervisor } from '../../lib/cdp/supervisor.mjs';
import { createCore, importSurface } from '../../lib/core.mjs';

const UI_DIR = join(fileURLToPath(new URL('.', import.meta.url)), 'ui');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml' };
const STATIC = new Map([['/', 'index.html'], ['/index.html', 'index.html'], ['/app.js', 'app.js'], ['/styles.css', 'styles.css']]);
const MAX_BODY = 1024 * 1024;

function tokenOk(req, url, token) {
  if (!token) return false;
  const got = String(req.headers['x-sidecar-token'] || url.searchParams.get('token') || '');
  const a = Buffer.from(got);
  const b = Buffer.from(token);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function readBody(req) {
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('body too large'), { status: 413 });
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function send(res, status, body, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(type.startsWith('application/json') ? JSON.stringify(body) : body);
}

export function publicModule(mod, core) {
  const cfg = core.effectiveConfig().modules[mod.id];
  const stored = core.settings.module(mod.id);
  return {
    id: mod.id,
    wave: mod.wave,
    name: mod.name,
    summary: mod.summary,
    source: mod.source,
    surfaces: Object.keys(mod.surfaces),
    keys: mod.keys,
    options: mod.options,
    enabled: stored.enabled,
    effective: cfg.enabled,
    values: stored.options,
    blocked: core.diagnosis().blocked[mod.id] || null
  };
}

export async function createPlusServer({ core = createCore({ log: (...a) => process.stderr.write(a.join(' ') + '\n') }), token = process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '', startCdp = true } = {}) {
  let authToken = String(token || '').trim();
  if (!authToken) {
    authToken = randomBytes(32).toString('base64url');
    process.env.ANTIGRAVITY_SIDECAR_UI_TOKEN = authToken;
  }
  const apis = new Map();
  const errors = new Map();
  let supervisor = null;
  let lastKey;
  let chain = Promise.resolve();
  const config = () => {
    const cfg = core.effectiveConfig();
    for (const id of errors.keys()) if (cfg.modules[id]) cfg.modules[id].enabled = false;
    return cfg;
  };
  function describe(mod) {
    const state = publicModule(mod, core);
    const error = errors.get(mod.id);
    const mounted = supervisor?.status().windows.some(w => w.modules.includes(mod.id));
    return { ...state, effective: state.effective && !error, error,
      status: error ? 'failed' : !state.effective ? 'off' : mod.surfaces.page ? (mounted ? 'running' : 'waiting') : 'enabled' };
  }
  async function load(mod) {
    const factory = await importSurface(mod, 'api');
    const ctx = {
      ...core.baseCtx(mod),
      emit: (name, payload) => supervisor?.emit(mod.id, name, payload),
      cdp: {
        evaluate: expr => supervisor ? supervisor.evaluateOnPrimary(expr) : Promise.reject(new Error('cdp off')),
        client: () => supervisor ? supervisor.primaryClient() : Promise.reject(new Error('cdp off')),
        status: () => supervisor?.status() || null
      }
    };
    const api = (await factory(ctx)) || {};
    try {
      await api.start?.();
      apis.set(mod.id, { mod, api });
    } catch (err) {
      try { await api.stop?.(); } catch {}
      throw err;
    }
  }
  async function reconcile(force) {
    core.refreshDiagnosis();
    const cfg = core.effectiveConfig();
    const key = JSON.stringify([cfg, core.diagnosis().powertools.hotkeys]);
    if (!force && key === lastKey && !errors.size) return;
    errors.clear();
    // Deactivate the previous owner of a shared resource before starting its replacement.
    for (const [id, { api }] of apis) {
      if (cfg.modules[id].enabled) continue;
      try {
        await api.deactivate?.();
        await api.stop?.();
        apis.delete(id);
      } catch (err) {
        errors.set(id, err.message);
        lastKey = undefined;
        throw err;
      }
    }
    for (const mod of core.modules) {
      const next = cfg.modules[mod.id];
      if (!mod.surfaces.api || !next.enabled) continue;
      try {
        if (!apis.has(mod.id)) await load(mod);
        else await apis.get(mod.id).api.onOptions?.(next.options);
      } catch (err) {
        try { await apis.get(mod.id)?.api.stop?.(); } catch {}
        apis.delete(mod.id);
        errors.set(mod.id, err.message);
      }
    }
    syncRegistrations(core, undefined, config());
    lastKey = key;
    await supervisor?.refresh();
  }
  function refresh(force = false) {
    const op = chain.then(() => reconcile(force));
    chain = op.catch(err => { lastKey = undefined; console.error('[ptmod-plus]', err.message); });
    return op;
  }
  const rpc = async (moduleId, method, payload, meta) => {
    if (!config().modules[moduleId]?.enabled) throw new Error('module disabled');
    const routes = apis.get(moduleId)?.api?.rpc;
    if (!routes || !Object.hasOwn(routes, method) || typeof routes[method] !== 'function') throw new Error('unknown rpc');
    return routes[method](payload, meta);
  };
  await refresh(true).catch(() => {});
  if (startCdp) {
    supervisor = createSupervisor({ dataDir: core.dir, modules: core.modules, getConfig: config, rpc,
      log: m => process.stderr.write('[cdp] ' + m + '\n') });
    void supervisor.start();
  }
  const poll = setInterval(() => {
    if (Object.values(core.settings.get().modules).some(m => m.enabled) || !lastKey) {
      void refresh().catch(() => {});
    }
  }, 5000);
  poll.unref();

  const handler = async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const path = url.pathname;
    try {
      if (req.method === 'GET' && STATIC.has(path)) {
        const file = STATIC.get(path);
        return send(res, 200, readFileSync(join(UI_DIR, file)), MIME[extname(file)]);
      }
      const panelMatch = path.match(/^\/m\/([a-z][a-z0-9-]{1,31})\/panel\.js$/);
      if (req.method === 'GET' && panelMatch) {
        const mod = core.modules.find(m => m.id === panelMatch[1]);
        if (!mod?.surfaces.panel) return send(res, 404, { ok: false });
        return send(res, 200, readFileSync(join(mod.dir, mod.surfaces.panel)), MIME['.js']);
      }
      if (!path.startsWith('/api/')) return send(res, 404, { ok: false });
      if (!tokenOk(req, url, authToken)) return send(res, 401, { ok: false, error: 'unauthorized' });

      if (req.method === 'GET' && path === '/api/state') {
        await refresh();
        return send(res, 200, {
          ok: true,
          lang: core.lang(),
          modules: core.modules.map(describe),
          diagnosis: core.diagnosis(),
          cdp: supervisor?.status() || null
        });
      }
      if (req.method === 'POST' && path === '/api/doctor') {
        await refresh(true);
        return send(res, 200, { ok: true, diagnosis: core.diagnosis() });
      }
      const modMatch = path.match(/^\/api\/modules\/([a-z][a-z0-9-]{1,31})$/);
      if (req.method === 'POST' && modMatch) {
        const body = await readBody(req);
        core.settings.reload();
        core.settings.update(modMatch[1], { enabled: body.enabled, options: body.options });
        await refresh(true);
        const mod = core.modules.find(m => m.id === modMatch[1]);
        return send(res, 200, { ok: true, module: describe(mod) });
      }
      const routeMatch = path.match(/^\/api\/m\/([a-z][a-z0-9-]{1,31})(\/.*)?$/);
      if (routeMatch) {
        const [, id, sub = '/'] = routeMatch;
        await refresh();
        if (!config().modules[id]?.enabled) return send(res, 409, { ok: false, error: 'module disabled' });
        const routes = apis.get(id)?.api?.routes || {};
        const fn = routes[`${req.method} ${sub}`];
        if (typeof fn !== 'function') return send(res, 404, { ok: false });
        const body = req.method === 'GET' ? {} : await readBody(req);
        const result = await fn({ url, body, req });
        if (result?.$raw && Buffer.isBuffer(result.$raw.body)) {
          res.writeHead(200, {
            'content-type': String(result.$raw.contentType || 'application/octet-stream'),
            'cache-control': 'no-store',
            'x-content-type-options': 'nosniff',
            'content-security-policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'",
            'content-length': result.$raw.body.length
          });
          return res.end(result.$raw.body);
        }
        return send(res, 200, { ok: true, ...((result && typeof result === 'object' && !Array.isArray(result)) ? result : { result }) });
      }
      return send(res, 404, { ok: false });
    } catch (err) {
      return send(res, err.status || 500, { ok: false, error: String(err.message || err) });
    }
  };

  return {
    handler,
    token: authToken,
    apis,
    describe,
    refresh,
    supervisor,
    async close() {
      clearInterval(poll);
      await chain;
      for (const id of apis.keys()) {
        try { await apis.get(id).api.stop?.(); } catch {}
      }
      apis.clear();
      await supervisor?.stop();
    }
  };
}

const isMain = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (isMain) {
  const plus = await createPlusServer();
  const port = Number(process.env.ANTIGRAVITY_SIDECAR_WEB_PORT || process.env.PTMOD_PLUS_SIDECAR_PORT || 0);
  const server = createServer((req, res) => { void plus.handler(req, res); });
  server.listen(port, '127.0.0.1', () => {
    process.stderr.write(`[ptmod-plus] listening on http://127.0.0.1:${server.address().port}\n`);
  });
  const shutdown = async () => {
    await plus.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 2000).unref();
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}
