['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
const N = +(process.argv[2] || 20);
const T = {}; const add = (k, r) => { const t = T[k] = T[k] || { n: 0, runs: 0, dots: 0, w: 0, r1: 0, r2: 0, r4: 0, r6: 0 }; t.n++; t.runs += r.total; if (r.w) t.w++; else if (r.total === 0) t.dots++; else if (r.total === 1) t.r1++; else if (r.total === 2) t.r2++; else if (r.boundary === 4) t.r4++; else if (r.boundary === 6) t.r6++; };
const fieldedBy = {};
for (let seed = 1; seed <= N; seed++) {
  const rng = CK.util.makeRng(seed);
  const m = new CK.Match({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: 'flat', auto: true });
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
    let first = null, g = 0;
    while (sim.phase !== 'dead' && g++ < 200000) { sim.update(1 / 60); for (const e of sim.events) if (e.type === 'field' && !first) first = sim.fielders[e.f]; sim.events.length = 0; }
    const o = sim.outcome; const r = { total: o.total, boundary: o.boundary, w: !!o.wicket };
    const sh = o.shot;
    let k;
    if (!sh) k = 'leave'; else if (sh.kind === 'miss') k = 'miss'; else if (sh.kind === 'edge') k = 'edge'; else k = 'hit:' + sh.type;
    add(k, r); add('field:' + m.currentField(), r);
    if (sh && sh.kind === 'hit' && (sh.type === 'stroke' || sh.type === 'push')) { const who = o.boundary ? 'boundary' : first ? (first.role !== 'field' ? first.role : first.deep ? 'deep' : 'ring') : 'none'; add(sh.type + '->' + who, r); add(sh.type + ':' + sh.label, r); }
    const rr = m.apply(o); if (rr.inningsEnd && !rr.matchEnd) m.startSecondInnings();
  }
}
const tot = Object.keys(T).filter(k => !k.includes('->') && !k.startsWith('field:') && !k.includes(':P') && !k.includes(':E') && !k.includes(':L') && !k.includes(':T')).reduce((a, k) => a + T[k].n, 0);
for (const k of Object.keys(T).sort()) { const t = T[k]; console.log(k.padEnd(22), `n=${String(t.n).padStart(5)} (${(100 * t.n / tot).toFixed(1).padStart(4)}%)  rpb ${(t.runs / t.n).toFixed(2)}  dot ${(100 * t.dots / t.n).toFixed(0).padStart(3)}%  1s ${(100 * t.r1 / t.n).toFixed(0).padStart(3)}%  2s ${(100 * t.r2 / t.n).toFixed(0).padStart(3)}%  4s ${(100 * t.r4 / t.n).toFixed(0).padStart(3)}%  6s ${(100 * t.r6 / t.n).toFixed(0).padStart(3)}%  W ${(100 * t.w / t.n).toFixed(1).padStart(4)}%`); }
