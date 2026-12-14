import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { install } from '../scripts/install.mjs';

function fixture(t, mode) {
  const home = mkdtempSync(join(tmpdir(), 'plus-mcp-'));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const workspace = join(home, 'fixture');
  mkdirSync(workspace);
  writeFileSync(join(workspace, 'a.txt'), 'example');
  const put = (file, value) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, JSON.stringify(value));
  };
  if (mode === 'blocked') {
    put(join(home, '.gemini/config/plugins/agy-dart/plugin.json'), { name: 'agy-dart' });
    put(join(home, '.gemini/config/config.json'), { plugins: { 'agy-dart': { enabled: true } } });
  }
  const { target } = install({ home });
  const data = join(home, '.gemini/antigravity/plugin_data/agy-powertools-mods-plus');
  if (mode !== 'default') {
    put(join(data, 'settings.json'), {
      modules: { 'fast-batch': { enabled: true }, 'dart-context': { enabled: true } }
    });
  }

  function run(args, input) {
    const child = spawnSync(process.execPath, args, {
      cwd: target, input, timeout: 6000, encoding: 'utf8',
      env: {
        PATH: process.env.PATH, PTMOD_PLUS_DART_NODE: process.env.PTMOD_PLUS_DART_NODE, SystemRoot: process.env.SystemRoot,
        HOME: home, USERPROFILE: home, TMPDIR: home, TEMP: home, TMP: home,
        XDG_CACHE_HOME: join(home, 'cache'), XDG_CONFIG_HOME: join(home, 'config'),
        AGY_FAST_AUTO_UPDATE: 'off', AGY_DART_DISABLE_COMPILE_CACHE: '1'
      }
    });
    assert.ifError(child.error);
    assert.equal(child.status, 0, child.stderr);
    return child.stdout;
  }

  return {
    workspace, run,
    servers: JSON.parse(readFileSync(join(target, 'mcp_config.json'), 'utf8')).mcpServers
  };
}

const input = [
  { id: 1, method: 'initialize', params: {
    protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'smoke', version: '1' }
  } },
  { method: 'notifications/initialized' },
  { id: 2, method: 'tools/list', params: {} }
].map(msg => JSON.stringify({ jsonrpc: '2.0', ...msg })).join('\n') + '\n';

for (const mode of ['default', 'on', 'blocked']) {
  for (const server of ['fast', 'dart-context']) {
    test(server + ' returns a valid MCP handshake and tool list (' + mode + ')', t => {
      const { servers, run } = fixture(t, mode);
      assert.deepEqual(Object.keys(servers), ['ptmod-plus']);
      const output = run(servers['ptmod-plus'].args, input);
      const messages = output.trim().split('\n').map(line => JSON.parse(line));
      assert.ok(messages.find(m => m.id === 1)?.result?.serverInfo?.name);
      const tools = messages.find(m => m.id === 2)?.result?.tools;
      assert.ok(Array.isArray(tools));
      if (mode === 'on') {
        assert.ok(tools.some(tool => tool.name === (server === 'fast' ? 'fast_batch__batch_search' : 'dart_context__ctx_stats')));
      } else {
        assert.deepEqual(tools, []);
      }
    });
  }
  test('fast SessionStart only injects for the active module (' + mode + ')', t => {
    const { workspace, run } = fixture(t, mode);
    const payload = { hookEventName: 'SessionStart', cwd: workspace, workspacePaths: [workspace] };
    const reply = JSON.parse(run(['./scripts/fast-session-start.mjs'], JSON.stringify(payload) + '\n'));
    if (mode === 'on') assert.ok(reply.injectSteps?.length);
    else assert.deepEqual(reply, {});
  });
}
