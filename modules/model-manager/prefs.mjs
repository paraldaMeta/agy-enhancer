// Preference validation and merge rules adapted from L245T/antigravity-plugin common/model-preferences.cjs
// (0BSD, Copyright (c) 2026 Antigravity Plugin contributors). The upstream Orchestrator-alias migration and
// seen-announcement tracking are dropped; a view flag, learned effort lists and the last seen catalog are added.
import { existsSync, lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { writeJsonAtomic } from '../../lib/atomic-fs.mjs';

export const SHORTCUT_RE = /^Ctrl\+Alt\+[A-Z]$/;
export const EFFORT_RE = /^[a-z][a-z0-9_-]{0,31}$/;
export const VIEWS = Object.freeze(['native', 'periodic']);
const MAX_BYTES = 200000;
const MAX_MODELS = 500;

export function validName(value) {
  return typeof value === 'string' && value === value.trim() && value.length > 0 && value.length <= 200 &&
    !/[\u0000-\u001f\u007f]/.test(value) && !['__proto__', 'constructor', 'prototype'].includes(value);
}

export function emptyPrefs() {
  return { version: 1, models: {}, order: [], view: 'native', efforts: {}, known: [] };
}

function nameList(list, what) {
  if (list === undefined) return [];
  if (!Array.isArray(list) || list.length > MAX_MODELS || !list.every(validName) || new Set(list).size !== list.length) {
    throw new Error(`Invalid ${what}.`);
  }
  return list.slice();
}

function effortList(list) {
  if (!Array.isArray(list) || list.length < 2 || list.length > 12) throw new Error('Invalid effort list.');
  const seen = new Set();
  return list.map(item => {
    const value = item?.value;
    const label = typeof item?.label === 'string' ? item.label.trim().slice(0, 40) : '';
    if (!EFFORT_RE.test(value || '') || seen.has(value) || !label) throw new Error('Invalid effort option.');
    seen.add(value);
    return { value, label };
  });
}

export function validate(data) {
  if (data?.version !== 1 || !data.models || typeof data.models !== 'object' || Array.isArray(data.models) ||
      Object.keys(data.models).length > MAX_MODELS) {
    throw new Error('Invalid model preferences.');
  }
  const models = {};
  const used = new Set();
  for (const [name, value] of Object.entries(data.models)) {
    if (!validName(name) || !value || typeof value !== 'object' || typeof value.favorite !== 'boolean' || typeof value.hidden !== 'boolean') {
      throw new Error('Invalid model preference.');
    }
    if (value.effort !== undefined && !EFFORT_RE.test(value.effort)) throw new Error('Invalid model effort.');
    if (value.shortcut !== undefined) {
      if (typeof value.shortcut !== 'string' || !SHORTCUT_RE.test(value.shortcut) || used.has(value.shortcut)) {
        throw new Error('Invalid or duplicate model shortcut.');
      }
      used.add(value.shortcut);
    }
    if (value.favorite || value.hidden || value.effort || value.shortcut) {
      models[name] = {
        favorite: value.favorite,
        hidden: value.hidden,
        ...(value.effort ? { effort: value.effort } : {}),
        ...(value.shortcut ? { shortcut: value.shortcut } : {})
      };
    }
  }
  const efforts = {};
  if (data.efforts !== undefined) {
    if (!data.efforts || typeof data.efforts !== 'object' || Array.isArray(data.efforts) || Object.keys(data.efforts).length > MAX_MODELS) {
      throw new Error('Invalid effort cache.');
    }
    for (const [key, list] of Object.entries(data.efforts)) {
      if (!validName(key)) throw new Error('Invalid effort cache key.');
      efforts[key] = effortList(list);
    }
  }
  const view = data.view === undefined ? 'native' : data.view;
  if (!VIEWS.includes(view)) throw new Error('Invalid view.');
  return {
    version: 1,
    models,
    order: nameList(data.order, 'model order'),
    view,
    efforts,
    known: nameList(data.known, 'model catalog')
  };
}

export function applyChange(current, { name, field, value } = {}) {
  const next = { ...current, models: { ...current.models }, efforts: { ...current.efforts } };
  if (field === 'order') {
    const order = nameList(value, 'model order');
    const visible = new Set(order);
    let index = 0;
    // Refill visible slots in order, keeping the positions of models absent from this menu.
    const merged = (next.order || []).map(n => (visible.has(n) ? order[index++] : n));
    next.order = order.length ? [...merged, ...order.slice(index)] : [];
  } else if (field === 'view') {
    if (!VIEWS.includes(value)) throw new Error('Invalid view.');
    next.view = value;
  } else if (field === 'known') {
    next.known = nameList(value, 'model catalog');
  } else if (field === 'efforts') {
    if (!validName(name)) throw new Error('Invalid effort cache key.');
    if (value === null) delete next.efforts[name];
    else next.efforts[name] = effortList(value);
  } else if (field === 'reset') {
    return { ...emptyPrefs(), known: next.known, efforts: next.efforts };
  } else {
    if (!validName(name) || !['favorite', 'hidden', 'effort', 'shortcut'].includes(field)) throw new Error('Invalid model change.');
    if ((field === 'favorite' || field === 'hidden') && typeof value !== 'boolean') throw new Error('Invalid model change.');
    const choice = { favorite: false, hidden: false, ...next.models[name] };
    if (field === 'effort') {
      if (value === null) delete choice.effort;
      else if (!EFFORT_RE.test(value || '')) throw new Error('Invalid model effort.');
      else choice.effort = value;
    } else if (field === 'shortcut') {
      if (value === null || value === '') delete choice.shortcut;
      else if (typeof value !== 'string' || !SHORTCUT_RE.test(value)) throw new Error('Invalid model shortcut.');
      else {
        // A chord moves to the model that claims it last.
        for (const [other, pref] of Object.entries(next.models)) {
          if (other !== name && pref.shortcut === value) {
            const { shortcut, ...rest } = pref;
            next.models[other] = rest;
          }
        }
        choice.shortcut = value;
      }
    } else {
      choice[field] = value;
    }
    next.models[name] = choice;
  }
  return validate(next);
}

export function createStore(dir) {
  const file = join(dir, 'models.json');
  let current = null;
  let chain = Promise.resolve();

  const read = () => {
    try {
      if (!existsSync(file)) return emptyPrefs();
      const st = lstatSync(file);
      if (!st.isFile() || st.isSymbolicLink() || st.size > MAX_BYTES) return emptyPrefs();
      return validate(JSON.parse(readFileSync(file, 'utf8')));
    } catch {
      return emptyPrefs();
    }
  };

  return {
    file,
    get() {
      if (!current) current = read();
      return current;
    },
    reload() {
      current = read();
      return current;
    },
    update(change) {
      const run = chain.then(() => {
        const next = applyChange(this.get(), change);
        const text = JSON.stringify(next, null, 2) + '\n';
        if (Buffer.byteLength(text) > MAX_BYTES) throw new Error('Model preferences file is too large.');
        writeJsonAtomic(file, next);
        current = next;
        return next;
      });
      chain = run.catch(() => {});
      return run;
    }
  };
}
