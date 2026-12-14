import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { createCore, mergeHookOutputs } from '../lib/core.mjs';

// The deadline includes worker startup, module import and synchronous work.
// A timer on the module's own event loop cannot interrupt synchronous Git.
function invoke(mod, ctx) {
  const remaining = ctx.deadline - Date.now();
  if (remaining <= 0) return Promise.resolve(null);
  return new Promise(resolve => {
    const worker = new Worker(new URL('./hook-worker.mjs', import.meta.url), {
      workerData: { mod, ctx }, stdout: true, stderr: true, execArgv: []
    });
    let finished = false;
    function finish(output) {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      resolve(Date.now() <= ctx.deadline ? output : null);
      void worker.terminate();
    }
    const timer = setTimeout(() => finish(null), Math.max(1, ctx.deadline - Date.now()));
    worker.stdout.resume();
    worker.stderr.resume();
    worker.once('message', finish);
    worker.once('error', () => finish(null));
    worker.once('exit', () => finish(null));
  });
}

export async function runHook(event, payload, { deadline = Date.now() + 8000, core = createCore({ resolveDart: null }) } = {}) {
  const config = core.effectiveConfig();
  const mods = core.modules.filter(mod => mod.hookEvents.includes(event) && config.modules[mod.id].enabled);
  const results = await Promise.all(mods.map(async mod => {
    try {
      const { id, pluginId, dataDir, appDataDir, brainDir } = core.baseCtx(mod);
      return await invoke(mod, { id, pluginId, dataDir, appDataDir, brainDir, deadline, event,
        payload, options: config.modules[mod.id].options, lang: config.lang });
    } catch { return null; }
  }));
  const end = results.findIndex(out => out?.terminationBehavior === 'terminate');
  return mergeHookOutputs(end < 0 ? results : results.slice(0, end + 1));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const deadline = Date.now() + 8000;
  let out = {};
  try {
    const payload = JSON.parse(readFileSync(0, 'utf8') || '{}');
    out = await runHook(payload.hookEventName || process.argv[2], payload, { deadline });
  } catch {}
  process.stdout.write(JSON.stringify(out));
}
