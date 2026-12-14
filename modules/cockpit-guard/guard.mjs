// Adapted from 0DNANCY/agy-claude-style hooks/cockpit-hook.mjs (MIT, Copyright (c) 2026 0DNANCY):
// loop breaker, test red-to-green tracking, git shadow checkpoints and the inline status pill.
// The checkpoint no longer uses `git stash create` (which refreshes the real index and leaves dangling
// commits); it snapshots through a throwaway index and pins the commit under a hidden ref.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';

export const REF_NS = 'refs/ptmod-plus/checkpoints/';
const MAX_CONVERSATION_STATES = 64;
const MAX_TRIPS = 20;
const UNTRACKED_LIMIT = 2000;
const UNTRACKED_FILE_MAX = 20 * 1024 * 1024;
const UNTRACKED_TOTAL_MAX = 100 * 1024 * 1024;
const GIT_TIMEOUT_MS = 3000;
const CHECKPOINT_BUDGET_MS = 5000;
const SHA_RE = /^[0-9a-f]{40,64}$/i;

const TEST_CMD_RE =
  /(?:^|[\s;&|()])(?:(?:npm|pnpm|yarn|bun)\s+(?:run\s+)?test(?:\b|:)|node\s+--test\b|pytest\b|cargo\s+test\b|go\s+test\b|vitest\b|jest\b|mvn\s+test\b|gradle\s+test\b|dotnet\s+test\b)/i;

export function langOf(raw) {
  return raw === 'zh-CN' || raw === 'zh-TW' ? raw : 'en';
}

function readJson(path, fallback) {
  try {
    if (!existsSync(path)) return fallback;
    const v = JSON.parse(readFileSync(path, 'utf8'));
    return v && typeof v === 'object' ? v : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(path, value) {
  try {
    mkdirSync(dirname(path), { recursive: true });
    const tmp = `${path}.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2, 8)}.tmp`;
    writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', { mode: 0o600 });
    renameSync(tmp, path);
    return true;
  } catch {
    return false;
  }
}

// ---- loop breaker ----

export function normalizeToolCall(payload) {
  const tc = payload?.toolCall && typeof payload.toolCall === 'object' ? payload.toolCall : {};
  const name = String(tc.name || payload?.toolName || 'tool').trim();
  const args = (tc.args && typeof tc.args === 'object' ? tc.args : null) ||
    (payload?.toolInput && typeof payload.toolInput === 'object' ? payload.toolInput : null) ||
    (payload?.toolArgs && typeof payload.toolArgs === 'object' ? payload.toolArgs : null) || {};
  return { name, args };
}

export function toolError(payload) {
  const raw = payload?.error ?? payload?.toolError ?? payload?.toolResult?.error ?? '';
  if (raw && typeof raw === 'object') return String(raw.message || JSON.stringify(raw)).trim();
  return String(raw || '').trim();
}

export function isTestCommand(toolCall) {
  if (String(toolCall?.name || '').toLowerCase() !== 'run_command') return false;
  const args = toolCall.args || {};
  const cmd = String(args.CommandLine || args.commandLine || args.command || '').trim();
  return Boolean(cmd && TEST_CMD_RE.test(cmd));
}

export function normalizeErrorSignature(toolCall, errorText) {
  const name = String(toolCall?.name || 'unknown').trim().toLowerCase();
  const args = toolCall?.args && typeof toolCall.args === 'object' ? toolCall.args : {};
  const target = String(args.CommandLine || args.commandLine || args.Path || args.path || args.TargetFile || args.AbsolutePath || '')
    .trim().slice(0, 120).toLowerCase();
  const normErr = String(errorText || '').trim().replace(/\b\d{4,}\b/g, '#').replace(/\s+/g, ' ').slice(0, 180).toLowerCase();
  return createHash('sha1').update(`${name}|${target}|${normErr}`).digest('hex').slice(0, 16);
}

export function stateStore(dataDir) {
  const file = join(dataDir, 'state.json');
  return {
    file,
    load() {
      const s = readJson(file, null);
      if (s && s.conversations && typeof s.conversations === 'object') {
        if (!Array.isArray(s.trips)) s.trips = [];
        return s;
      }
      return { version: 1, totalTrips: 0, totalRedToGreen: 0, greenStreak: 0, lastTool: null, trips: [], conversations: {} };
    },
    save(state, now = Date.now()) {
      const keys = Object.keys(state.conversations || {});
      if (keys.length > MAX_CONVERSATION_STATES) {
        keys.sort((a, b) => (state.conversations[a]?.updatedAt || 0) - (state.conversations[b]?.updatedAt || 0))
          .slice(0, keys.length - MAX_CONVERSATION_STATES)
          .forEach(k => delete state.conversations[k]);
      }
      state.trips = (state.trips || []).slice(0, MAX_TRIPS);
      state.updatedAt = now;
      return writeJsonAtomic(file, state);
    }
  };
}

export function convState(state, convId, now) {
  const key = String(convId || 'default').trim().slice(0, 96) || 'default';
  if (!state.conversations[key]) {
    state.conversations[key] = { errorStreak: 0, lastErrorSig: '', lastErrorTool: '', lastErrorSnippet: '', trippedSig: '', lastTestFailed: false, updatedAt: now };
  }
  state.conversations[key].updatedAt = now;
  return state.conversations[key];
}

const STR = {
  breaker: {
    'zh-CN': '[编码护栏] 已暂停自动重试：`{tool}` 连续 {n} 次同类报错{detail}。为保护额度已中止本轮，请先排查原因再继续。',
    'zh-TW': '[編碼護欄] 已暫停自動重試：`{tool}` 連續 {n} 次同類錯誤{detail}。為保護額度已中止本輪，請先排查原因再繼續。',
    en: '[Cockpit guard] Paused automatic retries: `{tool}` failed the same way {n} times in a row{detail}. This turn was stopped to save quota; look into the error, then continue.'
  },
  snapshot: { 'zh-CN': '检查点 `{ref}`（{n} 处变更）', 'zh-TW': '檢查點 `{ref}`（{n} 處變更）', en: 'Checkpoint `{ref}` ({n} changed)' },
  clean: { 'zh-CN': '检查点 `{ref}`（工作区干净）', 'zh-TW': '檢查點 `{ref}`（工作區乾淨）', en: 'Checkpoint `{ref}` (clean)' },
  trips: { 'zh-CN': '已熔断 {n} 次', 'zh-TW': '已熔斷 {n} 次', en: 'Breaker tripped {n}x' },
  green: { 'zh-CN': '测试连续 {n} 次通过', 'zh-TW': '測試連續 {n} 次通過', en: 'Tests green {n}x' }
};

export function tr(key, lang, vars = {}) {
  const dict = STR[key];
  const s = dict[lang] ?? dict.en;
  return s.replace(/\{(\w+)\}/g, (_, k) => String(vars[k] ?? ''));
}

export function breakerMessage(lang, n, tool, snippet) {
  const detail = snippet ? (lang === 'en' ? ` (${snippet.slice(0, 90)})` : `（${snippet.slice(0, 90)}）`) : '';
  return tr('breaker', lang, { tool, n, detail });
}

export function inlineStatusMarkdown(lang, state, checkpoint) {
  const parts = [];
  if (checkpoint) {
    const short = String(checkpoint.commit || '').slice(0, 10);
    parts.push(checkpoint.changedCount ? tr('snapshot', lang, { ref: short, n: checkpoint.changedCount }) : tr('clean', lang, { ref: short }));
  }
  if (state.totalTrips > 0) parts.push(tr('trips', lang, { n: state.totalTrips }));
  if (state.greenStreak > 0) parts.push(tr('green', lang, { n: state.greenStreak }));
  return parts.length ? `🛡️ ${parts.join(' · ')}` : '';
}

// ---- git shadow checkpoints ----

function gitEnv(extra = {}) {
  const env = { ...process.env };
  for (const k of ['GIT_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY', 'GIT_NAMESPACE', 'GIT_PREFIX']) delete env[k];
  return {
    ...env,
    GIT_OPTIONAL_LOCKS: '0',
    GIT_TERMINAL_PROMPT: '0',
    GIT_AUTHOR_NAME: 'ptmod-plus cockpit-guard',
    GIT_AUTHOR_EMAIL: 'cockpit-guard@ptmod-plus.invalid',
    GIT_COMMITTER_NAME: 'ptmod-plus cockpit-guard',
    GIT_COMMITTER_EMAIL: 'cockpit-guard@ptmod-plus.invalid',
    ...extra
  };
}

export function createGit({ hooksDir, execFn = execFileSync, timeoutMs = GIT_TIMEOUT_MS, deadline = Infinity, clock = Date.now } = {}) {
  const pre = ['-c', 'commit.gpgSign=false', '-c', 'core.quotePath=false'];
  if (hooksDir) pre.push('-c', `core.hooksPath=${hooksDir}`);
  return (cwd, args, extraEnv) => {
    const left = Math.min(timeoutMs, deadline - clock());
    if (left <= 0) throw new Error('Git deadline exceeded');
    return String(execFn('git', [...pre, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: left,
      killSignal: 'SIGKILL',
      windowsHide: true,
      maxBuffer: 8 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'ignore'],
      env: gitEnv(extraEnv)
    }) || '').trim();
  };
}

const tryGit = (git, cwd, args, env) => {
  try { return git(cwd, args, env); } catch { return ''; }
};

export function checkpointStore(dataDir) {
  const file = join(dataDir, 'checkpoints.json');
  return {
    file,
    list() {
      const s = readJson(file, null);
      return Array.isArray(s?.items) ? s.items : [];
    },
    save(items, now = Date.now()) {
      return writeJsonAtomic(file, { version: 1, updatedAt: now, items });
    }
  };
}

function parseNameStatus(out) {
  return String(out || '').split(/\r?\n/).filter(Boolean).map(line => {
    const [status, ...rest] = line.split('\t');
    return `${status.trim().charAt(0)} ${rest.join('\t')}`;
  });
}

function untrackedSizeOk(repoRoot, paths) {
  let total = 0;
  for (const p of paths) {
    let size = 0;
    try { size = statSync(join(repoRoot, p)).size; } catch { continue; }
    if (size > UNTRACKED_FILE_MAX) return false;
    total += size;
    if (total > UNTRACKED_TOTAL_MAX) return false;
  }
  return true;
}

export function pruneCheckpoints(items, max, git) {
  const keep = items.slice(0, max);
  for (const old of items.slice(max)) {
    if (!String(old.ref || '').startsWith(REF_NS) || !old.repoRoot || !existsSync(old.repoRoot)) continue;
    if (keep.some(k => k.ref === old.ref && k.repoRoot === old.repoRoot)) continue;
    tryGit(git, old.repoRoot, ['update-ref', '-d', old.ref]);
  }
  return keep;
}

export function createShadowCheckpoint(cwd, meta = {}, { dataDir, execFn, now = Date.now(), includeUntracked = true, maxCheckpoints = 40, clock = Date.now, deadline = Infinity } = {}) {
  const target = String(cwd || '').trim();
  if (!target || !dataDir || !isAbsolute(target) || !existsSync(target)) return null;
  const until = Math.min(deadline, clock() + CHECKPOINT_BUDGET_MS);
  const overBudget = () => clock() >= until;
  const hooksDir = join(dataDir, 'empty-hooks');
  try { mkdirSync(hooksDir, { recursive: true }); } catch {}
  const git = createGit({ hooksDir, execFn, clock, deadline: until });

  const repoRoot = tryGit(git, target, ['rev-parse', '--show-toplevel']);
  if (!repoRoot || !existsSync(repoRoot)) return null;
  const head = tryGit(git, repoRoot, ['rev-parse', '--verify', '-q', 'HEAD^{commit}']);
  const branch = head ? (tryGit(git, repoRoot, ['symbolic-ref', '--short', '-q', 'HEAD']) || 'detached') : tryGit(git, repoRoot, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const gitIndex = tryGit(git, repoRoot, ['rev-parse', '--git-path', 'index']);
  const indexPath = gitIndex ? resolve(repoRoot, gitIndex) : '';

  const tmpDir = join(dataDir, 'tmp');
  const tmpIndex = join(tmpDir, `index-${process.pid}-${now}-${Math.random().toString(36).slice(2, 8)}`);
  let tree = '';
  let untracked = false;
  try {
    mkdirSync(tmpDir, { recursive: true });
    const env = { GIT_INDEX_FILE: tmpIndex };
    // Copying the real index keeps its stat cache (fast `add`) without ever writing to it.
    if (indexPath && existsSync(indexPath)) copyFileSync(indexPath, tmpIndex);
    else if (head) git(repoRoot, ['read-tree', head], env);
    if (overBudget()) return null;
    if (includeUntracked) {
      const others = tryGit(git, repoRoot, ['ls-files', '-z', '--others', '--exclude-standard'], env).split('\0').filter(Boolean);
      untracked = others.length > 0 && others.length <= UNTRACKED_LIMIT && untrackedSizeOk(repoRoot, others);
    }
    git(repoRoot, untracked ? ['add', '-A', '--', '.'] : ['add', '-u', '--', '.'], env);
    if (overBudget()) return null;
    tree = git(repoRoot, ['write-tree'], env);
  } catch {
    return null;
  } finally {
    try { rmSync(tmpIndex, { force: true }); } catch {}
    try { rmSync(`${tmpIndex}.lock`, { force: true }); } catch {}
  }
  if (!SHA_RE.test(tree)) return null;

  const store = checkpointStore(dataDir);
  const items = store.list();
  const latest = items.find(i => i.repoRoot === repoRoot);
  if (latest && latest.tree === tree && latest.head === head) return { ...latest, reused: true };

  const headTree = head ? tryGit(git, repoRoot, ['rev-parse', `${head}^{tree}`]) : '';
  let changedFiles = [];
  if (headTree) {
    changedFiles = parseNameStatus(tryGit(git, repoRoot, ['diff-tree', '-r', '--no-renames', '--name-status', headTree, tree]));
  } else {
    changedFiles = tryGit(git, repoRoot, ['ls-tree', '-r', '--name-only', tree]).split(/\r?\n/).filter(Boolean).map(p => `A ${p}`);
  }

  let commit = head;
  let kind = 'head';
  if (tree !== headTree) {
    const label = String(meta.lastUserInput || '').replace(/\s+/g, ' ').trim().slice(0, 72);
    const msg = `ptmod-plus checkpoint ${new Date(now).toISOString()}${label ? `\n\n${label}` : ''}`;
    commit = tryGit(git, repoRoot, ['commit-tree', tree, ...(head ? ['-p', head] : []), '-m', msg]);
    kind = 'shadow';
  }
  if (!SHA_RE.test(commit)) return null;

  const id = `${now.toString(36)}-${commit.slice(0, 8)}`;
  const ref = `${REF_NS}${id}`;
  try {
    git(repoRoot, ['update-ref', ref, commit, '']);
  } catch {
    return null;
  }

  const entry = {
    id,
    ts: now,
    conversationId: String(meta.conversationId || '').slice(0, 96),
    invocationNum: Number(meta.invocationNum) || 0,
    repoRoot,
    repoName: basename(repoRoot),
    branch: branch || '',
    ref,
    commit,
    tree,
    head,
    kind,
    untracked,
    changedCount: changedFiles.length,
    changedFiles: changedFiles.slice(0, 20),
    label: String(meta.lastUserInput || '').replace(/\s+/g, ' ').trim().slice(0, 80)
  };
  const next = pruneCheckpoints([entry, ...items], Math.max(1, Number(maxCheckpoints) || 40), git);
  store.save(next, now);
  return entry;
}

export function existingRefs(repoRoot, { execFn } = {}) {
  const git = createGit({ execFn });
  const out = tryGit(git, repoRoot, ['for-each-ref', '--format=%(refname)', REF_NS]);
  return new Set(out.split(/\r?\n/).filter(Boolean));
}

export function shellQuote(s, platform = process.platform) {
  const v = String(s);
  if (platform === 'win32') return `"${v.replace(/"/g, '""')}"`;
  return /^[A-Za-z0-9_./:@%+=,-]+$/.test(v) ? v : `'${v.replace(/'/g, `'\\''`)}'`;
}

// Commands shown to the user; nothing here is ever executed by the module.
export function restoreCommands(entry, platform = process.platform) {
  const repo = shellQuote(entry.repoRoot, platform);
  const ref = entry.ref;
  const firstPath = String(entry.changedFiles?.[0] || '').slice(2) || 'path/to/file';
  return {
    inspect: `git -C ${repo} show --stat ${ref}`,
    compare: `git -C ${repo} diff ${ref}`,
    restoreFile: `git -C ${repo} restore --source=${ref} --worktree -- ${shellQuote(firstPath, platform)}`,
    restoreAll: `git -C ${repo} restore --source=${ref} --worktree -- .`,
    branch: `git -C ${repo} branch ptmod-restore-${entry.id} ${ref}`,
    forget: `git -C ${repo} update-ref -d ${ref}`
  };
}

export function diffSince(entry, { execFn } = {}) {
  if (!entry?.repoRoot || !String(entry.ref || '').startsWith(REF_NS) || !existsSync(entry.repoRoot)) return '';
  const git = createGit({ execFn });
  return tryGit(git, entry.repoRoot, ['diff', '--stat=120', '--no-color', entry.ref]).slice(0, 16000);
}
