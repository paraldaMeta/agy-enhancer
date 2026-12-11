import assert from 'node:assert/strict';
import { createCipheriv, createHash, randomBytes } from 'node:crypto';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { createPageEnv } from '../../tests/helpers/page-env.mjs';
import { validateManifest } from '../../lib/registry.mjs';
import createApi from './api.mjs';
import { createAgentApi, createConversationService } from './lib/agentapi.mjs';
import { planStops } from './lib/capture.mjs';
import { authenticateFeishuEvent, buildFeishuCard, FeishuClient } from './lib/feishu.mjs';
import { assertAllowedUrl, guardedFetch } from './lib/hosts.mjs';
import { makeT } from './lib/i18n.mjs';
import { createManager } from './lib/manager.mjs';
import { decodePbbp2Frame, encodePbbp2Frame } from './lib/pbbp2.mjs';
import { encodeQrMatrix, renderQrSvg } from './lib/qr-svg.mjs';
import { createRouter, parseCommand } from './lib/router.mjs';
import { createStore } from './lib/store.mjs';
import { decodeWecomKey, encodeWecomKey, WecomClient } from './lib/wecom.mjs';

const tmp = () => mkdtempSync(join(tmpdir(), 'im-remote-'));
const flush = () => new Promise(r => setImmediate(r));
const jsonRes = (data, status = 200) => ({ ok: status >= 200 && status < 300, status, json: async () => data });

class FakeWs {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.readyState = 0;
    this.sent = [];
    FakeWs.instances.push(this);
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  send(data) { this.sent.push(data); }
  close() {
    this.readyState = 3;
    this.closed = true;
  }
  receive(data) { this.onmessage?.({ data }); }
}

function fakeFeishuFetch({ wsUrl = 'wss://msg-frontier.feishu.cn/ws/v2?service_id=7' } = {}) {
  const calls = [];
  const fn = async (url, opts = {}) => {
    calls.push({ url: String(url), opts });
    const u = new URL(url);
    if (u.pathname === '/callback/ws/endpoint') return jsonRes({ code: 0, data: { URL: wsUrl, ClientConfig: { PingInterval: 120 } } });
    if (u.pathname === '/open-apis/auth/v3/tenant_access_token/internal') return jsonRes({ code: 0, tenant_access_token: 't-123', expire: 7200 });
    if (u.pathname === '/open-apis/im/v1/messages') return jsonRes({ code: 0 });
    if (u.pathname === '/open-apis/im/v1/images') return jsonRes({ code: 0, data: { image_key: 'img_1' } });
    return jsonRes({}, 404);
  };
  fn.calls = calls;
  return fn;
}

const feishuEventFrame = (evt, { type = 'event', id = 'm1' } = {}) => encodePbbp2Frame({
  SeqID: 1n, LogID: 2n, service: 7, method: 1,
  headers: [{ key: 'type', value: type }, { key: 'message_id', value: id }, { key: 'sum', value: '1' }, { key: 'seq', value: '0' }],
  payload: Buffer.from(JSON.stringify(evt))
});

const textEvent = ({ appId = 'cli_app', openId = 'ou_owner', text = 'hello', chatType = 'p2p', msgId = 'om_1' } = {}) => ({
  schema: '2.0',
  header: { event_id: `ev_${msgId}`, event_type: 'im.message.receive_v1', app_id: appId },
  event: {
    sender: { sender_id: { open_id: openId }, sender_type: 'user' },
    message: { message_id: msgId, chat_id: 'oc_chat', chat_type: chatType, message_type: 'text', content: JSON.stringify({ text }) }
  }
});

function fakeRuntime() {
  const calls = [];
  const rec = name => async (...args) => { calls.push([name, ...args]); return rt.results[name]; };
  const rt = {
    calls,
    results: {
      sendPrompt: { ok: true, mode: 'agentapi', convId: 'aaaaaaaa-1111-2222-3333-444444444444', title: 'Chat A' },
      listConversations: { conversations: [{ id: 'bbbbbbbb-1111-2222-3333-444444444444', title: 'Chat B', workspace: 'repo' }] },
      listProjects: { projects: [{ projectId: 'p1', name: 'repo', convCount: 1 }] },
      status: { busy: false, agentapi: true, desktop: { convId: 'c', title: 'Desk' } },
      capture: { ok: true, buffer: Buffer.from('jpeg'), tiles: 1 },
      newConversation: { ok: true, convId: 'cccccccc-1111-2222-3333-444444444444', title: 'New' },
      openOnDesktop: { ok: true, title: 'Chat B' },
      resolveConversation: { title: 'Chat B' }
    }
  };
  for (const k of Object.keys(rt.results)) rt[k] = rec(k);
  return rt;
}

test('manifest validates and declares conflicts/options', () => {
  const mod = validateManifest(JSON.parse(readFileSync(new URL('module.json', import.meta.url), 'utf8')), 'im-remote');
  assert.deepEqual(mod.conflictsWith, ['agy-beautify']);
  assert.equal(mod.source[0].license, 'MIT');
  for (const spec of Object.values(mod.options)) assert.ok(spec.label['zh-CN'] && spec.label['zh-TW'] && spec.label.en);
});

test('every i18n key used by the router/manager exists in three languages', () => {
  const src = ['lib/router.mjs', 'lib/manager.mjs', 'lib/runtime.mjs'].map(f => readFileSync(new URL(f, import.meta.url), 'utf8')).join('\n');
  const keys = new Set([...src.matchAll(/\bt\('([a-zA-Z]+)'/g)].map(m => m[1]));
  for (const lang of ['zh-CN', 'zh-TW', 'en']) {
    const t = makeT(() => lang);
    for (const k of keys) assert.notEqual(t(k), k, `${k} missing`);
  }
});

test('pbbp2 frames round-trip', () => {
  const buf = encodePbbp2Frame({ SeqID: 5n, LogID: 9n, service: 3, method: 1, headers: [{ key: 'type', value: 'event' }], payload: Buffer.from('{"a":1}') });
  const f = decodePbbp2Frame(buf);
  assert.equal(f.SeqID, 5n);
  assert.equal(f.service, 3);
  assert.equal(f.method, 1);
  assert.deepEqual(f.headers, [{ key: 'type', value: 'event' }]);
  assert.equal(f.payload.toString(), '{"a":1}');
});

test('QR encoder produces a square SVG', () => {
  const m = encodeQrMatrix('https://open.feishu.cn/x?y=1', 'M');
  assert.equal(m.modules.length, m.size);
  assert.ok(m.size >= 21);
  const svg = renderQrSvg('hello');
  assert.match(svg, /^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
  assert.match(svg, /<path d="M/);
});

test('host guard allows only official Feishu/Lark/WeCom hosts', async () => {
  for (const ok of ['https://open.feishu.cn/x', 'https://accounts.larksuite.com/x', 'wss://msg-frontier.feishu.cn/ws', 'wss://openws.work.weixin.qq.com', 'https://work.weixin.qq.com/ai/qc/generate']) assert.ok(assertAllowedUrl(ok));
  for (const bad of ['https://evil.com/', 'https://feishu.cn.evil.com/', 'http://open.feishu.cn/', 'https://user:pw@open.feishu.cn/', 'https://weixin.qq.com/', 'https://anything.feishu.cn/', 'wss://x.larkoffice.com/']) assert.throws(() => assertAllowedUrl(bad));
  let called = false;
  const f = guardedFetch(async (_u, opts) => { called = true; assert.equal(opts.redirect, 'error'); return jsonRes({}); });
  await assert.rejects(() => f('https://example.com/'));
  assert.equal(called, false);
  await f('https://open.feishu.cn/open-apis/x');
  assert.equal(called, true);
});

test('command parsing', () => {
  assert.deepEqual(parseCommand('123456'), { cmd: 'pair', arg: '123456' });
  assert.deepEqual(parseCommand('/shot full'), { cmd: 'shotFull' });
  assert.deepEqual(parseCommand('长截图'), { cmd: 'shotFull' });
  assert.deepEqual(parseCommand('截圖'), { cmd: 'shot' });
  assert.deepEqual(parseCommand('/use 2'), { cmd: 'use', arg: '2' });
  assert.deepEqual(parseCommand('/use auto'), { cmd: 'auto' });
  assert.deepEqual(parseCommand('/new fix the bug'), { cmd: 'new', arg: 'fix the bug' });
  assert.deepEqual(parseCommand('/rm -rf /'), { cmd: 'unknown', arg: '/rm' });
  assert.deepEqual(parseCommand('rm -rf /'), { cmd: 'prompt', arg: 'rm -rf /' });
  assert.equal(parseCommand('x'.repeat(9000)).arg.length, 4000);
});

test('router: strangers are rejected, pairing binds, owners control, groups ignored', async () => {
  const store = createStore(tmp());
  const runtime = fakeRuntime();
  let clock = 1_000_000;
  const router = createRouter({ store, runtime, t: makeT(() => 'en'), now: () => clock });
  const replies = [];
  const reply = async spec => { replies.push(spec); };

  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: 'do something', reply });
  assert.equal(runtime.calls.length, 0);
  assert.match(replies.pop().markdown, /not bound/);

  const { code } = router.generatePairCode();
  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: '000000' === code ? '111111' : '000000', reply });
  assert.match(replies.pop().markdown, /Wrong/);
  assert.equal(store.isOwner('feishu', 'ou_x'), false);
  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: code, reply });
  assert.equal(store.isOwner('feishu', 'ou_x'), true);
  assert.equal(store.binding('feishu').pushChatId, 'oc_1');
  assert.equal(router.pairState(), null);

  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', chatType: 'group', text: 'hi', reply });
  assert.equal(runtime.calls.length, 0);

  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: 'run the tests', reply });
  assert.deepEqual(runtime.calls[0].slice(0, 2), ['sendPrompt', 'run the tests']);
  assert.equal(runtime.calls[0][2].platform, 'feishu');
  assert.match(replies.pop().markdown, /Chat A/);

  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: '/list', reply });
  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: '1', reply });
  assert.equal(store.binding('feishu').pinnedConvId, 'bbbbbbbb-1111-2222-3333-444444444444');

  const shot = (await (async () => { await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: '/shot', reply }); return replies.pop(); })());
  assert.ok(Buffer.isBuffer(shot.image));
  await router.handleMessage({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', text: '/shot', reply });
  assert.match(replies.pop().markdown, /rate-limited/);
  clock += 6000;

  const denied = router.handleCard({ platform: 'feishu', userId: 'ou_other', value: { act: 'shot' }, reply });
  assert.equal(denied.toast.type, 'warning');
  const ok = router.handleCard({ platform: 'feishu', userId: 'ou_x', chatId: 'oc_1', value: { act: 'use_auto' }, reply });
  await ok.done;
  assert.equal(store.binding('feishu').pinnedConvId, '');
});

test('router: rate limit per owner', async () => {
  const store = createStore(tmp());
  store.addOwner('wecom', 'u1', 'u1');
  const runtime = fakeRuntime();
  const router = createRouter({ store, runtime, t: makeT(() => 'en'), rateLimit: () => 2 });
  const replies = [];
  for (let i = 0; i < 4; i++) await router.handleMessage({ platform: 'wecom', userId: 'u1', chatId: 'u1', text: `msg ${i}`, reply: async s => replies.push(s) });
  assert.equal(runtime.calls.filter(c => c[0] === 'sendPrompt').length, 2);
  assert.equal(replies.filter(r => /slow down/.test(r.markdown)).length, 1);
});

test('router: strangers cannot bind without a pairing code', async () => {
  const store = createStore(tmp());
  const router = createRouter({ store, runtime: fakeRuntime(), t: makeT(() => 'en') });
  router.armAutoClaim('wecom');
  await router.handleMessage({ platform: 'wecom', userId: 'first', chatId: 'first', text: 'hi', reply: async () => {} });
  await router.handleMessage({ platform: 'wecom', userId: 'second', chatId: 'second', text: 'hi', reply: async () => {} });
  assert.deepEqual(store.binding('wecom').owners, []);
});

test('store writes private files and masks secrets in the snapshot', () => {
  const dir = tmp();
  const m = createManager({ dataDir: dir, fetchImpl: async () => jsonRes({}), WebSocketImpl: FakeWs, pageAction: async () => null, cdpClient: async () => ({}), agentapi: { available: () => false }, convService: { available: () => false, list: async () => [] } });
  m.setCreds('feishu', { appId: 'cli_app', appSecret: 'super-secret-value', verificationToken: 'vtok', encryptKey: 'ekey' });
  m.setCreds('wecom', { botId: 'bot1', secret: 'wecom-secret-value' });
  const mode = statSync(join(dir, 'credentials.json')).mode & 0o777;
  assert.equal(mode, 0o600);
  const snap = JSON.stringify(m.snapshot());
  for (const s of ['super-secret-value', 'wecom-secret-value', 'vtok', 'ekey']) assert.ok(!snap.includes(s), `${s} leaked`);
  assert.ok(createStore(dir).creds.feishu.appSecret === 'super-secret-value');
  m.stop();
});

test('feishu: long connection, authenticated events, replies via open.feishu.cn', async () => {
  FakeWs.instances = [];
  const fetchImpl = fakeFeishuFetch();
  const messages = [];
  const logs = [];
  const client = new FeishuClient({ fetchImpl, WebSocketImpl: FakeWs, log: m => logs.push(m), onMessage: async m => { messages.push(m); await m.reply({ title: 'T', markdown: 'ok', buttons: [{ label: 'b', value: { act: 'shot' } }] }); } });
  client.start({ appId: 'cli_app', appSecret: 'sec', domain: 'feishu' });
  await flush();
  assert.equal(fetchImpl.calls[0].url, 'https://open.feishu.cn/callback/ws/endpoint');
  const ws = FakeWs.instances[0];
  assert.equal(ws.url, 'wss://msg-frontier.feishu.cn/ws/v2?service_id=7');
  ws.open();
  assert.equal(client.state, 'connected');

  await client.handleFrame(feishuEventFrame(textEvent({ appId: 'cli_other' })));
  assert.equal(messages.length, 0);
  assert.ok(logs.some(l => /app-mismatch/.test(l)));
  assert.ok(!logs.join(' ').includes('sec'));

  await client.handleFrame(feishuEventFrame(textEvent({ text: '@_user_1 /status' })));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].text, '/status');
  assert.equal(messages[0].userId, 'ou_owner');
  const ack = decodePbbp2Frame(ws.sent.at(-1));
  assert.equal(ack.method, 1);
  const send = fetchImpl.calls.find(c => c.url.includes('/open-apis/im/v1/messages'));
  assert.ok(send.url.startsWith('https://open.feishu.cn/open-apis/im/v1/messages?receive_id_type=chat_id'));
  assert.equal(send.opts.headers.authorization, 'Bearer t-123');
  assert.equal(JSON.parse(send.opts.body).msg_type, 'interactive');

  await client.handleFrame(feishuEventFrame(textEvent({ text: '/status' })));
  assert.equal(messages.length, 1, 'duplicate message id dropped');
  client.stop();
  assert.equal(ws.closed, true);
});

test('feishu: endpoint pointing outside official hosts is refused', async () => {
  FakeWs.instances = [];
  const client = new FeishuClient({ fetchImpl: fakeFeishuFetch({ wsUrl: 'wss://attacker.example/ws' }), WebSocketImpl: FakeWs, setTimer: setTimeout });
  client.start({ appId: 'cli_app', appSecret: 'sec' });
  await flush();
  assert.equal(FakeWs.instances.length, 0);
  client.stop();
});

test('feishu: encrypt key and verification token are enforced', () => {
  const encryptKey = 'k3y';
  const evt = { header: { app_id: 'cli_app', token: 'vt', event_type: 'im.message.receive_v1' } };
  const key = createHash('sha256').update(encryptKey).digest();
  const iv = randomBytes(16);
  const c = createCipheriv('aes-256-cbc', key, iv);
  const encrypt = Buffer.concat([iv, c.update(JSON.stringify(evt)), c.final()]).toString('base64');
  assert.equal(authenticateFeishuEvent({ encrypt }, { appId: 'cli_app', verificationToken: 'vt', encryptKey }).ok, true);
  assert.equal(authenticateFeishuEvent(evt, { appId: 'cli_app', encryptKey }).reason, 'not-encrypted');
  assert.equal(authenticateFeishuEvent(evt, { appId: 'cli_app', verificationToken: 'other' }).reason, 'token-mismatch');
  assert.equal(buildFeishuCard({ title: 'x', markdown: 'y', buttons: [{ label: 'a', value: { act: 'shot' } }] }).elements.length, 3);
});

test('wecom: subscribe with bot credentials, accept only own bot frames, passive reply', async () => {
  FakeWs.instances = [];
  const messages = [];
  const client = new WecomClient({ WebSocketImpl: FakeWs, onMessage: async m => { messages.push(m); await m.reply({ title: 'T', markdown: 'pong' }); } });
  client.start({ botId: 'bot1', secret: 's3' });
  const ws = FakeWs.instances[0];
  assert.equal(ws.url, 'wss://openws.work.weixin.qq.com');
  ws.open();
  const sub = JSON.parse(ws.sent[0]);
  assert.equal(sub.cmd, 'aibot_subscribe');
  assert.deepEqual(sub.body, { bot_id: 'bot1', secret: 's3' });

  await client.handleFrame(JSON.stringify({ cmd: 'aibot_msg_callback', headers: { req_id: 'r0' }, body: { aibotid: 'bot1', msgid: 'x0', from: { userid: 'u1' }, msgtype: 'text', text: { content: 'early' } } }));
  assert.equal(messages.length, 0, 'frames before subscription ack are ignored');

  await client.handleFrame(JSON.stringify({ headers: { req_id: sub.headers.req_id }, errcode: 0 }));
  assert.equal(client.state, 'connected');

  await client.handleFrame(JSON.stringify({ cmd: 'aibot_msg_callback', headers: { req_id: 'r1' }, body: { aibotid: 'bot2', msgid: 'x1', from: { userid: 'u1' }, msgtype: 'text', text: { content: 'hi' } } }));
  assert.equal(messages.length, 0);

  const p = client.handleFrame(JSON.stringify({ cmd: 'aibot_msg_callback', headers: { req_id: 'r2' }, body: { aibotid: 'bot1', msgid: 'x2', chattype: 'single', from: { userid: 'u1' }, msgtype: 'text', text: { content: 'hi' } } }));
  await flush();
  const resp = JSON.parse(ws.sent.at(-1));
  assert.equal(resp.cmd, 'aibot_respond_msg');
  assert.equal(resp.headers.req_id, 'r2');
  await client.handleFrame(JSON.stringify({ headers: { req_id: 'r2' }, errcode: 0 }));
  await p;
  assert.equal(messages[0].userId, 'u1');
  assert.deepEqual(decodeWecomKey(encodeWecomKey({ act: 'pick_conv', cid: 'abc' })), { act: 'pick_conv', cid: 'abc' });
  client.stop();
});

test('manager: Feishu QR onboarding stores credentials and binds the scanner', async () => {
  FakeWs.instances = [];
  const timers = [];
  const calls = [];
  const fetchImpl = async (url, opts) => {
    calls.push(String(url));
    const u = new URL(url);
    if (u.pathname === '/oauth/v1/app/registration') {
      const action = new URLSearchParams(opts.body).get('action');
      if (action === 'init') return jsonRes({ supported_auth_methods: ['client_secret'] });
      if (action === 'begin') return jsonRes({ device_code: 'dc', verification_uri_complete: 'https://accounts.feishu.cn/verify?c=1', interval: 1, expires_in: 300 });
      if (action === 'poll') return jsonRes({ client_id: 'cli_new', client_secret: 'new-secret', user_info: { open_id: 'ou_me' } });
    }
    return fakeFeishuFetch()(url, opts);
  };
  const dir = tmp();
  const m = createManager({ dataDir: dir, fetchImpl, WebSocketImpl: FakeWs, pageAction: async () => null, cdpClient: async () => ({}), agentapi: { available: () => false }, convService: { available: () => false, list: async () => [] }, setTimer: (fn) => { timers.push(fn); return {}; }, clearTimer: () => {} });
  m.start();
  const snap = await m.startQr('feishu', 'feishu');
  assert.equal(snap.qr.status, 'waiting');
  assert.match(snap.qr.qrImage, /^data:image\/svg\+xml/);
  await timers.shift()();
  await flush();
  const after = m.snapshot();
  assert.equal(after.qr.status, 'success');
  assert.equal(after.feishu.appId, 'cli_new');
  assert.ok(!JSON.stringify(after).includes('new-secret'));
  assert.equal(createStore(dir).isOwner('feishu', 'ou_me'), true);
  assert.ok(calls.every(u => /^https:\/\/(accounts|open)\.feishu\.cn\//.test(u)), calls.join('\n'));
  m.stop();
});

test('agentapi: spawns the official binary without a shell and falls back to a titled note', async () => {
  const spawned = [];
  const spawnImpl = (cmd, args, opts) => {
    spawned.push({ cmd, args, opts });
    const child = new EventEmitter();
    child.stdout = new EventEmitter();
    child.stderr = new EventEmitter();
    child.kill = () => {};
    queueMicrotask(() => child.emit('close', args.includes('--as-user') ? 1 : 0));
    return child;
  };
  const api = createAgentApi({ appDataDir: '/x/.gemini/antigravity', spawnImpl, resolve: () => ({ command: '/x/.gemini/antigravity/bin/agentapi', prefixArgs: [] }) });
  const res = await api.sendMessage('aaaaaaaa-1111-2222-3333-444444444444', 'hi; rm -rf ~', { title: 'Remote' });
  assert.deepEqual(res, { ok: true, asUser: false });
  assert.deepEqual(spawned[0].args, ['send-message', '--as-user', 'aaaaaaaa-1111-2222-3333-444444444444', 'hi; rm -rf ~']);
  assert.equal(spawned[0].opts.shell, false);
  assert.deepEqual(spawned[1].args.slice(0, 3), ['send-message', '--title', 'Remote']);
  assert.equal((await api.sendMessage('../../etc', 'x')).ok, false);
});

test('conversation service only talks to a loopback address', async () => {
  const urls = [];
  const fetchImpl = async url => { urls.push(url); return jsonRes({ conversations: [{ id: 'c1' }] }); };
  assert.equal(createConversationService({ env: { ANTIGRAVITY_LS_ADDRESS: 'evil.com:80', ANTIGRAVITY_CSRF_TOKEN: 't' }, fetchImpl }).available(), false);
  const svc = createConversationService({ env: { ANTIGRAVITY_LS_ADDRESS: '127.0.0.1:4567', ANTIGRAVITY_CSRF_TOKEN: 't' }, fetchImpl });
  assert.deepEqual(await svc.list(), [{ id: 'c1' }]);
  assert.equal(urls[0], 'http://127.0.0.1:4567/product.v1.ConversationService/ListConversations');
});

test('long screenshot plan covers the tail of long chats', () => {
  const plan = planStops({ h: 800, scrollHeight: 20000, clientHeight: 800, minTop: 0 }, 4);
  assert.equal(plan.truncatedTop, true);
  assert.equal(plan.stops.at(-1), 19200);
  assert.ok(plan.stops.length <= 4);
});

const PAGE_HTML = `<!doctype html><html><head><title>Fix bug - repo - Antigravity</title></head><body>
  <nav><div data-testid="conversation-row-sidebar"><a href="/c/bbbbbbbb-1111-2222-3333-444444444444">Other chat</a></div></nav>
  <div data-testid="conversation-view" data-cascade-id="aaaaaaaa-1111-2222-3333-444444444444">
    <div data-testid="agent-response"><div data-testid="planner-response-text">All done.</div></div>
  </div>
  <div data-testid="agent-input-box"><div contenteditable="true"></div><button data-testid="send-button">Send</button></div>
  <button data-testid="model-selector-trigger">Gemini 3 Pro</button>
</body></html>`;

// Stands in for Runtime.evaluate of the api's emit expression on the primary window.
function deliver(env, expr) {
  const rt = env.window.__ptmodPlus;
  if (!rt || !rt.mounted().includes('im-remote')) return false;
  const req = JSON.parse(expr.match(/'action', (\{.*\})\); return true;/s)[1]);
  rt.__emit('im-remote', 'action', req);
  return true;
}

function apiWithPage({ agentapi = { available: () => false }, convService = { available: () => false, list: async () => [], get: async () => null } } = {}) {
  let api;
  const env = createPageEnv({ html: PAGE_HTML, url: 'https://127.0.0.1:9999/c/aaaaaaaa-1111-2222-3333-444444444444', rpc: (_m, method, payload) => api.rpc[method](payload) });
  const typed = [];
  env.window.document.execCommand = (_cmd, _ui, value) => { typed.push(value); return true; };
  let sendClicks = 0;
  env.document.querySelector('[data-testid="send-button"]').addEventListener('click', () => { sendClicks++; });
  env.loadModule('im-remote');
  env.enable('im-remote', { deliveryMode: 'auto', notifyOnFinish: true }, 'en');
  const ctx = {
    id: 'im-remote', dataDir: tmp(), appDataDir: '/nonexistent/.gemini/antigravity',
    getOptions: () => ({ deliveryMode: 'auto', notifyOnFinish: true, rateLimitPerMin: 12 }),
    lang: () => 'en', log: () => {},
    cdp: { evaluate: async expr => deliver(env, expr), client: async () => ({ send: async () => ({ data: Buffer.from('img').toString('base64') }) }) }
  };
  api = createApi(ctx, { fetchImpl: async () => { throw new Error('no network in tests'); }, WebSocketImpl: FakeWs, agentapi, convService });
  return { env, api, typed, clicks: () => sendClicks };
}

test('page actions: snapshot and composer delivery through the api bridge', async () => {
  const { env, api, typed, clicks } = apiWithPage();
  const rt = api.manager.runtime;
  const st = await rt.status({});
  assert.equal(st.desktop.convId, 'aaaaaaaa-1111-2222-3333-444444444444');
  assert.equal(st.desktop.title, 'Fix bug');
  assert.equal(st.model, 'Gemini 3 Pro');
  const list = await rt.listConversations({});
  assert.deepEqual(list.conversations.map(c => c.id).sort(), ['aaaaaaaa-1111-2222-3333-444444444444', 'bbbbbbbb-1111-2222-3333-444444444444']);
  const res = await rt.sendPrompt('hello from phone', { platform: 'feishu' });
  assert.equal(res.ok, true);
  assert.equal(res.mode, 'composer');
  assert.deepEqual(typed, ['hello from phone']);
  assert.equal(clicks(), 1);
  assert.deepEqual(rt.watching(), ['aaaaaaaa-1111-2222-3333-444444444444']);
  const shot = await rt.capture({ full: false });
  assert.equal(shot.ok, true);
  assert.equal(shot.buffer.toString(), 'img');
  await api.stop();
  env.disable('im-remote');
  assert.equal(env.residue(), 0);
  env.close();
});

test('agentapi delivery to a pinned chat leaves the desktop alone', async () => {
  const sent = [];
  const { env, api, typed } = apiWithPage({ agentapi: { available: () => true, sendMessage: async (cid, text) => { sent.push([cid, text]); return { ok: true, asUser: true }; } } });
  const res = await api.manager.runtime.sendPrompt('background task', { pinnedConvId: 'bbbbbbbb-1111-2222-3333-444444444444', platform: 'wecom' });
  assert.equal(res.mode, 'agentapi');
  assert.deepEqual(sent, [['bbbbbbbb-1111-2222-3333-444444444444', 'background task']]);
  assert.deepEqual(typed, []);
  await api.stop();
  env.disable('im-remote');
  env.close();
});

test('page action fails fast when the page module is not mounted', async () => {
  const { env, api } = apiWithPage();
  env.disable('im-remote');
  const res = await api.manager.runtime.sendPrompt('x', {});
  assert.equal(res.ok, false);
  await api.stop();
  env.close();
});

test('turn-finished watcher pushes the reply to the bound chat', async () => {
  const { env, api } = apiWithPage();
  const m = api.manager;
  const pushed = [];
  m.store.addOwner('feishu', 'ou_me', 'oc_me');
  m.clients.feishu.state = 'connected';
  m.clients.feishu.sendSpec = async (chat, spec) => { pushed.push([chat, spec]); return { ok: true }; };
  const cancel = env.window.document.createElement('button');
  cancel.setAttribute('data-testid', 'input-cancel-button');
  env.document.body.append(cancel);
  m.runtime.watch('aaaaaaaa-1111-2222-3333-444444444444', { platform: 'feishu' });
  await m.runtime.pollOnce();
  cancel.remove();
  await m.runtime.pollOnce();
  await m.runtime.pollOnce();
  assert.equal(pushed.length, 1);
  assert.equal(pushed[0][0], 'oc_me');
  assert.match(pushed[0][1].markdown, /All done\./);
  await api.stop();
  env.disable('im-remote');
  env.close();
});

test('api routes validate platform and never echo secrets', async () => {
  const { env, api } = apiWithPage();
  await assert.rejects(() => api.routes['POST /creds']({ body: { platform: 'slack' } }));
  const snap = await api.routes['POST /creds']({ body: { platform: 'wecom', botId: 'b1', secret: 'topsecret' } });
  assert.equal(snap.wecom.botId, 'b1');
  assert.ok(!JSON.stringify(snap).includes('topsecret'));
  const kept = await api.routes['POST /creds']({ body: { platform: 'wecom', botId: 'b1', secret: '' } });
  assert.equal(kept.wecom.configured, true);
  await api.stop();
  env.disable('im-remote');
  env.close();
});
