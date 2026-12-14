import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import test from 'node:test';
import { pluginRoot } from '../lib/paths.mjs';

const root = pluginRoot();
const SKIP = new Set(['node_modules', 'upstream', 'vendors', '.git', 'tests', 'docs']);

function walk(dir, out = []) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.(m?js|cjs|json|css|html)$/.test(name)) out.push(p);
  }
  return out;
}

const files = walk(root).map(p => ({ path: relative(root, p), text: readFileSync(p, 'utf8') }));
const code = files.filter(f => /\.(m?js|cjs)$/.test(f.path));

test('no unsafe DOM sinks or eval', () => {
  const bad = /\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\s*\(|\beval\s*\(|new\s+Function\s*\(|document\.write\s*\(/;
  for (const f of code) {
    if (f.path === 'page/runtime.js') continue;
    assert.ok(!bad.test(f.text), `${f.path} uses an unsafe sink`);
  }
});

test('never writes into Powertools or the client install', () => {
  const forbidden = [/plugins['"`,\s/\\]+agy-powertools['"`/\\](?!-mods)/, /app\.asar/, /language_server/];
  for (const f of code) {
    for (const re of forbidden) {
      if (!re.test(f.text)) continue;
      const writes = /(writeFile|rename|rmSync|unlink|copyFile|cpSync|mkdirSync)\s*\(/.test(f.text);
      assert.ok(!writes || f.path.startsWith('lib/powertools.mjs') || f.path.startsWith('lib/conflicts.mjs'), `${f.path} references ${re} and writes files`);
    }
  }
});

test('page code never overrides host CSS variables', () => {
  const hostVars = /(^|[;{\s])--(background|foreground|card|sidebar|border|primary|secondary|muted|accent|popover|ring|input|vscode-[a-z-]+|agy-[a-z-]+)\s*:/m;
  for (const f of files.filter(f => f.path.startsWith('modules/') && /page\.js$|\.css$/.test(f.path))) {
    assert.ok(!hostVars.test(f.text), `${f.path} sets a host CSS variable`);
  }
});

test('page code stays out of Powertools globals and DOM roots', () => {
  for (const f of files.filter(f => f.path.startsWith('modules/') && f.path.endsWith('page.js'))) {
    assert.ok(!/__agy(?!Ext)[A-Z]\w*\s*=/.test(f.text), `${f.path} assigns a Powertools global`);
    assert.ok(!/data-agy-powertools-root[^\]]*\]\s*\)?\s*\.(remove|append|replace)/.test(f.text), `${f.path} mutates Powertools roots`);
    assert.ok(!/addScriptToEvaluateOnNewDocument/.test(f.text), `${f.path} uses persistent injection`);
  }
});

test('no persistent CDP injection anywhere', () => {
  for (const f of code) assert.ok(!/addScriptToEvaluateOnNewDocument/.test(f.text), f.path);
});

test('CSS class names are prefixed', () => {
  for (const f of files.filter(f => f.path.startsWith('modules/') && f.path.endsWith('page.js'))) {
    const classes = [...f.text.matchAll(/class:\s*['"`]([^'"`$]+)['"`]/g)].flatMap(m => m[1].split(/\s+/)).filter(Boolean);
    for (const c of classes) assert.ok(c.startsWith('ptmod-plus-'), `${f.path} uses unprefixed class ${c}`);
  }
});
