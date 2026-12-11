import { join } from 'node:path';
import { readJson, writeJsonAtomic } from './atomic-fs.mjs';
import { dataDir as defaultDataDir } from './paths.mjs';
import { coerceOptions } from './registry.mjs';

export function settingsPath(dir = defaultDataDir()) {
  return join(dir, 'settings.json');
}

export function createSettingsStore({ dir = defaultDataDir(), modules }) {
  const path = settingsPath(dir);
  const byId = new Map(modules.map(m => [m.id, m]));
  const listeners = new Set();

  const normalize = raw => {
    const out = { version: 1, modules: {} };
    for (const mod of modules) {
      const entry = raw?.modules?.[mod.id] || {};
      out.modules[mod.id] = {
        enabled: typeof entry.enabled === 'boolean' ? entry.enabled : mod.defaultEnabled,
        options: coerceOptions(mod, entry.options)
      };
    }
    return out;
  };

  let current = normalize(readJson(path, {}));

  return {
    path,
    get: () => current,
    reload() {
      current = normalize(readJson(path, {}));
      return current;
    },
    module(id) {
      return current.modules[id];
    },
    update(id, patch) {
      const mod = byId.get(id);
      if (!mod) throw new Error(`unknown module ${id}`);
      const prev = current.modules[id];
      const next = {
        enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
        options: coerceOptions(mod, { ...prev.options, ...(patch.options || {}) })
      };
      current = { ...current, modules: { ...current.modules, [id]: next } };
      writeJsonAtomic(path, current);
      for (const fn of listeners) fn(current, id);
      return next;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}
