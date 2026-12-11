// Adapted from imhanjie/agy-theme-pure prompt-store.mjs (MIT, Copyright (c) 2026 imhanjie).
import { randomUUID } from 'node:crypto';
import { mkdir, open, readFile, rename, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

export const MAX_PROMPTS = 500;
export const MAX_TEXT = 20_000;
const MAX_BYTES = 12_000_000;

function validItems(items) {
  if (!Array.isArray(items) || items.length > MAX_PROMPTS || !items.every(item => typeof item?.id === 'string' && typeof item.text === 'string')) {
    throw new Error('Invalid prompt library');
  }
  return items.map(({ id, text }) => ({ id, text }));
}

function validText(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Empty prompt');
  if (text.length > MAX_TEXT) throw new Error(`Prompt is longer than ${MAX_TEXT} characters`);
  return text;
}

// The page and the MCP server run in different processes, so every write re-reads the file
// and edits are rejected when the stored text no longer matches what the caller saw.
export function createPromptStore(dir) {
  const file = join(dir, 'prompts.json');
  let pending = Promise.resolve();

  async function read() {
    try {
      const info = await stat(file);
      if (info.size > MAX_BYTES) throw new Error('Prompt library is too large');
      return validItems(JSON.parse(await readFile(file, 'utf8')));
    } catch (err) {
      if (err.code === 'ENOENT') return [];
      throw err;
    }
  }

  async function write(items) {
    await mkdir(dir, { recursive: true });
    const tmp = join(dir, `.prompts-${process.pid}-${Date.now()}.tmp`);
    try {
      const fh = await open(tmp, 'w', 0o600);
      try {
        await fh.writeFile(JSON.stringify(items, null, 2) + '\n');
        await fh.sync();
      } finally {
        await fh.close();
      }
      await rename(tmp, file);
    } catch (err) {
      await rm(tmp, { force: true }).catch(() => {});
      throw err;
    }
    return items;
  }

  async function apply({ action, id, previous, text } = {}) {
    const items = await read();
    if (action === 'list') return items;
    if (action === 'add') {
      if (items.length >= MAX_PROMPTS) throw new Error('Prompt library is full');
      items.push({ id: randomUUID(), text: validText(text) });
      return write(items);
    }
    const index = items.findIndex(item => item.id === id);
    if (index < 0 || (previous !== undefined && items[index].text !== previous)) throw new Error('Prompt changed');
    if (action === 'edit') items[index].text = validText(text);
    else if (action === 'delete') items.splice(index, 1);
    else throw new Error('Unknown prompt action');
    return write(items);
  }

  return {
    file,
    request(req) {
      const run = pending.then(() => apply(req));
      pending = run.catch(() => {});
      return run;
    }
  };
}
