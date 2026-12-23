// How does a human-like batsman fare against the computer's bowling? Timing error is drawn from a normal distribution.
// The numbers are printed to be read; the limits at the bottom fail the run (exit code 1) if the balance slips. Everything
// is seeded, so the same code always gives the same answer.
['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
function run(diffKey, sigmaMs, policy, N, overs) {
  const S = { balls: 0, runs: 0, wk: 0, how: {}, labels: {}, kinds: {}, fours: 0, sixes: 0, dots: 0, twos: 0, catches: 0, drops: 0, tot: [] };
  for (let seed = 1; seed <= N; seed++) {
    const rng = CK.util.makeRng(seed * 13 + 5);
    const m = new CK.Match({ overs, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: diffKey, pitch: 'flat', autoRun: true, noRain: true });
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
        sim.update(1 / 240); count(S, sim);
      }
      const o = sim.outcome;
      S.balls += o.legal ? 1 : 0; S.runs += o.total;
      if (o.wicket) { S.wk++; S.how[o.wicket.how] = (S.how[o.wicket.how] || 0) + 1; }
      if (o.boundary === 4 && o.bat) S.fours++; if (o.boundary === 6) S.sixes++; if (o.legal && !o.total && !o.wicket) S.dots++; if (o.legal && o.bat === 2) S.twos++;
      if (o.shot) { S.labels[o.shot.label] = (S.labels[o.shot.label] || 0) + 1; S.kinds[o.shot.kind] = (S.kinds[o.shot.kind] || 0) + 1; }
      const r = m.apply(o);
      if (r.inningsEnd) break;
    }
    S.tot.push(m.innings[0].runs + '-' + m.innings[0].wkts);
  }
  const pc = (x) => (100 * x / S.balls).toFixed(0) + '%';
  console.log(`${diffKey.padEnd(6)} timing sd ${String(sigmaMs).padStart(2)} ms: ${(S.runs / S.balls * 6).toFixed(1)} rpo, ${(S.balls / Math.max(1, S.wk)).toFixed(1)} balls/wkt | dots ${pc(S.dots)} 4s ${pc(S.fours)} 6s ${pc(S.sixes)} | ${JSON.stringify(S.how)} | ${JSON.stringify(S.kinds)} | ${JSON.stringify(S.labels)}`);
  console.log('        scores:', S.tot.slice(0, 10).join(', '));
  return S;
}
// chances in the air, held and put down, and how likely each was to stick
function count(S, sim) {
  for (const e of sim.events) if (e.type === 'catch' || e.type === 'drop') { if (e.type === 'catch') S.catches++; else S.drops++; (S.chances || (S.chances = [])).push({ held: e.type === 'catch', regulation: !e.dive && e.sp <= 24 && e.seen >= 0.40 }); }
  sim.events.length = 0;
}
// the computer against itself, in full T20 matches on First class
function matches(N) {
  const S = { balls: 0, runs: 0, wk: 0, twos: 0, threes: 0, catches: 0, drops: 0, first: 0, how: {} };
  for (let seed = 1; seed <= N; seed++) {
    const rng = CK.util.makeRng(seed), m = new CK.Match({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: 'flat', auto: true });
    const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
    while (!m.done) {
      if (m.needBowler) m.setBowler(m.suggestBowler(rng));
      sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
      let g = 0; while (sim.phase !== 'dead' && g++ < 200000) { sim.update(1 / 60); count(S, sim); }
      const o = sim.outcome; S.balls += o.legal ? 1 : 0; S.runs += o.total; if (o.wicket) { S.wk++; S.how[o.wicket.how] = (S.how[o.wicket.how] || 0) + 1; }
      if (o.legal && !o.wicket && o.bat === 2) S.twos++; if (o.legal && !o.wicket && o.bat === 3) S.threes++;
      const r = m.apply(o); if (r.inningsEnd && !r.matchEnd) m.startSecondInnings();
    }
    S.first += m.innings[0].runs / N;
  }
  return S;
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
console.log('--- only the stroke key, no direction'); const noDir = [25, 50].map((sd) => run('medium', sd, basic, 30, 5));
console.log('--- slogging'); const slogs = [25, 50].map((sd) => run('medium', sd, slog, 30, 5));
console.log('--- Club: slogging, sensible, no direction'); const club = [['slogging every ball', slog, 18, 10], ['sensible', sensible, 10, 25], ['no direction', basic, 8, 25]].flatMap(([nm, pol, r, b]) => [40, 70].map((sd) => ({ nm, sd, r, b, S: run('easy', sd, pol, 30, 5) })));

// ---- limits
const NM = 40, cpu = matches(NM), pct = (a, b) => 100 * a / Math.max(1, b), rpo = (S) => S.runs / S.balls * 6;
console.log(`--- ${NM} computer T20s, First class: first innings ${cpu.first.toFixed(0)}, ${rpo(cpu).toFixed(2)} rpo, ${(cpu.balls / cpu.wk).toFixed(1)} balls/wkt | twos ${pct(cpu.twos, cpu.balls).toFixed(1)}% threes ${pct(cpu.threes, cpu.balls).toFixed(1)}% | ${cpu.catches} catches, ${cpu.drops} drops | ${JSON.stringify(cpu.how)}`);
console.log('--- limits');
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
slogs.forEach((S, i) => ok(rpo(S) <= 12, `slogging every ball, ${[25, 50][i]} ms: ${rpo(S).toFixed(1)} runs an over (12.0 at most)`));
noDir.forEach((S, i) => ok(S.balls / S.wk <= 20, `no direction, ${[25, 50][i]} ms: a wicket every ${(S.balls / S.wk).toFixed(1)} balls (20 at most)`));
// Club is there to be smashed: these are floors, not ceilings
for (const { nm, sd, r, b, S } of club) ok(rpo(S) >= r && S.balls / Math.max(1, S.wk) >= b, `Club, ${nm}, ${sd} ms: ${rpo(S).toFixed(1)} runs an over, a wicket every ${(S.balls / Math.max(1, S.wk)).toFixed(0)} balls (${r} and ${b} at least)`);
const dropped = pct(cpu.drops, cpu.drops + cpu.catches), all = [cpu].concat(slogs, noDir), D = all.reduce((a, S) => a + S.drops, 0), C = all.reduce((a, S) => a + S.catches, 0);
ok(dropped <= 15, `computer matches: ${dropped.toFixed(1)}% of catches dropped (15% at most)`);
ok(pct(D, D + C) <= 15, `with the innings above as well: ${pct(D, D + C).toFixed(1)}% of ${D + C} dropped (15% at most)`);
const reg = all.flatMap((S) => S.chances || []).filter((q) => q.regulation), held = pct(reg.filter((q) => q.held).length, reg.length);
ok(held >= 86 && held <= 94, `regulation catches: ${held.toFixed(1)}% of ${reg.length} held (about nine in ten)`);
ok(pct(cpu.twos, cpu.balls) >= 6, `computer matches: twos off ${pct(cpu.twos, cpu.balls).toFixed(1)}% of balls (6% at least)`);
// what a batsman's confidence does, ball by ball, and that it is still there when a match is saved
{ const m = new CK.Match({ overs: 5, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'medium', pitch: 'flat', noRain: true }), b = m.inn.bat[0], shot = (kind, type, quality) => ({ kind, type, quality });
  const go = (o) => { m.settle(b, Object.assign({ bat: 0, touchedBat: true }, o)); return b.confidence; };
  ok(b.confidence === 0.25, 'a new man starts at 0.25');
  ok(go({ shot: shot('hit', 'stroke', 0.9) }) === 0.33, 'middled along the ground: up 0.08');
  ok(go({ shot: shot('edge', 'stroke', 0.1), bat: 1 }) === 0.41, 'a single, however he got it: up 0.08');
  ok(go({ shot: shot('hit', 'loft', 0.9), bat: 6 }) === 0.41, 'a six does nothing for it');
  ok(go({ shot: shot('miss', 'stroke'), touchedBat: false }) === 0.31, 'played and missed: down 0.10');
  for (let i = 0; i < 20; i++) go({ shot: shot('miss', 'stroke'), touchedBat: false }); ok(b.confidence === 0, 'never below 0');
  for (let i = 0; i < 20; i++) go({ shot: shot('hit', 'stroke', 0.9) }); ok(b.confidence === 1, 'never above 1');
  const j = JSON.parse(JSON.stringify(m)); ok(CK.Match.fromJSON(j).inn.bat[0].confidence === 1, 'saved with the match');
  delete j.innings[0].bat[1].confidence; const old = CK.Match.fromJSON(j); ok(old.confidence(old.inn.bat[1]) === 0.25, 'an older saved match still loads'); }
{ const p = (o) => CK.fielding.catchChance(Object.assign({ need: 0, dive: false, speed: 18, seen: 2.5, rating: 1 }, o)), r = p({});
  ok(r >= 0.88 && r <= 0.92, `an average fielder holds ${(100 * r).toFixed(0)}% of regulation catches`);
  ok(p({ dive: true, need: 1 }) < r && p({ speed: 34 }) < r && p({ rating: 0.94 }) < r, 'a dive, a fierce hit and a poor fielder each make it harder'); }
