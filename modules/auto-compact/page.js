// Composer lookup / insertion pattern adapted from 0DNANCY/agy-claude-style (features/branch-edit.js, ui-rewind.js; MIT,
// Copyright (c) 2026 0DNANCY) and hongyanmo/agy-beautify (sidecars/beautify_hub/injector.mjs; MIT).
globalThis.__ptmodPlus.define('auto-compact', ctx => {
  const SUBAGENT_SEL = '[data-testid="subagent-tab-conversation"]';
  const UUID_RE = /^[0-9a-f-]{36}$/i;
  const TOAST_TIMEOUT_MS = 90000;
  let disposed = false;
  let toast = null;

  const S = {
    title: { 'zh-CN': '上下文已到压缩阈值', 'zh-TW': '上下文已到壓縮閾值', en: 'Context threshold reached' },
    idleTitle: { 'zh-CN': '会话闲置，缓存即将过期', 'zh-TW': '對話閒置，快取即將過期', en: 'Conversation idle, cache about to expire' },
    manualTitle: { 'zh-CN': '压缩当前会话', 'zh-TW': '壓縮目前對話', en: 'Compact this conversation' },
    line: { 'zh-CN': '当前 {cur} / 阈值 {th}（{pct}%）', 'zh-TW': '目前 {cur} / 閾值 {th}（{pct}%）', en: '{cur} of {th} ({pct}%)' },
    confirm: { 'zh-CN': '立即压缩 (/compact)', 'zh-TW': '立即壓縮 (/compact)', en: 'Compact now (/compact)' },
    later: { 'zh-CN': '稍后', 'zh-TW': '稍後', en: 'Later' },
    sent: { 'zh-CN': '已发送 /compact', 'zh-TW': '已傳送 /compact', en: 'Sent /compact' },
    draft: { 'zh-CN': '输入框里有未发送的草稿，请清空后再压缩', 'zh-TW': '輸入框裡有未傳送的草稿，請清空後再壓縮', en: 'The composer has an unsent draft. Clear it, then compact.' },
    busy: { 'zh-CN': 'Agent 仍在运行，等它结束后再压缩', 'zh-TW': 'Agent 仍在執行，等它結束後再壓縮', en: 'The agent is still running. Compact once it finishes.' },
    other: { 'zh-CN': '请先切换到会话「{title}」', 'zh-TW': '請先切換到對話「{title}」', en: 'Switch to "{title}" first' },
    noComposer: { 'zh-CN': '没找到输入框，请手动发送 /compact', 'zh-TW': '找不到輸入框，請手動傳送 /compact', en: 'Composer not found. Send /compact manually.' },
    notSubmitted: { 'zh-CN': '已填入 /compact，请按回车发送', 'zh-TW': '已填入 /compact，請按 Enter 傳送', en: '/compact is in the composer. Press Enter to send.' },
    close: { 'zh-CN': '关闭', 'zh-TW': '關閉', en: 'Close' }
  };
  const t = (key, vars = {}) => ctx.t(S[key]).replace(/\{(\w+)\}/g, (_, k) => (vars[k] ?? ''));
  const fmtK = n => (n >= 1000 ? `${(n / 1000).toFixed(1)}K` : String(n || 0));
  const clean = s => String(s || '').replace(/[\u200B-\u200D\uFEFF]/g, '').trim();
  const wait = ms => new Promise(resolve => ctx.after(ms, resolve));
  const report = (triggerId, ok, reason, message) => {
    if (!triggerId) return;
    ctx.call('report', { triggerId, ok, reason, message }).catch(() => {});
  };

  const mainBox = () => Array.from(document.querySelectorAll('[data-testid="agent-input-box"]')).find(b => !b.closest(SUBAGENT_SEL)) || null;
  const editorOf = box => box?.querySelector('[contenteditable="true"]') || null;
  const isLexical = ed => {
    if (ed.getAttribute('data-lexical-editor') === 'true') return true;
    try { return Object.keys(ed).some(k => k.startsWith('__lexical')); } catch { return false; }
  };
  const activeConvId = () => {
    const view = Array.from(document.querySelectorAll('[data-testid="conversation-view"][data-cascade-id]')).find(v => !v.closest(SUBAGENT_SEL));
    const id = view?.getAttribute('data-cascade-id') || location.pathname.match(/\/c\/([0-9a-f-]{36})/i)?.[1] || '';
    return UUID_RE.test(id) ? id : '';
  };
  const composerProps = box => {
    try {
      const key = Object.keys(box).find(k => k.startsWith('__reactFiber$'));
      let f = key && box[key];
      if (f?.alternate) {
        let r = f;
        while (r.return) r = r.return;
        if (r.stateNode?.current && r !== r.stateNode.current) f = f.alternate;
      }
      for (let i = 0; f && i < 16; f = f.return, i++) {
        const p = f.memoizedProps;
        if (p && typeof p === 'object' && typeof p.handleSubmit === 'function') return p;
      }
    } catch {}
    return null;
  };
  const isBusy = box => {
    if (document.querySelector('button[data-testid="input-cancel-button"]')) return true;
    if (composerProps(box)?.isRunning) return true;
    const queued = box?.querySelector('[data-testid="queued-messages-card"]') || document.querySelector('[data-testid="queued-messages-card"]');
    return Boolean(queued && clean(queued.textContent));
  };
  const sendButtonOf = box => box.querySelector('button[data-testid="send-button"]') ||
    box.querySelector('button[type="submit"]') ||
    Array.from(box.querySelectorAll('button')).find(b => /send|submit|发送|傳送|送出/i.test(String(b.getAttribute('aria-label') || ''))) || null;

  // Preferred path (agy-beautify): submit the native /compact slash-command item through the composer's handleSubmit.
  async function submitSlashCommand(box) {
    const p = composerProps(box);
    const def = Array.isArray(p?.slashCommandItems)
      ? p.slashCommandItems.find(x => x?.info?.name === 'compact' || x?.title === 'compact')
      : null;
    if (!def?.info) return false;
    const chunk = {
      $typeName: 'exa.codeium_common_pb.TextOrScopeItem',
      chunk: {
        case: 'item',
        value: {
          $typeName: 'exa.codeium_common_pb.ContextScopeItem',
          scopeItem: { case: 'slashCommand', value: { $typeName: 'exa.codeium_common_pb.SlashCommandScopeItem', info: def.info, argumentValues: {} } }
        }
      }
    };
    try {
      await p.handleSubmit([chunk], [], () => {});
      return true;
    } catch {
      return false;
    }
  }

  function matchState(convId) {
    const active = activeConvId();
    if (!convId || !active) return 'unknown';
    return active === convId ? 'match' : 'other';
  }

  async function sendCompact() {
    const box = mainBox();
    const ed = editorOf(box);
    if (!box || !ed) return { ok: false, reason: 'NO_COMPOSER' };
    if (isBusy(box)) return { ok: false, reason: 'AGENT_WORKING' };
    if (clean(ed.textContent)) return { ok: false, reason: 'DRAFT_PRESENT' };
    if (await submitSlashCommand(box)) return disposed ? { ok: false, reason: 'DISPOSED' } : { ok: true, reason: 'SENT' };
    if (disposed) return { ok: false, reason: 'DISPOSED' };
    const lexical = isLexical(ed);
    try {
      ed.focus();
      let inserted = false;
      if (typeof document.execCommand === 'function') {
        try { inserted = Boolean(document.execCommand('insertText', false, '/compact')); } catch {}
      }
      if (!inserted || (!lexical && clean(ed.textContent) !== '/compact')) {
        ed.textContent = '/compact';
        ed.dispatchEvent(typeof InputEvent === 'function'
          ? new InputEvent('input', { bubbles: true, data: '/compact', inputType: 'insertText' })
          : new Event('input', { bubbles: true }));
      }
    } catch {
      return { ok: false, reason: 'INSERT_FAILED' };
    }
    await wait(150);
    if (disposed) return { ok: false, reason: 'DISPOSED' };
    const btn = sendButtonOf(box);
    if (btn && !btn.disabled) btn.click();
    else ed.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    await wait(700);
    if (disposed) return { ok: false, reason: 'DISPOSED' };
    if (clean(ed.textContent) === '/compact') return { ok: false, reason: 'NOT_SUBMITTED' };
    return { ok: true, reason: 'SENT' };
  }

  const failureText = (reason, p) => ({
    DRAFT_PRESENT: t('draft'),
    AGENT_WORKING: t('busy'),
    NOT_ACTIVE_CONVERSATION: t('other', { title: p?.title || '' }),
    NO_COMPOSER: t('noComposer'),
    NOT_SUBMITTED: t('notSubmitted')
  })[reason] || t('noComposer');

  function closeToast() {
    if (!toast) return;
    toast.node.remove();
    toast = null;
  }

  function showToast(p, { notice = '' } = {}) {
    closeToast();
    const node = ctx.root('toast');
    node.setAttribute('role', 'status');
    const card = ctx.el('div', { class: 'ptmod-plus-auto-compact-toast' });
    const titleKey = p.manual ? 'manualTitle' : p.reason === 'idle_ttl' ? 'idleTitle' : 'title';
    card.append(ctx.el('div', { class: 'ptmod-plus-auto-compact-title', text: t(titleKey) }));
    if (p.contextTotal) {
      card.append(ctx.el('div', { class: 'ptmod-plus-auto-compact-line', text: t('line', { cur: fmtK(p.contextTotal), th: fmtK(p.thresholdTokens), pct: p.pct ?? '' }) }));
    }
    if (p.title) card.append(ctx.el('div', { class: 'ptmod-plus-auto-compact-conv', text: p.title }));
    const msg = ctx.el('div', { class: 'ptmod-plus-auto-compact-msg', text: notice });
    card.append(msg);
    const entry = { node, triggerId: p.triggerId, settled: false };
    const settle = (ok, reason, message) => {
      if (entry.settled) return;
      entry.settled = true;
      report(p.triggerId, ok, reason, message);
    };
    const confirm = ctx.el('button', {
      type: 'button',
      class: 'ptmod-plus-auto-compact-btn ptmod-plus-auto-compact-primary',
      text: t('confirm'),
      on: {
        click: async () => {
          if (matchState(p.convId) === 'other') {
            msg.textContent = failureText('NOT_ACTIVE_CONVERSATION', p);
            return;
          }
          confirm.disabled = true;
          const res = await sendCompact();
          if (disposed) return;
          if (res.ok) {
            settle(true, 'TOAST_CONFIRMED_SENT');
            closeToast();
            flash(t('sent'));
          } else {
            confirm.disabled = false;
            msg.textContent = failureText(res.reason, p);
          }
        }
      }
    });
    const later = ctx.el('button', {
      type: 'button',
      class: 'ptmod-plus-auto-compact-btn',
      text: t('later'),
      on: { click: () => { settle(false, 'TOAST_DISMISSED'); closeToast(); } }
    });
    card.append(ctx.el('div', { class: 'ptmod-plus-auto-compact-actions' }, [later, confirm]));
    node.append(card);
    toast = entry;
    ctx.after(TOAST_TIMEOUT_MS, () => {
      if (toast !== entry) return;
      settle(false, 'TOAST_TIMEOUT');
      closeToast();
    });
    return entry;
  }

  function flash(text) {
    closeToast();
    const node = ctx.root('toast');
    node.setAttribute('role', 'status');
    const card = ctx.el('div', { class: 'ptmod-plus-auto-compact-toast' }, [ctx.el('div', { class: 'ptmod-plus-auto-compact-msg', text })]);
    card.append(ctx.el('div', { class: 'ptmod-plus-auto-compact-actions' }, [
      ctx.el('button', { type: 'button', class: 'ptmod-plus-auto-compact-btn', text: t('close'), on: { click: () => closeToast() } })
    ]));
    node.append(card);
    const entry = { node, triggerId: '', settled: true };
    toast = entry;
    ctx.after(4000, () => { if (toast === entry) closeToast(); });
  }

  async function onCompact(p) {
    if (!p || typeof p !== 'object') return;
    const state = matchState(p.convId);
    if (state === 'other') return report(p.triggerId, false, 'NOT_ACTIVE_CONVERSATION');
    if (state === 'unknown') {
      if (!mainBox()) return report(p.triggerId, false, 'NO_COMPOSER');
      showToast(p);
      return report(p.triggerId, false, 'TOAST_SHOWN');
    }
    const res = await sendCompact();
    if (disposed) return;
    if (res.ok) {
      report(p.triggerId, true, p.manual ? 'MANUAL_SENT' : 'UI_SENT');
      flash(t('sent'));
      return;
    }
    if (res.reason === 'DRAFT_PRESENT' || res.reason === 'NOT_SUBMITTED') {
      showToast(p, { notice: failureText(res.reason, p) });
      return report(p.triggerId, false, 'TOAST_SHOWN');
    }
    report(p.triggerId, false, res.reason);
  }

  function onToast(p) {
    if (!p || typeof p !== 'object') return;
    const state = matchState(p.convId);
    if (state === 'other') return report(p.triggerId, false, 'NOT_ACTIVE_CONVERSATION');
    if (!mainBox()) return report(p.triggerId, false, 'NO_COMPOSER');
    showToast(p);
    report(p.triggerId, false, 'TOAST_SHOWN');
  }

  ctx.style(`
.ptmod-plus-auto-compact[data-ptmod-plus-slot="toast"]{position:fixed;right:24px;bottom:96px;z-index:2147483000;max-width:340px;font:13px/1.45 system-ui,-apple-system,"Segoe UI",sans-serif}
.ptmod-plus-auto-compact-toast{background:var(--popover,var(--card,#1f1f23));color:var(--popover-foreground,var(--foreground,#ececec));border:1px solid var(--border,rgba(127,127,127,.35));border-radius:10px;padding:12px 14px;box-shadow:0 8px 28px rgba(0,0,0,.28)}
.ptmod-plus-auto-compact-title{font-weight:600;margin-bottom:4px}
.ptmod-plus-auto-compact-line,.ptmod-plus-auto-compact-conv{opacity:.8;font-size:12px}
.ptmod-plus-auto-compact-conv{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ptmod-plus-auto-compact-msg{font-size:12px;margin-top:6px;color:var(--muted-foreground,inherit)}
.ptmod-plus-auto-compact-msg:empty{display:none}
.ptmod-plus-auto-compact-actions{display:flex;justify-content:flex-end;gap:8px;margin-top:10px}
.ptmod-plus-auto-compact-btn{font:inherit;font-size:12px;border-radius:6px;padding:4px 10px;cursor:pointer;border:1px solid var(--border,rgba(127,127,127,.35));background:transparent;color:inherit}
.ptmod-plus-auto-compact-primary{background:var(--primary,#3b82f6);color:var(--primary-foreground,#fff);border-color:transparent}
.ptmod-plus-auto-compact-btn:disabled{opacity:.5;cursor:default}
`);

  ctx.onEvent('compact', p => { void onCompact(p); });
  ctx.onEvent('toast', onToast);
  ctx.cleanup(() => {
    disposed = true;
    toast = null;
  });

  return {
    dispose() {
      closeToast();
    }
  };
});
