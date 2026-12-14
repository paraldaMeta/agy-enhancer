import { homedir } from 'node:os';
import { dirname, join, posix, resolve, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PLUGIN_ID = 'agy-powertools-mods-plus';
export const POWERTOOLS_ID = 'agy-powertools';

export const pluginRoot = () => resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function geminiRoot({ home = homedir() } = {}) {
  return join(home, '.gemini');
}

export function appDataDir({ env = process.env, home = homedir() } = {}) {
  return env.ANTIGRAVITY_APP_DATA_DIR || join(geminiRoot({ home }), 'antigravity');
}

export function dataDir({ env = process.env, home = homedir() } = {}) {
  return env.PTMOD_PLUS_DATA_DIR || join(appDataDir({ env, home }), 'plugin_data', PLUGIN_ID);
}

export function pluginsDir({ home = homedir() } = {}) {
  return join(geminiRoot({ home }), 'config', 'plugins');
}

export function hostConfigFile({ home = homedir() } = {}) {
  return join(geminiRoot({ home }), 'config', 'config.json');
}

export function hostMcpFile({ home = homedir() } = {}) {
  return join(geminiRoot({ home }), 'config', 'mcp_config.json');
}

export function powertoolsDataDir({ env = process.env, home = homedir() } = {}) {
  return join(appDataDir({ env, home }), 'plugin_data', POWERTOOLS_ID);
}

export function brainDir({ env = process.env, home = homedir() } = {}) {
  return join(appDataDir({ env, home }), 'brain');
}

export function antigravityUserDataDir({ platform = process.platform, env = process.env, home = homedir() } = {}) {
  if (env.ANTIGRAVITY_USER_DATA_DIR) return env.ANTIGRAVITY_USER_DATA_DIR;
  if (platform === 'win32') return win32.join(env.APPDATA || win32.join(home, 'AppData', 'Roaming'), 'Antigravity');
  if (platform === 'darwin') return posix.join(home, 'Library', 'Application Support', 'Antigravity');
  return posix.join(env.XDG_CONFIG_HOME || posix.join(home, '.config'), 'Antigravity');
}

export function devToolsPortFile(options = {}) {
  const env = options.env || process.env;
  if (env.ANTIGRAVITY_CDP_PORT_FILE) return env.ANTIGRAVITY_CDP_PORT_FILE;
  const platform = options.platform || process.platform;
  return (platform === 'win32' ? win32 : posix).join(antigravityUserDataDir(options), 'DevToolsActivePort');
}
