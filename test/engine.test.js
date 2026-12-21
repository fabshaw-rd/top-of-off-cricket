// The promises the engine makes to the eye: the meter, the release, the estimate of who gets to the ball, and the bat being there.
['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach((f) => require('../src/core/' + f + '.js'));
const CK = globalThis.CK, ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const mk = (o) => new CK.Match(Object.assign({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'medium', pitch: 'flat', auto: true }, o));
// the bowling meter: early, perfect, over the line, never pressed
for (const [press, want] of [[0.6, 'q<1'], [0.95, 'q=1'], [1.03, 'overstep'], [9, 'auto']]) {
  const m = mk({ auto: false, userBatsFirst: false }), sim = new CK.Sim({ seed: 5, pitch: 'flat', diff: m.simDiff(), preDelay: 0 }); m.setBowler(m.suggestBowler(CK.util.makeRng(1)));
  sim.newBall(m.ballCtx()); sim.d.userBowls = true; sim.bowlStart(); let g = 0; while (sim.phase === 'runup' && g++ < 5000) { if (sim.meter.u >= press) sim.bowlPress(); sim.update(1 / 240); }
  const M = sim.meter, b = sim.launch, p = sim.action.palm;
  ok(want === 'q=1' ? M.q === 1 : want === 'q<1' ? M.q < 1 && !M.auto : want === 'overstep' ? M.overstep : M.auto, `meter pressed at ${press}: ${want}`);
  if (press === 0.95) ok(Math.abs(sim.tPhase) < 0.02 && Math.abs(b.z - (sim.hipRel + p[2])) < 0.001 && Math.abs(b.y - p[1]) < 0.001, 'the ball starts from the hand');
}
// a few hundred balls: contact on time, and fielders arriving when they said they would
let hits = 0, late = 0, wait = null; const errs = []; const m = mk({}), sim = new CK.Sim({ seed: 9, pitch: 'flat', diff: m.simDiff(), preDelay: 0 }), rng = CK.util.makeRng(2);
while (!m.done) { if (m.needBowler) m.setBowler(m.suggestBowler(rng)); sim.newBall(m.ballCtx()); let g = 0; wait = null;
  while (sim.phase !== 'dead' && g++ < 100000) { sim.update(1 / 240); for (const e of sim.events) {
    if (e.type === 'bat' && e.kind !== 'miss') { hits++; if (Math.abs(sim.t - e.res.tc) > 0.009) late++; const p = sim.primary; if (p && p.icpt && !p.icpt.chase && !p.icpt.gone) wait = { i: p.i, at: sim.t + p.icpt.t }; }
    if ((e.type === 'field' || e.type === 'catch') && wait) { if (e.f === wait.i) { errs.push(Math.abs(sim.t - wait.at)); } wait = null; } } sim.events.length = 0; }
  const r = m.apply(sim.outcome); if (r.inningsEnd && !r.matchEnd) m.startSecondInnings(); }
ok(late === 0, `bat and ball meet at the planned instant (${hits} hits, ${late} off)`); errs.sort((a, b) => a - b); const n = errs.length, q = (k) => Math.round(errs[Math.floor(n * k)] * 1000); ok(n > 20 && q(0.5) < 60 && q(0.9) < 250, `fielders arrive when expected: usually ${q(0.5)} ms out, nine in ten within ${q(0.9)} ms (${n} balls; the rest were fumbled and chased again)`);
