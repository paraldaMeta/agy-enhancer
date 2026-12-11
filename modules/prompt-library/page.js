// Adapted from imhanjie/agy-theme-pure prompts.js and sidebar.css#.agy-prompts-*
// (MIT, Copyright (c) 2026 imhanjie).
globalThis.__ptmodPlus.define('prompt-library', ctx => {
  const P = 'ptmod-plus-prompt-library';
  const BOX = '[data-testid="agent-input-box"]';
  const EDITOR = '[contenteditable="true"][data-lexical-editor="true"]';
  const MODE = '[data-testid="permissions-selector-trigger"]';
  const FOOTER_LEFT = '.agy-composer-footer > div:first-child';
  const PT = '[data-agy-powertools-root],[data-agy-management-page],[data-agy-ext-root="agy-powertools"]';
  const ICONS = {
    bulb: 'M8 2a4.6 4.6 0 0 0-4.6 4.6c0 1.5.7 2.6 1.7 3.7.6.6.9 1.1 1 1.8h3.8c.1-.7.4-1.2 1-1.8 1-1.1 1.7-2.2 1.7-3.7A4.6 4.6 0 0 0 8 2ZM6.6 14h2.8',
    edit: 'm2.5 13.5.8-3.4 7.4-7.4a1.84 1.84 0 0 1 2.6 2.6l-7.4 7.4-3.4.8Zm6.8-9.4 2.6 2.6',
    delete: 'M2.5 4.5h11M6 4.5v-.9A1.1 1.1 0 0 1 7.1 2.5h1.8A1.1 1.1 0 0 1 10 3.6v.9m-6.2 0 .55 7.6a1.5 1.5 0 0 0 1.5 1.4h4.3a1.5 1.5 0 0 0 1.5-1.4l.55-7.6M6.7 7.1v3.7m2.6-3.7v3.7'
  };
  const T = {
    title: { 'zh-CN': '常用提示词', 'zh-TW': '常用提示詞', en: 'Saved prompts' },
    add: { 'zh-CN': '新增', 'zh-TW': '新增', en: 'Add' },
    addTitle: { 'zh-CN': '新增提示词', 'zh-TW': '新增提示詞', en: 'New prompt' },
    editTitle: { 'zh-CN': '编辑提示词', 'zh-TW': '編輯提示詞', en: 'Edit prompt' },
    edit: { 'zh-CN': '编辑', 'zh-TW': '編輯', en: 'Edit' },
    delete: { 'zh-CN': '删除', 'zh-TW': '刪除', en: 'Delete' },
    confirmDelete: { 'zh-CN': '删除这条提示词？', 'zh-TW': '刪除這則提示詞？', en: 'Delete this prompt?' },
    cancel: { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Cancel' },
    save: { 'zh-CN': '保存', 'zh-TW': '儲存', en: 'Save' },
    placeholder: { 'zh-CN': '输入要保存的提示词…', 'zh-TW': '輸入要儲存的提示詞…', en: 'Type the prompt to save…' },
    empty: { 'zh-CN': '还没有保存的提示词。', 'zh-TW': '尚未儲存任何提示詞。', en: 'No saved prompts yet.' },
    insert: { 'zh-CN': '插入到输入框', 'zh-TW': '插入到輸入框', en: 'Insert into the message box' },
    error: { 'zh-CN': '操作失败，提示词可能已在别处修改，列表已刷新。', 'zh-TW': '操作失敗，提示詞可能已在別處修改，清單已重新整理。', en: 'That did not work; the prompt may have changed elsewhere. The list was refreshed.' },
    offline: { 'zh-CN': '无法连接 Plus 侧车。', 'zh-TW': '無法連線 Plus 側車。', en: 'The Plus sidecar is not reachable.' }
  };
  const t = key => ctx.t(T[key]);

  const bulbs = new Map();
  const carets = new WeakMap();
  let items = null;
  let active = null;
  let view = 'list';
  let busy = false;
  let queued = false;
  let disposed = false;

  ctx.style(`
.${P}-bulb{flex:none;display:inline-grid;place-items:center;width:28px;height:28px;padding:0;border:0;border-radius:50%;background:transparent;color:var(--muted-foreground,currentColor);cursor:pointer}
.${P}-bulb:hover,.${P}-bulb[aria-expanded="true"]{color:var(--foreground,currentColor);background:color-mix(in srgb,var(--foreground,#888) 9%,transparent)}
.${P}-bulb:focus-visible{outline:2px solid var(--ring,currentColor);outline-offset:-2px}
.${P}-panel{position:fixed;z-index:2147483000;display:flex;flex-direction:column;gap:8px;box-sizing:border-box;width:min(320px,calc(100vw - 12px));overflow:auto;padding:10px;border:1px solid var(--border,rgba(128,128,128,.3));border-radius:14px;background:var(--popover,var(--background,#222));color:var(--popover-foreground,var(--foreground,#eee));box-shadow:0 6px 24px #0003;font:400 13px/1.45 system-ui,-apple-system,sans-serif}
.${P}-panel[hidden]{display:none}
.${P}-panel:focus{outline:none}
.${P}-panel :is(.${P}-head,.${P}-foot,.${P}-row){display:flex;align-items:center;gap:4px}
.${P}-head{justify-content:space-between;padding-inline:4px}
.${P}-head strong{font-weight:600}
.${P}-foot{justify-content:flex-end}
.${P}-panel button{padding:5px 8px;border:0;border-radius:7px;cursor:pointer;color:inherit;background:transparent;font:inherit}
.${P}-panel button:hover{background:color-mix(in srgb,var(--foreground,#888) 9%,transparent)}
.${P}-panel button:disabled{opacity:.45;cursor:default}
.${P}-panel button:focus-visible{outline:2px solid var(--ring,currentColor);outline-offset:-2px}
.${P}-foot .${P}-primary{background:var(--primary,#eee);color:var(--primary-foreground,#222)}
.${P}-icon{display:grid!important;padding:5px!important;color:var(--muted-foreground,#999)!important}
@media (hover:hover) and (pointer:fine){.${P}-row:not(:hover):not(:focus-within) > .${P}-icon{visibility:hidden}}
.${P}-entry{flex:1;min-width:0;text-align:start;overflow:hidden;white-space:nowrap;text-overflow:ellipsis}
.${P}-list{display:flex;flex-direction:column;overflow-y:auto}
.${P}-panel textarea{flex:none;box-sizing:border-box;width:100%;height:110px;resize:vertical;padding:8px;border:1px solid var(--border,rgba(128,128,128,.3));border-radius:8px;color:inherit;background:var(--background,transparent);font:inherit}
.${P}-panel textarea:focus{outline:none;border-color:var(--ring,var(--muted-foreground,#888))}
.${P}-note{margin:0;padding:2px 4px;color:var(--muted-foreground,#999)}
.${P}-preview{max-height:6em;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
`);

  const icon = name => ctx.el('svg:svg', { width: '16', height: '16', viewBox: '0 0 16 16', fill: 'none', stroke: 'currentColor', 'stroke-width': '1.1', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' },
    [ctx.el('svg:path', { d: ICONS[name] })]);
  const foreign = node => !!node?.closest?.(PT);

  const panel = ctx.root('panel');
  panel.classList.add(`${P}-panel`);
  panel.id = `${P}-panel`;
  panel.setAttribute('role', 'dialog');
  panel.tabIndex = -1;
  panel.hidden = true;

  function rememberCaret(editor) {
    if (!editor) {
      const selection = window.getSelection();
      if (!selection?.rangeCount) return;
      const node = selection.getRangeAt(0).commonAncestorContainer;
      editor = (node.nodeType === 1 ? node : node.parentElement)?.closest(EDITOR);
    }
    const lexical = editor?.__lexicalEditor;
    const state = lexical?.getEditorState?.();
    if (!state || !editor.closest(BOX)) return;
    try {
      state.read(() => {
        const selected = state._selection;
        if (!selected?.anchor || !selected.focus) return;
        const end = selected.isBackward() ? selected.anchor : selected.focus;
        carets.set(editor, { key: end.key, offset: end.offset });
      });
    } catch {}
  }

  // A collapsed Lexical selection keeps both sides of the draft (mentions included);
  // insertRawText turns newlines and tabs into real nodes in a single undo step.
  function insert(text) {
    const target = active;
    close(false);
    if (!target?.editor?.isConnected) return;
    const { editor } = target;
    const lexical = editor.__lexicalEditor;
    editor.focus({ preventScroll: true });
    if (lexical?.update && lexical.isEditable?.() !== false) {
      const caret = carets.get(editor);
      lexical.update(() => {
        const nodes = lexical.getEditorState()._nodeMap;
        const node = caret && nodes.get(caret.key);
        let selection;
        if (node?.select) {
          const length = node.getChildrenSize?.() ?? node.getTextContentSize();
          const offset = Math.min(caret.offset, length);
          selection = node.select(offset, offset);
        } else selection = nodes.get('root').selectEnd();
        selection.insertRawText(text);
      }, { tag: 'history-push', discrete: true });
      rememberCaret(editor);
      return;
    }
    try { document.execCommand('insertText', false, text); } catch {}
  }

  function button(text, onClick, cls) {
    return ctx.el('button', { type: 'button', class: cls, text, on: { click: onClick } });
  }
  function iconButton(name, label, onClick) {
    return ctx.el('button', { type: 'button', class: `${P}-icon`, title: label, 'aria-label': label, on: { click: onClick } }, [icon(name)]);
  }
  function head(title, extra) {
    panel.replaceChildren(ctx.el('div', { class: `${P}-head` }, [ctx.el('strong', { text: title }), extra || null]));
  }
  function note(key) {
    let el = panel.querySelector(`.${P}-status`);
    if (!el) {
      el = ctx.el('p', { class: `${P}-note ${P}-status`, role: 'status' });
      panel.append(el);
    }
    el.textContent = t(key);
  }

  function renderList() {
    view = 'list';
    panel.setAttribute('aria-label', t('title'));
    head(t('title'), button(t('add'), () => renderEdit(null), `${P}-add`));
    const list = ctx.el('div', { class: `${P}-list` });
    for (const item of items || []) {
      list.append(ctx.el('div', { class: `${P}-row` }, [
        ctx.el('button', { type: 'button', class: `${P}-entry`, title: item.text, 'aria-label': `${t('insert')}: ${item.text.slice(0, 80)}`, text: item.text.replace(/\s+/g, ' ').trim(), on: { click: () => insert(item.text) } }),
        iconButton('edit', t('edit'), () => renderEdit(item)),
        iconButton('delete', t('delete'), () => renderDelete(item))
      ]));
    }
    panel.append(list);
    if (items && !items.length) note('empty');
  }

  function footer(primaryText, commit) {
    const save = button(primaryText, commit, `${P}-primary`);
    panel.append(ctx.el('div', { class: `${P}-foot` }, [button(t('cancel'), () => { renderList(); focusFirst(); }), save]));
    return save;
  }

  function renderEdit(item) {
    view = 'edit';
    head(t(item ? 'editTitle' : 'addTitle'));
    const field = ctx.el('textarea', { class: `${P}-field`, 'aria-label': t(item ? 'editTitle' : 'addTitle'), placeholder: t('placeholder') });
    field.value = item?.text ?? '';
    panel.append(field);
    const save = footer(t('save'), () => commit(item ? 'edit' : 'add', item, field.value));
    const validate = () => { save.disabled = busy || !field.value.trim(); };
    field.addEventListener('input', validate);
    field.addEventListener('keydown', e => {
      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !save.disabled) {
        e.preventDefault();
        save.click();
      }
    });
    validate();
    field.focus();
  }

  function renderDelete(item) {
    view = 'delete';
    head(t('confirmDelete'));
    panel.append(ctx.el('p', { class: `${P}-note ${P}-preview`, text: item.text }));
    footer(t('delete'), () => commit('delete', item)).focus();
  }

  async function commit(action, item, text) {
    if (busy) return;
    busy = true;
    const submit = panel.querySelector(`.${P}-primary`);
    if (submit) submit.disabled = true;
    try {
      const res = await ctx.call(action, { id: item?.id, previous: item?.text, text });
      if (disposed) return;
      if (Array.isArray(res?.items)) items = res.items;
      busy = false;
      if (active) {
        renderList();
        focusFirst();
      }
    } catch (err) {
      busy = false;
      if (disposed) return;
      if (submit) submit.disabled = false;
      const offline = /timeout|bridge/i.test(String(err?.message || err));
      note(offline ? 'offline' : 'error');
      if (!offline) refreshItems(false);
    }
  }

  function refreshItems(rerender = true) {
    return ctx.call('list').then(res => {
      if (disposed || !Array.isArray(res?.items)) return;
      const changed = JSON.stringify(res.items) !== JSON.stringify(items);
      items = res.items;
      if (active && view === 'list' && (changed || rerender)) {
        const focused = panel.contains(document.activeElement);
        renderList();
        if (focused) focusFirst();
      }
    }).catch(() => {
      if (!disposed && active && view === 'list') note('offline');
    });
  }

  function focusFirst() {
    (panel.querySelector(`.${P}-entry`) || panel.querySelector(`.${P}-add`) || panel).focus({ preventScroll: true });
  }

  function position() {
    if (!active) return;
    const rect = active.bulb.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const above = rect.top - 12;
    const below = vh - rect.bottom - 12;
    const up = above >= 230 || above >= below;
    const width = panel.offsetWidth || 320;
    panel.style.maxHeight = Math.max(120, up ? above : below) + 'px';
    panel.style.left = Math.max(6, Math.min(rect.left, vw - width - 6)) + 'px';
    panel.style.top = up ? 'auto' : rect.bottom + 6 + 'px';
    panel.style.bottom = up ? vh - rect.top + 6 + 'px' : 'auto';
  }

  function open(bulb, editor) {
    active = { bulb, editor };
    bulb.setAttribute('aria-expanded', 'true');
    renderList();
    panel.hidden = false;
    position();
    if (items) focusFirst();
    else panel.focus({ preventScroll: true });
    refreshItems(false);
  }

  function close(restoreFocus = true) {
    if (!active) return;
    const { bulb } = active;
    active = null;
    panel.hidden = true;
    panel.replaceChildren();
    bulb.setAttribute('aria-expanded', 'false');
    if (restoreFocus && bulb.isConnected) bulb.focus({ preventScroll: true });
  }

  function attach(box, anchor, before) {
    const label = t('title');
    const bulb = ctx.mark(ctx.el('button', {
      type: 'button',
      class: `${P}-bulb`,
      title: label,
      'aria-label': label,
      'aria-haspopup': 'dialog',
      'aria-expanded': 'false',
      on: {
        mousedown: e => {
          rememberCaret(box.querySelector(EDITOR));
          e.preventDefault();
        },
        click: e => {
          e.preventDefault();
          e.stopPropagation();
          if (active?.bulb === bulb) {
            close();
            return;
          }
          close(false);
          const editor = box.querySelector(EDITOR);
          if (!editor) return;
          if (!carets.has(editor)) rememberCaret(editor);
          open(bulb, editor);
        }
      }
    }, [icon('bulb')]));
    bulb.setAttribute('aria-controls', panel.id);
    if (before) anchor.before(bulb);
    else anchor.prepend(bulb);
    return bulb;
  }

  function refresh() {
    if (disposed) return;
    for (const [box, bulb] of bulbs) {
      if (!box.isConnected || !box.contains(bulb)) {
        if (active?.bulb === bulb) close(false);
        bulb.remove();
        bulbs.delete(box);
      }
    }
    for (const box of document.querySelectorAll(BOX)) {
      if (bulbs.has(box) || foreign(box) || !box.querySelector(EDITOR)) continue;
      const mode = box.querySelector(MODE);
      if (mode && !foreign(mode)) {
        bulbs.set(box, attach(box, mode, true));
        continue;
      }
      const left = box.querySelector(FOOTER_LEFT);
      if (left && !foreign(left)) bulbs.set(box, attach(box, left, false));
    }
  }

  function schedule() {
    if (queued || disposed) return;
    queued = true;
    queueMicrotask(() => {
      queued = false;
      refresh();
    });
  }

  const ownNode = node => node.nodeType === 1 && node.hasAttribute('data-ptmod-plus');
  ctx.observe(document.body, records => {
    const relevant = records.some(r => {
      const target = r.target.nodeType === 1 ? r.target : r.target.parentElement;
      if (!target || target.closest(EDITOR)) return false;
      const changed = [...r.addedNodes, ...r.removedNodes];
      return !(changed.length && changed.every(ownNode));
    });
    if (relevant) schedule();
  });

  panel.addEventListener('keydown', e => {
    e.stopPropagation();
    if (e.key === 'Escape') {
      e.preventDefault();
      close();
    }
  });
  ctx.on(document, 'pointerdown', e => {
    if (!active) return;
    const target = e.target;
    if (panel.contains(target) || active.bulb.contains(target)) return;
    close(false);
  }, true);
  ctx.on(document, 'focusout', e => {
    if (e.target?.nodeType === 1 && e.target.matches(EDITOR)) rememberCaret(e.target);
  }, true);
  ctx.on(window, 'resize', position);
  ctx.on(window, 'scroll', position, { capture: true, passive: true });
  ctx.on(window, 'popstate', () => close(false));
  ctx.onEvent('changed', res => {
    if (!Array.isArray(res?.items)) return;
    items = res.items;
    if (active && view === 'list' && !busy) renderList();
  });

  ctx.cleanup(() => {
    disposed = true;
    active = null;
    for (const bulb of bulbs.values()) bulb.remove();
    bulbs.clear();
    document.querySelectorAll('[data-ptmod-plus="prompt-library"]').forEach(n => n.remove());
  });

  refresh();
  refreshItems(false);
});
