// Ported from https://github.com/0DNANCY/agy-claude-style ui-rewind.js
// MIT License, Copyright (c) 2026 0DNANCY
globalThis.__ptmodPlus.define('rewind', ctx => {
  const P = 'ptmod-plus-rewind';
  const BOX_SEL = '[data-testid="agent-input-box"]';
  const EDITOR_SEL = `${BOX_SEL} [contenteditable="true"]`;
  const PANEL_SEL = '[data-testid="conversation-view"]';
  const STEP_SEL = '[data-testid="user-input-step"]';
  const SUBAGENT_SEL = '[data-testid="subagent-tab-conversation"], [data-testid="subagent-tab-composer"],' + ctx.foreignSelector;
  const PT_ROOT_SEL = ctx.foreignSelector;
  const OVERLAY_SEL = [
    '[role="dialog"]', '[role="alertdialog"]', '[role="menu"]', '[role="listbox"]',
    '[data-radix-popper-content-wrapper]',
    '[data-agy-powertools-root*="modal"]', '[data-agy-powertools-root*="menu"]',
    '[data-agy-powertools-root*="popover"]', '[data-agy-powertools-root*="picker"]',
    '[data-agy-powertools-root*="dialog"]', '[data-agy-management-page]'
  ].join(', ');
  const MENTION_SEL = '[data-lexical-decorator], [data-mention], [data-type="mention"], [data-testid*="mention"], [class*="mention"]';
  const DOUBLE_ESC_MS = 650;
  const PENDING_TTL_MS = 2500;
  const PAGE_STEP = 5;

  // Native English plus Powertools' zh-CN strings and their zh-TW conversion.
  const UNDO_DIALOG_TITLES = ['Confirm Undo', '确认撤回', '確認撤回', '确认撤销', '確認撤銷', '確認復原', '確認還原'];
  const CONFIRM_LABELS = ['Confirm', '确认', '確認', '确定', '確定'];
  const CANCEL_LABELS = ['Cancel', '取消'];
  const UNDO_POINT_RE = /undo to (this point|here)|撤回到此|撤销到此|撤銷到此|復原到此|還原到此|还原到此/i;
  const UNDO_WORD_RE = /\bundo\b|撤回|撤销|撤銷|復原/i;

  const S = {
    title: { 'zh-CN': '回退', 'zh-TW': '回退', en: 'Rewind' },
    step1Sub: { 'zh-CN': '选择要回退到的消息节点（将恢复至发送该消息之前）：', 'zh-TW': '選擇要回退到的訊息節點（將還原至傳送該訊息之前）：', en: 'Restore the code and/or conversation to the point before…' },
    step2Sub: { 'zh-CN': '确认要恢复到发送以下消息之前的状态：', 'zh-TW': '確認要還原到傳送以下訊息之前的狀態：', en: 'Confirm you want to restore to the point before you sent this message:' },
    step1Hint: { 'zh-CN': 'Enter 继续 · Esc 取消', 'zh-TW': 'Enter 繼續 · Esc 取消', en: 'Enter to continue · Esc to cancel' },
    step2Hint: { 'zh-CN': 'Enter 确认 · Esc 返回/取消', 'zh-TW': 'Enter 確認 · Esc 返回/取消', en: 'Enter to confirm · Esc to cancel' },
    current: { 'zh-CN': '（当前）', 'zh-TW': '（目前）', en: '(current)' },
    noCode: { 'zh-CN': '无代码更改', 'zh-TW': '無程式碼變更', en: 'No code changes' },
    empty: { 'zh-CN': '当前会话暂无可回退的用户消息。', 'zh-TW': '目前對話暫無可回退的使用者訊息。', en: 'Nothing to rewind to yet.' },
    optBoth: { 'zh-CN': '回退代码和对话', 'zh-TW': '還原程式碼與對話', en: 'Restore code and conversation' },
    optChat: { 'zh-CN': '仅回退对话', 'zh-TW': '僅還原對話', en: 'Restore conversation only' },
    optCode: { 'zh-CN': '仅回退代码', 'zh-TW': '僅還原程式碼', en: 'Restore code only' },
    optCancel: { 'zh-CN': '取消', 'zh-TW': '取消', en: 'Never mind' },
    descBoth: { 'zh-CN': '此消息及之后的对话内容将被移除，并恢复到输入框。', 'zh-TW': '此訊息及之後的對話內容將被移除，並還原到輸入框。', en: 'This message and everything after it will be removed, and the prompt will be restored.' },
    descKeep: { 'zh-CN': '对话内容将保持不变。', 'zh-TW': '對話內容將保持不變。', en: 'The conversation will be unchanged.' },
    codeRestored: { 'zh-CN': '代码更改将被恢复。', 'zh-TW': '程式碼變更將被還原。', en: 'The code will be restored.' },
    codeUnchanged: { 'zh-CN': '代码将保持不变。', 'zh-TW': '程式碼將保持不變。', en: 'The code will be unchanged.' },
    codeNone: { 'zh-CN': '代码未发生更改（无文件或代码行将被取消）。', 'zh-TW': '程式碼未發生變更（無檔案或程式碼行將被取消）。', en: 'The code has not changed (nothing will be restored).' },
    checking: { 'zh-CN': '正在统计受影响的文件与代码行数…', 'zh-TW': '正在統計受影響的檔案與程式碼行數…', en: 'Checking affected files and line counts…' },
    skipDelete: { 'zh-CN': '部分新建文件需通过「回退代码和对话」才能自动删除，其余修改已恢复。', 'zh-TW': '部分新建檔案需透過「還原程式碼與對話」才能自動刪除，其餘修改已還原。', en: 'Newly created files require "Restore code and conversation" to delete; modified files were restored.' },
    back: { 'zh-CN': '← 返回', 'zh-TW': '← 返回', en: '← Back' },
    codeFailed: { 'zh-CN': '仅回退代码失败', 'zh-TW': '僅還原程式碼失敗', en: 'Failed to revert code changes' },
    noTarget: { 'zh-CN': '找不到这条消息对应的原生撤回入口，未做任何改动。', 'zh-TW': '找不到這則訊息對應的原生撤回入口，未做任何變更。', en: 'Could not find the native undo control for this message. Nothing was changed.' },
    close: { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Close' }
  };
  const tr = key => ctx.t(S[key]);
  const lang = () => String(ctx.lang || 'en');
  const opts = () => ({
    doubleEsc: ctx.options?.doubleEsc !== false,
    mode: ['picker', 'auto-conversation', 'auto-both'].includes(ctx.options?.undoConfirmMode) ? ctx.options.undoConfirmMode : 'picker'
  });

  let dead = false;
  const timers = new Set();
  const later = (ms, fn) => {
    const h = setTimeout(() => {
      timers.delete(h);
      if (!dead) fn();
    }, ms);
    timers.add(h);
    return h;
  };
  const cancel = h => {
    if (!h) return;
    clearTimeout(h);
    timers.delete(h);
  };

  // ── text helpers ─────────────────────────────────────────────────────────
  const preservePromptText = s => String(s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\r\n?/g, '\n').replace(/\u00A0/g, ' ').trim();
  const compactCompare = s => String(s || '').replace(/[\u200B-\u200D\uFEFF\s]+/g, '');
  const normTxt = s => String(s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').replace(/\s+/g, ' ').trim();
  const asMention = s => {
    const t = normTxt(s);
    return !t ? '' : t.startsWith('@') ? t : `@${t}`;
  };
  const baseName = s => {
    const clean = String(s || '').split(/[?#]/)[0].replace(/[\\/]+$/, '');
    const parts = clean.split(/[\\/]/);
    return parts[parts.length - 1] || clean;
  };

  const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'PRE', 'BLOCKQUOTE', 'SECTION', 'ARTICLE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'TR']);

  function isMentionChip(el) {
    if (!el.matches?.(MENTION_SEL)) return false;
    const text = normTxt(el.textContent);
    return text.length > 0 && text.length <= 160 && !el.querySelector('p, div, li, pre, br');
  }

  function stepPromptText(stepEl) {
    if (!stepEl) return '';
    const parts = [];
    const endsWithBreak = () => !parts.length || String(parts[parts.length - 1]).endsWith('\n');
    const walk = node => {
      if (node.nodeType === 3) {
        parts.push(node.nodeValue || '');
        return;
      }
      if (node.nodeType !== 1) return;
      const tag = String(node.tagName || '').toUpperCase();
      if (tag === 'BUTTON' || tag === 'STYLE' || tag === 'SCRIPT') return;
      if (node.closest?.('[data-ptmod-plus]') || node.matches?.(PT_ROOT_SEL)) return;
      if (tag === 'BR') {
        parts.push('\n');
        return;
      }
      if (isMentionChip(node)) {
        parts.push(asMention(node.textContent));
        return;
      }
      const isBlock = BLOCK_TAGS.has(tag);
      if (isBlock && !endsWithBreak()) parts.push('\n');
      for (const c of node.childNodes) walk(c);
      if (isBlock && !endsWithBreak()) parts.push('\n');
    };
    walk(stepEl);
    return preservePromptText(parts.join(''));
  }

  function mentionLabel(value, depth = 0) {
    if (!value || typeof value !== 'object' || depth > 3) return '';
    for (const k of ['name', 'label', 'displayName', 'title']) {
      if (typeof value[k] === 'string' && value[k].trim()) return value[k].trim();
    }
    for (const k of ['relativePath', 'path', 'fileUri', 'uri', 'absoluteUri', 'url']) {
      if (typeof value[k] === 'string' && value[k].trim()) return baseName(value[k].trim());
    }
    for (const v of Object.values(value)) {
      const hit = mentionLabel(v, depth + 1);
      if (hit) return hit;
    }
    return '';
  }

  function extractUserStepText(stepItem) {
    const v = stepItem?.step?.value;
    if (!v) return '';
    const items = Array.isArray(v.items) ? v.items : [];
    const joined = items.map(it => {
      const chunk = it?.chunk;
      if (chunk && (chunk.case === 'text' || typeof chunk.value === 'string')) return String(chunk.value ?? '');
      if (typeof it?.value === 'string') return it.value;
      const label = mentionLabel(chunk?.value ?? it);
      return label ? asMention(label) : '';
    }).join('');
    return preservePromptText(joined || v.query || v.userResponse || '');
  }

  const REL_TIME_RE = /(?:\d+\s*(?:秒|分钟|分鐘|小时|小時|天|周|週|个月|個月|年)前|刚刚|剛剛|刚才|剛才|\d+\s*(?:s|sec|secs|m|min|mins|h|hr|hrs|d|day|days|w|wk|wks|mo|y)\s*ago|just\s*now)\s*$/i;
  const stripRelTime = s => normTxt(s).replace(REL_TIME_RE, '').trim();

  function matchDomTurnInTrajectory(fullTurns, domTurns, domTurn) {
    if (!Array.isArray(fullTurns) || !fullTurns.length || !domTurn) return null;
    const domIdx = Array.isArray(domTurns) ? domTurns.indexOf(domTurn) : -1;
    const fromEnd = domIdx >= 0 ? domTurns.length - 1 - domIdx : -1;
    const cleanDom = stripRelTime(domTurn.text);
    const matches = ft => {
      const cleanFt = stripRelTime(ft.text);
      if (!cleanDom || !cleanFt) return false;
      return cleanFt === cleanDom || cleanFt.startsWith(cleanDom.slice(0, 24)) || cleanDom.startsWith(cleanFt.slice(0, 24));
    };
    if (fromEnd >= 0) {
      const expected = fullTurns.length - 1 - fromEnd;
      if (expected >= 0 && expected < fullTurns.length && matches(fullTurns[expected])) return { turn: fullTurns[expected], index: expected };
      for (let offset = 1; offset < fullTurns.length; offset++) {
        for (const cand of [expected - offset, expected + offset]) {
          if (cand >= 0 && cand < fullTurns.length && matches(fullTurns[cand])) return { turn: fullTurns[cand], index: cand };
        }
      }
    }
    for (let i = fullTurns.length - 1; i >= 0; i--) {
      if (matches(fullTurns[i])) return { turn: fullTurns[i], index: i };
    }
    return null;
  }

  function extractStepTimestampMs(stepItem) {
    const ts = stepItem?.metadata?.createdAt || stepItem?.metadata?.timestamp;
    if (!ts) return 0;
    if (typeof ts === 'number') return ts;
    if (typeof ts === 'string') {
      const p = Date.parse(ts);
      return Number.isFinite(p) ? p : 0;
    }
    if (typeof ts.seconds !== 'undefined') return Number(ts.seconds) * 1000;
    return 0;
  }

  function formatShortAge(tsMs) {
    if (!tsMs) return '';
    const sec = Math.max(0, Math.floor((Date.now() - tsMs) / 1000));
    const min = Math.floor(sec / 60);
    const hr = Math.floor(min / 60);
    const day = Math.floor(hr / 24);
    if (lang() === 'zh-CN') return sec < 60 ? `${sec} 秒前` : min < 60 ? `${min} 分钟前` : hr < 24 ? `${hr} 小时前` : `${day} 天前`;
    if (lang() === 'zh-TW') return sec < 60 ? `${sec} 秒前` : min < 60 ? `${min} 分鐘前` : hr < 24 ? `${hr} 小時前` : `${day} 天前`;
    return sec < 60 ? `${sec}s ago` : min < 60 ? `${min}m ago` : hr < 24 ? `${hr}h ago` : `${day}d ago`;
  }

  function formatFilesList(files) {
    if (!files || !files.length) return '';
    const l = lang();
    if (files.length === 1) return files[0];
    if (files.length === 2) return l.startsWith('zh') ? `${files[0]} 和 ${files[1]}` : `${files[0]} and ${files[1]}`;
    if (l === 'zh-CN') return `${files[0]} 等 ${files.length} 个文件`;
    if (l === 'zh-TW') return `${files[0]} 等 ${files.length} 個檔案`;
    return `${files[0]} and ${files.length - 1} other files`;
  }

  function filesChangedLabel(n) {
    const l = lang();
    if (l === 'zh-CN') return `${n} 个文件 `;
    if (l === 'zh-TW') return `${n} 個檔案 `;
    return `${n} files changed `;
  }

  // ── host lookup ──────────────────────────────────────────────────────────
  const isVisible = el => {
    try {
      const cs = getComputedStyle(el);
      if (cs.display === 'none' || cs.visibility === 'hidden') return false;
    } catch {}
    return !el.closest('[hidden], [aria-hidden="true"]');
  };

  function hasOpenOverlay() {
    for (const el of document.querySelectorAll(OVERLAY_SEL)) {
      if (el.closest('[data-ptmod-plus]')) continue;
      if (hiddenDialogs.has(el)) continue;
      if (isVisible(el)) return true;
    }
    return false;
  }

  function activeBox() {
    const own = document.activeElement?.closest?.(BOX_SEL);
    if (own && !own.closest(SUBAGENT_SEL)) return own;
    const boxes = [...document.querySelectorAll(BOX_SEL)].filter(b => !b.closest(SUBAGENT_SEL));
    return boxes.find(b => {
      const r = b.getBoundingClientRect?.();
      return r && r.width > 0 && r.height > 0;
    }) || boxes[0] || null;
  }

  function scopeFor(box) {
    const inPanel = box?.closest?.(PANEL_SEL) || document.activeElement?.closest?.(PANEL_SEL);
    if (inPanel) return inPanel;
    const panels = document.querySelectorAll(PANEL_SEL);
    return panels.length === 1 ? panels[0] : document;
  }

  function fiberOf(el) {
    try {
      const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
      return key ? el[key] : null;
    } catch {
      return null;
    }
  }

  function findFiberApis(scope = document) {
    const anchors = [
      ...(scope !== document && scope.matches?.(PANEL_SEL) ? [scope] : []),
      ...scope.querySelectorAll(`${STEP_SEL}, ${PANEL_SEL}, ${BOX_SEL}`)
    ];
    let svc = null;
    let stepHandler = null;
    for (const el of anchors) {
      for (let f = fiberOf(el), guard = 0; f && guard < 400; f = f.return, guard++) {
        for (let d = f.dependencies?.firstContext; d; d = d.next) {
          const v = d.memoizedValue;
          if (!v || typeof v !== 'object') continue;
          if (!svc && typeof v.getCascadeTrajectory === 'function') svc = v;
          if (!stepHandler && v.stepHandler && typeof v.stepHandler.revertToIndex === 'function') stepHandler = v.stepHandler;
        }
        if (svc && stepHandler) break;
      }
      if (svc && stepHandler) break;
    }
    return { svc, stepHandler };
  }

  function findComposerMountSlot(box) {
    if (!box) return null;
    const card = box.querySelector('.surface-composer-card');
    if (card && card.parentElement) return { parent: card.parentElement, before: card, box };
    return { parent: box, before: box.firstChild || null, box };
  }

  function resolveCascadeId(box) {
    const targets = [box, box?.closest?.(PANEL_SEL), scopeFor(box) !== document ? scopeFor(box) : null, document.querySelector(PANEL_SEL)].filter(Boolean);
    for (const el of targets) {
      const attr = el.getAttribute?.('data-cascade-id');
      if (attr) return attr;
      for (let f = fiberOf(el), guard = 0; f && guard < 400; f = f.return, guard++) {
        for (const src of [f.memoizedProps, f.pendingProps, f.memoizedState]) {
          if (src && typeof src === 'object' && typeof src.cascadeId === 'string' && src.cascadeId) return src.cascadeId;
        }
      }
    }
    const m = String(location?.pathname || '').match(/\/c\/([0-9a-f-]{20,})/i);
    return m ? m[1] : null;
  }

  function findComposerEditor(box) {
    const inBox = box?.querySelector?.('[contenteditable="true"]');
    if (inBox && !ctx.isForeign(inBox)) return inBox;
    const eds = [...document.querySelectorAll(EDITOR_SEL)];
    return eds.find(ed => !ed.closest(SUBAGENT_SEL)) || null;
  }

  const isLexical = ed => {
    if (!ed) return false;
    if (ed.getAttribute?.('data-lexical-editor') === 'true') return true;
    try {
      return Object.keys(ed).some(k => k.startsWith('__lexical'));
    } catch {
      return false;
    }
  };

  const isEditable = el => {
    if (!el || el === document.body || el === document.documentElement) return false;
    const tag = String(el.tagName || '').toUpperCase();
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
    if (el.isContentEditable || el.getAttribute?.('contenteditable') === 'true') return true;
    return Boolean(el.closest?.('.monaco-editor, .xterm, [contenteditable="true"]'));
  };

  // ── composer restore ─────────────────────────────────────────────────────
  let restoreRetry = null;

  function selectAll(ed) {
    ed.focus?.();
    let ok = false;
    if (typeof document.execCommand === 'function') {
      try { ok = Boolean(document.execCommand('selectAll', false, null)); } catch {}
    }
    if (!ok) {
      const sel = window.getSelection?.();
      if (sel && document.createRange) {
        const range = document.createRange();
        range.selectNodeContents(ed);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    }
  }

  function exec(cmd, value) {
    if (typeof document.execCommand !== 'function') return false;
    try { return Boolean(document.execCommand(cmd, false, value)); } catch { return false; }
  }

  function insertLines(text) {
    const lines = text.split('\n');
    let ok = true;
    lines.forEach((line, i) => {
      if (!ok) return;
      if (i > 0) ok = exec('insertLineBreak') || exec('insertText', '\n');
      if (ok && line) ok = exec('insertText', line);
    });
    return ok;
  }

  function writeDomFallback(ed, text) {
    const nodes = [];
    text.split('\n').forEach((line, i) => {
      if (i > 0) nodes.push(document.createElement('br'));
      if (line) nodes.push(document.createTextNode(line));
    });
    ed.replaceChildren(...nodes);
    try {
      ed.dispatchEvent(new InputEvent('input', { bubbles: true, data: text, inputType: 'insertText' }));
    } catch {
      ed.dispatchEvent(new Event('input', { bubbles: true }));
    }
  }

  function fillComposerText(box, text) {
    const ed = findComposerEditor(box);
    if (!ed) return false;
    if (compactCompare(ed.textContent) === compactCompare(text)) {
      ed.focus?.();
      return true;
    }
    try {
      ed.focus?.();
      if (normTxt(ed.textContent)) {
        selectAll(ed);
        exec('delete');
      }
      const inserted = insertLines(text);
      // Lexical owns its DOM: only fall back to direct DOM writes when nothing was inserted.
      const lexical = isLexical(ed);
      if (!inserted || (!lexical && compactCompare(ed.textContent) !== compactCompare(text)) || (lexical && !normTxt(ed.textContent))) {
        writeDomFallback(ed, text);
      }
      return true;
    } catch {
      return false;
    }
  }

  function restorePrompt(box, promptText, { onlyIfEmpty = false } = {}) {
    const clean = preservePromptText(promptText);
    if (!clean) return;
    cancel(restoreRetry);
    restoreRetry = null;
    const ed = findComposerEditor(box);
    if (ed && compactCompare(ed.textContent) === compactCompare(clean)) return;
    if (onlyIfEmpty && ed && normTxt(ed.textContent)) return;
    fillComposerText(box, clean);
    restoreRetry = later(120, () => {
      restoreRetry = null;
      const cur = findComposerEditor(box?.isConnected ? box : activeBox());
      if (cur && !normTxt(cur.textContent)) fillComposerText(box?.isConnected ? box : activeBox(), clean);
    });
  }

  // ── notice ───────────────────────────────────────────────────────────────
  let noticeEl = null;
  let noticeTimer = null;

  function removeNotice() {
    cancel(noticeTimer);
    noticeTimer = null;
    noticeEl?.remove();
    noticeEl = null;
  }

  function showNotice(msg, box) {
    removeNotice();
    const bar = ctx.mark(ctx.el('div', { class: `${P}-notice`, role: 'status' }, [
      ctx.el('span', { text: msg }),
      ctx.el('button', { type: 'button', class: `${P}-back`, 'aria-label': tr('close'), text: '×', on: { click: removeNotice } })
    ]));
    const slot = findComposerMountSlot(box || activeBox());
    if (slot?.parent?.isConnected) slot.parent.insertBefore(bar, slot.before && slot.before.parentNode === slot.parent ? slot.before : null);
    else document.body.append(bar);
    noticeEl = bar;
    noticeTimer = later(6000, removeNotice);
  }

  // ── native undo dialog ───────────────────────────────────────────────────
  let pendingAction = null;
  let bypassBtn = null;
  const hiddenDialogs = new Map();
  const handledDialogs = new WeakSet();

  function isUndoConfirmDialog(dialog) {
    if (!dialog || dialog.closest('[data-ptmod-plus]') || dialog.closest(PT_ROOT_SEL)) return false;
    const heading = dialog.querySelector('h1, h2, h3, [role="heading"], .font-semibold, .font-medium');
    const title = normTxt(heading ? heading.textContent : '');
    if (title && UNDO_DIALOG_TITLES.some(t => title.includes(t))) return true;
    const full = normTxt(dialog.textContent);
    return UNDO_DIALOG_TITLES.some(t => full.startsWith(t));
  }

  function setCheckbox(cb, desired) {
    if (!cb) return;
    const checked = cb.tagName === 'INPUT' ? Boolean(cb.checked) : cb.getAttribute('aria-checked') === 'true' || cb.getAttribute('data-state') === 'checked';
    if (checked !== Boolean(desired)) cb.click();
  }

  function findConfirmButton(dialog) {
    return [...dialog.querySelectorAll('button')].find(b => {
      if (b.disabled) return false;
      const t = normTxt(b.textContent);
      if (!t || CANCEL_LABELS.some(c => t.includes(c))) return false;
      return CONFIRM_LABELS.some(ok => t.includes(ok));
    });
  }

  function desiredRevertFiles() {
    if (pendingAction && Date.now() <= pendingAction.expiresAt) {
      const revert = pendingAction.revertFiles;
      pendingAction = null;
      return revert;
    }
    pendingAction = null;
    const { mode } = opts();
    if (mode === 'auto-both') return true;
    if (mode === 'auto-conversation') return false;
    return null;
  }

  function unhideDialog(dialog) {
    const prev = hiddenDialogs.get(dialog);
    if (!prev) return;
    hiddenDialogs.delete(dialog);
    if (prev.opacity) dialog.style.opacity = prev.opacity;
    else dialog.style.removeProperty('opacity');
    if (prev.pointerEvents) dialog.style.pointerEvents = prev.pointerEvents;
    else dialog.style.removeProperty('pointer-events');
  }

  function processUndoDialogs() {
    if (dead) return;
    for (const dialog of document.querySelectorAll('[role="dialog"], [role="alertdialog"]')) {
      if (handledDialogs.has(dialog) || !isUndoConfirmDialog(dialog)) continue;
      const revert = desiredRevertFiles();
      if (revert === null) continue;
      handledDialogs.add(dialog);
      hiddenDialogs.set(dialog, { opacity: dialog.style.opacity, pointerEvents: dialog.style.pointerEvents });
      dialog.style.opacity = '0';
      dialog.style.pointerEvents = 'none';
      setCheckbox(dialog.querySelector('input[type="checkbox"], [role="checkbox"], button[aria-checked], [role="switch"]'), revert);
      later(24, () => {
        if (!dialog.isConnected) {
          hiddenDialogs.delete(dialog);
          return;
        }
        const btn = findConfirmButton(dialog);
        if (btn) {
          btn.click();
          later(400, () => {
            if (dialog.isConnected) unhideDialog(dialog);
            else hiddenDialogs.delete(dialog);
          });
        } else unhideDialog(dialog);
      });
    }
  }

  let dialogScan = false;
  ctx.observe(document.body, () => {
    if (dialogScan) return;
    if (opts().mode === 'picker' && !pendingAction) return;
    dialogScan = true;
    queueMicrotask(() => {
      dialogScan = false;
      processUndoDialogs();
    });
  }, { childList: true, subtree: true });

  // ── undo buttons ─────────────────────────────────────────────────────────
  const labelOf = btn => normTxt(btn.getAttribute('aria-label') || btn.getAttribute('title') || btn.textContent || '');

  function stepForButton(btn) {
    const inside = btn.closest(STEP_SEL);
    if (inside) return inside;
    let cur = btn.parentElement;
    for (let depth = 0; depth < 6 && cur; depth++, cur = cur.parentElement) {
      const steps = cur.querySelectorAll(STEP_SEL);
      if (steps.length === 1) return steps[0];
      if (steps.length > 1) break;
    }
    return null;
  }

  function isUndoButton(btn) {
    if (!btn || btn.tagName !== 'BUTTON') return false;
    if (btn.closest('[data-ptmod-plus]') || btn.closest(PT_ROOT_SEL) || btn.closest('[role="dialog"], [role="alertdialog"], [role="menu"]')) return false;
    const label = labelOf(btn);
    if (!label) return false;
    if (UNDO_POINT_RE.test(label)) return true;
    return UNDO_WORD_RE.test(label) && Boolean(stepForButton(btn));
  }

  function undoButtonForStep(stepEl) {
    const inside = [...stepEl.querySelectorAll('button')].find(isUndoButton);
    if (inside) return inside;
    let cur = stepEl.parentElement;
    for (let depth = 0; depth < 4 && cur; depth++, cur = cur.parentElement) {
      if (cur.querySelectorAll(STEP_SEL).length > 1) break;
      const found = [...cur.querySelectorAll('button')].find(isUndoButton);
      if (found) return found;
    }
    return null;
  }

  function collectDomTurns(scope) {
    const steps = [...scope.querySelectorAll(STEP_SEL)].filter(s => !s.closest(SUBAGENT_SEL));
    const allUndo = [...scope.querySelectorAll('button')].filter(isUndoButton);
    const items = [];
    steps.forEach((step, i) => {
      const fullText = stepPromptText(step);
      const text = normTxt(fullText).slice(0, 140) || `#${i + 1}`;
      const undoBtn = undoButtonForStep(step) || (allUndo.length === steps.length ? allUndo[i] : null);
      if (!undoBtn) return;
      let top = i;
      try {
        const r = step.getBoundingClientRect();
        if (r && Number.isFinite(r.top) && (r.top || r.height)) top = r.top;
      } catch {}
      items.push({ domIdx: i, top, text, fullText: fullText || text, undoBtn });
    });
    items.sort((a, b) => (a.top !== b.top ? a.top - b.top : a.domIdx - b.domIdx));
    return items.map((it, idx) => ({ index: idx + 1, text: it.text, fullText: it.fullText, undoBtn: it.undoBtn, isCurrent: false, diffMeta: null }));
  }

  function buildTurnsFromTrajectory(traj, cascadeId, domTurns) {
    const steps = traj?.trajectory?.steps || traj?.response?.trajectory?.steps || [];
    const raw = [];
    steps.forEach((s, i) => {
      if (s?.step?.case !== 'userInput') return;
      const fullText = extractUserStepText(s);
      const text = normTxt(fullText).slice(0, 140) || `#${raw.length + 1}`;
      raw.push({ index: raw.length + 1, stepIndex: i, cascadeId, text, clean: stripRelTime(text), fullText: fullText || text, tsMs: extractStepTimestampMs(s), undoBtn: null, isCurrent: false, diffMeta: null });
    });
    const domClean = domTurns.map(d => stripRelTime(d.text));
    const used = new Set();
    for (let ti = raw.length - 1; ti >= 0; ti--) {
      const t = raw[ti];
      let hit = -1;
      for (let di = domTurns.length - 1; di >= 0; di--) {
        if (!used.has(di) && domClean[di] && t.clean && domClean[di] === t.clean) { hit = di; break; }
      }
      if (hit < 0 && t.clean.length >= 16) {
        const needle = t.clean.slice(0, 32);
        for (let di = domTurns.length - 1; di >= 0; di--) {
          if (!used.has(di) && domClean[di].slice(0, 32) === needle) { hit = di; break; }
        }
      }
      if (hit >= 0) {
        used.add(hit);
        t.undoBtn = domTurns[hit].undoBtn || null;
      }
    }
    return raw.map(({ clean: _c, ...rest }) => rest);
  }

  function turnForUndoButton(btn, scope) {
    const turns = collectDomTurns(scope);
    const matched = turns.find(t => t.undoBtn === btn);
    if (matched) return { turns, turn: matched };
    const step = stepForButton(btn);
    const fullText = step ? stepPromptText(step) : '';
    const text = normTxt(fullText).slice(0, 140);
    return {
      turns,
      turn: { index: Math.max(1, turns.length), text: text || labelOf(btn) || 'Undo', fullText: fullText || text || '', undoBtn: btn, isCurrent: false, diffMeta: null }
    };
  }

  function parsePreviews(previews) {
    if (!Array.isArray(previews)) return null;
    if (!previews.length) return { files: [], additions: 0, deletions: 0, canRestoreCode: false, previews: [] };
    const files = [];
    let additions = 0;
    let deletions = 0;
    for (const p of previews) {
      const uri = String(p?.fileUri || p?.uri || '');
      if (uri) {
        const base = baseName(uri);
        if (base && !files.includes(base)) files.push(base);
      }
      for (const ln of Array.isArray(p?.diff?.lines) ? p.diff.lines : []) {
        if (ln?.type === 1) additions++;
        else if (ln?.type === 2) deletions++;
      }
    }
    return { files, additions, deletions, canRestoreCode: true, previews };
  }

  async function fetchPreviews(cid, revertIdx, scope) {
    const { svc, stepHandler } = findFiberApis(scope);
    if (stepHandler && typeof stepHandler.getRevertPreviews === 'function') return stepHandler.getRevertPreviews(cid, revertIdx);
    if (svc && typeof svc.getRevertPreview === 'function') return svc.getRevertPreview(cid, revertIdx, undefined);
    return undefined;
  }

  // ── picker state ─────────────────────────────────────────────────────────
  let barEl = null;
  let state = null;

  function stepOptions(turn) {
    const canCode = turn?.diffMeta ? Boolean(turn.diffMeta.canRestoreCode) : true;
    const list = canCode
      ? [{ key: 'both', label: tr('optBoth') }, { key: 'conversation', label: tr('optChat') }, { key: 'code', label: tr('optCode') }]
      : [{ key: 'conversation', label: tr('optChat') }];
    list.push({ key: 'nevermind', label: tr('optCancel') });
    return list.map((o, i) => ({ ...o, num: `${i + 1}.` }));
  }

  const currentTurn = () => state?.selectedTurn || state?.turns[state.turnIdx];

  function closePicker() {
    barEl?.remove();
    barEl = null;
    state = null;
  }

  function statSpans(meta) {
    if (!meta || (!meta.files.length && !meta.additions && !meta.deletions)) return [tr('noCode')];
    const out = [];
    if (meta.files.length === 1) out.push(ctx.el('span', { text: `${meta.files[0]} ` }));
    else if (meta.files.length > 1) out.push(ctx.el('span', { text: filesChangedLabel(meta.files.length) }));
    if (meta.additions) out.push(ctx.el('span', { class: `${P}-stat-add`, text: `+${meta.additions}` }));
    if (meta.deletions) out.push(ctx.el('span', { class: `${P}-stat-del`, text: `${meta.additions ? ' ' : ''}-${meta.deletions}` }));
    return out;
  }

  function impactLines(turn, key) {
    const line1 = ctx.el('div', { text: key === 'nevermind' || key === 'code' ? tr('descKeep') : tr('descBoth') });
    if (key === 'nevermind') return [line1];
    if (key === 'conversation') return [line1, ctx.el('div', { text: tr('codeUnchanged') })];
    const meta = turn?.diffMeta;
    let line2;
    if (!meta && !turn?.previewLoaded) line2 = ctx.el('div', { text: tr('checking') });
    else if (meta && !meta.files.length && !meta.additions && !meta.deletions) line2 = ctx.el('div', { text: tr('codeNone') });
    else if (meta) {
      const files = formatFilesList(meta.files);
      const changed = meta.additions + meta.deletions;
      const kids = [];
      if (lang() === 'zh-CN') kids.push(`将恢复 ${files}（`);
      else if (lang() === 'zh-TW') kids.push(`將還原 ${files}（`);
      else kids.push(`${tr('codeRestored').replace(/\.$/, '')}: `);
      if (meta.additions) kids.push(ctx.el('span', { class: `${P}-stat-add`, text: `+${meta.additions}` }));
      if (meta.deletions) kids.push(ctx.el('span', { class: `${P}-stat-del`, text: `${meta.additions ? ' ' : ''}-${meta.deletions}` }));
      if (lang() === 'zh-CN') kids.push(changed ? `，共 ${changed} 行改动）。` : '）。');
      else if (lang() === 'zh-TW') kids.push(changed ? `，共 ${changed} 行變更）。` : '）。');
      else kids.push(changed ? ` in ${files} (${changed} lines).` : ` in ${files}.`);
      line2 = ctx.el('div', {}, kids);
    } else line2 = ctx.el('div', { text: tr('codeRestored') });
    return [line1, line2];
  }

  function renderBody() {
    if (!barEl || !state) return;
    const modal = barEl.querySelector(`.${P}-modal`);
    if (!modal) return;
    const kids = [];
    const real = state.turns.filter(t => !t.isCurrent).length;
    const titleWrap = ctx.el('div', { class: `${P}-title-wrap` });
    if (state.step === 'action' && !state.preselected) {
      titleWrap.append(ctx.el('button', { type: 'button', class: `${P}-back`, text: tr('back'), on: { click: () => { if (state) { state.step = 'select'; renderBody(); } } } }));
    }
    titleWrap.append(ctx.el('div', { class: `${P}-title`, text: tr('title') }));
    kids.push(ctx.el('div', { class: `${P}-header` }, [titleWrap, ctx.el('div', { class: `${P}-count`, text: real ? String(real) : '' })]));
    kids.push(ctx.el('div', { class: `${P}-sub`, text: state.step === 'select' ? tr('step1Sub') : tr('step2Sub') }));

    if (state.step === 'select') {
      const list = ctx.el('div', { class: `${P}-list`, role: 'listbox', 'aria-label': tr('title') });
      if (!real) list.append(ctx.el('div', { class: `${P}-empty`, text: tr('empty') }));
      else {
        state.turns.forEach((turn, idx) => {
          const sel = idx === state.turnIdx;
          const body = ctx.el('div', { class: `${P}-item-body` }, [ctx.el('div', { class: `${P}-item-msg`, text: turn.isCurrent ? tr('current') : turn.text })]);
          if (!turn.isCurrent) body.append(ctx.el('div', { class: `${P}-item-meta` }, turn.diffMeta ? statSpans(turn.diffMeta) : [tr('noCode')]));
          list.append(ctx.el('button', {
            type: 'button',
            class: `${P}-item`,
            role: 'option',
            'aria-selected': sel ? 'true' : 'false',
            'data-selected': sel ? '1' : undefined,
            on: {
              mouseenter: () => {
                if (!state || state.step !== 'select') return;
                state.userHovered = true;
                selectTurn(idx, false);
              },
              click: () => enterAction(turn, idx)
            }
          }, [ctx.el('span', { class: `${P}-caret`, text: sel ? '❯' : '' }), body]));
        });
      }
      kids.push(list, ctx.el('div', { class: `${P}-footer`, text: tr('step1Hint') }));
      modal.replaceChildren(...kids);
      list.querySelector('[data-selected="1"]')?.scrollIntoView?.({ block: 'nearest' });
      return;
    }

    const turn = currentTurn();
    if (turn) {
      const quote = ctx.el('div', { class: `${P}-quote` }, [ctx.el('div', { class: `${P}-quote-text`, text: turn.text })]);
      const age = formatShortAge(turn.tsMs);
      if (age) quote.append(ctx.el('div', { class: `${P}-quote-age`, text: `(${age})` }));
      kids.push(quote);
    }
    const options = stepOptions(turn);
    if (state.actionIdx >= options.length) state.actionIdx = 0;
    kids.push(ctx.el('div', { class: `${P}-impact`, 'aria-live': 'polite' }, impactLines(turn, options[state.actionIdx].key)));
    const list = ctx.el('div', { class: `${P}-list`, role: 'listbox', 'aria-label': tr('title') });
    options.forEach((opt, idx) => {
      const sel = idx === state.actionIdx;
      list.append(ctx.el('button', {
        type: 'button',
        class: `${P}-opt`,
        role: 'option',
        'aria-selected': sel ? 'true' : 'false',
        'data-rewind-opt': opt.key,
        'data-selected': sel ? '1' : undefined,
        on: {
          mouseenter: () => { if (state && state.actionIdx !== idx) selectAction(idx); },
          click: () => execute(opt.key)
        }
      }, [
        ctx.el('span', { class: `${P}-caret`, text: sel ? '❯' : '' }),
        ctx.el('span', { class: `${P}-opt-num`, text: opt.num }),
        ctx.el('span', { class: `${P}-text`, text: opt.label })
      ]));
    });
    kids.push(list, ctx.el('div', { class: `${P}-footer`, text: tr('step2Hint') }));
    modal.replaceChildren(...kids);
  }

  function markSelected(nodes, idx, scroll) {
    nodes.forEach((n, i) => {
      const caret = n.querySelector(`.${P}-caret`);
      if (i === idx) {
        n.setAttribute('data-selected', '1');
        n.setAttribute('aria-selected', 'true');
        if (caret) caret.textContent = '❯';
        if (scroll) n.scrollIntoView?.({ block: 'nearest' });
      } else {
        n.removeAttribute('data-selected');
        n.setAttribute('aria-selected', 'false');
        if (caret) caret.textContent = '';
      }
    });
  }

  function selectTurn(next, scroll = true) {
    if (!barEl || !state || !state.turns.length) return;
    state.turnIdx = Math.max(0, Math.min(state.turns.length - 1, next));
    markSelected(barEl.querySelectorAll(`.${P}-item`), state.turnIdx, scroll);
  }

  function selectAction(next) {
    if (!barEl || !state) return;
    const turn = currentTurn();
    const options = stepOptions(turn);
    state.actionIdx = Math.max(0, Math.min(options.length - 1, next));
    markSelected(barEl.querySelectorAll(`.${P}-opt`), state.actionIdx, false);
    barEl.querySelector(`.${P}-impact`)?.replaceChildren(...impactLines(turn, options[state.actionIdx].key));
  }

  async function hydrateDiffs(turns, cid) {
    const bar = barEl;
    if (!bar || !cid) return;
    const scope = state?.scope || document;
    const { svc, stepHandler } = findFiberApis(scope);
    if (!(stepHandler && typeof stepHandler.getRevertPreviews === 'function') && !(svc && typeof svc.getRevertPreview === 'function')) return;
    for (let i = turns.length - 1; i >= 0; i--) {
      if (dead || barEl !== bar || !state) return;
      const t = turns[i];
      if (t.isCurrent || typeof t.stepIndex !== 'number' || t.previewLoaded) continue;
      try {
        t.diffMeta = parsePreviews(await fetchPreviews(cid, t.stepIndex - 1, scope));
      } catch {}
      t.previewLoaded = true;
      if (dead || barEl !== bar || !state) return;
      if (state.step === 'select') {
        const idx = state.turns.indexOf(t);
        const metas = bar.querySelectorAll(`.${P}-item-meta`);
        const realIdx = state.turns.slice(0, idx).filter(x => !x.isCurrent).length;
        if (idx >= 0 && metas[realIdx]) metas[realIdx].replaceChildren(...statSpans(t.diffMeta));
      } else if (currentTurn() === t) {
        const options = stepOptions(t);
        if (bar.querySelectorAll(`.${P}-opt`).length !== options.length) renderBody();
        else bar.querySelector(`.${P}-impact`)?.replaceChildren(...impactLines(t, options[state.actionIdx]?.key || options[0].key));
      }
    }
  }

  function enterAction(turn, idx) {
    if (!state) return;
    if (!turn || turn.isCurrent) {
      closePicker();
      return;
    }
    if (typeof idx === 'number') state.turnIdx = idx;
    state.selectedTurn = turn;
    state.step = 'action';
    state.actionIdx = 0;
    renderBody();
    const cid = turn.cascadeId || resolveCascadeId(state.box);
    if (!turn.previewLoaded && typeof turn.stepIndex === 'number' && cid) hydrateDiffs([turn], cid);
  }

  function mountPicker(initial) {
    closePicker();
    state = initial;
    const bar = ctx.mark(ctx.el('div', { class: `${P}-bar` }, [ctx.el('div', { class: `${P}-modal` })]));
    const slot = findComposerMountSlot(initial.box);
    if (slot?.parent?.isConnected) slot.parent.insertBefore(bar, slot.before && slot.before.parentNode === slot.parent ? slot.before : null);
    else document.body.append(bar);
    barEl = bar;
    renderBody();
  }

  function loadTrajectory(onTurns) {
    if (!state) return;
    const { box, scope } = state;
    const cid = resolveCascadeId(box);
    const { svc } = findFiberApis(scope);
    if (!cid || !svc || typeof svc.getCascadeTrajectory !== 'function') return;
    const bar = barEl;
    Promise.resolve()
      .then(() => svc.getCascadeTrajectory({ cascadeId: cid }))
      .then(traj => {
        if (dead || barEl !== bar || !state) return;
        onTurns(traj, cid);
      })
      .catch(() => {});
  }

  function openPicker() {
    if (dead) return;
    const box = activeBox();
    const scope = scopeFor(box);
    const domTurns = collectDomTurns(scope);
    const initialTurns = domTurns.length ? [...domTurns, { isCurrent: true, text: '' }] : [];
    const defaultIdx = domTurns.length ? domTurns.length - 1 : 0;
    mountPicker({ step: 'select', turns: initialTurns, turnIdx: defaultIdx, actionIdx: 0, preselected: false, selectedTurn: initialTurns[defaultIdx] || null, box, scope });
    loadTrajectory((traj, cid) => {
      const full = buildTurnsFromTrajectory(traj, cid, domTurns);
      if (!full.length) return;
      const withCurrent = [...full, { isCurrent: true, text: '' }];
      if (state.step === 'action' && state.selectedTurn) {
        const hit = matchDomTurnInTrajectory(full, domTurns, state.selectedTurn) || { turn: full[Math.min(Math.max(0, state.turnIdx || 0), full.length - 1)] };
        if (hit?.turn) {
          const prevBtn = state.selectedTurn.undoBtn || null;
          Object.assign(state.selectedTurn, hit.turn);
          if (!state.selectedTurn.undoBtn && prevBtn) state.selectedTurn.undoBtn = prevBtn;
          state.turns = withCurrent;
          const found = full.indexOf(hit.turn);
          if (found >= 0) state.turnIdx = found;
          hydrateDiffs([state.selectedTurn], cid);
        }
        return;
      }
      if (state.step !== 'select') return;
      const prev = state.turns[state.turnIdx];
      let nextIdx = Math.max(0, full.length - 1);
      if (prev && !prev.isCurrent && (state.userHovered || state.turnIdx !== Math.max(0, domTurns.length - 1))) {
        const hit = matchDomTurnInTrajectory(full, domTurns, prev);
        if (hit) nextIdx = hit.index;
      }
      state.turns = withCurrent;
      state.turnIdx = nextIdx;
      state.selectedTurn = withCurrent[nextIdx];
      renderBody();
      hydrateDiffs(withCurrent, cid);
    });
  }

  function openForButton(btn) {
    if (dead || !btn) return;
    const box = activeBox();
    const scope = btn.closest(PANEL_SEL) || scopeFor(box);
    const { turns, turn } = turnForUndoButton(btn, scope);
    mountPicker({ step: 'action', turns, turnIdx: Math.max(0, turns.indexOf(turn)), actionIdx: 0, preselected: true, selectedTurn: turn, box, scope });
    loadTrajectory((traj, cid) => {
      const full = buildTurnsFromTrajectory(traj, cid, turns);
      const hit = matchDomTurnInTrajectory(full, turns, turn);
      if (!hit) return;
      hit.turn.undoBtn = btn;
      state.selectedTurn = hit.turn;
      const options = stepOptions(hit.turn);
      if (barEl.querySelectorAll(`.${P}-opt`).length !== options.length) renderBody();
      hydrateDiffs([hit.turn], cid);
    });
  }

  // ── actions ──────────────────────────────────────────────────────────────
  async function applyCodeOnly(turn, cid, scope) {
    const { svc } = findFiberApis(scope);
    let previews = turn?.diffMeta?.previews;
    if (!Array.isArray(previews) && typeof turn?.stepIndex === 'number' && cid) previews = await fetchPreviews(cid, turn.stepIndex - 1, scope);
    if (!Array.isArray(previews) || !previews.length || !svc || typeof svc.writeFile !== 'function') return { restored: 0, skipped: [] };
    const enc = typeof TextEncoder === 'function' ? new TextEncoder() : null;
    let restored = 0;
    const skipped = [];
    for (const p of previews) {
      const uri = String(p?.fileUri || p?.uri || '');
      if (!uri) continue;
      if (p?.actionType === 3) {
        skipped.push(baseName(uri) || uri);
        continue;
      }
      const lines = Array.isArray(p?.diff?.lines) ? p.diff.lines : null;
      if (!lines) continue;
      const content = lines.filter(ln => ln?.type !== 2).map(ln => String(ln?.text ?? '')).join('\n');
      await svc.writeFile({ uri, content: enc ? enc.encode(content) : content, overwrite: true });
      restored++;
    }
    return { restored, skipped };
  }

  async function execute(key) {
    if (key === 'nevermind' || !state) {
      closePicker();
      return;
    }
    const turn = currentTurn();
    const { box, scope } = state;
    if (!turn || turn.isCurrent) {
      closePicker();
      return;
    }
    const prompt = turn.fullText || turn.text || '';
    const { svc, stepHandler } = findFiberApis(scope);
    const cid = turn.cascadeId || resolveCascadeId(box);
    closePicker();

    if (key === 'code') {
      try {
        const res = await applyCodeOnly(turn, cid, scope);
        if (res.skipped.length) showNotice(`${tr('skipDelete')} (${res.skipped.join(', ')})`, box);
      } catch (err) {
        showNotice(`${tr('codeFailed')}: ${err?.message || err}`, box);
      }
      return;
    }

    const revertFiles = key === 'both';
    if (typeof turn.stepIndex === 'number' && cid) {
      const revertIdx = turn.stepIndex - 1;
      if (stepHandler && typeof stepHandler.revertToIndex === 'function') {
        try {
          restorePrompt(box, prompt);
          await stepHandler.revertToIndex(cid, revertIdx, { conversationOnly: !revertFiles });
          restorePrompt(box, prompt, { onlyIfEmpty: true });
          return;
        } catch {}
      }
      if (svc && typeof svc.revertToCascadeStep === 'function') {
        try {
          restorePrompt(box, prompt);
          await svc.revertToCascadeStep(cid, revertIdx, undefined, !revertFiles);
          restorePrompt(box, prompt, { onlyIfEmpty: true });
          return;
        } catch {}
      }
    }

    const target = turn.undoBtn;
    if (!target || !target.isConnected) {
      showNotice(tr('noTarget'), box);
      return;
    }
    restorePrompt(box, prompt);
    pendingAction = { revertFiles, expiresAt: Date.now() + PENDING_TTL_MS };
    bypassBtn = target;
    try {
      target.click();
    } finally {
      bypassBtn = null;
    }
    later(30, processUndoDialogs);
  }

  // ── keyboard ─────────────────────────────────────────────────────────────
  let lastEscAt = 0;

  function stop(ev) {
    ev.preventDefault();
    ev.stopPropagation();
    ev.stopImmediatePropagation?.();
  }

  const focusHasText = () => {
    const a = document.activeElement;
    if (!isEditable(a)) return false;
    return 'value' in a && typeof a.value === 'string' ? Boolean(a.value) : Boolean(normTxt(a.textContent));
  };

  function pickerKey(ev) {
    const key = ev.key;
    const plain = !ev.metaKey && !ev.ctrlKey && !ev.altKey && !ev.isComposing;
    if (!plain) return;
    const letterOk = !focusHasText();
    if (state.step === 'select') {
      if (key === 'Escape') { stop(ev); closePicker(); return; }
      if (key === 'ArrowUp' || (letterOk && key === 'k')) { stop(ev); selectTurn(state.turnIdx - 1); return; }
      if (key === 'ArrowDown' || (letterOk && key === 'j')) { stop(ev); selectTurn(state.turnIdx + 1); return; }
      if (key === 'PageUp') { stop(ev); selectTurn(state.turnIdx - PAGE_STEP); return; }
      if (key === 'PageDown') { stop(ev); selectTurn(state.turnIdx + PAGE_STEP); return; }
      if (key === 'Home' || key === 'End') { stop(ev); selectTurn(key === 'Home' ? 0 : state.turns.length - 1); return; }
      if (key === 'Enter' && !ev.shiftKey) {
        stop(ev);
        if (state.turns.length) enterAction(state.turns[state.turnIdx], state.turnIdx);
        else closePicker();
      }
      return;
    }
    if (key === 'Escape') {
      stop(ev);
      if (state.preselected) closePicker();
      else { state.step = 'select'; renderBody(); }
      return;
    }
    if (letterOk && (key === 'Backspace' || key === 'ArrowLeft') && !state.preselected) { stop(ev); state.step = 'select'; renderBody(); return; }
    if (key === 'ArrowUp' || (letterOk && key === 'k')) { stop(ev); selectAction(state.actionIdx - 1); return; }
    if (key === 'ArrowDown' || (letterOk && key === 'j')) { stop(ev); selectAction(state.actionIdx + 1); return; }
    if (letterOk && /^[1-4]$/.test(key)) {
      const picked = stepOptions(currentTurn())[Number(key) - 1];
      if (picked) { stop(ev); execute(picked.key); }
      return;
    }
    if (key === 'Enter' && !ev.shiftKey) {
      stop(ev);
      const options = stepOptions(currentTurn());
      execute((options[state.actionIdx] || options[0]).key);
    }
  }

  function canCaptureEsc(ev) {
    if (ev.target?.closest?.(PT_ROOT_SEL)) return false;
    if (hasOpenOverlay()) return false;
    const a = document.activeElement;
    const composer = a?.closest?.(EDITOR_SEL);
    if (composer) return !normTxt(composer.textContent);
    if (isEditable(a)) return false;
    return Boolean(document.querySelector(`${PANEL_SEL}, ${STEP_SEL}`));
  }

  ctx.on(window, 'keydown', ev => {
    if (dead) return;
    if (barEl && state) {
      if (!barEl.isConnected) closePicker();
      else {
        pickerKey(ev);
        return;
      }
    }
    if (ev.key !== 'Escape') {
      lastEscAt = 0;
      return;
    }
    if (!opts().doubleEsc || ev.defaultPrevented || ev.repeat || ev.isComposing || ev.metaKey || ev.ctrlKey || ev.altKey || ev.shiftKey) {
      lastEscAt = 0;
      return;
    }
    if (!canCaptureEsc(ev)) {
      lastEscAt = 0;
      return;
    }
    const now = Date.now();
    if (lastEscAt && now - lastEscAt <= DOUBLE_ESC_MS) {
      lastEscAt = 0;
      stop(ev);
      openPicker();
      return;
    }
    lastEscAt = now;
  }, true);

  // ── undo click interception ──────────────────────────────────────────────
  function clickedUndoButton(ev) {
    if (opts().mode !== 'picker') return null;
    const btn = ev.target?.closest?.('button');
    if (!btn || btn === bypassBtn) return null;
    return isUndoButton(btn) ? btn : null;
  }
  const blockPointer = ev => {
    if (clickedUndoButton(ev)) stop(ev);
  };
  ctx.on(document, 'pointerdown', blockPointer, true);
  ctx.on(document, 'mousedown', blockPointer, true);
  ctx.on(document, 'click', ev => {
    const btn = clickedUndoButton(ev);
    if (!btn) return;
    stop(ev);
    openForButton(btn);
  }, true);

  ctx.onOptions(() => {
    if (!opts().doubleEsc) lastEscAt = 0;
  });

  ctx.style(`
.${P}-bar,.${P}-notice{--ptmod-plus-rewind-accent:var(--primary,#a78bfa);box-sizing:border-box;width:100%;margin:0 0 8px;display:flex;flex-direction:column;border-radius:10px;border:1px solid color-mix(in srgb,var(--ptmod-plus-rewind-accent) 48%,var(--border,rgba(255,255,255,.14)));background:var(--card,var(--background,#161922));color:var(--foreground,#e6edf3);box-shadow:0 8px 24px rgba(0,0,0,.16);overflow:hidden;font-family:var(--font-sans,system-ui,-apple-system,sans-serif)}
.${P}-notice{flex-direction:row;align-items:center;justify-content:space-between;gap:10px;padding:7px 12px;font-size:12px}
.${P}-modal{width:100%;max-height:360px;display:flex;flex-direction:column}
.${P}-header{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:9px 14px 4px}
.${P}-title-wrap{display:flex;align-items:center;gap:8px}
.${P}-title{font-size:13px;font-weight:700;color:var(--ptmod-plus-rewind-accent)}
.${P}-count{font-size:11px;color:var(--muted-foreground,#8b949e)}
.${P}-sub{padding:2px 14px 8px;font-size:12px}
.${P}-back{padding:2px 7px;border-radius:5px;font-size:11px;border:1px solid var(--border,rgba(255,255,255,.14));background:transparent;color:var(--muted-foreground,#8b949e);cursor:pointer}
.${P}-back:hover{color:inherit;background:color-mix(in srgb,var(--foreground,#fff) 8%,transparent)}
.${P}-quote{margin:0 14px 8px;padding:4px 0 4px 10px;border-left:2px solid var(--border,rgba(255,255,255,.25));font-size:12px;line-height:1.4}
.${P}-quote-text{display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;white-space:pre-wrap}
.${P}-quote-age{font-size:11px;color:var(--muted-foreground,#8b949e);margin-top:2px}
.${P}-list{flex:1;overflow-y:auto;padding:2px 8px 6px;display:flex;flex-direction:column;gap:2px;max-height:230px}
.${P}-empty{padding:16px 12px;text-align:center;font-size:12px;color:var(--muted-foreground,#8b949e)}
.${P}-item,.${P}-opt{width:100%;text-align:left;display:flex;align-items:flex-start;gap:8px;padding:5px 8px;border-radius:6px;border:none;background:transparent;color:inherit;cursor:pointer;font-size:12.5px;line-height:1.35}
.${P}-opt{align-items:baseline}
.${P}-item:hover,.${P}-opt:hover{background:color-mix(in srgb,var(--ptmod-plus-rewind-accent) 8%,transparent)}
.${P}-item[data-selected="1"],.${P}-opt[data-selected="1"]{background:color-mix(in srgb,var(--ptmod-plus-rewind-accent) 14%,transparent)}
.${P}-item[data-selected="1"] .${P}-item-msg,.${P}-opt[data-selected="1"]{color:var(--ptmod-plus-rewind-accent);font-weight:500}
.${P}-item:focus-visible,.${P}-opt:focus-visible,.${P}-back:focus-visible{outline:2px solid var(--ptmod-plus-rewind-accent);outline-offset:1px}
.${P}-item-body{flex:1;min-width:0;display:flex;flex-direction:column}
.${P}-item-msg{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-item-meta{font-size:11px;color:var(--muted-foreground,#8b949e);display:flex;align-items:center;gap:6px}
.${P}-stat-add{color:var(--success,#22c55e)}
.${P}-stat-del{color:var(--error,#ef4444)}
.${P}-opt-num{flex-shrink:0;font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:11.5px;color:var(--muted-foreground,#8b949e);min-width:18px}
.${P}-opt[data-selected="1"] .${P}-opt-num{color:var(--ptmod-plus-rewind-accent)}
.${P}-caret{flex-shrink:0;width:11px;font-weight:700;color:var(--ptmod-plus-rewind-accent);line-height:1.35}
.${P}-text{flex:1;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.${P}-impact{padding:4px 14px 6px;font-size:11.5px;line-height:1.45;color:var(--muted-foreground,#8b949e);display:flex;flex-direction:column}
.${P}-footer{padding:5px 14px 8px;font-size:11px;color:var(--muted-foreground,#8b949e);border-top:1px solid var(--border,rgba(255,255,255,.08))}
`);

  ctx.cleanup(() => {
    dead = true;
    for (const h of timers) clearTimeout(h);
    timers.clear();
    closePicker();
    removeNotice();
    for (const dialog of [...hiddenDialogs.keys()]) unhideDialog(dialog);
    pendingAction = null;
  });
});
