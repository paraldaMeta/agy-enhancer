globalThis.__ptmodPlus.define('scroll-keeper', ctx => {
  const PANEL_SEL = '[data-testid="conversation-view"]';
  const VIEWPORT_SEL = '[data-autoscroll-overlay-host] > [data-testid="autoscroll-viewport"]';
  const VIEWPORT_ANY = '[data-testid="autoscroll-viewport"]';
  const ANCHOR_SEL = '[data-step-index]';
  const PT_SEL = '[data-agy-powertools-root], [data-agy-management-page]';
  const CID_RE = /^[A-Za-z0-9_-]{8,128}$/;
  const MAX_RECORDS = 500;
  const BOTTOM_PX = 72;
  const EPS = 2;
  const SETTLE_MS = 350;
  const INPUT_GRACE_MS = 2500;
  const BIND_QUIET_MS = 800;
  const PAGE_WAIT_MS = 450;
  const PAGE_BUDGET_MS = 6000;
  const SAVE_DEBOUNCE_MS = 250;
  const SCROLL_KEYS = new Set(['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' ', 'Spacebar']);
  const PAGING = Symbol('paging');

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const num = (v, d, lo, hi) => {
    const n = Number(v);
    return Number.isFinite(n) ? clamp(n, lo, hi) : d;
  };
  const opts = () => ({
    autoPaginate: ctx.options?.autoPaginate !== false,
    maxPageSteps: Math.round(num(ctx.options?.maxPageSteps, 8, 0, 30)),
    restoreWindowMs: num(ctx.options?.restoreWindowMs, 1500, 300, 10000)
  });

  let dead = false;
  let loaded = false;
  let primed = false;
  const records = new Map();
  const dirty = new Map();
  const states = new Map();
  const inputAt = new WeakMap();
  let saveTimer = null;
  let scanQueued = false;

  const frame = fn => {
    if (typeof requestAnimationFrame === 'function' && !document.hidden) {
      const h = requestAnimationFrame(fn);
      return () => cancelAnimationFrame(h);
    }
    const h = setTimeout(fn, 16);
    return () => clearTimeout(h);
  };

  // ── records ──────────────────────────────────────────────────────────────
  function remember(rec) {
    records.delete(rec.cid);
    records.set(rec.cid, rec);
    while (records.size > MAX_RECORDS) records.delete(records.keys().next().value);
    dirty.set(rec.cid, rec);
    if (!saveTimer) saveTimer = setTimeout(flushSave, SAVE_DEBOUNCE_MS);
  }

  function flushSave() {
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = null;
    if (!dirty.size) return;
    const items = [...dirty.values()];
    dirty.clear();
    ctx.call('save', { items }).catch(() => {});
  }

  // ── host lookup ──────────────────────────────────────────────────────────
  const elementOf = t => (t && t.nodeType === 1 ? t : t && t.nodeType === 3 ? t.parentElement : null);

  const isEditable = el => {
    if (!el) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    return Boolean(el.isContentEditable || el.closest?.('[contenteditable="true"], .monaco-editor, .xterm'));
  };

  function cidOf(panel) {
    const attr = panel.getAttribute('data-cascade-id');
    if (attr && CID_RE.test(attr)) return attr;
    if (document.querySelectorAll(PANEL_SEL).length !== 1) return null;
    const m = String(location.pathname || '').match(/\/c\/([A-Za-z0-9_-]{8,128})(?:$|[/?#+])/);
    return m ? m[1] : null;
  }

  function viewportOf(panel) {
    const vp = panel.querySelector(VIEWPORT_SEL) || panel.querySelector(VIEWPORT_ANY);
    if (!vp || vp.closest(PANEL_SEL) !== panel || vp.closest(PT_SEL)) return null;
    return vp;
  }

  function anchorsOf(vp) {
    const out = [];
    for (const el of vp.querySelectorAll(ANCHOR_SEL)) {
      const raw = el.getAttribute('data-step-index');
      if (!/^\d+$/.test(raw || '')) continue;
      const idx = Number(raw);
      if (Number.isSafeInteger(idx) && el.closest(VIEWPORT_ANY) === vp) out.push({ el, idx });
    }
    return out;
  }

  const metrics = vp => {
    const st = vp.scrollTop;
    const sh = vp.scrollHeight;
    const ch = vp.clientHeight;
    return { st, sh, ch, max: Math.max(0, sh - ch) };
  };

  const offsetOf = (el, vp) => el.getBoundingClientRect().top - vp.getBoundingClientRect().top;

  function focusedPanel() {
    const panels = [...states.values()].map(s => s.panel);
    if (panels.length === 1) return panels[0];
    let focused = null;
    try { focused = new URLSearchParams(location.search).get('focused'); } catch {}
    if (focused) {
      const hit = panels.find(p => cidOf(p) === focused);
      if (hit) return hit;
    }
    return document.activeElement?.closest?.(PANEL_SEL) || null;
  }

  function sample(st) {
    const { vp } = st;
    const m = metrics(vp);
    if (!(m.sh > 0 && m.ch > 0)) return null;
    const list = anchorsOf(vp);
    if (!list.length) return null;
    const rec = {
      cid: st.cid,
      atBottom: m.max - m.st <= BOTTOM_PX,
      scrollTop: Math.round(m.st),
      scrollHeight: Math.round(m.sh),
      clientHeight: Math.round(m.ch),
      ratio: m.max ? clamp(m.st / m.max, 0, 1) : 1,
      anchor: null,
      offset: 0,
      t: Date.now()
    };
    if (!rec.atBottom) {
      const vpTop = vp.getBoundingClientRect().top;
      for (const { el, idx } of list) {
        const r = el.getBoundingClientRect();
        if (r.bottom > vpTop + 1) {
          rec.anchor = idx;
          rec.offset = Math.round((r.top - vpTop) * 100) / 100;
          break;
        }
      }
    }
    return rec;
  }

  // ── restore ──────────────────────────────────────────────────────────────
  function setTop(st, value) {
    const r = st.restore;
    st.vp.scrollTop = value;
    if (!r) return;
    const m = metrics(st.vp);
    r.lastSet = m.st;
    r.lastSH = m.sh;
    r.lastCH = m.ch;
  }

  function fallbackTop(rec, m) {
    if (rec.scrollHeight && Math.abs(m.sh - rec.scrollHeight) <= Math.max(4, rec.scrollHeight * 0.01)) return rec.scrollTop;
    return rec.ratio * m.max;
  }

  function finishPaging(r, now) {
    if (!r.paging) return;
    r.paging = false;
    r.deadline = now + opts().restoreWindowMs;
  }

  function page(st, r, m, min, now) {
    const o = opts();
    r.paging = true;
    if (r.pageAt) {
      if (now - r.pageAt < PAGE_WAIT_MS) return PAGING;
      if (min < r.pageMin) r.stall = 0;
      else r.stall++;
    }
    if (r.stall >= 2 || r.pages >= o.maxPageSteps || now > r.pageBudgetEnd) {
      r.pagingDone = true;
      finishPaging(r, now);
      return targetFor(st, r, m, now);
    }
    r.pages++;
    r.pageAt = now;
    r.pageMin = min;
    if (m.st <= 1) {
      setTop(st, Math.min(80, m.max));
      r.bounce = true;
    } else setTop(st, 0);
    return PAGING;
  }

  function targetFor(st, r, m, now) {
    const { rec } = r;
    const list = anchorsOf(st.vp);
    if (rec.anchor !== null && list.length) {
      let min = Infinity;
      let exact = null;
      let below = null;
      for (const a of list) {
        if (a.idx < min) min = a.idx;
        if (a.idx === rec.anchor) exact = a;
        else if (a.idx < rec.anchor && (!below || a.idx > below.idx)) below = a;
      }
      if (exact) {
        finishPaging(r, now);
        return m.st + offsetOf(exact.el, st.vp) - rec.offset;
      }
      if (min > rec.anchor && !r.pagingDone) return page(st, r, m, min, now);
      finishPaging(r, now);
      if (below) return m.st + offsetOf(below.el, st.vp) - rec.offset;
    }
    if (m.max <= 0) return list.length ? 0 : null;
    return fallbackTop(rec, m);
  }

  function endRestore(st) {
    const r = st.restore;
    if (!r) return;
    r.cancel?.();
    st.restore = null;
  }

  function schedule(st) {
    const r = st.restore;
    if (!r || dead) return;
    r.cancel = frame(() => tick(st));
  }

  function tick(st) {
    const r = st.restore;
    if (!r || dead) return;
    r.cancel = null;
    if (!st.vp.isConnected) return endRestore(st);
    const now = Date.now();
    if (r.bounce) {
      r.bounce = false;
      setTop(st, 0);
      return schedule(st);
    }
    const m = metrics(st.vp);
    const target = targetFor(st, r, m, now);
    if (target === PAGING) return schedule(st);
    if (target === null || !Number.isFinite(target)) {
      if (now > r.deadline) return endRestore(st);
      return schedule(st);
    }
    const goal = clamp(target, 0, m.max);
    if (Math.abs(m.st - goal) > EPS) {
      setTop(st, goal);
      r.stableSince = 0;
    } else if (!r.stableSince) r.stableSince = now;
    if ((r.stableSince && now - r.stableSince >= SETTLE_MS) || now > r.deadline) return endRestore(st);
    schedule(st);
  }

  function startRestore(st, rec) {
    const o = opts();
    const now = Date.now();
    st.restore = {
      rec,
      deadline: now + o.restoreWindowMs,
      pageBudgetEnd: now + PAGE_BUDGET_MS,
      pagingDone: !o.autoPaginate || o.maxPageSteps <= 0,
      paging: false,
      pages: 0,
      stall: 0,
      pageAt: 0,
      pageMin: Infinity,
      bounce: false,
      stableSince: 0,
      lastSet: null,
      lastSH: -1,
      lastCH: -1,
      cancel: null
    };
    tick(st);
  }

  function onRestoreScroll(st) {
    const r = st.restore;
    const m = metrics(st.vp);
    if (r.lastSet !== null && Math.abs(m.st - r.lastSet) <= EPS) return;
    if (m.max - m.st <= BOTTOM_PX + 8) {
      // Native stick-to-bottom fired during the restore window: put the reader back immediately.
      if (r.lastSet !== null) setTop(st, r.lastSet);
      return;
    }
    if (r.paging) return;
    if (Math.abs(m.sh - r.lastSH) <= 1 && Math.abs(m.ch - r.lastCH) <= 1) endRestore(st);
  }

  // ── binding ──────────────────────────────────────────────────────────────
  function onScroll(st) {
    if (dead) return;
    if (st.restore) return onRestoreScroll(st);
    if (cidOf(st.panel) !== st.cid) {
      queueScan();
      return;
    }
    const rec = sample(st);
    if (!rec) return;
    const now = Date.now();
    const userDriven = now - (inputAt.get(st.panel) || 0) <= INPUT_GRACE_MS;
    if (!userDriven && (!rec.atBottom || now - st.boundAt < BIND_QUIET_MS)) return;
    remember(rec);
  }

  function bind(panel, vp, cid, restore) {
    const st = { panel, vp, cid, restore: null, boundAt: Date.now() };
    st.onScroll = () => onScroll(st);
    vp.addEventListener('scroll', st.onScroll, { passive: true });
    states.set(vp, st);
    const touched = Date.now() - (inputAt.get(panel) || 0) < 150;
    const rec = restore && !touched ? records.get(cid) : null;
    if (rec && !rec.atBottom) startRestore(st, rec);
  }

  function unbind(st) {
    endRestore(st);
    st.vp.removeEventListener('scroll', st.onScroll, { passive: true });
    states.delete(st.vp);
  }

  function scan() {
    if (dead || !loaded) return;
    const live = new Set();
    for (const panel of document.querySelectorAll(PANEL_SEL)) {
      if (panel.closest(PT_SEL)) continue;
      const vp = viewportOf(panel);
      const cid = vp && cidOf(panel);
      if (!vp || !cid) continue;
      live.add(vp);
      const cur = states.get(vp);
      if (cur && cur.cid === cid && cur.panel === panel) continue;
      if (cur) unbind(cur);
      bind(panel, vp, cid, primed);
    }
    for (const st of [...states.values()]) {
      if (!live.has(st.vp) || !st.vp.isConnected) unbind(st);
    }
    primed = true;
  }

  function queueScan() {
    if (scanQueued || dead) return;
    scanQueued = true;
    frame(() => {
      scanQueued = false;
      scan();
    });
  }

  // ── user input yields ────────────────────────────────────────────────────
  function onInput(ev) {
    if (dead) return;
    const now = Date.now();
    const target = elementOf(ev.target);
    if (target?.closest(PT_SEL)) {
      for (const st of states.values()) {
        inputAt.set(st.panel, now);
        endRestore(st);
      }
      return;
    }
    let panel = target?.closest(PANEL_SEL) || null;
    if (ev.type === 'keydown' && !panel) {
      if (!SCROLL_KEYS.has(ev.key) || isEditable(target)) return;
      panel = focusedPanel();
    }
    if (!panel) return;
    inputAt.set(panel, now);
    for (const st of states.values()) if (st.panel === panel) endRestore(st);
  }

  const passiveCapture = { capture: true, passive: true };
  ctx.on(window, 'wheel', onInput, passiveCapture);
  ctx.on(window, 'touchstart', onInput, passiveCapture);
  ctx.on(window, 'pointerdown', onInput, true);
  ctx.on(window, 'mousedown', onInput, true);
  ctx.on(window, 'keydown', onInput, true);
  ctx.on(window, 'popstate', queueScan);
  ctx.on(window, 'pagehide', flushSave);
  ctx.on(document, 'visibilitychange', () => {
    if (document.hidden) flushSave();
  });
  ctx.observe(document.body, queueScan, { childList: true, subtree: true, attributes: true, attributeFilter: ['data-cascade-id'] });

  ctx.onEvent('cleared', payload => {
    const cid = payload?.cid;
    if (cid) {
      records.delete(cid);
      dirty.delete(cid);
    } else {
      records.clear();
      dirty.clear();
    }
  });

  ctx.call('load')
    .then(res => {
      if (dead) return;
      const list = Array.isArray(res?.records) ? [...res.records] : [];
      list.sort((a, b) => (a?.t || 0) - (b?.t || 0));
      for (const rec of list) {
        if (rec && CID_RE.test(String(rec.cid)) && !records.has(rec.cid)) records.set(rec.cid, rec);
      }
    })
    .catch(err => ctx.log('load failed', err))
    .finally(() => {
      if (dead) return;
      loaded = true;
      scan();
    });

  ctx.cleanup(() => {
    flushSave();
    dead = true;
    for (const st of [...states.values()]) unbind(st);
  });
});
