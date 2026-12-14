import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { writeJsonAtomic } from './atomic-fs.mjs';
import { hostConfigFile, PLUGIN_ID, pluginsDir } from './paths.mjs';

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value);

function snapshot(path) {
  const st = lstatSync(path, { throwIfNoEntry: false });
  if (!st) return { bytes: null, config: {}, mode: 0o600 };
  if (!st.isFile()) throw new Error('Refusing to modify non-regular config.json');
  const bytes = readFileSync(path);
  let config;
  try { config = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '')); }
  catch { throw new Error('Invalid config.json. Original file preserved.'); }
  if (!object(config) || ('plugins' in config && !object(config.plugins)) ||
      (config.plugins && PLUGIN_ID in config.plugins && !object(config.plugins[PLUGIN_ID]))) {
    throw new Error('Unexpected config.json structure. Original file preserved.');
  }
  return { bytes, config, mode: st.mode & 0o777 };
}

export function editConfig(home) {
  const path = hostConfigFile({ home });
  const before = snapshot(path);
  const value = structuredClone(before.config);
  function check() {
    const current = snapshot(path);
    if (!isDeepStrictEqual(current.bytes, before.bytes) || current.mode !== before.mode) {
      throw new Error('config.json changed during installation. Retry once the host is idle.');
    }
  }
  return { value, check, save() {
    check();
    if (!isDeepStrictEqual(value, before.config)) writeJsonAtomic(path, value, { mode: before.mode });
  } };
}

// Stage on the same volume but outside the discovery directory. Keep a
// recoverable old copy until the new tree and the config are committed.
export function changeInstallation({ home, updateConfig = true, prepare, beforeSwap, remove = false }) {
  const target = join(pluginsDir({ home }), PLUGIN_ID);
  const parent = dirname(hostConfigFile({ home }));
  mkdirSync(parent, { recursive: true });
  const lock = join(parent, '.' + PLUGIN_ID + '.install-lock');
  mkdirSync(lock);
  let work, retainBackup = false;
  try {
    const cfg = updateConfig ? editConfig(home) : null;
    const existing = lstatSync(target, { throwIfNoEntry: false });
    if (existing && !existing.isDirectory()) throw new Error('Unexpected plugin target. Check the installation path.');
    if (existing && JSON.parse(readFileSync(join(target, 'plugin.json'), 'utf8').replace(/^\uFEFF/, '')).name !== PLUGIN_ID) {
      throw new Error('Unexpected plugin manifest. Original installation preserved.');
    }
    work = mkdtempSync(join(parent, '.' + PLUGIN_ID + '-'));
    const stage = join(work, 'stage'), old = join(work, 'previous');
    if (!remove) {
      mkdirSync(dirname(target), { recursive: true });
      mkdirSync(stage);
      prepare(stage);
      if (cfg) {
        cfg.value.plugins ??= {};
        cfg.value.plugins[PLUGIN_ID] = { ...cfg.value.plugins[PLUGIN_ID], enabled: true };
      }
    } else if (cfg) {
      if (cfg.value.plugins) delete cfg.value.plugins[PLUGIN_ID];
      if (object(cfg.value.sidecars)) delete cfg.value.sidecars[PLUGIN_ID + '/plus'];
    }
    cfg?.check();
    beforeSwap?.(target);
    if (existing) renameSync(target, old);
    try {
      if (!remove) renameSync(stage, target);
      cfg?.save();
    } catch (err) {
      try {
        if (!remove && !existsSync(stage)) renameSync(target, stage);
        if (existing) renameSync(old, target);
      } catch (rollback) {
        retainBackup = true;
        throw new Error('Rollback incomplete. Files retained at ' + work, { cause: rollback });
      }
      throw err;
    }
    return target;
  } finally {
    try { if (work && !retainBackup) rmSync(work, { recursive: true, force: true }); }
    finally { rmSync(lock, { recursive: true, force: true }); }
  }
}
