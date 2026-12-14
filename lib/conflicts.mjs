import { existsSync, lstatSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './atomic-fs.mjs';
import { hostConfigFile, PLUGIN_ID, pluginsDir, POWERTOOLS_ID } from './paths.mjs';
import { readPowertoolsState } from './powertools.mjs';

// Other all-in-one enhancers that re-implement Powertools features. Running any of
// them next to Powertools is itself the conflict, independent of our modules.
export const KNOWN_OVERLAPPING_PLUGINS = Object.freeze({
  'agy-beautify': 'hongyanmo/agy-beautify',
  'agy-claude-style': '0DNANCY/agy-claude-style',
  'antigravity-pulse': 'wycocoyu/agy-context-dashboard',
  'agy-theme-pure': 'imhanjie/agy-theme-pure',
  'context-monitor': 'FableFatale/antigravity-context-monitor',
  'agy-ui-toolkit': 'ONEGAYI/agy-ui-toolkit',
  'agy-compact-retitle': 'lyufeng000/Antigravity-Mods',
  'agy-fast': 'INK-Q/agy-fast',
  'agy-dart': 'zou172866/Antigravity-agy-dart',
  'agy-hud': 'franksde/agy-hud',
  tokless: 'daoif/tokless'
});

export function listInstalledPlugins({ home } = {}) {
  const dir = pluginsDir({ home });
  const config = readJson(hostConfigFile({ home }), {}) || {};
  const flags = config.plugins || {};
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => !name.startsWith('.'))
    .filter(name => {
      const p = join(dir, name);
      return !lstatSync(p).isSymbolicLink() && lstatSync(p).isDirectory() && existsSync(join(p, 'plugin.json'));
    })
    .map(name => ({
      id: name,
      // Marketplace installs omit "enabled" until toggled; only an explicit true counts as active.
      enabled: flags[name]?.enabled === true,
      configured: Boolean(flags[name])
    }));
}

function parseKey(raw) {
  return String(raw || '').toLowerCase().replace(/\s+/g, '').split('+').sort().join('+');
}

export function diagnose({ modules, settings, home, env } = {}) {
  const plugins = listInstalledPlugins({ home });
  const pt = readPowertoolsState({ home, env });
  const active = new Map(plugins.map(p => [p.id, p]));
  const findings = [];

  if (!pt.installed) {
    findings.push({ level: 'warn', code: 'powertools-missing', message: 'Agy Powertools is not installed; Plus runs alone and the CDP layer stays idle until a debug port exists.' });
  }

  for (const [id, repo] of Object.entries(KNOWN_OVERLAPPING_PLUGINS)) {
    const p = active.get(id);
    if (p?.enabled) {
      findings.push({ level: 'high', code: 'overlapping-plugin', plugin: id, repo, message: `${id} (${repo}) re-implements Powertools features and fights it on the same DOM. Disable it.` });
    }
  }

  const blocked = {};
  const ptHotkeys = new Set(
    ['betaPromptEnhanceHotkey'].map(k => pt.settings?.[k]).filter(v => typeof v === 'string' && v).map(parseKey)
  );

  for (const mod of modules) {
    const reasons = [];
    for (const pid of mod.conflictsWith) {
      if (active.get(pid)?.enabled) reasons.push({ code: 'plugin', plugin: pid });
    }
    for (const key of mod.powertoolsKeys) {
      if (pt.settingKeys.has(key)) reasons.push({ code: 'powertools-native', key });
    }
    for (const k of mod.keys) {
      if (ptHotkeys.has(parseKey(k))) reasons.push({ code: 'hotkey', key: k });
    }
    if (mod.platforms && !mod.platforms.includes(process.platform)) reasons.push({ code: 'platform', platform: process.platform });
    if (reasons.length) {
      blocked[mod.id] = reasons;
      if (settings?.modules?.[mod.id]?.enabled) {
        findings.push({ level: 'medium', code: 'module-blocked', module: mod.id, reasons, message: `Module ${mod.id} is enabled but suspended: ${reasons.map(r => r.plugin || r.key || r.platform).join(', ')}` });
      }
    }
  }

  return {
    plugins: plugins.filter(p => p.id !== PLUGIN_ID),
    powertools: { installed: pt.installed, version: pt.version, enabled: pt.enabled, language: pt.language, id: POWERTOOLS_ID },
    findings,
    blocked
  };
}

export function effectiveEnabled(mod, settings, diagnosis) {
  return Boolean(settings?.modules?.[mod.id]?.enabled) && !diagnosis?.blocked?.[mod.id];
}
