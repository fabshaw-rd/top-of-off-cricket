require('../src/core/util.js'); require('../src/core/physics.js');
const { physics: P, F } = globalThis.CK;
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
