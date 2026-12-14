#!/usr/bin/env node
import { createCore } from '../lib/core.mjs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(fileURLToPath(new URL('.', import.meta.url)), '..');
const core = createCore({ root });
core.settings.reload();
core.refreshDiagnosis();
const on = core.effectiveConfig().modules['fast-batch']?.enabled
  && !core.diagnosis().blocked.some(b => b.module === 'fast-batch');

if (!on) {
  process.stdout.write('{}');
} else {
  await import(pathToFileURL(join(root, 'vendors/agy-fast/dist/session-start.mjs')).href);
}