import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { JSDOM } from 'jsdom';
import { pluginRoot } from '../../lib/paths.mjs';

export function createPageEnv({ html = '<!doctype html><html><head></head><body><div id="root"></div></body></html>', url = 'https://127.0.0.1:9999/c/abc', rpc = async () => null, beforeRuntime } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const { window } = dom;
  const calls = [];
  window.__ptmodPlusBridge = raw => {
    const msg = JSON.parse(raw);
    calls.push(msg);
    Promise.resolve()
      .then(() => rpc(msg.module, msg.method, msg.payload))
      .then(v => window.__ptmodPlus.__resolve(msg.seq, true, v ?? null), e => window.__ptmodPlus.__resolve(msg.seq, false, String(e?.message || e)));
  };
  beforeRuntime?.(window);
  const runtime = readFileSync(join(pluginRoot(), 'page', 'runtime.js'), 'utf8');
  window.eval(`(${runtime})("test-boot")`);

  return {
    dom,
    window,
    document: window.document,
    calls,
    loadModule(id) {
      const src = readFileSync(join(pluginRoot(), 'modules', id, 'page.js'), 'utf8');
      window.eval(`(function(){\n${src}\n})();`);
    },
    configure(modules, lang = 'zh-CN') {
      return window.__ptmodPlus.configure({ lang, modules });
    },
    enable(id, options = {}, lang = 'zh-CN') {
      return window.__ptmodPlus.configure({ lang, modules: { [id]: { enabled: true, options } } });
    },
    disable(id) {
      return window.__ptmodPlus.configure({ modules: { [id]: { enabled: false, options: {} } } });
    },
    residue() {
      return window.document.querySelectorAll('[data-ptmod-plus],[data-ptmod-plus-style]').length;
    },
    tick(ms = 0) {
      return new Promise(r => window.setTimeout(r, ms));
    },
    close() {
      window.close();
    }
  };
}
