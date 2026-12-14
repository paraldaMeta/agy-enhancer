import { randomUUID } from 'node:crypto';
import { linkSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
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

const owners = new Map();
const DEFAULT_TOKEN = Symbol('lock');

function holder(path) {
  try { return Number(readFileSync(path, 'utf8').trim()); }
  catch (err) { return err.code === 'ENOENT' ? null : undefined; }
}

export function acquireLock(path, token = DEFAULT_TOKEN) {
  const pid = holder(path);
  if (pid === process.pid) return owners.get(path) === token;
  if (pid === undefined || pidAlive(pid)) return false;
  // A hard link makes the fully written PID visible atomically. Recovery
  // serializes stale-owner removal, including concurrent cold starts.
  const tmp = path + '.' + randomUUID();
  const guard = path + '.recover';
  let recovering = false;
  try {
    mkdirSync(join(path, '..'), { recursive: true });
    if (pid !== null) {
      mkdirSync(guard);
      recovering = true;
      if (!Object.is(holder(path), pid) || pidAlive(pid)) return false;
      rmSync(path);
    }
    writeFileSync(tmp, String(process.pid), { flag: 'wx', mode: 0o600 });
    linkSync(tmp, path);
    owners.set(path, token);
    return true;
  } catch { return false; }
  finally {
    rmSync(tmp, { force: true });
    if (recovering) rmSync(guard, { recursive: true, force: true });
  }
}

export function releaseLock(path, token = DEFAULT_TOKEN) {
  if (owners.get(path) !== token) return;
  owners.delete(path);
  if (holder(path) === process.pid) rmSync(path, { force: true });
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
  let runtime;
  const pageSources = new Map();
  for (const mod of modules) {
    if (mod.surfaces.page) pageSources.set(mod.id, join(mod.dir, mod.surfaces.page));
  }
  const clients = new Map();
  let timer = null;
  let owner = false;
  let stopped = true;
  let idle = true;
  let serial = Promise.resolve();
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
    if (!owns()) return;
    if (state !== bootId) {
      runtime ??= runtimeSource();
      entry.key = null;
      await evaluate(entry.client, `(${runtime})(${JSON.stringify(bootId)})`);
      entry.injected = new Set();
    }
    for (const id of enabledPageModules(cfg)) {
      if (!owns()) return;
      if (entry.injected.has(id)) continue;
      await evaluate(entry.client, `(function(){\n${readFileSync(pageSources.get(id), 'utf8')}\n})();`);
      entry.injected.add(id);
    }
    const key = JSON.stringify({ lang: cfg.lang, modules: Object.fromEntries(
      enabledPageModules(cfg).map(id => [id, cfg.modules[id]])) });
    if (key !== entry.key && owns()) {
      entry.mounted = await evaluate(entry.client, 'globalThis.__ptmodPlus?.configure(' + key + ')') || [];
      entry.key = key;
    }
  }

  function owns() {
    return !stopped && owner && owners.get(lockPath) === bootId && holder(lockPath) === process.pid;
  }

  async function detach(entry) {
    if (clients.get(entry.target.id) === entry) clients.delete(entry.target.id);
    const expr = 'globalThis.__ptmodPlus?.bootId === ' + JSON.stringify(bootId) +
      ' && (globalThis.__ptmodPlus.dispose(), delete globalThis.' + BINDING_NAME + ')';
    try { await evaluate(entry.client, expr); } catch {}
    try { await entry.client.send('Runtime.removeBinding', { name: BINDING_NAME }, { timeout: 1000 }); } catch {}
    entry.client.close();
  }

  async function disconnect() {
    await Promise.all([...clients.values()].map(detach));
    releaseLock(lockPath, bootId);
    owner = false;
    lastPort = 0;
  }

  async function attach(target) {
    const client = await connectImpl(target.webSocketDebuggerUrl);
    if (!owns()) { client.close(); return; }
    const entry = { client, target, injected: new Set(), mounted: [] };
    clients.set(target.id, entry);
    client.on('__close', () => { if (clients.get(target.id) === entry) clients.delete(target.id); });
    client.on('Runtime.bindingCalled', async ({ name, payload }) => {
      if (name !== BINDING_NAME || !owns() || clients.get(target.id) !== entry) return;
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
      if (!owns() || clients.get(target.id) !== entry) return;
      evaluate(client, `globalThis.__ptmodPlus?.__resolve(${Number(msg.seq)}, ${ok}, ${JSON.stringify(value ?? null)})`).catch(() => {});
    });
    await client.send('Runtime.enable');
    await client.send('Runtime.addBinding', { name: BINDING_NAME });
    await syncClient(entry);
    log('attached Antigravity window');
  }

  async function tick() {
    if (stopped) return;
    idle = enabledPageModules(getConfig()).length === 0;
    if (idle) return disconnect();
    owner = acquireLock(lockPath, bootId);
    if (!owner) return disconnect();
    const port = readPort();
    if (!port) return disconnect();
    if (lastPort && port !== lastPort) await Promise.all([...clients.values()].map(detach));
    lastPort = port;
    let targets;
    try {
      targets = (await listImpl(port)).filter(isMainWindowTarget);
    } catch {
      return disconnect();
    }
    if (!owns()) return disconnect();
    const live = new Set(targets.map(t => t.id));
    for (const [id, e] of clients) {
      if (!live.has(id)) {
        await detach(e);
      }
    }
    for (const target of targets) {
      if (!owns()) return disconnect();
      const entry = clients.get(target.id);
      try {
        if (!entry) await attach(target);
        else await syncClient(entry);
      } catch (err) {
        log(`sync ${target.id} failed: ${err.message}`);
        if (clients.has(target.id)) await detach(clients.get(target.id));
      }
    }
    if (!owns()) return disconnect();
  }

  function schedule() {
    clearTimeout(timer);
    serial = serial.then(tick).catch(err => log('tick failed: ' + err.message)).then(() => {
      clearTimeout(timer);
      if (!stopped && !idle) timer = setTimeout(schedule, TICK_MS);
    });
    return serial;
  }

  return {
    bootId,
    start() {
      stopped = false;
      return schedule();
    },
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await serial;
      await disconnect();
    },
    refresh: schedule,
    async emit(moduleId, name, payload) {
      if (!owns()) return;
      const expr = `globalThis.__ptmodPlus?.__emit(${JSON.stringify(moduleId)}, ${JSON.stringify(name)}, ${JSON.stringify(payload ?? null)})`;
      await Promise.all([...clients.values()].map(e => evaluate(e.client, expr).catch(() => {})));
    },
    async evaluateOnPrimary(expression) {
      const first = clients.values().next().value;
      if (!owns() || !first) throw new Error('no attached Antigravity window');
      return evaluate(first.client, expression);
    },
    async primaryClient() {
      const first = clients.values().next().value;
      if (!owns() || !first) throw new Error('no attached Antigravity window');
      return first.client;
    },
    status() {
      return { owner: owns(), idle, port: lastPort, windows: [...clients.values()].map(e => ({ id: e.target.id, modules: [...e.mounted] })) };
    }
  };
}
