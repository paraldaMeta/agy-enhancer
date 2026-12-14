import { existsSync } from 'node:fs';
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
      const fresh = existsSync(path) ? readJson(path) : {};
      if (!fresh || typeof fresh !== 'object' || Array.isArray(fresh) ||
          ('modules' in fresh && (!fresh.modules || typeof fresh.modules !== 'object' || Array.isArray(fresh.modules)))) {
        throw new Error('Invalid Enhancer settings. Original file preserved.');
      }
      current = normalize(fresh);
      const prev = current.modules[id];
      const next = {
        enabled: typeof patch.enabled === 'boolean' ? patch.enabled : prev.enabled,
        options: coerceOptions(mod, { ...prev.options, ...(patch.options || {}) })
      };
      const modules = { ...current.modules, [id]: next };
      if (next.enabled && patch.enabled === true) {
        for (const other of mod.exclusiveWith || []) {
          if (modules[other]) modules[other] = { ...modules[other], enabled: false };
        }
      }
      const updated = { ...current, modules };
      // Keep fields owned by a newer version and unrelated module preferences.
      const saved = { ...fresh, version: fresh.version ?? updated.version, modules: { ...fresh.modules } };
      for (const [key, entry] of Object.entries(modules)) {
        const old = saved.modules[key];
        saved.modules[key] = { ...old, ...entry, options: { ...old?.options, ...entry.options } };
      }
      writeJsonAtomic(path, saved);
      current = updated;
      for (const fn of listeners) fn(current, id);
      return next;
    },
    onChange(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    }
  };
}
