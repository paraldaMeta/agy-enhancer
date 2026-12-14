import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { readJson } from './atomic-fs.mjs';
import { hostConfigFile, pluginsDir, POWERTOOLS_ID, powertoolsDataDir } from './paths.mjs';

export const SUPPORTED_LANGS = Object.freeze(['zh-CN', 'zh-TW', 'en']);

export function readPowertoolsState({ home, env } = {}) {
  const installDir = join(pluginsDir({ home }), POWERTOOLS_ID);
  const installed = existsSync(join(installDir, 'plugin.json'));
  const manifest = installed ? readJson(join(installDir, 'plugin.json')) || {} : {};
  const settings = readJson(join(powertoolsDataDir({ home, env }), 'settings.json'), {}) || {};
  const flag = readJson(hostConfigFile({ home }), {})?.plugins?.[POWERTOOLS_ID];
  return {
    installed,
    version: typeof manifest.version === 'string' ? manifest.version : '',
    enabled: installed && settings.enabled !== false && flag !== false && flag?.enabled !== false && flag?.disabled !== true,
    language: typeof settings.language === 'string' ? settings.language : '',
    settingKeys: new Set(Object.keys(settings)),
    settings
  };
}

export function resolveLanguage(ptState, fallback = 'en') {
  const raw = ptState?.language || Intl.DateTimeFormat().resolvedOptions().locale || fallback;
  if (/^zh[-_](tw|hk|hant)/i.test(raw)) return 'zh-TW';
  if (/^zh/i.test(raw)) return 'zh-CN';
  return 'en';
}
