globalThis.__ptmodPlus.define('hide-on-close', ctx => {
  const isMac = /mac/i.test(navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || '');
  let allowUnloadUntil = 0;
  let lastHideAt = 0;
  let active = true;

  const allowsRealUnload = ev => {
    const key = String(ev.key || '').toLowerCase();
    const mod = isMac ? ev.metaKey && !ev.ctrlKey : ev.ctrlKey && !ev.metaKey;
    if (mod && !ev.altKey && (key === 'q' || key === 'r')) return true;
    if (!isMac && ev.altKey && !ev.ctrlKey && !ev.metaKey && key === 'f4') return true;
    return key === 'f5';
  };

  const hide = () => {
    const now = Date.now();
    if (now - lastHideAt < 350) return;
    lastHideAt = now;
    ctx.call('hide').catch(() => {
      try { globalThis.electronNative?.minimize?.(); } catch {}
    });
  };

  const shouldIntercept = () => active && Date.now() >= allowUnloadUntil && !document.hidden;

  ctx.on(window, 'keydown', ev => {
    if (allowsRealUnload(ev)) allowUnloadUntil = Date.now() + 3000;
  }, true);

  ctx.on(window, 'beforeunload', ev => {
    if (ev.defaultPrevented || !shouldIntercept()) return;
    ev.preventDefault();
    ev.returnValue = false;
    ctx.after(0, hide);
  }, true);

  const native = globalThis.electronNative;
  const desc = native && Object.getOwnPropertyDescriptor(native, 'close');
  if (native && typeof native.close === 'function') {
    const original = native.close;
    const intercept = function ptmodPlusHideOnClose(...args) {
      if (shouldIntercept()) {
        hide();
        return Promise.resolve();
      }
      return original.apply(this, args);
    };
    if (desc && !desc.writable) return;
    if (!Reflect.set(native, 'close', intercept)) return;
    ctx.cleanup(() => {
      active = false;
      // A later wrapper may still call us. Become a pass-through and leave it in place.
      if (native.close !== intercept) return;
      if (desc) Object.defineProperty(native, 'close', desc);
      else delete native.close;
    });
  }
});
