// Inbound command routing for Feishu/WeCom. Behaviour adapted from hongyanmo/agy-beautify im_bridge.mjs
// (MIT, Copyright (c) 2026 Kaora (hongyanmo)), restricted to prompts, conversation switching, screenshots and status.
import { randomInt } from 'node:crypto';

export const MAX_TEXT = 4000;
const PAIR_TTL_MS = 10 * 60_000;
const PAIR_MAX_FAILS = 5;
const AUTO_CLAIM_MS = 5 * 60_000;
const MENU_TTL_MS = 3 * 60_000;
const STRANGER_REPLY_MS = 10 * 60_000;
const SHOT_COOLDOWN_MS = 5_000;
const FULL_SHOT_COOLDOWN_MS = 20_000;

const PROJECTS = new Set(['/projects', '/project', '/p', '项目', '項目', '切换项目', '切換專案', '专案', '專案']);
const LIST = new Set(['/list', '/convs', '对话', '對話', '列表', '会话', '會話']);
const HELP = new Set(['/help', '/start', '帮助', '幫助', '?', '？']);
const STATUS = new Set(['/status', '状态', '狀態']);
const OPEN = new Set(['/open', '桌面打开', '桌面打開']);
const SHOT = new Set(['/shot', '截图', '截圖', '看屏']);
const SHOT_FULL = new Set(['/shot full', '/shot all', '/shot long', '长截图', '長截圖', '长图', '長圖', '对话长图', '對話長圖']);

export function parseCommand(raw) {
  const text = String(raw || '').trim().slice(0, MAX_TEXT);
  const lower = text.toLowerCase().replace(/\s+/g, ' ');
  if (!text) return { cmd: 'empty' };
  let m = text.match(/^(?:\/pair\s+)?(\d{6})$/i);
  if (m) return { cmd: 'pair', arg: m[1] };
  if (HELP.has(lower)) return { cmd: 'help' };
  if (PROJECTS.has(lower)) return { cmd: 'projects' };
  if (LIST.has(lower)) return { cmd: 'list' };
  if (STATUS.has(lower)) return { cmd: 'status' };
  if (OPEN.has(lower)) return { cmd: 'open' };
  if (SHOT_FULL.has(lower)) return { cmd: 'shotFull' };
  if (SHOT.has(lower)) return { cmd: 'shot' };
  if (/^[1-9]\d?$/.test(text)) return { cmd: 'pick', arg: Number(text) };
  if (/^(?:\/use\s+(?:auto|desktop|none|off|reset)|跟随桌面|跟隨桌面|取消锁定|取消鎖定)$/i.test(text)) return { cmd: 'auto' };
  m = text.match(/^(?:\/use|\/switch|切换|切換|锁定|鎖定)\s+(.+)$/is);
  if (m) return { cmd: 'use', arg: m[1].trim() };
  m = text.match(/^(?:\/new|新建|新对话|新對話)(?:\s+([\s\S]+))?$/i);
  if (m) return { cmd: 'new', arg: (m[1] || '').trim() };
  m = text.match(/^\/([a-z][a-z0-9_-]*)(?:\s|$)/i);
  if (m) return { cmd: 'unknown', arg: `/${m[1]}` };
  return { cmd: 'prompt', arg: text };
}

export function createRateLimiter({ limit, windowMs = 60_000, now = Date.now }) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      const max = typeof limit === 'function' ? limit() : limit;
      const list = (hits.get(key) || []).filter(x => t - x < windowMs);
      if (list.length >= max) {
        hits.set(key, list);
        return false;
      }
      list.push(t);
      hits.set(key, list);
      if (hits.size > 500) hits.delete(hits.keys().next().value);
      return true;
    }
  };
}

const isConvId = s => /^[0-9a-zA-Z][0-9a-zA-Z_-]{5,79}$/.test(String(s || ''));

export function createRouter({ store, runtime, t, log = () => {}, now = Date.now, rateLimit = () => 12, onChanged = () => {} }) {
  const limiter = createRateLimiter({ limit: () => Math.max(1, Number(rateLimit()) || 12), now });
  const pairLimiter = createRateLimiter({ limit: 10, windowMs: 10 * 60_000, now });
  const limitedNotice = new Map();
  const strangerNotice = new Map();
  const menus = new Map();
  const pendingNew = new Map();
  const lastShot = { viewport: 0, full: 0 };
  let pair = null;
  const autoClaimUntil = { feishu: 0, wecom: 0 };

  const navButtons = () => [
    { label: t('btnProjects'), value: { act: 'show_projects' } },
    { label: t('btnConvs'), value: { act: 'show_convs' } },
    { label: t('btnStatus'), value: { act: 'show_status' } }
  ];

  const badge = ({ convId = '', title = '', workspace = '' } = {}) => {
    const name = String(title || '').trim() || (convId ? t('unnamed', { id: convId.slice(0, 8) }) : t('current'));
    const extra = [workspace, convId ? `\`${convId.slice(0, 8)}\`` : ''].filter(Boolean).join(' · ');
    return extra ? `**${name}** (${extra})` : `**${name}**`;
  };
  const quote = s => s.slice(0, 300).replace(/\n/g, '\n> ') + (s.length > 300 ? '…' : '');

  function generatePairCode() {
    pair = { code: String(randomInt(100000, 1000000)), expiresAt: now() + PAIR_TTL_MS, fails: 0 };
    onChanged();
    return { code: pair.code, expiresAt: pair.expiresAt };
  }

  function pairState() {
    return pair && now() < pair.expiresAt ? { code: pair.code, expiresInSec: Math.ceil((pair.expiresAt - now()) / 1000) } : null;
  }

  function armAutoClaim(platform) {
    if (!store.binding(platform).owners.length) autoClaimUntil[platform] = now() + AUTO_CLAIM_MS;
    onChanged();
  }

  function disarmAutoClaim(platform) {
    autoClaimUntil[platform] = 0;
  }

  function autoClaimRemaining(platform) {
    const left = autoClaimUntil[platform] - now();
    return left > 0 && !store.binding(platform).owners.length ? Math.ceil(left / 1000) : 0;
  }

  async function tryPair(platform, userId, chatId, code, reply) {
    if (!pairLimiter.hit(`${platform}:${userId}`)) return;
    if (!pair || now() >= pair.expiresAt) {
      await reply({ title: t('pairTitle'), markdown: t('pairExpired') });
      return;
    }
    if (code !== pair.code) {
      pair.fails++;
      if (pair.fails >= PAIR_MAX_FAILS) {
        pair = null;
        onChanged();
        await reply({ title: t('pairTitle'), markdown: t('pairLocked') });
      } else {
        await reply({ title: t('pairTitle'), markdown: t('pairWrong') });
      }
      return;
    }
    pair = null;
    store.addOwner(platform, userId, chatId);
    log(`${platform} owner paired`);
    onChanged();
    await reply({ title: t('pairTitle'), markdown: `${t('pairOk', { platform: t(platform) })}\n\n${t('help')}`, buttons: navButtons() });
  }

  async function projectsCard(platform) {
    const b = store.binding(platform);
    const res = await runtime.listProjects({ pinnedConvId: b.pinnedConvId });
    const projects = Array.isArray(res?.projects) ? res.projects : [];
    menus.set(platform, { kind: 'projects', items: projects, expiresAt: now() + MENU_TTL_MS });
    if (!projects.length) return { title: t('projectsTitle', { n: 0 }), markdown: t('projectsEmpty'), buttons: [{ label: t('btnNew'), kind: 'primary', value: { act: 'new_in_project', pid: '' } }] };
    const head = res?.active?.convId ? `🎯 ${t('current')}: ${badge(res.active)}\n${t('mode')}: ${b.pinnedConvId ? t('modePinned') : t('modeFollow')}\n\n` : '';
    const rows = projects.map((p, i) => `${p.isCurrent ? '👉 ' : ''}**${i + 1}.** ${p.isGlobal ? '🌐' : '📂'} **${p.name}** (${t('convCount', { n: p.convCount })}${p.runningCount ? ` · ${t('running')}` : ''})`);
    return {
      title: t('projectsTitle', { n: projects.length }),
      markdown: `${head}${rows.join('\n')}\n\n${t('projectsHint', { n: projects.length })}`,
      buttons: [
        ...projects.slice(0, 6).map((p, i) => ({ label: `${i + 1}. ${p.name}`.slice(0, 20), kind: p.isCurrent ? 'primary' : 'default', value: { act: 'pick_project', pid: p.projectId } })),
        { label: t('btnConvs'), value: { act: 'show_convs' } },
        ...(b.pinnedConvId ? [{ label: t('btnFollow'), value: { act: 'use_auto' } }] : [])
      ]
    };
  }

  async function convsCard(platform, projectId = '') {
    const b = store.binding(platform);
    const res = await runtime.listConversations({ pinnedConvId: b.pinnedConvId, projectId });
    const convs = Array.isArray(res?.conversations) ? res.conversations : [];
    menus.set(platform, { kind: 'convs', items: convs, expiresAt: now() + MENU_TTL_MS });
    const extra = projectId ? [{ label: t('btnNewHere'), kind: 'primary', value: { act: 'new_in_project', pid: projectId } }, { label: t('btnBack'), value: { act: 'show_projects' } }] : [{ label: t('btnProjects'), value: { act: 'show_projects' } }, { label: t('btnNew'), value: { act: 'new_in_project', pid: '' } }];
    if (b.pinnedConvId) extra.push({ label: t('btnFollow'), value: { act: 'use_auto' } });
    if (!convs.length) return { title: t('convsTitle', { n: 0 }), markdown: t('convsEmpty'), buttons: extra };
    const head = res?.active?.convId ? `🎯 ${t('current')}: ${badge(res.active)}\n${t('mode')}: ${b.pinnedConvId ? t('modePinned') : t('modeFollow')}\n\n` : '';
    const rows = convs.map((c, i) => `${c.isPinned ? '🔇👉 ' : c.isActive ? '👉 ' : ''}**${i + 1}.** ${c.title} (${c.workspace || t('global')} · \`${c.id.slice(0, 8)}\`${c.running ? ` · ${t('running')}` : ''})`);
    return {
      title: t('convsTitle', { n: convs.length }),
      markdown: `${head}${rows.join('\n')}\n\n${t('convsHint', { n: convs.length })}`,
      buttons: [...convs.slice(0, projectId ? 4 : 6).map((c, i) => ({ label: `${i + 1}. ${c.title}`.slice(0, 18), kind: c.isPinned ? 'primary' : 'default', value: { act: 'pick_conv', cid: c.id } })), ...extra]
    };
  }

  async function pin(platform, convId, hint = null) {
    const b = store.binding(platform);
    b.pinnedConvId = convId;
    pendingNew.delete(platform);
    menus.delete(platform);
    store.saveBindings();
    onChanged();
    const resolved = await Promise.resolve(runtime.resolveConversation?.(convId)).catch(() => null);
    return {
      title: t('pinnedTitle'),
      markdown: t('pinnedBody', { conv: badge({ convId, title: resolved?.title || hint?.title, workspace: resolved?.workspace || hint?.workspace }) }),
      buttons: [{ label: t('btnConvs'), value: { act: 'show_convs' } }, { label: t('btnOpen'), value: { act: 'open_desktop' } }, { label: t('btnFollow'), value: { act: 'use_auto' } }]
    };
  }

  function unpin(platform) {
    const b = store.binding(platform);
    b.pinnedConvId = '';
    pendingNew.delete(platform);
    menus.delete(platform);
    store.saveBindings();
    onChanged();
    return { title: t('autoTitle'), markdown: t('autoBody'), buttons: navButtons() };
  }

  async function statusCard(platform) {
    const b = store.binding(platform);
    const st = await runtime.status({ pinnedConvId: b.pinnedConvId });
    const lines = [
      `- **${t('mode')}**: ${b.pinnedConvId ? t('modePinned') : t('modeFollow')}`,
      `- **${t('current')}**: ${badge(b.pinnedConvId ? { convId: b.pinnedConvId, title: st?.pinnedTitle } : st?.desktop || {})}`,
      b.pinnedConvId && st?.desktop?.convId ? `- **${t('stDesktop')}**: ${badge(st.desktop)}` : '',
      `- **${t('stState')}**: ${st?.busy ? t('stBusy') : t('stIdle')}`,
      st?.model ? `- **${t('stModel')}**: ${st.model}` : '',
      `- **${t('stDelivery')}**: ${st?.agentapi ? t('viaAgentapi') : t('viaComposer')}`
    ].filter(Boolean);
    return { title: t('statusTitle'), markdown: lines.join('\n'), buttons: [...navButtons().slice(0, 2), { label: t('btnShot'), value: { act: 'shot' } }, { label: t('btnShotFull'), value: { act: 'shot_full' } }] };
  }

  async function shot(full) {
    const key = full ? 'full' : 'viewport';
    const wait = (full ? FULL_SHOT_COOLDOWN_MS : SHOT_COOLDOWN_MS) - (now() - lastShot[key]);
    if (wait > 0) return { title: t(full ? 'shotFullTitle' : 'shotTitle'), markdown: t('shotCooldown', { s: Math.ceil(wait / 1000) }) };
    lastShot[key] = now();
    const res = await runtime.capture({ full });
    if (!res?.ok || !res.buffer?.length) return { title: t(full ? 'shotFullTitle' : 'shotTitle'), markdown: t('failed', { err: res?.error || t('notReady') }) };
    const info = t('shotInfo', { kb: Math.round(res.buffer.length / 1024), tiles: res.tiles || 1, trunc: res.truncatedTop ? t('shotTrunc') : '' });
    return { title: t(full ? 'shotFullTitle' : 'shotTitle'), markdown: info, image: res.buffer, buttons: full ? [] : [{ label: t('btnShotFull'), kind: 'primary', value: { act: 'shot_full' } }] };
  }

  async function newConversation(platform, text, projectId = '') {
    const res = await runtime.newConversation(text, { projectId, platform });
    if (!res?.ok) return { title: t('newTitle'), markdown: t('failed', { err: res?.error || '' }) };
    if (res.convId) {
      const b = store.binding(platform);
      b.pinnedConvId = res.convId;
      store.saveBindings();
      onChanged();
    }
    return { title: t('newTitle'), markdown: t('newOk', { conv: badge({ convId: res.convId, title: res.title }), text: quote(text) }), buttons: navButtons() };
  }

  async function sendPrompt(platform, text) {
    const b = store.binding(platform);
    const res = await runtime.sendPrompt(text, { pinnedConvId: b.pinnedConvId, platform });
    if (!res?.ok) return { title: t('sentTitle'), markdown: t('failed', { err: res?.error || '' }), buttons: navButtons() };
    return {
      title: t('sentTitle'),
      markdown: t('sentBody', { conv: badge({ convId: res.convId, title: res.title, workspace: res.workspace }), how: res.mode === 'agentapi' ? t('viaAgentapi') : t('viaComposer'), text: quote(text) }),
      buttons: navButtons()
    };
  }

  async function dispatch(platform, parsed) {
    const b = store.binding(platform);
    switch (parsed.cmd) {
      case 'help': return { title: t('helpTitle'), markdown: t('help'), buttons: navButtons() };
      case 'projects': return projectsCard(platform);
      case 'list': return convsCard(platform);
      case 'status': return statusCard(platform);
      case 'shot': return shot(false);
      case 'shotFull': return shot(true);
      case 'auto': return unpin(platform);
      case 'pair': return sendPrompt(platform, parsed.arg);
      case 'unknown': return { title: t('helpTitle'), markdown: t('unknownCmd', { cmd: parsed.arg }) };
      case 'open': {
        if (!b.pinnedConvId) return { title: t('btnOpen'), markdown: t('openNone') };
        const res = await runtime.openOnDesktop(b.pinnedConvId);
        return { title: t('btnOpen'), markdown: res?.ok ? t('openOk', { conv: badge({ convId: b.pinnedConvId, title: res.title }) }) : t('failed', { err: res?.error || '' }) };
      }
      case 'pick': {
        const menu = menus.get(platform);
        const item = menu && now() < menu.expiresAt ? menu.items[parsed.arg - 1] : null;
        if (item && menu.kind === 'projects') return convsCard(platform, item.projectId);
        if (item && menu.kind === 'convs') return pin(platform, item.id, item);
        return sendPrompt(platform, String(parsed.arg));
      }
      case 'use': {
        const q = parsed.arg;
        let list = menus.get(platform)?.kind === 'convs' ? menus.get(platform).items : null;
        if (!list?.length) list = (await runtime.listConversations({ pinnedConvId: b.pinnedConvId }))?.conversations || [];
        const ql = q.toLowerCase();
        const target = (/^\d{1,2}$/.test(q) ? list[Number(q) - 1] : null)
          || list.find(c => c.id.toLowerCase().startsWith(ql))
          || list.find(c => String(c.title || '').toLowerCase().includes(ql));
        const id = target?.id || (isConvId(q) && /^[0-9a-f-]{8,}$/i.test(q) ? q : '');
        if (!id) return { title: t('btnConvs'), markdown: t('notFound', { q: q.slice(0, 60) }), buttons: navButtons() };
        return pin(platform, id, target);
      }
      case 'new': {
        if (!parsed.arg) {
          pendingNew.set(platform, { projectId: '' });
          return { title: t('newTitle'), markdown: t('newPending', { project: t('global') }), buttons: [{ label: t('btnProjects'), value: { act: 'show_projects' } }] };
        }
        pendingNew.delete(platform);
        return newConversation(platform, parsed.arg);
      }
      case 'prompt': {
        const pending = pendingNew.get(platform);
        if (pending) {
          pendingNew.delete(platform);
          return newConversation(platform, parsed.arg, pending.projectId);
        }
        return sendPrompt(platform, parsed.arg);
      }
      default: return null;
    }
  }

  async function dispatchCard(platform, value) {
    const act = String(value?.act || '');
    switch (act) {
      case 'show_projects': return projectsCard(platform);
      case 'pick_project': return convsCard(platform, String(value.pid || '').slice(0, 80) || 'outside-of-project');
      case 'show_convs': return convsCard(platform);
      case 'pick_conv': {
        const raw = String(value.cid || '').trim();
        const list = menus.get(platform)?.items || [];
        const found = list.find(c => c.id === raw || (raw.length >= 8 && c.id?.startsWith(raw)));
        const id = found?.id || (isConvId(raw) ? raw : '');
        return id ? pin(platform, id, found) : null;
      }
      case 'new_in_project': {
        const pid = String(value.pid || '').slice(0, 80);
        const proj = (menus.get(platform)?.kind === 'projects' ? menus.get(platform).items : []).find(p => p.projectId === pid);
        pendingNew.set(platform, { projectId: pid === 'outside-of-project' ? '' : pid });
        return { title: t('newTitle'), markdown: t('newPending', { project: proj?.name || (pid && pid !== 'outside-of-project' ? t('project', { id: pid.slice(0, 8) }) : t('global')) }) };
      }
      case 'use_auto': return unpin(platform);
      case 'open_desktop': return dispatch(platform, { cmd: 'open' });
      case 'show_status': return statusCard(platform);
      case 'shot': return shot(false);
      case 'shot_full': return shot(true);
      default: return null;
    }
  }

  function admit(platform, userId, chatId) {
    if (!limiter.hit(`${platform}:${userId}`)) {
      const last = limitedNotice.get(userId) || 0;
      if (now() - last < 60_000) return 'silent';
      limitedNotice.set(userId, now());
      return 'limited';
    }
    const b = store.binding(platform);
    if (chatId && b.pushChatId !== chatId) {
      b.pushChatId = chatId;
      store.saveBindings();
    }
    return 'ok';
  }

  async function handleMessage({ platform, userId = '', chatId = '', chatType = 'single', text = '', reply }) {
    if (!store.binding(platform) || !userId) return;
    // Replies can carry screenshots and conversation titles, so group chats are never served.
    if (chatType === 'group') {
      log(`${platform} group message ignored`);
      return;
    }
    const parsed = parseCommand(text);
    if (parsed.cmd === 'empty') return;
    if (parsed.cmd === 'pair' && !store.isOwner(platform, userId)) return tryPair(platform, userId, chatId, parsed.arg, reply);

    if (!store.isOwner(platform, userId)) {
      log(`${platform} message from unbound user rejected`);
      const last = strangerNotice.get(userId) || 0;
      if (now() - last > STRANGER_REPLY_MS && pairLimiter.hit(`stranger:${platform}`)) {
        strangerNotice.set(userId, now());
        if (strangerNotice.size > 200) strangerNotice.delete(strangerNotice.keys().next().value);
        await reply({ title: t('pairTitle'), markdown: t('notBound') });
      }
      return;
    }

    const gate = admit(platform, userId, chatId);
    if (gate === 'silent') return;
    if (gate === 'limited') {
      await reply({ title: t('helpTitle'), markdown: t('rateLimited') });
      return;
    }
    let spec;
    try {
      spec = await dispatch(platform, parsed);
    } catch (err) {
      spec = { title: t('helpTitle'), markdown: t('failed', { err: String(err?.message || err).slice(0, 200) }) };
    }
    if (spec) await reply(spec);
  }

  // Card buttons answer the platform callback right away and deliver the result as a follow-up message.
  function handleCard({ platform, userId = '', chatId = '', value = {}, reply }) {
    if (!store.isOwner(platform, userId)) {
      log(`${platform} card action from unbound user rejected`);
      return { toast: { type: 'warning', content: t('toastNoPerm') } };
    }
    const gate = admit(platform, userId, chatId);
    if (gate !== 'ok') return { toast: { type: 'warning', content: t('rateLimited') } };
    const done = (async () => {
      let spec;
      try {
        spec = await dispatchCard(platform, value);
      } catch (err) {
        spec = { title: t('helpTitle'), markdown: t('failed', { err: String(err?.message || err).slice(0, 200) }) };
      }
      if (spec) await reply(spec);
    })().catch(() => {});
    return { toast: { type: 'info', content: t('toastWorking') }, done };
  }

  return { handleMessage, handleCard, generatePairCode, pairState, armAutoClaim, disarmAutoClaim, autoClaimRemaining, badge, navButtons };
}
