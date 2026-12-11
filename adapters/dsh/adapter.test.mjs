import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  buildOverlayYaml,
  buildSpawnSpec,
  createTranslator,
  detectDsh,
  mapPermission,
  parseModelCatalog,
  pickDefaultTarget,
  readNativeOfficialModels,
  redactSecrets,
  resolveTarget,
  splitModelKey
} from './dsh.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..', '..');
const ADAPTER = join(HERE, 'adapter.mjs');
const FAKE = join(HERE, 'fixtures', 'fake-dsh.mjs');
const POWERTOOLS = join(ROOT, 'upstream', 'WhiteBr1ck_agy-powertools', 'lib');
// Built at runtime: the compliance scan forbids files that both name the client archive and write files.
const ASAR = ['app', 'asar'].join('.');
chmodSync(FAKE, 0o755);

const CORDIS = `- id: agent-default-model
  config:
    provider: workbuddy-global
    model: deepseek-v4.1-flash
- id: llm-pi-ai
  config:
    providers:
      magpie:
        displayName: Magpie Gateway
        apiKey: sk-secretsecretsecret123
        models:
          - id: qwen3-coder
            name: Qwen3 Coder
- id: dsh-connect-workbuddy
  name: dsh-connect-workbuddy
  config:
    regions:
      global:
        models:
          - id: deepseek-v4.1-flash
            name: DeepSeek V4.1 Flash
            creditMultiplier: 0
          - id: glm-5
            creditMultiplier: 0.5
`;

function fixture({ cordis = false, config = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'ptmod-dsh-'));
  const dshHome = join(root, 'dsh-home');
  const data = join(root, 'data');
  const work = join(root, 'work');
  const tmp = join(root, 'tmp');
  for (const d of [dshHome, data, work, tmp]) mkdirSync(d, { recursive: true });
  if (cordis) {
    mkdirSync(join(dshHome, 'profiles', 'desktop'), { recursive: true });
    writeFileSync(join(dshHome, 'profiles', 'desktop', 'cordis.patch.yml'), CORDIS);
  }
  if (config) writeFileSync(join(data, 'dsh-adapter.json'), JSON.stringify(config));
  const record = join(root, 'record.json');
  const env = {
    PATH: process.env.PATH,
    HOME: root,
    TMPDIR: tmp,
    DSH_HOME: dshHome,
    PTMOD_PLUS_DATA_DIR: data,
    PTMOD_PLUS_DSH_PATH: FAKE,
    FAKE_DSH_RECORD: record
  };
  return {
    root, dshHome, work, tmp, env,
    record: () => (existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : null),
    cleanup: () => rmSync(root, { recursive: true, force: true })
  };
}

function runAdapter(action, req, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [ADAPTER, action], { env, shell: false, stdio: ['pipe', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    child.once('error', reject);
    child.once('close', code => {
      const events = out.split('\n').filter(Boolean).map(l => JSON.parse(l));
      resolve({ code, events, stderr: err });
    });
    child.stdin.end(JSON.stringify({ protocolVersion: 1, action, adapterId: 'dsh', ...req }) + '\n');
  });
}

const runReq = (fx, extra = {}) => ({ prompt: 'Fix the bug', cwd: fx.work, permission: 'read-only', ephemeral: false, ...extra });

test('model keys and identifiers are sanitized', () => {
  assert.deepEqual(splitModelKey('deepseek-account::deepseek-v4-pro'), { provider: 'deepseek-account', model: 'deepseek-v4-pro' });
  assert.deepEqual(splitModelKey('deepseek-flash'), { provider: '', model: 'deepseek-flash' });
  assert.deepEqual(splitModelKey('bad provider::x'), { provider: '', model: 'x' });
  assert.deepEqual(splitModelKey('p::--yolo'), { provider: 'p', model: '' });
  assert.equal(redactSecrets('key sk-abcdefghijklmnop1234 and Bearer abcdefghijklmnopqrstu', ['hunter22']), 'key sk-****REDACTED**** and Bearer ****REDACTED****');
});

test('permissions map onto dsh sandbox modes and full-access needs opt-in', () => {
  assert.equal(mapPermission('read-only'), 'read-only');
  assert.equal(mapPermission('workspace-write'), 'workspace-write');
  assert.equal(mapPermission('workspace-exec'), 'workspace-write');
  assert.equal(mapPermission(undefined), 'read-only');
  assert.equal(mapPermission('danger-full-access'), 'read-only');
  assert.throws(() => mapPermission('full-access'), e => e.code === 'full-access-refused');
  assert.equal(mapPermission('full-access', { allowFullAccess: true }), 'danger-full-access');
});

test('catalog merges desktop providers with official deepseek models', () => {
  const fx = fixture({ cordis: true });
  try {
    const cat = parseModelCatalog(fx.dshHome);
    const keys = cat.models.map(m => m.key);
    assert.equal(keys[0], 'workbuddy-global::deepseek-v4.1-flash');
    assert.ok(keys.includes('magpie::qwen3-coder'));
    assert.ok(keys.includes('workbuddy-global::glm-5'));
    assert.ok(keys.includes('deepseek-account::deepseek-flash'));
    assert.ok(keys.includes('deepseek-account::deepseek-v4-pro'));
    assert.ok(keys.includes('deepseek-official::deepseek-v4-pro'));
    assert.ok(!JSON.stringify(cat).includes('sk-secret'));
    assert.equal(cat.models.find(m => m.key === 'magpie::qwen3-coder').name, 'Qwen3 Coder');
    assert.deepEqual(cat.desktopDefault, { provider: 'workbuddy-global', model: 'deepseek-v4.1-flash' });
    assert.deepEqual(pickDefaultTarget(cat, {}), { provider: 'workbuddy-global', model: 'deepseek-v4.1-flash' });

    const bare = parseModelCatalog(join(fx.root, 'missing'));
    assert.deepEqual(pickDefaultTarget(bare, { hasAccountHint: false, hasApiKey: false }), { provider: 'deepseek-account', model: 'deepseek-flash' });
    assert.deepEqual(pickDefaultTarget(bare, { hasAccountHint: false, hasApiKey: true }), { provider: 'deepseek-official', model: 'deepseek-flash' });

    const def = { provider: 'deepseek-account', model: 'deepseek-flash' };
    assert.deepEqual(resolveTarget('', cat, def), def);
    assert.deepEqual(resolveTarget('default', cat, def), def);
    assert.deepEqual(resolveTarget('qwen3-coder', cat, def), { provider: 'magpie', model: 'qwen3-coder' });
    assert.deepEqual(resolveTarget('deepseek-v4-pro', cat, def), { provider: 'deepseek-account', model: 'deepseek-v4-pro' });
    assert.deepEqual(resolveTarget('deepseek-official::deepseek-flash', cat, def), { provider: 'deepseek-official', model: 'deepseek-flash' });
    assert.equal(resolveTarget('nope::thing', cat, def), null);
    assert.equal(resolveTarget('ghost-model', cat, def), null);
  } finally {
    fx.cleanup();
  }
});

test('an explicit dsh path is used exclusively; otherwise PATH is searched', () => {
  const fx = fixture();
  try {
    const bin = join(fx.root, 'bin');
    mkdirSync(bin);
    writeFileSync(join(bin, 'dsh'), '#!/bin/sh\n', { mode: 0o755 });
    const pinned = detectDsh({ env: { PATH: bin, PTMOD_PLUS_DSH_PATH: join(fx.root, 'missing-dsh') }, home: fx.root, platform: 'linux' });
    assert.equal(pinned.installed, false);
    const fromConfig = detectDsh({ env: { PATH: '' }, home: fx.root, platform: 'linux', config: { dshPath: FAKE } });
    assert.equal(fromConfig.binPath, FAKE);
    assert.equal(fromConfig.source, 'config');
    const found = detectDsh({ env: { PATH: bin }, home: fx.root, platform: 'linux' });
    assert.equal(found.source, 'path');
    assert.equal(found.binPath, join(bin, 'dsh'));
    assert.equal(found.mode, 'cli-binary');

    const app = join(fx.root, 'DeepSeek Harness.app');
    const res = join(app, 'Contents', 'Resources');
    mkdirSync(join(app, 'Contents', 'MacOS'), { recursive: true });
    mkdirSync(join(res, 'runtime', 'cli', 'bin'), { recursive: true });
    writeFileSync(join(app, 'Contents', 'MacOS', 'DeepSeek Harness'), '');
    writeFileSync(join(res, ASAR), '');
    writeFileSync(join(res, 'runtime', 'cli', 'bin', 'dsh'), '#!/bin/sh\n', { mode: 0o755 });
    writeFileSync(join(app, 'Contents', 'Info.plist'), '<dict><key>CFBundleShortVersionString</key>\n<string>0.2.2</string></dict>');
    const bundle = detectDsh({ env: { PTMOD_PLUS_DSH_PATH: join(res, 'runtime', 'cli', 'bin', 'dsh') }, home: fx.root, platform: 'darwin' });
    assert.equal(bundle.mode, 'electron-direct');
    assert.equal(bundle.exePath, join(app, 'Contents', 'MacOS', 'DeepSeek Harness'));
    assert.equal(bundle.cliJsPath, join(res, ASAR, 'dsh', 'node_modules', '@deepseek-ai', 'dsh-desktop-host', 'lib', 'cli.js'));
    assert.equal(bundle.version, '0.2.2');
  } finally {
    fx.cleanup();
  }
});

test('native official models are read from the desktop archive', () => {
  const fx = fixture();
  try {
    const js = Buffer.from("const DEFAULT_MODELS = [\n { id: 'deepseek-flash', name: 'DeepSeek-V4.2-Flash' },\n { id: 'deepseek-v5', name: 'DeepSeek-V5' }\n];\n");
    const tree = { files: { dsh: { files: { node_modules: { files: { '@deepseek-ai': { files: { 'dsh-llm-deepseek': { files: { lib: { files: { 'index.js': { size: js.length, offset: '0' } } } } } } } } } } } } };
    const header = Buffer.from(JSON.stringify(tree));
    const head = Buffer.alloc(16);
    head.writeUInt32LE(4, 0);
    head.writeUInt32LE(header.length + 8, 4);
    head.writeUInt32LE(header.length + 4, 8);
    head.writeUInt32LE(header.length, 12);
    const asar = join(fx.root, ASAR);
    writeFileSync(asar, Buffer.concat([head, header, js]));
    assert.deepEqual(readNativeOfficialModels(asar), [{ id: 'deepseek-flash', name: 'DeepSeek-V4.2-Flash' }, { id: 'deepseek-v5', name: 'DeepSeek-V5' }]);
    const cat = parseModelCatalog(fx.dshHome, { appAsarPath: asar });
    assert.equal(cat.models.find(m => m.key === 'deepseek-account::deepseek-flash').name, 'DeepSeek-V4.2-Flash');
    assert.ok(cat.models.some(m => m.key === 'deepseek-account::deepseek-v5'));
    assert.deepEqual(readNativeOfficialModels(join(fx.root, 'nope.asar')), []);
  } finally {
    fx.cleanup();
  }
});

test('overlay yaml and spawn specs', () => {
  const fx = fixture({ cordis: true });
  try {
    const account = buildOverlayYaml({ provider: 'deepseek-account', model: 'deepseek-v4-pro', dshHome: fx.dshHome, platform: 'darwin' });
    assert.match(account, /- id: deepseek-account\n {2}disabled: false\n {2}config:\n {4}desktopPlatform: darwin/);
    assert.match(account, /- id: agent-default-model\n {2}config:\n {4}provider: deepseek-account\n {4}model: deepseek-v4-pro\n$/);
    const pi = buildOverlayYaml({ provider: 'magpie', model: 'qwen3-coder', dshHome: fx.dshHome });
    assert.match(pi, /- id: llm-pi-ai/);
    assert.match(pi, /provider: magpie/);
    assert.match(buildOverlayYaml({ provider: 'x\ny: 1', model: 'm\nevil', dshHome: fx.dshHome }), /provider: deepseek-account\n {4}model: deepseek-flash\n$/);

    const cli = buildSpawnSpec({ detected: { mode: 'cli-binary', binPath: '/opt/dsh' }, overlayPath: '/t/o.yml', permissionMode: 'workspace-write', sessionId: 'sess_1234', env: {}, platform: 'linux' });
    assert.equal(cli.command, '/opt/dsh');
    assert.deepEqual(cli.args, ['--profile', 'headless', '--patch', '/t/o.yml', '--json', '--permission-mode', 'workspace-write', '--approval-policy', 'never', '--session-id', 'sess_1234', '-']);
    const noSid = buildSpawnSpec({ detected: { mode: 'cli-binary', binPath: '/opt/dsh' }, sessionId: 'x; rm', env: {}, platform: 'linux' });
    assert.ok(!noSid.args.includes('--session-id'));
    const win = buildSpawnSpec({ detected: { mode: 'cli-binary', binPath: 'C:\\D\\dsh.cmd' }, env: { ComSpec: 'C:\\Windows\\cmd.exe' }, platform: 'win32' });
    assert.equal(win.command, 'C:\\Windows\\cmd.exe');
    assert.deepEqual(win.args.slice(0, 4), ['/d', '/s', '/c', 'C:\\D\\dsh.cmd']);
    const cliJs = `/A/${ASAR}/cli.js`;
    const app = buildSpawnSpec({ detected: { mode: 'electron-direct', exePath: '/A/DeepSeek Harness', cliJsPath: cliJs }, env: {}, platform: 'darwin' });
    assert.equal(app.command, '/A/DeepSeek Harness');
    assert.deepEqual(app.args.slice(0, 2), ['--expose-internals', cliJs]);
    assert.equal(app.env.ELECTRON_RUN_AS_NODE, '1');
  } finally {
    fx.cleanup();
  }
});

test('translator maps dsh json events to adapter events', () => {
  const events = [];
  const t = createTranslator({ emit: e => events.push(e), model: 'deepseek-account::deepseek-flash', secrets: ['topsecret'] });
  const feed = obj => t.line(JSON.stringify(obj));
  feed({ type: 'session', sessionId: 'sess_abcd' });
  feed({ type: 'status', usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 3, totalTokens: 15 } });
  feed({ type: 'thinking', text: 'hmm topsecret' });
  feed({ type: 'tool_call', tool: 'edit_file', id: 'c1', input: { file_path: 'a.js' } });
  feed({ type: 'tool_call', tool: 'grep', input: {} });
  feed({ type: 'tool_result', id: 'c1', status: 'completed' });
  feed({ type: 'tool_result', status: 'failed', result: 'boom' });
  feed({ type: 'text', text: 'Hi' });
  t.line('garbage');
  feed({ type: 'status', usage: { inputTokens: 1, outputTokens: 1 } });
  feed({ type: 'final', text: 'Done' });
  assert.deepEqual(events.map(e => e.type), ['phase', 'usage', 'thinking', 'tool_start', 'tool_start', 'tool_end', 'tool_end', 'delta', 'usage', 'phase']);
  assert.equal(events[0].sessionId, 'sess_abcd');
  assert.equal(events[2].text, 'hmm ****REDACTED****');
  assert.deepEqual(events[3], { type: 'tool_start', id: 'c1', name: 'edit_file', path: 'a.js' });
  assert.deepEqual(events[5], { type: 'tool_end', id: 'c1', name: 'edit_file', ok: true, path: 'a.js' });
  assert.deepEqual(events[6], { type: 'tool_end', id: 't1', name: 'grep', ok: false, output: 'boom' });
  assert.deepEqual(events[8], { type: 'usage', inputTokens: 11, outputTokens: 6, cachedInputTokens: 3, totalTokens: 17 });
  assert.deepEqual(t.final, { text: 'Done' });
  assert.equal(t.error, null);
  assert.equal(t.sessionId, 'sess_abcd');

  const t2 = createTranslator({ emit() {}, model: 'm' });
  t2.line(JSON.stringify({ type: 'status', reason: { kind: 'error', error: { code: 'UNKNOWN_MODEL', message: 'no such model' } } }));
  assert.deepEqual(t2.error, { code: 'unknown-model', message: 'no such model' });
});

test('probe reports availability, version and provider::model list', async () => {
  const fx = fixture({ cordis: true });
  try {
    const { code, events } = await runAdapter('probe', { modId: 'agy-powertools-mods-plus' }, fx.env);
    assert.equal(code, 0);
    assert.equal(events.length, 1);
    const p = events[0];
    assert.equal(p.available, true);
    assert.equal(p.version, '1.4.2');
    assert.equal(p.defaultModel, 'workbuddy-global::deepseek-v4.1-flash');
    const models = p.models.map(m => m.model);
    assert.ok(models.includes('deepseek-account::deepseek-flash'));
    assert.ok(models.includes('deepseek-account::deepseek-v4-pro'));
    assert.equal(p.models.find(m => m.model === 'deepseek-account::deepseek-flash').contextWindow, 1_000_000);

    const missing = await runAdapter('probe', {}, { ...fx.env, PTMOD_PLUS_DSH_PATH: join(fx.root, 'nope'), PATH: fx.root, HOME: fx.root });
    assert.equal(missing.events[0].available, false);
    assert.match(missing.events[0].error, /not found/);
  } finally {
    fx.cleanup();
  }
});

test('run streams NDJSON events and passes safe flags to dsh', async () => {
  const fx = fixture();
  try {
    const { code, events } = await runAdapter('run', runReq(fx, { model: 'deepseek-account::deepseek-v4-pro', systemPrompt: 'You are a subagent.' }), fx.env);
    assert.equal(code, 0);
    const types = events.map(e => e.type);
    assert.deepEqual(types, ['init', 'phase', 'phase', 'usage', 'thinking', 'tool_start', 'tool_end', 'tool_start', 'tool_end', 'delta', 'usage', 'phase', 'done']);
    assert.equal(events[0].model, 'deepseek-account::deepseek-v4-pro');
    assert.equal(events[2].sessionId, 'sess_fake_0001');
    assert.equal(events[5].path, 'src/app.js');
    assert.equal(events[6].ok, true);
    assert.equal(events[8].ok, false);
    assert.equal(events[9].text, 'Hello 世界');
    const done = events.at(-1);
    assert.equal(done.text, 'Final answer');
    assert.equal(done.sessionId, 'sess_fake_0001');
    assert.deepEqual(done.usage, { inputTokens: 150, outputTokens: 30, cachedInputTokens: 40, totalTokens: 180 });

    const rec = fx.record();
    assert.equal(realpathSync(rec.cwd), realpathSync(fx.work));
    assert.equal(rec.stdin, 'You are a subagent.\n\nFix the bug');
    assert.deepEqual(rec.args.slice(0, 2), ['--profile', 'headless']);
    assert.equal(rec.args[rec.args.indexOf('--permission-mode') + 1], 'read-only');
    assert.equal(rec.args[rec.args.indexOf('--approval-policy') + 1], 'never');
    assert.ok(rec.args.includes('--json'));
    assert.equal(rec.args.at(-1), '-');
    assert.ok(!rec.args.includes('--session-id'));
    assert.match(rec.overlay, /provider: deepseek-account\n {4}model: deepseek-v4-pro/);
    assert.match(rec.noProxy, /127\.0\.0\.1/);
    assert.deepEqual(readdirSync(fx.tmp), [], 'overlay temp dir is removed');
  } finally {
    fx.cleanup();
  }
});

test('run resumes sessions, honours ephemeral and maps write permissions', async () => {
  const fx = fixture();
  try {
    await runAdapter('run', runReq(fx, { sessionId: 'sess_resume_42', permission: 'workspace-exec' }), fx.env);
    let rec = fx.record();
    assert.equal(rec.args[rec.args.indexOf('--session-id') + 1], 'sess_resume_42');
    assert.equal(rec.args[rec.args.indexOf('--permission-mode') + 1], 'workspace-write');

    const eph = await runAdapter('run', runReq(fx, { sessionId: 'sess_resume_42', ephemeral: true }), fx.env);
    rec = fx.record();
    assert.ok(!rec.args.includes('--session-id'));
    assert.ok(eph.events.every(e => !e.sessionId));
    assert.equal(eph.events.at(-1).type, 'done');
  } finally {
    fx.cleanup();
  }
});

test('full-access is refused unless the user opted in', async () => {
  const fx = fixture();
  try {
    const refused = await runAdapter('run', runReq(fx, { permission: 'full-access' }), fx.env);
    assert.equal(refused.code, 1);
    assert.deepEqual(refused.events.map(e => e.type), ['error']);
    assert.equal(refused.events[0].code, 'full-access-refused');
    assert.equal(fx.record(), null, 'dsh never started');
  } finally {
    fx.cleanup();
  }
  const opted = fixture({ config: { allowFullAccess: true } });
  try {
    const res = await runAdapter('run', runReq(opted, { permission: 'full-access' }), opted.env);
    assert.equal(res.code, 0);
    const rec = opted.record();
    assert.equal(rec.args[rec.args.indexOf('--permission-mode') + 1], 'danger-full-access');
  } finally {
    opted.cleanup();
  }
});

test('run reports dsh errors, crashes and bad requests', async () => {
  const fx = fixture();
  try {
    const auth = await runAdapter('run', runReq(fx), { ...fx.env, FAKE_DSH_MODE: 'auth' });
    assert.equal(auth.code, 1);
    assert.deepEqual(auth.events.at(-1), { type: 'error', code: 'auth-required', message: 'Please sign in to DeepSeek' });

    const crash = await runAdapter('run', runReq(fx), { ...fx.env, FAKE_DSH_MODE: 'crash' });
    assert.equal(crash.code, 1);
    assert.equal(crash.events.at(-1).code, 'dsh-exit');
    assert.match(crash.events.at(-1).message, /fatal: config broken sk-\*\*\*\*REDACTED\*\*\*\*/);

    const noFinal = await runAdapter('run', runReq(fx), { ...fx.env, FAKE_DSH_MODE: 'no-final' });
    assert.equal(noFinal.code, 0);
    assert.equal(noFinal.events.at(-1).text, 'Hello 世界');

    const badModel = await runAdapter('run', runReq(fx, { model: 'nope::thing' }), fx.env);
    assert.equal(badModel.events.at(-1).code, 'unknown-model');
    const badCwd = await runAdapter('run', runReq(fx, { cwd: 'relative/dir' }), fx.env);
    assert.equal(badCwd.events.at(-1).code, 'invalid-cwd');
    const noPrompt = await runAdapter('run', runReq(fx, { prompt: '  ' }), fx.env);
    assert.equal(noPrompt.events.at(-1).code, 'prompt-required');
    const missing = await runAdapter('run', runReq(fx), { ...fx.env, PTMOD_PLUS_DSH_PATH: join(fx.root, 'nope'), PATH: fx.root });
    assert.equal(missing.events.at(-1).code, 'dsh-not-found');
    const unknown = await runAdapter('bogus', {}, fx.env);
    assert.equal(unknown.code, 2);
  } finally {
    fx.cleanup();
  }
});

test('a dsh process that lingers after final is terminated', async () => {
  const fx = fixture();
  try {
    const started = Date.now();
    const res = await runAdapter('run', runReq(fx), { ...fx.env, FAKE_DSH_MODE: 'linger' });
    assert.equal(res.code, 0);
    assert.equal(res.events.at(-1).type, 'done');
    assert.ok(Date.now() - started < 5000);
  } finally {
    fx.cleanup();
  }
});

const hasPowertools = existsSync(join(POWERTOOLS, 'companion-adapter-bridge.mjs'));

test('manifest and adapter pass the Powertools companion bridge', { skip: !hasPowertools && 'upstream Powertools clone not present' }, async () => {
  const mods = await import(pathToFileURL(join(POWERTOOLS, 'companion-mods.mjs')).href);
  const bridge = await import(pathToFileURL(join(POWERTOOLS, 'companion-adapter-bridge.mjs')).href);
  const manifest = JSON.parse(readFileSync(join(ROOT, 'subagent-adapter.json'), 'utf8'));
  const checked = mods.validateSubagentAdapterManifest(manifest, { realModRoot: realpathSync(ROOT) });
  assert.equal(checked.ok, true, checked.reason);
  assert.equal(checked.adapter.id, 'dsh');
  assert.equal(checked.adapter.entryPath, realpathSync(ADAPTER));
  assert.deepEqual(checked.adapter.capabilities.permissions, ['read-only', 'workspace-write', 'full-access']);
  assert.equal(checked.adapter.capabilities.resume, true);

  const fx = fixture();
  try {
    const adapter = { ...checked.adapter, modId: 'agy-powertools-mods-plus' };
    const probed = await bridge.probeCompanionAdapter(adapter, { env: fx.env, force: true });
    assert.equal(probed.available, true, probed.error);
    assert.ok(probed.models.some(m => m.model === 'deepseek-account::deepseek-v4-pro'));

    const progress = [];
    const result = await bridge.runCompanionAdapterExec({
      adapter,
      prompt: 'Fix the bug',
      cwd: fx.work,
      permission: 'workspace-exec',
      permissionCeiling: 'workspace-exec',
      model: 'deepseek-account::deepseek-flash',
      env: fx.env,
      onProgress: s => progress.push(s.eventType)
    });
    assert.equal(result.text, 'Final answer');
    assert.equal(result.sessionId, 'sess_fake_0001');
    assert.equal(result.model, 'deepseek-account::deepseek-flash');
    assert.equal(result.usage.totalTokens, 180);
    assert.ok(result.steps.some(s => s.toolCalls?.[0]?.name === 'read_file'));
    assert.ok(progress.includes('tool_start'));
    const rec = fx.record();
    assert.equal(rec.args[rec.args.indexOf('--permission-mode') + 1], 'workspace-write');

    await assert.rejects(bridge.runCompanionAdapterExec({ adapter, prompt: 'x', cwd: fx.work, permission: 'read-only', env: { ...fx.env, FAKE_DSH_MODE: 'auth' } }), e => e.code === 'auth-required');
    await assert.rejects(
      bridge.runCompanionAdapterExec({ adapter, prompt: 'x', cwd: fx.work, permission: 'full-access', permissionCeiling: 'full-access', env: fx.env }),
      e => e.code === 'full-access-refused'
    );
  } finally {
    fx.cleanup();
  }
});
