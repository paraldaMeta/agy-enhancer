// Portions adapted from hongyanmo/agy-beautify sidecars/beautify_hub/ext_subagent.mjs
// Copyright (c) 2026 Kaora (hongyanmo) — MIT License
//
// Powertools companion subagent adapter (protocol v1): `node adapter.mjs probe|run`, one JSON request on stdin.
import { spawn } from 'node:child_process';
import { lstatSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { StringDecoder } from 'node:string_decoder';
import { pathToFileURL } from 'node:url';
import { dataDir } from '../../lib/paths.mjs';
import {
  DSH_SESSION_RE,
  FINAL_GRACE_MS,
  buildOverlayYaml,
  buildProviderEnv,
  buildSpawnSpec,
  createTranslator,
  detectDsh,
  killTree,
  makeModelKey,
  mapPermission,
  parseModelCatalog,
  pickDefaultTarget,
  probe,
  redactSecrets,
  resolveTarget
} from './dsh.mjs';

const CONFIG_MAX = 32 * 1024;

// Optional user config: <plugin_data>/agy-powertools-mods-plus/dsh-adapter.json → { dshPath, allowFullAccess }
export function readConfig(env = process.env, home = homedir()) {
  const file = join(dataDir({ env, home }), 'dsh-adapter.json');
  try {
    const st = lstatSync(file);
    if (!st.isFile() || st.size > CONFIG_MAX) return {};
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return {
      dshPath: typeof raw.dshPath === 'string' ? raw.dshPath : '',
      allowFullAccess: raw.allowFullAccess === true
    };
  } catch {
    return {};
  }
}

export async function run(req, {
  emit,
  env = process.env,
  home = homedir(),
  platform = process.platform,
  config = {},
  spawnImpl = spawn,
  tmpRoot = tmpdir(),
  signal
} = {}) {
  const fail = (code, message) => {
    emit({ type: 'error', code, message });
    return 1;
  };
  if (typeof req?.prompt !== 'string' || !req.prompt.trim()) return fail('prompt-required', 'Prompt must be a non-empty string');
  const cwd = typeof req.cwd === 'string' && isAbsolute(req.cwd) ? resolve(req.cwd) : '';
  let cwdOk = false;
  try { cwdOk = Boolean(cwd) && statSync(cwd).isDirectory(); } catch {}
  if (!cwdOk) return fail('invalid-cwd', 'cwd must be an existing absolute directory');

  let permissionMode;
  try {
    permissionMode = mapPermission(req.permission, { allowFullAccess: config.allowFullAccess === true || env.PTMOD_PLUS_DSH_ALLOW_FULL_ACCESS === '1' });
  } catch (err) {
    return fail(err.code || 'permission-refused', err.message);
  }

  const detected = detectDsh({ env, home, platform, config });
  if (!detected.installed) return fail('dsh-not-found', 'DeepSeek Harness CLI (dsh) not found. Install DeepSeek Harness or set dshPath in dsh-adapter.json.');
  const catalog = parseModelCatalog(detected.dshHome, { appAsarPath: detected.appAsarPath });
  const target = resolveTarget(req.model, catalog, pickDefaultTarget(catalog, detected));
  if (!target) return fail('unknown-model', `Unknown DeepSeek Harness model: ${String(req.model).slice(0, 160)}`);
  const modelKey = makeModelKey(target.provider, target.model);
  const meta = catalog.models.find(m => m.key === modelKey);
  const ephemeral = req.ephemeral === true;
  const resumeId = !ephemeral && typeof req.sessionId === 'string' && DSH_SESSION_RE.test(req.sessionId.trim()) ? req.sessionId.trim() : '';
  const secrets = [env.DEEPSEEK_API_KEY];

  const dir = mkdtempSync(join(tmpRoot, 'ptmod-plus-dsh-'));
  try {
    const overlayPath = join(dir, 'overlay.yml');
    writeFileSync(overlayPath, buildOverlayYaml({ provider: target.provider, model: target.model, dshHome: detected.dshHome, platform }), { mode: 0o600 });
    const spec = buildSpawnSpec({ detected, overlayPath, permissionMode, sessionId: resumeId, env: buildProviderEnv(target.provider, env), platform });
    const system = typeof req.systemPrompt === 'string' ? req.systemPrompt.trim() : '';
    const prompt = system ? `${system}\n\n${req.prompt}` : req.prompt;

    emit({ type: 'init', model: modelKey, ...(meta?.contextWindow ? { contextWindow: meta.contextWindow } : {}), ...(resumeId ? { sessionId: resumeId } : {}) });
    emit({ type: 'phase', phase: 'starting' });

    return await new Promise(done => {
      const t = createTranslator({ emit: ev => emit(ephemeral && ev.sessionId ? { ...ev, sessionId: undefined } : ev), model: modelKey, secrets });
      const decoder = new StringDecoder('utf8');
      let buffer = '';
      let stderr = '';
      let spawnErr = null;
      let grace = null;
      let child;
      try {
        child = spawnImpl(spec.command, spec.args, { cwd, env: spec.env, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'] });
      } catch (err) {
        done(fail('dsh-spawn-failed', redactSecrets(err.message, secrets)));
        return;
      }
      const onAbort = () => killTree(child, platform, spawnImpl);
      signal?.addEventListener('abort', onAbort, { once: true });

      const feed = line => {
        const ev = t.line(line);
        if (ev?.type === 'final' && !grace) {
          grace = setTimeout(() => killTree(child, platform, spawnImpl), FINAL_GRACE_MS);
          grace.unref?.();
        }
      };
      child.stdout.on('data', chunk => {
        buffer += decoder.write(chunk);
        let idx;
        while ((idx = buffer.indexOf('\n')) >= 0) {
          const line = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 1);
          feed(line);
        }
      });
      child.stderr.on('data', chunk => { stderr = (stderr + chunk.toString('utf8')).slice(-4000); });
      child.once('error', err => { spawnErr = err; });
      child.once('close', code => {
        clearTimeout(grace);
        signal?.removeEventListener('abort', onAbort);
        buffer += decoder.end();
        if (buffer.trim()) feed(buffer);
        if (spawnErr) return done(fail('dsh-spawn-failed', redactSecrets(spawnErr.message, secrets)));
        if (t.error) return done(fail(t.error.code, t.error.message));
        if (signal?.aborted) return done(fail('aborted', 'Run aborted'));
        if (t.final || code === 0) {
          emit({
            type: 'done',
            text: redactSecrets(t.final?.text ?? t.text, secrets),
            model: modelKey,
            usage: t.usage(),
            ...(!ephemeral && t.sessionId ? { sessionId: t.sessionId } : {})
          });
          return done(0);
        }
        const tail = redactSecrets(stderr.trim().split(/\r?\n/).slice(-3).join(' | '), secrets);
        return done(fail('dsh-exit', tail || `dsh exited with code ${code}`));
      });
      child.stdin.once('error', () => {});
      child.stdin.end(prompt, 'utf8');
    });
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function readRequest(stream) {
  let raw = '';
  for await (const chunk of stream) {
    raw += chunk;
    if (raw.length > 8 * 1024 * 1024) break;
  }
  try {
    const req = JSON.parse(raw.trim() || '{}');
    return req && typeof req === 'object' && !Array.isArray(req) ? req : {};
  } catch {
    return {};
  }
}

export async function main(argv = process.argv.slice(2), { stdin = process.stdin, stdout = process.stdout, env = process.env } = {}) {
  const write = obj => stdout.write(JSON.stringify(obj) + '\n');
  const req = await readRequest(stdin);
  const action = argv[0] || req.action;
  const config = readConfig(env);
  if (action === 'probe') {
    write(await probe({ env, config }));
    return 0;
  }
  if (action === 'run') {
    const ac = new AbortController();
    const stop = () => ac.abort();
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
    try {
      return await run(req, { emit: write, env, config, signal: ac.signal });
    } finally {
      process.off('SIGTERM', stop);
      process.off('SIGINT', stop);
    }
  }
  write({ type: 'error', code: 'unknown-action', message: `Unknown action: ${String(action).slice(0, 40)}` });
  return 2;
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  process.exitCode = await main();
}
