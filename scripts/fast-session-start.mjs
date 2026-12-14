#!/usr/bin/env node
import { createCore } from '../lib/core.mjs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const core = createCore({ root, resolveDart: null });
const on = core.effectiveConfig().modules['fast-batch']?.enabled;

if (!on) {
  process.stdout.write('{}');
} else {
  // This bundled copy is updated with the companion, never by the standalone updater.
  process.env.AGY_FAST_AUTO_UPDATE = 'off';
  await import(pathToFileURL(join(root, 'vendors/agy-fast/dist/session-start.mjs')).href);
}