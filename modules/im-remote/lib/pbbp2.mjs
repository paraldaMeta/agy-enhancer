// Ported from hongyanmo/agy-beautify sidecars/beautify_hub/im_bridge.mjs (pbbp2 codec, fragment assembler, dedup)
// MIT License, Copyright (c) 2026 Kaora (hongyanmo)

export function encodeVarint(val) {
  let n = typeof val === 'bigint' ? val : BigInt(Math.trunc(Number(val) || 0));
  if (n < 0n) n = BigInt.asUintN(64, n);
  const bytes = [];
  do {
    let b = Number(n & 0x7fn);
    n >>= 7n;
    if (n > 0n) b |= 0x80;
    bytes.push(b);
  } while (n > 0n);
  return Buffer.from(bytes);
}

export function decodeVarint(buf, offset = 0) {
  let result = 0n;
  let shift = 0n;
  let pos = offset;
  while (pos < buf.length) {
    const b = buf[pos++];
    result |= BigInt(b & 0x7f) << shift;
    if ((b & 0x80) === 0) return { value: result, next: pos };
    shift += 7n;
    if (shift > 70n) throw new Error('Malformed varint');
  }
  throw new Error('Unexpected EOF reading varint');
}

function writeFieldBytes(tagByte, payloadBuf) {
  return Buffer.concat([encodeVarint(tagByte), encodeVarint(payloadBuf.length), payloadBuf]);
}

function writeFieldString(tagByte, str) {
  const b = Buffer.from(String(str ?? ''), 'utf8');
  return writeFieldBytes(tagByte, b);
}

export function encodePbbp2Header(header) {
  const parts = [];
  parts.push(writeFieldString(10, header?.key ?? ''));   // field 1, wireType 2
  parts.push(writeFieldString(18, header?.value ?? '')); // field 2, wireType 2
  return Buffer.concat(parts);
}

export function decodePbbp2Header(buf) {
  let key = '';
  let value = '';
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = decodeVarint(buf, pos);
    pos = tagRes.next;
    const tag = Number(tagRes.value);
    const fieldNo = tag >>> 3;
    const wireType = tag & 7;
    if (wireType === 2) {
      const lenRes = decodeVarint(buf, pos);
      pos = lenRes.next;
      const len = Number(lenRes.value);
      const slice = buf.subarray(pos, pos + len);
      pos += len;
      if (fieldNo === 1) key = slice.toString('utf8');
      else if (fieldNo === 2) value = slice.toString('utf8');
    } else if (wireType === 0) {
      pos = decodeVarint(buf, pos).next;
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return { key, value };
}

export function encodePbbp2Frame(frame) {
  const parts = [];
  // Required fields in pbbp2.Frame (always emitted just like official SDK)
  parts.push(Buffer.from([8]), encodeVarint(frame.SeqID ?? 0n));    // field 1, uint64
  parts.push(Buffer.from([16]), encodeVarint(frame.LogID ?? 0n));   // field 2, uint64
  parts.push(Buffer.from([24]), encodeVarint(frame.service ?? 0));  // field 3, int32
  parts.push(Buffer.from([32]), encodeVarint(frame.method ?? 0));   // field 4, int32
  if (Array.isArray(frame.headers)) {
    for (const h of frame.headers) {
      parts.push(writeFieldBytes(42, encodePbbp2Header(h)));        // field 5, repeated Header
    }
  }
  if (frame.payloadEncoding !== undefined && frame.payloadEncoding !== null) {
    parts.push(writeFieldString(50, frame.payloadEncoding));        // field 6, string
  }
  if (frame.payloadType !== undefined && frame.payloadType !== null) {
    parts.push(writeFieldString(58, frame.payloadType));            // field 7, string
  }
  if (frame.payload !== undefined && frame.payload !== null) {
    const pBuf = Buffer.isBuffer(frame.payload)
      ? frame.payload
      : (frame.payload instanceof Uint8Array ? Buffer.from(frame.payload) : Buffer.from(String(frame.payload), 'utf8'));
    parts.push(writeFieldBytes(66, pBuf));                          // field 8, bytes
  }
  if (frame.LogIDNew !== undefined && frame.LogIDNew !== null) {
    parts.push(writeFieldString(74, frame.LogIDNew));               // field 9, string
  }
  return Buffer.concat(parts);
}

export function decodePbbp2Frame(raw) {
  const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
  const frame = {
    SeqID: 0n,
    LogID: 0n,
    service: 0,
    method: 0,
    headers: [],
    payloadEncoding: undefined,
    payloadType: undefined,
    payload: undefined,
    LogIDNew: undefined,
  };
  let pos = 0;
  while (pos < buf.length) {
    const tagRes = decodeVarint(buf, pos);
    pos = tagRes.next;
    const tag = Number(tagRes.value);
    const fieldNo = tag >>> 3;
    const wireType = tag & 7;
    if (wireType === 0) {
      const vRes = decodeVarint(buf, pos);
      pos = vRes.next;
      if (fieldNo === 1) frame.SeqID = vRes.value;
      else if (fieldNo === 2) frame.LogID = vRes.value;
      else if (fieldNo === 3) frame.service = Number(BigInt.asIntN(32, vRes.value));
      else if (fieldNo === 4) frame.method = Number(BigInt.asIntN(32, vRes.value));
    } else if (wireType === 2) {
      const lenRes = decodeVarint(buf, pos);
      pos = lenRes.next;
      const len = Number(lenRes.value);
      const slice = buf.subarray(pos, pos + len);
      pos += len;
      if (fieldNo === 5) frame.headers.push(decodePbbp2Header(slice));
      else if (fieldNo === 6) frame.payloadEncoding = slice.toString('utf8');
      else if (fieldNo === 7) frame.payloadType = slice.toString('utf8');
      else if (fieldNo === 8) frame.payload = Buffer.from(slice);
      else if (fieldNo === 9) frame.LogIDNew = slice.toString('utf8');
    } else if (wireType === 1) {
      pos += 8;
    } else if (wireType === 5) {
      pos += 4;
    } else {
      break;
    }
  }
  return frame;
}

// ----------------------------------------------------------------------------
// 2. Fragment Assembler & Message Deduplicator Helpers
// ----------------------------------------------------------------------------

export class FeishuFragmentAssembler {
  constructor(ttlMs = 60_000) {
    this.ttlMs = ttlMs;
    this.buckets = new Map();
  }

  merge({ messageId, sum, seq, data }) {
    const total = Number(sum) || 1;
    const idx = Number(seq) || 0;
    const buf = Buffer.isBuffer(data) ? data : Buffer.from(data || '');
    if (total <= 1 || !messageId) return buf;
    this.prune();
    let entry = this.buckets.get(messageId);
    if (!entry) {
      entry = { parts: new Array(total).fill(null), received: 0, at: Date.now() };
      this.buckets.set(messageId, entry);
    }
    if (idx >= 0 && idx < total && entry.parts[idx] === null) {
      entry.parts[idx] = buf;
      entry.received++;
      entry.at = Date.now();
    }
    if (entry.received >= total) {
      this.buckets.delete(messageId);
      return Buffer.concat(entry.parts.filter(Boolean));
    }
    return null;
  }

  prune() {
    const now = Date.now();
    for (const [k, v] of this.buckets) {
      if (now - v.at > this.ttlMs) this.buckets.delete(k);
    }
  }
}

export function createDedupSet(maxSize = 600) {
  const seen = new Set();
  return {
    hasOrAdd(key) {
      if (!key) return false;
      if (seen.has(key)) return true;
      seen.add(key);
      if (seen.size > maxSize) {
        const first = seen.values().next().value;
        if (first !== undefined) seen.delete(first);
      }
      return false;
    },
  };
}
