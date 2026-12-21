// How a batsman plays each stroke. Every stroke is built outwards from the instant bat meets ball: the engine says where the
// ball is, which way the face points and when, and the hands, the swing, the shoulders, the hips and the feet are arranged so
// that the blade is exactly there at exactly that moment, travelling the way the ball is about to go. (Or, if he has missed
// it, exactly where he thought it would be.)
//
// Worked in pitch-aligned coordinates from where he stands: +x the off side, +y up, -z towards the bowler. "az" is a
// direction on the ground: 0 back past the bowler, 90 square on the off side, -90 square leg.
(function (CK) {
  'use strict';
  const V3 = THREE.Vector3, Quat = THREE.Quaternion;
  const { clamp, lerp, smooth, DEG } = CK.util;
  const P = CK.Poses, toLocal = CK.rigUtil.toLocal;
  const UP = new V3(0, 1, 0);
  const dirAz = (az, o) => o.set(Math.sin(az), 0, -Math.cos(az));
  const SWEET = 0.55;                                    // from the middle of the grip to the middle of the bat

  // phi: which way the chest faces at contact and at the finish (90 is side on, 0 is square to the bowler).
  // F: how long the follow-through takes. turn: how far the bat has to come round to the ball, and goes on after it.
  // lead: direction of the swing compared with the face (a flick comes down straight and the wrists turn it).
  const ST = {
    drive:     { up: 1, phi: [60, 18],  F: 0.36, turn: [142, 205], hands: [0.10, 0.74, -0.26], lead: 1 },
    square:    { up: 1, phi: [74, 42],  F: 0.34, turn: [135, 165], hands: [0.20, 0.66, -0.20], lead: 0.85, tilt: 0.45 },
    flick:     { up: 1, phi: [48, -8],  F: 0.32, turn: [138, 150], hands: [-0.20, 0.56, -0.22], lead: 0.30, roll: 1.35 },
    glance:    { up: 1, phi: [58, 25],  F: 0.30, turn: [105, 45],  hands: [-0.02, 0.36, -0.42], lead: 0.10, roll: 1.2 },
    late:      { up: 1, phi: [92, 84],  F: 0.30, turn: [105, 40],  hands: [0.34, 0.22, -0.02], lead: 0.2, roll: 1.1, tilt: 0.75 },
    defend:    { up: 1, phi: [72, 66],  F: 0.26, turn: [70, 0],    hands: null, lead: 1 },
    punch:     { up: 1, phi: [66, 40],  F: 0.32, turn: [125, 95],  hands: [0.10, 0.58, -0.42], lead: 1 },
    scoop:     { up: 1, phi: [35, 20],  F: 0.32, turn: [45, 120],  hands: [-0.05, 0.62, -0.10], lead: 0 },
    pull:      { up: 0, phi: [22, -62], F: 0.36, turn: [128, 165], hands: [-0.26, 0.56, 0.02], face: 0.42, h: [0.92, 1.42] },
    hook:      { up: 0, phi: [16, -80], F: 0.38, turn: [130, 185], hands: [-0.24, 0.66, 0.08], face: 0.40, h: [1.05, 1.62] },
    slog:      { up: 0, phi: [30, -52], F: 0.38, turn: [135, 175], hands: [-0.26, 0.74, 0.02], face: 0.36, h: [0.82, 1.10] },
    cut:       { up: 0, phi: [84, 44],  F: 0.34, turn: [118, 130], hands: [-0.04, 0.60, -0.26], face: 0.42, h: [0.92, 1.45] },
    upper:     { up: 0, phi: [90, 66],  F: 0.32, turn: [95, 80],   hands: [0.16, 0.72, -0.12], face: 0.42, h: [1.0, 1.75] },
    sweep:     { up: 0, phi: [22, -46], F: 0.34, turn: [120, 150], hands: [-0.34, 0.50, -0.02], face: 0.42, h: [0.50, 0.70], knee: 1 },
    slogsweep: { up: 0, phi: [26, -52], F: 0.38, turn: [130, 175], hands: [-0.26, 0.74, 0.02], face: 0.40, h: [0.55, 0.78], knee: 1 },
    paddle:    { up: 0, phi: [30, 5],   F: 0.28, turn: [70, 55],   hands: [-0.28, 0.34, -0.20], face: 0.45, h: [0.45, 0.60], knee: 1 },
    reverse:   { up: 0, phi: [70, 118], F: 0.34, turn: [115, 120], hands: [0.34, 0.50, -0.04], face: 0.42, h: [0.50, 0.70], knee: 1, rev: 1 },
  };

  const v1 = new V3(), v2 = new V3(), v3 = new V3(), v4 = new V3();
  const mt = new THREE.Matrix4();
  const quatOf = (B, N, q) => { v1.crossVectors(B, N).normalize(); return q.setFromRotationMatrix(mt.makeBasis(v1, B, N)); };

  // a value that goes from a to c over D seconds and on to f over F, smoothly through the middle (u: seconds from contact)
  function through(u, D, F, a, c, f) {
    const A = (c - a) / D, B = (f - c) / F, m = A * B > 0 ? 2 * A * B / (A + B) * 1.25 : 0;
    if (u <= 0) { const t = clamp(1 + u / D, 0, 1), t2 = t * t, t3 = t2 * t; return a * (2 * t3 - 3 * t2 + 1) + c * (3 * t2 - 2 * t3) + m * D * (t3 - t2); }
    const t = clamp(u / F, 0, 1), t2 = t * t, t3 = t2 * t;
    return c * (2 * t3 - 3 * t2 + 1) + m * F * (t3 - 2 * t2 + t) + f * (3 * t2 - 2 * t3);
  }

  // Everything about one stroke, worked out once. res: the engine's plan. rx, rz: where he stands. yaw: how he is turned.
  function build(res, rx, rz, yaw) {
    const st = ST[res.style] || (res.arc === 'h' ? ST.pull : ST.drive), T = P.tech || CK.batsmen.T.classic, K = { res, st, yaw, T, D: res.swing || 0.15, tc: res.tc, F: st.F * T.F };
    const type = res.type, full = type === 'loft', soft = type === 'push';
    if (soft) K.F = 0.26;
    const Pt = new V3(clamp(res.P.x - rx, -0.75, 1.25), clamp(res.P.y, 0.04, 2.0), res.P.z - rz);
    const N = new V3(res.n.x, res.n.y, res.n.z).normalize();
    // a face never points more than a little up or down in a real stroke, whatever the arithmetic says
    const el = Math.asin(clamp(N.y, -1, 1)), faceAz = Math.atan2(N.x, -N.z), e2 = clamp(el, -0.45, st === ST.scoop ? 1.2 : 0.55);
    dirAz(faceAz, N).multiplyScalar(Math.cos(e2)); N.y = Math.sin(e2);
    const d = clamp(res.d || 0, -0.24, 0.24), front = res.foot === 'front';
    const B = new V3(), W = new V3(), Q = new V3(), G = new V3(), Dn = new V3();
    let l = SWEET;
    if (st.up) {
      B.set(0, -1, 0).addScaledVector(N, N.y).normalize();
      W.crossVectors(N, UP).normalize();                                              // across the face, towards the off side when he drives straight
      if (faceAz > Math.PI / 2 || faceAz < -Math.PI / 2) W.negate();
      // the further away it is, the more the blade slopes out to it from the hands
      const tilt = clamp((Pt.x - (front ? 0.40 : 0.36)) * 0.85, -0.45, 0.85) + (st.tilt || 0) * clamp(Pt.x, 0, 1);
      v2.set(1, 0, 0).addScaledVector(N, -N.x).addScaledVector(B, -B.x); if (v2.lengthSq() < 0.04) v2.copy(W); v2.normalize();
      B.multiplyScalar(Math.cos(tilt)).addScaledVector(v2, Math.sin(tilt)).normalize();
      if (st === ST.late || st === ST.glance) {
        // the face is turned square, so the blade simply hangs from wherever the hands are most at home, close to him
        B.set(Pt.x, Pt.y, Pt.z).sub(v2.set(st === ST.late ? 0.30 : 0.02, Math.max(0.92, Pt.y + 0.42), st === ST.late ? -0.36 : -0.62)); B.addScaledVector(N, -B.dot(N)).normalize();
        if (B.y > -0.55) { B.y = -0.55; B.addScaledVector(N, -B.dot(N)).normalize(); }
      }
      l = lerp(0.64, 0.46, clamp((Pt.y - 0.1) / 1.0, 0, 1));                          // toe end for a yorker, up by the splice for one that climbs
      v3.crossVectors(N, B).normalize(); if (v3.x < 0) v3.negate();                   // the off-side edge
      Q.copy(Pt).addScaledVector(N, -0.055).addScaledVector(v3, -d);
    } else {
      const rev = st.rev ? -1 : 1, a2 = faceAz + rev * Math.PI / 2;
      dirAz(a2, B);                                                                   // level, square to the face
      Dn.set(0, -1, 0).addScaledVector(N, N.y).normalize();
      l = 0.57;
      const hy = clamp(Pt.y + 0.10, st.h[0], st.h[1]), tau = Math.asin(clamp((hy - Pt.y) / l, -0.35, 0.88));
      B.multiplyScalar(Math.cos(tau)).addScaledVector(Dn, Math.sin(tau)).normalize();
      v3.crossVectors(B, N).normalize(); if (v3.y < 0) v3.negate();                   // the upper edge
      Q.copy(Pt).addScaledVector(N, -0.055).addScaledVector(v3, -d);
    }
    G.copy(Q).addScaledVector(B, -l);
    K.B = B; K.N = N; K.G = G; K.P = Pt; K.Q = Q;
    // the plane of the swing: which way the blade is travelling as it gets there
    const sw = st.up ? (st.lead === 1 ? clamp(faceAz, -1.25, 1.35) : faceAz * st.lead) : faceAz;
    const Ds = K.Ds = new V3(); if (st.up) { dirAz(sw, Ds); Ds.addScaledVector(B, -Ds.dot(B)); if (Ds.lengthSq() < 0.05) Ds.copy(N); Ds.normalize(); } else Ds.copy(N);
    K.k = new V3().crossVectors(B, Ds).normalize();
    v2.crossVectors(Ds, N); K.roll = Math.atan2(v2.dot(B), Ds.dot(N));
    K.in = st.turn[0] * DEG * (soft ? 0.72 : full && st.up ? 1.08 : 1) * T.arc[0];
    K.out = st.turn[1] * DEG * (soft ? 0.30 : 1) * (type === 'defend' ? 1 : T.arc[1]);
    if (K.D < 0.11) K.in *= clamp(K.D / 0.11, 0.55, 1);                               // hurried: it comes from lower down

    // the body
    const outAz = (res.vOut ? Math.atan2(res.vOut.x, -res.vOut.z) : faceAz) / DEG;
    let phC = st.phi[0], phF = st.phi[1];
    if (st === ST.drive || st === ST.punch) { phC += clamp(outAz, -50, 60) * 0.20; phF += clamp(outAz, -50, 70) * 0.55; if (soft) phF = lerp(phC, phF, 0.4); }
    K.tw = [-0.30, (90 - phC) * DEG, (90 - phF) * DEG];
    K.htw = [-0.06, K.tw[1] * (st.up ? 0.62 : 0.80), K.tw[2] * (st.up ? 0.62 : 0.76)];
    const s0 = P.techFeet(P.trig, []), f = K.feet = { ff0: [s0[0], s0[1]], bf0: [s0[2], s0[3]] };
    const hipC = K.hipC = new V3(), hipF = K.hipF = new V3();
    if (st.knee) {
      // down on the back knee, front leg out towards the pitch of the ball
      f.ff = [clamp(Pt.x - (st.rev ? 0.10 : 0.16), -0.25, 0.55), clamp(Pt.z + 0.30, -1.05, -0.55)]; f.bf = [-0.04, 0.30]; f.kneel = 1;
      hipC.set(lerp(f.ff[0], f.bf[0], 0.62), 0.50, lerp(f.ff[1], f.bf[1], 0.55)); f.toe = [0.9, 0.5];
    } else if (st === ST.pull || st === ST.hook) {
      // back and across, then the front leg swings away to open him up to the leg side
      f.bf = [clamp(Pt.x - 0.18, -0.10, 0.30), 0.62]; f.ff = [clamp(Pt.x - 0.62, -0.62, -0.18), 0.24];
      hipC.set(0, 0.95, 0); f.toe = [0.15, 0.05];
    } else if (st === ST.slog) {
      f.ff = [clamp(Pt.x - 0.52, -0.42, 0.22), clamp(Pt.z + 0.42, -0.85, -0.35)]; f.bf = [clamp(Pt.x * 0.2 - 0.02, -0.08, 0.14), 0.22];
      hipC.set(0, 0.84, 0); f.toe = [0.35, 0.1];
    } else if (!front) {
      const x = clamp(Pt.x - (st === ST.cut || st === ST.upper ? 0.62 : 0.24), -0.18, 0.42);
      f.bf = [x + 0.03, 0.68]; f.ff = [x - 0.03, st === ST.cut ? 0.10 : 0.20];
      hipC.set(x, st === ST.cut ? 0.88 : 0.95, 0.46); f.toe = [0.25, 0];
    } else {
      const wide = st === ST.square ? 0.34 : st === ST.late ? 0.42 : st === ST.glance ? 0.10 : 0.19;
      f.ff = [clamp(Pt.x - wide, -0.32, 0.70), clamp(Pt.z + 0.16, -1.24, -0.42)]; f.bf = [clamp((Pt.x - 0.17) * 0.25, -0.05, 0.12), 0.21];
      if (st === ST.late) f.ff[1] = -0.46;
      if (st === ST.scoop) { f.ff = [0.10, -0.42]; f.bf = [-0.02, 0.24]; }
      const drop = st === ST.scoop ? 0.60 : clamp(0.57 + Pt.y * 0.25, 0.59, 0.80);
      hipC.set(lerp(f.ff[0], f.bf[0], 0.32), drop, lerp(f.ff[1], f.bf[1], 0.32)); f.toe = [0.55, 0.05];
    }
    if (!st.up) {
      // stand where the arms can swing through it: behind the hands, facing the way the chest faces
      dirAz(phC * DEG, v1); const a = st.face;
      const hx = G.x - v1.x * a, hz = G.z - v1.z * a;
      if (st.knee) { hipC.x = lerp(hipC.x, hx, 0.5); hipC.z = lerp(hipC.z, clamp(hz, -0.8, 0.1), 0.5); }
      else { hipC.x = clamp(hx, -0.55, 0.45); hipC.z = clamp(hz, front ? -0.55 : 0.10, 0.62); }
      if (st === ST.pull || st === ST.hook || st === ST.slog) {                        // feet either side of him, square to the bowler
        f.bf[0] = clamp(hipC.x + 0.17, -0.2, 0.42); f.ff[0] = hipC.x - 0.24; f.bf[1] = hipC.z + (st === ST.slog ? 0.12 : 0.17); f.ff[1] = hipC.z + (st === ST.slog ? -0.40 : -0.10); if (T.key === 'power' && st === ST.slog) f.ff[0] -= 0.12;      // the front leg cleared out of the way
      }
    }
    hipF.copy(hipC);
    if (front && !st.knee && st.up && type !== 'defend') { hipF.z -= 0.08; hipF.y += full ? 0.10 : 0.05; hipF.x = lerp(hipC.x, f.ff[0], 0.25); }
    if (!front && st.up && type !== 'defend') { hipF.z -= 0.06; hipF.y -= 0.01; }
    if (st === ST.slog) { hipF.y += 0.05; hipF.x -= 0.05; }
    // where the hands start and finish
    K.G0 = new V3(T.top.G[0] + (s0[0] + s0[2]) / 2 - 0.02, T.top.G[1] - (0.84 - T.hip) * 0.6 + 0.05, T.top.G[2] + (s0[1] + s0[3]) / 2);
    K.Gf = new V3(); const h = st.hands;
    if (!h) K.Gf.copy(G).addScaledVector(N, 0.03);
    else if (soft) { K.Gf.copy(G).addScaledVector(Ds, 0.20); K.Gf.y += 0.14; }
    else {
      K.Gf.set(hipF.x + h[0], hipF.y + h[1], hipF.z + h[2]);
      if (st === ST.drive || st === ST.punch) { dirAz(clamp(outAz, -60, 70) * DEG, v1); K.Gf.addScaledVector(v1, 0.14); if (full) K.Gf.y += 0.10; }
    }
    // the bat at the top of the backlift, and wrapped round at the finish
    K.q0 = quatOf(v2.set(T.top.B[0], T.top.B[1], T.top.B[2]).normalize(), v3.set(0.75, 0.45, -0.45).addScaledVector(v2, -v3.dot(v2)).normalize(), new Quat());
    K.qf = null;
    if (!st.up) {
      const rev = st.rev ? -1 : 1, a = faceAz + rev * (Math.PI / 2 - K.out);
      dirAz(a, v2); v2.y = st === ST.cut ? 0.75 : st.knee && st !== ST.slogsweep ? 0.30 : 0.62; v2.normalize();
      dirAz(a - rev * Math.PI / 2, v3); v3.addScaledVector(v2, -v3.dot(v2)).normalize();
      K.qf = quatOf(v2, v3, new Quat());
    } else if (st === ST.drive || st === ST.square) {
      // up and over the front shoulder
      dirAz(clamp(outAz, -60, 80) * DEG, v1);
      if (!soft) { v2.set(-0.30, 0.78, 0.55).addScaledVector(v1, -0.18).normalize(); v3.copy(v1).negate().addScaledVector(UP, 0.5); v3.addScaledVector(v2, -v3.dot(v2)).normalize(); K.qf = quatOf(v2, v3.negate(), new Quat()); }
    }
    // each man's own flourish: a whip round the shoulder, a pointed bat, the bottom hand coming off, a pull on one leg
    K.one = !soft && type !== 'defend' && (T.fin === 'whip' && (st === ST.flick || st === ST.drive && outAz < -8) || T.fin === 'point' && (st === ST.square || st === ST.drive) || T.fin === 'low' && st === ST.cut);
    if (T.fin === 'wrap' && full && st === ST.drive) { K.Gf.x -= 0.16; K.Gf.y += 0.10; K.Gf.z += 0.10; K.tw[2] += 0.35; K.htw[2] += 0.22; }
    if (T.fin === 'low' && st.up && !soft) K.Gf.y -= 0.14;
    if (T.fin === 'high' && (st === ST.drive || st === ST.punch) && !soft) K.Gf.y += 0.07;
    K.heli = full && st === ST.flick && (T.fin === 'whip' || T.fin === 'wrap');                       // the bat whirled right round over his head
    if (K.heli) { K.out = 330 * DEG; K.F *= 1.25; K.Gf.set(hipF.x - 0.02, hipF.y + 0.98, hipF.z - 0.06); }
    K.leg = (st === ST.pull || st === ST.hook) && (T.key === 'shuffle' || T.key === 'power' || T.key === 'tall') ? 1 : 0;
    // how fast the blade is turning as it meets the ball, and how the follow-through has to slow down from there
    const w = 1.98 * K.in / K.D; K.n = K.out > 0.05 ? clamp(w * K.F / K.out, 1.6, 4.2) : 1;
    K.d0 = new Quat().copy(K.q0).multiply(path(K, -K.D, qA).invert());
    K.df = K.qf ? new Quat().copy(K.qf).multiply(path(K, K.F, qA).invert()) : null;
    return K;
  }

  const qA = new Quat(), qB = new Quat(), qR = new Quat(), qI = new Quat(), Bt = new V3(), Nt = new V3();
  // the blade on the plane of its swing, u seconds from contact
  function path(K, u, q) {
    let th, roll;
    if (u <= 0) { const s = clamp(1 + u / K.D, 0, 1); th = -K.in * (1 - (0.30 * s + 0.70 * Math.pow(s, 2.4))); roll = smooth((s - 0.35) / 0.65); }
    else { const v = clamp(u / K.F, 0, 1); th = K.out * (1 - Math.pow(1 - v, K.n)); roll = 1 + ((K.st.roll || 1) - 1) * smooth(v * 1.6); }
    Nt.copy(K.Ds).applyQuaternion(qR.setFromAxisAngle(K.B, K.roll * roll));
    qR.setFromAxisAngle(K.k, th);
    return quatOf(v2.copy(K.B).applyQuaternion(qR), v3.copy(Nt).applyQuaternion(qR), q);
  }

  const gW = new V3(), hW = new V3(), lW = new V3();
  // u: seconds from the moment of contact. pre: how much of the first movement of the feet is already done (0..1)
  function pose(p, K, u, pre) {
    const st = K.st, D = K.D, F = K.F, type = K.res.type;
    P.base(p);
    const s = clamp(1 + u / D, 0, 1), v = clamp(u / F, 0, 1);
    // the bat
    path(K, u, qA);
    if (u < 0) { qB.copy(qI.identity()).slerp(K.d0, 1 - smooth(s / 0.55)); qA.premultiply(qB); }
    else if (K.df) { qB.copy(qI.identity()).slerp(K.df, smooth((v - 0.25) / 0.75)); qA.premultiply(qB); }
    Bt.set(0, 1, 0).applyQuaternion(qA); Nt.set(0, 0, 1).applyQuaternion(qA);
    // the hands
    const G0 = K.G0, G = K.G, Gf = K.Gf;
    gW.set(through(u, D, F, G0.x, G.x, Gf.x), through(u, D, F, G0.y, G.y, Gf.y), through(u, D, F, G0.z, G.z, Gf.z));
    if (type === 'defend' && u > 0) gW.copy(G).lerp(Gf, smooth(v));
    // feet and hips: the stride is under way before the bat comes down, and planted before it arrives
    const fe = K.feet, p0 = 0.72 * smooth(clamp(pre || 0, 0, 1)), a = p0 + (1 - p0) * smooth(s / 0.78) + 0, raw = clamp(s / 0.78, 0, 1);
    const ffx = lerp(fe.ff0[0], fe.ff[0], a), ffz = lerp(fe.ff0[1], fe.ff[1], a), bfx = lerp(fe.bf0[0], fe.bf[0], a), bfz = lerp(fe.bf0[1], fe.bf[1], a);
    const step = Math.sin(Math.PI * raw) * (1 - p0) * 0.16, front = K.res.foot === 'front';
    const hc = smooth(clamp((s - 0.05) / 0.95, 0, 1)), h0y = K.T.hip;
    const sx0 = lerp((fe.ff0[0] + fe.bf0[0]) / 2, K.hipC.x, p0 * 0.8), sz0 = lerp((fe.ff0[1] + fe.bf0[1]) / 2, K.hipC.z, p0 * 0.8), sy0 = lerp(h0y, K.hipC.y, p0 * 0.6);
    hW.set(lerp(sx0, K.hipC.x, hc), lerp(sy0, K.hipC.y, hc), lerp(sz0, K.hipC.z, hc));
    if (u > 0) hW.lerp(K.hipF, smooth(v));
    // shoulders within reach of the handle, head over the ball
    const ly0 = 0.5; let vx = gW.x - hW.x, vy = gW.y - (hW.y + ly0), vz = gW.z - hW.z;
    const len = Math.hypot(vx, vy, vz), want = 0.44; lW.set(0, ly0, 0);
    if (len > want) { const k = Math.min(0.36, len - want) / len; lW.x += vx * k; lW.y += vy * k * 0.6; lW.z += vz * k; }
    const into = smooth(s / 0.9) * (1 - 0.55 * smooth(v));
    if (front && st.up && st !== ST.scoop) { lW.z -= 0.17 * into; lW.x += 0.05 * into; }
    else if (!front && st.up) { lW.z += 0.07 * into; }
    else if (st === ST.cut || st === ST.upper) { lW.x += 0.10 * into; lW.y -= 0.03 * into; }
    else if (st === ST.pull || st === ST.hook) { lW.z += 0.05 * into; lW.x += 0.04 * into; }
    lW.y = Math.max(0.22, lW.y);
    const yaw = K.yaw;
    toLocal(hW.x, hW.y, hW.z, yaw, p.hip); toLocal(lW.x, lW.y, lW.z, yaw, p.lean);
    const heel = front && !fe.kneel ? 0.09 * smooth(v * 1.3) * (type === 'defend' ? 0.4 : 1) + 0.03 * hc : 0;
    toLocal(ffx, 0.07 + (front ? step : 0), ffz, yaw, p.footL);
    toLocal(bfx, 0.07 + (front ? heel : step) + (fe.kneel ? 0.03 * a : 0), bfz, yaw, p.footR);
    if (!st.up && !front) p.footL.y += (0.10 + 0.20 * K.leg * smooth(v * 2.2)) * smooth(s) * (1 - smooth(v * 1.4 - (K.leg ? 0.7 : 0))) * (st === ST.cut ? 0 : 1);      // rocking back, the front foot comes off the ground: some swivel right round on the other leg
    else if (!front && st.up) p.footL.y += 0.05 * smooth(s) * (1 - smooth(v));                         // up on his toes
    p.twist = through(u + 0.012, D, F * 1.1, K.tw[0], K.tw[1], K.tw[2]);
    p.hipTwist = through(u + 0.03, D, F, K.htw[0], K.htw[1], K.htw[2]);
    p.toeL = lerp(0, fe.toe[0], a) * (1 - 0.4 * smooth(v)); p.toeR = lerp(0, fe.toe[1], a) - p.hipTwist * 0.55 * (st.up ? 1 - 0.6 * smooth(v) : 0.35);
    if (!st.up && !front) p.toeL -= p.hipTwist * 0.25;
    toLocal(gW.x, gW.y, gW.z, yaw, p.batG); toLocal(Bt.x, Bt.y, Bt.z, yaw, p.batB); toLocal(Nt.x, Nt.y, Nt.z, yaw, p.batN);
    p.handL.copy(p.batG).addScaledVector(p.batB, -0.07); p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
    // the bottom hand comes off the bat as it goes through
    if (K.one && v > 0.2) { const w = smooth((v - 0.2) / 0.5); v4.set(p.hip.x - 0.30, p.hip.y + 0.30, p.hip.z + 0.22); p.handR.lerp(v4, w); }
    // eyes on the ball until it has gone
    toLocal(K.P.x - hW.x - lW.x, K.P.y - hW.y - lW.y - 0.35, K.P.z - hW.z - lW.z, yaw, v4);
    const hd = Math.hypot(v4.x, v4.z); p.headYaw = clamp(Math.atan2(v4.x, v4.z), -0.4, 1.9); p.headPitch = clamp(-Math.atan2(v4.y, Math.max(hd, 0.35)), -0.2, 0.75) * smooth(s / 0.8 + 0.2);
    p.batOn = 1;
    return p;
  }

  // Shouldering arms: the bat up out of harm's way, front pad to the line. w: how far into it he is
  function leave(p, w, yaw) {
    P.batStance(p, 1, 0);
    toLocal(0.10, 0.07, -0.55 * w - 0.25 * (1 - w), yaw, p.footL); toLocal(0.06, 0.07, 0.22, yaw, p.footR);
    toLocal(0.06 * w, 0.84 - 0.05 * w, -0.16 * w, yaw, p.hip); toLocal(-0.02, 1, -0.10 * w, yaw, p.lean);
    toLocal(lerp(0.24, 0.10, w), lerp(1.08, 1.52, w), lerp(0.36, 0.16, w), yaw, p.batG);
    toLocal(0.15, 0.95, lerp(0.62, 0.35, w), yaw, p.batB); p.batB.normalize();
    p.handL.copy(p.batG).addScaledVector(p.batB, -0.07); p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
    p.twist = 0.1 * w; p.toeL = 0.4 * w;
  }
  // Getting underneath a bouncer
  function duck(p, w, yaw) {
    P.batStance(p, 0.4, 0);
    p.hip.y -= 0.34 * w; toLocal(-0.18 * w, 1, -0.30 * w, yaw, p.lean); p.headPitch = 0.55 * w;
    toLocal(0.10, 0.80 - 0.18 * w, 0.18, yaw, p.batG); toLocal(0.25, 0.1, 0.95, yaw, p.batB); p.batB.normalize();
    p.handL.copy(p.batG).addScaledVector(p.batB, -0.07); p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
  }

  CK.Strokes = { build, pose, leave, duck, ST };
})(window.CK = window.CK || {});
