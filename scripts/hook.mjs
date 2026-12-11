import { readFileSync } from 'node:fs';
import { createCore, importSurface, mergeHookOutputs } from '../lib/core.mjs';

const HOOK_BUDGET_MS = 8000;

function readStdin() {
  try {
    return readFileSync(0, 'utf8');
  } catch {
    return '';
  }
}

export async function runHook(event, payload, { core = createCore() } = {}) {
  const config = core.effectiveConfig();
  const mods = core.modules.filter(mod => mod.hookEvents.includes(event) && config.modules[mod.id].enabled);
  const results = await Promise.all(mods.map(async mod => {
    try {
      const handle = await importSurface(mod, 'hook');
      const ctx = { ...core.baseCtx(mod), event, payload, options: config.modules[mod.id].options, lang: config.lang };
      return await Promise.race([
        Promise.resolve(handle(ctx)),
        new Promise(resolve => setTimeout(() => resolve(null), HOOK_BUDGET_MS).unref())
      ]);
    } catch {
      return null;
    }
  }));
  const outputs = [];
  for (const out of results) {
    if (!out) continue;
    outputs.push(out);
    if (out.terminationBehavior === 'terminate') break;
  }
  return mergeHookOutputs(outputs);
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const event = process.argv[2] || '';
  let payload = {};
  try { payload = JSON.parse(readStdin() || '{}'); } catch {}
  const resolvedEvent = payload.hookEventName || event;
  let out = {};
  try {
    out = await runHook(resolvedEvent, payload);
  } catch {}
  process.stdout.write(JSON.stringify(out));
}
