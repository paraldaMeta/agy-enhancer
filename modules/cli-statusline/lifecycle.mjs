// Reversible install of the agy CLI statusLine. Ownership check, recovery record,
// concurrent-edit guard and the Windows encoded-PowerShell invocation are adapted from
// wycocoyu/agy-context-dashboard cli/lifecycle.py (MIT, Copyright (c) 2026 AG Pulse contributors).
// Unlike upstream, nothing is copied into ~/.gemini/antigravity-cli: the only write there is
// the `statusLine` key of settings.json. The backup lives in this module's dataDir.
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

export const NAME = 'ptmod-plus-cli-statusline';
const SCHEMA = 1;
const BACKUP = 'statusline-backup.json';

export const cliPaths = home => {
  const base = join(home, '.gemini', 'antigravity-cli');
  return { base, settings: join(base, 'settings.json') };
};

const fail = (message, status = 500, extra = {}) => Object.assign(new Error(message), { status, ...extra });

function readObject(file) {
  if (!existsSync(file)) return { value: {}, bytes: null };
  const info = lstatSync(file);
  if (info.isSymbolicLink() || !info.isFile()) throw fail(`${file} is not a regular file; refusing to touch it`, 409, { code: 'unsafe-path' });
  const bytes = readFileSync(file);
  let value;
  try { value = JSON.parse(bytes.toString('utf8').replace(/^\uFEFF/, '') || '{}'); } catch { throw fail(`${file} is not valid JSON; refusing to rewrite it`, 409, { code: 'invalid-json' }); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw fail(`${file} must contain a JSON object`, 409, { code: 'invalid-json' });
  return { value, bytes };
}

function writeObject(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  let mode = 0o600;
  try { mode = statSync(file).mode & 0o777; } catch {}
  const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode });
    renameSync(tmp, file);
  } finally {
    rmSync(tmp, { force: true });
  }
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
      return v?.name === name && v.schema === SCHEMA ? v : null;
    } catch { return null; }
  };

  const isOurCommand = cmd => typeof cmd === 'string' && (cmd.includes(script) || /-EncodedCommand /.test(cmd) && (() => {
    try { return Buffer.from(cmd.split('-EncodedCommand ')[1].trim(), 'base64').toString('utf16le').includes(script); } catch { return false; }
  })());

  const owns = (current, state) => Boolean(current && typeof current === 'object' && current.type === 'command' && typeof current.command === 'string'
    && ((state?.commands || []).includes(current.command) || isOurCommand(current.command)));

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

  const uninstall = () => serial(() => {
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
  });

  /** Keep an installed command in sync with option changes; never touches a foreign statusLine. */
  const sync = async (options = {}) => {
    const st = status(options);
    if (!st.installed || !st.stale) return { synced: false };
    await install({ options });
    return { synced: true };
  };

  return { status, install, uninstall, sync, paths: { base, settings, backup: backupFile } };
}
