#!/usr/bin/env node
import { createCore } from '../lib/core.mjs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { fileURLToPath } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
process.env.PLUGIN_ROOT = join(root, 'vendors', 'agy-dart');
process.env.AGY_PLUGIN_ROOT = process.env.PLUGIN_ROOT;

const core = createCore({ root });
core.settings.reload();
core.refreshDiagnosis();
const enabled = core.effectiveConfig().modules['dart-context']?.enabled;
const blocked = core.diagnosis().blocked.some(b => b.module === 'dart-context');

if (!enabled || blocked) {
  const { createInterface } = await import('node:readline');
  const rl = createInterface({ input: process.stdin });
  rl.on('line', line => {
    let msg;
    try { msg = JSON.parse(line); } catch { return; }
    if (msg.id === undefined) return;
    const send = body => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, ...body }) + '\n');
    if (msg.method === 'initialize') send({ result: { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'dart-context-disabled', version: '0' } } });
    else if (msg.method === 'tools/list') send({ result: { tools: [] } });
    else if (msg.method === 'ping') send({ result: {} });
    else send({ error: { code: -32601, message: 'dart-context disabled' } });
  });
} else {
  await import(pathToFileURL(join(root, 'vendors/agy-dart/context/server.js')).href);
}