import * as P from '../src/core/physics.js';
import * as B from '../src/core/batting.js';
import * as U from '../src/core/util.js';
import { F } from '../src/core/util.js';
const env = { pitch: P.SURF.flat, outfield: P.OUTFIELD };
function delivery(speed, L, tx, tpl) {
  const p0 = { x: 0.5, y: 2.1, z: -8.75 };
  const t = Object.assign(P.newBall(), { wx: -85 }, tpl || {});
  const Lc = P.solveLaunch(p0, tx, F.STUMP_Z - L, speed, t, env);
  const b = Object.assign(P.newBall(), t, { x: p0.x, y: p0.y, z: p0.z, vx: Lc.vx, vy: Lc.vy, vz: Lc.vz });
  return P.simulate(b, env, { maxT: 3, every: 1, stopZ: 24 });
}
function fly(res) {
  const b = Object.assign(P.newBall(), { x: res.P.x, y: res.P.y, z: res.P.z, vx: res.vOut.x, vy: res.vOut.y, vz: res.vOut.z });
  const tr = P.simulate(b, env, { maxT: 25, every: 4 });
  const fb = tr.firstBounce, e = tr.end;
  return { carry: fb ? Math.hypot(fb.x - res.P.x, fb.z - res.P.z) : 0, total: Math.hypot(e.x - res.P.x, e.z - res.P.z) };
}
const zero = () => 0; zero.gauss = () => 0; zero.chance = () => false;   // no randomness: dead centre of the bat
function show(label, traj, dir, type, tau, bat) {
  bat = bat || { skill: 0.85, power: 1.0, xs: 0 };
  const ci = B.contactInfo(traj, bat.xs);
  const W = 0.07 * (type === 'defend' ? 1.5 : 1) * (1 - 0.35 * ci.yk);
  const t0 = ci.c.t - B.T_SWING + tau * W;
  const r = B.planShot(traj, { t0, dir, type }, bat, { W: 0.07 }, zero);
  if (r.kind !== 'hit') { console.log(label.padEnd(30), r.shot.padEnd(22), r.label.padEnd(10), r.kind, r.why || ''); return; }
  const o = r.vOut; const az = Math.atan2(o.x, -o.z) / U.DEG, el = Math.atan2(o.y, Math.hypot(o.x, o.z)) / U.DEG;
  const f = fly(r);
  console.log(label.padEnd(30), r.shot.padEnd(22), r.label.padEnd(10), `az ${az.toFixed(0).padStart(4)}° el ${el.toFixed(0).padStart(3)}° exit ${(r.exit*3.6).toFixed(0).padStart(3)} km/h  carry ${f.carry.toFixed(0).padStart(3)} m  total ${f.total.toFixed(0).padStart(3)} m  s=${r.s.toFixed(2)} foot=${r.foot} dx=${(r.P.x).toFixed(2)} y=${r.P.y.toFixed(2)}`);
}
const good = delivery(36, 6.3, 0.3), full = delivery(36, 3.2, 0.3), short = delivery(38, 10.5, 0.3), legside = delivery(36, 5.5, -0.25), wideoff = delivery(36, 6, 0.85), spin = delivery(23.5, 4.4, 0.3, { wx: 70, wy: 56, wz: 180 }), york = delivery(38, 1.0, 0.1);
console.log('== perfect timing, every direction, good-length ball outside off');
for (const d of ['U', 'UO', 'O', 'DO', 'UL', 'L', 'DL', null]) show('good len stroke ' + d, good, d, 'stroke', 0);
console.log('== lofted'); for (const d of ['U', 'UO', 'UL', 'L']) show('full loft ' + d, full, d, 'loft', 0);
console.log('== short ball'); for (const d of ['U', 'O', 'DO', 'UL', 'L', 'DL']) show('short stroke ' + d, short, d, 'stroke', 0);
for (const d of ['O', 'UL', 'L']) show('short loft ' + d, short, d, 'loft', 0);
console.log('== leg-side ball'); for (const d of ['UL', 'L', 'DL', 'UO']) show('legside stroke ' + d, legside, d, 'stroke', 0);
console.log('== wide outside off'); for (const d of ['UO', 'O', 'DO', 'U']) show('wide stroke ' + d, wideoff, d, 'stroke', 0);
console.log('== spinner'); for (const d of ['U', 'UO', 'L']) show('spin stroke ' + d, spin, d, 'stroke', 0); show('spin loft U', spin, 'U', 'loft', 0); show('spin loft UL', spin, 'UL', 'loft', 0);
console.log('== yorker'); show('yorker stroke U', york, 'U', 'stroke', 0); show('yorker loft U', york, 'U', 'loft', 0);
console.log('== defend'); show('good defend', good, null, 'defend', 0);
console.log('== timing sweep: cover drive (stroke) and lofted straight (full ball) and pull');
for (const tau of [-1.6, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.6]) show('cover drive tau=' + tau, good, 'UO', 'stroke', tau);
for (const tau of [-1.6, -1, -0.6, -0.3, 0, 0.3, 0.6, 1, 1.6]) show('loft straight tau=' + tau, full, 'U', 'loft', tau);
for (const tau of [-1.6, -1, -0.5, 0, 0.5, 1, 1.6]) show('pull tau=' + tau, short, 'UL', 'stroke', tau);
console.log('== power hitter loft'); show('full loft U power 1.08', full, 'U', 'loft', 0, { skill: 0.85, power: 1.08, xs: 0 }); show('short loft pull 1.08', short, 'UL', 'loft', 0, { skill: 0.85, power: 1.08, xs: 0 });
// edge / miss rates with real randomness
const rng = U.makeRng(7);
function rates(label, traj, dir, type, tauSigma, skill) {
  const N = 4000; const c = { hit: 0, edge: 0, miss: 0 };
  const ci = B.contactInfo(traj, 0);
  for (let i = 0; i < N; i++) { const t0 = ci.c.t - B.T_SWING + rng.gauss() * tauSigma * 0.07; const r = B.planShot(traj, { t0, dir, type }, { skill, power: 1, xs: 0 }, { W: 0.07 }, rng); c[r.kind]++; }
  console.log(label.padEnd(44), `hit ${(100*c.hit/N).toFixed(1)}%  edge ${(100*c.edge/N).toFixed(1)}%  miss ${(100*c.miss/N).toFixed(1)}%   (M=${ci.M.toFixed(2)})`);
}
console.log('== contact rates');
rates('good len, cover drive, tau sd 0.3, skill .85', good, 'UO', 'stroke', 0.3, 0.85);
rates('good len, cover drive, tau sd 0.7, skill .85', good, 'UO', 'stroke', 0.7, 0.85);
rates('good len, cover drive, tau sd 1.0, skill .85', good, 'UO', 'stroke', 1.0, 0.85);
rates('good len, cover drive, tau sd 0.7, skill .40', good, 'UO', 'stroke', 0.7, 0.40);
rates('good len, loft straight, tau sd 0.7, skill .85', good, 'U', 'loft', 0.7, 0.85);
rates('good len, defend, tau sd 0.7, skill .85', good, null, 'defend', 0.7, 0.85);
rates('good len, wrong shot (pull L), tau sd .5', good, 'L', 'stroke', 0.5, 0.85);
const swing = delivery(35, 6, 0.3, { swing: 0.25 }), cut = delivery(35, 6, 0.3, { seamKick: 2.2 });
rates('outswinger, cover drive, tau sd 0.5', swing, 'UO', 'stroke', 0.5, 0.85);
rates('big seam movement, drive, tau sd 0.5', cut, 'U', 'stroke', 0.5, 0.85);
rates('off break, drive, tau sd 0.5', spin, 'U', 'stroke', 0.5, 0.85);
rates('yorker, drive, tau sd 0.5', york, 'U', 'stroke', 0.5, 0.85);
