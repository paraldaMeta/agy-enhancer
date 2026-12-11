import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pluginRoot } from '../paths.mjs';
import { connect, isMainWindowTarget, listTargets, readDebugPort } from './client.mjs';

export const BINDING_NAME = '__ptmodPlusBridge';
const TICK_MS = 2000;

function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

export function acquireLock(lockPath) {
  try {
    if (existsSync(lockPath)) {
      const held = Number(readFileSync(lockPath, 'utf8').trim());
      if (held !== process.pid && pidAlive(held)) return false;
    }
    mkdirSync(join(lockPath, '..'), { recursive: true });
    writeFileSync(lockPath, String(process.pid));
    return true;
  } catch {
    return false;
  }
}

export function releaseLock(lockPath) {
  try {
    if (Number(readFileSync(lockPath, 'utf8').trim()) === process.pid) rmSync(lockPath, { force: true });
  } catch {}
}

export function runtimeSource() {
  return readFileSync(join(pluginRoot(), 'page', 'runtime.js'), 'utf8');
}

export function createSupervisor({
  dataDir,
  modules,
  getConfig,
  rpc,
  log = () => {},
  portFile,
  connectImpl = connect,
  listImpl = listTargets,
  readPort = () => readDebugPort(portFile ? { portFile } : undefined)
}) {
  const lockPath = join(dataDir, 'cdp.lock');
  const bootId = randomUUID();
  const runtime = runtimeSource();
  const pageSources = new Map();
  for (const mod of modules) {
    if (mod.surfaces.page) pageSources.set(mod.id, readFileSync(join(mod.dir, mod.surfaces.page), 'utf8'));
  }
  const clients = new Map();
  let timer = null;
  let owner = false;
  let stopped = false;
  let lastPort = 0;

  const evaluate = (client, expression) =>
    client.send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: false }).then(r => {
      if (r?.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text || 'evaluate failed');
      return r?.result?.value;
    });

  const enabledPageModules = cfg => Object.entries(cfg.modules).filter(([id, e]) => e.enabled && pageSources.has(id)).map(([id]) => id);

  async function syncClient(entry) {
    const cfg = getConfig();
    const state = await evaluate(entry.client, `globalThis.__ptmodPlus?.bootId || ''`);
    if (state !== bootId) {
      await evaluate(entry.client, `(${runtime})(${JSON.stringify(bootId)})`);
      entry.injected = new Set();
    }
    for (const id of enabledPageModules(cfg)) {
      if (entry.injected.has(id)) continue;
      await evaluate(entry.client, `(function(){\n${pageSources.get(id)}\n})();`);
      entry.injected.add(id);
    }
    const pageCfg = { lang: cfg.lang, modules: {} };
    for (const [id, e] of Object.entries(cfg.modules)) if (pageSources.has(id)) pageCfg.modules[id] = e;
    await evaluate(entry.client, `globalThis.__ptmodPlus?.configure(${JSON.stringify(pageCfg)})`);
  }

  async function attach(target) {
    const client = await connectImpl(target.webSocketDebuggerUrl);
    const entry = { client, target, injected: new Set() };
    clients.set(target.id, entry);
    client.on('__close', () => clients.delete(target.id));
    client.on('Runtime.bindingCalled', async ({ name, payload }) => {
      if (name !== BINDING_NAME) return;
      let msg;
      try { msg = JSON.parse(payload); } catch { return; }
      let ok = true;
      let value;
      try {
        value = await rpc(msg.module, msg.method, msg.payload, { targetId: target.id });
      } catch (err) {
        ok = false;
        value = String(err?.message || err);
      }
      evaluate(client, `globalThis.__ptmodPlus?.__resolve(${Number(msg.seq)}, ${ok}, ${JSON.stringify(value ?? null)})`).catch(() => {});
    });
    await client.send('Runtime.enable');
    await client.send('Runtime.addBinding', { name: BINDING_NAME });
    await syncClient(entry);
    log(`attached ${target.url}`);
  }

  async function tick() {
    if (stopped) return;
    owner = acquireLock(lockPath);
    if (!owner) return;
    const port = readPort();
    if (!port) {
      if (lastPort) for (const e of clients.values()) e.client.close();
      lastPort = 0;
      return;
    }
    lastPort = port;
    let targets;
    try {
      targets = (await listImpl(port)).filter(isMainWindowTarget);
    } catch {
      return;
    }
    const live = new Set(targets.map(t => t.id));
    for (const [id, e] of clients) {
      if (!live.has(id)) {
        e.client.close();
        clients.delete(id);
      }
    }
    for (const target of targets) {
      const entry = clients.get(target.id);
      try {
        if (!entry) await attach(target);
        else await syncClient(entry);
      } catch (err) {
        log(`sync ${target.id} failed: ${err.message}`);
        clients.get(target.id)?.client.close();
        clients.delete(target.id);
      }
    }
  }

  const loop = async () => {
    try { await tick(); } catch (err) { log(`tick failed: ${err.message}`); }
    if (!stopped) timer = setTimeout(loop, TICK_MS);
  };

  return {
    bootId,
    start() {
      stopped = false;
      void loop();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await Promise.all([...clients.values()].map(e => evaluate(e.client, 'globalThis.__ptmodPlus?.dispose()').catch(() => {})));
      for (const e of clients.values()) e.client.close();
      clients.clear();
      releaseLock(lockPath);
    },
    async refresh() {
      await Promise.all([...clients.values()].map(e => syncClient(e).catch(err => log(`refresh failed: ${err.message}`))));
    },
    async emit(moduleId, name, payload) {
      const expr = `globalThis.__ptmodPlus?.__emit(${JSON.stringify(moduleId)}, ${JSON.stringify(name)}, ${JSON.stringify(payload ?? null)})`;
      await Promise.all([...clients.values()].map(e => evaluate(e.client, expr).catch(() => {})));
    },
    async evaluateOnPrimary(expression) {
      const first = clients.values().next().value;
      if (!first) throw new Error('no attached Antigravity window');
      return evaluate(first.client, expression);
    },
    async primaryClient() {
      const first = clients.values().next().value;
      if (!first) throw new Error('no attached Antigravity window');
      return first.client;
    },
    status() {
      return { owner, port: lastPort, windows: [...clients.values()].map(e => ({ id: e.target.id, url: e.target.url, modules: [...e.injected] })) };
    }
  };
}
