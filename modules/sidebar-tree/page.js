// Adapted from heekkll/AgyThemeOverview sidebar.js#installProjectPinning and sidebar.css
// (MIT, Copyright (c) 2026 imhanjie).
globalThis.__ptmodPlus.define('sidebar-tree', ctx => {
  const P = 'ptmod-plus-sidebar-tree';
  const ROLE = 'data-ptmod-plus-sidebar-tree';
  const PINNED = 'data-ptmod-plus-sidebar-tree-pinned';
  const PT_NODES = '[data-agy-powertools-root],[data-agy-management-page],.pt-run-group';
  const FOREIGN = PT_NODES + ',[data-ptmod-plus]';
  const CHAT_ROW = '.agy-sidebar-row,[data-testid="conversation-row-sidebar"],[data-sidebar-row-id]';
  const PIN_OUTLINE = 'm640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Zm-286 80h252l-46-46v-314H400v314l-46 46Zm126 0Z';
  const PIN_FILLED = 'm640-480 80 80v80H520v240l-40 40-40-40v-240H240v-80l80-80v-280h-40v-80h400v80h-40v280Z';
  const T = {
    pin: { 'zh-CN': '置顶项目', 'zh-TW': '置頂專案', en: 'Pin project' },
    unpin: { 'zh-CN': '取消置顶', 'zh-TW': '取消置頂', en: 'Unpin project' }
  };

  let options = ctx.options || {};
  let pinned = [];
  let frame = 0;
  let disposed = false;
  const marked = new Set();
  const shifted = new Set();

  const on = key => options[key] !== false;
  const indent = () => {
    const n = Number(options.indentPx);
    return Number.isFinite(n) ? Math.max(0, Math.min(48, Math.round(n))) : 22;
  };

  const staticCss = `
[${ROLE}="child"]::before{content:"";position:absolute;left:15.5px;top:0;bottom:0;width:1px;background:var(--border,rgba(128,128,128,.28));pointer-events:none}
.${P}-badge{display:inline-flex;align-items:center;margin-inline-start:4px;flex-shrink:0;opacity:.75;transform:rotate(35deg);pointer-events:none}
.${P}-pin{display:inline-flex;align-items:center;justify-content:center;width:24px;height:24px;flex-shrink:0;padding:0;border:0;border-radius:6px;background:transparent;color:var(--muted-foreground,#888);cursor:pointer}
.${P}-pin:hover,.${P}-pin:focus-visible{color:var(--foreground,#eee);background:color-mix(in srgb,var(--foreground,#888) 10%,transparent);outline:none}
.${P}-pin svg,.${P}-menu-item svg{transform:rotate(35deg);flex-shrink:0}
.${P}-pin[data-pinned="true"]{color:var(--primary,#4a90e2)}
.${P}-menu-item{display:flex;align-items:center;gap:8px;cursor:pointer}
[data-testid="project-header-container"]:is(:hover,:focus-within):has(.${P}-pin) [data-testid="project-header"]{padding-inline-end:86px!important}
[data-testid="project-header-container"]:is(:hover,:focus-within):has(.${P}-pin):has(.ptmod-plus-project-icons-hover) [data-testid="project-header"]{padding-inline-end:112px!important}
`;
  ctx.style(staticCss);
  const dynamic = ctx.style('');
  function paintCss() {
    const px = indent();
    dynamic.textContent = on('hierarchy') ? `
[${ROLE}="child"] > *{margin-inline-start:${px}px;width:calc(100% - ${px}px)!important}
[${ROLE}="more"]{padding-inline-start:${px}px;box-sizing:border-box}
` : `[${ROLE}="child"]::before{display:none}`;
  }

  function pinSvg(filled) {
    return ctx.el('svg:svg', { width: '15', height: '15', viewBox: '0 -960 960 960', fill: 'currentColor', 'aria-hidden': 'true' },
      [ctx.el('svg:path', { d: filled ? PIN_FILLED : PIN_OUTLINE })]);
  }
  const label = isPinned => ctx.t(isPinned ? T.unpin : T.pin);
  const foreign = node => !!node?.closest?.(FOREIGN);

  function nativeY(row) {
    const tf = row.style.transform || '';
    if (!tf || tf === 'none') return 0;
    const m = /translateY\(\s*(-?\d+(?:\.\d+)?)px\s*\)/.exec(tf);
    return m ? parseFloat(m[1]) : NaN;
  }
  const isSpacer = row => !row.textContent.trim() && !row.querySelector('a,button,svg');

  function mark(row, attr, value) {
    if (value == null) {
      if (row.hasAttribute(attr)) row.removeAttribute(attr);
      return;
    }
    if (row.getAttribute(attr) !== value) row.setAttribute(attr, value);
    marked.add(row);
  }

  function togglePin(projectId) {
    const want = !pinned.includes(projectId);
    pinned = want ? [...pinned, projectId] : pinned.filter(id => id !== projectId);
    schedule();
    ctx.call('toggle', { projectId, pinned: want }).then(next => {
      if (!disposed && Array.isArray(next?.pinned)) {
        pinned = next.pinned;
        schedule();
      }
    }).catch(() => {});
  }

  function syncHeader(row, header, projectId) {
    const isPinned = on('pinning') && pinned.includes(projectId);
    mark(row, PINNED, isPinned ? 'true' : null);

    const title = header.querySelector('span.truncate');
    const host = title?.parentElement;
    let badge = header.querySelector(`.${P}-badge`);
    if (isPinned && host && !foreign(host)) {
      if (!badge) {
        badge = ctx.mark(ctx.el('span', { class: `${P}-badge`, 'aria-hidden': 'true' }, [pinSvg(true)]));
        title.after(badge);
      }
    } else badge?.remove();

    const actions = row.querySelector('[data-testid="project-header-actions"]');
    let btn = row.querySelector(`.${P}-pin`);
    if (!on('pinning') || !on('pinButton') || !actions || foreign(actions)) {
      btn?.remove();
      return;
    }
    if (!btn || btn.parentElement !== actions) {
      btn?.remove();
      btn = ctx.mark(ctx.el('button', {
        type: 'button',
        class: `${P}-pin`,
        'data-no-drag': '',
        on: {
          pointerdown: e => e.stopPropagation(),
          click: e => {
            e.preventDefault();
            e.stopPropagation();
            const id = btn.closest('[data-sidebar-section-drop-id]')?.getAttribute('data-sidebar-section-drop-id');
            if (id) togglePin(id);
          }
        }
      }));
      actions.prepend(btn);
    }
    const state = String(isPinned);
    if (btn.dataset.pinned !== state) {
      btn.dataset.pinned = state;
      btn.replaceChildren(pinSvg(isPinned));
    }
    const text = label(isPinned);
    if (btn.getAttribute('aria-label') !== text) {
      btn.setAttribute('aria-label', text);
      btn.title = text;
    }
  }

  function syncList(list) {
    const rows = [...list.children]
      .filter(el => el.hasAttribute('data-index'))
      .sort((a, b) => Number(a.dataset.index) - Number(b.dataset.index));
    const roles = new Map();
    const groups = [];
    let current = null;
    const close = bottom => {
      if (current) current.nativeBottom = bottom;
      current = null;
    };
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i];
      if (foreign(row) || row.querySelector(PT_NODES)) {
        close(nativeY(row));
        continue;
      }
      const header = row.querySelector('[data-testid="project-header"]');
      const dropId = row.getAttribute('data-sidebar-section-drop-id');
      if (header && dropId) {
        close(nativeY(row));
        roles.set(row, 'header');
        syncHeader(row, header, dropId);
        const top = nativeY(row);
        if (!Number.isFinite(top)) continue;
        current = { id: dropId, rows: [row], nativeTop: top, nativeBottom: NaN };
        groups.push(current);
        continue;
      }
      if (!current) continue;
      if (row.querySelector('[data-testid="section-header"]') || isSpacer(row)) {
        close(nativeY(row));
        continue;
      }
      current.rows.push(row);
      if (row.querySelector(CHAT_ROW)) roles.set(row, 'child');
      else if (row.querySelector('button')) roles.set(row, 'more');
    }
    if (current) {
      const last = current.rows[current.rows.length - 1];
      const next = rows[rows.indexOf(last) + 1];
      const nextTop = next ? nativeY(next) : NaN;
      current.nativeBottom = Number.isFinite(nextTop) && nextTop > 0 ? nextTop : nativeY(last) + Math.round(last.getBoundingClientRect().height);
    }

    for (const row of rows) mark(row, ROLE, roles.get(row) ?? null);

    // Only reorder when the rendered groups tile the list exactly; anything else is left in native order.
    const offsets = new Map();
    let contiguous = on('pinning') && on('reorder') && groups.length > 1;
    for (const g of groups) {
      g.height = Math.round(g.nativeBottom - g.nativeTop);
      if (!Number.isFinite(g.height) || g.height <= 0) contiguous = false;
    }
    for (let i = 0; contiguous && i < groups.length - 1; i++) {
      if (Math.abs(groups[i].nativeBottom - groups[i + 1].nativeTop) > 4) contiguous = false;
    }
    if (contiguous && groups.some(g => pinned.includes(g.id))) {
      const rank = id => {
        const idx = pinned.indexOf(id);
        return idx === -1 ? Infinity : idx;
      };
      const ordered = [...groups].sort((a, b) => rank(a.id) - rank(b.id));
      let cursor = groups[0].nativeTop;
      for (const g of ordered) {
        const delta = Math.round(cursor - g.nativeTop);
        for (const row of g.rows) offsets.set(row, delta ? `0px ${delta}px` : '');
        cursor += g.height;
      }
    }
    for (const row of rows) {
      const value = offsets.get(row) || '';
      if (value) {
        if (row.style.translate !== value) row.style.translate = value;
        shifted.add(row);
      } else if (shifted.has(row)) {
        row.style.translate = '';
        shifted.delete(row);
      }
    }
  }

  function closeMenu(menu, trigger) {
    if (trigger?.getAttribute('aria-expanded') === 'true') trigger.click();
    else menu.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  }

  function syncMenus() {
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      const existing = menu.querySelector(`:scope > .${P}-menu-item`);
      const reference = menu.querySelector('[data-testid="group-header-copy-item"],[data-testid="group-header-settings-item"]');
      const trigger = document.getElementById((menu.getAttribute('aria-labelledby') || '').split(/\s+/)[0] || '');
      const projectId = trigger?.closest('[data-sidebar-section-drop-id]')?.getAttribute('data-sidebar-section-drop-id');
      if (!on('pinning') || !on('menuItem') || !reference || !projectId || foreign(menu)) {
        existing?.remove();
        continue;
      }
      const isPinned = pinned.includes(projectId);
      const sig = `${projectId}|${isPinned}|${ctx.lang}`;
      if (existing?.dataset.sig === sig) continue;
      existing?.remove();
      const item = ctx.mark(ctx.el('div', {
        role: 'menuitem',
        tabindex: '-1',
        dataset: { sig },
        on: {
          pointerdown: e => e.stopPropagation(),
          pointerenter: () => item.setAttribute('data-highlighted', ''),
          pointerleave: () => item.removeAttribute('data-highlighted'),
          click: e => {
            e.preventDefault();
            e.stopPropagation();
            togglePin(projectId);
            closeMenu(menu, trigger);
          },
          keydown: e => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            e.preventDefault();
            e.stopImmediatePropagation();
            item.click();
          }
        }
      }, [pinSvg(isPinned), ctx.el('span', { class: 'ptmod-plus-sidebar-tree-menu-label', text: label(isPinned) })]));
      item.className = reference.className;
      item.classList.add(`${P}-menu-item`);
      menu.prepend(item);
    }
  }

  function sync() {
    frame = 0;
    if (disposed) return;
    const lists = new Set();
    for (const header of document.querySelectorAll('[data-testid="project-header"]')) {
      if (foreign(header)) continue;
      const list = header.closest('[data-index]')?.parentElement;
      if (list) lists.add(list);
    }
    for (const list of lists) syncList(list);
    for (const row of [...marked]) {
      if (!row.isConnected) marked.delete(row);
      else if (![...lists].some(list => list.contains(row))) unmark(row);
    }
    for (const row of [...shifted]) if (!row.isConnected) shifted.delete(row);
    syncMenus();
  }

  function schedule() {
    if (frame || disposed) return;
    frame = requestAnimationFrame(sync);
  }

  function unmark(row) {
    row.removeAttribute(ROLE);
    row.removeAttribute(PINNED);
    marked.delete(row);
  }

  const watched = '[data-index],[data-testid="project-header"],[data-testid="project-header-actions"],[role="menu"]';
  const ownNode = node => node.nodeType === 1 && node.hasAttribute('data-ptmod-plus');
  ctx.observe(document.body, records => {
    const relevant = records.some(r => {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!target || target.closest(FOREIGN)) return false;
      if (r.type === 'attributes') {
        if (r.attributeName === 'style') return target.hasAttribute('data-index');
        return true;
      }
      const changed = [...r.addedNodes, ...r.removedNodes];
      if (changed.length && changed.every(ownNode)) return false;
      return !!target.closest(watched) || changed.some(n => n.nodeType === 1 && (n.matches(watched) || n.querySelector(watched)));
    });
    if (relevant) schedule();
  }, { childList: true, subtree: true, attributes: true, attributeFilter: ['style', 'data-index', 'aria-expanded', 'data-sidebar-section-drop-id', 'aria-labelledby'] });

  ctx.onOptions(next => {
    options = next || {};
    paintCss();
    schedule();
  });
  ctx.onEvent('changed', next => {
    if (Array.isArray(next?.pinned)) {
      pinned = next.pinned;
      schedule();
    }
  });
  ctx.call('get').then(next => {
    if (disposed || !Array.isArray(next?.pinned)) return;
    pinned = next.pinned;
    schedule();
  }).catch(() => {});

  ctx.cleanup(() => {
    disposed = true;
    if (frame) cancelAnimationFrame(frame);
    frame = 0;
    for (const row of shifted) row.style.translate = '';
    shifted.clear();
    for (const row of [...marked]) unmark(row);
    document.querySelectorAll(`[data-ptmod-plus="sidebar-tree"]`).forEach(n => n.remove());
  });

  paintCss();
  sync();
});
