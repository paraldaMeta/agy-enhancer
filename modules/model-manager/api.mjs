import { readPowertoolsState } from '../../lib/powertools.mjs';
import { createStore, SHORTCUT_RE } from './prefs.mjs';

// Powertools hotkeys that could collide with a Ctrl+Alt+<letter> model chord.
export function normalizeChord(raw) {
  const parts = String(raw || '').split('+').map(s => s.trim().toLowerCase()).filter(Boolean);
  const mods = new Set(parts.slice(0, -1).map(p => (p === 'control' ? 'ctrl' : p === 'option' ? 'alt' : p)));
  const key = parts.at(-1) || '';
  if (mods.size !== 2 || !mods.has('ctrl') || !mods.has('alt') || !/^[a-z]$/.test(key)) return null;
  return `Ctrl+Alt+${key.toUpperCase()}`;
}

export function reservedChords(readState = readPowertoolsState) {
  let settings = {};
  try { const pt = readState(); if (pt.enabled !== false) settings = pt.settings || {}; } catch {}
  return Object.keys(settings).filter(k => /hotkey|shortcut/i.test(k)).map(k => normalizeChord(settings[k])).filter(c => c && SHORTCUT_RE.test(c));
}

export default function createApi(ctx, { readState = ctx.powertools || readPowertoolsState } = {}) {
  const store = createStore(ctx.dataDir);

  const update = async change => {
    const reserved = reservedChords(readState);
    if (change?.field === 'shortcut' && reserved.includes(change.value)) throw new Error('Shortcut is used by Powertools.');
    const prefs = await store.update(change);
    ctx.emit?.('prefs', prefs);
    return prefs;
  };

  return {
    onOptions() { return ctx.emit?.('reserved', reservedChords(readState)); },
    rpc: {
      async load() {
        return { prefs: store.reload(), reserved: reservedChords(readState) };
      },
      async update(payload) {
        return update(payload);
      }
    },
    routes: {
      'GET /prefs': async () => ({ prefs: store.reload(), reserved: reservedChords(readState) }),
      'POST /update': async ({ body }) => ({ prefs: await update(body) }),
      'POST /reset': async () => ({ prefs: await update({ field: 'reset' }) })
    }
  };
}
