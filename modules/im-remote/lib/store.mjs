import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const PLATFORMS = ['feishu', 'wecom'];

const emptyCreds = () => ({
  feishu: { appId: '', appSecret: '', domain: 'feishu', verificationToken: '', encryptKey: '' },
  wecom: { botId: '', secret: '' }
});
const emptyBinding = () => ({ owners: [], pushChatId: '', pinnedConvId: '' });

const str = (v, max = 256) => String(v ?? '').trim().slice(0, max);

function readJson(file) {
  try { return existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null; } catch { return null; }
}

function writePrivate(file, data) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(data, null, 2), { encoding: 'utf8', mode: 0o600 });
  chmodSync(tmp, 0o600);
  renameSync(tmp, file);
  chmodSync(file, 0o600);
}

export function maskId(id) {
  const s = String(id || '');
  if (s.length <= 8) return s ? `${s.slice(0, 2)}…` : '';
  return `${s.slice(0, 5)}…${s.slice(-4)}`;
}

export function maskSecret(secret) {
  const s = String(secret || '');
  if (!s) return '';
  return s.length <= 6 ? '••••••' : `${s.slice(0, 2)}••••••${s.slice(-2)}`;
}

export function createStore(dir) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  try { chmodSync(dir, 0o700); } catch {}
  const credsFile = join(dir, 'credentials.json');
  const bindingsFile = join(dir, 'bindings.json');

  const rawCreds = readJson(credsFile) || {};
  const creds = emptyCreds();
  creds.feishu.appId = str(rawCreds.feishu?.appId, 64);
  creds.feishu.appSecret = str(rawCreds.feishu?.appSecret);
  creds.feishu.domain = rawCreds.feishu?.domain === 'lark' ? 'lark' : 'feishu';
  creds.feishu.verificationToken = str(rawCreds.feishu?.verificationToken);
  creds.feishu.encryptKey = str(rawCreds.feishu?.encryptKey);
  creds.wecom.botId = str(rawCreds.wecom?.botId, 128);
  creds.wecom.secret = str(rawCreds.wecom?.secret);

  const rawBind = readJson(bindingsFile) || {};
  const bindings = {};
  for (const p of PLATFORMS) {
    const b = rawBind[p] || {};
    bindings[p] = {
      owners: Array.isArray(b.owners) ? [...new Set(b.owners.map(x => str(x, 128)).filter(Boolean))].slice(0, 16) : [],
      pushChatId: str(b.pushChatId, 128),
      pinnedConvId: str(b.pinnedConvId, 80)
    };
  }

  return {
    creds,
    bindings,
    setCreds(platform, patch = {}) {
      if (!PLATFORMS.includes(platform)) throw new Error('unknown platform');
      const cur = creds[platform];
      for (const key of Object.keys(cur)) {
        if (typeof patch[key] !== 'string') continue;
        cur[key] = key === 'domain' ? (patch[key] === 'lark' ? 'lark' : 'feishu') : str(patch[key]);
      }
      writePrivate(credsFile, creds);
    },
    clearCreds(platform) {
      creds[platform] = emptyCreds()[platform];
      writePrivate(credsFile, creds);
    },
    binding(platform) {
      return bindings[platform];
    },
    isOwner(platform, userId) {
      const b = bindings[platform];
      return Boolean(b && userId && b.owners.includes(userId));
    },
    addOwner(platform, userId, chatId = '') {
      const b = bindings[platform];
      if (!b || !userId) return;
      if (!b.owners.includes(userId)) b.owners.push(userId);
      if (chatId) b.pushChatId = chatId;
      this.saveBindings();
    },
    removeOwner(platform, userId) {
      const b = bindings[platform];
      if (!b) return;
      b.owners = b.owners.filter(x => x !== userId);
      if (!b.owners.length) Object.assign(b, emptyBinding());
      this.saveBindings();
    },
    clearOwners(platform) {
      bindings[platform] = emptyBinding();
      this.saveBindings();
    },
    saveBindings() {
      writePrivate(bindingsFile, bindings);
    }
  };
}
