import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './atomic-fs.mjs';
import { hostConfigFile, hostMcpFile, PLUGIN_ID, pluginsDir, POWERTOOLS_ID } from './paths.mjs';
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

const isRecord = v => !!v && typeof v === 'object' && !Array.isArray(v);
const isOn = flag => flag != null && flag !== false && flag.enabled !== false && flag.disabled !== true;

export function listInstalledPlugins({ home, config = readJson(hostConfigFile({ home }), {}) || {} } = {}) {
  const dir = pluginsDir({ home });
  const flags = config.plugins || {};
  if (!existsSync(dir)) return [];
  const plugins = [];
  for (const name of readdirSync(dir)) {
    if (name.startsWith('.') || name.includes('.staging-')) continue;
    const manifest = readJson(join(dir, name, 'plugin.json'));
    if (!manifest || typeof manifest !== 'object') continue;
    const id = (typeof manifest.name === 'string' && manifest.name.trim()) || name;
    // Marketplace entries may omit enabled. Resolve both the directory and manifest id.
    const flag = flags[id] ?? flags[name];
    const configured = flag != null;
    const enabled = isOn(flag);
    plugins.push({ id, name, enabled, configured });
  }
  return plugins;
}

// Keep command lines, environment variables and arbitrary server names out of diagnostics.
function addProviders(active, manifest) {
  for (const [name, spec] of Object.entries(manifest?.mcpServers || {})) {
    if (!isRecord(spec) || !isOn(spec)) continue;
    const args = Array.isArray(spec.args) ? spec.args : [];
    const paths = [spec.command, ...args].filter(v => typeof v === 'string');
    if (/^(agy-fast|fast)$/i.test(name) || paths.some(v => /(?:^|[\\/])agy-fast(?:[\\/]|$)/i.test(v))) active.add('agy-fast');
    if (/^(agy-dart|dart-context)$/i.test(name) || paths.some(v => /(?:^|[\\/])agy-dart(?:[\\/]|$)/i.test(v))) active.add('agy-dart');
  }
}

function parseKey(raw) {
  const aliases = { command: 'meta', cmd: 'meta', control: 'ctrl', option: 'alt', esc: 'escape' };
  return String(raw || '').toLowerCase().trim().split(/\s+/).join(' ').replace(/\s*\+\s*/g, '+')
    .split(' ').map(chord => chord.split('+').map(k => Object.hasOwn(aliases, k) ? aliases[k] : k).sort().join('+')).join(' ');
}

export function diagnose({ modules, settings, home, env } = {}) {
  const path = hostConfigFile({ home });
  const config = existsSync(path) ? readJson(path) : {};
  const invalid = !isRecord(config) || ('plugins' in config && !isRecord(config.plugins));
  const plugins = listInstalledPlugins({ home, config: invalid ? {} : config });
  const pt = readPowertoolsState({ home, env });
  const active = new Set();
  for (const p of plugins) {
    if (!p.enabled || p.id === PLUGIN_ID || p.name === PLUGIN_ID) continue;
    active.add(p.id);
    active.add(p.name);
    addProviders(active, readJson(join(pluginsDir({ home }), p.name, 'mcp_config.json')));
  }
  addProviders(active, readJson(hostMcpFile({ home })));
  addProviders(active, config);
  const selfDisabled = !invalid && Object.hasOwn(config.plugins || {}, PLUGIN_ID) && !isOn(config.plugins[PLUGIN_ID]);
  const findings = [];

  if (!pt.installed) {
    findings.push({ level: 'warn', code: 'powertools-missing', message: 'Agy Powertools is not installed; Plus runs alone and the CDP layer stays idle until a debug port exists.' });
  }

  for (const [id, repo] of Object.entries(KNOWN_OVERLAPPING_PLUGINS)) {
    if (active.has(id)) {
      findings.push({ level: 'high', code: 'overlapping-plugin', plugin: id, repo, message: `${id} (${repo}) may overlap with Enhancer. Matching modules will stay suspended.` });
    }
  }

  const blocked = {};
  const ptHotkeys = new Set(
    Object.keys(pt.settings || {}).filter(k => pt.enabled && /hotkey|shortcut/i.test(k)).map(k => pt.settings[k]).filter(v => typeof v === 'string' && v).map(parseKey)
  );

  const claimedKeys = new Map();
  for (const mod of modules) {
    const reasons = [];
    if (invalid) reasons.push({ code: 'config', key: 'config.json' });
    if (selfDisabled) reasons.push({ code: 'plugin', plugin: PLUGIN_ID });
    for (const other of mod.exclusiveWith || []) {
      if (settings?.modules?.[other]?.enabled && settings?.modules?.[mod.id]?.enabled) {
        reasons.push({ code: 'module', module: other });
      }
    }
    for (const pid of mod.conflictsWith) {
      if (active.has(pid)) reasons.push({ code: 'plugin', plugin: pid });
    }
    for (const key of mod.powertoolsKeys) {
      if (key === 'autoCompactThreshold' && pt.settings.autoCompact === false) continue;
      if (pt.enabled && pt.settingKeys.has(key) && pt.settings[key] !== false && pt.settings[key] != null) reasons.push({ code: 'powertools-native', key });
    }
    for (const k of mod.keys) {
      if (ptHotkeys.has(parseKey(k))) reasons.push({ code: 'hotkey', key: k });
      else if (claimedKeys.has(parseKey(k))) reasons.push({ code: 'module', key: k, module: claimedKeys.get(parseKey(k)) });
    }
    if (mod.platforms && !mod.platforms.includes(process.platform)) reasons.push({ code: 'platform', platform: process.platform });
    if (!reasons.length && settings?.modules?.[mod.id]?.enabled) {
      for (const k of mod.keys) claimedKeys.set(parseKey(k), mod.id);
    }
    if (reasons.length) {
      blocked[mod.id] = reasons;
      if (settings?.modules?.[mod.id]?.enabled) {
        findings.push({ level: 'medium', code: 'module-blocked', module: mod.id, reasons, message: `Module ${mod.id} is enabled but suspended: ${reasons.map(r => r.plugin || r.module || r.key || r.platform).join(', ')}` });
      }
    }
  }

  return {
    plugins: plugins.filter(p => p.id !== PLUGIN_ID),
    powertools: { hotkeys: [...ptHotkeys].sort(), installed: pt.installed, version: pt.version, enabled: pt.enabled, language: pt.language, id: POWERTOOLS_ID },
    findings,
    blocked
  };
}

export function effectiveEnabled(mod, settings, diagnosis) {
  return Boolean(settings?.modules?.[mod.id]?.enabled) && !diagnosis?.blocked?.[mod.id];
}
