// Fielders do not go through one another: no two men throw themselves at one ball, and no two stand in one place.
// Whole matches, seeded, so the same code always gives the same answer.   node test/clash.test.js [matches]
['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach((f) => require('../src/core/' + f + '.js'));
const CK = globalThis.CK, N = +process.argv[2] || 16; let balls = 0, both = 0, close = 0;
for (let seed = 1; seed <= N; seed++) {
  const rng = CK.util.makeRng(seed), m = new CK.Match({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: seed % 3 ? 'flat' : 'green', auto: true }), sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng)); sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx()); let g = 0, two = false, one = false;
    while (sim.phase !== 'dead' && g++ < 200000) {
      sim.update(1 / 60); sim.events.length = 0; if (sim.phase !== 'play') continue; const F = sim.fielders;
      for (let i = 0; i < F.length; i++) for (let j = i + 1; j < F.length; j++) {
        if (F[i].take && F[j].take && Math.hypot(F[i].take.rx - F[j].take.rx, F[i].take.rz - F[j].take.rz) < 1.2) two = true;
        if (Math.hypot(F[i].x - F[j].x, F[i].z - F[j].z) < 0.55) one = true;
      }
    }
    if (g >= 200000) { console.log('BAD a ball that never ended'); process.exit(1); }
    balls++; if (two) both++; if (one) close++; const r = m.apply(sim.outcome); if (r.inningsEnd && !r.matchEnd) m.startSecondInnings();
  }
}
const a = 100 * both / balls, b = 100 * close / balls, ok = a < 1 && b < 1;
console.log((ok ? 'ok   ' : 'BAD  ') + balls + ' balls: two men going for one ball on ' + a.toFixed(2) + '% (under 1%), two bodies in one place on ' + b.toFixed(2) + '% (under 1%)'); process.exit(ok ? 0 : 1);
