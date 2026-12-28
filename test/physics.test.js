import * as P from '../src/core/physics.js';
import * as AI from '../src/core/ai.js';
import { F } from '../src/core/util.js';
const env = { pitch: P.SURF.flat, outfield: P.OUTFIELD };
const kmh = v => (v*3.6).toFixed(1);
function deliver(label, speed, tz, tx, tpl, envx) {
  envx = envx || env;
  const p0 = { x: 0.5, y: 2.08, z: -8.75 };
  const t = Object.assign(P.newBall(), tpl || {});
  const L = P.solveLaunch(p0, tx, tz, speed, t, envx);
  const b = Object.assign(P.newBall(), t, { x: p0.x, y: p0.y, z: p0.z, vx: L.vx, vy: L.vy, vz: L.vz });
  const tr = P.simulate(b, envx, { maxT: 3, every: 1, stopZ: 22 });
  const fb = tr.firstBounce;
  const atBat = P.atZ(tr, 8.0), atSt = P.atZ(tr, F.STUMP_Z), atK = P.atZ(tr, 21);
  const pre = P.atT(tr, fb ? fb.t - 0.004 : 0), post = P.atT(tr, fb ? fb.t + 0.01 : 0);
  const turn = (Math.atan2(post.vx, post.vz) - Math.atan2(pre.vx, pre.vz)) * 180/Math.PI;
  console.log(label.padEnd(26), 'rel', kmh(speed), 'err', L.err.toFixed(3), '| bounce', fb ? `x=${fb.x.toFixed(2)} z=${fb.z.toFixed(2)} t=${fb.t.toFixed(3)}` : 'none',
    '| at bat t=' + atBat.t.toFixed(3), 'x=' + atBat.x.toFixed(2), 'y=' + atBat.y.toFixed(2), 'v=' + kmh(Math.hypot(atBat.vx, atBat.vy, atBat.vz)),
    '| stumps x=' + atSt.x.toFixed(2), 'y=' + atSt.y.toFixed(2), '| keeper y=' + atK.y.toFixed(2), '| turn', turn.toFixed(1) + '°');
}
console.log('--- pace, flat pitch (target x=0.25)');
deliver('140 good length (L=6.3)', 38.9, 10.06-6.3, 0.25, {wx:-90});
deliver('140 full (L=3)', 38.9, 10.06-3, 0.25);
deliver('140 yorker (L=1)', 38.9, 10.06-1, 0.1);
deliver('140 short (L=10)', 38.9, 10.06-10, 0.25, {wx:-90});
deliver('140 bouncer (L=12)', 38.9, 10.06-12, 0.1, {wx:-90});
deliver('125 good length', 34.7, 10.06-6.3, 0.25);
deliver('125 outswing Cs=.25', 34.7, 10.06-5.5, 0.25, { swing: 0.25, wx: -80 });
deliver('125 inswing Cs=-.25', 34.7, 10.06-5.5, 0.25, { swing: -0.25, wx: -80 });
deliver('off cutter', 34, 10.06-6, 0.3, { wz: 95, wx: 20 });
console.log('--- spin');
const offb = { wx: 0.35*200, wy: 0.28*200, wz: 0.9*200 };
const legb = { wx: 0.35*215, wy: -0.28*215, wz: -0.9*215 };
deliver('off break flat', 23.5, 10.06-4.4, 0.3, offb);
deliver('off break dusty', 23.5, 10.06-4.4, 0.3, offb, { pitch: P.SURF.dusty, outfield: P.OUTFIELD });
deliver('leg break flat', 22.5, 10.06-4.4, -0.1, legb);
deliver('leg break dusty', 22.5, 10.06-4.4, -0.1, legb, { pitch: P.SURF.dusty, outfield: P.OUTFIELD });
deliver('top spinner', 24, 10.06-4.4, 0.2, { wx: 200 });
console.log('--- hits: carry (first bounce distance) and total roll');
function hit(speed, elevDeg) {
  const b = Object.assign(P.newBall(), { x: 0, y: 0.6, z: 8, vx: 0, vy: speed*Math.sin(elevDeg*Math.PI/180), vz: -speed*Math.cos(elevDeg*Math.PI/180) });
  const tr = P.simulate(b, env, { maxT: 25, every: 4 });
  const fb = tr.firstBounce; const end = tr.end;
  return { carry: fb ? Math.hypot(fb.x, fb.z - 8) : 0, hang: fb ? fb.t : 0, total: Math.hypot(end.x, end.z - 8), tEnd: end.t };
}
for (const [v, e] of [[38,30],[35,30],[32,30],[30,35],[27,30],[24,30],[38,42],[26,-2],[20,-2],[14,-2],[10,-2],[6,-2]]) {
  const h = hit(v, e);
  console.log(`exit ${kmh(v)} km/h @${e}°  carry ${h.carry.toFixed(1)} m  hang ${h.hang.toFixed(2)} s  total ${h.total.toFixed(1)} m in ${h.tEnd.toFixed(1)} s`);
}
console.log('--- throws');
for (const D of [10, 25, 45, 65]) { const sp = Math.min(33, 19 + 0.3*D); const th = P.solveThrow({x:D,y:1.7,z:0}, 0, 0.8, 0, sp); console.log(`throw ${D} m at ${sp.toFixed(1)} m/s: t=${th.t.toFixed(2)} s reach=${th.reach} vy=${th.vy.toFixed(1)}`); }
// ---- the state of the ball, and what it does in the air. These have limits, and fail the run when they are not kept
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; }, state = P.ballCondition, R = P.REVERSE;
console.log('--- the ball getting old');
{ const n = state(0, 1); ok(n.shine === 1 && n.scuff === 0, 'a new ball shines and has no mark on it');
  let steady = true, jump = 0; for (const w of [0.5, 0.75, 1, 1.5, 2]) for (let i = 1; i <= 480; i++) { const a = state((i - 1) / 6, w), b = state(i / 6, w); steady = steady && b.shine < a.shine && b.scuff > a.scuff && b.shine > 0 && b.scuff < 1; jump = Math.max(jump, a.shine - b.shine, b.scuff - a.scuff); }
  ok(steady && jump < 0.03, `then every ball takes a little of the shine and adds a little to the scuffing, never more than ${jump.toFixed(3)} at a time`);
  const at = (s, o) => state(o, P.SURF[s].wear); ok(at('dusty', 5).shine < at('flat', 5).shine && at('flat', 5).shine < at('green', 5).shine && at('dusty', 5).scuff > at('flat', 5).scuff && at('flat', 5).scuff > at('green', 5).scuff, `after five overs the shine is ${['green', 'flat', 'dusty'].map((s) => s + ' ' + at(s, 5).shine.toFixed(2)).join(', ')}`); }
// how far a ball strays from the line it set out on by the time it lands on a full length, in cm; + is the way it was meant to swing
const stray = (cs, kmh) => { const p0 = { x: 0.5, y: 2.08, z: -8.75 }, t = Object.assign(P.newBall(), { swing: cs, wx: -85 }), L = P.solveLaunch(p0, 0.25, F.STUMP_Z - 5.5, kmh / 3.6, t, env), go = (s) => P.simulate(Object.assign(P.newBall(), t, { swing: s }, p0, { vx: L.vx, vy: L.vy, vz: L.vz }), env, { maxT: 3, every: 1 }).firstBounce.x; return (go(cs) - go(0)) * 100; };
const CS = 0.27 * 0.6, swung = (c, kmh, w) => stray(P.swingOf(CS, c, kmh / 3.6, w).cs, kmh);                    // a fast bowler's outswinger
console.log('--- swing');
{ const a = stray(P.swingOf(0.27, P.NEW, 131 / 3.6).cs, 131), all = [0, 2, 5, 10, 15, 21].map((o) => swung(state(o, 1), 128));
  ok(a > 25 && a < 60, `the swing bowler's best with a new ball, 131 km/h: ${a.toFixed(0)} cm`); ok(all.every((x, i) => !i || x < all[i - 1]) && all[5] > 0.4 * all[0] && all[5] < 0.7 * all[0], `it goes with the shine: ${all.map((x) => x.toFixed(0)).join(', ')} cm after 0, 2, 5, 10, 15 and 21 overs`); }
{ const old = state(40, 1), lock = (o) => P.reversal(Object.assign({ shine: 0.1, scuff: 0.9 }, o), o.v || 40); ok(lock({}) > 0 && lock({ shine: 0.35 }) === 0 && lock({ scuff: 0.6 }) === 0 && lock({ v: 132 / 3.6 }) === 0 && lock({ v: 131 / 3.6 }) === 0 && lock({ v: 133 / 3.6 }) > 0, 'reverse needs all three: the shine under 0.35, the scuffing over 0.6, and more than 132 km/h');
  const first = (w) => { let o = 0; while (!P.reversal(state(o, w), 38)) o += 1 / 6; return o; }, from = [P.SURF.dusty.wear, P.SURF.flat.wear, P.SURF.green.wear, P.SURF.flat.wear * P.WEAR.red].map(first);
  ok(from[0] > 12 && from[0] < 18 && from[1] > 18 && from[1] < 26 && from[2] > 26 && from[2] < 34 && from[3] > 28 && from[3] < 40, `it starts after ${from.map((x) => x.toFixed(0)).join(', ')} overs: dusty, flat, green, and a red ball on a flat one`);
  const r = [134, 138, 142, 148].map((v) => swung(old, v)); ok(r.every((x) => x < -5 && x > -30) && swung(old, 128) > 0, `with a 40-over ball the outswinger comes in: ${r.map((x) => x.toFixed(0)).join(', ')} cm at 134, 138, 142 and 148 km/h, and still goes out at 128`);
  ok(Math.abs(swung(old, 142, { reverse: 0.6 })) < Math.abs(swung(old, 142)) && swung(old, 142, { reverse: 0 }) > 0, 'less of it on a grey day, none in the dew');
  let worst = 0; for (let o = 0; o <= 90; o += 1) for (const w of [0.5, 1, 1.5, 2]) for (const v of [100, 120, 131, 133, 140, 150, 158]) for (const sky of [undefined, { swing: 1.45, reverse: 1.9 }]) worst = Math.max(worst, Math.abs(stray(P.swingOf(0.27, state(o, w), v / 3.6, sky).cs, v))); ok(worst < 75, `nothing swings further than ${worst.toFixed(0)} cm, whatever the ball, the day and the pace`); }
// ---- a turning ball in the air: a = C (w x v), and all that comes of it
console.log('--- spin in the air');
{ const one = (w, v, o) => { const b = Object.assign(P.newBall(), { y: 30, wx: w[0], wy: w[1], wz: w[2], vx: v[0], vy: v[1], vz: v[2] }, o); P.stepBall(b, env, P.H); return [b.vx, b.vy, b.vz]; }, push = (w, v, o) => { const a = one(w, v, o), z = one([0, 0, 0], v, o); return a.map((x, i) => (x - z[i]) / P.H); }, len = (a) => Math.hypot(...a), dot = (a, b) => a.reduce((s, x, i) => s + x * b[i], 0), cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  let off = 0, share = [9, 0]; for (const w of [[90, 0, 0], [0, 80, 0], [0, 0, 100], [60, -50, -90], [-85, 10, 25], [30, 70, -20]]) for (const v of [[0, -1, 22], [1.5, 2, 36], [-14, 9, -20], [3, -8, 30]]) { const a = push(w, v), c = cross(w, v), k = len(a) / len(c); off = Math.max(off, Math.acos(Math.min(1, dot(a, c) / len(a) / len(c))) * 57.3); share = [Math.min(share[0], k), Math.max(share[1], k)]; }
  ok(off < 1.5 && share[1] / share[0] < 1.03, `whatever it turns about and however it is going, the push is at right angles to both (within ${off.toFixed(1)} degrees), and in proportion to them`); }
const bowl = (type, k, pace, o, spin) => { const b = AI.makeSpec({ type, pace, spin: 1, swing: 0.7, skill: 1 }, k, { x: 0.1, z: o && o.z !== undefined ? o.z : F.STUMP_Z - 4.5 }, 1, Object.assign(() => 0.5, { gauss: () => 0, chance: () => false }), 0, 1, 1), p0 = { x: 0.55, y: 2.05, z: -8.85 }, t = Object.assign(P.newBall(), { wx: b.wx, wy: b.wy, wz: b.wz, grip: P.airGrip(o && o.ball || P.NEW, b.scr), air: o && o.air || 1 }), L = P.solveLaunch(p0, b.tx, b.tz, b.speed, t, o && o.env || env);
  const fly = (w) => P.simulate(Object.assign(P.newBall(), t, w, p0, { vx: L.vx, vy: L.vy, vz: L.vz }), o && o.env || env, { maxT: 3, every: 1, stopZ: 22 }), a = fly({}), z = fly({ wx: 0, wy: 0, wz: 0 }), f = a.firstBounce, g = z.firstBounce, fall = (tr, t) => { const s = P.atT(tr, t - 0.004); return Math.atan2(-s.vy, Math.hypot(s.vx, s.vz)) * 57.3; }, way = (tr, t) => { const s = P.atT(tr, t); return Math.atan2(s.vx, s.vz) * 57.3; };
  const T = Math.min(f.t, g.t) - 0.005, half = (P.atT(a, T / 2).x - P.atT(z, T / 2).x) / (P.atT(a, T).x - P.atT(z, T).x); return { drift: (P.atT(a, T).x - P.atT(z, T).x) * 100, short: g.z - f.z, steeper: fall(a, f.t) - fall(z, g.t), half, turn: way(a, f.t + 0.01) - way(a, f.t - 0.005), keeper: P.atZ(a, 21).y - P.atZ(z, 21).y }; };
{ const leg = bowl('legspin', 0, 22.5), off = bowl('offspin', 0, 23.5), top = bowl('legspin', 2, 22.5), dusty = { env: { pitch: P.SURF.dusty, outfield: P.OUTFIELD } }, legD = bowl('legspin', 0, 22.5, dusty); console.log('     ', Object.entries({ leg, off, top }).map(([k, r]) => `${k}: drifts ${r.drift.toFixed(0)} cm, lands ${r.short.toFixed(2)} m shorter, ${r.steeper.toFixed(1)} degrees steeper, turns ${r.turn.toFixed(1)}`).join(' | '));
  ok(leg.drift < -18 && leg.drift > -45 && leg.short > 0.6 && leg.steeper > 0.5, `a leg break drifts in ${(-leg.drift).toFixed(0)} cm on its way, and drops ${leg.short.toFixed(2)} m shorter and ${leg.steeper.toFixed(1)} degrees steeper than the same ball, let go the same way, with no spin on it`);
  ok(leg.turn > 2.5 && leg.half < 0.35, `then it bites and goes the other way, ${leg.turn.toFixed(1)} degrees; and it all comes late: ${(leg.half * 100).toFixed(0)}% of the drift in the first half of its flight`); ok(off.drift > 18 && off.turn < -2.5, 'an off break does the same the other way about'); ok(top.short > 1.6 * leg.short && Math.abs(top.drift) < 12, `a top spinner drops the most: ${top.short.toFixed(2)} m`);
  ok(legD.turn > 1.4 * leg.turn, `on dust it turns ${legD.turn.toFixed(1)} degrees`);
  const old = bowl('legspin', 0, 22.5, { ball: { shine: 0.1, scuff: 0.8 } }), hot = bowl('legspin', 0, 22.5, { air: 0.97 }), cold = bowl('legspin', 0, 22.5, { air: 1.03 }); ok(old.drift < leg.drift * 1.1 && old.short > leg.short * 1.1 && Math.abs(cold.drift) > Math.abs(hot.drift), `rough leather holds the air better than lacquer (${(-old.drift).toFixed(0)} cm), thick air better than thin (${(-cold.drift).toFixed(1)} and ${(-hot.drift).toFixed(1)})`); }
{ const bouncer = bowl('fast', 2, 38.5, { z: F.STUMP_Z - 11.2 }), slow = bowl('fast', 4, 38.5, { z: F.STUMP_Z - 5 }), seam = bowl('fast', 2, 38.5, { z: F.STUMP_Z - 5 }); ok(bouncer.keeper > 0.25 && seam.short < -0.4, `back spin holds a quick ball up: a bouncer gets to the keeper ${(bouncer.keeper * 100).toFixed(0)} cm higher than it would without`);
  ok(slow.short > 0.8 && slow.steeper > 0.7, `the slower ball, its seam scrambled, drops ${slow.short.toFixed(2)} m shorter and ${slow.steeper.toFixed(1)} degrees steeper than one that does not turn`); }
{ const b = Object.assign(P.newBall(), { y: 2, vz: 23, wx: 100, wy: -80, wz: -180 }); const w0 = Math.hypot(b.wx, b.wy, b.wz); for (let i = 0; i < 100; i++) P.stepBall(b, env, P.H); const k = Math.hypot(b.wx, b.wy, b.wz) / w0; ok(k > 0.98 && k < 1, `it keeps its spin in the air, all but ${((1 - k) * 100).toFixed(1)}% in 10 metres`); }
