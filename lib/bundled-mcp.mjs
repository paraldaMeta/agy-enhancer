import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import { pluginRoot } from './paths.mjs';

export const BUNDLES = new Map([
  ['fast-batch', ['agy-fast', 'dist/mcp-server.mjs']],
  ['dart-context', ['agy-dart', 'context/server.js']]
]);

// Vendor servers own stdin, stdout and process.exit. Give each active module
// a private pipe, never a second registration in the host's MCP namespace.
export function openBundle(id, { root = pluginRoot(), env = process.env, execPath = process.execPath, init, roots, onClose }) {
  const [name, entry] = BUNDLES.get(id);
  const folder = join(root, 'vendors', name);
  const child = spawn(execPath, [join(folder, entry)], {
    windowsHide: true,
    env: { ...env, PLUGIN_ROOT: folder, AGY_PLUGIN_ROOT: folder, AGY_FAST_AUTO_UPDATE: 'off' },
    stdio: ['pipe', 'pipe', 'ignore']
  });
  const lines = createInterface({ input: child.stdout, crlfDelay: Infinity });
  let closed = false;
  let seq = 0;
  const pending = new Map();
  function close(error = new Error('module stopped')) {
    if (closed) return;
    closed = true;
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(error);
    }
    pending.clear();
    lines.close();
    child.stdin.end();
    if (child.exitCode === null && child.signalCode === null) {
      const cleanup = setTimeout(() => child.kill(), 1000);
      cleanup.unref();
      child.once('close', () => clearTimeout(cleanup));
    }
    onClose();
  }
  function send(msg) {
    if (!closed) child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...msg }) + '\n');
  }
  function request(method, params = {}) {
    if (closed) return Promise.reject(new Error('module stopped'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => close(new Error(name + ' timed out')), method === 'tools/call' ? 300000 : 5000);
      pending.set(id, { resolve, reject, timer });
      send({ id, method, params });
    });
  }
  child.once('error', close);
  child.stdin.on('error', close);
  child.once('exit', () => close(new Error(name + ' exited')));
  lines.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.method) {
      if (msg.method === 'roots/list') {
        roots().then(result => send({ id: msg.id, result }), () => send({ id: msg.id, result: { roots: [] } }));
      } else if (msg.id !== undefined) {
        send({ id: msg.id, error: { code: -32601, message: 'Unsupported request' } });
      }
      return;
    }
    const p = pending.get(msg.id);
    if (!p) return;
    clearTimeout(p.timer);
    pending.delete(msg.id);
    if (msg.error) p.reject(new Error(msg.error.message));
    else p.resolve(msg.result);
  });
  const tools = (async () => {
    await request('initialize', {
      ...init, capabilities: init.capabilities?.roots ? { roots: init.capabilities.roots } : {}
    });
    send({ method: 'notifications/initialized' });
    const list = await request('tools/list');
    if (!Array.isArray(list?.tools)) throw new Error('Invalid tools/list from ' + name);
    return list.tools;
  })().catch(err => { close(err); throw err; });
  return {
    tools, close, rootsChanged: () => send({ method: 'notifications/roots/list_changed' }),
    call: (name, args) => request('tools/call', { name, arguments: args })
  };
}
