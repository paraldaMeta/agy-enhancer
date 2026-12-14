import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import test from 'node:test';
import { JSDOM, ResourceLoader } from 'jsdom';
import { createPlusServer } from '../sidecars/plus/server.mjs';
import { fixture } from './helpers/installation.mjs';

test('plugin pane starts from installed HTML without ES module support', async t => {
  const f = fixture(t);
  f.deploy();
  const core = f.core();
  const side = await createPlusServer({ core, startCdp: false, token: 'test' });
  const ui = file => readFileSync(join(f.target, 'sidecars/plus/ui', file));
  class PluginResources extends ResourceLoader {
    async fetch(url) {
      const path = new URL(url).pathname;
      assert.ok(['/app.js', '/styles.css'].includes(path));
      return ui(path.slice(1));
    }
  }
  const calls = [];
  const dom = new JSDOM(ui('index.html'), {
    url: 'plugin://plus/?token=test', runScripts: 'dangerously', resources: new PluginResources(),
    beforeParse(window) {
      window.fetch = async (url, opts) => {
        calls.push(url);
        const req = Object.assign(Readable.from(opts.body ? [Buffer.from(opts.body)] : []), {
          url, method: opts.method || 'GET', headers: opts.headers
        });
        let result;
        await side.handler(req, { writeHead() {}, end(data) { result = data; } });
        return { json: () => JSON.parse(result) };
      };
    }
  });
  t.after(async () => { dom.window.close(); await side.close(); });
  await new Promise(resolve => dom.window.addEventListener('load', resolve, { once: true }));
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['/api/state']);
  const doc = dom.window.document;
  assert.ok(doc.querySelector('#doctor').textContent);
  assert.equal(doc.querySelectorAll('.card h3 input').length, core.modules.length);
  assert.equal(doc.querySelectorAll('.card h3 input:checked').length, 0);
  assert.equal(dom.window.token, undefined);
  const findings = doc.querySelector('#findings').textContent;
  doc.querySelector('#doctor').click();
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(calls, ['/api/state', '/api/doctor', '/api/state']);
  assert.equal(doc.querySelectorAll('.card h3 input:checked').length, 0);
  assert.equal(doc.querySelector('#findings').textContent, findings);
});
