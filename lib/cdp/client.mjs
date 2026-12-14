import { readFileSync } from 'node:fs';
import { devToolsPortFile } from '../paths.mjs';

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]']);

export function readDebugPort({ portFile = devToolsPortFile() } = {}) {
  try {
    const port = Number(readFileSync(portFile, 'utf8').split('\n')[0].trim());
    return Number.isInteger(port) && port > 0 && port < 65536 ? port : 0;
  } catch {
    return 0;
  }
}

export async function listTargets(port, { fetchImpl = fetch, timeoutMs = 2000 } = {}) {
  const res = await fetchImpl(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(timeoutMs), redirect: 'error' });
  if (!res.ok) throw new Error(`json/list ${res.status}`);
  return res.json();
}

export function isLoopbackHubUrl(url) {
  return (url.protocol === 'https:' || url.protocol === 'http:') && LOOPBACK.has(url.hostname);
}

export function isMainWindowTarget(target) {
  try {
    const url = new URL(target.url);
    if (target.type !== 'page' || !isLoopbackHubUrl(url)) return false;
    if (/^\/(?:onboarding|login|signin|welcome|powertools|sidecars?)(?:\/|$)/i.test(url.pathname)) return false;
    const hubPath = /^\/(?:c\/[a-z0-9_-]{1,128}|customizations|automations)(?:\/|$)/i.test(url.pathname);
    return hubPath || /(?:^| - |\(\d+\) )Antigravity(?:\s*[\[(].*[\])])?$/i.test(target.title || '');
  } catch {
    return false;
  }
}

export function isLoopbackWsUrl(raw) {
  try {
    const url = new URL(raw);
    return url.protocol === 'ws:' && LOOPBACK.has(url.hostname);
  } catch {
    return false;
  }
}

export function connect(wsUrl, { WebSocketImpl = globalThis.WebSocket, timeoutMs = 5000 } = {}) {
  if (!isLoopbackWsUrl(wsUrl)) return Promise.reject(new Error('refusing non-loopback CDP endpoint'));
  return new Promise((resolve, reject) => {
    const ws = new WebSocketImpl(wsUrl);
    const pending = new Map();
    const listeners = new Map();
    let seq = 0;
    let closed = false;
    const timer = setTimeout(() => {
      reject(new Error('CDP connect timeout'));
      try { ws.close(); } catch {}
    }, timeoutMs);

    const client = {
      endpoint: wsUrl,
      get closed() { return closed; },
      send(method, params = {}, { timeout = 10000 } = {}) {
        if (closed) return Promise.reject(new Error('CDP closed'));
        const id = ++seq;
        ws.send(JSON.stringify({ id, method, params }));
        return new Promise((res, rej) => {
          const t = setTimeout(() => {
            pending.delete(id);
            rej(new Error(`${method} timeout`));
          }, timeout);
          pending.set(id, { res, rej, t });
        });
      },
      on(method, fn) {
        if (!listeners.has(method)) listeners.set(method, new Set());
        listeners.get(method).add(fn);
        return () => listeners.get(method)?.delete(fn);
      },
      close() {
        try { ws.close(); } catch {}
      }
    };

    ws.addEventListener('open', () => {
      clearTimeout(timer);
      resolve(client);
    });
    ws.addEventListener('message', ev => {
      let msg;
      try { msg = JSON.parse(typeof ev.data === 'string' ? ev.data : ev.data.toString()); } catch { return; }
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        clearTimeout(p.t);
        if (msg.error) p.rej(new Error(msg.error.message || 'CDP error'));
        else p.res(msg.result);
      } else if (msg.method) {
        for (const fn of listeners.get(msg.method) || []) {
          try { fn(msg.params || {}); } catch {}
        }
      }
    });
    const onEnd = () => {
      if (closed) return;
      closed = true;
      clearTimeout(timer);
      for (const p of pending.values()) {
        clearTimeout(p.t);
        p.rej(new Error('CDP closed'));
      }
      pending.clear();
      for (const fn of listeners.get('__close') || []) {
        try { fn(); } catch {}
      }
      reject(new Error('CDP closed before open'));
    };
    ws.addEventListener('close', onEnd);
    ws.addEventListener('error', onEnd);
  });
}
