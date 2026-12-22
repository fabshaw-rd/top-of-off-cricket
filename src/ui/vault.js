// The game's data: player models, movement, pictures, voices. On the web each is a file of its own beside the page, fetched
// once and then kept in this browser (IndexedDB) under a fingerprint of what is in it. The next visit, or a new version of the
// game, only fetches what has changed. In the single-file build the same data lies inside the page and nothing is fetched.
//   #asset-list: { id: [file, bytes, fingerprint, stage, type] }   stage 1: needed before the game starts; 2: pictures, close behind; 3: when asked for
(function (CK) {
  'use strict';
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
    writing = true; await later(30);
    while (queue.length) { const lot = queue.splice(0); stats.writes++; const put = (some) => ask('readwrite', (s) => { for (const [k, b] of some) try { s.put(b, k); } catch (e) { /* not this one */ } }); if (!await put(lot) && lot.length > 1) for (const one of lot) await put([one]); stats.waiting -= lot.length; }     // (too much for the space there is: then as many as fit)
    writing = false;
  }
  // what an older version of the game left behind
  function sweep() { const mine = new Set(Object.values(LIST).map((a) => a[2])); return ask('readonly', (s) => s.getAllKeys()).then((keys) => { const old = (keys || []).filter((k) => !mine.has(k)); return old.length ? ask('readwrite', (s) => { old.forEach((k) => s.delete(k)); }) : null; }); }

  async function fetched(a, step) {
    for (let go = 0; ; go++) {
      try {
        const r = await fetch(a[0]); if (!r.ok) throw new Error(a[0] + ': ' + r.status);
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
  // one file, from here if it was kept, else from the web
  function load(id) {
    if (jobs.has(id)) return jobs.get(id);
    const a = LIST[id]; if (!a) return Promise.resolve(null);
    const st = { id, size: a[1], n: 0, stage: a[3] }; done.set(id, st); const step = (n) => { st.n = n; if (onStep) onStep(); };
    const p = (async () => {
      let buf = await kept(a[2]);
      if (buf && buf.byteLength === a[1]) stats.kept++;
      else { buf = await fetched(a, step); stats.fetched++; stats.bytes += a[1]; keep(a[2], buf); }
      step(a[1]); st.buf = buf; return buf;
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
  function unbase(b64) { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u; }
  function text(id) { const t = inline(id); if (t) return t; const s = done.get(id); if (!s || !s.buf) return null; const out = new TextDecoder().decode(s.buf); s.buf = null; return out; }       // (read once, then let go of)
  const json = (id) => { const t = text(id); return t ? JSON.parse(t) : null; };
  const bytes = (id) => { const t = text(id); return t ? unbase(t.replace(/[\s"]+/g, '')).buffer : null; };
  const has = (id) => !!LIST[id] || !!inline(id);
  // a picture's address, as soon as it is here (null if it never comes)
  const urls = new Map();
  function image(id) {
    if (urls.has(id)) return urls.get(id);
    const t = inline(id), p = t ? Promise.resolve('data:image/jpeg;base64,' + t.replace(/\s+/g, '')) : LIST[id] ? load(id).then((b) => URL.createObjectURL(new Blob([b], { type: 'image/jpeg' }))).catch(() => null) : Promise.resolve(null);
    urls.set(id, p); return p;
  }
  // Numbers that change little from one to the next, written as steps and with their high and low bytes apart, so that they
  // travel smaller (tools/build.js). wide: how many run side by side.
  function unpack(b64, wide, steps) {
    const u = unbase(b64), n = u.length / 2, rows = n / wide, out = new Int16Array(n);
    for (let c = 0; c < wide; c++) { let v = 0; for (let r = 0; r < rows; r++) { const i = c * rows + r, z = u[i] | u[n + i] << 8, d = (z >>> 1) ^ -(z & 1); v = steps ? v + d : d; out[r * wide + c] = v; } }
    return out;
  }
  CK.asset = { need, load, text, json, bytes, image, has, unpack, unbase, stats, sweep, get list() { return LIST; } };
})(window.CK = window.CK || {});
