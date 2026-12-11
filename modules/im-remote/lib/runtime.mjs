// Remote actions behind the IM router: conversation/project cards, prompt delivery, switching, status, screenshots
// and the turn-finished watcher. Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/server.mjs
// (getRemoteRuntime, buildRemoteConversationList, buildRemoteProjectList, sendSilentBackgroundMessage,
// watchBackgroundConversation). MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { convRunning, convTitle, convWorkspace } from './agentapi.mjs';
import { captureConversation, captureViewport } from './capture.mjs';

const GLOBAL_PID = 'outside-of-project';
const WATCH_POLL_MS = 2000;
const WATCH_MAX_MS = 30 * 60_000;
const WATCH_START_MS = 90_000;

export function createRemoteRuntime({ pageAction, cdpClient, agentapi, convService, getOptions = () => ({}), t, onTurnFinished = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const watches = new Map();
  let watchTimer = null;
  let polling = false;

  const snapshot = () => pageAction('snapshot', {}, 4000).catch(() => null);

  async function collect({ pinnedConvId = '', limit = 20 } = {}) {
    const [snap, official] = await Promise.all([snapshot(), convService.list(limit)]);
    const desktop = snap?.convId || '';
    const active = pinnedConvId || desktop;
    const out = [];
    const seen = new Set();
    const push = (id, extra = {}) => {
      const cid = String(id || '').trim();
      if (!cid || seen.has(cid)) return;
      seen.add(cid);
      out.push({
        id: cid,
        title: (extra.title || (cid === desktop ? snap?.title : '') || t('unnamed', { id: cid.slice(0, 8) })).slice(0, 60),
        workspace: extra.workspace || (cid === desktop ? snap?.workspaceHint : '') || '',
        projectId: extra.projectId || GLOBAL_PID,
        running: Boolean(extra.running || (cid === desktop && snap?.busy)),
        isActive: cid === active,
        isPinned: Boolean(pinnedConvId) && cid === pinnedConvId,
        updatedAt: extra.updatedAt || 0
      });
    };
    for (const c of official) {
      push(c.id, { title: convTitle(c), workspace: convWorkspace(c), projectId: c.metadata?.projectId || '', running: convRunning(c), updatedAt: Date.parse(c.state?.updateTime || '') || 0 });
    }
    for (const s of Array.isArray(snap?.sidebar) ? snap.sidebar : []) push(s.id, { title: s.title });
    if (desktop) push(desktop);
    if (pinnedConvId) push(pinnedConvId);
    const byId = new Map(out.map(c => [c.id, c]));
    const a = byId.get(active);
    return { snap, items: out, desktop, active: active ? { convId: active, title: a?.title || '', workspace: a?.workspace || '' } : null };
  }

  async function listConversations({ pinnedConvId = '', projectId = '' } = {}) {
    const { items, active } = await collect({ pinnedConvId, limit: projectId ? 40 : 20 });
    let list = projectId ? items.filter(c => c.projectId === projectId) : items;
    list = list.slice(0, 10);
    if (!projectId && active && !list.some(c => c.id === active.convId)) {
      const hit = items.find(c => c.id === active.convId);
      if (hit) list = [hit, ...list.slice(0, 9)];
    }
    return { active, conversations: list };
  }

  async function listProjects({ pinnedConvId = '' } = {}) {
    const { items, active } = await collect({ pinnedConvId, limit: 50 });
    const groups = new Map();
    for (const c of items) {
      const pid = c.projectId || GLOBAL_PID;
      let g = groups.get(pid);
      if (!g) {
        const isGlobal = pid === GLOBAL_PID;
        g = { projectId: pid, isGlobal, name: isGlobal ? t('global') : '', convCount: 0, runningCount: 0, isCurrent: false, updatedAt: 0 };
        groups.set(pid, g);
      }
      g.convCount++;
      if (c.running) g.runningCount++;
      if (active && c.id === active.convId) g.isCurrent = true;
      if (!g.name && c.workspace) g.name = c.workspace;
      g.updatedAt = Math.max(g.updatedAt, c.updatedAt);
    }
    const projects = [...groups.values()]
      .map(g => ({ ...g, name: g.name || t('project', { id: g.projectId.slice(0, 8) }) }))
      .sort((a, b) => (b.updatedAt - a.updatedAt) || (b.convCount - a.convCount))
      .slice(0, 8);
    return { active, projects };
  }

  async function resolveConversation(convId) {
    const official = await convService.get(convId);
    if (official) return { title: convTitle(official), workspace: convWorkspace(official) };
    const snap = await snapshot();
    if (snap?.convId === convId) return { title: snap.title, workspace: snap.workspaceHint };
    const row = (snap?.sidebar || []).find(s => s.id === convId);
    return row ? { title: row.title, workspace: '' } : null;
  }

  async function status({ pinnedConvId = '' } = {}) {
    const snap = await snapshot();
    const desktop = snap?.convId ? { convId: snap.convId, title: snap.title, workspace: snap.workspaceHint } : null;
    let busy = Boolean(snap?.busy);
    let pinnedTitle = '';
    if (pinnedConvId && pinnedConvId !== snap?.convId) {
      const official = await convService.get(pinnedConvId);
      busy = convRunning(official);
      pinnedTitle = convTitle(official);
    } else if (pinnedConvId) {
      pinnedTitle = snap?.title || '';
    }
    return { desktop, busy, pinnedTitle, model: snap?.modelName || '', agentapi: useAgentApi() };
  }

  const useAgentApi = () => getOptions().deliveryMode !== 'composer' && agentapi.available();

  async function sendViaComposer(text, pinnedConvId, desktop) {
    if (pinnedConvId && pinnedConvId !== desktop) {
      const sw = await pageAction('switch', { convId: pinnedConvId }, 8000);
      if (!sw?.ok) return { ok: false, error: sw?.error || t('notReady') };
    }
    const res = await pageAction('send', { text }, 8000);
    if (!res?.ok) return { ok: false, error: res?.error || t('notReady') };
    return { ok: true, mode: 'composer', convId: res.convId || pinnedConvId || desktop, title: res.title || '', workspace: res.workspaceHint || '' };
  }

  async function sendPrompt(text, { pinnedConvId = '', platform = '' } = {}) {
    const snap = await snapshot();
    const desktop = snap?.convId || '';
    const dest = pinnedConvId || desktop;
    let res = null;
    if (dest && useAgentApi()) {
      const sent = await agentapi.sendMessage(dest, text, { title: platform ? t('remoteFrom', { platform: t(platform) }) : '' });
      if (sent.ok) {
        const label = (await resolveConversation(dest)) || {};
        res = { ok: true, mode: 'agentapi', convId: dest, title: label.title || '', workspace: label.workspace || '' };
      } else if (pinnedConvId && pinnedConvId !== desktop) {
        return { ok: false, error: sent.error };
      }
    }
    if (!res) {
      if (!snap) return { ok: false, error: t('notReady') };
      res = await sendViaComposer(text, pinnedConvId, desktop);
    }
    if (res.ok && res.convId) watch(res.convId, { title: res.title, workspace: res.workspace, platform });
    return res;
  }

  async function newConversation(text, { projectId = '', platform = '' } = {}) {
    if (text && convService.available()) {
      const created = await convService.create({ prompt: text, projectId });
      if (created.ok) {
        watch(created.convId, { title: created.title, platform, seenBusy: true });
        return created;
      }
    }
    const res = await pageAction('new', { text }, 12_000).catch(err => ({ ok: false, error: String(err?.message || err) }));
    if (!res?.ok) return { ok: false, error: res?.error || t('notReady') };
    if (text && res.convId) watch(res.convId, { title: res.title, platform });
    return { ok: true, convId: res.convId || '', title: res.title || '' };
  }

  async function openOnDesktop(convId) {
    const res = await pageAction('switch', { convId }, 8000).catch(err => ({ ok: false, error: String(err?.message || err) }));
    return res?.ok ? { ok: true, title: res.title || '' } : { ok: false, error: res?.error || t('notReady') };
  }

  async function capture({ full = false } = {}) {
    let client;
    try { client = await cdpClient(); } catch { return { ok: false, error: t('notReady') }; }
    try {
      return full ? await captureConversation({ client, pageAction, maxTiles: getOptions().longShotTiles || 10 }) : await captureViewport(client);
    } catch (err) {
      return { ok: false, error: String(err?.message || err).slice(0, 160) };
    }
  }

  // ---- turn-finished watcher ----
  function watch(convId, { title = '', workspace = '', platform = '', seenBusy = false } = {}) {
    if (getOptions().notifyOnFinish === false) return;
    watches.set(convId, { convId, title, workspace, platform, startedAt: now(), seenBusy, idleHits: 0 });
    if (watches.size > 20) watches.delete(watches.keys().next().value);
    schedule();
  }

  function schedule() {
    if (watchTimer || !watches.size) return;
    watchTimer = setTimer(async () => {
      watchTimer = null;
      await pollOnce();
      schedule();
    }, WATCH_POLL_MS);
    watchTimer?.unref?.();
  }

  async function probe(convId) {
    const snap = await snapshot();
    if (snap?.convId === convId) return { known: true, busy: Boolean(snap.busy), title: snap.title, workspace: snap.workspaceHint, excerpt: snap.lastReplyExcerpt || '' };
    const official = await convService.get(convId);
    if (official) return { known: true, busy: convRunning(official), title: convTitle(official), workspace: convWorkspace(official), excerpt: '' };
    return { known: false };
  }

  async function pollOnce() {
    if (polling) return;
    polling = true;
    try {
      for (const w of [...watches.values()]) {
        const age = now() - w.startedAt;
        if (age > WATCH_MAX_MS || (!w.seenBusy && age > WATCH_START_MS)) {
          watches.delete(w.convId);
          continue;
        }
        const st = await probe(w.convId).catch(() => ({ known: false }));
        if (!st.known) continue;
        if (st.busy) {
          w.seenBusy = true;
          w.idleHits = 0;
          continue;
        }
        if (!w.seenBusy) continue;
        w.idleHits++;
        if (w.idleHits < 2) continue;
        watches.delete(w.convId);
        try {
          await onTurnFinished({ convId: w.convId, title: st.title || w.title, workspace: st.workspace || w.workspace, excerpt: st.excerpt, platform: w.platform });
        } catch {}
      }
    } finally {
      polling = false;
    }
  }

  function stop() {
    if (watchTimer) clearTimer(watchTimer);
    watchTimer = null;
    watches.clear();
  }

  return { listConversations, listProjects, resolveConversation, status, sendPrompt, newConversation, openOnDesktop, capture, watch, pollOnce, stop, watching: () => [...watches.keys()] };
}
