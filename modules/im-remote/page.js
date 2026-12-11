// Page-side remote actions for im-remote. Behaviour adapted from hongyanmo/agy-beautify
// sidecars/beautify_hub/injector.mjs (remoteSendPrompt, remoteSwitchConversation, remoteNewConversation,
// readRemoteSnapshot, captureRemoteScreenshot). MIT License, Copyright (c) 2026 Kaora (hongyanmo)
globalThis.__ptmodPlus.define('im-remote', ctx => {
  const UUID = /^[0-9a-f-]{36}$/i;
  const CONV_ID = /^[0-9a-zA-Z][0-9a-zA-Z_-]{5,79}$/;
  const NON_MAIN = '[data-side-panel-composer], [data-testid="side-question-tab-content"], [data-testid="subagent-tab-composer"], [data-testid="voice-dock-composer"]';
  const sleep = ms => new Promise(resolve => ctx.after(ms, resolve));
  const text = el => String(el?.innerText ?? el?.textContent ?? '').trim();
  const shotState = { scroller: null, behavior: '', hidden: [] };

  const T = {
    sent: { 'zh-CN': '📱 已收到远程消息并投递到当前对话', 'zh-TW': '📱 已收到遠端訊息並投遞到目前對話', en: '📱 Remote message delivered to this conversation' },
    switched: { 'zh-CN': '📱 已远程切换对话', 'zh-TW': '📱 已遠端切換對話', en: '📱 Conversation switched remotely' },
    created: { 'zh-CN': '📱 已远程新建对话', 'zh-TW': '📱 已遠端新建對話', en: '📱 New conversation started remotely' },
    noComposer: { 'zh-CN': '未找到对话输入框', 'zh-TW': '未找到對話輸入框', en: 'Composer not found' },
    noNew: { 'zh-CN': '未找到新建对话按钮', 'zh-TW': '未找到新建對話按鈕', en: 'New-conversation button not found' },
    badId: { 'zh-CN': '无效的对话 ID', 'zh-TW': '無效的對話 ID', en: 'Invalid conversation id' },
    empty: { 'zh-CN': '消息内容为空', 'zh-TW': '訊息內容為空', en: 'Empty message' }
  };

  ctx.style(`
    .ptmod-plus-im-remote-toast{position:fixed;left:50%;bottom:96px;transform:translateX(-50%);z-index:2147483000;max-width:420px;padding:8px 14px;border-radius:10px;font-size:12px;line-height:1.4;pointer-events:none;background:var(--popover, #1f2937);color:var(--popover-foreground, #f9fafb);border:1px solid var(--border, rgba(255,255,255,.12));box-shadow:0 6px 24px rgba(0,0,0,.25)}
  `);

  let toastNode = null;
  const toast = msg => {
    if (!toastNode) {
      const root = ctx.root('toast');
      toastNode = ctx.el('div', { class: 'ptmod-plus-im-remote-toast', role: 'status' });
      root.append(toastNode);
    }
    toastNode.textContent = msg;
    toastNode.hidden = false;
    const mine = msg;
    ctx.after(2600, () => { if (toastNode && toastNode.textContent === mine) toastNode.hidden = true; });
  };

  const readConversationId = () => {
    const view = document.querySelector('[data-testid="conversation-view"][data-cascade-id]');
    const id = view?.getAttribute('data-cascade-id') || location.pathname.match(/\/c\/([0-9a-f-]{36})/i)?.[1] || '';
    return UUID.test(id) ? id : '';
  };

  const readTitle = () => {
    const raw = String(document.title || '').replace(/\s*[-–—]\s*Antigravity\s*$/i, '').trim();
    if (!raw || /^Antigravity$/i.test(raw)) return { title: '', workspaceHint: '' };
    const i = raw.lastIndexOf(' - ');
    if (i <= 0) return { title: raw, workspaceHint: '' };
    const right = raw.slice(i + 3).trim();
    return { title: raw.slice(0, i).trim(), workspaceHint: /^(Outside of Project|项目外|專案外)$/i.test(right) ? '' : right };
  };

  const findComposer = () => {
    const boxes = [...document.querySelectorAll('[data-testid="agent-input-box"]')];
    for (const ib of boxes) {
      if (ib.closest(NON_MAIN)) continue;
      const r = ib.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return ib;
    }
    return boxes.find(ib => !ib.closest(NON_MAIN)) || null;
  };

  const reactRunning = ib => {
    try {
      const key = Object.keys(ib).find(k => k.startsWith('__reactFiber$'));
      let f = key && ib[key];
      for (let i = 0; f && i < 16; f = f.return, i++) {
        const p = f.memoizedProps;
        if (p && typeof p === 'object' && typeof p.handleSubmit === 'function') return Boolean(p.isRunning);
      }
    } catch {}
    return false;
  };

  const isBusy = () => {
    if (document.querySelector('button[data-testid="input-cancel-button"]')) return true;
    const ib = findComposer();
    if (ib && reactRunning(ib)) return true;
    const view = document.querySelector('[data-testid="conversation-view"]');
    return Boolean(view?.querySelector('[data-testid="status-loading-spinner"]'));
  };

  const readSidebar = () => {
    const out = [];
    const seen = new Set();
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"]')) {
      const href = row.querySelector('a[href*="/c/"]')?.getAttribute('href') || '';
      const id = href.match(/\/c\/([0-9a-f-]{36})/i)?.[1] || row.getAttribute('data-conversation-id') || '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id, title: text(row).split(/\r?\n/).map(s => s.trim()).filter(Boolean)[0] || '' });
      if (out.length >= 20) break;
    }
    return out;
  };

  const lastReply = () => {
    const responses = document.querySelectorAll('[data-testid="agent-response"]');
    const last = responses[responses.length - 1];
    const scope = last || document;
    const planners = [...scope.querySelectorAll('[data-testid="planner-response-text"]')];
    const parts = last ? planners.map(text).filter(Boolean) : planners.slice(-1).map(text);
    const body = parts.join('\n\n') || (last ? text(last) : '');
    return body.replace(/^\s*(?:Agent\s+said|Agent\s+回复)\s*[:：]?\s*/i, '').slice(0, 1800);
  };

  const snapshot = () => {
    const { title, workspaceHint } = readTitle();
    return {
      convId: readConversationId(),
      title,
      workspaceHint,
      busy: isBusy(),
      modelName: text(document.querySelector('[data-testid="model-selector-trigger"]')).slice(0, 80),
      lastReplyExcerpt: lastReply(),
      sidebar: readSidebar()
    };
  };

  const send = async ({ text: raw }) => {
    const clean = String(raw || '').trim().slice(0, 4000);
    if (!clean) return { ok: false, error: ctx.t(T.empty) };
    const ib = findComposer();
    const editor = ib?.querySelector('[contenteditable="true"], textarea');
    if (!editor) return { ok: false, error: ctx.t(T.noComposer) };
    editor.focus();
    if (editor.tagName === 'TEXTAREA') {
      const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set;
      setter ? setter.call(editor, clean) : (editor.value = clean);
      editor.dispatchEvent(new Event('input', { bubbles: true }));
    } else if (!document.execCommand?.('insertText', false, clean)) {
      return { ok: false, error: ctx.t(T.noComposer) };
    }
    await sleep(150);
    const btn = ib.querySelector('button[data-testid="send-button"], button[aria-label*="Send" i], button[aria-label*="发送"], button[aria-label*="傳送"], button[aria-label*="發送"]');
    if (btn && !btn.disabled) btn.click();
    else editor.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', code: 'Enter', bubbles: true, cancelable: true }));
    toast(ctx.t(T.sent));
    return { ok: true, convId: readConversationId(), ...readTitle() };
  };

  const switchTo = async ({ convId }) => {
    const cid = String(convId || '').trim();
    if (!CONV_ID.test(cid)) return { ok: false, error: ctx.t(T.badId) };
    if (readConversationId() === cid) return { ok: true, already: true, convId: cid, ...readTitle() };
    const link = [...document.querySelectorAll('a[href*="/c/"]')].find(a => {
      const href = a.getAttribute('href') || '';
      return href === `/c/${cid}` || href.startsWith(`/c/${cid}?`) || href.endsWith(`/c/${cid}`);
    });
    if (!link) {
      location.assign(`/c/${encodeURIComponent(cid)}${location.search || ''}`);
      return { ok: true, navigating: true, convId: cid, title: '', workspaceHint: '' };
    }
    link.click();
    for (let i = 0; i < 20 && !(readConversationId() === cid && findComposer()); i++) await sleep(140);
    const info = readTitle();
    toast(`${ctx.t(T.switched)}：${info.title || cid.slice(0, 8)}`);
    return { ok: true, convId: readConversationId() || cid, ...info };
  };

  const newConversation = async ({ text: raw }) => {
    const before = readConversationId();
    const btn = document.querySelector('[data-testid="new-conversation-button"]') || document.querySelector('a[href="/"]');
    if (!btn) return { ok: false, error: ctx.t(T.noNew) };
    btn.click();
    for (let i = 0; i < 16 && !(readConversationId() !== before && findComposer()); i++) await sleep(150);
    const clean = String(raw || '').trim();
    if (!clean) {
      toast(ctx.t(T.created));
      return { ok: true, submitted: false, convId: readConversationId(), ...readTitle() };
    }
    await sleep(180);
    const sent = await send({ text: clean });
    if (!sent.ok) return sent;
    await sleep(450);
    return { ok: true, submitted: true, convId: readConversationId() || sent.convId, ...readTitle() };
  };

  const findScroller = () => {
    const conv = document.querySelector('[data-testid="conversation-view"]');
    if (!conv) return null;
    const direct = conv.querySelector('[data-testid="autoscroll-viewport"]');
    if (direct) return direct;
    let best = null;
    for (const el of [conv, ...conv.querySelectorAll('*')]) {
      const cs = getComputedStyle(el);
      if ((cs.overflowY === 'auto' || cs.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 20 && (!best || el.clientHeight > best.clientHeight)) best = el;
    }
    return best;
  };

  const shotLayout = () => {
    const sc = findScroller();
    if (!sc) return null;
    const r = sc.getBoundingClientRect();
    if (r.width < 120 || r.height < 120) return null;
    let minX = Infinity;
    let maxX = 0;
    for (const m of sc.querySelectorAll('[data-testid="agent-response"], [data-testid="user-message"]')) {
      const mr = m.getBoundingClientRect();
      if (mr.width > 40) {
        minX = Math.min(minX, mr.left);
        maxX = Math.max(maxX, mr.right);
      }
    }
    const hasCol = Number.isFinite(minX) && maxX > minX;
    const x = hasCol ? Math.max(Math.round(r.left), Math.round(minX) - 24) : Math.max(0, Math.round(r.left));
    const right = hasCol ? Math.min(Math.round(r.right), Math.round(maxX) + 24) : Math.round(r.right);
    const comp = findComposer()?.getBoundingClientRect();
    const y = Math.max(0, Math.round(r.top));
    const bottom = comp && comp.top > y + 140 && comp.top < r.bottom ? Math.round(comp.top) - 10 : Math.round(r.bottom);
    const older = sc.querySelector('[data-testid="load-older-messages-button"]');
    return {
      x, y,
      w: Math.max(200, right - x),
      h: Math.max(160, bottom - y),
      minTop: older ? Math.min(120, Math.max(48, Math.round(older.offsetTop + older.offsetHeight + 12))) : 0,
      scrollHeight: Math.round(sc.scrollHeight),
      clientHeight: Math.round(sc.clientHeight),
      origScrollTop: Math.round(sc.scrollTop)
    };
  };

  const restoreShot = () => {
    if (shotState.scroller) shotState.scroller.style.scrollBehavior = shotState.behavior;
    for (const [btn, vis] of shotState.hidden) btn.style.visibility = vis;
    shotState.scroller = null;
    shotState.hidden = [];
  };
  ctx.cleanup(restoreShot);

  const shotBegin = () => {
    restoreShot();
    const sc = findScroller();
    if (!sc) return false;
    shotState.scroller = sc;
    shotState.behavior = sc.style.scrollBehavior || '';
    sc.style.scrollBehavior = 'auto';
    try { sc.dispatchEvent(new WheelEvent('wheel', { deltaY: -120, bubbles: true, cancelable: true })); } catch {}
    for (const b of document.querySelectorAll('button[aria-label*="Scroll to Bottom" i], button[aria-label*="滚动到底部"], button[aria-label*="捲動到底部"]')) {
      shotState.hidden.push([b, b.style.visibility || '']);
      b.style.visibility = 'hidden';
    }
    return true;
  };

  const frame = () => new Promise(resolve => (typeof requestAnimationFrame === 'function' ? requestAnimationFrame(() => resolve()) : ctx.after(16, resolve)));

  const shotScroll = async ({ top }) => {
    const sc = shotState.scroller || findScroller();
    if (!sc) return -1;
    const target = Math.max(0, Number(top) || 0);
    sc.scrollTop = target;
    await frame();
    await frame();
    if (Math.abs(sc.scrollTop - target) > 40) {
      sc.scrollTop = target;
      await frame();
    }
    return Math.round(sc.scrollTop);
  };

  const shotEnd = ({ top }) => {
    const sc = shotState.scroller || findScroller();
    if (sc && Number.isFinite(Number(top))) sc.scrollTop = Number(top);
    restoreShot();
    return true;
  };

  const stitch = async ({ tiles, w, h }) => {
    const list = (Array.isArray(tiles) ? tiles : []).filter(x => x && typeof x.b64 === 'string').sort((a, b) => a.top - b.top);
    if (!list.length) return null;
    const viewW = Number(w) || 800;
    const viewH = Number(h) || 600;
    const base = list[0].top;
    const totalH = Math.max(viewH, list[list.length - 1].top - base + viewH);
    const scale = viewW > 1100 ? 1100 / viewW : 1;
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(viewW * scale));
    canvas.height = Math.min(14000, Math.max(1, Math.round(totalH * scale)));
    const g = canvas.getContext('2d');
    if (!g) return null;
    g.fillStyle = '#0f172a';
    g.fillRect(0, 0, canvas.width, canvas.height);
    for (const tile of list) {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.addEventListener('load', resolve, { once: true });
        img.addEventListener('error', reject, { once: true });
        img.src = `data:image/jpeg;base64,${tile.b64}`;
      });
      g.drawImage(img, 0, Math.round((tile.top - base) * scale), canvas.width, Math.round(viewH * scale));
    }
    return { b64: canvas.toDataURL('image/jpeg', 0.8).split(',')[1] || '', height: canvas.height };
  };

  const handlers = { snapshot, send, switch: switchTo, new: newConversation, shotLayout, shotBegin, shotScroll, shotEnd, stitch };

  ctx.onEvent('action', async req => {
    const id = String(req?.id || '');
    const fn = Object.hasOwn(handlers, String(req?.kind)) ? handlers[req.kind] : null;
    if (!id || !fn) return;
    let reply;
    try {
      reply = { id, ok: true, value: (await fn(req.args || {})) ?? null };
    } catch (err) {
      reply = { id, ok: false, error: String(err?.message || err).slice(0, 200) };
    }
    ctx.call('actionResult', reply).catch(() => {});
  });
});
