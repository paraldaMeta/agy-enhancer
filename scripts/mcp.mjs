import { readFileSync, watchFile, unwatchFile } from 'node:fs';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pathToFileURL } from 'node:url';
import { createCore, importSurface } from '../lib/core.mjs';
import { BUNDLES, openBundle } from '../lib/bundled-mcp.mjs';
import { hostConfigFile, hostMcpFile, powertoolsDataDir, pluginsDir } from '../lib/paths.mjs';

const VERSION = JSON.parse(readFileSync(new URL('../plugin.json', import.meta.url))).version;
const PROTOCOL = '2025-06-18';
const prefix = id => id.replace(/-/g, '_') + '__';
const errorResult = message => ({ isError: true, content: [{ type: 'text', text: message }] });

export async function collectTools(core) {
  const config = core.effectiveConfig();
  const tools = new Map();
  for (const mod of core.modules) {
    if (!mod.surfaces.mcp || !config.modules[mod.id].enabled) continue;
    try {
      const factory = await importSurface(mod, 'mcp');
      const list = await factory({ ...core.baseCtx(mod), options: config.modules[mod.id].options });
      for (const tool of list || []) {
        const name = prefix(mod.id) + tool.name;
        tools.set(name, { ...tool, name, module: mod.id });
      }
    } catch (err) { console.error('[ptmod-plus] could not load', mod.id, err.message); }
  }
  return tools;
}

export function createSession({ core = createCore(), send, only, open = openBundle, env = process.env } = {}) {
  let init = { protocolVersion: PROTOCOL, capabilities: {}, clientInfo: { name: 'ptmod-plus', version: VERSION } };
  const children = new Map();
  const outstanding = new Map();
  let seq = 0;
  let closed = false;
  let initialized = false;
  const related = core.modules.filter(m => only ? m.id === only : m.surfaces.mcp || BUNDLES.has(m.id));
  const signature = () => {
    const cfg = core.effectiveConfig().modules;
    return JSON.stringify(related.map(m => cfg[m.id]));
  };
  let previous = signature();
  function refresh() {
    core.refreshDiagnosis();
    const config = core.effectiveConfig().modules;
    for (const [id, child] of children) if (!config[id]?.enabled) child.close();
    const next = signature();
    if (next !== previous) {
      previous = next;
      if (initialized && !closed) send({ method: 'notifications/tools/list_changed' });
    }
    return config;
  }
  // Registration is static, availability isn't. No TTL on authorization checks.
  const files = [core.settings.path, hostMcpFile({ home: core.home }), hostConfigFile({ home: core.home }), pluginsDir({ home: core.home }),
    join(powertoolsDataDir({ home: core.home }), 'settings.json')];
  function changed() {
    if (closed) return;
    try { refresh(); } catch (err) { console.error('[ptmod-plus] rescan failed', err.message); }
  }
  function roots() {
    if (!init.capabilities?.roots || closed) return Promise.resolve({ roots: [] });
    const id = 'plus-roots-' + ++seq;
    return new Promise(resolve => {
      const done = result => { clearTimeout(timer); outstanding.delete(id); resolve(result || { roots: [] }); };
      const timer = setTimeout(() => done(), 2000);
      outstanding.set(id, done);
      send({ method: 'roots/list', id });
    });
  }
  async function getTools() {
    const cfg = refresh();
    const tools = only ? new Map() : await collectTools(core);
    await Promise.all([...BUNDLES.keys()].map(async id => {
      if (closed || (only && only !== id) || !cfg[id]?.enabled) return;
      try {
        if (!children.has(id)) {
          const child = open(id, { root: core.root, env, init, roots,
            execPath: id === 'dart-context' ? core.dartNode() : process.execPath,
            onClose: () => { if (children.get(id) === child) children.delete(id); } });
          children.set(id, child);
        }
        const child = children.get(id);
        for (const item of await child.tools) {
          const name = only ? item.name : prefix(id) + item.name;
          tools.set(name, { ...item, name, module: id, call: args => child.call(item.name, args) });
        }
      } catch (err) { console.error('[ptmod-plus] unavailable', id, err.message); }
    }));
    return tools;
  }
  async function handle({ id, method, params, result }) {
    if (!method) { outstanding.get(id)?.(result); return; }
    if (method === 'initialize') {
      init = { ...init, ...params };
      return { protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: true } },
        serverInfo: { name: only || 'ptmod-plus', version: VERSION } };
    }
    if (method === 'notifications/initialized') {
      if (!initialized) {
        initialized = true;
        for (const file of files) watchFile(file, { persistent: false, interval: 1200 }, changed);
      }
      return;
    }
    if (method === 'notifications/roots/list_changed') {
      for (const child of children.values()) child.rootsChanged();
      return;
    }
    if (method === 'ping') return {};
    if (method === 'tools/list') {
      const tools = await getTools();
      const config = refresh();
      return { tools: [...tools.values()].filter(t => config[t.module]?.enabled).map(t => ({
        name: t.name, description: t.description, inputSchema: t.inputSchema || { type: 'object', properties: {} }
      })) };
    }
    if (method === 'tools/call') {
      const tool = (await getTools()).get(params?.name);
      if (!tool || !refresh()[tool.module]?.enabled) return errorResult('Unknown or disabled tool ' + params?.name);
      try {
        if (tool.call) return await tool.call(params?.arguments || {});
        const value = await tool.handler(params?.arguments || {});
        return { content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value, null, 2) }] };
      } catch (err) { return errorResult(String(err?.message || err)); }
    }
    if (id !== undefined) throw Object.assign(new Error('Method not found'), { code: -32601 });
  }
  return { handle, close() {
    closed = true;
    if (initialized) for (const file of files) unwatchFile(file, changed);
    for (const done of outstanding.values()) done();
    for (const child of children.values()) child.close();
    children.clear();
  } };
}

export async function runServer(only) {
  const send = msg => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  const session = createSession({ send, only });
  const tasks = new Set();
  const rl = createInterface({ input: process.stdin, crlfDelay: Infinity });
  const stop = () => { session.close(); rl.close(); process.stdin.pause(); };
  process.once('SIGTERM', stop);
  process.once('SIGINT', stop);
  for await (const line of rl) {
    let msg;
    try { msg = JSON.parse(line); } catch { continue; }
    if (!msg || typeof msg !== 'object') continue;
    const task = session.handle(msg).then(result => {
      if (msg.id !== undefined && msg.method) send({ id: msg.id, result });
    }, err => {
      if (msg.id !== undefined) send({ id: msg.id, error: { code: err.code || -32603, message: err.message } });
    }).finally(() => tasks.delete(task));
    tasks.add(task);
  }
  await Promise.allSettled([...tasks]);
  session.close();
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await runServer();
