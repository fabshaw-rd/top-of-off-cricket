// How does a human-like batsman fare against the computer's bowling? Timing error is drawn from a normal distribution.
['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
function run(diffKey, sigmaMs, policy, N, overs) {
  const S = { balls: 0, runs: 0, wk: 0, how: {}, labels: {}, kinds: {}, fours: 0, sixes: 0, dots: 0, tot: [] };
  for (let seed = 1; seed <= N; seed++) {
    const rng = CK.util.makeRng(seed * 13 + 5);
    const m = new CK.Match({ overs, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: diffKey, pitch: 'flat', autoRun: true });
    const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
    while (m.cur === 0 && !m.done) {
      if (m.needBowler) m.setBowler(m.suggestBowler(rng));
      sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
      let t0 = null, g = 0, choice = null;
      while (sim.phase !== 'dead' && g++ < 300000) {
        if (sim.phase === 'flight' && !sim.shotUsed) {
          if (t0 === null) {
            const ci = CK.batting.contactInfo(sim.dTraj, sim.xs);
            choice = policy(ci, rng, sim);
            t0 = choice ? ci.c.t - CK.batting.T_SWING + rng.gauss() * sigmaMs / 1000 : 1e9;
          }
          if (sim.t >= t0) sim.batInput(choice.type, choice.dir, 0);
        }
        sim.update(1 / 240);
      }
      const o = sim.outcome;
      S.balls += o.legal ? 1 : 0; S.runs += o.total;
      if (o.wicket) { S.wk++; S.how[o.wicket.how] = (S.how[o.wicket.how] || 0) + 1; }
      if (o.boundary === 4 && o.bat) S.fours++; if (o.boundary === 6) S.sixes++; if (o.legal && !o.total && !o.wicket) S.dots++;
      if (o.shot) { S.labels[o.shot.label] = (S.labels[o.shot.label] || 0) + 1; S.kinds[o.shot.kind] = (S.kinds[o.shot.kind] || 0) + 1; }
      const r = m.apply(o);
      if (r.inningsEnd) break;
    }
    S.tot.push(m.innings[0].runs + '-' + m.innings[0].wkts);
  }
  const pc = (x) => (100 * x / S.balls).toFixed(0) + '%';
  console.log(`${diffKey.padEnd(6)} timing sd ${String(sigmaMs).padStart(2)} ms: ${(S.runs / S.balls * 6).toFixed(1)} rpo, ${(S.balls / Math.max(1, S.wk)).toFixed(1)} balls/wkt | dots ${pc(S.dots)} 4s ${pc(S.fours)} 6s ${pc(S.sixes)} | ${JSON.stringify(S.how)} | ${JSON.stringify(S.kinds)} | ${JSON.stringify(S.labels)}`);
  console.log('        scores:', S.tot.slice(0, 10).join(', '));
}
// sensible human: plays the line along the ground, lofts the bad balls now and then
const sensible = (ci, rng) => {
  if (ci.dx > 1.0 || ci.dx < -0.75) return null;
  const dir = ci.foot === 'front' ? (ci.dx > 0.45 ? 'UO' : ci.dx < -0.14 ? 'UL' : 'U') : (ci.dx > 0.3 ? 'O' : 'UL');
  const slot = ci.foot === 'front' ? ci.c.y < 0.5 : true;
  return { dir, type: slot && rng.chance(0.3) ? 'loft' : 'stroke' };
};
// someone who only ever presses the stroke key with no direction
const basic = (ci) => (ci.dx > 1.0 || ci.dx < -0.75 ? null : { dir: null, type: 'stroke' });
// slogger: lofts everything
const slog = (ci) => ({ dir: ci.foot === 'front' ? (ci.dx > 0.3 ? 'UO' : 'UL') : (ci.dx > 0.3 ? 'O' : 'L'), type: 'loft' });
for (const d of ['easy', 'medium', 'hard']) for (const sd of [20, 40, 70]) run(d, sd, sensible, 30, 5);
console.log('--- only the stroke key, no direction'); for (const sd of [25, 50]) run('medium', sd, basic, 30, 5);
console.log('--- slogging'); for (const sd of [25, 50]) run('medium', sd, slog, 30, 5);
