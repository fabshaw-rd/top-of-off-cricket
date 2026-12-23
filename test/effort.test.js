// The effort ball, the bowler's stamina, and the worn patches of the pitch.
import * as Core from '../src/core/index.js';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; }, near = (a, b, e) => Math.abs(a - b) < e, P = Core.patches, SZ = Core.F.STUMP_Z;
const SPIN = 6, PACE = 7;                                       // where a side keeps its off-spinner and its fast bowler
function set(o, who) { const m = new Core.Match(Object.assign({ seed: 3, format: 't20', user: 'PAK', opp: 'IND', userBatsFirst: false, difficulty: 'medium', pitch: 'flat', noRain: true }, o)), sim = new Core.Sim({ rng: m.rng, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 }); m.setBowler(m.bowlTeam.players[who].id); sim.newBall(m.ballCtx()); return { m, sim }; }
// bowl one: effort or not, let go at `press` on the meter (or where the green is), aimed where asked
function bowl({ m, sim }, o) { o = o || {}; sim.setVar(o.v || 0); if (o.aim) sim.aim = Object.assign({}, o.aim); if (o.effort) sim.setEffort(true); sim.bowlStart(); const at = o.press || (sim.meter.lo + 1) / 2; let g = 0; while (sim.phase !== 'dead' && g++ < 200000) { if (sim.phase === 'runup' && sim.meter.u >= at) sim.bowlPress(); sim.step(); } sim.events.length = 0; return sim.outcome; }

// ---- what it gives
const kmh = (e, v) => { const g = set({}, PACE); return bowl(g, { effort: e, v }).kmh; };
ok(near(kmh(true, 0) - kmh(false, 0), 7, 0.01), `a quick bowler's effort ball is 7 km/h faster (${kmh(false, 0).toFixed(1)} and ${kmh(true, 0).toFixed(1)})`);
ok(near(kmh(true, 4), kmh(false, 4), 0.01), 'his slower ball gets no faster');
const revs = (who, e, v) => { const g = set({}, who); bowl(g, { effort: e, v }); const s = g.sim.spec; return Math.hypot(s.wx, s.wy, s.wz); };
ok(near(revs(SPIN, true, 0) / revs(SPIN, false, 0), 1.18, 0.001) && near(revs(PACE, true, 3) / revs(PACE, false, 3), 1.18, 0.001), 'a spinner gets 18% more on the ball, and so does a cutter');
// ---- what it costs
{ const { sim } = set({}, PACE), was = 1 - sim.meter.lo; sim.setEffort(true); ok(near((1 - sim.meter.lo) / was, 0.75, 1e-9), 'the green is a quarter narrower'); sim.setEffort(false); ok(near(1 - sim.meter.lo, was, 1e-9), 'and as wide as before when he thinks better of it'); }
{ const q = (e, press) => { const g = set({}, PACE); bowl(g, { effort: e, press }); return g.sim.meter.q; }; ok(q(false, 0.94) === 1 && q(true, 0.94) < 1 && q(true, 0.96) === 1, 'a release that was just good enough no longer is'); ok(q(true, 0.8) < q(false, 0.8), 'and a poor one is worse'); }
{ const g = set({}, PACE), left = [g.m.staminaOf(g.m.inn.bowler)], can = [];
  for (let i = 0; i < 4; i++) { can.push(g.sim.canEffort()); g.m.apply(bowl(g, { effort: true, aim: { x: 0.25, z: SZ - 6.3 } })); left.push(g.m.staminaOf(g.m.inn.bowler)); g.sim.newBall(g.m.ballCtx()); }
  ok(left.join() === '1,0.65,0.3,0.3,0.3' && can.join() === 'true,true,false,false', 'two in an over, a bit over a third of him each: ' + left.join(', '));
  const back = Core.Match.fromJSON(JSON.parse(JSON.stringify(g.m))); ok(back.staminaOf(back.inn.bowler) === 0.3, 'saved with the match');
  while (g.m.inn.bowler) { g.m.apply(bowl(g, {})); if (g.m.inn.bowler) g.sim.newBall(g.m.ballCtx()); } g.m.setBowler(g.m.bowlTeam.players[SPIN].id); ok(g.m.staminaOf(g.m.inn.bowler) === 1, 'a new over: a full tank'); }
{ const g = set({}, PACE); g.sim.setEffort(true); g.sim.newBall(g.m.ballCtx()); ok(!g.sim.meter.effort && g.sim.stamina === 1, 'nothing is spent until the ball goes: a change of field gives it back'); }
{ const g = set({ userBatsFirst: true }, PACE); ok(!g.sim.setEffort(true) && !g.sim.canEffort(), 'only a bowler who is being played by somebody can be asked'); }
// ---- what it does to the man at the other end, by many balls each way
{ const many = (e) => { let r = 0, late = 0, n = 0; for (let i = 1; i <= 500; i++) { const g = set({ seed: i }, PACE), o = bowl(g, { effort: e, aim: { x: 0.24, z: SZ - 6.2 } }); r += o.total; if (o.shot) { n++; if (/ate/.test(o.shot.label)) late++; } } return { r: r / 500 * 6, late: late / n }; }, a = many(false), b = many(true); ok(b.late > a.late * 1.5 && b.r < a.r, `computer batsmen are hurried by it: late on ${(100 * b.late).toFixed(0)}% of their strokes instead of ${(100 * a.late).toFixed(0)}%, ${b.r.toFixed(1)} runs an over instead of ${a.r.toFixed(1)}`); }

// ---- the patches
ok(P.help(0) === 0 && P.help(2) === 0 && near(P.help(3), 0.15, 1e-9) && near(P.help(5), 0.20, 1e-9) && near(P.help(7), 0.25, 1e-9) && near(P.help(60), 0.25, 1e-9), 'three balls make a worn patch: 15% more, rising to 25% at seven');
{ const a = P.ground(0.4, 4.6, 1, 1), b = P.ground(0.4, 4.6, -1, 1), c = P.ground(-0.4, 4.6, 1, -1); ok(P.at(...a) === P.at(...c) && P.at(...a) !== P.at(...b), 'a patch stays where it is for a left-hander, and the other end of the pitch is another place'); ok(P.at(1.7, 0) < 0 && P.at(0, 10.3) < 0 && P.at(-1.6, -10.1) >= 0, 'only on the pitch'); }
{ const g = set({ user: 'IND', opp: 'PAK' }, SPIN), aim = { x: 0.25, z: SZ - 4.5 }; const seen = []; for (let i = 0; i < 6; i++) { const o = bowl(g, { aim }); seen.push(g.sim.landsOn); g.m.apply(o); if (g.m.inn.bowler) g.sim.newBall(g.m.ballCtx()); }
  const all = g.m.patches.reduce((a, n) => a + n, 0); ok(all === 6, `six balls, six marks (${seen.join(', ')} had been there before)`); const j = JSON.parse(JSON.stringify(g.m)); ok(Core.Match.fromJSON(j).patches.join() === g.m.patches.join() && j.patches.length <= 12, 'saved with the match, in a few numbers'); delete j.patches; ok(Core.Match.fromJSON(j).patches.every((n) => n === 0), 'a match saved before there were patches starts with a clean pitch'); }
// the same ball on the same spot, by how often the spot has been hit: it lands in the same place, turns that much more, and its bounce strays that much further
{ const ball = (n, who) => { const g = set({}, who), c = g.m.ballCtx(); c.patches = P.make().fill(n); g.sim.newBall(c); g.sim.setVar(0); g.sim.aim = { x: 0.3, z: SZ - 4.5 }; g.sim.bowlStart(); while (g.sim.phase === 'runup') { if (g.sim.meter.u >= 0.96) g.sim.bowlPress(); g.sim.step(); } const T = g.sim.dTraj.s, fb = g.sim.dTraj.firstBounce, i = T.findIndex((s) => s.b > 0); return { x: fb.x, z: fb.z, turn: T[i].vx - T[i - 1].vx, lift: g.sim.launch.lift, worn: g.sim.worn }; };
  const a = ball(0, SPIN), b = ball(3, SPIN), c = ball(9, SPIN), f0 = ball(0, PACE), f = ball(9, PACE);
  ok(near(a.x, b.x, 1e-6) && near(a.z, c.z, 1e-6), 'the ball comes down where it would have'); ok(near(b.turn / a.turn, 1.15, 0.003) && near(c.turn / a.turn, 1.25, 0.003), `turn off the pitch ${(100 * (b.turn / a.turn - 1)).toFixed(1)}% up at three, ${(100 * (c.turn / a.turn - 1)).toFixed(1)}% at nine`);
  ok(near(b.lift / a.lift, 1.15, 1e-6) && near(c.lift / a.lift, 1.25, 1e-6), 'and as much more to go wrong in the bounce'); ok(f.worn === 0 && near(f.turn, f0.turn, 1e-9), 'the quick bowlers get nothing from it'); }
