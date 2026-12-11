// Feishu / Lark long-connection bot client.
// Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/im_bridge.mjs (FeishuWsBridge, card builder, QR onboarding)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { assertAllowedUrl, FEISHU_ACCOUNTS, FEISHU_OPEN } from './hosts.mjs';
import { createDedupSet, decodePbbp2Frame, encodePbbp2Frame, FeishuFragmentAssembler } from './pbbp2.mjs';

const timeout = ms => AbortSignal.timeout(ms);

export function stripMentions(text) {
  return String(text || '').replace(/@_user_\d+\s*/g, '').replace(/^@[^\s@]+\s+/g, '').trim();
}

function safeEqual(a, b) {
  const x = Buffer.from(String(a || ''));
  const y = Buffer.from(String(b || ''));
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
}

export function decryptFeishu(encrypt, encryptKey) {
  const key = createHash('sha256').update(String(encryptKey)).digest();
  const buf = Buffer.from(String(encrypt), 'base64');
  if (buf.length < 32) throw new Error('bad ciphertext');
  const decipher = createDecipheriv('aes-256-cbc', key, buf.subarray(0, 16));
  return Buffer.concat([decipher.update(buf.subarray(16)), decipher.final()]).toString('utf8');
}

// Long-connection frames arrive on a TLS socket opened with AppID/AppSecret; on top of that every event must name our
// app, match the verification token when one is configured, and be encrypted when an encrypt key is configured.
export function authenticateFeishuEvent(raw, { appId, verificationToken = '', encryptKey = '' }) {
  let evt = raw;
  if (encryptKey) {
    if (!evt || typeof evt.encrypt !== 'string') return { ok: false, reason: 'not-encrypted' };
    try { evt = JSON.parse(decryptFeishu(evt.encrypt, encryptKey)); } catch { return { ok: false, reason: 'decrypt-failed' }; }
  }
  if (!evt || typeof evt !== 'object') return { ok: false, reason: 'bad-event' };
  const eventAppId = evt.header?.app_id || evt.app_id || '';
  if (!safeEqual(eventAppId, appId)) return { ok: false, reason: 'app-mismatch' };
  if (verificationToken && !safeEqual(evt.header?.token || evt.token, verificationToken)) return { ok: false, reason: 'token-mismatch' };
  return { ok: true, event: evt };
}

export function buildFeishuCard({ title = 'Antigravity', markdown = '', buttons = [] } = {}) {
  const elements = [{ tag: 'markdown', content: String(markdown || '').slice(0, 11_000) }];
  const btns = (Array.isArray(buttons) ? buttons : []).filter(b => b && b.label && b.value);
  if (btns.length) {
    elements.push({ tag: 'hr' });
    for (let i = 0; i < btns.length; i += 3) {
      elements.push({
        tag: 'action',
        actions: btns.slice(i, i + 3).map(b => ({
          tag: 'button',
          text: { tag: 'plain_text', content: String(b.label).slice(0, 22) },
          type: b.kind === 'primary' ? 'primary' : 'default',
          value: b.value
        }))
      });
    }
  }
  return {
    config: { wide_screen_mode: true, update_multi: true },
    header: { title: { tag: 'plain_text', content: String(title).slice(0, 80) }, template: 'indigo' },
    elements
  };
}

export function parseFeishuText(msg) {
  try {
    const content = JSON.parse(msg.content || '{}');
    if (msg.message_type === 'text') return stripMentions(content.text || '');
    if (msg.message_type === 'post') {
      const blocks = content.content || content.zh_cn?.content || content.en_us?.content || [];
      return stripMentions(blocks.flat().map(n => n?.text || '').join(' '));
    }
  } catch {}
  return '';
}

export class FeishuClient {
  constructor({ fetchImpl, WebSocketImpl, log = () => {}, onMessage, onCard, onState }) {
    this.fetch = fetchImpl;
    this.WebSocketImpl = WebSocketImpl;
    this.log = log;
    this.onMessage = onMessage;
    this.onCard = onCard;
    this.onState = onState;
    this.cfg = null;
    this.state = 'disconnected';
    this.lastError = '';
    this.connectedAt = 0;
    this.ws = null;
    this.pingTimer = null;
    this.reconnectTimer = null;
    this.attempt = 0;
    this.closed = true;
    this.serviceId = 0;
    this.pingMs = 120_000;
    this.assembler = new FeishuFragmentAssembler();
    this.dedup = createDedupSet();
    this.token = '';
    this.tokenExp = 0;
  }

  get base() {
    return FEISHU_OPEN[this.cfg?.domain] || FEISHU_OPEN.feishu;
  }

  setState(state, err = '') {
    this.state = state;
    this.lastError = err;
    if (state === 'connected') this.connectedAt = Date.now();
    this.onState?.();
  }

  status() {
    return { state: this.state, lastError: this.lastError, connectedAt: this.connectedAt };
  }

  start(cfg) {
    this.stop();
    this.cfg = { ...cfg };
    if (!cfg.appId || !cfg.appSecret) return;
    this.closed = false;
    this.attempt = 0;
    void this.connect();
  }

  stop() {
    this.closed = true;
    clearTimeout(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.pingTimer = this.reconnectTimer = null;
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch {}
    }
    this.token = '';
    this.tokenExp = 0;
    if (this.state !== 'disconnected') this.setState('disconnected');
  }

  async connect() {
    if (this.closed) return;
    this.setState(this.attempt ? 'reconnecting' : 'connecting');
    try {
      const res = await this.fetch(`${this.base}/callback/ws/endpoint`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', locale: 'en' },
        body: JSON.stringify({ AppID: this.cfg.appId, AppSecret: this.cfg.appSecret }),
        signal: timeout(15_000)
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.code !== 0 || !data?.data?.URL) {
        const err = new Error(`endpoint code=${data?.code ?? res.status}`);
        err.fatal = [1000040343, 1000040344, 1000040345, 514].includes(Number(data?.code)) || res.status === 403;
        throw err;
      }
      const url = assertAllowedUrl(data.data.URL, ['wss:']);
      this.serviceId = Number(url.searchParams.get('service_id') || 0);
      this.pingMs = Math.max(15, Number(data.data.ClientConfig?.PingInterval) || 120) * 1000;
      if (this.closed) return;
      const ws = new this.WebSocketImpl(url.toString());
      ws.binaryType = 'arraybuffer';
      this.ws = ws;
      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.attempt = 0;
        this.setState('connected');
        this.log('feishu connected');
        this.schedulePing();
      };
      ws.onmessage = ev => { if (this.ws === ws) void this.handleFrame(ev.data); };
      ws.onerror = () => { if (this.ws === ws) this.lastError = 'websocket error'; };
      ws.onclose = ev => {
        if (this.ws !== ws) return;
        this.ws = null;
        clearTimeout(this.pingTimer);
        this.scheduleReconnect(`closed ${ev?.code ?? ''}`.trim());
      };
    } catch (err) {
      const msg = String(err?.message || err);
      this.log(`feishu connect failed: ${msg}`);
      if (err?.fatal) this.setState('error', msg);
      else this.scheduleReconnect(msg);
    }
  }

  schedulePing() {
    clearTimeout(this.pingTimer);
    if (this.closed) return;
    this.pingTimer = setTimeout(() => {
      if (this.closed || !this.ws || this.ws.readyState !== 1) return;
      try {
        this.ws.send(encodePbbp2Frame({ SeqID: 0n, LogID: 0n, service: this.serviceId, method: 0, headers: [{ key: 'type', value: 'ping' }] }));
      } catch {}
      this.schedulePing();
    }, this.pingMs);
    this.pingTimer.unref?.();
  }

  scheduleReconnect(reason) {
    if (this.closed) return;
    this.attempt++;
    const delay = Math.min(30_000, 3000 * Math.pow(1.6, Math.min(this.attempt - 1, 6)));
    this.setState('reconnecting', reason);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => { void this.connect(); }, delay);
    this.reconnectTimer.unref?.();
  }

  async handleFrame(raw) {
    let buf;
    if (Buffer.isBuffer(raw)) buf = raw;
    else if (raw instanceof ArrayBuffer) buf = Buffer.from(raw);
    else if (ArrayBuffer.isView(raw)) buf = Buffer.from(raw.buffer, raw.byteOffset, raw.byteLength);
    else return;
    let frame;
    try { frame = decodePbbp2Frame(buf); } catch { return; }
    const h = Object.fromEntries((frame.headers || []).map(x => [x.key, x.value]));
    if (frame.method === 0) {
      if (h.type === 'pong' && frame.payload?.length) {
        try {
          const cfg = JSON.parse(frame.payload.toString('utf8'));
          if (cfg.PingInterval) this.pingMs = Math.max(15, Number(cfg.PingInterval)) * 1000;
        } catch {}
      }
      return;
    }
    if (frame.method !== 1 || (h.type !== 'event' && h.type !== 'card')) return;
    if (Number(h.sum) > 64) return;
    const merged = this.assembler.merge({ messageId: h.message_id, sum: h.sum, seq: h.seq, data: frame.payload });
    if (!merged) return;
    const t0 = Date.now();
    const ack = (obj = { code: 200 }) => {
      try {
        if (this.ws?.readyState === 1) {
          this.ws.send(encodePbbp2Frame({
            ...frame,
            headers: [...(frame.headers || []), { key: 'biz_rt', value: String(Date.now() - t0) }],
            payload: Buffer.from(JSON.stringify(obj), 'utf8')
          }));
        }
      } catch {}
    };

    let parsed;
    try { parsed = JSON.parse(merged.toString('utf8')); } catch { ack(); return; }
    const auth = authenticateFeishuEvent(parsed, this.cfg);
    if (!auth.ok) {
      ack();
      this.log(`feishu event rejected (${auth.reason})`);
      return;
    }
    const evt = auth.event;
    const type = evt.header?.event_type || '';

    if (h.type === 'card' || type === 'card.action.trigger') {
      const id = evt.header?.event_id || h.message_id || '';
      if (id && this.dedup.hasOrAdd(`card:${id}`)) { ack(); return; }
      const ev = evt.event || {};
      const result = await Promise.race([
        Promise.resolve(this.onCard?.({
          platform: 'feishu',
          userId: ev.operator?.open_id || '',
          chatId: ev.context?.open_chat_id || '',
          value: ev.action?.value || {}
        })).catch(() => null),
        new Promise(r => setTimeout(r, 2400, null))
      ]);
      const body = result?.toast ? { toast: result.toast } : null;
      ack(body ? { code: 200, headers: {}, data: Buffer.from(JSON.stringify(body)).toString('base64') } : { code: 200 });
      return;
    }

    ack();
    if (type !== 'im.message.receive_v1') return;
    const msg = evt.event?.message;
    const sender = evt.event?.sender;
    if (!msg || sender?.sender_type === 'app') return;
    const msgId = msg.message_id || evt.header?.event_id;
    if (this.dedup.hasOrAdd(msgId)) return;
    const text = parseFeishuText(msg);
    if (!text) return;
    const chatId = msg.chat_id || '';
    try {
      await this.onMessage?.({
        platform: 'feishu',
        userId: sender?.sender_id?.open_id || '',
        chatId,
        chatType: msg.chat_type === 'p2p' ? 'single' : 'group',
        text,
        reply: spec => this.sendSpec(chatId, spec)
      });
    } catch (err) {
      this.log(`feishu handler failed: ${err?.message || err}`);
    }
  }

  async tenantToken() {
    if (this.token && Date.now() < this.tokenExp) return this.token;
    const res = await this.fetch(`${this.base}/open-apis/auth/v3/tenant_access_token/internal`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ app_id: this.cfg.appId, app_secret: this.cfg.appSecret }),
      signal: timeout(12_000)
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.code !== 0 || !data.tenant_access_token) throw new Error(`tenant token code=${data?.code ?? res.status}`);
    this.token = data.tenant_access_token;
    this.tokenExp = Date.now() + (Math.max(600, Number(data.expire) || 7200) - 300) * 1000;
    return this.token;
  }

  async postMessage(receiveId, msgType, content) {
    const idType = String(receiveId).startsWith('ou_') ? 'open_id' : 'chat_id';
    const token = await this.tenantToken();
    const res = await this.fetch(`${this.base}/open-apis/im/v1/messages?receive_id_type=${idType}`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
      body: JSON.stringify({ receive_id: receiveId, msg_type: msgType, content: JSON.stringify(content) }),
      signal: timeout(12_000)
    });
    const data = await res.json().catch(() => ({}));
    return { ok: res.ok && data.code === 0, error: data?.msg || (res.ok ? '' : `HTTP ${res.status}`) };
  }

  async sendSpec(receiveId, { title = '', markdown = '', buttons = [], image = null } = {}) {
    if (!receiveId || !this.cfg?.appId) return { ok: false, error: 'not configured' };
    let out = { ok: true };
    if (markdown) {
      out = await this.postMessage(receiveId, 'interactive', buildFeishuCard({ title, markdown, buttons }));
      if (!out.ok) out = await this.postMessage(receiveId, 'text', { text: `${title ? `[${title}]\n` : ''}${markdown}`.slice(0, 4000) });
    }
    if (image?.length) out = await this.sendImage(receiveId, image);
    return out;
  }

  async sendImage(receiveId, image) {
    const token = await this.tenantToken();
    const boundary = `----ptmodPlus${randomBytes(8).toString('hex')}`;
    const body = Buffer.concat([
      Buffer.from(`--${boundary}\r\nContent-Disposition: form-data; name="image_type"\r\n\r\nmessage\r\n--${boundary}\r\nContent-Disposition: form-data; name="image"; filename="antigravity.jpg"\r\nContent-Type: image/jpeg\r\n\r\n`),
      image,
      Buffer.from(`\r\n--${boundary}--\r\n`)
    ]);
    const up = await this.fetch(`${this.base}/open-apis/im/v1/images`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': `multipart/form-data; boundary=${boundary}` },
      body,
      signal: timeout(30_000)
    });
    const data = await up.json().catch(() => ({}));
    const key = data?.data?.image_key;
    if (!up.ok || data.code !== 0 || !key) return { ok: false, error: data?.msg || `upload HTTP ${up.status}` };
    return this.postMessage(receiveId, 'image', { image_key: key });
  }
}

// Device-flow app registration: the phone scans, confirms, and Feishu returns a fresh PersonalAgent app plus the
// scanner's open_id, which becomes the first owner.
export async function feishuQrBegin(fetchImpl, domain = 'feishu') {
  const base = FEISHU_ACCOUNTS[domain] || FEISHU_ACCOUNTS.feishu;
  const post = async params => {
    const res = await fetchImpl(`${base}/oauth/v1/app/registration`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(params).toString(),
      signal: timeout(12_000)
    });
    return { res, data: await res.json().catch(() => ({})) };
  };
  const init = await post({ action: 'init' });
  if (!init.res.ok || !init.data?.supported_auth_methods?.includes?.('client_secret')) throw new Error(init.data?.error_description || 'registration unavailable');
  const begin = await post({ action: 'begin', archetype: 'PersonalAgent', auth_method: 'client_secret', request_user_info: 'open_id' });
  if (!begin.res.ok || !begin.data?.device_code || !begin.data?.verification_uri_complete) throw new Error(begin.data?.error_description || 'registration begin failed');
  const qrUrl = new URL(begin.data.verification_uri_complete);
  if (qrUrl.protocol !== 'https:') throw new Error('unexpected verification URL');
  qrUrl.searchParams.set('from', 'onboard');
  return {
    deviceCode: String(begin.data.device_code),
    qrUrl: qrUrl.toString(),
    intervalMs: Math.max(2000, (Number(begin.data.interval) || 5) * 1000),
    ttlMs: Math.min(900, Math.max(60, Number(begin.data.expires_in) || 300)) * 1000
  };
}

export async function feishuQrPoll(fetchImpl, domain, deviceCode) {
  const base = FEISHU_ACCOUNTS[domain] || FEISHU_ACCOUNTS.feishu;
  const res = await fetchImpl(`${base}/oauth/v1/app/registration`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ action: 'poll', device_code: deviceCode }).toString(),
    signal: timeout(12_000)
  });
  const data = await res.json().catch(() => ({}));
  if (data?.user_info?.tenant_brand === 'lark' && domain !== 'lark') return { status: 'switch-lark' };
  if (data?.client_id && data?.client_secret) {
    return { status: 'success', appId: String(data.client_id), appSecret: String(data.client_secret), openId: String(data.user_info?.open_id || '') };
  }
  const err = String(data?.error || '');
  if (err === 'slow_down') return { status: 'slow_down' };
  if (err === 'access_denied') return { status: 'denied' };
  if (err === 'expired_token') return { status: 'expired' };
  return { status: 'pending' };
}

export function feishuBotLink(appId, domain = 'feishu') {
  const host = domain === 'lark' ? 'applink.larksuite.com' : 'applink.feishu.cn';
  return `https://${host}/client/bot/open?appId=${encodeURIComponent(appId)}`;
}
