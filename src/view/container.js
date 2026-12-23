// The game's numbers as files (*.bin): nothing to parse and nothing to copy, the browser looks straight into what it has read.
//
//   0   'CKB1'                 four letters
//   4   uint32                 version (1)
//   8   uint32                 length of the table of contents, in bytes; always a multiple of 4
//   12  JSON                   the table of contents: names, frame counts, the bounds numbers were rounded within, and `arrays`:
//                              { name: [type, where it starts, how many numbers, filter] }, filled up with blanks
//   …   numbers                each array begins on a multiple of 4 bytes, counted from here. Everything is little-endian
//
// Files are made by tools/cook/pack_bin.js. On the way to the browser they are squeezed (tools/build.js), and squeeze much better with
// each number written as the step from the one before and the high and low bytes apart: `filter` says how. That is undone once, when a
// file arrives (ui/vault.js). What is kept in the browser, and what the game sees, is the plain file.
//   filter: [how many numbers side by side, 1: steps | 0: as they are, widths in bits of the fields inside each number, for 'u32' only]
const TYPES = { i8: Int8Array, u8: Uint8Array, i16: Int16Array, u16: Uint16Array, i32: Int32Array, u32: Uint32Array, f32: Float32Array };
const MAGIC = 0x31424b43, VERSION = 1, HEAD = 12, up4 = (n) => (n + 3) & ~3;

// what is in a file: { meta, array(name) }. The arrays are views: they share the file's own memory
export function open(buffer) {
  const v = new DataView(buffer); if (buffer.byteLength < HEAD || v.getUint32(0, true) !== MAGIC) throw new Error('not one of the game\'s files');
  if (v.getUint32(4, true) !== VERSION) throw new Error('a file from another version of the game');
  const size = v.getUint32(8, true), start = HEAD + size, meta = JSON.parse(new TextDecoder().decode(new Uint8Array(buffer, HEAD, size)));
  return { meta, array(name) { const a = meta.arrays[name]; if (!a) throw new Error('no ' + name + ' in this file'); return new TYPES[a[0]](buffer, start + a[1], a[2]); } };
}

// a file of these: meta: anything small that JSON can hold; arrays: { name: typed array, or [typed array, filter] }
export function make(meta, arrays) {
  const list = {}, all = Object.entries(arrays).map(([name, a]) => { const [data, filter] = Array.isArray(a) ? a : [a], type = Object.keys(TYPES).find((k) => TYPES[k] === data.constructor); if (!type) throw new Error(name + ': what kind of numbers?'); return { name, data, type, filter }; });
  let size = 0; for (const a of all) { list[a.name] = [a.type, size, a.data.length].concat(a.filter ? [a.filter] : []); size += up4(a.data.byteLength); }
  const text = new TextEncoder().encode(JSON.stringify(Object.assign({}, meta, { arrays: list }))), room = up4(text.length), out = new Uint8Array(HEAD + room + size), v = new DataView(out.buffer);
  v.setUint32(0, MAGIC, true); v.setUint32(4, VERSION, true); v.setUint32(8, room, true); out.fill(32, HEAD, HEAD + room); out.set(text, HEAD);
  for (const a of all) out.set(new Uint8Array(a.data.buffer, a.data.byteOffset, a.data.byteLength), HEAD + room + list[a.name][1]);
  return out.buffer;
}

// ---- for the journey: the same file with its numbers put another way. filtered() makes it, restore() takes it back into the plain file,
// column by column, so that whoever calls it can stop for breath in between: it yields after each and returns the file at the end
function plan(meta, name) {
  const [type, , length, filter] = meta.arrays[name], T = TYPES[type], [side, steps, widths] = filter || [1, 0], fields = []; let at = 0, word = 0; for (const w of widths || []) { if (at + w > 32) { word++; at = 0; } fields.push([word, at, 2 ** w - 1]); at += w; }
  const cols = widths ? fields.length : side, rows = length / side, wide = widths ? 2 : T.BYTES_PER_ELEMENT; return { filter, side, steps, fields: widths && fields, cols, rows, n: cols * rows, wide, bytes: filter ? cols * rows * wide : length * T.BYTES_PER_ELEMENT };
}
// whole numbers, whatever the array is of (a fraction by its bits)
const whole = (a) => (a instanceof Float32Array ? new Int32Array(a.buffer, a.byteOffset, a.length) : a);
export function filtered(buffer) {
  const file = open(buffer), names = Object.keys(file.meta.arrays), start = HEAD + new DataView(buffer).getUint32(8, true), out = new Uint8Array(start + names.reduce((n, k) => n + plan(file.meta, k).bytes, 0)); out.set(new Uint8Array(buffer, 0, start)); let o = start;
  for (const name of names) {
    const a = file.array(name), p = plan(file.meta, name), v = whole(a), { side, steps, fields, rows, n, wide } = p; if (!p.filter) { out.set(new Uint8Array(a.buffer, a.byteOffset, a.byteLength), o); o += p.bytes; continue; }
    if (wide !== 2 && wide !== 4 || rows !== Math.floor(rows)) throw new Error(name + ': not a filter for this');
    for (let c = 0; c < p.cols; c++) { let last = 0; for (let r = 0; r < rows; r++) { const x = fields ? v[r * side + fields[c][0]] >>> fields[c][1] & fields[c][2] : v[r * side + c], d0 = steps ? x - last : x, d = wide === 4 ? d0 | 0 : d0 << 16 >> 16, z = (d << 1) ^ (d >> 31); last = x; for (let b = 0; b < wide; b++) out[o + b * n + c * rows + r] = z >>> (8 * b); } }
    o += p.bytes;
  }
  return out.buffer;
}
export function* restore(sent) {
  const start = HEAD + new DataView(sent).getUint32(8, true), meta = JSON.parse(new TextDecoder().decode(new Uint8Array(sent, HEAD, start - HEAD))), names = Object.keys(meta.arrays); let size = 0; for (const k of names) { const [t, at, n] = meta.arrays[k]; size = Math.max(size, at + up4(n * TYPES[t].BYTES_PER_ELEMENT)); }
  const out = new Uint8Array(start + size), u = new Uint8Array(sent); out.set(u.subarray(0, start)); const file = open(out.buffer); let o = start;
  for (const name of names) {
    const a = file.array(name), p = plan(meta, name), v = whole(a), { side, steps, fields, rows, n, wide } = p;
    if (!p.filter) { new Uint8Array(a.buffer, a.byteOffset, a.byteLength).set(u.subarray(o, o + p.bytes)); o += p.bytes; continue; }
    for (let c = 0; c < p.cols; c++) {
      let x = 0, i = o + c * rows, q = c;
      if (fields) { const [word, at, mask] = fields[c]; q = word; for (let r = 0; r < rows; r++, i++, q += side) { const z = u[i] | u[i + n] << 8, d = (z >>> 1) ^ -(z & 1); x = steps ? x + d : d; v[q] |= (x & mask) << at; } }
      else if (wide === 2) for (let r = 0; r < rows; r++, i++, q += side) { const z = u[i] | u[i + n] << 8, d = (z >>> 1) ^ -(z & 1); x = steps ? x + d : d; v[q] = x; }
      else for (let r = 0; r < rows; r++, i++, q += side) { const z = u[i] | u[i + n] << 8 | u[i + 2 * n] << 16 | u[i + 3 * n] << 24, d = (z >>> 1) ^ -(z & 1); x = steps ? (x + d) | 0 : d; v[q] = x; }
      yield name;
    }
    o += p.bytes;
  }
  return out.buffer;
}
