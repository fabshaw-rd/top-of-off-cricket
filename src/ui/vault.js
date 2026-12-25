// The game's data: player models, movement, pictures, voices. On the web each is a file of its own beside the page, fetched
// once and then kept in this browser (IndexedDB) under a fingerprint of what is in it. The next visit, or a new version of the
// game, only fetches what has changed. In the single-file build the same data lies inside the page and nothing is fetched.
//   #asset-list: { id: [file, bytes, fingerprint, stage, bytes once let out, their sum] }
//   stage 1: needed before the game starts; 2: pictures, close behind; 3: when asked for; 4: the same, and never before, even if it is kept (the grounds).   The last two only for a squeezed file
// The web host sends files as they are, so numbers and code are squeezed when the page is built (tools/build.js) and let out here, once:
// what is kept is the plain file, which the next visit reads and uses as it lies. Numbers come as containers (view/container.js):
// no text to go through and nothing to copy.
import { open as openContainer, restore } from '../view/container.js';

const el = document.getElementById('asset-list'); let LIST = {};
try { LIST = el ? JSON.parse(el.textContent) : {}; } catch (e) { LIST = {}; }
const jobs = new Map(), done = new Map(), stats = { kept: 0, fetched: 0, bytes: 0, writes: 0, waiting: 0 }; let onStep = null;

// ---- this browser's own store. Any of it may be refused (private windows, a full disk, some apps): then everything is simply fetched
const later = (ms, v) => new Promise((ok) => setTimeout(() => ok(v), ms));
const shop = new Promise((ok) => {
  try {
    const r = indexedDB.open('topofoff-files', 1);
    r.onupgradeneeded = () => { r.result.createObjectStore('files'); };
    r.onsuccess = () => { const d = r.result; d.onversionchange = () => d.close(); ok(d); }; r.onerror = r.onblocked = () => ok(null);
  } catch (e) { ok(null); }
  setTimeout(() => ok(null), 2000);
});
const ask = (mode, fn) => shop.then((d) => d && new Promise((ok) => { try { const t = d.transaction('files', mode), r = fn(t.objectStore('files')); t.oncomplete = () => ok(r ? r.result : true); t.onerror = t.onabort = () => ok(null); if (t.commit && mode === 'readwrite') t.commit(); } catch (e) { ok(null); } })).catch(() => null);
const known = Promise.race([ask('readonly', (s) => s.getAllKeys()), later(4000, null)]).then((k) => new Set(k || []));      // looked up once, so that what was never kept is fetched without waiting
const kept = (key) => known.then((k) => k.has(key) ? Promise.race([ask('readonly', (s) => s.get(key)), later(20000, null)]) : null);      // (it has answered once, so be patient: a slow machine may be busy drawing)
// Writing: one lot at a time, each with all that has arrived meanwhile. A write waits for the page to draw a few frames, so
// a write for every file would take long on a slow machine, and somebody who leaves early would have kept only half.
const queue = []; let writing = false;
function keep(key, buf) { queue.push([key, buf]); stats.waiting++; if (!writing) write(); }
async function write() {
  writing = true; await later(300);
  while (queue.length) { const lot = queue.splice(0); stats.writes++; const put = (some) => ask('readwrite', (s) => { for (const [k, b] of some) try { s.put(b, k); } catch (e) { /* not this one */ } }); if (!await put(lot) && lot.length > 1) for (const one of lot) await put([one]); stats.waiting -= lot.length; }     // (too much for the space there is: then as many as fit)
  writing = false;
}
// what an older version of the game left behind
function sweep() { const mine = new Set(Object.values(LIST).map((a) => a[2])); return ask('readonly', (s) => s.getAllKeys()).then((keys) => { const old = (keys || []).filter((k) => !mine.has(k)); return old.length ? ask('readwrite', (s) => { old.forEach((k) => s.delete(k)); }) : null; }); }

async function fetched(a, step) {
  for (let go = 0; ; go++) {
    try {
      const r = await fetch(a[0], a[3] === 1 ? {} : { priority: 'low' }); if (!r.ok) throw new Error(a[0] + ': ' + r.status);
      let buf;
      if (a[3] === 1 && r.body && r.body.getReader) {                       // piece by piece, for the bar
        const rd = r.body.getReader(), out = new Uint8Array(a[1]); let n = 0;
        for (;;) { const { done: end, value } = await rd.read(); if (end) break; if (n + value.length > a[1]) throw new Error(a[0] + ': too long'); out.set(value, n); n += value.length; step(n); }
        if (n !== a[1]) throw new Error(a[0] + ': cut short'); buf = out.buffer;
      } else { buf = await r.arrayBuffer(); if (buf.byteLength !== a[1]) throw new Error(a[0] + ': wrong length'); }
      return buf;
    } catch (e) { if (go >= 2) throw e; step(0); await later(500 + 1200 * go); }
  }
}
// letting a squeezed file out: by the browser itself, or, in an old one, by hand
//   0 'CKZ1'   4 uint32 its length let out   8 uint32 1: its numbers were put another way to squeeze better (container.js)   12 deflate
// (some hosts will only pass on text: then the same bytes come as one string of base64)
async function release(buf) {
  if (new Uint8Array(buf, 0, 1)[0] === 34) buf = unbase(JSON.parse(new TextDecoder().decode(buf))).buffer;
  const v = new DataView(buf), u = new Uint8Array(buf, 12), size = v.getUint32(4, true); let out = null; if (v.getUint32(0, true) !== 0x315a4b43) throw new Error('not a file of the game');
  if (typeof DecompressionStream !== 'undefined') try { out = await new Response(new Blob([u]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer(); } catch (e) { out = null; /* by hand, then */ }
  if (!out) out = inflate(u, size).buffer; if (out.byteLength !== size) throw new Error('a file is damaged');
  if (v.getUint32(8, true)) for (let it = restore(out), t = performance.now(); ;) { const r = it.next(); if (r.done) { out = r.value; break; } if (performance.now() - t > 8) { await later(0); t = performance.now(); } }        // (a breath now and then: the page may be drawing)
  return out;
}
// is this what was kept? (every 61st number of it, which finds a file that has gone bad or was only half written)
function sumOf(buf) { const v = new Uint32Array(buf, 0, buf.byteLength >> 2); let h = buf.byteLength; for (let i = 0; i < v.length; i += 61) h = Math.imul(h ^ v[i], 16777619); return h >>> 0; }
const sound = (buf, a) => buf.byteLength === (a[4] || a[1]) && (!a[4] || sumOf(buf) === a[5]);
function inflate(u, size) {
  const out = new Uint8Array(size); let at = 0, bit = 0, n = 0;
  const get = (k) => { let v = 0; for (let i = 0; i < k; i++, bit++) v |= (u[bit >> 3] >> (bit & 7) & 1) << i; return v; };
  const book = (len) => { const count = new Uint16Array(16), next = new Uint16Array(16), sym = new Uint16Array(len.length); for (const l of len) if (l) count[l]++; let o = 0; for (let l = 1; l < 16; l++) { next[l] = o; o += count[l]; } len.forEach((l, i) => { if (l) sym[next[l]++] = i; }); return { count, sym }; };
  const read = (b) => { let code = 0, first = 0, i = 0; for (let l = 1; l < 16; l++) { code |= u[bit >> 3] >> (bit & 7) & 1; bit++; const c = b.count[l]; if (code - c < first) return b.sym[i + code - first]; i += c; first = (first + c) << 1; code <<= 1; } throw new Error('a file is damaged'); };
  const L0 = [3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 15, 17, 19, 23, 27, 31, 35, 43, 51, 59, 67, 83, 99, 115, 131, 163, 195, 227, 258], L1 = [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 5, 5, 5, 5, 0], D0 = [1, 2, 3, 4, 5, 7, 9, 13, 17, 25, 33, 49, 65, 97, 129, 193, 257, 385, 513, 769, 1025, 1537, 2049, 3073, 4097, 6145, 8193, 12289, 16385, 24577], D1 = D0.map((d, i) => i < 4 ? 0 : (i >> 1) - 1);
  for (let last = 0; !last;) {
    last = get(1); const kind = get(2); let lit, dist;
    if (kind === 0) { bit = (bit + 7) & ~7; let p = bit >> 3; n = u[p] | u[p + 1] << 8; p += 4; out.set(u.subarray(p, p + n), at); at += n; bit = (p + n) * 8; continue; }
    if (kind === 1) { const l = []; for (let i = 0; i < 288; i++) l.push(i < 144 ? 8 : i < 256 ? 9 : i < 280 ? 7 : 8); lit = book(l); dist = book(new Array(30).fill(5)); } else {
      const nl = get(5) + 257, nd = get(5) + 1, nc = get(4) + 4, c = new Array(19).fill(0); for (let i = 0; i < nc; i++) c[[16, 17, 18, 0, 8, 7, 9, 6, 10, 5, 11, 4, 12, 3, 13, 2, 14, 1, 15][i]] = get(3);
      const b = book(c), l = []; while (l.length < nl + nd) { const s = read(b); if (s < 16) l.push(s); else { const v = s === 16 ? l[l.length - 1] : 0; let r = s === 16 ? 3 + get(2) : s === 17 ? 3 + get(3) : 11 + get(7); while (r--) l.push(v); } } lit = book(l.slice(0, nl)); dist = book(l.slice(nl));
    }
    for (;;) { const s = read(lit); if (s < 256) out[at++] = s; else if (s === 256) break; else { const len = L0[s - 257] + get(L1[s - 257]), d = read(dist), back = D0[d] + get(D1[d]); for (let i = 0; i < len; i++, at++) out[at] = out[at - back]; } }
  }
  return out;
}
// (in the single-file build the grounds lie in the page as they are sent on the web, or it would be twice the size)
const tucked = (id) => { const e = document.getElementById(id); return !!e && 'z' in e.dataset; };
function letOut(id) { const st = { id, size: 0, n: 0, stage: 4 }, p = release(unbase(inline(id)).buffer).then((b) => { st.buf = b; return b; }); done.set(id, st); jobs.set(id, p); p.catch(() => { jobs.delete(id); }); return p; }
// one file, from here if it was kept, else from the web
function load(id) {
  if (jobs.has(id)) return jobs.get(id);
  const a = LIST[id]; if (!a) return tucked(id) ? letOut(id) : Promise.resolve(null);
  const st = { id, size: a[1], n: 0, stage: a[3] }; done.set(id, st); const step = (n) => { st.n = n; if (onStep) onStep(); };
  const p = (async () => {
    let out = await kept(a[2]); if (out && sound(out, a)) stats.kept++; else out = null;
    if (!out) { const buf = await fetched(a, step); stats.fetched++; stats.bytes += a[1]; out = a[4] ? await release(buf) : buf; if (!sound(out, a)) throw new Error(a[0] + ': damaged'); keep(a[2], out); }
    step(a[1]); st.buf = out; return out;
  })();
  jobs.set(id, p); p.catch(() => { jobs.delete(id); }); return p;
}
const ids = (stage) => Object.keys(LIST).filter((id) => LIST[id][3] === stage);
// everything the game cannot start without; step(how much of it is here, 0 to 1). Pictures follow by themselves.
// What is in the store already is read at once, before there is anything to draw: pictures, and with `voices` those as well.
function need(step, voices) {
  const want = ids(1), total = want.reduce((q, id) => q + LIST[id][1], 0) || 1;
  onStep = step ? () => { let n = 0; for (const id of want) { const s = done.get(id); if (s) n += s.n; } step(n / total); } : null;
  known.then((k) => { for (const id of ids(2).concat(voices ? ids(3) : [])) if (k.has(LIST[id][2])) load(id).catch(() => null); });
  return Promise.all(want.map(load)).then(() => { onStep = null; Promise.all(ids(2).map((id) => load(id).catch(() => null))).then(() => later(8000)).then(sweep); });
}

// ---- handing it out. Data inside the page comes first (the single-file build)
const inline = (id) => { const e = document.getElementById(id); return e && e.textContent.length > 20 ? e.textContent : null; };
function unbase(b64) { if (Uint8Array.fromBase64) return Uint8Array.fromBase64(b64); const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
const taken = (id) => { const s = done.get(id), b = s && s.buf; if (b) s.buf = null; return b || null; };                       // (read once, then let go of)
const text = (id) => { const t = inline(id); if (t) return t; const b = taken(id); return b ? new TextDecoder().decode(b) : null; };
const json = (id) => { const t = text(id); return t ? JSON.parse(t) : null; };
const bytes = (id) => { const t = tucked(id) ? null : inline(id); return t ? unbase(t).buffer : taken(id); };
const container = (id) => { const b = bytes(id); return b ? openContainer(b) : null; };                                          // { meta, array(name) }: see view/container.js
const has = (id) => !!LIST[id] || !!inline(id);
// a picture's address, as soon as it is here (null if it never comes)
const urls = new Map();
function image(id) {
  if (urls.has(id)) return urls.get(id);
  const t = inline(id), p = t ? Promise.resolve('data:image/jpeg;base64,' + t.replace(/\s+/g, '')) : LIST[id] ? load(id).then((b) => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))).catch(() => null) : Promise.resolve(null);
  urls.set(id, p); return p;
}
// let go of a file that can be had again (it stays in the store)
const forget = (id) => { jobs.delete(id); done.delete(id); };
export const asset = { need, load, forget, inflate, text, json, bytes, container, image, has, unbase, stats, sweep, get list() { return LIST; } };
