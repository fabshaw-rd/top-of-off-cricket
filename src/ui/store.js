// Saved data: settings, edited teams, records, careers. The browser's own storage is not kept everywhere this page
// is opened (a phone app may hand back an empty one each time), so everything is also kept with the page itself,
// privately for each person, and the newer of the two copies wins.

const PRE = 'topofoff.', KEYS = ['settings', 'teams', 'records', 'achieve', 'league', 'career', 'tour', 'academy', 'done', 'match', 'debut', 'daily'];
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
  if (!timer) timer = setTimeout(flush, k === PRE + 'match' || k.startsWith(PRE + 'daily_') ? 4000 : 700);
}
export const ls = {
  getItem: (k) => (mem.has(k) ? mem.get(k) : null),
  setItem(k, v) { v = String(v); if (mem.get(k) === v) return; mem.set(k, v); local.set(k, v); touch(k); },
  removeItem(k) { if (!mem.has(k)) return; mem.delete(k); local.set(k, null); touch(k); },
  empty: () => !KEYS.some((k) => mem.has(PRE + k)),               // nothing kept at all: somebody new
  changed: null,                                                 // called with the keys that came in from the page's copy
  // a key that is not in the list above because it has a date in it (daily_YYYY-MM-DD). This browser's copy is looked at again each time,
  // in case another tab has written it since
  also(name) {
    const k = PRE + name, v = local.get(k); let t = 0; try { t = JSON.parse(local.get(PRE + '@t') || '{}')[k] || 0; } catch (e) { /* no stamps */ }
    if (v !== null && (!mem.has(k) || t > (stamps[k] || 0))) { mem.set(k, v); if (t) stamps[k] = t; }
    if (KEYS.includes(name)) return; KEYS.push(name); if (db) sync(name).then((got) => { if (got && ls.changed) ls.changed([got]); });
  },
};
// two copies of a day's attempt: the one that was begun first is the official one, whichever was written last
const begun = (v) => { try { return JSON.parse(v).at || 0; } catch (e) { return 0; } };
function takeTheirs(name, data, ours, here) {
  if (name.startsWith('daily_') && ours && data.v) { const a = begun(data.v), b = begun(ours); if (a !== b) return a < b; }
  return (data.t || 0) > here;
}
// one key: the page's copy against the browser's. Resolves to the key if the page's was taken
async function sync(name) {
  const k = PRE + name;
  let snap = null;
  try { snap = await db.doc(path(k)).get(); } catch (e) { return null; }
  const data = snap && snap.exists ? snap.data() : null, here = stamps[k] || 0; let got = null;
  if (data && takeTheirs(name, data, mem.get(k), here)) {
    if (data.v === null || data.v === undefined) { if (mem.has(k)) { mem.delete(k); local.set(k, null); got = k; } }
    else if (mem.get(k) !== data.v) { mem.set(k, String(data.v)); local.set(k, String(data.v)); got = k; }
    stamps[k] = data.t; dirty.delete(k);
  } else if (mem.has(k) && (!data || mem.get(k) !== data.v)) { if (!stamps[k]) stamps[k] = Date.now(); dirty.add(k); if (!timer) timer = setTimeout(flush, 300); }
  return got;
}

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
    const got = (await Promise.all(KEYS.map(sync))).filter(Boolean);
    local.set(PRE + '@t', JSON.stringify(stamps));
    if (dirty.size && !timer) timer = setTimeout(flush, 300);
    if (got.length && ls.changed) ls.changed(got);
    return got;
  } catch (e) { /* carry on with what the browser has */ }
})();
window.addEventListener('pagehide', () => { if (timer) { clearTimeout(timer); flush(); } });

// ---- the table of the Daily Chase. Every official score goes through submitDailyScore and nothing else in the game knows what becomes of
// it: for now it is only weighed against this player's own earlier days. To put a real table behind it, give setDailyBoard a function that
// takes the payload ({ v, date, seed, score, won, tied, target, runs, wkts, lost, balls, ballsLeft, overs, at }: core/daily.js) and answers, in its own
// time, with whatever it knows ({ rank, players, ... }). That is laid over the player's own bests; if it fails, those stand by themselves.
let board = null;
export function setDailyBoard(fn) { board = fn; }
export async function submitDailyScore(payload) {
  const own = ownBests(payload);
  if (!board) return own;
  try { return Object.assign({}, own, await board(payload), { source: 'board' }); } catch (e) { return Object.assign(own, { failed: true }); }
}
// The player's own days: { days: { date: [score, won] } }. Without a payload, how things stand
export function ownBests(p) {
  const K = PRE + 'daily'; let D = null; try { D = JSON.parse(ls.getItem(K)); } catch (e) { /* start again */ }
  if (!D || !D.days) D = { v: 1, days: {} };
  if (p && !D.days[p.date]) { D.days[p.date] = [p.score, p.won ? 1 : 0]; ls.setItem(K, JSON.stringify(D)); }
  const dates = Object.keys(D.days).sort(), last = p ? p.date : dates[dates.length - 1]; let best = null, streak = 0;
  for (const d of dates) if (!best || D.days[d][0] > best.score) best = { date: d, score: D.days[d][0] };
  for (let t = Date.parse(last); last && D.days[new Date(t).toISOString().slice(0, 10)]; t -= 864e5) streak++;          // days in a row, up to this one
  return { source: 'own', best, played: dates.length, won: dates.filter((d) => D.days[d][1]).length, streak, isBest: !!(p && best && best.date === p.date) };
}
