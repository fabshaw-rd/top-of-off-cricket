// A stroke that a real batsman played on film, given to ours: all of it, from how he waits for the ball to how he holds the finish.
//
// A filmed stroke is a capture (clips.js, takes; made by tools/anim/film) of the whole man sixty times a second, and of his bat. It was played
// at another ball. So first it is worked out how he would have had to play it at this one (fitTo): how far round his stride and his shoulders go
// towards where he is hitting it (psi), how much further he steps, leans and reaches (slide, step, lean), how much less he bends for one that has
// come up (lift). All that goes into his stride, while his front boot is in the air, so that it lands where it is meant to and stays there, and
// his back boot stays where it stands. What is left over, some centimetres and degrees, his hands give as the bat comes down, and when the ball
// is there the bat is exactly where the engine has it. His hands never leave the handle: the arms are solved on to it in every picture.
//
// Everything is in his own axes (body space, a man of 1 x 1): +x towards the bowler, +y up, +z the off side.
// view.js says each frame what he is doing, in r.film, and this does the rest: before() ahead of the frame's posing, step() after it.
import * as THREE from 'three';
import { clamp, lerp, smooth, DEG } from '../core/util.js';
import { Clips } from './clips.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, UP = new V3(0, 1, 0), ONE = new Quat();
const BLADE = 0.73, HANDS = [-0.07, 0.06];               // from the middle of the grip: the toe; and where each hand is
const ON = 0.16, OFF = 0.24;                             // seconds: how long the hands take to bring the bat the last of the way on to this ball, and to let it go its own way again
const none = () => ({ psi: 0, slide: new V3(), step: new V3(), lean: new V3(), lift: 0, dG: new V3(), dQ: new Quat() });
const v1 = new V3(), v2 = new V3(), v3 = new V3(), v4 = new V3(), q1 = new Quat(), q2 = new Quat(), q3 = new Quat(), qTurn = new Quat(), qStep = new Quat(), mt = new THREE.Matrix4();
const fL = new V3(), fR = new V3(), qL = new Quat(), qR = new Quat(), bat = { G: new V3(), Q: new Quat() }, hold = { G: new V3(), B: new V3(), N: new V3() }, WHOLE = { root: true };
const when = (clip, f) => (f - clip.rel) / clip.fps;
const past = (x, soft) => soft * Math.log(1 + Math.exp(Math.min(40, x / soft)));

// ---- the man in the film, c seconds from contact, playing it the way `a` says. Leaves the rig so posed, but for his arms, and the bat in `bat`
function body(r, clip, c, a, base) {
  const P = r.proto, I = P.idx, B = r.bones, hi = I.hips, e = clip.events, lift = when(clip, e.lift), land = when(clip, e.land), F = P.film[clip.name];
  Clips.pose(r, clip, clip.relT + c, 1, WHOLE); r.refresh(); for (const A of [I.L, I.R]) { r.ensure(A.foot); r.ensure(A.uarm); }
  fL.copy(r.Pw[I.L.foot]); qL.copy(r.Rw[I.L.foot]); fR.copy(r.Pw[I.R.foot]); qR.copy(r.Rw[I.R.foot]);
  // how much of it he has done: his front boot goes while it is off the ground, the rest of him from just before that until he hits it
  const go = smooth((c - lift + 0.05) / (0.03 - lift)), gf = smooth((c - lift) / (land - lift)), pivot = F ? F.back : fR;
  qTurn.setFromAxisAngle(UP, a.psi * go); qStep.setFromAxisAngle(UP, a.psi * gf);
  const h = B[hi].position; h.sub(pivot).applyQuaternion(qTurn).add(pivot).addScaledVector(a.slide, go); h.y += a.lift * go; B[hi].quaternion.premultiply(qTurn); r.refresh();
  const l = Math.hypot(a.lean.x, a.lean.z) * go; if (l > 1e-4) { v1.set(a.lean.z, 0, -a.lean.x).normalize(); for (const i of I.spine) r.bend(i, v1, l / 0.42 / I.spine.length); }
  fL.sub(pivot).applyQuaternion(qStep).add(pivot).addScaledVector(a.step, gf); qL.premultiply(qStep);
  // a leg is only so long: his hips go down for the front one, and the toe of the back one is dragged along
  for (let s = 0; s < 2; s++) {
    const A = s ? I.R : I.L, f = s ? fR : fL, L = 0.997 * (A.t1 + A.t2); r.ensure(A.thigh); const j = r.Pw[A.thigh], x = j.x - f.x, z = j.z - f.z, d = Math.hypot(x, z), y = j.y - f.y;
    if (!s) { const over = y - Math.sqrt(Math.max(0.04, L * L - d * d)); if (over > -0.03) { h.y -= past(over, 0.008); r.refresh(); } }
    else { const over = d - Math.sqrt(Math.max(0.01, L * L - y * y)); if (over > -0.05 && d > 1e-3) { const m = past(over, 0.012) / d; f.x += x * m; f.z += z * m; } }
  }
  r.legTo(I.L, fL, qL); r.legTo(I.R, fR, qR);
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
const way = [{ e: new V3(), f: 0 }, { e: new V3(), f: 0 }], HW = [1, 1], NONE = none(), t4_ = [0, 0, 0, 0], chestQ = new Quat();
const chest = (r) => { const i = r.proto.idx.chest; r.ensure(i); return chestQ.copy(r.Rw[i]).multiply(q3.copy(r.proto.R0[i]).invert()); };
function tracks(r, clip, c) { for (let s = 0; s < 2; s++) { const k = clip.elbow[s]; if (k < 0) { way[s].f = null; continue; } Clips.four(clip, k, clip.relT + c, t4_); way[s].e.set(t4_[0], t4_[1], t4_[2]).normalize(); way[s].f = 4 * t4_[3]; } return way; }
function arms(r, wL, wR, was, w, tied) {
  hold.G.copy(bat.G); hold.B.set(0, 1, 0).applyQuaternion(bat.Q); hold.N.set(0, 0, 1).applyQuaternion(bat.Q); r.bat.position.copy(bat.G); r.bat.quaternion.copy(bat.Q); chest(r);
  for (let s = 0; s < 2; s++) {
    if (way[s].f === null) { hint[s] = null; continue; }
    const h = hint[s] = HINT[s]; h.e.copy(way[s].e).applyQuaternion(chestQ); h.f = way[s].f; h.w = was ? w : 0; h.tied = !!tied; if (was) { h.was.copy(was[s].e).applyQuaternion(chestQ); h.wf = was[s].f; h.d = was[s].d; }
  }
  HW[0] = wL; HW[1] = wR; r.gripBat(hold, 1, HW, hint); r.tight = false; r.tendons();
  if (was) for (let s = 0; s < 2; s++) was[s].d = hint[s] ? hint[s].d : null;
}
const HINT = [0, 1].map(() => ({ e: new V3(), f: 0, was: new V3(), wf: 0, w: 0, d: null, tied: false })), hint = [null, null];

// What there is to know about a take on this skeleton: where his back boot is, and the bat as it met the ball it was played at
function facts(r, clip) {
  const P = r.proto; P.film = P.film || {}; let F = P.film[clip.name]; if (F) return F;
  F = { back: new V3(), G: new V3(), B: new V3(), N: new V3() }; body(r, clip, when(clip, clip.events.hold[1]), NONE); F.back.copy(fR).setY(0); P.film[clip.name] = F;
  body(r, clip, 0, NONE); F.G.copy(bat.G); F.B.set(0, 1, 0).applyQuaternion(bat.Q); F.N.set(0, 0, 1).applyQuaternion(bat.Q); return F;
}

// ---- how he has to play it for this ball
// p: where bat meets it; n: the way the face points; d: how far from the middle of the blade, towards the off-side edge (metres).
const Bw = new V3(), Nw = new V3(), Gw = new V3(), Qw = new V3(), side = new V3();
function wanted(F, psi, p, n, d, out) {
  q1.setFromAxisAngle(UP, psi); Nw.copy(F.N).applyQuaternion(q1); Gw.copy(F.G).sub(F.back).applyQuaternion(q1).add(F.back); q2.setFromUnitVectors(Nw, n); Bw.copy(F.B).applyQuaternion(q1).applyQuaternion(q2); Bw.addScaledVector(n, -Bw.dot(n)).normalize();
  // towards the toe for one that has kept low, higher up the blade for one that climbs, and never with the toe in the ground
  out.l = Math.max(lerp(0.62, 0.47, clamp((p.y - 0.1) / 1.0, 0, 1)), Math.min(0.705, BLADE - (p.y - 0.012) / Math.max(0.3, -Bw.y)));
  side.crossVectors(n, Bw).normalize(); if (side.z < 0) side.negate();
  Qw.copy(p).addScaledVector(n, -0.055).addScaledVector(side, -d); out.G.copy(Qw).addScaledVector(Bw, -out.l); out.s.subVectors(out.G, Gw); out.face = Math.atan2(n.z, n.x) - Math.atan2(Nw.z, Nw.x); out.face = Math.atan2(Math.sin(out.face), Math.cos(out.face)); return out;
}
const W = { l: 0.55, G: new V3(), s: new V3(), face: 0 };
const price = (psi) => { const h = Math.hypot(W.s.x, W.s.z); return (W.face / 0.38) ** 2 + (h / 0.20) ** 2 + 0.5 * (psi / 0.6) ** 2; };
function turnFor(F, p, n, d) {
  let best = 1e9, at = 0; for (let k = -24; k <= 12; k++) { const psi = k * 2.5 * DEG; wanted(F, psi, p, n, d, W); const c = price(psi); if (c < best) { best = c; at = psi; } }
  for (const e of [-1.25, 1.25, -0.6, 0.6]) { wanted(F, at + e * DEG, p, n, d, W); const c = price(at + e * DEG); if (c < best) { best = c; at += e * DEG; } } return { psi: at, cost: best };
}
const short = (v, most) => { const l = Math.hypot(v.x, v.z); if (l > most) { v.x *= most / l; v.z *= most / l; } return v; };
function fitTo(r, clip, p, n, d, out) {
  const I = r.proto.idx, F = facts(r, clip), t = turnFor(F, p, n, d), a = out || none(); wanted(F, t.psi, p, n, d, W); const G = v4.copy(W.G).clone(), B = Bw.clone(), N = n.clone(), s = W.s;
  // of what is missing his feet and hips make the most, his shoulders lean out for some, and his arms have the rest
  a.psi = t.psi; a.slide.set(s.x, 0, s.z).multiplyScalar(0.55); short(a.slide, 0.30); a.lean.set(s.x, 0, s.z).multiplyScalar(0.22); short(a.lean, 0.11); a.lift = clamp(0.42 * s.y, -0.07, 0.10);
  a.dG.set(0, 0, 0); a.dQ.copy(ONE); q3.setFromRotationMatrix(mt.makeBasis(v1.crossVectors(B, N), B, N));
  for (let k = 0; k < 4; k++) {
    a.step.copy(a.slide).multiplyScalar(1.25); short(a.step, 0.34); body(r, clip, 0, a); v3.subVectors(G, bat.G); let more = false;
    // can he reach it like that? If not, he goes further
    v2.set(0, 0, 0); for (let i = 0; i < 2; i++) { const A = i ? I.R : I.L; r.ensure(A.uarm); v1.copy(G).addScaledVector(B, HANDS[i]).sub(r.Pw[A.uarm]); const l = v1.length(), most = (A.l1 + A.l2) * 0.985 + 0.055; if (l > most) { v2.addScaledVector(v1, (l - most) / l); more = true; } }
    const far = Math.hypot(v3.x, v3.z); if (far > 0.14) { v2.x += v3.x * (1 - 0.14 / far); v2.z += v3.z * (1 - 0.14 / far); more = true; }
    if (!more || k === 3) break; a.slide.x += v2.x; a.slide.z += v2.z; a.lift = clamp(a.lift + 0.6 * v2.y, -0.10, 0.13); short(a.slide, 0.42);
  }
  a.dG.copy(v3); a.dQ.copy(q3).multiply(q2.copy(bat.Q).invert()); if (a.dQ.w < 0) a.dQ.set(-a.dQ.x, -a.dQ.y, -a.dQ.z, -a.dQ.w);
  a.cost = t.cost; a.l = W.l; a.G = G; a.B = B; a.N = N; return a;
}
const copyA = (o, a) => { o.psi = a.psi; o.lift = a.lift; for (const k of ['slide', 'step', 'lean', 'dG']) o[k].copy(a[k]); o.dQ.copy(a.dQ); return o; };
const mixA = (o, a, b, w) => { o.psi = lerp(a.psi, b.psi, w); o.lift = lerp(a.lift, b.lift, w); for (const k of ['slide', 'step', 'lean', 'dG']) o[k].lerpVectors(a[k], b[k], w); o.dQ.slerpQuaternions(a.dQ, b.dQ, w); return o; };

// ---- his clock
// Until he plays, the film runs so that he would hit the ball on time, and he stands still until it is time to move; if he does not play he is
// caught with his bat at the top (HANG). Once he does, what is left of the film before contact is made to fit what is left of the ball's flight.
const STILL = -0.40, HANG = -0.165;
const ready = (u) => { const c = STILL + past(u - STILL, 0.035); return c < HANG ? c : HANG + 0.05 * (1 - Math.exp(-(c - HANG) / 0.05)); };
// Waiting: as the bowler comes in (near: 0 to 1) he gets down into it, slowly; not a statue, but not dancing either
const waits = (near, t, seed) => lerp(-0.68, -0.46, smooth(near)) + 0.022 * Math.sin(t * 1.9 + seed) + 0.012 * Math.sin(t * 3.7 + seed * 2);
// how fast the film goes as he meets the ball, and how much more of it there is after that (seconds; none: all of it): pushed, the bat is stopped soon after; a dead bat all but waits for the ball
const SOFT = { full: [1, 0], push: [0.75, 0.13], defend: [0.10, 0.006] };
function clock(S, F, dt) {
  if (F.kind === 'wait') { const c = waits(F.near, F.t, F.seed || 0); return S.c === null ? c : S.c + (c - S.c) * (1 - Math.exp(-dt * 5)); }
  if (F.kind === 'ready') { const c = ready(F.u), w = smooth(F.since / 0.22); return S.c === null || w >= 1 ? c : lerp(S.c + dt * 0.1, c, Math.max(w, smooth((F.u + 0.46) / 0.08))); }
  const [end, on] = SOFT[F.K.res.type] || SOFT.full;
  if (S.K !== F.K) { S.K = F.K; S.u0 = F.u; S.c0 = S.c === null || S.c > 0 ? Math.min(-0.02, F.u) : S.c; S.v0 = S.kind === 'play' || S.kind === null ? 1 : S.rate; }
  if (F.u >= 0) return on ? on * (1 - Math.exp(-F.u * end / on)) : F.u;
  const L = Math.max(1e-3, -S.u0), s = clamp(1 - F.u / S.u0, 0, 1), m = -3 * S.c0, m0 = Math.min(S.v0 * L, m), m1 = Math.min(end * L, m), s2 = s * s, s3 = s2 * s; return S.c0 * (2 * s3 - 3 * s2 + 1) + m0 * (s3 - 2 * s2 + s) + m1 * (s3 - s2);
}

// ---- from what he was doing into the film, out of it again, and from one take to another: how he was, less how he is to be, melting away
const list = (P) => P.whole || (P.whole = P.list.map((b, i) => i).filter((i) => !P.idx.L.fingers.concat(P.idx.R.fingers).some((c) => c.includes(i))));
const still = (r) => ({ q: r.bones.map(() => new Quat()), hip: new V3(), f: [new V3(), new V3()], fq: [new Quat(), new Quat()], G: new V3(), Q: new Quat(), way: [0, 1].map(() => ({ e: new V3(), f: 0, d: null })) });
function look(r, o) {
  const P = r.proto, I = P.idx; r.refresh(); for (const i of list(P)) { r.ensure(i); o.q[i].copy(r.bones[i].quaternion); } o.hip.copy(r.bones[I.hips].position);
  [I.L, I.R].forEach((A, s) => { o.f[s].copy(r.Pw[A.foot]); o.fq[s].copy(r.Rw[A.foot]); }); o.G.copy(r.bat.position); o.Q.copy(r.bat.quaternion); return o;
}
// how his arms are, in the terms of the film's tracks: the elbows as they are; and how the hands lie, as the film (r.lie) or the game's own posing (r.hold) last had them
function armsNow(r, film, w) {
  const I = r.proto.idx; chest(r); q3.copy(chestQ).invert();
  for (let s = 0; s < 2; s++) { const A = s ? I.R : I.L; r.ensure(A.hand); v1.subVectors(r.Pw[A.hand], r.Pw[A.uarm]).normalize(); v2.subVectors(r.Pw[A.farm], r.Pw[A.uarm]); v2.addScaledVector(v1, -v2.dot(v1)); if (v2.lengthSq() > 1e-6) w[s].e.copy(v2.normalize()).applyQuaternion(q3); w[s].f = film && r.lie ? r.lie[s] : r.hold ? r.hold[s].f : 0; w[s].d = null; }
  return w;
}
const from = (o, a, b) => { o.copy(a).multiply(q1.copy(b).invert()); if (o.w < 0) o.set(-o.x, -o.y, -o.z, -o.w); };
function before(r, dt) {
  const S = r.fs || (r.fs = { on: false, take: null, kind: null, c: null, rate: 0, K: null, left: 0, span: 0, pend: false, a: none(), a0: none(), a1: none(), key: null, tA: 0, TA: 0 }), F = Clips.ready && r.proto && r.bat ? r.film : null;
  if (r.fresh || !r.bones) { S.mid = false; S.left = 0; S.pend = false; S.on = !!F; S.take = F && F.take; S.c = null; S.kind = S.key = S.K = null; return; }
  if (!!F !== S.on || F && F.take !== S.take) change(r, S, F);
  // whoever poses him next goes on from where they had him, not from where he has got to on his way there
  if (S.mid) { S.mid = false; for (const i of list(r.proto)) r.bones[i].quaternion.copy(S.to.q[i]); r.bones[r.proto.idx.hips].position.copy(S.to.hip); r.refresh(); }
}
function change(r, S, F) {
  if (r.body.visible) { const mid = S.on || S.left > 0; S.was = look(r, S.was || still(r)); armsNow(r, mid && !S.one, S.was.way); S.pend = true; S.left = S.span = (F ? F.T : r.filmOut) || 0.25; S.steps = F ? F.steps : r.filmSteps; S.one = !F && r.filmOne;
    if (S.one) { const h = r.proto.idx.R.hand; q1.copy(r.Rw[h]).invert(); (S.relQ || (S.relQ = new Quat())).copy(q1).multiply(r.bat.quaternion); (S.relP || (S.relP = new V3())).copy(r.bat.position).sub(r.Pw[h]).applyQuaternion(q1); } } else S.left = 0;
  S.on = !!F; S.take = F && F.take; if (!F) { S.K = S.key = S.kind = null; S.c = null; } else if (S.kind === null) S.c = null;
}
// in: he is to be in the film; out: whatever else has posed him has him, and the film lets go of him
function step(r, dt) {
  const S = r.fs, F = Clips.ready && r.proto && r.bat ? r.film : null; if (!S || !F && S.left <= 0) return; const P = r.proto, I = P.idx, B = r.bones;
  if (F) {
    const c0 = S.c; S.c = clock(S, F, dt); if (c0 !== null && dt > 0) S.rate = clamp((S.c - c0) / dt, 0, 1.5); S.kind = F.kind;
    // this ball, as far as he can tell
    if (F.p && F.key !== S.key) {
      const had = S.key !== null; copyA(S.a0, S.a); const a = fitTo(r, F.take, F.p, F.n, F.d || 0, S.a1); S.key = F.key; S.TA = had || F.kind === 'play' ? Math.max(0.02, Math.min(0.14, F.u < 0 ? -F.u * 0.92 : 0.02)) : 0.02; S.tA = 0;
      if (F.kind === 'play') { const K = F.K; K.G.set(a.G.z, a.G.y, -a.G.x); K.B.set(a.B.z, a.B.y, -a.B.x); K.l = a.l; K.Q.copy(K.G).addScaledVector(K.B, K.l); }           // (the bat as he will have it, for whoever asks)
    }
    if (F.p) { S.tA += dt; mixA(S.a, S.a0, S.a1, smooth(S.tA / S.TA)); } else if (S.key !== null) { S.key = null; copyA(S.a, NONE); }
    if (!r.body.visible) { S.left = Math.max(0, S.left - dt); S.pend = false; return; }
    for (const c of takes(F.name)) facts(r, c); body(r, F.take, S.c, S.a, F.base); tracks(r, F.take, S.c); arms(r, 1, 1);
  } else if (!r.body.visible) { S.left = 0; return; }
  if (S.left <= 0) return;
  const T = S.to = look(r, S.to || still(r)), O = S.off || (S.off = still(r)); if (!F) armsNow(r, false, T.way);
  if (S.pend) { S.pend = false; const A = S.was; for (const i of list(P)) from(O.q[i], A.q[i], T.q[i]); O.hip.subVectors(A.hip, T.hip); for (let s = 0; s < 2; s++) { O.f[s].subVectors(A.f[s], T.f[s]); from(O.fq[s], A.fq[s], T.fq[s]); } O.G.subVectors(A.G, T.G); from(O.Q, A.Q, T.Q); }
  // (he is where he is to be by the time he hits it, however late he has made up his mind; and time stands still for a moment when he does)
  if (F && F.kind === 'play' && F.u < 0.02) S.left = F.u > -1e-6 ? 0 : Math.max(0, Math.min(S.left - dt, S.left * F.u / (F.u - dt))); else S.left = Math.max(0, S.left - dt);
  const x = 1 - S.left / S.span, w = 1 - smooth(x); if (S.left <= 0) return; S.mid = !F;
  for (const i of list(P)) B[i].quaternion.premultiply(q1.slerpQuaternions(ONE, O.q[i], w)); B[I.hips].position.addScaledVector(O.hip, w); r.refresh();
  // his boots go from where they were to where they are to be: as steps, one and then the other, if there is time for it
  for (let s = 0; s < 2; s++) {
    const y = S.steps ? clamp(s ? x / 0.55 : (x - 0.42) / 0.58, 0, 1) : x, wf = 1 - smooth(y), far = Math.hypot(O.f[s].x, O.f[s].z); fL.copy(T.f[s]).addScaledVector(O.f[s], wf); if (S.steps) fL.y += Math.min(0.07, 0.3 * far) * Math.sin(Math.PI * y);
    r.legTo(s ? I.R : I.L, fL, qL.slerpQuaternions(ONE, O.fq[s], wf).multiply(T.fq[s]));
  }
  // on his way out of it to stand or to run, one hand comes off and the bat goes with the other
  if (!F && S.one) { r.tight = false; r.tendons(); const h = I.R.hand, g = r.batHand === h; r.ensure(h); q1.copy(g ? r.batRelQ : S.relQ).slerp(S.relQ, w); v1.copy(g ? r.batRelP : S.relP).lerp(S.relP, w); r.bat.quaternion.multiplyQuaternions(r.Rw[h], q1); r.bat.position.copy(v1).applyQuaternion(r.Rw[h]).add(r.Pw[h]); return; }
  // otherwise both stay on it
  const wb = F ? w : Math.max(0, (w - 0.15) / 0.85), g = F ? 1 : smooth(w / 0.15); bat.G.copy(T.G).addScaledVector(O.G, wb); bat.Q.slerpQuaternions(ONE, O.Q, wb).multiply(T.Q);
  if (!F) for (let s = 0; s < 2; s++) { way[s].e.copy(T.way[s].e); way[s].f = T.way[s].f; }
  arms(r, F ? 1 : r.onBat[0] * g, F ? 1 : r.onBat[1] * g, S.was.way, wb, !F);
}

// The take that has to be changed least for a ball met at p with the face pointing along n. keep: the one he is in, which he does not leave for a trifle
function pick(r, name, p, n, keep) {
  const L = takes(name); if (!L.length) return null; if (L.length < 2 || !p) return L.includes(keep) ? keep : L[0]; let best = L[0], bc = 1e9;
  for (const c of L) { const F = r.proto.film && r.proto.film[c.name]; if (!F) return L.includes(keep) ? keep : L[0]; const t = turnFor(F, p, n, 0).cost - (c === keep ? 0.35 : 0); if (t < bc) { bc = t; best = c; } } return best;
}
const took = new Map(), takes = (name) => { let L = took.get(name); if (!L) { L = Clips.ready ? Clips.takes(name) : []; if (Clips.ready) took.set(name, L); } return L; };
const has = (name) => takes(name).length > 0;
// What to put in r.film. name: the stroke; kind: 'wait' (the bowler is running in, or the ball is one he goes back to), 'ready' (he is going forward to it, and has
// not played yet) or 'play'. o: { t, near } while he waits; { u: seconds from when he would hit it, since: from when it was bowled, at: [x, y, z], face: [x, y, z] } on the
// pitch, from where he stands; { K, u } the stroke itself (strokes.js)
const fp = new V3(), fn = new V3();
function ask(r, name, kind, o) {
  const S = r.fs, Z = r.body.scale, F = r.filmed || (r.filmed = {}), K = o.K; F.name = name; F.kind = kind; F.t = o.t || 0; F.near = o.near === undefined ? 1 : o.near; F.seed = r.seed || 0; F.u = o.u; F.since = o.since || 0; F.K = K || null; F.d = 0; F.T = o.T || 0.22; F.steps = !!o.steps; F.base = Math.PI / 2 - r.yawV; if (Math.abs(F.base) < 0.002) F.base = 0; F.p = null; F.key = null;
  if (K) { F.p = fp.set(-K.P.z, K.P.y, K.P.x); F.n = fn.set(-K.N.z, K.N.y, K.N.x); F.d = clamp(K.res.d || 0, -0.24, 0.24); F.key = K; }
  else if (o.at) { F.p = fp.set(-o.at[2] / Z.z, clamp(o.at[1] / Z.y, 0.04, 2), o.at[0] / Z.x); F.n = fn.set(-o.face[2], o.face[1], o.face[0]).normalize(); F.key = o.at.concat(o.face).map((x) => Math.round(x * 50)).join(); }
  const now = S && S.on ? S.take : null; F.take = kind === 'play' && now && takes(name).includes(now) || !F.p ? pick(r, name, null, null, now) : pick(r, name, F.p, F.n, now); return F.take ? F : null;
}

// him at one moment of a take, c seconds from contact, as it was played or (a) as fitTo has it: for the tools
const pose = (r, clip, c, a) => { facts(r, clip); body(r, clip, c, a || NONE); return bat; }, show = (r, clip, c, a) => { pose(r, clip, c, a); tracks(r, clip, c); arms(r, 1, 1); return bat; };

export const Filmed = { has, ask, before, step, pose, show, fitTo, turnFor, facts, takes, ready, waits, none, STILL, HANG };
