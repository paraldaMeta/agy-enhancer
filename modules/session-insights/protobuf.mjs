// Minimal schema-less protobuf reader for the generator metadata blobs stored in
// conversations/<id>.db (table gen_metadata). Field numbers were inferred by
// cross-checking decoded token counts against transcript.jsonl:
//   GeneratorMetadata: 1 chatModel, 2 stepIndices (packed varint)
//   chatModel: 4 usage, 11 timeToFirstToken (Duration), 12 streamingDuration (Duration),
//              19 model id, 21 model display name
//   usage: 2 inputTokens (uncached), 3 outputTokens, 4 cacheWriteTokens, 5 cacheReadTokens,
//          7 messageId, 9 thinkingOutputTokens, 10 responseOutputTokens, 11 responseId
// Anything that does not parse cleanly is ignored.

function varint(buf, pos) {
  let value = 0;
  let scale = 1;
  for (let i = 0; i < 10; i++) {
    if (pos >= buf.length) throw new RangeError('truncated varint');
    const byte = buf[pos++];
    value += (byte & 0x7f) * scale;
    if (!(byte & 0x80)) return [value, pos];
    scale *= 128;
  }
  throw new RangeError('varint too long');
}

export function readFields(buf) {
  const fields = new Map();
  let pos = 0;
  while (pos < buf.length) {
    let key;
    [key, pos] = varint(buf, pos);
    const field = Math.floor(key / 8);
    const wire = key % 8;
    if (field < 1) throw new RangeError('bad field');
    let value;
    if (wire === 0) [value, pos] = varint(buf, pos);
    else if (wire === 1) { value = buf.subarray(pos, pos + 8); pos += 8; }
    else if (wire === 5) { value = buf.subarray(pos, pos + 4); pos += 4; }
    else if (wire === 2) {
      let len;
      [len, pos] = varint(buf, pos);
      if (pos + len > buf.length) throw new RangeError('truncated bytes');
      value = buf.subarray(pos, pos + len);
      pos += len;
    } else throw new RangeError(`unsupported wire type ${wire}`);
    if (pos > buf.length) throw new RangeError('truncated field');
    if (!fields.has(field)) fields.set(field, []);
    fields.get(field).push({ wire, value });
  }
  return fields;
}

const first = (fields, n, wire) => fields?.get(n)?.find(f => f.wire === wire)?.value;
const sub = (fields, n) => {
  const bytes = first(fields, n, 2);
  if (!bytes) return null;
  try { return readFields(bytes); } catch { return null; }
};
const int = (fields, n) => {
  const v = first(fields, n, 0);
  return Number.isSafeInteger(v) ? v : null;
};
const str = (fields, n, max = 160) => {
  const bytes = first(fields, n, 2);
  if (!bytes || bytes.length > max * 4) return null;
  const text = bytes.toString('utf8');
  return /^[\x20-\x7e\u00a0-\uffff]+$/.test(text) && !text.includes('\ufffd') ? text.slice(0, max) : null;
};
const duration = (fields, n) => {
  const d = sub(fields, n);
  if (!d) return null;
  const seconds = int(d, 1) ?? 0;
  const nanos = int(d, 2) ?? 0;
  const total = seconds + nanos / 1e9;
  return Number.isFinite(total) && total >= 0 && total <= 86400 ? Math.round(total * 1000) / 1000 : null;
};

function packedInts(fields, n) {
  const out = [];
  for (const f of fields.get(n) || []) {
    if (f.wire === 0) out.push(f.value);
    else if (f.wire === 2) {
      let pos = 0;
      try {
        while (pos < f.value.length) {
          let v;
          [v, pos] = varint(f.value, pos);
          out.push(v);
        }
      } catch { return []; }
    }
  }
  return out.filter(v => Number.isSafeInteger(v) && v >= 0);
}

export function decodeGeneratorMetadata(buf) {
  let top;
  try { top = readFields(buf); } catch { return null; }
  const chat = sub(top, 1);
  const usage = chat && sub(chat, 4);
  if (!usage) return null;
  const row = {
    stepIndices: packedInts(top, 2).slice(0, 256),
    model: str(chat, 19),
    modelDisplay: str(chat, 21),
    uncached: int(usage, 2),
    output: int(usage, 3),
    cacheWrite: int(usage, 4),
    cacheRead: int(usage, 5),
    thinkingOutput: int(usage, 9),
    responseOutput: int(usage, 10),
    responseId: str(usage, 11) || str(usage, 7),
    ttft: duration(chat, 11),
    duration: duration(chat, 12)
  };
  if ([row.uncached, row.output, row.cacheRead, row.cacheWrite].every(v => !v)) return null;
  return row;
}
