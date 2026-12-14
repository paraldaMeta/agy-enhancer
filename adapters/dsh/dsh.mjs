// Portions adapted from hongyanmo/agy-beautify sidecars/beautify_hub/ext_subagent.mjs
// Copyright (c) 2026 Kaora (hongyanmo) — MIT License
//
// DeepSeek Harness (dsh) backend for the Powertools companion subagent adapter protocol v1.
// Only the dsh parts are ported: model discovery, headless overlay, non-interactive run, stream parsing.
import { spawn } from 'node:child_process';
import { accessSync, closeSync, constants as fsConstants, existsSync, openSync, readFileSync, readSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const OFFICIAL_MODELS = Object.freeze([
  { id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', contextWindow: 1_000_000 },
  { id: 'deepseek-v4-pro', name: 'DeepSeek-V4-Pro' }
]);
export const OFFICIAL_PROVIDERS = Object.freeze({
  'deepseek-account': 'DeepSeek account',
  'deepseek-official': 'DeepSeek API key (pay as you go)'
});
export const DEFAULT_TARGET = Object.freeze({ provider: 'deepseek-account', model: 'deepseek-flash' });
const MAX_MODELS = 128;
const FINAL_GRACE_MS = 400;

export function sanitizeIdentifier(raw, fallback = '') {
  const s = String(raw ?? '').trim();
  return /^[a-zA-Z0-9._:/-]{1,96}$/.test(s) && !s.startsWith('-') && !s.includes('::') ? s : fallback;
}

export function sanitizeProvider(raw, fallback = '') {
  const s = String(raw ?? '').trim();
  return /^[a-zA-Z0-9._-]{1,64}$/.test(s) && !s.startsWith('-') ? s : fallback;
}

export function makeModelKey(provider, model) {
  const p = sanitizeProvider(provider);
  const m = sanitizeIdentifier(model);
  return p && m ? `${p}::${m}` : '';
}

export function splitModelKey(key) {
  const raw = String(key ?? '').trim();
  const idx = raw.indexOf('::');
  if (idx <= 0) return { provider: '', model: sanitizeIdentifier(raw) };
  return { provider: sanitizeProvider(raw.slice(0, idx)), model: sanitizeIdentifier(raw.slice(idx + 2)) };
}

export function redactSecrets(text, extra = []) {
  let out = String(text ?? '');
  for (const sec of extra) {
    const clean = String(sec || '').trim();
    if (clean.length >= 6) out = out.split(clean).join('****REDACTED****');
  }
  return out
    .replace(/\bsk-[A-Za-z0-9_-]{12,}\b/g, 'sk-****REDACTED****')
    .replace(/(Bearer\s+)[A-Za-z0-9._-]{16,}/gi, '$1****REDACTED****');
}

export function findInPath(cmd, { envPath = process.env.PATH || '', platform = process.platform } = {}) {
  if (!cmd || !envPath) return '';
  for (const dir of String(envPath).split(platform === 'win32' ? ';' : delimiter)) {
    const cleanDir = dir.trim().replace(/^"|"$/g, '');
    if (!cleanDir) continue;
    const full = join(cleanDir, cmd);
    try {
      accessSync(full, platform === 'win32' ? fsConstants.F_OK : fsConstants.X_OK);
      if (statSync(full).isFile()) return full;
    } catch {}
  }
  return '';
}

export function splitCordisPatchEntries(yamlText) {
  const entries = [];
  let cur = null;
  for (const ln of String(yamlText || '').split(/\r?\n/)) {
    const m = /^- id:\s*([^\s#]+)/.exec(ln);
    if (m) {
      cur = { id: m[1].trim(), lines: [ln] };
      entries.push(cur);
    } else if (cur) {
      cur.lines.push(ln);
    }
  }
  return entries;
}

// Read-only peek at DEFAULT_MODELS inside the installed app.asar (@deepseek-ai/dsh-llm-deepseek).
export function readNativeOfficialModels(appAsarPath = '') {
  const fp = String(appAsarPath || '').trim();
  if (!fp || !existsSync(fp)) return [];
  let fd;
  try {
    fd = openSync(fp, 'r');
    const hdr = Buffer.alloc(16);
    if (readSync(fd, hdr, 0, 16, 0) < 16) return [];
    const jsonLen = hdr.readUInt32LE(12);
    if (!jsonLen || jsonLen > 32 * 1024 * 1024) return [];
    const headerBuf = Buffer.alloc(jsonLen);
    if (readSync(fd, headerBuf, 0, jsonLen, 16) < jsonLen) return [];
    const baseOffset = 8 + hdr.readUInt32LE(4);
    let node = JSON.parse(headerBuf.toString('utf8'));
    for (const seg of ['dsh', 'node_modules', '@deepseek-ai', 'dsh-llm-deepseek', 'lib', 'index.js']) node = node?.files?.[seg];
    if (!node?.size) return [];
    const slice = Buffer.alloc(Math.min(Number(node.size), 12_000));
    readSync(fd, slice, 0, slice.length, baseOffset + Number(node.offset));
    const block = /const\s+DEFAULT_MODELS\s*=\s*\[([\s\S]*?)\];/.exec(slice.toString('utf8'));
    if (!block) return [];
    const parsed = [];
    for (const m of block[1].matchAll(/\{([\s\S]*?)\}/g)) {
      const id = sanitizeIdentifier(/\bid\s*:\s*["']([^"']+)["']/.exec(m[1])?.[1]);
      if (!id || parsed.some(x => x.id === id)) continue;
      const name = /\bname\s*:\s*["']([^"']+)["']/.exec(m[1])?.[1];
      parsed.push({ id, name: (name || id).trim() });
    }
    return parsed;
  } catch {
    return [];
  } finally {
    if (fd !== undefined) try { closeSync(fd); } catch {}
  }
}

// Non-secret model catalog from ~/.dsh/profiles/desktop/cordis.patch.yml plus the official providers.
export function parseModelCatalog(dshHome, { appAsarPath = '' } = {}) {
  const models = [];
  const seen = new Set();
  const desktopDefault = { provider: '', model: '' };
  const push = item => {
    const key = makeModelKey(item.provider, item.id);
    if (!key || seen.has(key)) return null;
    seen.add(key);
    const stored = { ...item, key };
    models.push(stored);
    return stored;
  };

  const patchPath = join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml');
  let text = '';
  try { text = readFileSync(patchPath, 'utf8'); } catch {}
  let topId = '';
  let piProvider = '';
  let piDisplay = '';
  let wbRegion = '';
  let cur = null;
  for (const ln of text.split(/\r?\n/)) {
    const topM = /^- id:\s*([^\s#]+)/.exec(ln);
    if (topM) {
      topId = topM[1].trim();
      piProvider = piDisplay = wbRegion = '';
      cur = null;
      continue;
    }
    if (topId === 'agent-default-model') {
      const pm = /^\s+provider:\s*["']?([^"'\s#]+)["']?/.exec(ln);
      if (pm) desktopDefault.provider = sanitizeProvider(pm[1]);
      const mm = /^\s+model:\s*["']?([^"'\s#]+)["']?/.exec(ln);
      if (mm) desktopDefault.model = sanitizeIdentifier(mm[1]);
      continue;
    }
    if (topId === 'llm-pi-ai') {
      const provM = /^ {6}([A-Za-z0-9_.-]+):\s*$/.exec(ln);
      if (provM) { piProvider = piDisplay = sanitizeProvider(provM[1]); cur = null; continue; }
      const dispM = /^ {8}displayName:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
      if (dispM && piProvider) { piDisplay = dispM[1].trim(); continue; }
      const mId = /^ {10}- id:\s*["']?([^"'\s]+)["']?/.exec(ln);
      if (mId && piProvider) {
        const id = sanitizeIdentifier(mId[1]);
        cur = id ? push({ provider: piProvider, providerLabel: `${piDisplay} (desktop)`, id, name: id, free: /free/i.test(id), creditMultiplier: null, source: 'llm-pi-ai' }) : null;
        continue;
      }
      const mName = cur && /^ {12}name:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
      if (mName) cur.name = mName[1].trim();
      continue;
    }
    if (topId === 'dsh-connect-workbuddy') {
      if (/^ {6}global:\s*$/.test(ln)) { wbRegion = 'workbuddy-global'; cur = null; continue; }
      if (/^ {6}cn:\s*$/.test(ln)) { wbRegion = 'workbuddy'; cur = null; continue; }
      const mId = /^ {10}- id:\s*["']?([^"'\s]+)["']?/.exec(ln);
      if (mId && wbRegion) {
        const id = sanitizeIdentifier(mId[1]);
        cur = id ? push({ provider: wbRegion, providerLabel: wbRegion === 'workbuddy' ? 'WorkBuddy (CN)' : 'WorkBuddy (Global)', id, name: id, free: /free/i.test(id), creditMultiplier: null, source: 'dsh-connect-workbuddy' }) : null;
        continue;
      }
      if (cur) {
        const mName = /^ {12}name:\s*["']?([^"'\r\n]+?)["']?\s*$/.exec(ln);
        if (mName) cur.name = mName[1].trim();
        const cm = /^ {12}creditMultiplier:\s*([0-9.]+)/.exec(ln);
        if (cm && Number.isFinite(Number(cm[1]))) {
          cur.creditMultiplier = Number(cm[1]);
          cur.free = cur.creditMultiplier === 0;
        }
      }
    }
  }

  const official = [];
  for (const spec of [...readNativeOfficialModels(appAsarPath), ...OFFICIAL_MODELS]) {
    if (official.some(x => x.id === spec.id)) continue;
    const preset = OFFICIAL_MODELS.find(x => x.id === spec.id);
    official.push({ id: spec.id, name: spec.name || spec.id, contextWindow: preset?.contextWindow });
  }
  for (const provider of Object.keys(OFFICIAL_PROVIDERS)) {
    for (const spec of official) {
      push({ provider, providerLabel: OFFICIAL_PROVIDERS[provider], id: spec.id, name: spec.name, contextWindow: spec.contextWindow, free: false, creditMultiplier: null, source: 'official', official: true });
    }
  }

  const rank = m => {
    if (m.free && !m.official) return m.provider === 'workbuddy-global' ? 0 : 1;
    if (!m.official && m.source === 'llm-pi-ai') return 2;
    if (!m.official && m.creditMultiplier !== null && m.creditMultiplier <= 0.15) return 3;
    if (!m.official) return 4;
    return (m.provider === 'deepseek-account' ? 8 : 10) + (m.id === 'deepseek-flash' ? 0 : 1);
  };
  models.sort((a, b) => rank(a) - rank(b)
    || (a.creditMultiplier !== null && b.creditMultiplier !== null ? a.creditMultiplier - b.creditMultiplier : 0)
    || a.name.localeCompare(b.name));
  return { models, desktopDefault };
}

export function resolveDesktopBundle(candidatePath, { platform = process.platform } = {}) {
  if (!candidatePath) return null;
  let cur = resolve(String(candidatePath).trim().replace(/^["']|["']$/g, ''));
  if (!existsSync(cur)) return null;
  // <App>.app/Contents/Resources/runtime/cli/bin/dsh sits seven levels below the bundle root.
  for (let i = 0; i < 8; i++) {
    const isWin = platform === 'win32';
    const isMac = platform === 'darwin';
    const resourcesDir = isMac && cur.endsWith('.app') ? join(cur, 'Contents', 'Resources') : join(cur, 'resources');
    const exePath = isWin
      ? join(cur, 'DeepSeek Harness.exe')
      : isMac
        ? join(cur, 'Contents', 'MacOS', 'DeepSeek Harness')
        : [join(cur, 'deepseek-harness'), join(cur, 'DeepSeek Harness')].find(p => existsSync(p)) || '';
    const dshCmdPath = join(resourcesDir, 'runtime', 'cli', 'bin', isWin ? 'dsh.cmd' : 'dsh');
    const appAsarPath = join(resourcesDir, 'app.asar');
    const cliJsPath = join(appAsarPath, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js');
    if (exePath && existsSync(exePath) && existsSync(appAsarPath) && existsSync(dshCmdPath)) {
      return { mode: 'electron-direct', installDir: cur, exePath, appAsarPath, cliJsPath, binPath: dshCmdPath, version: bundleVersion(cur, platform) };
    }
    const parent = dirname(cur);
    if (!parent || parent === cur) break;
    cur = parent;
  }
  return null;
}

// Desktop bundles are searched before PATH: their bundled CLI is the one that supports headless --json runs.
export function candidatePaths({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (platform === 'win32') {
    const localApp = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const progFiles = env.ProgramFiles || 'C:\\Program Files';
    return {
      bundles: [
        join(localApp, 'Programs', 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
        join(localApp, 'Programs', '@deepseek-ai', 'dsh-desktop', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd'),
        join(progFiles, 'DeepSeek Harness', 'resources', 'runtime', 'cli', 'bin', 'dsh.cmd')
      ],
      bins: []
    };
  }
  if (platform === 'darwin') {
    return {
      bundles: ['/Applications/DeepSeek Harness.app', join(home, 'Applications', 'DeepSeek Harness.app')],
      bins: ['/opt/homebrew/bin/dsh', '/usr/local/bin/dsh']
    };
  }
  return {
    bundles: ['/opt/DeepSeek Harness', '/opt/dsh'],
    bins: [join(home, '.local', 'bin', 'dsh'), '/usr/local/bin/dsh', '/usr/bin/dsh']
  };
}

function bundleVersion(dir, platform) {
  try {
    if (platform === 'darwin') {
      const plist = readFileSync(join(dir, 'Contents', 'Info.plist'), 'utf8');
      return (/<key>CFBundleShortVersionString<\/key>\s*<string>([^<]{1,32})<\/string>/.exec(plist)?.[1] || '').trim();
    }
    return readFileSync(join(dir, 'version'), 'utf8').trim().slice(0, 32);
  } catch {
    return '';
  }
}

export function detectDsh({ env = process.env, home = homedir(), platform = process.platform, config = {} } = {}) {
  const dshHome = env.DSH_HOME || join(home, '.dsh');
  const credentialsFile = join(dshHome, '.credentials.yaml');
  const hasCredentialsFile = existsSync(credentialsFile);
  const hasDesktopProfile = existsSync(join(dshHome, 'profiles', 'desktop'));
  let hasStoredApiKey = false;
  if (hasCredentialsFile) {
    try { hasStoredApiKey = /^\s+DEEPSEEK_API_KEY\s*:/m.test(readFileSync(credentialsFile, 'utf8')); } catch {}
  }

  const candidates = [];
  const add = (p, source) => {
    const clean = typeof p === 'string' ? p.trim() : '';
    if (clean && isAbsolute(clean) && !candidates.some(c => c.path === clean)) candidates.push({ path: clean, source });
  };
  // An explicitly configured path is used exclusively, never silently swapped for another install.
  add(env.PTMOD_PLUS_DSH_PATH, 'env');
  add(config.dshPath, 'config');
  if (!candidates.length) {
    const auto = candidatePaths({ platform, env, home });
    for (const p of auto.bundles) add(p, 'desktop');
    for (const name of platform === 'win32' ? ['dsh.cmd', 'dsh.exe'] : ['dsh']) add(findInPath(name, { envPath: env.PATH || env.Path || '', platform }), 'path');
    for (const p of auto.bins) add(p, 'auto');
  }

  let resolved = null;
  let source = 'none';
  for (const cand of candidates) {
    if (!existsSync(cand.path)) continue;
    resolved = resolveDesktopBundle(cand.path, { platform });
    if (!resolved) {
      let isFile = false;
      try { isFile = statSync(cand.path).isFile(); } catch {}
      if (!isFile) continue;
      resolved = { mode: 'cli-binary', binPath: resolve(cand.path), installDir: dirname(resolve(cand.path)), exePath: '', cliJsPath: '', appAsarPath: '', version: '' };
    }
    source = cand.source;
    break;
  }

  return {
    installed: Boolean(resolved),
    source,
    mode: resolved?.mode || 'missing',
    binPath: resolved?.binPath || '',
    exePath: resolved?.exePath || '',
    cliJsPath: resolved?.cliJsPath || '',
    appAsarPath: resolved?.appAsarPath || '',
    version: resolved?.version || '',
    dshHome,
    hasCredentialsFile,
    hasDesktopProfile,
    hasAccountHint: Boolean(hasCredentialsFile && (hasDesktopProfile || resolved?.mode === 'electron-direct')),
    hasApiKey: Boolean(String(env.DEEPSEEK_API_KEY || '').trim()) || hasStoredApiKey
  };
}

export function pickDefaultTarget(catalog, detected) {
  const has = (p, m) => catalog.models.some(x => x.provider === p && x.id === m);
  const d = catalog.desktopDefault;
  if (d.provider && d.model && has(d.provider, d.model)) return { provider: d.provider, model: d.model };
  const free = catalog.models.find(m => m.free && !m.official && m.provider === 'workbuddy-global' && /deepseek/i.test(m.id))
    || catalog.models.find(m => m.free && !m.official);
  if (free) return { provider: free.provider, model: free.id };
  if (!detected.hasAccountHint && detected.hasApiKey) return { provider: 'deepseek-official', model: DEFAULT_TARGET.model };
  return { ...DEFAULT_TARGET };
}

// Accepts '', 'default', 'provider::model' or a bare model id.
export function resolveTarget(requested, catalog, fallback) {
  const raw = typeof requested === 'string' ? requested.trim() : '';
  if (!raw || raw === 'default' || raw === 'auto') return { ...fallback };
  const { provider, model } = splitModelKey(raw);
  if (!model) return null;
  if (provider) {
    const known = catalog.models.some(m => m.provider === provider && m.id === model) || Object.hasOwn(OFFICIAL_PROVIDERS, provider);
    return known ? { provider, model } : null;
  }
  const hit = catalog.models.find(m => m.id === model && !m.official) || catalog.models.find(m => m.id === model);
  return hit ? { provider: hit.provider, model: hit.id } : null;
}

export function buildOverlayYaml({ provider, model, dshHome, platform = process.platform }) {
  const safeModel = sanitizeIdentifier(model, DEFAULT_TARGET.model);
  const effProvider = sanitizeProvider(provider, DEFAULT_TARGET.provider);
  const lines = ['- id: authorization', '  disabled: false', '- id: credentials', '  disabled: false'];
  let desktopEntries = [];
  try { desktopEntries = splitCordisPatchEntries(readFileSync(join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), 'utf8')); } catch {}

  if (effProvider === 'deepseek-account') {
    const deskPlat = platform === 'win32' || platform === 'darwin' ? platform : 'null';
    lines.push('- id: deepseek-account', '  disabled: false', '  config:', `    desktopPlatform: ${deskPlat}`);
  } else if (effProvider === 'workbuddy' || effProvider === 'workbuddy-global') {
    const entry = desktopEntries.find(e => e.id === 'dsh-connect-workbuddy');
    const index = join(dshHome, 'profiles', 'desktop', 'node_modules', 'dsh-connect-workbuddy', 'lib', 'index.js');
    if (entry && existsSync(index)) {
      const url = pathToFileURL(index).href;
      lines.push('- insert:', ...entry.lines.map(ln => '    ' + (/^ {2}name:\s*["']?dsh-connect-workbuddy["']?\s*$/.test(ln) ? `  name: "${url}"` : ln)));
    }
  } else if (effProvider !== 'deepseek-official') {
    const pi = desktopEntries.find(e => e.id === 'llm-pi-ai');
    const escaped = effProvider.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    if (pi && pi.lines.some(ln => new RegExp(`^ {6}${escaped}:\\s*$`).test(ln))) lines.push(...pi.lines);
    if (effProvider === 'qoder' || effProvider === 'dsh-connect-qoder') {
      const entry = desktopEntries.find(e => e.id === 'dsh-connect-qoder');
      const index = join(dshHome, 'profiles', 'desktop', 'node_modules', '@dmh2002', 'dsh-connect-qoder', 'lib', 'index.js');
      if (entry && existsSync(index)) {
        const url = pathToFileURL(index).href;
        lines.push('- insert:', ...entry.lines.map(ln => '    ' + (/^ {2}name:\s*["']?@dmh2002\/dsh-connect-qoder["']?\s*$/.test(ln) ? `  name: "${url}"` : ln)));
      }
    }
  }
  lines.push('- id: agent-default-model', '  config:', `    provider: ${effProvider}`, `    model: ${safeModel}`);
  return lines.join('\n') + '\n';
}

// Powertools permission → dsh --permission-mode. dsh has no exec-only tier, so workspace-exec
// stays at workspace-write; danger-full-access needs both an explicit request and an opt-in.
export function mapPermission(requested, { allowFullAccess = false } = {}) {
  if (requested === 'full-access') {
    if (!allowFullAccess) {
      const err = new Error('full-access is disabled for the DeepSeek Harness adapter. Set "allowFullAccess": true in dsh-adapter.json (or PTMOD_PLUS_DSH_ALLOW_FULL_ACCESS=1) to allow it.');
      err.code = 'full-access-refused';
      throw err;
    }
    return 'danger-full-access';
  }
  if (requested === 'workspace-write' || requested === 'workspace-exec') return 'workspace-write';
  return 'read-only';
}

export function buildProviderEnv(provider, baseEnv = process.env) {
  const env = { ...baseEnv };
  const parts = String(env.NO_PROXY || env.no_proxy || '').split(',').map(s => s.trim()).filter(Boolean);
  for (const host of ['127.0.0.1', 'localhost', '::1']) if (!parts.includes(host)) parts.unshift(host);
  env.NO_PROXY = env.no_proxy = parts.join(',');
  if (provider === 'workbuddy') {
    for (const k of ['HTTP_PROXY', 'HTTPS_PROXY', 'http_proxy', 'https_proxy', 'ALL_PROXY', 'all_proxy', 'NODE_USE_ENV_PROXY']) delete env[k];
  }
  return env;
}

export const DSH_SESSION_RE = /^[a-zA-Z0-9._-]{4,120}$/;

export function buildSpawnSpec({ detected, overlayPath, permissionMode = 'read-only', sessionId = '', env = process.env, platform = process.platform }) {
  const args = ['--profile', 'headless'];
  if (overlayPath) args.push('--patch', overlayPath);
  args.push('--json', '--permission-mode', permissionMode, '--approval-policy', 'never');
  if (sessionId && DSH_SESSION_RE.test(sessionId)) args.push('--session-id', sessionId);
  args.push('-');
  if (detected.mode === 'electron-direct' && detected.exePath && detected.cliJsPath) {
    return { command: detected.exePath, args: ['--expose-internals', detected.cliJsPath, ...args], env: { ...env, ELECTRON_RUN_AS_NODE: '1' } };
  }
  if (platform === 'win32' && /\.(cmd|bat)$/i.test(detected.binPath)) {
    return { command: env.ComSpec || 'cmd.exe', args: ['/d', '/s', '/c', detected.binPath, ...args], env };
  }
  return { command: detected.binPath, args, env };
}

export function parseDshJsonLine(line) {
  const s = String(line || '').trim();
  if (!s || s[0] !== '{') return null;
  try {
    const obj = JSON.parse(s);
    return obj && typeof obj === 'object' && typeof obj.type === 'string' ? obj : null;
  } catch {
    return null;
  }
}

function errorCode(raw) {
  const s = String(raw || '');
  if (/MISSING_CREDENTIAL|AUTH|UNAUTHORI[SZ]ED|401|403/i.test(s)) return 'auth-required';
  if (/UNKNOWN_MODEL/i.test(s)) return 'unknown-model';
  if (/429|rate.?limit|quota/i.test(s)) return 'rate-limited';
  return 'dsh-error';
}

const toolPath = input => {
  if (!input || typeof input !== 'object') return undefined;
  const p = input.path ?? input.file_path ?? input.filePath ?? input.TargetFile ?? input.target_file;
  return typeof p === 'string' && p ? p : undefined;
};

// Translates dsh `--json` events (session/status/thinking/tool_call/tool_result/text/final) into adapter events.
export function createTranslator({ emit, model, secrets = [] }) {
  const usage = { inputTokens: 0, outputTokens: 0, cachedInputTokens: 0, totalTokens: 0 };
  const open = [];
  let toolSeq = 0;
  let text = '';
  let sessionId = '';
  let final = null;
  let error = null;

  const clean = s => redactSecrets(s, secrets);
  const setSession = sid => {
    const s = typeof sid === 'string' ? sid.trim() : '';
    if (s && DSH_SESSION_RE.test(s) && s !== sessionId) {
      sessionId = s;
      return true;
    }
    return false;
  };
  const takeError = reason => {
    if (reason?.kind === 'error') {
      const msg = clean(reason.error?.message || reason.error?.code || 'dsh reported an error');
      error = { code: errorCode(`${reason.error?.code || ''} ${msg}`), message: msg };
    }
  };

  function handle(ev) {
    if (ev.type === 'session') {
      if (setSession(ev.sessionId)) emit({ type: 'phase', phase: 'thinking', sessionId, model });
    } else if (ev.type === 'status') {
      const u = ev.usage;
      if (u && typeof u === 'object') {
        usage.inputTokens += Number(u.inputTokens) || 0;
        usage.outputTokens += Number(u.outputTokens) || 0;
        usage.cachedInputTokens += Number(u.cacheReadTokens ?? u.cachedInputTokens) || 0;
        usage.totalTokens += Number(u.totalTokens) || (Number(u.inputTokens) || 0) + (Number(u.outputTokens) || 0);
        emit({ type: 'usage', ...usage });
      }
      takeError(ev.reason);
    } else if (ev.type === 'thinking') {
      if (typeof ev.text === 'string' && ev.text) emit({ type: 'thinking', text: clean(ev.text) });
    } else if (ev.type === 'tool_call') {
      const id = String(ev.id || ev.callId || ev.toolCallId || `t${++toolSeq}`).slice(0, 64);
      const name = String(ev.tool || ev.name || 'tool').slice(0, 64);
      const path = toolPath(ev.input);
      open.push({ id, name, path });
      emit({ type: 'tool_start', id, name, ...(path ? { path } : {}) });
    } else if (ev.type === 'tool_result') {
      const wanted = ev.id || ev.callId || ev.toolCallId;
      const idx = wanted ? open.findIndex(t => t.id === wanted) : 0;
      const tool = idx >= 0 ? open.splice(idx, 1)[0] : null;
      const status = String(ev.status || 'completed');
      const out = typeof ev.result === 'string' ? ev.result : ev.result == null ? '' : JSON.stringify(ev.result);
      emit({
        type: 'tool_end',
        id: tool?.id || String(wanted || `t${++toolSeq}`).slice(0, 64),
        name: tool?.name || String(ev.tool || 'tool').slice(0, 64),
        ok: !/^(error|failed|failure|denied|rejected|cancel)/i.test(status),
        ...(tool?.path ? { path: tool.path } : {}),
        ...(out ? { output: clean(out).slice(0, 4000) } : {})
      });
    } else if (ev.type === 'text') {
      if (typeof ev.text === 'string' && ev.text) {
        text += ev.text;
        emit({ type: 'delta', text: clean(ev.text) });
      }
    } else if (ev.type === 'final') {
      setSession(ev.sessionId);
      takeError(ev.reason);
      final = { text: typeof ev.text === 'string' && ev.text ? ev.text : text };
      emit({ type: 'phase', phase: 'finishing' });
    }
  }

  return {
    line(raw) {
      const ev = parseDshJsonLine(raw);
      if (ev) handle(ev);
      return ev;
    },
    get final() { return final; },
    get error() { return error; },
    get sessionId() { return sessionId; },
    get text() { return text; },
    usage: () => ({ ...usage })
  };
}

export function probeVersion(detected, { spawnImpl = spawn, timeoutMs = 3000, env = process.env, platform = process.platform } = {}) {
  if (detected.mode === 'electron-direct') return Promise.resolve({ ok: true, version: detected.version });
  const isCmd = platform === 'win32' && /\.(cmd|bat)$/i.test(detected.binPath);
  const [cmd, args] = isCmd ? [env.ComSpec || 'cmd.exe', ['/d', '/s', '/c', detected.binPath, '--version']] : [detected.binPath, ['--version']];
  return new Promise(done => {
    let out = '';
    let child;
    try {
      child = spawnImpl(cmd, args, { shell: false, windowsHide: true, env, stdio: ['ignore', 'pipe', 'ignore'] });
    } catch (err) {
      done({ ok: false, error: err.message });
      return;
    }
    const timer = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} done({ ok: false, error: 'version probe timed out' }); }, timeoutMs);
    child.stdout?.setEncoding('utf8').on('data', d => { out += d; });
    child.once('error', err => { clearTimeout(timer); done({ ok: false, error: err.message }); });
    child.once('close', code => {
      clearTimeout(timer);
      const version = (out.trim().split(/\r?\n/)[0] || '').replace(/^dsh\s*/i, '').slice(0, 40);
      if (code !== 0 || !version) return done({ ok: false, error: 'version probe returned no usable version' });
      done({ ok: true, version });
    });
  });
}

export function probeModels(catalog) {
  return catalog.models.slice(0, MAX_MODELS).map(m => ({
    model: m.key,
    displayName: `${m.name} - ${m.providerLabel}`,
    ...(m.contextWindow ? { contextWindow: m.contextWindow } : {})
  }));
}

export async function probe({ env = process.env, home = homedir(), platform = process.platform, config = {}, spawnImpl = spawn } = {}) {
  const detected = detectDsh({ env, home, platform, config });
  if (!detected.installed) {
    return { available: false, error: 'DeepSeek Harness CLI (dsh) not found. Install DeepSeek Harness or set a valid dshPath in dsh-adapter.json.' };
  }
  const ver = await probeVersion(detected, { spawnImpl, env, platform });
  if (!ver.ok) return { available: false, error: `Cannot run dsh: ${ver.error}` };
  const catalog = parseModelCatalog(detected.dshHome, { appAsarPath: detected.appAsarPath });
  const def = pickDefaultTarget(catalog, detected);
  return {
    available: true,
    version: ver.version,
    defaultModel: makeModelKey(def.provider, def.model),
    defaultEffort: '',
    models: probeModels(catalog)
  };
}

export function killTree(child, platform = process.platform, spawnImpl = spawn) {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  if (platform === 'win32' && child.pid) {
    try { spawnImpl('taskkill', ['/PID', String(child.pid), '/T', '/F'], { shell: false, windowsHide: true, stdio: 'ignore' }); return; } catch {}
  }
  try { child.kill('SIGTERM'); } catch {}
  const t = setTimeout(() => { try { child.kill('SIGKILL'); } catch {} }, 1500);
  t.unref?.();
}

export { FINAL_GRACE_MS };
