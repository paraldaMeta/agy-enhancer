import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { runInContext } from 'node:vm';
import { JSDOM } from 'jsdom';
import createApi from './api.mjs';
import { checkpointStore, createShadowCheckpoint, REF_NS, restoreCommands, shellQuote, stateStore } from './guard.mjs';
import handle from './hook.mjs';

const CONV = 'conv-1';
const OPTS = { loopBreaker: true, loopBreakerThreshold: 3, shadowCheckpoint: true, checkpointUntracked: true, maxCheckpoints: 40, inlineStatus: false };

const tmp = prefix => mkdtempSync(join(tmpdir(), prefix));
const git = (cwd, ...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgSign=false', ...args], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } }).trim();

function makeRepo() {
  const repo = tmp('ptmod-cg-repo-');
  git(repo, 'init', '-q', '-b', 'main');
  writeFileSync(join(repo, 'a.txt'), 'one\n');
  writeFileSync(join(repo, '.gitignore'), 'ignored.log\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

function snapshot(repo) {
  const idx = join(repo, '.git', 'index');
  return {
    index: readFileSync(idx).toString('base64'),
    indexMtime: statSync(idx).mtimeMs,
    status: git(repo, 'status', '--porcelain', '--untracked-files=all'),
    heads: git(repo, 'for-each-ref', 'refs/heads', 'refs/tags', 'refs/stash'),
    head: git(repo, 'rev-parse', 'HEAD'),
    branch: git(repo, 'symbolic-ref', 'HEAD'),
    a: readFileSync(join(repo, 'a.txt'), 'utf8')
  };
}

const run = (dataDir, event, payload, options = OPTS, now = Date.now(), lang = 'zh-CN') =>
  handle({ event, payload: { conversationId: CONV, ...payload }, options, dataDir, lang }, { now });

// ---- loop breaker ----

const failing = { toolCall: { name: 'run_command', args: { CommandLine: 'npm run build' } }, error: 'exit status 1: Cannot find module 12345' };

test('loop breaker trips after N identical failures, once per signature', async () => {
  const dataDir = tmp('ptmod-cg-data-');
  for (let i = 0; i < 2; i++) await run(dataDir, 'PostToolUse', failing);
  assert.equal(await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }), null);
  await run(dataDir, 'PostToolUse', { ...failing, error: 'exit status 1: Cannot find module 67890' });
  const out = await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false });
  assert.equal(out.terminationBehavior, 'terminate');
  assert.match(out.injectSteps[0].errorMessage.userMessage, /编码护栏.*run_command.*3/s);
  const s = stateStore(dataDir).load();
  assert.equal(s.totalTrips, 1);
  assert.equal(s.trips[0].tool, 'run_command');
  await run(dataDir, 'PostToolUse', failing);
  await run(dataDir, 'PostToolUse', failing);
  await run(dataDir, 'PostToolUse', failing);
  assert.equal(await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }), null, 'same signature does not trip twice');
});

test('loop breaker: success or Stop resets the streak; option disables it', async () => {
  const dataDir = tmp('ptmod-cg-data-');
  for (let i = 0; i < 2; i++) await run(dataDir, 'PostToolUse', failing);
  await run(dataDir, 'PostToolUse', { toolCall: failing.toolCall, error: '' });
  await run(dataDir, 'PostToolUse', failing);
  assert.equal(await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }), null);
  for (let i = 0; i < 3; i++) await run(dataDir, 'PostToolUse', failing);
  await run(dataDir, 'Stop', {});
  assert.equal(await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }), null);
  for (let i = 0; i < 3; i++) await run(dataDir, 'PostToolUse', failing);
  assert.equal(await run(dataDir, 'PreInvocation', {}, { ...OPTS, loopBreaker: false, shadowCheckpoint: false }), null);
  const en = await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }, Date.now(), 'en');
  assert.match(en.injectSteps[0].errorMessage.userMessage, /^\[Cockpit guard\]/);
});

test('loop breaker accepts toolName/toolInput payload variants and other conversations stay independent', async () => {
  const dataDir = tmp('ptmod-cg-data-');
  for (let i = 0; i < 3; i++) await run(dataDir, 'PostToolUse', { toolName: 'edit_file', toolInput: { Path: '/x' }, toolError: { message: 'no match' } });
  assert.equal(await handle({ event: 'PreInvocation', payload: { conversationId: 'conv-2' }, options: { ...OPTS, shadowCheckpoint: false }, dataDir, lang: 'zh-TW' }), null);
  const out = await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false }, Date.now(), 'zh-TW');
  assert.match(out.injectSteps[0].errorMessage.userMessage, /編碼護欄.*edit_file/s);
});

test('test red-to-green tracking feeds the inline status', async () => {
  const dataDir = tmp('ptmod-cg-data-');
  const tc = { name: 'run_command', args: { CommandLine: 'node --test' } };
  await run(dataDir, 'PostToolUse', { toolCall: tc, error: '1 failed' });
  await run(dataDir, 'PostToolUse', { toolCall: tc, error: '' });
  await run(dataDir, 'PostToolUse', { toolCall: tc, error: '' });
  const s = stateStore(dataDir).load();
  assert.equal(s.totalRedToGreen, 1);
  assert.equal(s.greenStreak, 2);
  const out = await run(dataDir, 'PreInvocation', {}, { ...OPTS, shadowCheckpoint: false, inlineStatus: true });
  const step = out.injectSteps[0].systemMessage;
  assert.equal(step.systemMessage, '');
  assert.match(step.metadata.user_markdown, /测试连续 2 次通过/);
});

// ---- git shadow checkpoints ----

test('shadow checkpoint captures dirty + untracked state without touching index, worktree, branches or stash', async () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  writeFileSync(join(repo, 'a.txt'), 'two\n');
  writeFileSync(join(repo, 'new.txt'), 'fresh\n');
  writeFileSync(join(repo, 'ignored.log'), 'noise\n');
  mkdirSync(join(repo, 'sub'));
  writeFileSync(join(repo, 'sub', 'staged.txt'), 'staged\n');
  git(repo, 'add', 'sub/staged.txt');
  const before = snapshot(repo);

  const out = await run(dataDir, 'PreInvocation', { cwd: join(repo, 'sub'), lastUserInput: 'refactor a' }, { ...OPTS, inlineStatus: true });
  assert.match(out.injectSteps[0].systemMessage.metadata.user_markdown, /检查点 `[0-9a-f]{10}`（3 处变更）/);

  const after = snapshot(repo);
  assert.deepEqual(after, before, 'user repo state unchanged');
  assert.equal(git(repo, 'stash', 'list'), '');
  assert.equal(git(repo, 'branch', '--list'), '* main');

  const [cp] = checkpointStore(dataDir).list();
  assert.equal(cp.kind, 'shadow');
  assert.ok(cp.ref.startsWith(REF_NS));
  assert.equal(cp.branch, 'main');
  assert.equal(cp.label, 'refactor a');
  assert.deepEqual(cp.changedFiles.sort(), ['A new.txt', 'A sub/staged.txt', 'M a.txt']);
  assert.equal(git(repo, 'rev-parse', cp.ref), cp.commit);
  assert.equal(git(repo, 'show', `${cp.ref}:a.txt`), 'two');
  assert.equal(git(repo, 'show', `${cp.ref}:new.txt`), 'fresh');
  assert.throws(() => git(repo, 'show', `${cp.ref}:ignored.log`));
  assert.equal(git(repo, 'rev-parse', `${cp.ref}^`), before.head);
});

test('unchanged tree reuses the last checkpoint; clean tree points at HEAD', async () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  const a = createShadowCheckpoint(repo, {}, { dataDir, now: 1000 });
  assert.equal(a.kind, 'head');
  assert.equal(a.commit, git(repo, 'rev-parse', 'HEAD'));
  assert.equal(a.changedCount, 0);
  const b = createShadowCheckpoint(repo, {}, { dataDir, now: 2000 });
  assert.equal(b.reused, true);
  assert.equal(checkpointStore(dataDir).list().length, 1);
  writeFileSync(join(repo, 'a.txt'), 'three\n');
  const c = createShadowCheckpoint(repo, {}, { dataDir, now: 3000 });
  assert.equal(c.kind, 'shadow');
  assert.equal(checkpointStore(dataDir).list().length, 2);
});

test('untracked files can be excluded', () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  writeFileSync(join(repo, 'new.txt'), 'fresh\n');
  writeFileSync(join(repo, 'a.txt'), 'edited\n');
  const cp = createShadowCheckpoint(repo, {}, { dataDir, includeUntracked: false });
  assert.deepEqual(cp.changedFiles, ['M a.txt']);
  assert.equal(cp.untracked, false);
});

test('old checkpoints are pruned together with their hidden refs', () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  for (let i = 0; i < 7; i++) {
    writeFileSync(join(repo, 'a.txt'), `v${i}\n`);
    createShadowCheckpoint(repo, {}, { dataDir, now: 10_000 + i, maxCheckpoints: 5 });
  }
  const items = checkpointStore(dataDir).list();
  assert.equal(items.length, 5);
  const refs = git(repo, 'for-each-ref', '--format=%(refname)', REF_NS).split('\n').filter(Boolean);
  assert.deepEqual(refs.sort(), items.map(i => i.ref).sort());
});

test('unborn repository and non-repo directories', () => {
  const dataDir = tmp('ptmod-cg-data-');
  const repo = tmp('ptmod-cg-unborn-');
  git(repo, 'init', '-q');
  writeFileSync(join(repo, 'x.txt'), 'x\n');
  const cp = createShadowCheckpoint(repo, {}, { dataDir });
  assert.equal(cp.kind, 'shadow');
  assert.deepEqual(cp.changedFiles, ['A x.txt']);
  assert.equal(git(repo, 'status', '--porcelain'), '?? x.txt');
  assert.equal(createShadowCheckpoint(tmp('ptmod-cg-plain-'), {}, { dataDir }), null);
  assert.equal(createShadowCheckpoint('relative/path', {}, { dataDir }), null);
});

test('hook falls back to workspacePaths and stays quiet when checkpoints are off', async () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  assert.equal(await run(dataDir, 'PreInvocation', { workspacePaths: [repo] }), null);
  assert.equal(checkpointStore(dataDir).list().length, 1);
  const dataDir2 = tmp('ptmod-cg-data-');
  await run(dataDir2, 'PreInvocation', { workspacePaths: [repo] }, { ...OPTS, shadowCheckpoint: false });
  assert.equal(checkpointStore(dataDir2).list().length, 0);
});

// ---- api / panel ----

test('api lists checkpoints with restore commands and never restores', async () => {
  const repo = makeRepo();
  const dataDir = tmp('ptmod-cg-data-');
  writeFileSync(join(repo, 'a.txt'), 'changed\n');
  await run(dataDir, 'PreInvocation', { cwd: repo });
  writeFileSync(join(repo, 'a.txt'), 'later\n');
  const before = snapshot(repo);
  const api = createApi({ dataDir });
  const { items } = await api.routes['GET /checkpoints']();
  assert.equal(items.length, 1);
  assert.equal(items[0].exists, true);
  assert.match(items[0].commands.restoreAll, /^git -C \S+ restore --source=refs\/ptmod-plus\/checkpoints\/\S+ --worktree -- \.$/);
  assert.match(items[0].commands.restoreFile, / -- a\.txt$/);
  const diff = await api.routes['GET /diff']({ url: new URL(`http://x/diff?id=${items[0].id}`) });
  assert.match(diff.text, /a\.txt/);
  assert.equal((await api.routes['GET /diff']({ url: new URL('http://x/diff?id=nope') })).found, false);
  assert.deepEqual(snapshot(repo), before);
  const stats = await api.routes['GET /stats']();
  assert.equal(stats.totalTrips, 0);
  git(repo, 'update-ref', '-d', items[0].ref);
  assert.equal((await api.routes['GET /checkpoints']()).items[0].exists, false);
});

test('shell quoting for restore commands', () => {
  assert.equal(shellQuote('/tmp/my repo'), `'/tmp/my repo'`);
  assert.equal(shellQuote("/tmp/it's"), `'/tmp/it'\\''s'`);
  assert.equal(shellQuote('C:\\a b', 'win32'), '"C:\\a b"');
  const c = restoreCommands({ id: 'x', repoRoot: '/r', ref: `${REF_NS}x`, changedFiles: [] });
  assert.match(c.restoreFile, /path\/to\/file$/);
});

test('panel renders stats, checkpoints and copyable commands', async () => {
  const dom = new JSDOM('<!doctype html><body></body>', { url: 'http://127.0.0.1/', runScripts: 'outside-only' });
  const { window } = dom;
  let render;
  window.PlusPanels = { register: (id, fn) => { assert.equal(id, 'cockpit-guard'); render = fn; } };
  runInContext(readFileSync(new URL('./panel.js', import.meta.url), 'utf8'), dom.getInternalVMContext());
  const el = (tag, props = {}, children = []) => {
    const n = window.document.createElement(tag);
    for (const [k, v] of Object.entries(props)) {
      if (v === null || v === undefined || v === false) continue;
      if (k === 'text') n.textContent = v;
      else if (k === 'class') n.className = v;
      else if (k === 'on') for (const [ev, fn] of Object.entries(v)) n.addEventListener(ev, fn);
      else n.setAttribute(k, v);
    }
    for (const c of [].concat(children)) if (c !== null && c !== undefined && c !== false) n.append(c);
    return n;
  };
  const item = { id: 'k1', ts: 1, repoName: 'r', repoRoot: '/r', branch: 'main', kind: 'shadow', changedCount: 1, changedFiles: ['M a.txt'], ref: `${REF_NS}k1`, exists: true, commands: restoreCommands({ id: 'k1', repoRoot: '/r', ref: `${REF_NS}k1`, changedFiles: ['M a.txt'] }) };
  const api = {
    t: d => d.en,
    el,
    get: async p => (p === '/stats' ? { totalTrips: 2, totalRedToGreen: 1, greenStreak: 0, trips: [{ ts: 1, tool: 'run_command', streak: 3 }] } : { items: [item] }),
    post: async () => ({})
  };
  const host = window.document.body;
  render(host, api);
  await new Promise(r => setTimeout(r, 20));
  assert.match(host.textContent, /Breaker trips: 2/);
  assert.match(host.textContent, /restore --source=refs\/ptmod-plus\/checkpoints\/k1 --worktree -- \./);
  assert.match(host.textContent, /never restores anything itself/);
  window.close();
});
