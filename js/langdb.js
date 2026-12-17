// The game's string table format, as used by every *_Lang_DB.<LANG> file.
//
//   u32                      entry count
//   count x { u32 hash,      FNV-style key id, used by the scripts to look a string up
//             u32 offset }   byte offset into the blob below
//   blob                     null-terminated Latin-1 strings
//   zero padding             every language is padded to a common size, which gives us slack
//
// The hash is how the Lua scripts address a line, so it must be preserved exactly.
// Offsets are explicit, which means string lengths are free to change.

import { latin1Decode, latin1Encode } from './nds.js';

export function parseLangDb(data) {
  if (data.length < 4) throw new Error('Language file is truncated.');
  const v = new DataView(data.buffer, data.byteOffset, data.byteLength);
  const count = v.getUint32(0, true);
  const blobStart = 4 + count * 8;
  if (count === 0 || count > 100000 || blobStart > data.length) {
    throw new Error('Not a recognisable language table.');
  }

  const entries = [];
  let used = blobStart;
  for (let i = 0; i < count; i++) {
    const hash = v.getUint32(4 + i * 8, true);
    const offset = v.getUint32(8 + i * 8, true);
    const p = blobStart + offset;
    if (p >= data.length) throw new Error(`Entry ${i} points past the end of the file.`);
    let end = p;
    while (end < data.length && data[end] !== 0) end++;
    entries.push({ hash, text: latin1Decode(data.subarray(p, end)) });
    used = Math.max(used, end + 1);
  }

  return { count, blobStart, entries, used, capacity: data.length };
}

/**
 * Rebuild a language table. Strings are re-packed from scratch and offsets
 * recomputed, so edits may be any length as long as the total fits `totalSize`.
 */
export function buildLangDb(entries, totalSize) {
  const encoded = entries.map((e) => latin1Encode(e.text));
  const blobLen = encoded.reduce((n, b) => n + b.length + 1, 0);
  const needed = 4 + entries.length * 8 + blobLen;
  if (totalSize !== undefined && needed > totalSize) {
    throw new Error(`Text is ${needed - totalSize} byte(s) too long for this file.`);
  }

  const size = totalSize ?? needed;
  const out = new Uint8Array(size);
  const v = new DataView(out.buffer);
  v.setUint32(0, entries.length, true);

  const blobStart = 4 + entries.length * 8;
  let cursor = 0;
  for (let i = 0; i < entries.length; i++) {
    v.setUint32(4 + i * 8, entries[i].hash, true);
    v.setUint32(8 + i * 8, cursor, true);
    out.set(encoded[i], blobStart + cursor);
    cursor += encoded[i].length + 1; // the null terminator is already zero
  }
  return out;
}

/** Byte cost of a set of entries, for live budget display. */
export function measure(entries) {
  let blob = 0;
  for (const e of entries) {
    for (let i = 0; i < e.text.length; i++) {
      if (e.text.charCodeAt(i) > 0xff) return NaN; // unencodable
    }
    blob += e.text.length + 1;
  }
  return 4 + entries.length * 8 + blob;
}

export const LANGUAGES = {
  UK: 'English',
  SP: 'Spanish',
  FR: 'French',
  GE: 'German',
  IT: 'Italian',
  NL: 'Dutch',
  RE: 'Portuguese (RE)',
};
