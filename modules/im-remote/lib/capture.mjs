// Desktop and whole-conversation screenshots over CDP.
// Adapted from hongyanmo/agy-beautify sidecars/beautify_hub/injector.mjs (captureRemoteScreenshot)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)

export async function captureViewport(client) {
  const res = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 76 });
  return res?.data ? { ok: true, buffer: Buffer.from(res.data, 'base64'), tiles: 1, truncatedTop: false } : { ok: false, error: 'empty screenshot' };
}

export function planStops(layout, maxTiles = 10) {
  const cap = Math.max(2, Math.min(12, Number(maxTiles) || 10));
  const stepH = Math.max(160, layout.h - 24);
  const maxScrollTop = Math.max(0, layout.scrollHeight - layout.clientHeight);
  const floor = Math.min(maxScrollTop, Number(layout.minTop) || 0);
  const startTop = layout.scrollHeight > stepH * cap ? Math.max(floor, layout.scrollHeight - stepH * cap) : floor;
  const stops = [];
  for (let pos = startTop; pos < maxScrollTop; pos += stepH) {
    stops.push(Math.round(pos));
    if (stops.length >= cap - 1) break;
  }
  if (!stops.length || stops[stops.length - 1] !== maxScrollTop) stops.push(maxScrollTop);
  return { stops, truncatedTop: startTop > floor };
}

// The conversation column is scrolled tile by tile, captured with a clip that excludes side rails and the composer,
// then stitched on a detached canvas in the page. The original scroll position is always restored.
export async function captureConversation({ client, pageAction, maxTiles = 10 }) {
  const layout = await pageAction('shotLayout', {}, 6000);
  const clip = layout ? { x: layout.x, y: layout.y, width: layout.w, height: layout.h, scale: 1 } : null;
  if (!layout || layout.scrollHeight <= layout.clientHeight + 40) {
    const res = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 82, ...(clip ? { clip } : {}) });
    return res?.data ? { ok: true, buffer: Buffer.from(res.data, 'base64'), tiles: 1, truncatedTop: false } : { ok: false, error: 'empty screenshot' };
  }
  const { stops, truncatedTop } = planStops(layout, maxTiles);
  const tiles = [];
  try {
    await pageAction('shotBegin', {}, 4000);
    for (const top of stops) {
      const actual = await pageAction('shotScroll', { top }, 5000);
      const resolved = Number.isFinite(actual) && actual >= 0 ? actual : top;
      if (tiles.length && Math.abs(resolved - tiles[tiles.length - 1].top) < 16) continue;
      const shot = await client.send('Page.captureScreenshot', { format: 'jpeg', quality: 80, clip });
      if (shot?.data) tiles.push({ top: resolved, b64: shot.data });
    }
  } finally {
    await pageAction('shotEnd', { top: layout.origScrollTop }, 4000).catch(() => {});
  }
  if (!tiles.length) return { ok: false, error: 'no tiles captured' };
  if (tiles.length === 1) return { ok: true, buffer: Buffer.from(tiles[0].b64, 'base64'), tiles: 1, truncatedTop };
  const stitched = await pageAction('stitch', { tiles, w: layout.w, h: layout.h }, 20_000).catch(() => null);
  if (stitched?.b64) return { ok: true, buffer: Buffer.from(stitched.b64, 'base64'), tiles: tiles.length, truncatedTop };
  const last = tiles[tiles.length - 1];
  return { ok: true, buffer: Buffer.from(last.b64, 'base64'), tiles: 1, truncatedTop: true };
}
