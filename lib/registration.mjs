import { constants, copyFileSync, existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from './atomic-fs.mjs';
import { pluginRoot, pluginsDir, PLUGIN_ID } from './paths.mjs';

export function hookManifest(modules, config) {
  const group = { enabled: true };
  const events = new Set();
  for (const mod of modules) {
    if (!config.modules[mod.id]?.enabled) continue;
    for (const event of mod.hookEvents) events.add(event);
  }
  for (const event of events) {
    const command = { type: 'command', command: 'node ./scripts/hook.mjs ' + event, timeout: 10 };
    group[event] = event.endsWith('ToolUse') ? [{ matcher: '*', hooks: [command] }] : [command];
  }
  if (config.modules['fast-batch']?.enabled) {
    group.SessionStart = [{ type: 'command', command: 'node ./scripts/fast-session-start.mjs', timeout: 8 }];
  }
  return Object.keys(group).length > 1 ? { 'ptmod-plus/dispatch': group } : {};
}

// Only the installer and the installed sidecar materialize host registrations.
// A checkout used in development must never modify another installation.
export function syncRegistrations(core, target, config = core.effectiveConfig()) {
  if (!target) {
    target = core.root || pluginRoot();
    if (target !== join(pluginsDir({ home: core.home }), PLUGIN_ID)) return;
    // A still-running 0.2 sidecar must not recreate the directory after uninstall.
    if (!existsSync(join(target, 'plugin.json'))) return;
  }
  const path = join(target, 'hooks.json');
  const desired = hookManifest(core.modules, config);
  const current = existsSync(path) ? readFileSync(path, 'utf8') : '';
  if (current !== JSON.stringify(desired, null, 2) + '\n') writeJsonAtomic(path, desired);
  for (const skill of ['code-skeleton', 'token-audit']) {
    const source = join(target, 'vendors', 'tokless', skill, 'SKILL.md');
    const dir = join(target, 'skills', 'tokless', skill);
    const dest = join(dir, 'SKILL.md');
    const enabled = config.modules['tokless-skills']?.enabled;
    if (!enabled && !existsSync(dest)) continue;
    const text = readFileSync(source);
    if (existsSync(dest)) {
      if (!text.equals(readFileSync(dest))) throw new Error('Refusing to overwrite a modified skill: ' + skill);
      if (!enabled) rmSync(dest);
    } else if (enabled) {
      mkdirSync(dir, { recursive: true });
      copyFileSync(source, dest, constants.COPYFILE_EXCL);
    }
  }
}
