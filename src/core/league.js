// The franchise league: eight city sides, a player draft from the international squads,
// everyone plays everyone once, then the top four go into the playoffs.
(function () {
  const CK = globalThis.CK = globalThis.CK || {};
  const T = () => CK.teams;

  const FRANCHISES = [
    { key: 'KCM', name: 'Karachi Comets', shirt: '#0d6e6e', trim: '#f2c230', skin: '#b98557' },
    { key: 'LHL', name: 'Lahore Lancers', shirt: '#1f7a3a', trim: '#e23b3b', skin: '#b98557' },
    { key: 'MBM', name: 'Mumbai Monsoons', shirt: '#1d4fa8', trim: '#f2c230', skin: '#a9764d' },
    { key: 'DLD', name: 'Delhi Dynamos', shirt: '#c2272d', trim: '#1b2a6b', skin: '#a9764d' },
    { key: 'SYS', name: 'Sydney Surge', shirt: '#6a2c91', trim: '#3ee0c8', skin: '#e0b08c' },
    { key: 'LNL', name: 'London Lightning', shirt: '#14213d', trim: '#fca311', skin: '#e3b796' },
    { key: 'CTC', name: 'Cape Town Cobras', shirt: '#e86a1a', trim: '#18324f', skin: '#8e5f3d' },
    { key: 'AKA', name: 'Auckland Albatross', shirt: '#111111', trim: '#9be15d', skin: '#d6a47f' },
  ];
  const SLOT = ['Opener', 'Opener', 'Top order', 'Top order', 'Wicketkeeper', 'Seam all-rounder', 'Spin all-rounder', 'Fast bowler', 'Swing bowler', 'Wrist spinner', 'Fast bowler'];

  // everyone in the pool for one slot: that slot's man from each international side
  function pool(L, slot) {
    const taken = {};
    for (const k in L.squads) for (const s of L.squads[k]) if (s) taken[s.from + ':' + s.i] = 1;
    const out = [];
    for (const t of T().TEAMS) {
      if (t.squad || t.career || t.custom) continue;
      if (taken[t.key + ':' + slot]) continue;
      const p = T().build(t.key).players[slot];
      out.push({ from: t.key, i: slot, name: p.name, country: t.name, p, bat: T().batRating(p), bowl: T().bowlRating(p) });
    }
    return out.sort((a, b) => worth(b, slot) - worth(a, slot));
  }
  const worth = (c, slot) => (slot >= 7 ? c.bowl * 1.2 + c.bat * 0.2 : slot >= 5 ? c.bat * 0.7 + c.bowl * 0.7 : c.bat);

  function create(o) {
    const rng = CK.util.makeRng(o.seed);
    const keys = FRANCHISES.map((f) => f.key);
    // snake order for the draft, the player's side somewhere in it
    const order = rng.shuffle(keys);
    const L = { v: 1, name: 'Premier T20 League', user: o.user, overs: o.overs || 10, difficulty: o.difficulty || 'medium', order,
                squads: Object.fromEntries(keys.map((k) => [k, Array(11).fill(null)])), round: 0, pick: 0, log: [], fixtures: [], champion: null, seed: (rng() * 2e9) | 0, drafted: false };
    return L;
  }
  // who is on the clock: rounds go in slot order, the order snakes back and forth
  function onClock(L) {
    if (L.round >= 11) return null;
    const ord = L.round % 2 ? L.order.slice().reverse() : L.order;
    return ord[L.pick];
  }
  function draftPick(L, key, cand) {
    L.squads[key][L.round] = { from: cand.from, i: cand.i };
    L.log.unshift(FRANCHISES.find((f) => f.key === key).name + ' take ' + cand.name + ' (' + cand.country + ')');
    if (L.log.length > 12) L.log.length = 12;
    L.pick++;
    if (L.pick >= 8) { L.pick = 0; L.round++; }
    if (L.round >= 11) finishDraft(L);
  }
  // the computer sides pick until it is the player's turn (or the draft is over). Each pick has its own luck, from the league's seed
  function draftAI(L, rng) {
    let k;
    while ((k = onClock(L)) && k !== L.user) {
      const P = pool(L, L.round);
      const n = Math.min(P.length, 3), u = (rng || CK.util.makeRng(L.seed).fork('pick ' + L.round + '.' + L.pick))(), c = P[Math.floor(Math.pow(u, 2.2) * n)];
      draftPick(L, k, c);
    }
  }
  function finishDraft(L) {
    L.drafted = true;
    register(L);
    // everyone plays everyone once
    const keys = FRANCHISES.map((f) => f.key), n = keys.length, rot = keys.slice(1);
    const rng = CK.util.makeRng(L.seed);
    for (let r = 0; r < n - 1; r++) {
      const ring = [keys[0]].concat(rot);
      for (let i = 0; i < n / 2; i++) {
        L.fixtures.push({ id: L.fixtures.length, stage: 'group', group: 'L', round: r + 1, a: ring[i], b: ring[n - 1 - i], pitch: ['flat', 'flat', 'green', 'dusty'][(rng() * 4) | 0],
                          weather: ['sunny', 'sunny', 'overcast', 'hazy'][(rng() * 4) | 0], night: rng() < 0.6, ground: CK.GROUNDS[1 + ((rng() * (CK.GROUNDS.length - 1)) | 0)].key, res: null });
      }
      rot.unshift(rot.pop());
    }
  }
  function register(L) {
    for (const f of FRANCHISES) T().register(Object.assign({}, f, { squad: L.squads[f.key] }));
  }

  // league table: two points a win, ties one each, then net run rate
  function table(L) {
    const shim = { overs: L.overs, groups: { L: FRANCHISES.map((f) => f.key) }, fixtures: L.fixtures };
    return CK.tour.table(shim, 'L');
  }
  function record(L, id, res) {
    const f = L.fixtures[id];
    f.res = res;
    if (f.stage === 'final') L.champion = res.winner;
    const lg = L.fixtures.filter((x) => x.stage === 'group');
    if (f.stage === 'group' && lg.every((x) => x.res)) {
      const t = table(L);
      L.fixtures.push({ id: L.fixtures.length, stage: 'semi', a: t[0].key, b: t[3].key, pitch: 'flat', night: true, ground: 'bowl', res: null });
      L.fixtures.push({ id: L.fixtures.length, stage: 'semi', a: t[1].key, b: t[2].key, pitch: 'flat', night: true, ground: 'harbour', res: null });
    }
    if (f.stage === 'semi' && L.fixtures.filter((x) => x.stage === 'semi').every((x) => x.res)) {
      const s = L.fixtures.filter((x) => x.stage === 'semi');
      L.fixtures.push({ id: L.fixtures.length, stage: 'final', a: s[0].res.winner, b: s[1].res.winner, pitch: 'flat', night: true, ground: 'national', res: null });
    }
  }
  const pending = (L) => L.fixtures.find((f) => !f.res) || null;
  const isUser = (L, f) => f.a === L.user || f.b === L.user;
  function quick(L, f, rng) {
    const shim = { overs: L.overs, kind: 't20' };
    return CK.tour.quick(shim, f, rng);
  }
  function advance(L) {
    const rng = CK.util.makeRng(L.seed = (L.seed * 1103515245 + 12345) >>> 0), done = [];
    let f;
    while ((f = pending(L)) && !isUser(L, f)) { record(L, f.id, quick(L, f, rng)); done.push(f); }
    return done;
  }
  function simUser(L) {
    const f = pending(L);
    if (!f) return null;
    record(L, f.id, quick(L, f, CK.util.makeRng(L.seed = (L.seed * 1103515245 + 12345) >>> 0)));
    return f;
  }
  function status(L) {
    const u = L.user;
    if (L.champion) return L.champion === u ? 'Champions' : FRANCHISES.find((x) => x.key === L.champion).name + ' are the champions';
    const ko = L.fixtures.filter((g) => g.stage !== 'group');
    if (ko.length && !ko.some((g) => g.a === u || g.b === u)) return 'Missed the playoffs';
    if (ko.some((g) => g.res && g.res.winner !== u && (g.a === u || g.b === u))) return 'Knocked out';
    const f = pending(L);
    return !f ? '' : f.stage === 'group' ? 'League match ' + f.round + ' of 7' : f.stage === 'semi' ? 'Playoff semi-final' : 'Final';
  }

  CK.league = { FRANCHISES, SLOT, create, pool, onClock, draftPick, draftAI, register, table, record, pending, isUser, advance, simUser, status };
})();
