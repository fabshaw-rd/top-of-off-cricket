// Tournaments: two groups of four, the top two of each into the semi-finals, then a final.
// Matches without the player are settled by a quick ball-by-ball model driven by the team ratings.
(function () {
  const CK = globalThis.CK = globalThis.CK || {};
  const TEAMS = () => CK.teams.TEAMS;
  const team = (k) => TEAMS().find((t) => t.key === k);

  const KINDS = {
    t20: { name: 'World T20 Trophy', short: 'T20', overs: [5, 10, 20], def: 10 },
    odi: { name: 'World One-Day Cup', short: 'ODI', overs: [10, 20, 50], def: 20 },
  };
  const PITCHES = ['flat', 'flat', 'green', 'dusty'];
  const WEATHER = ['sunny', 'sunny', 'sunny', 'overcast', 'hazy'];

  // kind: 't20' | 'odi'. seed: the draw, the pitches, the weather and every match that is played out all follow from it
  function create(o) {
    const K = KINDS[o.kind] || KINDS.t20;
    const rng = CK.util.makeRng(o.seed);
    let field = TEAMS().filter((t) => t.key !== o.user).sort((a, b) => b.rate.overall - a.rate.overall).slice(0, 7).map((t) => t.key);
    field.push(o.user);
    field.sort((a, b) => team(b).rate.overall - team(a).rate.overall);
    // snake seeding: 1 4 5 8 in A, 2 3 6 7 in B
    const A = [field[0], field[3], field[4], field[7]], B = [field[1], field[2], field[5], field[6]];
    const fx = [];
    const rr = [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]];
    rr.forEach((p, round) => {
      for (const [g, list] of [['A', A], ['B', B]]) {
        for (const [i, j] of [[0, 1], [2, 3]]) {
          fx.push({ id: fx.length, stage: 'group', group: g, round: round + 1, a: list[p[i]], b: list[p[j]], pitch: PITCHES[(rng() * 4) | 0],
                    weather: WEATHER[(rng() * 5) | 0], night: rng() < 0.45, ground: CK.GROUNDS ? CK.GROUNDS[1 + ((rng() * (CK.GROUNDS.length - 1)) | 0)].key : 'standard', res: null });
        }
      }
    });
    return { v: 1, kind: o.kind, name: K.name, overs: o.overs || K.def, user: o.user, difficulty: o.difficulty || 'medium',
             groups: { A, B }, fixtures: fx, champion: null, seed: (rng() * 2e9) | 0 };
  }

  function fmt(T) {
    const n = T.overs;
    if (T.kind === 't20' && n === 20) return { format: 't20' };
    if (T.kind === 'odi' && n === 50) return { format: 'odi' };
    return { format: 'short', overs: n };
  }

  // ---- the quick model: one innings, ball by ball, from the two sides' ratings
  function innings(rng, bat, bowl, overs, kind, target) {
    const tb = team(bat).rate, tw = team(bowl).rate;
    const k = (tb.bat - (0.75 * tw.bowl + 0.25 * tw.field)) / 100;
    const odi = kind === 'odi';
    const balls = overs * 6;
    let runs = 0, wkts = 0, b = 0;
    for (; b < balls && wkts < 10; b++) {
      const phase = b / balls, left = balls - b;
      // aggression rises at the death, and with a big asking rate
      let ag = 1 + (phase > 0.75 ? 0.35 : 0) + (phase < 0.3 && overs >= 10 ? 0.1 : 0);
      ag *= wkts >= 7 ? 0.8 : 1;
      const pw = (odi ? 0.024 : 0.045) * Math.exp(-2.2 * k) * (0.35 + 0.65 * ag * ag * ag) * (overs <= 5 ? 1.15 : 1);
      const p4 = (odi ? 0.065 : 0.1) * Math.exp(1.6 * k) * ag, p6 = (odi ? 0.012 : 0.042) * Math.exp(1.9 * k) * ag * ag;
      if (rng() < 0.025) runs++;                                            // a wide or a no-ball
      const r = rng();
      if (r < pw) wkts++;
      else if (r < pw + p6) runs += 6;
      else if (r < pw + p6 + p4) runs += 4;
      else if (r < pw + p6 + p4 + 0.06) runs += 2;
      else if (r < pw + p6 + p4 + 0.07) runs += 3;
      else if (r < pw + p6 + p4 + 0.07 + (odi ? 0.36 : 0.38) * (0.9 + 0.2 * ag)) runs += 1;
      if (target && runs >= target) { b++; break; }
    }
    return { side: bat, runs, wkts, balls: b };
  }
  // settles a fixture the player is not in (or asked to have simulated)
  function quick(T, f, rng) {
    const first = rng() < 0.5 ? f.a : f.b, second = first === f.a ? f.b : f.a;
    const i1 = innings(rng, first, second, T.overs, T.kind, null);
    const i2 = innings(rng, second, first, T.overs, T.kind, i1.runs + 1);
    return result(T, [i1, i2], null, rng);
  }
  // inns: [{side: team key, runs, wkts, balls}] in batting order. A tie goes to a super over; if nobody played one, `rng` settles it.
  function result(T, inns, superWinner, rng) {
    const [x, y] = inns, name = (k) => team(k).name;
    let winner, text;
    if (y.runs > x.runs) { winner = y.side; text = name(y.side) + ' won by ' + (10 - y.wkts) + (10 - y.wkts === 1 ? ' wicket' : ' wickets'); }
    else if (x.runs > y.runs) { winner = x.side; text = name(x.side) + ' won by ' + (x.runs - y.runs) + (x.runs - y.runs === 1 ? ' run' : ' runs'); }
    else { winner = superWinner || (rng.chance(0.5) ? x.side : y.side); text = 'Tied. ' + name(winner) + ' won the super over'; }
    return { inns: [x, y], winner, text };
  }

  function record(T, id, res) {
    const f = T.fixtures[id];
    f.res = res;
    if (f.stage === 'final') T.champion = res.winner;
    if (f.stage === 'group' && T.fixtures.filter((g) => g.stage === 'group').every((g) => g.res)) addSemis(T);
    if (f.stage === 'semi' && T.fixtures.filter((g) => g.stage === 'semi').every((g) => g.res)) {
      const s = T.fixtures.filter((g) => g.stage === 'semi');
      T.fixtures.push({ id: T.fixtures.length, stage: 'final', a: s[0].res.winner, b: s[1].res.winner, pitch: 'flat', night: true, res: null });
    }
  }
  function addSemis(T) {
    const A = table(T, 'A'), B = table(T, 'B');
    T.fixtures.push({ id: T.fixtures.length, stage: 'semi', a: A[0].key, b: B[1].key, pitch: 'flat', night: true, res: null });
    T.fixtures.push({ id: T.fixtures.length, stage: 'semi', a: B[0].key, b: A[1].key, pitch: 'flat', night: true, res: null });
  }

  // the group table, sorted by points then net run rate. A side bowled out counts as having used all its overs.
  function table(T, g) {
    const rows = T.groups[g].map((key) => ({ key, name: team(key).name, p: 0, w: 0, l: 0, pts: 0, rf: 0, of: 0, ra: 0, ob: 0, nrr: 0 }));
    const row = (k) => rows.find((r) => r.key === k);
    const full = T.overs * 6;
    for (const f of T.fixtures) {
      if (f.stage !== 'group' || f.group !== g || !f.res) continue;
      for (const s of [f.a, f.b]) { const r = row(s); r.p++; if (f.res.winner === s) { r.w++; r.pts += 2; } else r.l++; }
      for (const i of f.res.inns) {
        const bat = row(i.side), bowl = row(i.side === f.a ? f.b : f.a), b = i.wkts >= 10 ? full : i.balls;
        bat.rf += i.runs; bat.of += b; bowl.ra += i.runs; bowl.ob += b;
      }
    }
    for (const r of rows) r.nrr = (r.of ? r.rf / r.of * 6 : 0) - (r.ob ? r.ra / r.ob * 6 : 0);
    return rows.sort((p, q) => q.pts - p.pts || q.nrr - p.nrr || q.w - p.w);
  }

  const pending = (T) => T.fixtures.find((f) => !f.res) || null;
  const isUser = (T, f) => f.a === T.user || f.b === T.user;
  // play out every fixture up to the player's next one. Returns the results that were simulated.
  function advance(T) {
    const rng = CK.util.makeRng(T.seed = (T.seed * 1103515245 + 12345) >>> 0);
    const done = [];
    let f;
    while ((f = pending(T)) && !isUser(T, f)) { record(T, f.id, quick(T, f, rng)); done.push(f); }
    return done;
  }
  function simUser(T) {
    const f = pending(T);
    if (!f) return null;
    const rng = CK.util.makeRng(T.seed = (T.seed * 1103515245 + 12345) >>> 0);
    record(T, f.id, quick(T, f, rng));
    return f;
  }
  // where the player stands, in words
  function status(T) {
    const f = pending(T), u = T.user;
    if (T.champion) return T.champion === u ? 'Champions' : team(T.champion).name + ' are the champions';
    const out = T.fixtures.some((g) => g.res && g.stage !== 'group' && g.res.winner !== u && (g.a === u || g.b === u)) ||
                (T.fixtures.some((g) => g.stage === 'semi') && !T.fixtures.some((g) => g.stage === 'semi' && (g.a === u || g.b === u)));
    if (out) return 'Knocked out';
    if (!f) return '';
    return f.stage === 'group' ? 'Group ' + f.group + ', match ' + f.round + ' of 3' : f.stage === 'semi' ? 'Semi-final' : 'Final';
  }
  const stageName = (f) => f.stage === 'group' ? 'Group ' + f.group : f.stage === 'semi' ? 'Semi-final' : 'Final';

  CK.tour = { KINDS, create, fmt, quick, result, record, table, pending, isUser, advance, simUser, status, stageName, innings };
})();
