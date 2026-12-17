// Nintendo DS ROM container: header, FAT and FNT parsing, plus in-place file patching.
// Everything here is pure byte-wrangling on a Uint8Array held in the browser's memory.

const LATIN1 = new TextDecoder('iso-8859-1');

/** Encode a JS string to Latin-1 bytes, the encoding this game's text uses. */
export function latin1Encode(str) {
  const out = new Uint8Array(str.length);
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c > 0xff) {
      throw new Error(`"${str[i]}" cannot be stored \u2014 the game only supports Latin-1 characters.`);
    }
    out[i] = c;
  }
  return out;
}

export function latin1Decode(bytes) {
  return LATIN1.decode(bytes);
}

/**
 * Parse a .nds image.
 * Returns { header, fat, files } where `files` maps a full path to its file id.
 */
export function parseRom(bytes) {
  if (bytes.length < 0x200) throw new Error('Too small to be a DS ROM.');
  const v = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

  const header = {
    title: LATIN1.decode(bytes.subarray(0, 12)).replace(/\0+$/, ''),
    gameCode: LATIN1.decode(bytes.subarray(0x0c, 0x10)),
    makerCode: LATIN1.decode(bytes.subarray(0x10, 0x12)),
    fntOff: v.getUint32(0x40, true),
    fntSize: v.getUint32(0x44, true),
    fatOff: v.getUint32(0x48, true),
    fatSize: v.getUint32(0x4c, true),
  };

  if (header.fatSize % 8 !== 0) throw new Error('FAT size is not a multiple of 8 \u2014 not a valid ROM.');
  if (header.fatOff + header.fatSize > bytes.length) throw new Error('FAT runs past the end of the file.');
  if (header.fntOff + header.fntSize > bytes.length) throw new Error('FNT runs past the end of the file.');

  const count = header.fatSize / 8;
  const fat = new Array(count);
  for (let i = 0; i < count; i++) {
    const p = header.fatOff + i * 8;
    fat[i] = { start: v.getUint32(p, true), end: v.getUint32(p + 4, true) };
  }

  const files = new Map();
  const seen = new Set();

  const readDir = (dirId, prefix) => {
    const idx = dirId & 0x0fff;
    if (seen.has(idx)) return;              // guard against malformed, looping tables
    seen.add(idx);
    const base = header.fntOff + idx * 8;
    if (base + 8 > bytes.length) return;
    let p = header.fntOff + v.getUint32(base, true);
    let fileId = v.getUint16(base + 4, true);

    for (;;) {
      if (p >= bytes.length) return;
      const t = bytes[p++];
      if (t === 0) return;                  // end of this directory
      const len = t & 0x7f;
      if (p + len > bytes.length) return;
      const name = LATIN1.decode(bytes.subarray(p, p + len));
      p += len;
      if (t < 0x80) {
        files.set(prefix + name, fileId++); // a file
      } else {
        if (p + 2 > bytes.length) return;   // a subdirectory
        const sub = v.getUint16(p, true);
        p += 2;
        readDir(sub, prefix + name + '/');
      }
    }
  };

  readDir(0, '');
  return { header, fat, files };
}

/** Read one file out of the ROM by path. */
export function readFile(bytes, rom, path) {
  const id = rom.files.get(path);
  if (id === undefined) throw new Error(`No such file in ROM: ${path}`);
  const { start, end } = rom.fat[id];
  return bytes.subarray(start, end);
}

/** Bytes this file occupies in the ROM \u2014 the hard ceiling for an in-place patch. */
export function fileCapacity(rom, path) {
  const id = rom.files.get(path);
  if (id === undefined) throw new Error(`No such file in ROM: ${path}`);
  const { start, end } = rom.fat[id];
  return end - start;
}

/**
 * Overwrite a file inside the ROM without moving anything.
 * The replacement must fit in the original slot; any leftover is zero-filled.
 * Because no offset changes, the FAT, FNT and every other file stay untouched.
 */
export function patchFileInPlace(bytes, rom, path, newData) {
  const id = rom.files.get(path);
  if (id === undefined) throw new Error(`No such file in ROM: ${path}`);
  const { start, end } = rom.fat[id];
  const capacity = end - start;
  if (newData.length > capacity) {
    throw new Error(`${path}: needs ${newData.length} bytes but the slot holds ${capacity}.`);
  }
  bytes.set(newData, start);
  bytes.fill(0, start + newData.length, end);
}
