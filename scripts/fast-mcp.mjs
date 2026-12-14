#!/usr/bin/env node
// Gate vendored agy-fast MCP behind the fast-batch module toggle.
import { createCore } from '../lib/core.mjs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pathToFileURL } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const core = createCore({ root });
core.settings.reload();
core.refreshDiagnosis();

const enabled = core.effectiveConfig().modules['fast-batch']?.enabled;
const blocked = core.diagnosis().blocked.find(b => b.module === 'fast-batch');

if (!enabled || blocked) {
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin });
  rl.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    const reply = err => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...err }) + '\n');
    if (msg.method === 'initialize') {
      return reply({ result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fast-disabled', version: '0' } } });
    }
    if (msg.method === 'tools/list') return reply({ result: { tools: [] } });
    if (msg.method === 'tools/call') return reply({ result: { isError: true, content: [{ type: 'text', text: 'fast-batch module is disabled or suspended' }] } });
    if (msg.method === 'ping') return reply({ result: {} });
    reply({ error: { code: -32601, message: 'fast-batch disabled' } });
  });
} else {
  await import(pathToFileURL(join(root, 'vendors/agy-fast/dist/mcp-server.mjs')).href);
}