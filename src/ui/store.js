// Saved data: settings, edited teams, records, careers. The browser's own storage is not kept everywhere this page
// is opened (a phone app may hand back an empty one each time), so everything is also kept with the page itself,
// privately for each person, and the newer of the two copies wins.
(function (CK) {
  'use strict';
  const PRE = 'topofoff.', KEYS = ['settings', 'teams', 'records', 'achieve', 'league', 'career', 'tour', 'academy', 'done', 'match'];
  const mem = new Map();
  let stamps = {}, db = null, uid = null, timer = null;
  const dirty = new Set();
  const local = { get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set(k, v) { try { v === null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) { /* no storage here */ } } };
  for (const k of KEYS) { const v = local.get(PRE + k); if (v !== null) mem.set(PRE + k, v); }
  try { stamps = JSON.parse(local.get(PRE + '@t') || '{}') || {}; } catch (e) { stamps = {}; }

  const path = (k) => 'data/users/' + uid + '/' + k.slice(PRE.length);
  function flush() {
    timer = null;
    if (!db || !uid) return;
    for (const k of [...dirty]) {
      dirty.delete(k);
      const v = mem.has(k) ? mem.get(k) : null;
      if (v !== null && v.length > 400000) continue;               // too big to keep with the page; the browser copy will do
      try { Promise.resolve(db.doc(path(k)).set({ v, t: stamps[k] || Date.now() })).catch(() => {}); } catch (e) { /* not now */ }
    }
  }
  function touch(k) {
    stamps[k] = Date.now(); local.set(PRE + '@t', JSON.stringify(stamps));
    dirty.add(k);
    if (!timer) timer = setTimeout(flush, k === PRE + 'match' ? 4000 : 700);
  }
  const ls = CK.ls = {
    getItem: (k) => (mem.has(k) ? mem.get(k) : null),
    setItem(k, v) { v = String(v); if (mem.get(k) === v) return; mem.set(k, v); local.set(k, v); touch(k); },
    removeItem(k) { if (!mem.has(k)) return; mem.delete(k); local.set(k, null); touch(k); },
    changed: null,                                                 // called with the keys that came in from the page's copy
  };

  // bring the two copies together; resolves once that is done (or at once if the page has nowhere to keep things)
  ls.ready = (async () => {
    try {
      const c = window.claude;
      if (!c || !c.use) return;
      const [d, u] = await Promise.all([c.use('db'), c.use('user')]);
      if (!d || !u) return;
      const id = await u.id();
      if (!id) return;
      db = d; uid = id;
      const got = [];
      await Promise.all(KEYS.map(async (name) => {
        const k = PRE + name;
        let snap = null;
        try { snap = await db.doc(path(k)).get(); } catch (e) { return; }
        const data = snap && snap.exists ? snap.data() : null;
        const here = stamps[k] || 0;
        if (data && (data.t || 0) > here) {
          if (data.v === null || data.v === undefined) { if (mem.has(k)) { mem.delete(k); local.set(k, null); got.push(k); } }
          else if (mem.get(k) !== data.v) { mem.set(k, String(data.v)); local.set(k, String(data.v)); got.push(k); }
          stamps[k] = data.t;
        } else if (mem.has(k) && (!data || here > (data.t || 0))) { if (!stamps[k]) stamps[k] = Date.now(); dirty.add(k); }
      }));
      local.set(PRE + '@t', JSON.stringify(stamps));
      if (dirty.size && !timer) timer = setTimeout(flush, 300);
      if (got.length && ls.changed) ls.changed(got);
      return got;
    } catch (e) { /* carry on with what the browser has */ }
  })();
  window.addEventListener('pagehide', () => { if (timer) { clearTimeout(timer); flush(); } });
})(window.CK = window.CK || {});
