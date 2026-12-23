// What the engine says at the moment bat meets ball (the `bat` event), which the sound, the freeze and the shake of the camera go by.
import * as Core from '../src/core/index.js';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; }, B = Core.batting;
// innings by somebody who hits most things, on time give or take `sd` ms; every contact with what became of it
function innings(N, sd, difficulty, loft) {
  const out = [];
  for (let seed = 1; seed <= N; seed++) {
    const rng = Core.util.makeRng(seed * 7 + 1), m = new Core.Match({ seed, format: 'short', overs: 5, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty, pitch: 'flat', autoRun: true, noRain: true }), sim = new Core.Sim({ rng: m.rng, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
    for (;;) {
      if (m.needBowler) m.setBowler(m.suggestBowler(m.rng)); sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx()); let at = null, hit = null, g = 0, touched = false;
      while (sim.phase !== 'dead' && g++ < 300000) {
        if (sim.phase === 'flight' && !sim.shotUsed) { if (at === null) at = B.contactInfo(sim.dTraj, sim.xs).c.t - B.T_SWING + rng.gauss() * sd / 1000; if (sim.t >= at) sim.batInput(rng.chance(loft) ? 'loft' : 'stroke', ['U', 'UO', 'O', 'UL', 'L'][Math.floor(rng() * 5)], 0); }
        sim.step(); for (const e of sim.events) { if (e.type === 'bat' && e.kind !== 'miss') hit = { e, at: sim.t, v: Math.hypot(sim.ball.vx, sim.ball.vy, sim.ball.vz) }; if (/catch|drop|misfield|field|stumps|pad/.test(e.type)) touched = true; } sim.events.length = 0;
      }
      if (hit) out.push(Object.assign(hit, { runs: sim.boundary, touched, res: hit.e.res })); const r = m.apply(sim.outcome); if (r.inningsEnd || r.matchEnd) break;
    }
  }
  return out;
}
const all = innings(24, 35, 'medium', 0.45).concat(innings(12, 60, 'easy', 0.6)), pc = (n, of) => (100 * n / of).toFixed(0) + '%';
ok(all.length > 600, all.length + ' contacts');
ok(all.every(({ e }) => typeof e.quality === 'number' && e.quality >= 0 && e.quality <= 1 && typeof e.isEdge === 'boolean' && typeof e.isProjectedSix === 'boolean' && typeof e.isProjectedFour === 'boolean' && e.exitSpeed > 0 && Number.isFinite(e.exitSpeed)), 'each says how well it was hit, whether it was an edge, how fast it left and where it is going');
ok(all.every(({ e, v }) => Math.abs(e.exitSpeed - v) < 1e-9 && e.exitSpeed === e.sp), 'the speed is the ball\'s own as it leaves');
const edges = all.filter((x) => x.e.isEdge), clean = all.filter((x) => !x.e.isEdge); ok(edges.length > 20 && edges.every((x) => x.e.quality < 0.25 && x.res.kind === 'edge') && clean.every((x) => x.res.kind === 'hit'), `edges (${edges.length}) are edges, and poor ones`);
{ const near = clean.filter((x) => Math.abs(x.res.d) < 0.008 && Math.abs(x.res.tau) < 0.15 && x.res.s > 0.95 && x.res.why !== 'toe end'); ok(near.length > 10 && near.every((x) => x.e.quality > 0.9), `out of the middle and on time (${near.length}): never under ${Math.min(...near.map((x) => x.e.quality)).toFixed(2)}`); const toe = clean.filter((x) => x.res.why === 'toe end'); ok(toe.every((x) => x.e.quality <= 0.35), `off the toe (${toe.length}): never over 0.35`); }
{ // left alone, does it do what was said of it? (a ball a fielder got to proves nothing either way)
  const six = all.filter((x) => x.e.isProjectedSix), free6 = six.filter((x) => !x.touched), other = all.filter((x) => !x.e.isProjectedSix && x.runs === 6 && !x.touched);
  ok(six.length > 25 && free6.every((x) => x.runs === 6), `called six ${six.length} times: nobody got to ${free6.length} of them, and all of those went for six`); ok(other.length === 0, 'and no six came unannounced');
  const four = all.filter((x) => x.e.isProjectedFour); ok(four.length > 30 && four.filter((x) => x.runs === 4).length / four.length > 0.9, `called four ${four.length} times, right ${pc(four.filter((x) => x.runs === 4).length, four.length)} of them`); ok(!all.some((x) => x.e.isProjectedSix && x.e.isProjectedFour), 'never both'); }
{ const hard = all.filter((x) => !x.e.isEdge && x.e.quality >= 0.85 && x.e.exitSpeed >= 30); ok(hard.length / all.length > 0.04 && hard.length / all.length < 0.45, `${pc(hard.length, all.length)} of contacts are clean and hard enough to stop the clock: the best of them, not every one (quality 0.85, 30 m/s)`); }
