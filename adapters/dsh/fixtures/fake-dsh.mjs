#!/usr/bin/env node
import { readFileSync, writeFileSync } from 'node:fs';

const args = process.argv.slice(2);
if (args[0] === '--version') {
  process.stdout.write('dsh 1.4.2\n');
  process.exit(0);
}

let stdin = '';
for await (const chunk of process.stdin) stdin += chunk;

const at = flag => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};
const patch = at('--patch');
if (process.env.FAKE_DSH_RECORD) {
  writeFileSync(process.env.FAKE_DSH_RECORD, JSON.stringify({
    args,
    cwd: process.cwd(),
    stdin,
    overlay: patch ? readFileSync(patch, 'utf8') : null,
    noProxy: process.env.NO_PROXY
  }));
}

const out = obj => process.stdout.write(JSON.stringify(obj) + '\n');
const mode = process.env.FAKE_DSH_MODE || 'ok';
const sid = at('--session-id') || 'sess_fake_0001';

if (mode === 'crash') {
  process.stderr.write('boot\nfatal: config broken sk-abcdefghijklmnopqrstuvwx\n');
  process.exit(3);
}

out({ type: 'session', sessionId: sid });
out({ type: 'status', phase: 'step', step: 1, usage: { inputTokens: 100, outputTokens: 20, cacheReadTokens: 40, totalTokens: 120 } });
process.stdout.write('diagnostic line that is not json\n');

if (mode === 'auth') {
  out({ type: 'final', sessionId: sid, text: '', reason: { kind: 'error', error: { code: 'MISSING_CREDENTIAL', message: 'Please sign in to DeepSeek' } } });
  process.exit(1);
}

out({ type: 'thinking', text: 'Looking at the file' });
out({ type: 'tool_call', tool: 'read_file', input: { path: 'src/app.js' } });
out({ type: 'tool_result', status: 'completed', result: 'console.log(1)' });
out({ type: 'tool_call', tool: 'run_shell', input: { command: 'false' } });
out({ type: 'tool_result', status: 'error', result: { exitCode: 1 } });
// Split a multibyte character across writes to exercise the decoder.
const line = Buffer.from(JSON.stringify({ type: 'text', text: 'Hello 世界' }) + '\n');
process.stdout.write(line.subarray(0, line.length - 6));
await new Promise(r => setTimeout(r, 20));
process.stdout.write(line.subarray(line.length - 6));
out({ type: 'status', phase: 'step', step: 2, usage: { inputTokens: 50, outputTokens: 10, totalTokens: 60 } });

if (mode === 'no-final') {
  process.exit(0);
}
out({ type: 'final', sessionId: sid, text: 'Final answer', reason: { kind: 'stop' } });
if (mode === 'linger') {
  setInterval(() => {}, 1000);
}
