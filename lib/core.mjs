import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { diagnose, effectiveEnabled } from './conflicts.mjs';
import { appDataDir, brainDir, dataDir as defaultDataDir, PLUGIN_ID } from './paths.mjs';
import { readPowertoolsState, resolveLanguage } from './powertools.mjs';
import { loadModules } from './registry.mjs';
import { createSettingsStore } from './settings.mjs';

export function moduleDataDir(root, id) {
  const dir = join(root, 'modules', id);
  mkdirSync(dir, { recursive: true });
  return dir;
}

export async function importSurface(mod, surface) {
  const file = mod.surfaces[surface];
  if (!file) return null;
  const ns = await import(pathToFileURL(join(mod.dir, file)).href);
  return ns.default || ns;
}

export function createCore({ dir = defaultDataDir(), root, home, env = process.env, log = () => {} } = {}) {
  const modules = loadModules(root ? { root } : undefined);
  const settings = createSettingsStore({ dir, modules });
  let diagnosis = diagnose({ modules, settings: settings.get(), home, env });
  let lang = resolveLanguage(readPowertoolsState({ home, env }));

  const refreshDiagnosis = () => {
    diagnosis = diagnose({ modules, settings: settings.get(), home, env });
    lang = resolveLanguage(readPowertoolsState({ home, env }));
    return diagnosis;
  };

  const effectiveConfig = () => {
    const s = settings.get();
    const out = { lang, modules: {} };
    for (const mod of modules) {
      out.modules[mod.id] = { enabled: effectiveEnabled(mod, s, diagnosis), options: s.modules[mod.id].options };
    }
    return out;
  };

  const baseCtx = mod => ({
    id: mod.id,
    pluginId: PLUGIN_ID,
    dataDir: moduleDataDir(dir, mod.id),
    appDataDir: appDataDir({ env, home }),
    brainDir: brainDir({ env, home }),
    getOptions: () => settings.get().modules[mod.id].options,
    isEnabled: () => effectiveConfig().modules[mod.id].enabled,
    lang: () => lang,
    log: (...args) => log(`[${mod.id}]`, ...args)
  });

  return { modules, settings, dir, effectiveConfig, refreshDiagnosis, diagnosis: () => diagnosis, baseCtx, lang: () => lang };
}

export function mergeHookOutputs(outputs) {
  const merged = {};
  const steps = [];
  for (const out of outputs) {
    if (!out || typeof out !== 'object') continue;
    if (Array.isArray(out.injectSteps)) steps.push(...out.injectSteps);
    if (out.terminationBehavior === 'terminate') merged.terminationBehavior = 'terminate';
    if (out.decision && !merged.decision) merged.decision = out.decision;
    if (out.reason && !merged.reason) merged.reason = out.reason;
  }
  if (steps.length) merged.injectSteps = steps;
  return merged;
}
