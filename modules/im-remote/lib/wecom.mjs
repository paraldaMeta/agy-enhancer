// WeCom (企业微信) smart-robot long-connection client.
// Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/im_bridge.mjs (WeComAiBotBridge, button card, QR onboarding)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { platform as osPlatform } from 'node:os';
import { assertAllowedUrl, WECOM_QR_GENERATE, WECOM_QR_PAGE, WECOM_QR_QUERY, WECOM_WS_URL } from './hosts.mjs';
import { createDedupSet } from './pbbp2.mjs';
import { stripMentions } from './feishu.mjs';

const reqId = prefix => `${prefix}_${Date.now()}_${randomBytes(4).toString('hex')}`;

export function encodeWecomKey(value = {}) {
  const act = String(value?.act || '').trim();
  if (act === 'pick_project') return `pp:${String(value.pid || '').slice(0, 48)}`;
  if (act === 'pick_conv') return `pc:${String(value.cid || '').slice(0, 48)}`;
  if (act === 'new_in_project') return `np:${String(value.pid || '').slice(0, 48)}`;
  return act ? `a:${act.slice(0, 48)}` : 'noop';
}

export function decodeWecomKey(raw = '') {
  const k = String(raw || '').trim();
  if (k.startsWith('pp:')) return { act: 'pick_project', pid: k.slice(3) };
  if (k.startsWith('pc:')) return { act: 'pick_conv', cid: k.slice(3) };
  if (k.startsWith('np:')) return { act: 'new_in_project', pid: k.slice(3) };
  if (k.startsWith('a:')) return { act: k.slice(2) };
  return { act: k };
}

const plain = (md, max) => String(md || '').replace(/```[\s\S]*?```/g, ' ').replace(/[*_`#>]/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/\s+/g, ' ').trim().slice(0, max);

export function buildWecomCard({ title = 'Antigravity', markdown = '', buttons = [] } = {}) {
  const btns = (Array.isArray(buttons) ? buttons : []).filter(b => b && b.label && b.value).slice(0, 6);
  const sub = plain(markdown, 160);
  return {
    card_type: 'button_interaction',
    main_title: { title: String(title).slice(0, 36), desc: 'Antigravity' },
    ...(sub ? { sub_title_text: sub } : {}),
    task_id: reqId('card').slice(0, 120),
    button_list: btns.map(b => ({ text: String(b.label).slice(0, 18), style: b.kind === 'primary' ? 1 : 2, key: encodeWecomKey(b.value).slice(0, 64) }))
  };
}

export function parseWecomText(body) {
  if (body.msgtype === 'text') return stripMentions(body.text?.content || '');
  if (body.msgtype === 'voice') return stripMentions(body.voice?.content || '');
  if (body.msgtype === 'mixed' && Array.isArray(body.mixed?.msg_item)) {
    return stripMentions(body.mixed.msg_item.filter(x => x?.msgtype === 'text').map(x => x.text?.content || '').join(' '));
  }
  return '';
}

function sameBot(a, b) {
  if (!a) return true;
  const x = Buffer.from(String(a));
  const y = Buffer.from(String(b));
  return x.length === y.length && timingSafeEqual(x, y);
}

export class WecomClient {
  constructor({ WebSocketImpl, log = () => {}, onMessage, onCard, onState }) {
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
    this.subReqId = '';
    this.dedup = createDedupSet();
    this.pending = new Map();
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
    if (!cfg.botId || !cfg.secret) return;
    this.closed = false;
    this.attempt = 0;
    this.connect();
  }

  stop() {
    this.closed = true;
    clearInterval(this.pingTimer);
    clearTimeout(this.reconnectTimer);
    this.pingTimer = this.reconnectTimer = null;
    for (const p of this.pending.values()) {
      clearTimeout(p.timer);
      p.resolve({ errcode: -1, errmsg: 'closed' });
    }
    this.pending.clear();
    if (this.ws) {
      const ws = this.ws;
      this.ws = null;
      ws.onopen = ws.onmessage = ws.onerror = ws.onclose = null;
      try { ws.close(); } catch {}
    }
    if (this.state !== 'disconnected') this.setState('disconnected');
  }

  connect() {
    if (this.closed) return;
    this.setState(this.attempt ? 'reconnecting' : 'connecting');
    try {
      assertAllowedUrl(WECOM_WS_URL, ['wss:']);
      const ws = new this.WebSocketImpl(WECOM_WS_URL);
      this.ws = ws;
      ws.onopen = () => {
        if (this.ws !== ws) return;
        this.subReqId = reqId('aibot_subscribe');
        this.raw({ cmd: 'aibot_subscribe', headers: { req_id: this.subReqId }, body: { bot_id: this.cfg.botId, secret: this.cfg.secret } });
      };
      ws.onmessage = ev => {
        if (this.ws !== ws) return;
        void this.handleFrame(typeof ev.data === 'string' ? ev.data : Buffer.from(ev.data).toString('utf8'));
      };
      ws.onerror = () => { if (this.ws === ws) this.lastError = 'websocket error'; };
      ws.onclose = ev => {
        if (this.ws !== ws) return;
        clearInterval(this.pingTimer);
        this.ws = null;
        if (this.state !== 'error') this.scheduleReconnect(`closed ${ev?.code ?? ''}`.trim());
      };
    } catch (err) {
      this.scheduleReconnect(String(err?.message || err));
    }
  }

  raw(obj) {
    if (!this.ws || this.ws.readyState !== 1) return false;
    this.ws.send(JSON.stringify(obj));
    return true;
  }

  withAck(frame, ms = 10_000) {
    return new Promise(resolve => {
      const id = frame?.headers?.req_id;
      if (!this.raw(frame)) return resolve({ errcode: -1, errmsg: 'not connected' });
      if (!id) return resolve({ errcode: 0 });
      const timer = setTimeout(() => { this.pending.delete(id); resolve({ errcode: -2, errmsg: 'ack timeout' }); }, ms);
      timer.unref?.();
      this.pending.set(id, { resolve, timer });
    });
  }

  scheduleReconnect(reason) {
    if (this.closed) return;
    this.attempt++;
    const delay = Math.min(30_000, 3000 * Math.pow(1.6, Math.min(this.attempt - 1, 6)));
    this.setState('reconnecting', reason);
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = setTimeout(() => this.connect(), delay);
    this.reconnectTimer.unref?.();
  }

  async handleFrame(text) {
    let frame;
    try { frame = JSON.parse(text); } catch { return; }
    const id = frame?.headers?.req_id || '';
    if (id && id === this.subReqId) {
      if (Number(frame.errcode) === 0) {
        this.attempt = 0;
        this.setState('connected');
        this.log('wecom subscribed');
        clearInterval(this.pingTimer);
        this.pingTimer = setInterval(() => this.raw({ cmd: 'ping', headers: { req_id: reqId('ping') } }), 30_000);
        this.pingTimer.unref?.();
      } else {
        this.setState('error', `subscribe errcode=${frame.errcode}`);
        try { this.ws?.close(); } catch {}
      }
      return;
    }
    if (!frame.cmd && id.startsWith('ping_')) return;
    if (!frame.cmd && this.pending.has(id)) {
      const p = this.pending.get(id);
      this.pending.delete(id);
      clearTimeout(p.timer);
      p.resolve(frame);
      return;
    }
    // Frames are only trusted once the subscription (bot_id + secret) succeeded on this socket.
    if (this.state !== 'connected') return;
    const body = frame.body || {};
    if (!sameBot(body.aibotid, this.cfg.botId)) {
      this.log('wecom frame for another bot dropped');
      return;
    }
    const userId = body.from?.userid || '';
    const chatType = body.chattype === 'group' ? 'group' : 'single';
    const chatId = chatType === 'group' ? (body.chatid || userId) : userId;

    if (frame.cmd === 'aibot_event_callback') {
      const evType = body.event?.eventtype || body.event_type || '';
      if (evType === 'disconnected_event') {
        this.setState('error', 'kicked: same bot connected elsewhere');
        this.closed = true;
        return;
      }
      if (evType === 'template_card_event') {
        const evId = body.eventid || body.msgid || id;
        if (evId && this.dedup.hasOrAdd(`card:${evId}`)) return;
        const key = String(body.event?.template_card_event?.event_key || '');
        await Promise.resolve(this.onCard?.({ platform: 'wecom', userId, chatId, value: decodeWecomKey(key) })).catch(() => {});
      }
      return;
    }
    if (frame.cmd !== 'aibot_msg_callback') return;
    if (this.dedup.hasOrAdd(body.msgid || id)) return;
    const msgText = parseWecomText(body);
    if (!msgText) return;
    let replied = false;
    const reply = async spec => {
      // The passive reply slot (req_id) can be used once; later replies go out as proactive messages.
      if (replied) return this.sendSpec(chatId, spec);
      replied = true;
      return this.respond(id, chatId, spec);
    };
    try {
      await this.onMessage?.({ platform: 'wecom', userId, chatId, chatType, text: msgText, reply });
    } catch (err) {
      this.log(`wecom handler failed: ${err?.message || err}`);
    }
  }

  async respond(id, chatId, { title = '', markdown = '', buttons = [], image = null } = {}) {
    const md = title ? `### ${title}\n${markdown}` : markdown;
    if (buttons?.length && !image?.length) {
      const ack = await this.withAck({ cmd: 'aibot_respond_msg', headers: { req_id: id }, body: { msgtype: 'template_card', template_card: buildWecomCard({ title, markdown, buttons }) } });
      if (Number(ack?.errcode) === 0) return { ok: true };
    }
    const stream = { id: reqId('stream'), finish: true, content: String(md || '').slice(0, 18_000) };
    if (image?.length) stream.msg_item = [{ msgtype: 'image', image: { base64: image.toString('base64'), md5: createHash('md5').update(image).digest('hex') } }];
    const ack = await this.withAck({ cmd: 'aibot_respond_msg', headers: { req_id: id }, body: { msgtype: 'stream', stream } });
    if (Number(ack?.errcode) !== 0 && chatId && md) return this.sendSpec(chatId, { title, markdown });
    return { ok: Number(ack?.errcode) === 0, error: ack?.errmsg || '' };
  }

  async sendSpec(chatid, { title = '', markdown = '', buttons = [] } = {}) {
    if (!chatid || this.state !== 'connected') return { ok: false, error: 'not connected' };
    if (buttons?.length) {
      const ack = await this.withAck({ cmd: 'aibot_send_msg', headers: { req_id: reqId('aibot_send_msg') }, body: { chatid, msgtype: 'template_card', template_card: buildWecomCard({ title, markdown, buttons }) } });
      if (Number(ack?.errcode) === 0) return { ok: true };
    }
    const content = (title ? `### ${title}\n${markdown}` : markdown).slice(0, 18_000);
    const ack = await this.withAck({ cmd: 'aibot_send_msg', headers: { req_id: reqId('aibot_send_msg') }, body: { chatid, msgtype: 'markdown', markdown: { content } } });
    return { ok: Number(ack?.errcode) === 0, error: ack?.errmsg || '' };
  }
}

export async function wecomQrBegin(fetchImpl) {
  const plat = { darwin: 1, win32: 2, linux: 3 }[osPlatform()] || 0;
  const res = await fetchImpl(`${WECOM_QR_GENERATE}?source=wecom-cli&plat=${plat}`, { signal: AbortSignal.timeout(12_000) });
  const data = await res.json().catch(() => ({}));
  const scode = String(data?.data?.scode || '').trim();
  const authUrl = String(data?.data?.auth_url || '').trim();
  if (!res.ok || !scode || !/^https:\/\//.test(authUrl)) throw new Error(data?.errmsg || `qr generate HTTP ${res.status}`);
  return { scode, qrUrl: authUrl, pageUrl: `${WECOM_QR_PAGE}?source=wecom-cli&scode=${encodeURIComponent(scode)}`, intervalMs: 3000, ttlMs: 300_000 };
}

export async function wecomQrPoll(fetchImpl, scode) {
  const res = await fetchImpl(`${WECOM_QR_QUERY}?scode=${encodeURIComponent(scode)}`, { signal: AbortSignal.timeout(10_000) });
  const data = await res.json().catch(() => ({}));
  const st = String(data?.data?.status || '');
  if (st === 'success') {
    const botId = String(data?.data?.bot_info?.botid || '').trim();
    const secret = String(data?.data?.bot_info?.secret || '').trim();
    return botId && secret ? { status: 'success', botId, secret } : { status: 'error' };
  }
  if (st === 'expired' || st === 'cancel') return { status: 'expired' };
  return { status: 'pending' };
}
