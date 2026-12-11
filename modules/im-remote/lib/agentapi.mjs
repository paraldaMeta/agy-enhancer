// Official Antigravity `agentapi` CLI and loopback ConversationService access.
// Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/server.mjs (resolveAgentApiExec, runAgentApi,
// buildConvServiceHeaders, list/get/createOfficialConversation). MIT License, Copyright (c) 2026 Kaora (hongyanmo)
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { isLoopbackAddress } from './hosts.mjs';

export function agentApiCandidates(appDataDir, platform = process.platform) {
  const gemini = dirname(appDataDir);
  const name = platform === 'win32' ? 'agentapi.bat' : 'agentapi';
  return ['antigravity', 'antigravity-ide', 'antigravity-cli'].map(dir => join(gemini, dir, 'bin', name));
}

export function resolveAgentApi(appDataDir, { platform = process.platform, exists = existsSync, read = p => readFileSync(p, 'utf8') } = {}) {
  for (const cand of agentApiCandidates(appDataDir, platform)) {
    if (!exists(cand)) continue;
    if (platform !== 'win32') return { command: cand, prefixArgs: [] };
    // .bat wrappers are never executed through cmd.exe; the real executable they point at is spawned directly.
    try {
      const m = read(cand).match(/"([^"]+\.exe)"/i);
      if (m?.[1] && exists(m[1])) return { command: m[1], prefixArgs: ['agentapi'] };
    } catch {}
  }
  return null;
}

export function createAgentApi({ appDataDir, spawnImpl = spawn, resolve = () => resolveAgentApi(appDataDir), timeoutMs = 15_000 } = {}) {
  let cached;
  const exec = () => (cached === undefined ? (cached = resolve()) : cached);
  const run = (args, ms = timeoutMs) => {
    const e = exec();
    if (!e) return Promise.resolve({ ok: false, error: 'agentapi not found' });
    return new Promise(done => {
      let out = '';
      let err = '';
      let settled = false;
      const finish = res => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        done(res);
      };
      let child;
      try {
        child = spawnImpl(e.command, [...e.prefixArgs, ...args], { shell: false, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'], env: process.env });
      } catch (error) {
        finish({ ok: false, error: String(error?.message || error) });
        return;
      }
      const timer = setTimeout(() => {
        try { child.kill(); } catch {}
        finish({ ok: false, error: 'agentapi timeout' });
      }, ms);
      timer.unref?.();
      child.stdout?.on('data', d => { if (out.length < 65_536) out += d.toString('utf8'); });
      child.stderr?.on('data', d => { if (err.length < 65_536) err += d.toString('utf8'); });
      child.on('error', error => finish({ ok: false, error: String(error?.message || error) }));
      child.on('close', code => finish(code === 0 ? { ok: true, stdout: out.trim() } : { ok: false, error: (err || out || `exit ${code}`).trim().slice(0, 220) }));
    });
  };
  return {
    available: () => Boolean(exec()),
    // `--as-user` makes the message show up as a normal user bubble in the conversation; agentapi rejects it
    // together with `--title`, so the titled agent-to-agent note is only the fallback.
    async sendMessage(convId, text, { title = '' } = {}) {
      if (!/^[0-9a-zA-Z][0-9a-zA-Z_-]{5,79}$/.test(String(convId || ''))) return { ok: false, error: 'bad conversation id' };
      const body = String(text || '');
      const asUser = await run(['send-message', '--as-user', convId, body]);
      if (asUser.ok) return { ok: true, asUser: true };
      if (!title) return asUser;
      const titled = await run(['send-message', '--title', title, convId, body]);
      return titled.ok ? { ok: true, asUser: false } : asUser;
    }
  };
}

export function createConversationService({ env = process.env, fetchImpl = fetch } = {}) {
  const svc = () => {
    const addr = env.ANTIGRAVITY_LS_ADDRESS;
    const csrf = env.ANTIGRAVITY_CSRF_TOKEN;
    if (!addr || !csrf || !isLoopbackAddress(addr)) return null;
    return {
      base: `http://${addr}/product.v1.ConversationService`,
      headers: { 'content-type': 'application/json', 'connect-protocol-version': '1', 'x-antigravity-csrf-token': csrf }
    };
  };
  const call = async (method, body, ms = 2500) => {
    const s = svc();
    if (!s) return null;
    try {
      const res = await fetchImpl(`${s.base}/${method}`, { method: 'POST', headers: s.headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(ms) });
      const data = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, data };
    } catch {
      return null;
    }
  };
  return {
    available: () => Boolean(svc()),
    async list(limit = 20) {
      const r = await call('ListConversations', { pageSize: Math.max(5, Math.min(50, Number(limit) || 20)), includeArchived: false });
      return r?.ok && Array.isArray(r.data?.conversations) ? r.data.conversations : [];
    },
    async get(convId) {
      const r = await call('GetConversation', { conversationId: String(convId || '') });
      return r?.ok ? (r.data?.conversation || r.data || null) : null;
    },
    async create({ prompt = '', projectId = '' } = {}) {
      const body = {};
      if (projectId && projectId !== 'outside-of-project') body.projectId = String(projectId);
      if (prompt) body.prompt = [{ text: String(prompt) }];
      const r = await call('CreateConversation', body, 8000);
      if (!r) return { ok: false, error: 'local service unavailable' };
      const conv = r.data?.conversation || r.data;
      const id = String(conv?.id || '');
      if (!r.ok || !id) return { ok: false, error: r.data?.message || `HTTP ${r.status}` };
      return { ok: true, convId: id, title: conv?.annotations?.title || conv?.state?.summary || '' };
    }
  };
}

export const convTitle = c => String(c?.annotations?.title || c?.state?.summary || c?.title || '').trim();
export const convRunning = c => ['RUN_STATE_RUNNING', 'RUN_STATE_CANCELLING'].includes(c?.state?.runState);
export function convWorkspace(c) {
  const m = c?.metadata || {};
  const uri = m.workspaceName || m.workspace || (Array.isArray(m.workspaceUris) ? m.workspaceUris[0] : '') || (Array.isArray(m.workspaceFolders) ? m.workspaceFolders[0] : '') || '';
  const s = String(typeof uri === 'object' ? uri?.uri || uri?.path || '' : uri).replace(/[\\/]+$/, '');
  const last = s.split(/[\\/]/).pop() || '';
  try { return decodeURIComponent(last); } catch { return last; }
}
