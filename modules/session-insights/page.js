// Jump-to-step: open a conversation in the main window, then scroll to its step.
// Conversation lookup order (direct link, sidebar row, /c/<id> route) follows
// wycocoyu/agy-context-dashboard compat/inline-widget.cjs (MIT, Copyright (c) 2026 AG Pulse contributors).
globalThis.__ptmodPlus.define('session-insights', ctx => {
  const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
  const OWN = '[data-ptmod-plus]';
  let poll = null;

  const currentId = () => {
    const id = location.pathname.match(/\/c\/([0-9a-f-]{36})/i)?.[1]?.toLowerCase();
    return GUID.test(id || '') ? id : null;
  };

  const findLink = id => {
    const direct = [...document.querySelectorAll(`a[href*="/c/${id}"]`)].find(a => !a.closest(OWN));
    if (direct) return direct;
    for (const row of document.querySelectorAll('[data-testid="conversation-row-sidebar"][data-cascade-id]')) {
      if (String(row.getAttribute('data-cascade-id')).toLowerCase() !== id) continue;
      return row.querySelector('a[href],button') || (row.matches('a[href],button,[role="link"]') ? row : null);
    }
    return null;
  };

  const flash = target => {
    const r = target.getBoundingClientRect();
    if (!r.width && !r.height) return;
    const box = ctx.root('flash');
    box.append(ctx.el('div', {
      class: 'ptmod-plus-session-insights-flash',
      style: { top: `${Math.max(0, r.top - 3)}px`, left: `${Math.max(0, r.left - 3)}px`, width: `${r.width + 6}px`, height: `${r.height + 6}px` }
    }));
    ctx.after(1600, () => box.remove());
  };

  const scrollToStep = stepIndex => {
    if (poll) clearInterval(poll);
    poll = null;
    if (!Number.isSafeInteger(stepIndex)) return;
    const started = Date.now();
    const attempt = () => {
      const target = [...document.querySelectorAll(`[data-step-index="${stepIndex}"]`)].find(n => !n.closest(OWN));
      if (target) {
        clearInterval(poll);
        poll = null;
        try { target.scrollIntoView({ block: 'center', behavior: 'smooth' }); } catch { target.scrollIntoView?.(); }
        ctx.after(400, () => flash(target));
        return;
      }
      if (Date.now() - started > 8000) { clearInterval(poll); poll = null; }
    };
    poll = ctx.every(250, attempt);
    attempt();
  };

  ctx.style(`.ptmod-plus-session-insights-flash{position:fixed;z-index:2147483000;pointer-events:none;border-radius:8px;border:2px solid var(--primary, #3b6cf6);box-shadow:0 0 0 4px color-mix(in srgb, var(--primary, #3b6cf6) 25%, transparent);animation:ptmod-plus-session-insights-fade 1.6s ease-out forwards}@keyframes ptmod-plus-session-insights-fade{0%,60%{opacity:1}100%{opacity:0}}`);

  ctx.onEvent('open', payload => {
    const id = String(payload?.conversationId || '').toLowerCase();
    if (!GUID.test(id)) return;
    const step = Number.isSafeInteger(payload?.stepIndex) ? payload.stepIndex : null;
    if (currentId() !== id) {
      const link = findLink(id);
      if (link) link.click();
      else if (location.pathname === '/' || location.pathname === '' || /\/c\/[0-9a-f-]{36}/i.test(location.pathname)) {
        try {
          history.pushState(history.state, '', location.pathname.replace(/\/c\/[0-9a-f-]{36}.*$|\/$|^$/i, '') + `/c/${id}` + location.search);
          window.dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
        } catch {}
      }
    }
    scrollToStep(step);
  });

  ctx.cleanup(() => { if (poll) clearInterval(poll); });
});
