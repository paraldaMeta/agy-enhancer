import { homedir } from 'node:os';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findDartNode } from './dart-runtime.mjs';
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

export function createCore({ root, home = homedir(), env = process.env, dir = defaultDataDir({ home, env }), log = () => {}, resolveDart = findDartNode } = {}) {
  const modules = loadModules(root ? { root } : undefined);
  const settings = createSettingsStore({ dir, modules });
  let diagnosis, lang, dartNode;
  const refreshDiagnosis = () => {
    const state = settings.reload();
    diagnosis = diagnose({ modules, settings: state, home, env });
    lang = resolveLanguage(readPowertoolsState({ home, env }));
    const id = 'dart-context';
    if (resolveDart && state.modules[id]?.enabled && !diagnosis.blocked[id]) {
      if (dartNode === undefined) dartNode = resolveDart({ home, env });
      if (!dartNode) {
        diagnosis.blocked[id] = [{ code: 'runtime', key: 'Node.js + SQLite FTS5' }];
        diagnosis.findings.push({ level: 'medium', code: 'dart-runtime', module: id,
          message: 'Dart requires SQLite FTS5. Set PTMOD_PLUS_DART_NODE to a compatible Node executable, then reload.' });
      }
    } else dartNode = undefined;
    return diagnosis;
  };
  refreshDiagnosis();

  const effectiveConfig = () => {
    const s = settings.get();
    const out = { lang, modules: {} };
    for (const mod of modules) {
      out.modules[mod.id] = { enabled: effectiveEnabled(mod, s, diagnosis), options: s.modules[mod.id].options };
    }
    return out;
  };

  const baseCtx = mod => ({
    home,
    powertools: () => readPowertoolsState({ home, env }),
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

  return { modules, settings, dir, home, root, dartNode: () => dartNode, effectiveConfig, refreshDiagnosis, diagnosis: () => diagnosis, baseCtx, lang: () => lang };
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
