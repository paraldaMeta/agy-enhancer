#!/usr/bin/env node
// agy CLI statusLine command. Adapted from wycocoyu/agy-context-dashboard cli/statusline.mjs
// (MIT, Copyright (c) 2026 AG Pulse contributors). Reads the official statusLine JSON on stdin;
// no network, transcript or file writes.
import { realpathSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { normalize } from './metrics.mjs';
import { render } from './render.mjs';

export const LANGUAGES = ['zh-CN', 'zh-TW', 'en'];
const MAX_INPUT = 4 * 1024 * 1024;
const FLAGS = ['--preview', '--details', '--json', '--help', '--no-color', '--hide-claude', '--show-model', '--no-quota'];
const HELP = `Agy Enhancer status line for the Antigravity CLI (agy).
Reads the official statusLine JSON from stdin. No network or transcript access.
  --preview           Render synthetic data
  --language ${LANGUAGES.join('|')}
                      Default: follow the Powertools language setting
  --width 1..500      Override terminal columns
  --details           Include capacity and current request token counts
  --hide-claude       Hide the Claude (3p) quota row
  --no-quota          Hide all quota rows
  --show-model        Show the active model on the top line
  --reset-time countdown|exact
  --no-color          Disable ANSI (also honors NO_COLOR and TERM=dumb)
  --json              Print only normalized metrics
  --help              Show this help
`;

export function parseArgs(args) {
  const result = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (FLAGS.includes(arg)) result[arg.slice(2)] = true;
    else if (arg === '--language') {
      const value = args[++i];
      if (!LANGUAGES.includes(value)) throw new Error('Invalid option');
      result.language = value;
    } else if (arg === '--reset-time') {
      const value = args[++i];
      if (value !== 'countdown' && value !== 'exact') throw new Error('Invalid option');
      result.resetTime = value;
    } else if (arg === '--width') {
      const value = Number(args[++i]);
      if (!Number.isInteger(value) || value < 1 || value > 500) throw new Error('Invalid option');
      result.width = value;
    } else throw new Error('Invalid option');
  }
  return result;
}

export function previewPayload() {
  return {
    version: '1.5.9',
    model: { id: 'gemini-4-hydrogen-xhigh', display_name: 'Gemini 4 Hydrogen (XHigh)', effort: 'xhigh' },
    agent_state: 'working',
    terminal_width: 100,
    context_window: {
      used_percentage: 44.2,
      context_window_size: 1048576,
      current_usage: { input_tokens: 190, output_tokens: 346, cache_read_input_tokens: 17244, cache_creation_input_tokens: 0 }
    },
    quota: {
      'gemini-5h': { remaining_fraction: 0.72, reset_in_seconds: 8100 },
      'gemini-weekly': { remaining_fraction: 0.9378, reset_in_seconds: 560580 },
      '3p-5h': { remaining_fraction: 0.85, reset_in_seconds: 10800 },
      '3p-weekly': { remaining_fraction: 0.64, reset_in_seconds: 345600 }
    }
  };
}

async function hostLanguage() {
  try {
    const { readPowertoolsState, resolveLanguage } = await import('../../lib/powertools.mjs');
    return resolveLanguage(readPowertoolsState());
  } catch {
    return 'en';
  }
}

async function readStdin() {
  let size = 0;
  const chunks = [];
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > MAX_INPUT) throw new Error('Oversized input');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, ''));
}

export function renderStatus(payload, opts = {}, env = process.env) {
  const metrics = normalize(payload);
  if (opts.json) return JSON.stringify(metrics);
  return render(metrics, {
    language: opts.language || 'en',
    width: opts.width || metrics.width,
    details: opts.details,
    hideClaude: Boolean(opts['hide-claude']),
    showModel: Boolean(opts['show-model']),
    showQuota: !opts['no-quota'],
    resetTime: opts.resetTime,
    lightBackground: /(?:^|;)(?:7|15)$/.test(env.COLORFGBG || ''),
    color: !opts['no-color'] && !Object.hasOwn(env, 'NO_COLOR') && env.TERM !== 'dumb'
  });
}

async function main() {
  try {
    const opts = parseArgs(process.argv.slice(2));
    if (opts.help) return process.stdout.write(HELP);
    const payload = opts.preview ? previewPayload() : await readStdin();
    opts.language ||= await hostLanguage();
    process.stdout.write(renderStatus(payload, opts) + '\n');
  } catch {
    // Never echo raw payload or exception text into the terminal.
    process.stdout.write('Agy Enhancer: --\n');
    process.exitCode = 1;
  }
}

const isMain = (() => {
  try { return Boolean(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href; } catch { return false; }
})();
if (isMain) await main();
