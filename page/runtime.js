(function installPtmodPlusRuntime(bootId) {
  'use strict';
  const PLUGIN_ID = 'agy-powertools-mods-plus';
  const prev = globalThis.__ptmodPlus;
  if (prev && prev.bootId === bootId) return 'same';
  if (prev && typeof prev.dispose === 'function') {
    try { prev.dispose(); } catch {}
  }

  const excluded = '[data-agy-powertools-root],[data-agy-management-page],[data-agy-ext-root]:not([data-agy-ext-root="agy-powertools-mods-plus"])';
  const foreignRoot = n => !!(n?.nodeType === 1 ? n : n?.parentElement)?.closest?.(excluded);
  const factories = new Map();
  const instances = new Map();
  const pending = new Map();
  const eventHandlers = new Map();
  let seq = 0;
  let lang = 'en';
  let config = {};

  const svgNs = 'http://www.w3.org/2000/svg';

  const ownNodes = new WeakSet();

  function createEl(tag, props, children) {
    const isSvg = typeof tag === 'string' && tag.startsWith('svg:');
    const node = isSvg ? document.createElementNS(svgNs, tag.slice(4)) : document.createElement(tag);
    ownNodes.add(node);
    const p = props || {};
    for (const [key, value] of Object.entries(p)) {
      if (value === undefined || value === null || value === false) continue;
      if (key === 'class') node.setAttribute('class', Array.isArray(value) ? value.filter(Boolean).join(' ') : String(value));
      else if (key === 'text') node.textContent = String(value);
      else if (key === 'style' && typeof value === 'object') {
        for (const [sk, sv] of Object.entries(value)) {
          if (sk.startsWith('--')) node.style.setProperty(sk, String(sv));
          else node.style[sk] = sv;
        }
      } else if (key === 'dataset' && typeof value === 'object') {
        for (const [dk, dv] of Object.entries(value)) node.dataset[dk] = String(dv);
      } else if (key === 'on' && typeof value === 'object') {
        for (const [ev, fn] of Object.entries(value)) node.addEventListener(ev, fn);
      } else if (/^on[A-Z]/.test(key) || key === 'innerHTML' || key === 'outerHTML') {
        throw new Error(`ptmod-plus: unsafe prop ${key}`);
      } else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of [].concat(children ?? [])) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  function bridgeCall(moduleId, method, payload) {
    const fn = globalThis.__ptmodPlusBridge;
    if (typeof fn !== 'function') return Promise.reject(new Error('bridge unavailable'));
    const id = ++seq;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`${moduleId}.${method} timeout`));
      }, 30000);
      pending.set(id, { resolve, reject, timer });
      try {
        fn(JSON.stringify({ seq: id, module: moduleId, method, payload: payload ?? null }));
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  function makeContext(id, options) {
    const disposers = [];
    const optionListeners = new Set();
    const timeouts = new Set();
    const track = fn => { disposers.push(fn); return fn; };
    track(() => {
      for (const h of timeouts) clearTimeout(h);
      timeouts.clear();
    });
    const ctx = {
      id,
      pluginId: PLUGIN_ID,
      foreignSelector: excluded,
      isForeign: foreignRoot,
      get lang() { return lang; },
      options,
      t(dict) {
        if (!dict || typeof dict !== 'object') return String(dict ?? '');
        return dict[lang] ?? (lang === 'zh-TW' ? dict['zh-CN'] : undefined) ?? dict.en ?? '';
      },
      el: createEl,
      root(slot = 'main', { parent = document.body, before = null, tag = 'div' } = {}) {
        const node = createEl(tag, {
          class: `ptmod-plus-root ptmod-plus-${id}`,
          'data-agy-ext-root': PLUGIN_ID,
          'data-ptmod-plus': id,
          'data-ptmod-plus-slot': slot
        });
        if (foreignRoot(before?.parentNode ? before : parent)) return node;
        if (before && before.parentNode) before.parentNode.insertBefore(node, before);
        else parent.append(node);
        track(() => node.remove());
        return node;
      },
      mark(node) {
        if (foreignRoot(node)) return node;
        const oldRoot = node.getAttribute('data-agy-ext-root');
        const oldMark = node.getAttribute('data-ptmod-plus');
        node.setAttribute('data-agy-ext-root', PLUGIN_ID);
        node.setAttribute('data-ptmod-plus', id);
        track(() => {
          if (node.getAttribute('data-agy-ext-root') !== PLUGIN_ID || node.getAttribute('data-ptmod-plus') !== id) return;
          if (ownNodes.has(node)) node.remove();
          else {
            if (oldRoot === null) node.removeAttribute('data-agy-ext-root');
            else node.setAttribute('data-agy-ext-root', oldRoot);
            if (oldMark === null) node.removeAttribute('data-ptmod-plus');
            else node.setAttribute('data-ptmod-plus', oldMark);
          }
        });
        return node;
      },
      style(css) {
        const node = createEl('style', { 'data-ptmod-plus-style': id });
        node.textContent = css;
        document.head.append(node);
        track(() => node.remove());
        return node;
      },
      on(target, type, fn, opts) {
        if (foreignRoot(target)) return;
        const listener = function(event) {
          if (!foreignRoot(event.target)) return fn.call(this, event);
        };
        target.addEventListener(type, listener, opts);
        track(() => target.removeEventListener(type, listener, opts));
      },
      // Let restoring modules yield to another plugin without exposing its event or DOM.
      onForeignInput(fn) {
        const opts = { capture: true, passive: true };
        const listener = ev => { if (foreignRoot(ev.target)) fn(); };
        for (const type of ['wheel', 'touchstart', 'pointerdown', 'mousedown', 'keydown']) {
          window.addEventListener(type, listener, opts);
          track(() => window.removeEventListener(type, listener, opts));
        }
      },
      observe(target, fn, opts = { childList: true, subtree: true }) {
        const mo = new MutationObserver(records => {
          const isOwn = n => foreignRoot(n) || (n instanceof Element && !!n.closest?.('[data-ptmod-plus]'));
          const foreign = records.filter(r => {
            if (isOwn(r.target)) return false;
            if (r.type !== 'childList') return true;
            const changed = [...r.addedNodes, ...r.removedNodes];
            return !changed.length || !changed.every(n => isOwn(n) || (n instanceof Element && n.hasAttribute('data-ptmod-plus')));
          });
          if (foreign.length) fn(foreign);
        });
        if (!foreignRoot(target)) mo.observe(target, opts);
        track(() => mo.disconnect());
        return mo;
      },
      every(ms, fn) {
        const h = setInterval(fn, ms);
        track(() => clearInterval(h));
        return h;
      },
      after(ms, fn) {
        const h = setTimeout(() => {
          timeouts.delete(h);
          fn();
        }, ms);
        timeouts.add(h);
        return h;
      },
      cleanup(fn) {
        track(fn);
      },
      call(method, payload) {
        return bridgeCall(id, method, payload);
      },
      onEvent(name, fn) {
        const key = `${id}:${name}`;
        if (!eventHandlers.has(key)) eventHandlers.set(key, new Set());
        eventHandlers.get(key).add(fn);
        track(() => eventHandlers.get(key)?.delete(fn));
      },
      onOptions(fn) {
        optionListeners.add(fn);
      },
      log(...args) {
        try { console.debug(`[ptmod-plus:${id}]`, ...args); } catch {}
      }
    };
    return {
      ctx,
      setOptions(next) {
        ctx.options = next;
        for (const fn of optionListeners) {
          try { fn(next); } catch (err) { ctx.log('onOptions failed', err); }
        }
      },
      dispose() {
        while (disposers.length) {
          try { disposers.pop()(); } catch {}
        }
        optionListeners.clear();
      }
    };
  }

  function unmount(id) {
    const inst = instances.get(id);
    if (!inst) return;
    instances.delete(id);
    try { inst.api?.dispose?.(); } catch {}
    inst.scope.dispose();
  }

  function mount(id, options) {
    const factory = factories.get(id);
    if (!factory) return;
    const scope = makeContext(id, options);
    let api = null;
    try {
      api = factory(scope.ctx) || null;
    } catch (err) {
      scope.dispose();
      scope.ctx.log('mount failed', err);
      return;
    }
    instances.set(id, { scope, api, optionsKey: JSON.stringify(options) });
  }

  function apply() {
    for (const id of [...instances.keys()]) {
      if (!config[id]?.enabled) unmount(id);
    }
    for (const [id, entry] of Object.entries(config)) {
      if (!entry?.enabled || !factories.has(id)) continue;
      const inst = instances.get(id);
      const key = JSON.stringify(entry.options || {});
      if (!inst) mount(id, entry.options || {});
      else if (inst.optionsKey !== key) {
        inst.optionsKey = key;
        inst.scope.setOptions(entry.options || {});
      }
    }
  }

  const api = {
    bootId,
    pluginId: PLUGIN_ID,
    define(id, factory) {
      if (typeof factory !== 'function') return;
      if (factories.has(id)) unmount(id);
      factories.set(id, factory);
      apply();
    },
    configure(next) {
      if (next && typeof next.lang === 'string') {
        const changed = next.lang !== lang;
        lang = next.lang;
        if (changed) for (const id of [...instances.keys()]) unmount(id);
      }
      if (next && next.modules && typeof next.modules === 'object') config = next.modules;
      apply();
      return [...instances.keys()];
    },
    mounted() {
      return [...instances.keys()];
    },
    __resolve(id, ok, value) {
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      clearTimeout(p.timer);
      if (ok) p.resolve(value);
      else p.reject(new Error(String(value || 'bridge error')));
    },
    __emit(moduleId, name, payload) {
      for (const fn of eventHandlers.get(`${moduleId}:${name}`) || []) {
        try { fn(payload); } catch {}
      }
    },
    dispose() {
      for (const id of [...instances.keys()]) unmount(id);
      factories.clear();
      for (const p of pending.values()) clearTimeout(p.timer);
      pending.clear();
      eventHandlers.clear();
      document.querySelectorAll('[data-ptmod-plus],[data-ptmod-plus-style]').forEach(n => { if (ownNodes.has(n)) n.remove(); });
      if (globalThis.__ptmodPlus === api) delete globalThis.__ptmodPlus;
    }
  };

  Object.defineProperty(globalThis, '__ptmodPlus', { value: api, configurable: true, writable: false, enumerable: false });
  return 'installed';
})
