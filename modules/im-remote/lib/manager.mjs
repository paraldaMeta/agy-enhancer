// Owns the IM long connections, QR onboarding, pairing and notifications.
// Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/im_bridge.mjs (createImBridgeManager)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { FeishuClient, feishuBotLink, feishuQrBegin, feishuQrPoll } from './feishu.mjs';
import { guardedFetch } from './hosts.mjs';
import { makeT } from './i18n.mjs';
import { renderQrSvg } from './qr-svg.mjs';
import { createRouter } from './router.mjs';
import { createRemoteRuntime } from './runtime.mjs';
import { createStore, maskId, maskSecret } from './store.mjs';
import { WecomClient, wecomQrBegin, wecomQrPoll } from './wecom.mjs';

export const PLATFORMS = ['feishu', 'wecom'];
const MAX_LOGS = 40;

export function svgDataUrl(text) {
  try { return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(renderQrSvg(text, { pxSize: 196 }))}`; } catch { return ''; }
}

export function createManager({ dataDir, fetchImpl = fetch, WebSocketImpl, pageAction, cdpClient, agentapi, convService, getOptions = () => ({}), getLang = () => 'en', log = () => {}, now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout }) {
  const store = createStore(dataDir);
  const t = makeT(getLang);
  const safeFetch = guardedFetch(fetchImpl);
  const logs = [];
  let running = false;
  let qr = null;
  let qrSeq = 0;
  let qrTimer = null;

  const addLog = (platform, msg) => {
    logs.unshift({ at: now(), platform, msg: String(msg).slice(0, 200) });
    if (logs.length > MAX_LOGS) logs.length = MAX_LOGS;
    log(`${platform}: ${msg}`);
  };

  const runtime = createRemoteRuntime({
    pageAction, cdpClient, agentapi, convService, getOptions, t, now, setTimer, clearTimer,
    onTurnFinished: info => notifyTurnFinished(info)
  });

  const router = createRouter({
    store, runtime, t, now,
    log: msg => addLog('router', msg),
    rateLimit: () => getOptions().rateLimitPerMin || 12
  });

  const feishu = new FeishuClient({
    fetchImpl: safeFetch,
    WebSocketImpl,
    log: msg => addLog('feishu', msg),
    onMessage: m => router.handleMessage(m),
    onCard: c => router.handleCard({ ...c, reply: spec => feishu.sendSpec(c.chatId || store.binding('feishu').pushChatId, spec) })
  });

  const wecom = new WecomClient({
    WebSocketImpl,
    log: msg => addLog('wecom', msg),
    onMessage: m => router.handleMessage(m),
    // Proactive WeCom messages cannot carry images; only the passive reply to a text message can.
    onCard: c => router.handleCard({ ...c, reply: spec => wecom.sendSpec(c.chatId, spec.image ? { ...spec, image: null, markdown: `${spec.markdown}\n\n${t('wecomShotHint')}` } : spec) })
  });

  const clients = { feishu, wecom };

  const platformOn = p => getOptions()[p] !== false;

  function connect(platform) {
    const c = store.creds[platform];
    if (!running || !platformOn(platform)) {
      clients[platform].stop();
      return;
    }
    if (platform === 'feishu' && c.appId && c.appSecret) feishu.start(c);
    else if (platform === 'wecom' && c.botId && c.secret) wecom.start(c);
    else clients[platform].stop();
  }

  async function send(platform, spec) {
    const chat = store.binding(platform).pushChatId;
    if (!chat || clients[platform].state !== 'connected') return { ok: false, error: 'not connected' };
    return clients[platform].sendSpec(chat, spec);
  }

  async function notifyTurnFinished({ convId, title, workspace, excerpt, platform }) {
    if (getOptions().notifyOnFinish === false) return;
    const body = String(excerpt || '').replace(/^\s*(?:Agent\s+said|Agent\s+回复)\s*[:：]?\s*/i, '').trim().slice(0, 1400) || t('doneEmpty');
    const spec = { title: t('doneTitle'), markdown: `${t('doneFrom', { conv: router.badge({ convId, title, workspace }) })}\n\n${body}`, buttons: router.navButtons() };
    const targets = PLATFORMS.includes(platform) ? [platform] : PLATFORMS;
    for (const p of targets) {
      if (store.binding(p).owners.length) await send(p, spec).catch(() => {});
    }
  }

  function cancelQr() {
    qrSeq++;
    if (qrTimer) clearTimer(qrTimer);
    qrTimer = null;
    qr = null;
  }

  async function startQr(platform, domain = 'feishu') {
    cancelQr();
    const seq = qrSeq;
    if (!PLATFORMS.includes(platform)) throw new Error('unknown platform');
    let dom = domain === 'lark' ? 'lark' : 'feishu';
    qr = { platform, status: 'loading', startedAt: now(), expiresAt: now() + 300_000 };
    let begin;
    try {
      begin = platform === 'feishu' ? await feishuQrBegin(safeFetch, dom) : await wecomQrBegin(safeFetch);
    } catch (err) {
      if (seq === qrSeq) qr = { ...qr, status: 'error', error: String(err?.message || err).slice(0, 160) };
      addLog(platform, 'QR onboarding unavailable');
      return snapshot();
    }
    if (seq !== qrSeq) return snapshot();
    qr = { platform, status: 'waiting', qrUrl: begin.qrUrl, pageUrl: begin.pageUrl || '', qrImage: svgDataUrl(begin.qrUrl), startedAt: now(), expiresAt: now() + begin.ttlMs };
    addLog(platform, 'QR onboarding started');
    let interval = begin.intervalMs;
    const poll = () => {
      qrTimer = setTimer(async () => {
        qrTimer = null;
        if (seq !== qrSeq || !qr) return;
        if (now() > qr.expiresAt) {
          qr = { ...qr, status: 'expired' };
          return;
        }
        let res;
        try {
          res = platform === 'feishu' ? await feishuQrPoll(safeFetch, dom, begin.deviceCode) : await wecomQrPoll(safeFetch, begin.scode);
        } catch {
          res = { status: 'pending' };
        }
        if (seq !== qrSeq) return;
        if (res.status === 'switch-lark') {
          dom = 'lark';
          interval = Math.max(interval, 2000);
          return poll();
        }
        if (res.status === 'slow_down') {
          interval += 5000;
          return poll();
        }
        if (res.status === 'success') return finishQr(platform, dom, res);
        if (res.status === 'pending') return poll();
        qr = { ...qr, status: res.status === 'denied' ? 'denied' : res.status === 'expired' ? 'expired' : 'error' };
      }, interval);
      qrTimer?.unref?.();
    };
    poll();
    return snapshot();
  }

  function finishQr(platform, domain, res) {
    if (platform === 'feishu') {
      store.setCreds('feishu', { appId: res.appId, appSecret: res.appSecret, domain, verificationToken: '', encryptKey: '' });
      if (res.openId) store.addOwner('feishu', res.openId, res.openId);
    } else {
      store.setCreds('wecom', { botId: res.botId, secret: res.secret });
    }
    addLog(platform, res.openId ? 'QR onboarding finished; scanner bound as owner' : 'QR onboarding finished; send a pairing code from the panel to bind your account');
    qr = { ...qr, status: 'success', ownerBound: Boolean(res.openId), botLink: platform === 'feishu' ? feishuBotLink(res.appId, domain) : '' };
    if (qr.botLink) qr.botLinkImage = svgDataUrl(qr.botLink);
    connect(platform);
  }

  function platformSnapshot(p) {
    const c = store.creds[p];
    const b = store.binding(p);
    const st = clients[p].status();
    const base = {
      enabled: platformOn(p),
      configured: p === 'feishu' ? Boolean(c.appId && c.appSecret) : Boolean(c.botId && c.secret),
      ...st,
      owners: b.owners.map(maskId),
      hasPushChat: Boolean(b.pushChatId),
      pinnedConvId: b.pinnedConvId,
      autoClaimSec: router.autoClaimRemaining(p)
    };
    if (p === 'feishu') {
      const botLink = c.appId ? feishuBotLink(c.appId, c.domain) : '';
      return { ...base, appId: c.appId, domain: c.domain, secretMask: maskSecret(c.appSecret), hasVerificationToken: Boolean(c.verificationToken), hasEncryptKey: Boolean(c.encryptKey), botLink };
    }
    return { ...base, botId: c.botId, secretMask: maskSecret(c.secret) };
  }

  function snapshot() {
    const q = qr ? { ...qr, expiresInSec: Math.max(0, Math.ceil((qr.expiresAt - now()) / 1000)) } : null;
    return {
      running,
      feishu: platformSnapshot('feishu'),
      wecom: platformSnapshot('wecom'),
      pairing: router.pairState(),
      qr: q,
      delivery: { agentapi: agentapi.available(), localService: convService.available(), mode: getOptions().deliveryMode || 'auto' },
      logs: logs.slice(0, 20)
    };
  }

  return {
    store,
    router,
    runtime,
    clients,
    snapshot,
    start() {
      running = true;
      for (const p of PLATFORMS) connect(p);
    },
    stop() {
      running = false;
      cancelQr();
      runtime.stop();
      for (const p of PLATFORMS) clients[p].stop();
    },
    onOptions() {
      if (!running) return;
      for (const p of PLATFORMS) if (platformOn(p) === clients[p].closed) connect(p);
    },
    setCreds(platform, patch) {
      if (!PLATFORMS.includes(platform)) throw new Error('unknown platform');
      store.setCreds(platform, patch);
      addLog(platform, 'credentials updated');
      connect(platform);
      return snapshot();
    },
    clearCreds(platform) {
      if (!PLATFORMS.includes(platform)) throw new Error('unknown platform');
      clients[platform].stop();
      store.clearCreds(platform);
      store.clearOwners(platform);
      router.disarmAutoClaim(platform);
      addLog(platform, 'credentials and bindings cleared');
      return snapshot();
    },
    reconnect(platform) {
      for (const p of PLATFORMS) if (!platform || platform === p) connect(p);
      return snapshot();
    },
    startQr,
    cancelQr() {
      cancelQr();
      return snapshot();
    },
    pair() {
      router.generatePairCode();
      return snapshot();
    },
    removeOwner(platform, index) {
      const b = store.binding(platform);
      const id = b?.owners[Number(index)];
      if (!id) throw new Error('no such owner');
      store.removeOwner(platform, id);
      addLog(platform, 'owner removed');
      return snapshot();
    },
    unpin(platform) {
      const b = store.binding(platform);
      if (!b) throw new Error('unknown platform');
      b.pinnedConvId = '';
      store.saveBindings();
      return snapshot();
    },
    async test(platform) {
      const targets = PLATFORMS.includes(platform) ? [platform] : PLATFORMS;
      const results = [];
      for (const p of targets) {
        if (!store.binding(p).pushChatId) {
          results.push({ platform: p, ok: false, error: 'not bound' });
          continue;
        }
        const r = await send(p, { title: t('testTitle'), markdown: t('testBody'), buttons: router.navButtons() }).catch(err => ({ ok: false, error: String(err?.message || err) }));
        results.push({ platform: p, ok: Boolean(r?.ok), error: r?.error || '' });
      }
      return { results, ...snapshot() };
    }
  };
}
