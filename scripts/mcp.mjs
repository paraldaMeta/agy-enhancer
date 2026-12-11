import { createInterface } from 'node:readline';
import { createCore, importSurface } from '../lib/core.mjs';

const PROTOCOL_VERSION = '2025-06-18';

export async function collectTools(core) {
  const config = core.effectiveConfig();
  const tools = new Map();
  for (const mod of core.modules) {
    if (!mod.surfaces.mcp || !config.modules[mod.id].enabled) continue;
    try {
      const factory = await importSurface(mod, 'mcp');
      const list = await factory({ ...core.baseCtx(mod), options: config.modules[mod.id].options });
      for (const tool of list || []) {
        const name = `${mod.id.replace(/-/g, '_')}__${tool.name}`;
        tools.set(name, { ...tool, name, module: mod.id });
      }
    } catch {}
  }
  return tools;
}

export async function handleMessage(msg, { core, getTools }) {
  const { id, method, params } = msg;
  if (method === 'initialize') {
    return { protocolVersion: PROTOCOL_VERSION, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'ptmod-plus', version: '0.1.0' } };
  }
  if (method === 'tools/list') {
    const tools = await getTools();
    return { tools: [...tools.values()].map(t => ({ name: t.name, description: t.description, inputSchema: t.inputSchema || { type: 'object', properties: {} } })) };
  }
  if (method === 'tools/call') {
    const tools = await getTools();
    const tool = tools.get(params?.name);
    if (!tool) return { isError: true, content: [{ type: 'text', text: `Unknown tool ${params?.name}` }] };
    try {
      const result = await tool.handler(params?.arguments || {});
      const text = typeof result === 'string' ? result : JSON.stringify(result, null, 2);
      return { content: [{ type: 'text', text }] };
    } catch (err) {
      return { isError: true, content: [{ type: 'text', text: String(err?.message || err) }] };
    }
  }
  if (method === 'ping') return {};
  if (id === undefined) return undefined;
  throw Object.assign(new Error(`Method not found: ${method}`), { code: -32601 });
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const core = createCore();
  let cache = null;
  let cacheAt = 0;
  const getTools = async () => {
    if (!cache || Date.now() - cacheAt > 10000) {
      core.settings.reload();
      core.refreshDiagnosis();
      cache = await collectTools(core);
      cacheAt = Date.now();
    }
    return cache;
  };
  const rl = createInterface({ input: process.stdin });
  rl.on('line', async line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    try {
      const result = await handleMessage(msg, { core, getTools });
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
    } catch (err) {
      process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: err.code || -32603, message: err.message } }) + '\n');
    }
  });
}
