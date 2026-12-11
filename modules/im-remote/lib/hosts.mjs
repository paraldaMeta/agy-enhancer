export const FEISHU_OPEN = { feishu: 'https://open.feishu.cn', lark: 'https://open.larksuite.com' };
export const FEISHU_ACCOUNTS = { feishu: 'https://accounts.feishu.cn', lark: 'https://accounts.larksuite.com' };
export const WECOM_WS_URL = 'wss://openws.work.weixin.qq.com';
export const WECOM_QR_GENERATE = 'https://work.weixin.qq.com/ai/qc/generate';
export const WECOM_QR_QUERY = 'https://work.weixin.qq.com/ai/qc/query_result';
export const WECOM_QR_PAGE = 'https://work.weixin.qq.com/ai/qc/gen';

const HTTPS_HOSTS = new Set(['open.feishu.cn', 'open.larksuite.com', 'accounts.feishu.cn', 'accounts.larksuite.com', 'work.weixin.qq.com']);
// Feishu hands out its long-connection URL at runtime (msg-frontier.*), so for wss only the registrable domain is pinned.
const WSS_SUFFIXES = ['.feishu.cn', '.larksuite.com'];
const WSS_HOSTS = new Set(['openws.work.weixin.qq.com']);

export function isAllowedHost(host, protocol = 'https:') {
  const h = String(host || '').toLowerCase();
  if (protocol === 'https:') return HTTPS_HOSTS.has(h);
  if (protocol === 'wss:') return WSS_HOSTS.has(h) || WSS_SUFFIXES.some(s => h.endsWith(s) && h.length > s.length);
  return false;
}

export function assertAllowedUrl(raw, protocols = ['https:', 'wss:']) {
  let u;
  try { u = new URL(String(raw)); } catch { throw new Error('invalid URL'); }
  if (!protocols.includes(u.protocol) || !isAllowedHost(u.hostname, u.protocol) || u.username || u.password) {
    throw new Error(`blocked host ${u.hostname}`);
  }
  return u;
}

export function guardedFetch(fetchImpl) {
  return async (url, opts) => {
    assertAllowedUrl(url, ['https:']);
    return fetchImpl(url, { ...opts, redirect: 'error' });
  };
}

export function isLoopbackAddress(addr) {
  const s = String(addr || '').trim();
  const m = s.match(/^(\[[^\]]+\]|[^:]+):(\d{1,5})$/);
  if (!m) return false;
  const host = m[1].replace(/^\[|\]$/g, '').toLowerCase();
  return host === '127.0.0.1' || host === 'localhost' || host === '::1';
}
