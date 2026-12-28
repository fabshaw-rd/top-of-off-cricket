// A stroke that a real batsman played on film, given to ours: all of it, from how he waits for the ball to how he holds the finish.
//
// A filmed stroke is a capture (clips.js, takes; made by tools/anim/film) of the whole man sixty times a second, and of his bat. It was played
// at another ball. So first it is worked out how he would have had to play it at this one (fitTo): how far round his stride and his shoulders go
// towards where he is hitting it (psi), how much further he steps, leans and reaches (slide, step, lean), how much less he bends for one that has
// come up (lift). All that goes into his stride, while the boot he steps with is in the air, so that it lands where it is meant to and stays there,
// and the other one stays where it stands. (Forward, he steps with the front boot. Back, with the back one, and draws the front one after it: the
// clip's events say which, and when.) What is left over, some centimetres and degrees, his hands give as the bat comes down, and when the ball
// is there the bat is exactly where the engine has it. His hands never leave the handle: the arms are solved on to it in every picture.
//
// Everything is in his own axes (body space, a man of 1 x 1): +x towards the bowler, +y up, +z the off side.
// view.js says each frame what he is doing, in r.film, and this does the rest: before() ahead of the frame's posing, step() after it.
import * as THREE from 'three';
import { clamp, lerp, smooth, DEG } from '../core/util.js';
import { Clips } from './clips.js';
import { Arms } from './arms.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, UP = new V3(0, 1, 0), ONE = new Quat();
const BLADE = 0.73, HANDS = [-0.07, 0.06], LEVEL = 0.57; // from the middle of the grip: the toe; where each hand is; and where a ball is met that is hit across the line
const ON = 0.12, OFF = 0.15;                             // seconds: how long the hands take to bring the bat the last of the way on to this ball, and to let it go its own way again
const none = () => ({ psi: 0, slide: new V3(), step: new V3(), foot: new V3(), fpsi: 0, lean: new V3(), lift: 0, dG: new V3(), dQ: new Quat() });        // (step, psi: where the boots go and how they turn; foot, fpsi: the one he steps with)
const v1 = new V3(), v2 = new V3(), v3 = new V3(), v4 = new V3(), q1 = new Quat(), q2 = new Quat(), q3 = new Quat(), qTurn = new Quat(), qStep = new Quat(), mt = new THREE.Matrix4();
const fL = new V3(), fR = new V3(), qL = new Quat(), qR = new Quat(), bat = { G: new V3(), Q: new Quat() }, hold = { G: new V3(), B: new V3(), N: new V3() }, WHOLE = { root: true };
const when = (clip, f) => (f - clip.rel) / clip.fps;
const past = (x, soft) => soft * Math.log(1 + Math.exp(Math.min(40, x / soft)));

// up on the ball of a foot: the ankle this much higher, the ball of it where it was
const tip = { A: null, w: 0, x: new V3() };
function tiptoe(P, f, q, A, up) {
  if (A.toe < 0) return; q2.copy(q).multiply(q1.copy(P.R0[A.foot]).invert()); v2.subVectors(P.P0[A.toe], P.P0[A.foot]); const w = Math.min(0.7, up / Math.hypot(v2.x, v2.z)); tip.A = A; tip.w = w; tip.x.set(1, 0, 0).applyQuaternion(q2).setY(0).normalize();
  v2.applyQuaternion(q2); f.add(v2); q1.setFromAxisAngle(tip.x, w); q.premultiply(q1); f.sub(v2.applyQuaternion(q1));
}
// ---- the man in the film, c seconds from contact, playing it the way `a` says. Leaves the rig so posed, but for his arms, and the bat in `bat`
// (cl: the same for his legs, if they are further on in it than his arms are: he has gone forward, and the bat is still up)
const drawn = { on: false, x: 0, z: 0 }, LEGS = ['thigh', 'shin', 'foot', 'toe'], legs = { p: new V3(), q: Array.from({ length: 9 }, () => new Quat()) };
function body(r, clip, c, a, base, cl) {
  const P = r.proto, I = P.idx, B = r.bones, hi = I.hips, e = clip.events, back = !!e.back, lift = when(clip, e.lift), land = when(clip, e.land), F = P.film[clip.name], ahead = cl !== undefined && cl > c + 1e-4; if (!ahead) cl = c;
  if (ahead) { Clips.pose(r, clip, clip.relT + cl, 1, WHOLE); let k = 0; legs.p.copy(B[hi].position); legs.q[k++].copy(B[hi].quaternion); for (const A of [I.L, I.R]) for (const n of LEGS) { if (A[n] >= 0) legs.q[k].copy(B[A[n]].quaternion); k++; } }
  Clips.pose(r, clip, clip.relT + c, 1, WHOLE); if (ahead) { let k = 0; B[hi].position.copy(legs.p); B[hi].quaternion.copy(legs.q[k++]); for (const A of [I.L, I.R]) for (const n of LEGS) { if (A[n] >= 0) B[A[n]].quaternion.copy(legs.q[k]); k++; } } r.refresh(); for (const A of [I.L, I.R]) { r.ensure(A.foot); r.ensure(A.uarm); }
  fL.copy(r.Pw[I.L.foot]); qL.copy(r.Rw[I.L.foot]); fR.copy(r.Pw[I.R.foot]); qR.copy(r.Rw[I.R.foot]);
  // how much of it he has done: the boot he steps with goes while it is off the ground, the rest of him from just before that until he hits it. He turns about his back one
  const go = smooth((cl - lift + 0.05) / (0.03 - lift)), gf = smooth((cl - lift) / (land - lift)), far = back ? Math.hypot(a.step.x, a.step.z) : 0, l2 = back ? when(clip, e.lift2) - Math.min(0.12, 0.4 * far) : 0, g2 = back ? smooth((cl - l2) / (when(clip, e.land2) - l2)) : 0, pivot = F ? F.back : fR;
  qTurn.setFromAxisAngle(UP, a.psi * go);
  const h = B[hi].position; h.sub(pivot).applyQuaternion(qTurn).add(pivot).addScaledVector(a.slide, go); h.y += a.lift * go; B[hi].quaternion.premultiply(qTurn); r.refresh();
  const l = Math.hypot(a.lean.x, a.lean.z) * go * (1 - 0.75 * smooth((c - 0.06) / 0.30));          // (what he leaned over to reach it goes again once he has hit it)
  if (l > 1e-4) { v1.set(a.lean.z, 0, -a.lean.x).normalize(); for (const i of I.spine) r.bend(i, v1, l / 0.42 / I.spine.length); }
  for (let s = 0; s < 2; s++) { const g = s ? (back ? gf : 0) : back ? g2 : gf; if (!g) continue; const f = s ? fR : fL, st = !s === !back; qStep.setFromAxisAngle(UP, (st ? a.fpsi : a.psi) * g); f.sub(pivot).applyQuaternion(qStep).add(pivot).addScaledVector(st ? a.foot : a.step, g); (s ? qR : qL).premultiply(qStep); if (back && !s) f.y += Math.min(0.05, 0.2 * far) * Math.sin(Math.PI * g); else if (st && F && F.goes) f.y += Math.max(0, Math.min(0.06, 0.16 * Math.hypot(F.goes.x + a.foot.x, F.goes.z + a.foot.z)) - F.high) * Math.sin(Math.PI * g); }       // (and through the air, however low the film has it)
  // (a boot that is on its way is off the ground, if only just: in the films it is drawn across the grass a little before he picks it up)
  if (!back && F && F.go !== undefined) { const lo = 0.024 * smooth((cl - F.go) / 0.05) * (1 - smooth((cl - land + 0.06) / 0.06)); if (lo > 1e-4) { const A = I.L; v2.subVectors(P.P0[A.toe], P.P0[A.foot]).applyQuaternion(q2.copy(qL).multiply(q1.copy(P.R0[A.foot]).invert())); fL.y += past(lo - (fL.y + v2.y - P.P0[A.toe].y), 0.003); } }
  // a leg is only so long: for the one he stands on as he hits it his hips go down (off the back foot he goes up on his toes first), and the toe of the other one is dragged along
  for (let s = 0; s < 2; s++) {
    const A = s ? I.R : I.L, f = s ? fR : fL, L = 0.997 * (A.t1 + A.t2); r.ensure(A.thigh); const j = r.Pw[A.thigh], x = j.x - f.x, z = j.z - f.z, d = Math.hypot(x, z), y = j.y - f.y;
    if (!s === !back) {
      const over = y - Math.sqrt(Math.max(0.04, L * L - d * d)); if (over <= -0.03) continue; let m = past(over, 0.008);
      if (back) { const up = 0.06 * (1 - Math.exp(-m / 0.06)) * gf; if (up > 1e-4) { m -= up; tiptoe(P, f, s ? qR : qL, A, up); } } if (m > 1e-5) { h.y -= m; r.refresh(); }
    }
    else {
      // (going forward, or once the front one is down again behind a stroke off the back foot: up on the toe of it first, and only then does it come after him)
      const down = back ? smooth((cl - when(clip, e.land2)) / 0.08 + 1) : 1; let far = d, dx = x, dz = z, up = 0; if (down > 0) { up = down * Math.min(back ? 0.09 : 0.11, past(y - Math.sqrt(Math.max(4e-4, L * L - d * d)), 0.01)); if (up > 2e-3) { tiptoe(P, f, s ? qR : qL, A, up); dx = j.x - f.x; dz = j.z - f.z; far = Math.hypot(dx, dz); } else up = 0; }
      if (down > 0 && cl > 0) { const m = smooth(back ? cl / 0.05 : (cl - 0.06) / 0.16) * Math.min(0.06, past(j.y - f.y - Math.sqrt(Math.max(4e-4, L * L - far * far)), 0.008)); if (m > 1e-4) { h.y -= m; r.refresh(); r.ensure(A.thigh); } }      // (and what is left he makes up by not standing quite so tall)
      const h_ = j.y - f.y, over = far - Math.sqrt(Math.max(0.01, L * L - h_ * h_)); if (over > -0.05 && far > 1e-3) { const o = past(over, 0.012), m = o / far; f.x += dx * m; f.z += dz * m; if (drawn.on) { drawn.x = dx * m; drawn.z = dz * m; } if (back && !g2) f.y += 0.045 * smooth(o / 0.03); }       // (off the back foot it goes through the air: he hops back)
    }
  }
  r.legTo(I.L, fL, qL); r.legTo(I.R, fR, qR); if (tip.A) { r.bend(tip.A.toe, tip.x, -tip.w); tip.A = null; }
  // the bat: where it was from his shoulders, and as the ball comes on to it, where this one wants it
  r.ensure(I.L.uarm); r.ensure(I.R.uarm); Clips.batAt(clip, clip.relT + c, bat.Q, bat.G);
  bat.G.multiplyScalar(I.L.l1 + I.L.l2).applyQuaternion(qTurn).addScaledVector(r.Pw[I.L.uarm], 0.5).addScaledVector(r.Pw[I.R.uarm], 0.5); bat.Q.premultiply(qTurn);
  const w = c <= 0 ? smooth(1 + c / ON) : 1 - smooth(c / OFF); if (w > 0) { bat.G.addScaledVector(a.dG, w); bat.Q.premultiply(q1.copy(ONE).slerp(a.dQ, w)); }
  { const toe = bat.G.y + BLADE * v1.set(0, 1, 0).applyQuaternion(bat.Q).y; if (toe < 0.012 && Math.abs(c) > 0.012) bat.G.y += 0.012 - toe; }                            // (it does not dig up the pitch on the way)
  if (base) {                                              // he is not standing square to the pitch, but what he plays is
    q1.setFromAxisAngle(UP, base); h.applyQuaternion(q1); B[hi].quaternion.premultiply(q1); bat.G.applyQuaternion(q1); bat.Q.premultiply(q1); r.refresh();
  }
}
// His arms, both hands on that bat. How his elbows point and his hands lie on the handle goes with the film (tracks ElbowL, ElbowR: tools/anim/film/arms.js), or, while
// he comes into it or goes out of it, is on its way there from how it was: way[s] = { e: in the chest's axes, f }
const way = [0, 1].map(() => ({ e: new V3(), t: new V3(), f: 0 })), HW = [1, 1], NONE = none(), t4_ = [0, 0, 0, 0], chestQ = new Quat();
const chest = (r) => { const i = r.proto.idx.chest; r.ensure(i); return chestQ.copy(r.Rw[i]).multiply(q3.copy(r.proto.R0[i]).invert()); };
// room for his hands between the bat and his own shoulders, but for the moment he hits it (w: 0 then)
const spare = (r, w) => { if (w <= 0) return; const I = r.proto.idx; chest(r); r.ensure(I.head); r.ensure(I.L.uarm); r.ensure(I.R.uarm); Arms.bodyOf(chestQ, r.Pw[I.chest], r.Pw[I.head]); Arms.room(bat.G, hold.B.set(0, 1, 0).applyQuaternion(bat.Q), r.Pw[I.L.uarm], r.Pw[I.R.uarm], w); };
// (straight after body(), when his arms are still as the capture has them: t, which way his wrists are from his shoulders there)
function tracks(r, clip, c) { const I = r.proto.idx; chest(r); q3.copy(chestQ).invert(); for (let s = 0; s < 2; s++) { const k = clip.elbow[s], w = way[s], A = s ? I.R : I.L; if (k < 0) { w.f = null; continue; } Clips.four(clip, k, clip.relT + c, t4_); w.e.set(t4_[0], t4_[1], t4_[2]).normalize(); w.f = 4 * t4_[3]; r.ensure(A.hand); w.t.subVectors(r.Pw[A.hand], r.Pw[A.uarm]).normalize().applyQuaternion(q3); } return way; }
// dt: for what he is really seen in, which goes on from how his arms were in the picture before (null: they are only being tried)
function arms(r, wL, wR, was, w, tied, dt) {
  hold.G.copy(bat.G); hold.B.set(0, 1, 0).applyQuaternion(bat.Q); hold.N.set(0, 0, 1).applyQuaternion(bat.Q); r.bat.position.copy(bat.G); r.bat.quaternion.copy(bat.Q); chest(r); const S = r.fs, M = dt === undefined ? null : S.arm || (S.arm = [Arms.memory(), Arms.memory()]);
  for (let s = 0; s < 2; s++) {
    if (way[s].f === null) { hint[s] = null; continue; }
    const h = hint[s] = HINT[s], m = M && M[s]; h.e.copy(way[s].e).applyQuaternion(chestQ); h.t.copy(way[s].t).applyQuaternion(chestQ); h.f = way[s].f; h.w = was ? w : 0; h.tied = !!tied; if (was) { h.was.copy(was[s].e).applyQuaternion(chestQ); h.wt.copy(was[s].t).applyQuaternion(chestQ); h.wf = was[s].f; h.w0 = was[s].w; }
    h.mem = M && M[s]; if (h.mem) { h.mem.on = h.mem.on && h.mem.n === S.n - 1; h.mem.n = S.n; h.dt = dt; h.leap = S.free_ < 0.6 ? 0.3 : 1.2; }          // (dt 0: time stands still, and he with it)
  }
  HW[0] = wL; HW[1] = wR; r.gripBat(hold, 1, HW, hint);
  r.tight = false; r.tendons();
  if (was && M) was[0].w = was[1].w = w;
}
const HINT = [0, 1].map(() => ({ e: new V3(), t: new V3(), f: 0, was: new V3(), wt: new V3(), wf: 0, w: 0, w0: 0, tied: false })), hint = [null, null];

// which way a boot points (R0: how the foot was made)
const yawOf = (q, R0) => { q2.copy(q).multiply(q1.copy(R0).invert()); v1.set(0, 0, 1).applyQuaternion(q2); return Math.atan2(v1.x, v1.z); };
// Every take begins with his back boot on the same spot. They were filmed on different days, a hand's breadth apart, and when he made up his mind the boot he stood on
// slid across, flat on the ground
const HOME = [-0.150, 0.152];
function home(r, clip) {
  if (clip.home) return; clip.home = true; const t = r.proto.idx.R.toe; body(r, clip, when(clip, clip.events.hold[1]), NONE); r.ensure(t);
  const k = r.proto.clipBind[clip.name].hipsScale, x = (HOME[0] - r.Pw[t].x) / k, z = (HOME[1] - r.Pw[t].z) / k; for (let i = 0; i < clip.frames; i++) { clip.hips[i * 3] += x; clip.hips[i * 3 + 2] += z; }
}
// What there is to know about a take on this skeleton: where his back boot is, where the boot he steps with comes down, and the bat as it met the ball it was played at
function facts(r, clip) {
  const P = r.proto; P.film = P.film || {}; let F = P.film[clip.name]; if (F) return F; home(r, clip);
  const e = clip.events; F = { back: new V3(), G: new V3(), B: new V3(), N: new V3(), P: new V3(), step: new V3(), stepYaw: 0, most: e.cross ? 14 : e.back ? 8 : 12, up: !!e.back && !e.cross, cross: !!e.cross }; body(r, clip, clip.events.back ? 0 : when(clip, clip.events.hold[1]), NONE); F.back.copy(fR).setY(0); P.film[clip.name] = F;
  body(r, clip, when(clip, e.land) + 0.017, NONE); F.step.copy(e.back ? fR : fL); F.stepYaw = yawOf(e.back ? qR : qL, e.back ? P.R0[P.idx.R.foot] : P.R0[P.idx.L.foot]);
  if (!e.back) { const t = P.idx.L.toe, c0 = when(clip, e.hold[1]), at = (c) => { body(r, clip, c, NONE); r.ensure(t); return r.Pw[t]; }, x = at(c0).x, z = r.Pw[t].z; let c = c0; while (c < when(clip, e.land)) { const p = at(c); if (Math.hypot(p.x - x, p.z - z) > 0.004) break; c += 1 / 60; } F.go = c - 0.03; }
  F.high = 0; for (let k = 1; k < 8; k++) { body(r, clip, lerp(when(clip, e.lift), when(clip, e.land), k / 8), NONE); F.high = Math.max(F.high, (e.back ? fR : fL).y - F.step.y); } body(r, clip, when(clip, e.lift) - 0.03, NONE); F.goes = F.step.clone().sub(e.back ? fR : fL);
  body(r, clip, 0, NONE); F.G.copy(bat.G); F.B.set(0, 1, 0).applyQuaternion(bat.Q); F.N.set(0, 0, 1).applyQuaternion(bat.Q); F.P.copy(F.G).addScaledVector(F.B, LEVEL).addScaledVector(F.N, 0.055); return F;
}

// ---- how he has to play it for this ball
// p: where bat meets it; n: the way the face points; d: how far from the middle of the blade, towards the off-side edge (metres).
const Bw = new V3(), Nw = new V3(), Gw = new V3(), Qw = new V3(), side = new V3();
function wanted(F, psi, p, n, d, out) {
  q1.setFromAxisAngle(UP, psi); Nw.copy(F.N).applyQuaternion(q1); Gw.copy(F.G).sub(F.back).applyQuaternion(q1).add(F.back); out.face = Math.atan2(n.z, n.x) - Math.atan2(Nw.z, Nw.x); out.face = Math.atan2(Math.sin(out.face), Math.cos(out.face));
  // Across the line: which way the face looks says how the blade lies, and how high the ball is how far its toe hangs below his hands, or stands above them. (d is then towards the upper edge)
  if (F.cross) {
    Bw.copy(F.B).applyQuaternion(q1); side.crossVectors(n, UP).normalize(); if (side.dot(Bw) < 0) side.negate(); v1.copy(UP).addScaledVector(n, -n.y).normalize(); const dy = p.y - F.P.y, s = clamp(clamp(F.B.y + dy * (dy > 0 ? 0.62 : 0.95), -0.85, 0.30) / v1.y, -0.92, 0.92);
    Bw.copy(side).multiplyScalar(Math.sqrt(1 - s * s)).addScaledVector(v1, s); out.l = LEVEL; side.crossVectors(n, Bw).normalize(); if (side.y < 0) side.negate(); Qw.copy(p).addScaledVector(n, -0.055).addScaledVector(side, -d); out.G.copy(Qw).addScaledVector(Bw, -out.l); out.s.subVectors(out.G, Gw); return out;
  }
  q2.setFromUnitVectors(Nw, n); Bw.copy(F.B).applyQuaternion(q1).applyQuaternion(q2); Bw.addScaledVector(n, -Bw.dot(n)).normalize();
  // (off the back foot, one that is up at his ribs is played with the toe of the bat out to the side: held straight, his hands would have to be over his head)
  if (F.up) { side.crossVectors(n, Bw).normalize(); if (side.z < 0) side.negate(); const w = 0.95 * smooth((p.y - 0.95) / 0.55); Bw.multiplyScalar(Math.cos(w)).addScaledVector(side, Math.sin(w)).normalize(); }
  // towards the toe for one that has kept low, higher up the blade for one that climbs, and never with the toe in the ground
  out.l = Math.max(lerp(0.62, 0.47, clamp((p.y - 0.1) / 1.0, 0, 1)), Math.min(0.705, BLADE - (p.y - 0.012) / Math.max(0.3, -Bw.y)));
  side.crossVectors(n, Bw).normalize(); if (side.z < 0) side.negate();
  Qw.copy(p).addScaledVector(n, -0.055).addScaledVector(side, -d); out.G.copy(Qw).addScaledVector(Bw, -out.l); out.s.subVectors(out.G, Gw); return out;
}
const W = { l: 0.55, G: new V3(), s: new V3(), face: 0 };
const price = (psi) => { const h = Math.hypot(W.s.x, W.s.z); return (W.face / 0.38) ** 2 + (h / 0.20) ** 2 + 0.5 * (psi / 0.6) ** 2; };
function turnFor(F, p, n, d) {
  let best = 1e9, at = 0; for (let k = -24; k <= F.most; k++) { const psi = k * 2.5 * DEG; wanted(F, psi, p, n, d, W); const c = price(psi); if (c < best) { best = c; at = psi; } }
  for (const e of [-1.25, 1.25, -0.6, 0.6]) { wanted(F, at + e * DEG, p, n, d, W); const c = price(at + e * DEG); if (c < best) { best = c; at += e * DEG; } } return { psi: at, cost: best };
}
const short = (v, most) => { const l = Math.hypot(v.x, v.z); if (l > most) { v.x *= most / l; v.z *= most / l; } return v; };
// How much too near a bat at G, pointing along B, is to the middle of him, and which way he would have to go (out)
function room(r, G, B, out) {
  const I = r.proto.idx; r.ensure(I.hips); r.ensure(I.chest); const a = r.Pw[I.hips], b = r.Pw[I.chest]; let worst = 0;
  for (let i = 0; i <= 8; i++) { const l = -0.08 + 0.1 * i, y = G.y + B.y * l, t = clamp((y - a.y) / Math.max(0.05, b.y - a.y), -0.3, 1.2), x = lerp(a.x, b.x, t) - G.x - B.x * l, z = lerp(a.z, b.z, t) - G.z - B.z * l, d = Math.hypot(x, z), m = 0.25 - d; if (m > worst) { worst = m; out.set(d > 0.02 ? x / d : 0, 0, d > 0.02 ? z / d : -1); if (out.z > -0.5) out.set(out.x * 0.5, 0, -1).normalize(); } }
  return worst;
}
// miss: he does not get to it. down: the boot he steps with is down already, and stays where it is (how he was playing it until now)
function fitTo(r, clip, p, n, d, out, miss, down) {
  const I = r.proto.idx, F = facts(r, clip), t = turnFor(F, p, n, d), a = out || none(); wanted(F, t.psi, p, n, d, W); const G = v4.copy(W.G).clone(), B = Bw.clone(), N = n.clone(), s = W.s;
  // of what is missing his feet and hips make the most, his shoulders lean out for some, and his arms have the rest
  a.psi = t.psi; a.slide.set(s.x, 0, s.z).multiplyScalar(0.55); short(a.slide, 0.30); a.lean.set(s.x, 0, s.z).multiplyScalar(0.22); short(a.lean, 0.11); a.lift = clamp(0.42 * s.y, -0.07, 0.10);
  a.dG.set(0, 0, 0); a.dQ.copy(ONE);
  const back = !!clip.events.back, wide = back ? 0.60 : 0.50;
  for (let k = 0; k < (back ? 6 : 4); k++) {
    a.step.copy(a.slide).multiplyScalar(back ? 1.1 : 1.25); short(a.step, back ? 0.62 : 0.34); a.foot.copy(down ? down.foot : a.step); a.fpsi = down ? down.fpsi : a.psi; body(r, clip, 0, a); v3.subVectors(G, bat.G); let more = false;
    // can he reach it like that? If not, he goes further
    v2.set(0, 0, 0); for (let i = 0; i < 2; i++) { const A = i ? I.R : I.L; r.ensure(A.uarm); v1.copy(G).addScaledVector(B, HANDS[i]).sub(r.Pw[A.uarm]); const l = v1.length(), most = (A.l1 + A.l2) * 0.985 + 0.055; if (l > most) { v2.addScaledVector(v1, (l - most) / l); more = true; } else if (back && l < 0.45 * (A.l1 + A.l2)) { v2.x -= v1.x * (0.45 * (A.l1 + A.l2) / l - 1) * 0.6; v2.z -= Math.abs(v1.z) * (0.45 * (A.l1 + A.l2) / l - 1) * 0.6; more = true; } }
    const far = Math.hypot(v3.x, v3.z); if (far > 0.14) { v2.x += v3.x * (1 - 0.14 / far); v2.z += v3.z * (1 - 0.14 / far); more = true; }
    // and is there room for the bat, or would it be inside him? Then he gets out of its way
    if (back) { const m = room(r, G, B, v1); if (m > 0.004) { v2.x += v1.x * m * 1.15; v2.z += v1.z * m * 1.15; more = true; } }
    else { chest(r); r.ensure(I.head); Arms.bodyOf(chestQ, r.Pw[I.chest], r.Pw[I.head]); const m = Arms.room(G, B, r.Pw[I.L.uarm], r.Pw[I.R.uarm], 0); if (m > 0.02) { v2.addScaledVector(Arms.apart, -1); more = true; } }      // (nor with his hands at his own shoulder)
    if (!more || k === (back ? 5 : 3)) break; a.slide.x += v2.x; a.slide.z += v2.z; a.lift = clamp(a.lift + 0.6 * v2.y, -0.10, 0.13); short(a.slide, wide);
  }
  // the boot he draws after him goes where he can stand on it, not where it would have to be pulled back from
  if (back) for (let k = 0; k < 2; k++) { drawn.on = true; body(r, clip, when(clip, clip.events.land2) + 0.05, a); drawn.on = false; if (Math.hypot(drawn.x, drawn.z) < 0.01) break; a.step.x += drawn.x; a.step.z += drawn.z; if (k === 1 || Math.hypot(drawn.x, drawn.z) < 0.01) break; }
  if (back) { body(r, clip, 0, a); v3.subVectors(G, bat.G); }
  if (miss) short(v3, 0.24), v3.y = clamp(v3.y, -0.16, 0.16);                                // (one that he cannot get to he does not get to)
  a.dG.copy(v3); q3.setFromRotationMatrix(mt.makeBasis(v1.crossVectors(B, N), B, N)); a.dQ.copy(q3).multiply(q2.copy(bat.Q).invert()); if (a.dQ.w < 0) a.dQ.set(-a.dQ.x, -a.dQ.y, -a.dQ.z, -a.dQ.w);
  a.cost = t.cost; a.l = W.l; a.G = G; a.B = B; a.N = N; return a;
}
// He was playing something else until now, off the same foot, and the boot he stepped with is down: it stays where it is, and the rest of him plays this from there.
// was: how he stood in the last picture. Returns where the film has to put that boot for it to be so
const here = { foot: new V3(), fpsi: 0 };
function stood(r, S, F, cl) {
  const o = S.at, e = F.take.events; if (!o || !S.was || !!o.events.back !== !!e.back || !(cl > when(o, (o.events.lift + o.events.land) / 2))) return null;
  const I = r.proto.idx, s = e.back ? 1 : 0, A = s ? I.R : I.L; if (S.was.f[s].y > r.proto.P0[A.foot].y + 0.012) return null;                      // (still in the air)
  const T = facts(r, F.take), d = yawOf(S.was.fq[s], r.proto.R0[A.foot]) - (F.base || 0) - T.stepYaw; here.fpsi = clamp(Math.atan2(Math.sin(d), Math.cos(d)), -0.9, 0.9);
  here.foot.copy(S.was.f[s]).applyQuaternion(q1.setFromAxisAngle(UP, -(F.base || 0))).sub(v1.copy(T.step).sub(T.back).applyQuaternion(q1.setFromAxisAngle(UP, here.fpsi)).add(T.back)).setY(0); return here;
}
const copyA = (o, a) => { o.psi = a.psi; o.fpsi = a.fpsi; o.lift = a.lift; for (const k of ['slide', 'step', 'foot', 'lean', 'dG']) o[k].copy(a[k]); o.dQ.copy(a.dQ); return o; };
const mixA = (o, a, b, w) => { o.psi = lerp(a.psi, b.psi, w); o.fpsi = lerp(a.fpsi, b.fpsi, w); o.lift = lerp(a.lift, b.lift, w); for (const k of ['slide', 'step', 'foot', 'lean', 'dG']) o[k].lerpVectors(a[k], b[k], w); o.dQ.slerpQuaternions(a.dQ, b.dQ, w); return o; };

// ---- his clock
// Until he plays, the film runs so that he would hit the ball on time, and he stands still until it is time to move; if he does not play he is
// caught with his bat at the top (HANG). Once he does, what is left of the film before contact is made to fit what is left of the ball's flight.
const STILL = -0.40, HANG = -0.165;
const free = (u, clip) => { const s = clip && clip.events.hang !== undefined ? when(clip, clip.events.hold[1]) : STILL; return s + past(u - s, 0.035); };
// come: how far he goes on down for it (0 to 1). A man who means to play does not wait with his bat in the air until he is told: it starts down in time, and if nothing
// comes of it he checks it, just short of the ball. So a press that comes late finds the swing nearly made, and has only the last of it to hurry
const CHECK = -0.085, ROUND = -0.125, STOP = 0.042;   // (ROUND: with a level bat, which would be half way round him by then)
const ready = (u, clip, come) => { const h = clip && clip.events.hang !== undefined ? when(clip, clip.events.hang) : HANG, c = free(u, clip), top = c < h ? c : h + 0.05 * (1 - Math.exp(-(c - h) / 0.05)); const k = clip && clip.events.cross ? ROUND : CHECK; return come ? lerp(top, c < k ? c : k + STOP * (1 - Math.exp(-(c - k) / STOP)), come) : top; };
// His legs do not wait for that: the boot he steps with comes down when it should, and then he stands on it with the bat still up. (When he makes up his mind they
// may have some of it to make good: they hurry, HASTE times as fast as in the film, but they do not leap)
const HASTE = 2.4;
function stride(S, F, was, dt) {
  const c = S.c; if (F.kind === 'wait' || c > 0) return c; const same = F.take === S.at && was !== undefined, down = Math.min(-0.02, when(F.take, F.take.events.land) + 0.01), go = Math.min(down, F.kind === 'ready' ? c + Math.max(0, free(F.u, F.take) - ready(F.u, F.take, F.come)) : F.u);
  const most = same ? Math.max(HASTE * dt, (down - was) * dt / Math.max(dt, 1e-4, -F.u - 0.03)) : 9;               // (faster only if he has left it so late that his boot would not be down in time)
  return Math.max(c, same ? Math.min(go, was + most) : go, same || was === undefined ? Math.min(down, was || -9) : -9);
}
// Waiting: as the bowler comes in (near: 0 to 1) he gets down into it, slowly; not a statue, but not dancing either
const waits = (near, t, seed) => lerp(-0.68, -0.46, smooth(near)) + 0.022 * Math.sin(t * 1.9 + seed) + 0.012 * Math.sin(t * 3.7 + seed * 2);
// how fast the film goes as he meets the ball, and how much more of it there is after that (seconds; none: all of it): pushed, the bat is stopped soon after; a dead bat all but waits for the ball
const SOFT = { full: [1, 0], push: [0.75, 0.13], placed: [0.85, 0.50], defend: [0.10, 0.006] }, SOFTLY = { late: [0.75, 0.18], glance: [0.80, 0.24], paddle: [0.70, 0.15] };       // (placed: with a level bat, which goes on round. SOFTLY: strokes that only help the ball on its way, whatever he means by them)
function clock(S, F, dt) {
  if (F.kind === 'wait') { const c = waits(F.near, F.t, F.seed || 0); return S.c === null ? c : S.c + (c - S.c) * (1 - Math.exp(-dt * 5)); }
  if (F.kind === 'ready') { const c = ready(F.u, F.take, F.come), w = smooth(F.since / 0.22); return S.c === null || w >= 1 ? c : lerp(S.c + dt * 0.1, c, Math.max(w, smooth((F.u + 0.46) / 0.08))); }
  const u = F.u - F.late, type = F.K.res.type, [end, on] = SOFTLY[F.K.res.style] || (type === 'defend' && F.name === 'defendF' || type === 'push' && F.take.events.checked ? SOFT.full : type === 'push' && F.take.events.cross ? SOFT.placed : SOFT[type] || SOFT.full);
  if (S.K !== F.K) { S.K = F.K; S.u0 = u; S.c0 = S.c === null || S.c > 0 ? Math.min(-0.02, F.u) : S.c; S.v0 = S.kind === 'play' || S.kind === null ? 1 : S.rate; }
  if (u >= 0) return on ? on * (1 - Math.exp(-u * end / on)) : u;
  const L = Math.max(1e-3, -S.u0), s = clamp(1 - u / S.u0, 0, 1), m = -3 * S.c0, m0 = Math.min(S.v0 * L, m), m1 = Math.min(end * L, m), s2 = s * s, s3 = s2 * s; return S.c0 * (2 * s3 - 3 * s2 + 1) + m0 * (s3 - 2 * s2 + s) + m1 * (s3 - s2);
}

// ---- from what he was doing into the film, out of it again, and from one take to another: how he was, less how he is to be, melting away
const list = (P) => P.whole || (P.whole = P.list.map((b, i) => i).filter((i) => !P.idx.L.fingers.concat(P.idx.R.fingers).some((c) => c.includes(i))));
const still = (r) => ({ q: r.bones.map(() => new Quat()), hip: new V3(), f: [new V3(), new V3()], fq: [new Quat(), new Quat()], G: new V3(), Q: new Quat(), way: [0, 1].map(() => ({ e: new V3(), t: new V3(0, -1, 0), f: 0, w: 0 })) });
function look(r, o) {
  const P = r.proto, I = P.idx; r.refresh(); for (const i of list(P)) { r.ensure(i); o.q[i].copy(r.bones[i].quaternion); } o.hip.copy(r.bones[I.hips].position);
  [I.L, I.R].forEach((A, s) => { o.f[s].copy(r.Pw[A.foot]); o.fq[s].copy(r.Rw[A.foot]); }); o.G.copy(r.bat.position); o.Q.copy(r.bat.quaternion); return o;
}
// how his arms are, in the terms of the film's tracks: the elbows as they are; and how the hands lie, as the film (r.lie) or the game's own posing (r.hold) last had them
function armsNow(r, film, w) {
  const I = r.proto.idx; chest(r); q3.copy(chestQ).invert();
  for (let s = 0; s < 2; s++) { const A = s ? I.R : I.L; r.ensure(A.hand); v1.subVectors(r.Pw[A.hand], r.Pw[A.uarm]).normalize(); v2.subVectors(r.Pw[A.farm], r.Pw[A.uarm]); v2.addScaledVector(v1, -v2.dot(v1)); w[s].t.copy(v1).applyQuaternion(q3); if (v2.lengthSq() > 1e-6) w[s].e.copy(v2.normalize()).applyQuaternion(q3); w[s].f = film && r.lie ? r.lie[s] : r.hold ? r.hold[s].f : 0; w[s].w = 0; }
  return w;
}
const from = (o, a, b) => { o.copy(a).multiply(q1.copy(b).invert()); if (o.w < 0) o.set(-o.x, -o.y, -o.z, -o.w); };
function before(r, dt) {
  const S = r.fs || (r.fs = { on: false, take: null, kind: null, c: null, rate: 0, K: null, left: 0, span: 0, body: 0, bodySpan: 0, pend: false, a: none(), a0: none(), a1: none(), key: null, tA: 0, TA: 0, had: [1, 1], hands: [1, 1] }), F = Clips.ready && r.proto && r.bat ? r.film : null;
  if (r.fresh || !r.bones) { S.mid = S.dn = false; S.left = S.body = 0; S.pend = false; S.on = !!F; S.take = F && F.take; S.c = null; S.kind = S.key = S.K = null; return; }
  if (!!F !== S.on || F && F.take !== S.take) change(r, S, F);
  // whoever poses him next goes on from where they had him, not from where he has got to on his way there
  if (S.mid) { S.mid = false; for (const i of list(r.proto)) r.bones[i].quaternion.copy(S.to.q[i]); r.bones[r.proto.idx.hips].position.copy(S.to.hip); r.refresh(); }
}
function change(r, S, F) {
  if (r.body.visible) { const mid = S.on || S.left > 0; S.was = look(r, S.was || still(r)); armsNow(r, mid && !S.one, S.was.way); S.pend = true; S.left = S.span = (F ? F.T : r.filmOut) || 0.25; S.body = S.bodySpan = F && F.kind === 'play' && F.K.left < 0.1 ? clamp(F.K.left * 1.35, 0.05, 0.12) : S.span;          // (hurried, he gets his hands and the bat there in time, and the rest of him comes after)
    S.steps = F ? F.steps : r.filmSteps; S.one = !F && r.filmOne;
    if (S.one) { const h = r.proto.idx.R.hand; q1.copy(r.Rw[h]).invert(); (S.relQ || (S.relQ = new Quat())).copy(q1).multiply(r.bat.quaternion); (S.relP || (S.relP = new V3())).copy(r.bat.position).sub(r.Pw[h]).applyQuaternion(q1); } } else S.left = S.body = 0;
  for (let i = 0; i < 2; i++) S.had[i] = S.on ? S.hands[i] : r.onBat[i];                      // (how much of each hand was on the bat: he may still be bringing one of them back to it)
  S.on = !!F; S.take = F && F.take; S.dn = false; if (!F) { S.K = S.key = S.kind = null; S.c = null; } else if (S.kind === null) S.c = null;
}
// the bat as he will have it when he hits it, for whoever asks
function tell(F, a) { if (F.kind !== 'play') return; const K = F.K; K.G.set(a.G.z, a.G.y, -a.G.x); K.B.set(a.B.z, a.B.y, -a.B.x); K.l = a.l; K.Q.copy(K.G).addScaledVector(K.B, K.l); }
// in: he is to be in the film; out: whatever else has posed him has him, and the film lets go of him
function step(r, dt) {
  const S = r.fs, F = Clips.ready && r.proto && r.bat ? r.film : null; if (!S || !F && S.left <= 0) return; const P = r.proto, I = P.idx, B = r.bones; S.n = r.posed;
  if (F) {
    const c0 = S.c, cl0 = S.cl; S.c = clock(S, F, dt); if (c0 !== null && dt > 0) S.rate = clamp((S.c - c0) / dt, 0, 1.5); S.cl = stride(S, F, S.kind === 'wait' || c0 === null ? undefined : S.cl, dt); S.kind = F.kind;
    // this ball, as far as he can tell
    if (F.p && F.key !== S.key) {
      const had = S.key !== null, e = F.take.events, same = S.at === F.take, stays = had && !same && cl0 !== undefined ? stood(r, S, F, cl0) : null, down = stays || (had && same && (S.cl > when(F.take, e.back ? e.land - 2 : e.land) || F.kind === 'play' && F.late - F.u < 0.07) ? S.a : null);          // (nor is there time, that late, to put it down anywhere but where it was going)
      if (stays) S.cl = Math.max(S.cl, Math.min(-0.02, when(F.take, e.land) + 0.01)); copyA(S.a0, S.a); S.at = F.take; const a = fitTo(r, F.take, F.p, F.n, F.d || 0, S.a1, F.miss, down); if (had && !same) copyA(S.a0, a);       // (into another film he goes at once as he is to be in it: what is left of the one before melts away below)
 S.key = F.key; S.TA = F.kind === 'play' ? Math.max(1e-3, Math.min(0.14, F.late - F.u * (F.late ? 1 : 0.92))) : had ? Math.max(0.02, Math.min(0.14, -F.u * 0.92)) : 0.02; S.tA = 0;
      tell(F, a);
    }
    if (F.p) {
      const e = F.take.events, dn = S.at === F.take && S.cl > when(F.take, e.land - 1), keep = dn && S.dn; if (keep) { v4.copy(S.a.foot); S.kept = S.a.fpsi; }      // (a boot that is down stays down)
      S.tA += dt; mixA(S.a, S.a0, S.a1, smooth(S.tA / S.TA)); if (keep) { S.a.foot.copy(v4); S.a.fpsi = S.kept; }
      // it has come down short of where he was going to put it: then he plays it from there
      else if (dn && F.u < -0.03 && (v1.subVectors(S.a.foot, S.a1.foot).lengthSq() > 4e-6 || Math.abs(S.a.fpsi - S.a1.fpsi) > 0.01)) { copyA(S.a0, S.a); fitTo(r, F.take, F.p, F.n, F.d || 0, S.a1, F.miss, S.a0); S.tA = 0; S.TA = Math.max(0.02, Math.min(0.14, -F.u * 0.92)); tell(F, S.a1); }
      S.dn = dn && (keep || F.u < -0.03 || F.u > 0);            // (if it is coming down just as he hits it, it goes on to where he was putting it)
    } else if (S.key !== null) { S.key = null; copyA(S.a, NONE); }
    const apart = S.bodySpan !== S.span; if (!r.body.visible) { S.left = S.body = Math.max(0, S.left - dt); S.pend = false; return; }
    // (he is where he is to be by the time he hits it, however late he has made up his mind; and time stands still for a moment when he does)
    if (S.left > 0) { const u = F.u - F.late; S.left = F.kind === 'play' && u < 0.02 ? (u > -1e-6 ? 0 : Math.max(0, Math.min(S.left - dt, S.left * u / (u - dt)))) : Math.max(0, S.left - dt); }
    S.body = apart ? Math.max(0, S.body - dt) : S.left;
    for (const c of takes(F.name)) facts(r, c); body(r, F.take, S.c, S.a, F.base, S.cl); tracks(r, F.take, S.c); S.free_ = F.kind === 'play' ? smooth((Math.abs(F.u - F.late) - 0.010) / 0.045) : 1; spare(r, S.free_); arms(r, 1, 1, null, 0, false, S.left > 0 || S.body > 0 ? undefined : dt);          // (still on his way there: they are only being tried, and done for good below)
  } else { if (!r.body.visible) { S.left = S.body = 0; return; } S.left = S.body = Math.max(0, S.left - dt); }
  if (S.left <= 0 && S.body <= 0) { S.pend = false; S.hands[0] = S.hands[1] = 1; return; }
  const T = S.to = look(r, S.to || still(r)), O = S.off || (S.off = still(r)); if (!F) armsNow(r, false, T.way);
  if (S.pend) { S.pend = false; const A = S.was; S.cl1 = F ? S.cl : null; for (const i of list(P)) from(O.q[i], A.q[i], T.q[i]); O.hip.subVectors(A.hip, T.hip); for (let s = 0; s < 2; s++) { O.f[s].subVectors(A.f[s], T.f[s]); from(O.fq[s], A.fq[s], T.fq[s]); } O.G.subVectors(A.G, T.G); from(O.Q, A.Q, T.Q); }
  const x = 1 - S.left / S.span, xb = 1 - S.body / S.bodySpan, w = 1 - smooth(xb), wa = 1 - smooth(x); S.mid = !F;
  for (const i of list(P)) B[i].quaternion.premultiply(q1.slerpQuaternions(ONE, O.q[i], w)); B[I.hips].position.addScaledVector(O.hip, w); r.refresh();
  // his boots go from where they were to where they are to be: as steps, one and then the other, if there is time for it
  for (let s = 0; s < 2; s++) {
    let y = S.steps ? clamp(s ? xb / 0.55 : (xb - 0.42) / 0.58, 0, 1) : xb;
    if (F && S.cl1 !== null) { const e = F.take.events, at = !s === !e.back ? e.land : e.back ? e.land2 : 0; if (at && when(F.take, at) > S.cl1 + 0.012) y = Math.max(y, clamp((S.cl - S.cl1) / Math.max(0.07, when(F.take, at) - S.cl1), 0, 1)); }       // (one that is in the air is where it is to be when it comes down, or as soon after that as a leg can be)
    const wf = 1 - smooth(y), far = Math.hypot(O.f[s].x, O.f[s].z); fL.copy(T.f[s]).addScaledVector(O.f[s], wf); if (S.steps || F && far > 0.06) fL.y += Math.min(0.07, 0.3 * far) * Math.sin(Math.PI * y);
    r.legTo(s ? I.R : I.L, fL, qL.slerpQuaternions(ONE, O.fq[s], wf).multiply(T.fq[s]));
  }
  // on his way out of it to stand or to run, one hand comes off and the bat goes with the other
  if (!F && S.one) { r.tight = false; r.tendons(); const h = I.R.hand, g = r.batHand === h; r.ensure(h); q1.copy(g ? r.batRelQ : S.relQ).slerp(S.relQ, w); v1.copy(g ? r.batRelP : S.relP).lerp(S.relP, w); r.bat.quaternion.multiplyQuaternions(r.Rw[h], q1); r.bat.position.copy(v1).applyQuaternion(r.Rw[h]).add(r.Pw[h]); return; }
  // otherwise both stay on it
  const wb = F ? wa : Math.max(0, (w - 0.15) / 0.85), g = F ? 1 : smooth(w / 0.15); bat.G.copy(T.G).addScaledVector(O.G, wb); bat.Q.slerpQuaternions(ONE, O.Q, wb).multiply(T.Q); if (F) spare(r, S.free_);
  if (!F) for (let s = 0; s < 2; s++) { way[s].e.copy(T.way[s].e); way[s].t.copy(T.way[s].t); way[s].f = T.way[s].f; }
  for (let s = 0; s < 2; s++) S.hands[s] = F ? lerp(S.had[s], 1, smooth(x / 0.6)) : r.onBat[s] * g; arms(r, S.hands[0], S.hands[1], S.was.way, wb, !F, dt);
}

// The take that has to be changed least for a ball met at p with the face pointing along n. keep: the one he is in, which he does not leave for a trifle
// type: a ball that is to go over the top is not hit with a stroke that is checked, and one that is pushed is; and so, rather, is one that goes straight back
function pick(r, name, p, n, keep, type) {
  const L = takes(name); if (!L.length) return null; if (L.length < 2 || !p) return L.includes(keep) ? keep : L[0]; let best = L[0], bc = 1e9;
  for (const c of L) { const F = r.proto.film && r.proto.film[c.name]; if (!F) return L.includes(keep) ? keep : L[0]; const t = turnFor(F, p, n, 0).cost - (c === keep ? 0.35 : 0) + (c.events.checked ? (type === 'loft' ? 9 : type === 'push' ? -1 : Math.abs(n.z) < 0.16 ? -0.6 : 0) : 0); if (t < bc) { bc = t; best = c; } } return best;
}
const took = new Map(), takes = (name) => { let L = took.get(name); if (!L) { L = Clips.ready ? Clips.takes(name) : []; if (Clips.ready) took.set(name, L); } return L; };
const has = (name) => takes(name).length > 0;
// What to put in r.film. name: the stroke; kind: 'wait' (the bowler is running in, or the ball is one he goes back to), 'ready' (he is going forward to it, and has
// not played yet) or 'play'. o: { t, near } while he waits; { u: seconds from when he would hit it, since: from when it was bowled, at: [x, y, z], face: [x, y, z] } on the
// pitch, from where he stands; { K, u } the stroke itself (strokes.js)
const fp = new V3(), fn = new V3();
function ask(r, name, kind, o) {
  const S = r.fs, Z = r.body.scale, F = r.filmed || (r.filmed = {}), K = o.K; F.name = name; F.kind = kind; F.t = o.t || 0; F.near = o.near === undefined ? 1 : o.near; F.seed = r.seed || 0; F.u = o.u; F.since = o.since || 0; F.come = o.come || 0; F.late = K && K.late || 0; F.K = K || null; F.d = 0; F.T = o.T || 0.22; F.steps = !!o.steps; F.base = Math.PI / 2 - r.yawV; if (Math.abs(F.base) < 0.002) F.base = 0; F.p = null; F.key = null; F.miss = false;
  if (K) { F.p = fp.set(-K.P.z, K.P.y, K.P.x); F.n = fn.set(-K.N.z, K.N.y, K.N.x); F.d = clamp(K.res.d || 0, -0.24, 0.24); F.miss = K.res.kind === 'miss'; F.key = K; }
  else if (o.at) { F.p = fp.set(-o.at[2] / Z.z, clamp(o.at[1] / Z.y, 0.04, 2), o.at[0] / Z.x); F.n = fn.set(-o.face[2], o.face[1], o.face[0]).normalize(); F.key = o.at.concat(o.face).map((x) => Math.round(x * 50)).join(); }
  const now = S && S.on ? S.take : null; const type = o.type || K && K.res.type, wrong = now && now.events.checked && type === 'loft' && !(kind === 'play' && S.kind === 'play'); F.take = kind === 'play' && now && takes(name).includes(now) && !wrong || !F.p ? pick(r, name, null, null, now) : pick(r, name, F.p, F.n, now, type); return F.take ? F : null;
}

// him at one moment of a take, c seconds from contact, as it was played or (a) as fitTo has it: for the tools
const pose = (r, clip, c, a) => { facts(r, clip); body(r, clip, c, a || NONE); return bat; }, show = (r, clip, c, a) => { pose(r, clip, c, a); tracks(r, clip, c); arms(r, 1, 1); return bat; };

export const Filmed = { has, ask, before, step, pose, show, fitTo, turnFor, facts, takes, ready, waits, none, STILL, HANG };
