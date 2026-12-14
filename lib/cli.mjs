// Reversible install of the agy CLI statusLine. Ownership check, recovery record,
// concurrent-edit guard and the Windows encoded-PowerShell invocation are adapted from
// wycocoyu/agy-context-dashboard cli/lifecycle.py (MIT, Copyright (c) 2026 AG Pulse contributors).
// Unlike upstream, nothing is copied into ~/.gemini/antigravity-cli: the only write there is
// the `statusLine` key of settings.json. The backup lives in this module's dataDir.
import { existsSync, lstatSync, readFileSync, rmSync, statSync } from 'node:fs';
import { basename, delimiter, isAbsolute, join } from 'node:path';
import { writeJsonAtomic } from './atomic-fs.mjs';

export const NAME = 'ptmod-plus-cli-statusline';
const SCHEMA = 1;
const BACKUP = 'statusline-backup.json';

export const cliPaths = home => {
  const base = join(home, '.gemini', 'antigravity-cli');
  return { base, settings: join(base, 'settings.json') };
};

const fail = (message, status = 500, extra = {}) => Object.assign(new Error(message), { status, ...extra });

function readObject(file) {
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info) return { value: {}, bytes: null };
  if (info.isSymbolicLink() || !info.isFile()) throw fail(`${file} is not a regular file; refusing to touch it`, 409, { code: 'unsafe-path' });
  const bytes = readFileSync(file);
  let value;
  try { value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '') || '{}'); } catch { throw fail(`${file} is not valid JSON; refusing to rewrite it`, 409, { code: 'invalid-json' }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(`${file} must contain a JSON object`, 409, { code: 'invalid-json' });
  return { value, bytes };
}

function writeObject(file, value) {
  const stat = lstatSync(file, { throwIfNoEntry: false });
  if (stat && !stat.isFile()) throw fail('CLI path is not a regular file', 409);
  writeJsonAtomic(file, value, { mode: stat ? stat.mode & 0o777 : 0o600 });
}

const sameBytes = (a, b) => (a === null || b === null ? a === b : Buffer.compare(a, b) === 0);

export function buildCommand(node, script, flags = [], platform = process.platform) {
  const values = [String(node), String(script)];
  if (platform === 'win32') {
    if (values.some(v => /[\r\n\0]/.test(v))) throw fail('Node or script path contains control characters', 400);
    // agy runs statusLine through cmd.exe; a quote-free encoded PowerShell call avoids
    // its quote escaping and %/! expansion. Paths stay literal PowerShell strings.
    const literal = v => `'${v.replace(/'/g, "''")}'`;
    let invocation = ` & ${values.map(literal).join(' ')}`;
    if (flags.length) invocation += ` ${flags.join(' ')}`;
    const script2 = '[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false); '
      + '[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false);'
      + `${invocation}; exit $LASTEXITCODE`;
    return `powershell.exe -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(script2, 'utf16le').toString('base64')}`;
  }
  const quote = v => (/^[A-Za-z0-9_\/.,:=@%+-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`);
  return [...values.map(quote), ...flags].join(' ');
}

export function flagsFor(options = {}) {
  const flags = [];
  if (['zh-CN', 'zh-TW', 'en'].includes(options.language)) flags.push('--language', options.language);
  if (options.details) flags.push('--details');
  if (options.hideClaude) flags.push('--hide-claude');
  if (options.showQuota === false) flags.push('--no-quota');
  if (options.showModel) flags.push('--show-model');
  if (options.resetTime === 'exact') flags.push('--reset-time', 'exact');
  return flags;
}

/**
 * @param {object} o
 * @param {string} o.home       user home (tests pass a temp dir)
 * @param {string} o.dataDir    module data dir holding the backup
 * @param {string} o.script     absolute path of statusline.mjs
 * @param {() => string} o.resolveNode  absolute node executable
 */
export function createLifecycle({ home, dataDir, script, resolveNode, platform = process.platform, name = NAME, flagsFor: flagFn = flagsFor }) {
  const { base, settings } = cliPaths(home);
  const backupFile = join(dataDir, BACKUP);
  let queue = Promise.resolve();
  const serial = fn => {
    const run = queue.then(fn, fn);
    queue = run.catch(() => {});
    return run;
  };

  const readBackup = () => {
    try {
      const v = JSON.parse(readFileSync(backupFile, 'utf8'));
      return v?.name === name && v.schema === SCHEMA && Array.isArray(v.commands)
        && v.commands.every(cmd => typeof cmd === 'string') && typeof v.previousPresent === 'boolean'
        && (!v.previousPresent || Object.hasOwn(v, 'previous')) ? v : null;
    } catch { return null; }
  };

  function isOurCommand(cmd) {
    // Fallback for a lost backup. Match a complete generated invocation only.
    try {
      const prefix = buildCommand(resolveNode(), script, [], platform);
      if (cmd === prefix) return true;
      if (platform === 'win32') {
        if (!cmd.startsWith('powershell.exe -NoProfile -NonInteractive -EncodedCommand ')) return false;
        const decode = c => Buffer.from(c.split('-EncodedCommand ')[1], 'base64').toString('utf16le');
        const suffix = '; exit $LASTEXITCODE';
        const decoded = decode(cmd);
        if (!decoded.endsWith(suffix) || !/^[A-Za-z0-9+/=]+$/.test(cmd.split('-EncodedCommand ')[1])) return false;
        cmd = decoded.slice(0, -suffix.length);
        const start = decode(prefix).slice(0, -suffix.length);
        if (!cmd.startsWith(start)) return false;
        cmd = cmd.slice(start.length);
      } else {
        if (!cmd.startsWith(prefix)) return false;
        cmd = cmd.slice(prefix.length);
      }
      return /^(?: --(?:language (?:zh-CN|zh-TW|en)|details|hide-claude|no-quota|show-model|reset-time exact))+$/.test(cmd);
    } catch { return false; }
  }

  const owns = (current, state) => Boolean(current && typeof current === 'object' && current.type === 'command' && typeof current.command === 'string'
    && (state ? state.commands.includes(current.command) : isOurCommand(current.command)));

  const describe = current => {
    if (current === undefined) return null;
    if (!current || typeof current !== 'object') return { type: typeof current };
    return { type: typeof current.type === 'string' ? current.type : null, command: typeof current.command === 'string' ? current.command.slice(0, 300) : null, enabled: current.enabled !== false };
  };

  const commandFor = (options, node) => buildCommand(node || resolveNode(), script, flagFn(options), platform);

  function status(options = {}) {
    let current;
    let readError = null;
    try { current = readObject(settings).value.statusLine; } catch (err) { readError = err.message; }
    const state = readBackup();
    const owned = owns(current, state);
    let expected = null;
    try { expected = commandFor(options, state?.node); } catch {}
    return {
      cliDetected: existsSync(base),
      settingsPath: settings,
      installed: owned,
      enabled: owned && current.enabled !== false,
      stale: owned && expected !== null && current.command !== expected,
      foreign: !owned && current !== undefined && current !== null ? describe(current) : null,
      backup: state ? { previousPresent: state.previousPresent, installedAt: state.installedAt || null } : null,
      command: owned ? current.command : null,
      expectedCommand: expected,
      error: readError
    };
  }

  const install = ({ force = false, options = {}, node = null } = {}) => serial(() => {
    const { value: config, bytes: before } = readObject(settings);
    const current = config.statusLine;
    let state = readBackup();
    if (existsSync(backupFile) && !state) throw fail("Invalid status line backup", 409);
    const owned = owns(current, state);
    const chosenNode = node || (owned ? state?.node : null) || null;
    const command = commandFor(options, chosenNode);
    const present = Object.hasOwn(config, 'statusLine') && current !== undefined && current !== null;
    if (!owned && present && force !== true) {
      throw fail('Another statusLine is configured; pass force to replace it (it will be backed up)', 409, { code: 'foreign', foreign: describe(current) });
    }
    if (!owned) state = { name, schema: SCHEMA, previousPresent: Object.hasOwn(config, 'statusLine'), previous: current ?? null, commands: [] };
    else if (!state) state = { name, schema: SCHEMA, previousPresent: false, previous: null, commands: [] };
    state.commands = [...new Set([...(owned ? [current.command] : []), ...state.commands, command])].slice(-8);
    state.command = command;
    if (chosenNode) state.node = chosenNode;
    else delete state.node;
    state.installedAt ||= new Date().toISOString();
    // Recovery record first, so a crash between the two writes can still be undone.
    writeObject(backupFile, state);
    const { bytes: now } = readObject(settings);
    if (!sameBytes(before, now)) throw fail('CLI settings changed during install; retry', 409, { code: 'concurrent-edit' });
    config.statusLine = { ...(owned ? current : {}), type: 'command', command, enabled: true };
    writeObject(settings, config);
    return { ...status(options), changed: !owned || current.command !== command || current.enabled === false, replacedForeign: !owned && present };
  });

  function restore() {
    if (existsSync(backupFile) && !readBackup()) {
      throw fail('Cannot read status line backup. Refusing to remove it.', 409);
    }
    const state = readBackup();
    const { value: config, bytes: before } = readObject(settings);
    const current = config.statusLine;
    const owned = owns(current, state);
    if (!owned && !state) return { removed: false, reason: 'not-installed', ...status() };
    let restored = false;
    if (owned) {
      if (state?.previousPresent) config.statusLine = state.previous;
      else delete config.statusLine;
      const { bytes: now } = readObject(settings);
      if (!sameBytes(before, now)) throw fail('CLI settings changed during uninstall; retry', 409, { code: 'concurrent-edit' });
      writeObject(settings, config);
      restored = Boolean(state?.previousPresent);
    }
    rmSync(backupFile, { force: true });
    // A statusLine the user configured after our install is preserved untouched.
    return { removed: owned, restored, preservedForeign: !owned, ...status() };
  }
  const uninstall = () => serial(restore);

  /** Keep an installed command in sync with option changes; never touches a foreign statusLine. */
  const sync = async (options = {}) => {
    const st = status(options);
    if (!st.installed || !st.stale) return { synced: false };
    await install({ options });
    return { synced: true };
  };

  return { status, install, uninstall, restore, sync, paths: { base, settings, backup: backupFile } };
}

const isFile = p => { try { return statSync(p).isFile(); } catch { return false; } };

export function findNode({ execPath = process.execPath, env = process.env, platform = process.platform } = {}) {
  if (/^node(?:\.exe)?$/i.test(basename(execPath)) && isFile(execPath)) return execPath;
  const names = platform === 'win32' ? ['node.exe'] : ['node'];
  for (const dir of String(env.PATH || env.Path || '').split(delimiter)) {
    if (!dir || !isAbsolute(dir)) continue;
    for (const name of names) if (isFile(join(dir, name))) return join(dir, name);
  }
  throw Object.assign(new Error('Node.js 22.13+ not found on PATH; pass an absolute node path'), { status: 400 });
}

export const nodeOverride = raw => {
  if (raw === undefined || raw === null || raw === '') return null;
  if (typeof raw !== 'string' || !isAbsolute(raw) || !isFile(raw)) throw Object.assign(new Error('node must be an absolute path to an existing executable'), { status: 400 });
  return raw;
};

// Both variants write the same CLI setting. Unwind any layered 0.1 backups
// before deleting the command files. Never replace a newer foreign command.
export function restoreCli({ home, dir, target, only }) {
  const entries = [
    ['cli-statusline', 'modules/cli-statusline/statusline.mjs', NAME],
    ['cli-hud', 'vendors/agy-hud/dist/agy-hud.js', 'ptmod-plus-cli-hud']
  ].filter(([id]) => !only || only === id).map(([id, script, name]) => createLifecycle({
    home, dataDir: join(dir, 'modules', id, ...(id === 'cli-hud' ? [id] : [])),
    script: join(target, script), name, resolveNode: findNode
  }));
  if (!entries.some(lc => existsSync(lc.paths.backup)) && !existsSync(cliPaths(home).settings)) return;
  for (let i = 0; i < entries.length; i++) {
    const current = entries.find(lc => lc.status().installed);
    if (!current) break;
    current.restore();
  }
  for (const lc of entries) {
    const status = lc.status();
    if (status.installed || (existsSync(lc.paths.backup) && (!status.backup || status.error))) {
      throw fail('CLI recovery could not be verified. Keeping the installation and backup.', 409);
    }
  }
}
