import { existsSync, lstatSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pluginRoot } from './paths.mjs';

export const MODULE_ID_RE = /^[a-z][a-z0-9-]{1,31}$/;
export const SURFACES = Object.freeze(['page', 'hook', 'api', 'mcp', 'panel']);
export const HOOK_EVENTS = Object.freeze(['PreInvocation', 'PostInvocation', 'PreToolUse', 'PostToolUse', 'Stop']);
const OPTION_TYPES = new Set(['boolean', 'number', 'string', 'enum', 'string[]']);

function fail(id, msg) {
  throw new Error(`module ${id}: ${msg}`);
}

function validateOptions(id, options) {
  if (options === undefined) return {};
  if (!options || typeof options !== 'object' || Array.isArray(options)) fail(id, 'options must be an object');
  for (const [key, spec] of Object.entries(options)) {
    if (!/^[a-zA-Z][a-zA-Z0-9]{0,47}$/.test(key)) fail(id, `bad option key ${key}`);
    if (!OPTION_TYPES.has(spec?.type)) fail(id, `option ${key} has bad type`);
    if (spec.type === 'enum' && (!Array.isArray(spec.values) || !spec.values.includes(spec.default))) {
      fail(id, `enum option ${key} needs values containing default`);
    }
    if (!('default' in spec)) fail(id, `option ${key} needs default`);
  }
  return options;
}

export function validateManifest(raw, dirName) {
  const id = raw?.id;
  if (!MODULE_ID_RE.test(id || '')) fail(dirName, 'invalid id');
  if (id !== dirName) fail(id, `id must equal directory name (${dirName})`);
  if (![1, 2, 3].includes(raw.wave)) fail(id, 'wave must be 1, 2 or 3');
  if (!raw.name?.['zh-CN'] || !raw.name?.en) fail(id, 'name needs zh-CN and en');
  const surfaces = raw.surfaces || {};
  for (const key of Object.keys(surfaces)) {
    if (!SURFACES.includes(key)) fail(id, `unknown surface ${key}`);
    if (typeof surfaces[key] !== 'string' || surfaces[key].includes('..') || surfaces[key].startsWith('/')) {
      fail(id, `surface ${key} must be a relative file`);
    }
  }
  const hookEvents = raw.hookEvents || [];
  if (hookEvents.length && !surfaces.hook) fail(id, 'hookEvents requires a hook surface');
  for (const ev of hookEvents) if (!HOOK_EVENTS.includes(ev)) fail(id, `unknown hook event ${ev}`);
  if (!Array.isArray(raw.source) || raw.source.length === 0) fail(id, 'source attribution required');
  for (const src of raw.source) {
    if (!/^https:\/\/github\.com\/[^/]+\/[^/]+$/.test(src.repo || '')) fail(id, 'source.repo must be a GitHub repo URL');
    if (!['MIT', '0BSD', 'clean-room'].includes(src.license)) fail(id, `source license ${src.license} not allowed`);
  }
  return {
    id,
    wave: raw.wave,
    name: raw.name,
    summary: raw.summary || raw.name,
    source: raw.source,
    surfaces,
    hookEvents,
    keys: Array.isArray(raw.keys) ? raw.keys : [],
    exclusiveWith: Array.isArray(raw.exclusiveWith) ? raw.exclusiveWith : [],
    conflictsWith: Array.isArray(raw.conflictsWith) ? raw.conflictsWith : [],
    powertoolsKeys: Array.isArray(raw.powertoolsKeys) ? raw.powertoolsKeys : [],
    platforms: Array.isArray(raw.platforms) ? raw.platforms : null,
    defaultEnabled: raw.defaultEnabled === true,
    options: validateOptions(id, raw.options)
  };
}

export function loadModules({ root = pluginRoot() } = {}) {
  const dir = join(root, 'modules');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const name of readdirSync(dir).sort()) {
    const modDir = join(dir, name);
    if (name.startsWith('.') || lstatSync(modDir).isSymbolicLink() || !lstatSync(modDir).isDirectory()) continue;
    const manifestPath = join(modDir, 'module.json');
    if (!existsSync(manifestPath)) continue;
    const manifest = validateManifest(JSON.parse(readFileSync(manifestPath, 'utf8')), name);
    for (const file of Object.values(manifest.surfaces)) {
      if (!existsSync(join(modDir, file))) fail(manifest.id, `missing surface file ${file}`);
    }
    out.push({ ...manifest, dir: modDir });
  }
  return out;
}

export function defaultOptions(mod) {
  return Object.fromEntries(Object.entries(mod.options).map(([k, spec]) => [k, spec.default]));
}

export function coerceOptions(mod, raw = {}) {
  const out = defaultOptions(mod);
  for (const [key, spec] of Object.entries(mod.options)) {
    if (!(key in (raw || {}))) continue;
    const v = raw[key];
    if (spec.type === 'boolean' && typeof v === 'boolean') out[key] = v;
    else if (spec.type === 'number' && Number.isFinite(v)) {
      out[key] = Math.min(spec.max ?? Infinity, Math.max(spec.min ?? -Infinity, v));
    } else if (spec.type === 'string' && typeof v === 'string') out[key] = v.slice(0, spec.maxLength || 4096);
    else if (spec.type === 'enum' && spec.values.includes(v)) out[key] = v;
    else if (spec.type === 'string[]' && Array.isArray(v)) out[key] = v.filter(s => typeof s === 'string').slice(0, 500);
  }
  return out;
}
