import { JSDOM } from 'jsdom';

export function createFakeCdpPage({ url = 'https://127.0.0.1:5555/c/abc', html = '<!doctype html><html><head></head><body><div id="root"></div></body></html>' } = {}) {
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', pretendToBeVisual: true });
  const listeners = new Map();
  const fire = (method, params) => { for (const fn of listeners.get(method) || []) fn(params); };
  const target = { id: 'T1', type: 'page', url, title: 'Antigravity', webSocketDebuggerUrl: 'ws://127.0.0.1:5555/devtools/page/T1' };
  const client = {
    closed: false,
    async send(method, params = {}) {
      if (method === 'Runtime.evaluate') {
        try {
          return { result: { value: dom.window.eval(params.expression) } };
        } catch (err) {
          return { exceptionDetails: { text: String(err) } };
        }
      }
      if (method === 'Runtime.addBinding') {
        dom.window[params.name] = payload => queueMicrotask(() => fire('Runtime.bindingCalled', { name: params.name, payload }));
      }
      return {};
    },
    on(method, fn) {
      if (!listeners.has(method)) listeners.set(method, new Set());
      listeners.get(method).add(fn);
      return () => listeners.get(method).delete(fn);
    },
    close() {
      this.closed = true;
      fire('__close');
    }
  };
  return {
    dom,
    window: dom.window,
    target,
    client,
    connectImpl: async () => client,
    listImpl: async () => [target],
    reload() {
      dom.window.eval('globalThis.__ptmodPlus && globalThis.__ptmodPlus.dispose()');
    }
  };
}
