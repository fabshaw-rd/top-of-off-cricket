['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
const seed = 1;
const rng = CK.util.makeRng(seed);
const m = new CK.Match({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: 'flat', auto: true });
const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
m.setBowler(m.suggestBowler(rng));
sim.newBall(m.ballCtx());
const orig = sim.newTrajectory.bind(sim);
sim.newTrajectory = function (reason) {
  orig(reason);
  const p = this.primary, b = this.ball;
  console.log(`t=${this.t.toFixed(3)} newTraj(${reason}) ball(${b.x.toFixed(2)},${b.y.toFixed(2)},${b.z.toFixed(2)}) v=(${b.vx.toFixed(1)},${b.vy.toFixed(1)},${b.vz.toFixed(1)}) roll=${b.rolling} samples=${this.traj.s.length} primary=${p.label} @(${p.x.toFixed(2)},${p.z.toFixed(2)}) v=${p.v.toFixed(1)} react=${p.react.toFixed(2)} icpt=${JSON.stringify(p.icpt)}`);
};
let g = 0; while (sim.phase !== 'dead' && g++ < 100000) sim.update(1 / 240);
