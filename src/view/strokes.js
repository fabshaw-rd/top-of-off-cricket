// How a batsman plays each stroke. Every stroke is built outwards from the instant bat meets ball: the engine says where the
// ball is, which way the face points and when, and the hands, the swing, the shoulders, the hips and the feet are arranged so
// that the blade is exactly there at exactly that moment, travelling the way the ball is about to go. (Or, if he has missed
// it, exactly where he thought it would be.)
//
// Three phases, and his weight goes through all of them:
//   trigger and backlift   from the ball leaving the hand to 180 ms before contact (rig.js, batReady): weight on to the back or
//                          the front foot, hips and shoulders wound up, bat to the top;
//   downswing and contact  the last 180 ms: the hips let go first, the shoulders come after them, then the hands, and the bat,
//                          hanging back behind the hands, comes through last and fastest, exactly at the ball;
//   follow-through         450 ms: what the bat has left carries it on round, and he slows it like a spring with a damper on it.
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
  const DOWN = 0.18, FOLLOW = 0.45;                      // seconds
  const HURRY = 0.13;                                    // however late he decides, the bat has been coming down for this long: he had begun to shape for something
  const LEAD = { hips: 0.070, shoulders: 0.036, hands: 0.016 };       // how long before contact each is at its fastest. (The bat: at contact.)
  const COIL = { hips: -0.20, shoulders: -0.27 };        // wound up, at the top of the backlift
  const PF = 0.45;                                       // how far the pelvis goes with the chest: as in human.js and arms.js
  const LAG = [0.20, 3.0];                               // how much of the swing is made evenly, and how late the rest of it comes

  // phi: which way the chest faces at contact and at the finish (90 is side on, 0 is square to the bowler).
  // F: how long the follow-through takes. turn: how far the bat has to come round to the ball, and goes on after it.
  // lead: direction of the swing compared with the face (a flick comes down straight and the wrists turn it).
  const ST = {
    drive:     { up: 1, phi: [60, 18],  F: 0.36, turn: [142, 205], hands: [0.10, 0.74, -0.26], lead: 1 },
    square:    { up: 1, phi: [74, 42],  F: 0.34, turn: [135, 165], hands: [0.20, 0.66, -0.20], lead: 0.85, tilt: 0.45 },
    flick:     { up: 1, phi: [34, -18],  F: 0.32, turn: [138, 150], hands: [-0.20, 0.56, -0.22], lead: 0.30, roll: 1.35 },
    glance:    { up: 1, phi: [36, 8],  F: 0.30, turn: [105, 45],  hands: [-0.02, 0.36, -0.42], lead: 0.10, roll: 1.2 },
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

  // One link of the chain: from a at the top of the backlift it gathers speed all the way until `lead` seconds before contact,
  // and from there it is a body with a load on it running down, quickly at first, to f. k: where it is at its fastest.
  function whip(u, D, F, a, k, f) {
    const A = (k - a) / D, B = (f - k) / F; if (A * B <= 0) return through(u, D, F, a, k, f);
    const m = Math.sign(A) * Math.min(1.5 * Math.abs(A), Math.abs(f - k) / 0.045);
    if (u <= 0) { const t = clamp(1 + u / D, 0, 1), t2 = t * t, t3 = t2 * t; return a * (2 * t3 - 3 * t2 + 1) + k * (3 * t2 - 2 * t3) + m * D * (t3 - t2); }
    const r = m / B; if (r <= 1.02) return through(u, D, F, a, k, f);                         // (nothing to run down: it is carried right through)
    let x = r; for (let i = 0; i < 6; i++) x = r * (1 - Math.exp(-x));                          // how many times over it could run down in F
    return k + (f - k) * (1 - Math.exp(-x * clamp(u / F, 0, 1))) / (1 - Math.exp(-x));
  }
  // where k has to be for it to pass through c at contact itself
  function aimed(lead, F, a, c, f) {
    const g = (k) => whip(lead, DOWN - lead, F, a, k, f); if ((c - a) * (f - c) <= 0) { let k = c; for (let i = 0; i < 6; i++) k += c - g(k); return k; }
    let lo = a, hi = c; for (let i = 0; i < 24; i++) { const m = (lo + hi) / 2; if ((g(m) - c) * (c - a) > 0) hi = m; else lo = m; } return (lo + hi) / 2;
  }
  const chain = (K, u, S) => whip(u + S.lead, DOWN - S.lead, S.F, S.a, S.k, S.f);
  const link = (lead, F, a, c, f) => ({ lead, F, a, f, k: aimed(lead, F, a, c, f) });
  // the bat after contact: a spring pulling it to where the stroke finishes, with a damper; it starts with the speed it had
  function spring(K, u) { const e = Math.exp(-K.sz * u), c = Math.cos(K.sd * u), s = Math.sin(K.sd * u); return K.out - e * (K.out * c + (K.sz * K.out - K.w0) / K.sd * s); }

  // Everything about one stroke, worked out once. res: the engine's plan. rx, rz: where he stands. yaw: how he is turned.
  const nameOf = (res) => (ST[res.style] ? res.style : res.arc === 'h' ? 'pull' : 'drive') + (res.foot === 'front' ? 'F' : 'B');
  // size: how big he is drawn. The pose is worked out for a man of 1 x 1, so for him the ball is that much further off, or nearer
  // like: the stroke he has been shaping to play (view.js). If it is this one, near enough, most of the thinking is already done
  function build(res, rx, rz, yaw, bare, size, like) {
    const st = ST[res.style] || (res.arc === 'h' ? ST.pull : ST.drive), T = P.tech || CK.batsmen.T.classic, K = { res, st, name: nameOf(res), yaw, T, D: Math.max(HURRY, res.swing || 0.15), tc: res.tc, F: FOLLOW };
    { const left = Math.min(res.swing || 0.15, Math.max(0.012, res.tc - (res.t0 === undefined ? res.tc - 0.15 : res.t0))); K.join = Math.min(0.10, left * 0.6); K.joinB = clamp(left * 1.15, 0.11, 0.16); K.left = left; }       // how long he has to get into it from however he was: the bat by the time the ball is there, his body a little longer
    const type = res.type, full = type === 'loft', soft = type === 'push';
    const Z = K.size = size || { x: 1, y: 1, z: 1 }, Pt = new V3(clamp((res.P.x - rx) / Z.x, -0.75, 1.25), clamp(res.P.y / Z.y, 0.04, 2.0), (res.P.z - rz) / Z.z);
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
        B.set(Pt.x, Pt.y, Pt.z).sub(v2.set(st === ST.late ? Math.min(0.30, Pt.x - 0.14) : clamp(Pt.x + 0.08, -0.22, 0.10), Math.max(0.92, Pt.y + 0.42), Pt.z - (st === ST.late ? 0.20 : 0.16))); B.addScaledVector(N, -B.dot(N)).normalize();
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
    K.B = B; K.N = N; K.G = G; K.P = Pt; K.Q = Q; K.l = l;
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
    if (st === ST.glance) { phC = clamp(34 + Pt.x * 190, front ? -8 : -36, 45); phF = phC - 18; }
    K.tw = [COIL.shoulders, (90 - phC) * DEG, (90 - phF) * DEG];
    K.htw = [COIL.hips, 0, K.tw[2] * (st.up ? 0.62 : 0.76)]; K.htw[1] = lerp(K.tw[1] * (st.up ? 0.62 : 0.80), K.htw[2], type === 'defend' ? 0.1 : 0.45);      // by contact the hips are well on their way: it is they that bring the rest round
    // (part of the way the hips face comes from the trunk above them, rig.js: this is all of it, so that it is the hips themselves that lead)
    { const hp = K.htw.map((h, i) => h * (1 - PF) + K.tw[i] * PF); K.Hi = link(LEAD.hips, FOLLOW * 0.72, hp[0], hp[1], hp[2]); } K.Sh = link(LEAD.shoulders, FOLLOW * 0.90, K.tw[0], K.tw[1], K.tw[2]);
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
      if (st === ST.glance) { hipC.x = clamp(Pt.x + 0.24, -0.16, 0.30); hipC.z = clamp(Pt.z + 0.30, 0.40, 0.66); f.bf = [hipC.x + 0.10, hipC.z + 0.10]; f.ff = [hipC.x - 0.08, hipC.z - 0.16]; }
    } else {
      const wide = st === ST.square ? 0.34 : st === ST.late ? 0.42 : st === ST.glance ? 0.10 : 0.19;
      f.ff = [clamp(Pt.x - wide, -0.32, 0.70), clamp(Pt.z + 0.16, -1.24, -0.42)]; f.bf = [clamp((Pt.x - 0.17) * 0.25, -0.05, 0.12), 0.21];
      if (st === ST.late) f.ff[1] = -0.46;
      if (st === ST.scoop) { f.ff = [0.10, -0.42]; f.bf = [-0.02, 0.24]; }
      const drop = st === ST.scoop ? 0.60 : clamp(0.68 + Pt.y * 0.24, 0.70, 0.88);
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
      if (st === ST.drive || st === ST.punch || st === ST.square || st === ST.flick) {                       // out in front of the front shoulder, along the stroke
        dirAz(clamp(outAz, -60, 70) * DEG, v1); const lz = front ? -0.22 : -0.04;
        K.Gf.set(hipF.x + 0.02 + (st === ST.flick ? -0.06 : 0), hipF.y + h[1] - 0.05, hipF.z + lz - 0.18).addScaledVector(v1, 0.42); if (full) K.Gf.y += 0.10;
      }
    }
    // on the way there the arms go out after the ball, along the line of the stroke, before they come up
    K.Gm = null;
    if (st.up && h && !soft && st !== ST.late && st !== ST.glance && st !== ST.scoop) {
      const a = clamp(outAz, -70, 78) * DEG, k = st === ST.flick ? 0.40 : st === ST.square ? 0.46 : 0.50; dirAz(a, v1);
      K.Gm = new V3(hipF.x + 0.04, hipF.y + 0.40 + (full ? 0.10 : 0), hipF.z - (front ? 0.20 : 0.06)).addScaledVector(v1, k);
    }
    if (!st.up && h && !soft && st !== ST.paddle) {
      // swung across: the arms stay out in front of a chest that is turning with them, and come in only at the end
      dirAz((phC + (phF - phC) * 0.55) * DEG, v1); const top = st.knee ? 0.40 : 0.44; K.Gm = new V3(hipF.x, lerp(G.y, hipF.y + top, 0.6), hipF.z).addScaledVector(v1, st === ST.cut || st === ST.upper ? 0.50 : 0.47);
      dirAz(phF * DEG, v1); K.Gf.set(hipF.x, hipF.y + h[1], hipF.z).addScaledVector(v1, 0.33); dirAz((phF - (st.rev ? -90 : 90)) * DEG, v1); K.Gf.addScaledVector(v1, st === ST.cut || st === ST.upper ? 0.02 : 0.10);
    }
    // the bat at the top of the backlift, and wrapped round at the finish
    K.q0 = quatOf(v2.set(T.top.B[0], T.top.B[1], T.top.B[2]).normalize(), P.face(v2, 0, -v2.z, v2.y, 1, 0, 0, P.OPEN, v3), new Quat());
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
    if (K.heli) { K.out = 330 * DEG; K.Gf.set(hipF.x - 0.02, hipF.y + 0.98, hipF.z - 0.06); }
    K.leg = (st === ST.pull || st === ST.hook) && (T.key === 'shuffle' || T.key === 'power' || T.key === 'tall') ? 1 : 0;
    // how fast the blade is turning as it meets the ball, and how the follow-through has to slow down from there
    const dead = type === 'defend';                                                    // (a dead bat has all but stopped by the time the ball is on it)
    K.w0 = (dead ? 0.12 : LAG[0] + (1 - LAG[0]) * LAG[1]) * K.in / K.D;
    { const wn = clamp(K.out > 0.3 ? 1.12 * K.w0 / K.out : 22, 9.5, 24) / T.F, z = K.heli ? 1 : 0.82; K.sz = z * wn; K.sd = wn * Math.sqrt(Math.max(1e-4, 1 - z * z)); }
    K.d0 = new Quat().copy(K.q0).multiply(path(K, -K.D, qA).invert());
    K.df = K.qf ? new Quat().copy(K.qf).multiply(path(K, K.F, qA).invert()) : null;
    K.key = [Pt.x, Pt.y, faceAz, full ? 0.5 : 0];
    if (!bare && CK.Arms && CK.Arms.ready) { if (like && like.fit && like.name === K.name && Math.hypot(like.key[0] - K.key[0], like.key[1] - K.key[1], 0.4 * (like.key[2] - K.key[2])) < 0.12) borrow(K, like); else fit(K); }
    return K;
  }

  const qA = new Quat(), qB = new Quat(), qR = new Quat(), qI = new Quat(), Bt = new V3(), Nt = new V3();
  // how much of the way down it has come. It hangs back behind the hands and then comes through all at once
  const swung = (K, s) => (K.res.type === 'defend' ? 0.88 * (1 - (1 - s) * (1 - s)) + 0.12 * s : LAG[0] * s + (1 - LAG[0]) * Math.pow(s, LAG[1]));
  // the blade on the plane of its swing, u seconds from contact
  function path(K, u, q) {
    let th, roll;
    if (u <= 0) { const s = clamp(1 + u / K.D, 0, 1); th = -K.in * (1 - swung(K, s)); roll = smooth((s - 0.50) / 0.50); }
    else { const v = clamp(u / K.F, 0, 1); th = spring(K, u); roll = 1 + ((K.st.roll || 1) - 1) * smooth(v * 1.6); }
    Nt.copy(K.Ds).applyQuaternion(qR.setFromAxisAngle(K.B, K.roll * roll));
    qR.setFromAxisAngle(K.k, th);
    return quatOf(v2.copy(K.B).applyQuaternion(qR), v3.copy(Nt).applyQuaternion(qR), q);
  }

  // Round the man. What is worked out above says where the bat ought to go; this goes through the stroke from the moment of
  // contact outwards and finds, at each stage, how he would stand and carry the bat so that both arms can do it in comfort:
  // at contact the bat stays exactly where it is and he moves (hips, lean, shoulders); before and after, the bat gives as well.
  // Kept as small corrections at a few moments, joined up by one smooth curve. All in his own frame.
  // 0-2 hips, 3-4 lean, 5 shoulders, 6-8 hands, 9-11 a turn of the bat, 12-14 and 15-17 where the elbows point, 18-19 hands round the handle
  const NC = 22, SIG = [0.12, 0.05, 0.12, 0.15, 0.15, 0.30, 0.10, 0.10, 0.10, 0.45, 0.45, 0.45], STEP = [0.06, 0.03, 0.06, 0.08, 0.08, 0.16, 0.06, 0.06, 0.06, 0.25, 0.25, 0.25];
  const fp = P.newPose ? P.newPose() : CK.newPose(), fq = CK.newPose(), qT = new Quat(), ax_ = new V3();
  function bend(p, X) {
    p.hip.x += X[0]; p.hip.y += X[1]; p.hip.z += X[2]; p.lean.x += X[3]; p.lean.z += X[4]; p.twist += X[5]; p.batG.x += X[6]; p.batG.y += X[7]; p.batG.z += X[8];
    const a = Math.hypot(X[9], X[10], X[11]); if (a > 1e-5) { qT.setFromAxisAngle(ax_.set(X[9] / a, X[10] / a, X[11] / a), a); p.batB.applyQuaternion(qT); p.batN.applyQuaternion(qT); }
  }
  let tall = false;                                       // off the back foot he stands up straight
  // how he is standing: bent over no more than a man bends, and both feet where they are meant to be
  function stand(p) {
    const l = p.lean, t = Math.acos(clamp(l.y / Math.hypot(l.x, l.y, l.z), -1, 1)), past = (x, hi) => (x > hi ? (x - hi) * (x - hi) : 0);
    v4.set(Math.cos(p.hipTwist) * 0.09, 0, -Math.sin(p.hipTwist) * 0.09); const a = p.hip.distanceTo(v3.copy(p.footL).sub(v4)), b = p.hip.distanceTo(v3.copy(p.footR).add(v4));
    // the bat goes round him, not through him
    let hit = 0; const ln = Math.hypot(l.x, l.y, l.z) || 1;
    for (let i = 0; i < 4; i++) {
      const r = 0.14 + i * 0.21, x = p.batG.x + p.batB.x * r, y = p.batG.y + p.batB.y * r, z = p.batG.z + p.batB.z * r;
      const seg = (ax, ay, az, bx, by, bz, R) => { const ux = bx - ax, uy = by - ay, uz = bz - az, q = clamp(((x - ax) * ux + (y - ay) * uy + (z - az) * uz) / (ux * ux + uy * uy + uz * uz), 0, 1), e = Math.hypot(x - ax - ux * q, y - ay - uy * q, z - az - uz * q); if (e < R) hit += (R - e) * (R - e); };
      seg(p.hip.x, p.hip.y, p.hip.z, p.hip.x + l.x / ln * 0.5, p.hip.y + l.y / ln * 0.5, p.hip.z + l.z / ln * 0.5, 0.21);
      for (const f of [p.footL, p.footR]) { const kx = (p.hip.x + f.x) / 2 + (f === p.footL ? 0.06 : 0.02), ky = (p.hip.y + f.y) / 2 + 0.03, kz = (p.hip.z + f.z) / 2 + 0.10; seg(p.hip.x, p.hip.y - 0.05, p.hip.z, kx, ky, kz, 0.13); seg(kx, ky, kz, f.x, f.y, f.z, 0.11); }
    }
    const H = CK.Arms.C.head; for (let i = 0; i < 5; i++) { const r = -0.08 + i * 0.16, e = Math.hypot(p.batG.x + p.batB.x * r - H.x, p.batG.y + p.batB.y * r - H.y, p.batG.z + p.batB.z * r - H.z); if (e < 0.29) hit += 0.6 * (0.29 - e) * (0.29 - e); }
    return 110 * hit + (tall ? 16 * past(t, 0.24) : 5 * past(t, 0.62)) + 60 * (past(a, 0.86) + past(b, 0.92)) + 20 * past(0.42 - p.hip.y, 0);
  }
  // Where to start looking, for each kind of stroke: found once, slowly, from hundreds of starting points (tools/warm.js),
  // so that on the day he only has to adjust to the ball he has been bowled. One row per moment: contact, on, on, on, finish,
  // then back down the other way.
  const WARM = CK.STROKE_WARM || {}, NX = 22;                                    // 20: slope of the bat across the line at contact, 21: how far up the blade
  const near = [{ psi: 0, phi: 0 }, { psi: 0, phi: 0 }], mem = [{ e: new V3(), f: 0, k: 0 }, { e: new V3(), f: 0, k: 0 }], Q0 = new V3(), Bk = new V3();
  function arms(prev, how) {                                                    // both arms for the pose in fq: 0 look everywhere, 1 finish off and note where they are
    const M = CK.Arms; M.body(fq); let q = 0;
    for (let s = 0; s < 2; s++) {
      v4.copy(fq.batG).addScaledVector(fq.batB, s ? 0.06 : -0.07); M.shoulder(s, v4, v3); M.aim(s, v4, fq.batB, fq.batN, v3, M.C, prev ? mem[s].e : null, prev ? mem[s].k : 0, prev ? mem[s].f : 0, prev ? 0.6 : 0);
      if (how) { M.solve(near[s].psi, near[s].phi, true, 5); q += M.cost(M.out.psi, M.out.phi, true); how[12 + s * 3] = M.out.e.x; how[13 + s * 3] = M.out.e.y; how[14 + s * 3] = M.out.e.z; how[18 + s] = M.out.phi; }
      else { M.solve(0, 0, false, 5); near[s].psi = M.out.psi; near[s].phi = M.out.phi; }
    }
    return q;
  }
  // one moment. lean_: how his body was at the moment it takes after (and lk, how much of that to expect here); prev: where the
  // arms were the moment before; start: where to begin looking
  function moment(K, u, lean_, lk, prev, start, grain, rounds, gap, turn_) {
    const M = CK.Arms, hit0 = u === 0, body = hit0 || u <= -K.D + 1e-6, n = body ? 6 : 12, X = new Float64Array(NX), C0 = new Float64Array(12), hold = hit0 ? 0.16 : u < 0 ? 0.30 : 0.22;
    K.fit = null; pose(fp, K, u, 1); if (hit0) Q0.copy(fp.batG).addScaledVector(fp.batB, K.l);
    if (lean_) for (let i = 0; i < 6; i++) C0[i] = lean_[i] * lk;
    for (let i = 0; i < n; i++) X[i] = start[i]; if (hit0) { X[20] = start[20] || 0; X[21] = start[21] || 0; }
    if (prev) for (let s = 0; s < 2; s++) { mem[s].e.set(prev[12 + s * 3], prev[13 + s * 3], prev[14 + s * 3]); mem[s].f = prev[18 + s]; mem[s].k = clamp(0.13 / (gap || 0.05), 1.0, 3.2); }
    // at contact the middle of the bat and the way it faces are settled by the ball; its slope, and how far up the blade he takes it, are not
    const about = () => { const tl = X[20], l = K.l + X[21]; qT.setFromAxisAngle(ax_.copy(fp.batN).normalize(), tl); Bk.copy(fp.batB).applyQuaternion(qT); X[6] = Q0.x - Bk.x * l - fp.batG.x; X[7] = Q0.y - Bk.y * l - fp.batG.y; X[8] = Q0.z - Bk.z * l - fp.batG.z; X[9] = ax_.x * tl; X[10] = ax_.y * tl; X[11] = ax_.z * tl; };
    // his shoulders are not free to twist this way and that from one moment to the next: they turn once, through the stroke (whip)
    if (turn_ !== undefined) { X[5] = C0[5] = turn_; }
    if (hit0) about();
    const val = () => { CK.copyPose(fq, fp); bend(fq, X); let q = M.strain(fq, prev ? mem : null, near, 2); for (let i = 0; i < n; i++) { const d = (X[i] - C0[i]) / SIG[i]; q += hold * d * d; } if (hit0) q += 0.16 * (X[20] * X[20] / 0.06 + X[21] * X[21] / 0.0025); return q + stand(fq); };
    CK.copyPose(fq, fp); bend(fq, X); arms(prev, null); let best = val(), k = grain;
    const list = hit0 ? [0, 1, 2, 3, 4, 5, 20, 21] : body ? [0, 1, 2, 3, 4, 5] : [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], dir = new Int8Array(NX).fill(1);
    for (let it = 0; it < rounds && k > 0.05; it++) {
      let hit = false; const b0 = best;
      for (const i of list) {
        if (i === 5 && turn_ !== undefined) continue; const st = (i === 20 ? 0.14 : i === 21 ? 0.03 : STEP[i]) * k, x = X[i], a0 = near[0].psi, a1 = near[0].phi, c0 = near[1].psi, c1 = near[1].phi;
        for (let t = 0; t < 2; t++) {
          X[i] = x + st * dir[i]; if (i === 20) X[20] = clamp(X[20], -0.6, 0.6); if (i === 21) X[21] = clamp(X[21], -0.10, 0.10); if (i > 19) about();
          const q = val(); if (q < best) { best = q; hit = true; break; }
          near[0].psi = a0; near[0].phi = a1; near[1].psi = c0; near[1].phi = c1; X[i] = x; if (i > 19) about(); dir[i] = -dir[i];
        }
      }
      if (!hit || b0 - best < 0.004) k *= 0.5;
      if (it === 3) { CK.copyPose(fq, fp); bend(fq, X); arms(prev, null); best = val(); }
    }
    CK.copyPose(fq, fp); bend(fq, X); const hard = arms(prev, X); return { u, X, hard, q: best };
  }
  // the ball most like this one
  function warmest(K) { const L = WARM[K.name]; if (!L) return null; let b = null, bd = 1e9; for (const e of L) { const a = e.p, c = K.key, d = Math.hypot((a[0] - c[0]) / 0.25, (a[1] - c[1]) / 0.3, (a[2] - c[2]) / 0.5, a[3] - c[3]); if (d < bd) { bd = d; b = e; } } return b.X; }
  const ZERO = new Float64Array(NX), rnd = (() => { let a = 7; return () => { a = (a * 1664525 + 1013904223) >>> 0; return a / 4294967296 * 2 - 1; }; })();
  // the moments: contact, four after it, three before it. Contact is looked at first, for how he has to stand; then the stroke
  // is gone through in the order it happens, from the top of the backlift, each moment growing out of the one before.
  const WHEN = (K, i) => (i < 5 ? [0, 0.16, 0.36, 0.64, 1][i] * K.F : -[0.28, 0.62, 1][i - 5] * K.D);
  const ORDER = [7, 6, 5, 0, 1, 2, 3, 4], DOWNS = [0.85, 0.72, 0.61];
  function one(K, i, deep, first) {
    const got = K.keys, W = warmest(K), u = WHEN(K, i), was = K.fit, C = K.first, from = i === 7 || first ? null : i === 6 ? got[7].X : i === 5 ? got[6].X : i === 0 ? got[5].X : got[i - 1].X;
    const gap = i === 7 || first ? 0.05 : Math.abs(u - WHEN(K, i === 6 ? 7 : i === 5 ? 6 : i === 0 ? 5 : i - 1)), body = i === 0 ? null : i > 4 ? C : got[i - 1].X, lk = i > 4 ? DOWNS[i - 5] : 0.85, near0 = i === 0 && !first ? C : i > 4 ? C.map((x, j) => (j < 6 ? x * lk : from && j < 12 ? from[j] * 0.8 : 0)) : from || ZERO; let g = null;
    const tw = first ? undefined : C[5] * (i === 0 ? 1 : i > 4 ? 1 + u / K.D : Math.pow(0.85, i));                    // what more his shoulders need at contact comes on evenly on the way down
    tall = K.res.foot === 'back' && !!K.st.up && K.st !== ST.late;
    if (deep) for (let k = 0; k < deep; k++) { const st = k === 0 ? near0 : k === 1 ? ZERO : Float64Array.from({ length: NX }, (_, j) => (j < 12 ? (body && j < 6 ? body[j] * lk : 0) + rnd() * SIG[j] * 2.2 : j === 20 ? rnd() * 0.5 : j === 21 ? rnd() * 0.07 : 0)), r = moment(K, u, body, lk, from, st, 1, 24, gap, tw); if (!g || r.q < g.q) g = r; }
    else { g = moment(K, u, body, lk, from, i === 0 && !first ? C : W ? W[i] : near0, W ? 0.5 : 1, W ? (i === 0 && !first ? 4 : 6) : 10, gap, tw); if (g.hard > 6) { const h = moment(K, u, body, lk, from, g.X, 1, 12, gap, tw); if (h.q < g.q) g = h; } }
    if (first) K.first = g.X; else got[i] = g; K.fit = was;
  }
  // one smooth curve through the moments known so far
  function join(K) {
    const keys = K.keys.filter((g) => g).sort((a, b) => a.u - b.u), n = keys.length;
    for (let i = 0; i < n; i++) { const S = keys[i].S = new Float64Array(NC); if (i === 0 || i === n - 1) continue; const a = keys[i - 1], b = keys[i], c = keys[i + 1], h0 = b.u - a.u, h1 = c.u - b.u; for (let j = 0; j < NC; j++) S[j] = ((b.X[j] - a.X[j]) / h0 * h1 + (c.X[j] - b.X[j]) / h1 * h0) / (h0 + h1); }
    K.fit = keys;
  }
  // The way down is needed at once; what happens after the ball is worked out a piece at a time while the bat comes down,
  // so that no one frame has to do it all.
  function fit(K, deep) { K.keys = []; K.fit = null; K.todo = null; one(K, 0, deep, true); for (const i of deep ? ORDER : ORDER.slice(0, 4)) one(K, i, deep); join(K); K.todo = deep ? null : [1, 2, 3, 4]; return K; }
  // the same, a piece at a time: call it until it says it is done
  function plan(K) { K.keys = []; K.fit = null; K.todo = null; K.steps = [-1].concat(ORDER.slice(0, 4)); return K; }
  function work(K) { if (!K.steps) return true; const i = K.steps.shift(); if (i < 0) one(K, 0, 0, true); else one(K, i, 0); if (K.steps.length) return false; K.steps = null; join(K); K.todo = [1, 2, 3, 4]; return true; }
  function borrow(K, like) { K.keys = []; K.fit = null; K.todo = null; K.first = like.first; for (const i of [5, 6, 7]) K.keys[i] = { u: WHEN(K, i), X: like.keys[i].X, hard: like.keys[i].hard, q: like.keys[i].q }; one(K, 0, 0); join(K); K.todo = [1, 2, 3, 4]; }
  function more(K, u) { const L = K.todo; K.todo = null; do one(K, L.shift(), 0); while (L.length && u > -0.02); join(K); K.todo = L.length ? L : null; }
  const FX = new Float64Array(NC);
  function fitAt(K, u) {
    const k = K.fit, n = k.length; if (u <= k[0].u) { FX.set(k[0].X); return FX; } if (u >= k[n - 1].u) { FX.set(k[n - 1].X); return FX; }
    let i = 0; while (u > k[i + 1].u) i++; const a = k[i], b = k[i + 1], h = b.u - a.u, t = (u - a.u) / h, t2 = t * t, t3 = t2 * t, A = 2 * t3 - 3 * t2 + 1, B = (t3 - 2 * t2 + t) * h, C = 3 * t2 - 2 * t3, E = (t3 - t2) * h;
    for (let j = 0; j < NC; j++) FX[j] = a.X[j] * A + a.S[j] * B + b.X[j] * C + b.S[j] * E; return FX;
  }

  const gW = new V3(), hW = new V3(), lW = new V3(), dn = new V3();
  function handAim(lead, D, F, a, c, f) { let k = c; for (let i = 0; i < 10; i++) k += (c - through(lead, D - lead, F, a, k, f)) * 0.9; return k; }
  // u: seconds from the moment of contact. pre: how much of the first movement of the feet is already done (0..1)
  function pose(p, K, u, pre) {
    if (K.todo) more(K, u);
    const st = K.st, D = K.D, F = K.F, type = K.res.type;
    P.base(p);
    const s = clamp(1 + u / D, 0, 1), v = clamp(u / F, 0, 1);
    // the bat
    path(K, u, qA);
    if (u < 0) { qB.copy(qI.identity()).slerp(K.d0, 1 - smooth(s / 0.85)); qA.premultiply(qB); }
    else if (K.df) { qB.copy(qI.identity()).slerp(K.df, smooth((v - 0.25) / 0.75)); qA.premultiply(qB); }
    Bt.set(0, 1, 0).applyQuaternion(qA); Nt.set(0, 0, 1).applyQuaternion(qA);
    // feet and hips: the stride is under way before the bat comes down, and planted before it arrives
    const fe = K.feet, p0 = 0.72 * smooth(clamp(pre || 0, 0, 1)), a = p0 + (1 - p0) * smooth(s / 0.78) + 0, raw = clamp(s / 0.78, 0, 1);
    const ffx = lerp(fe.ff0[0], fe.ff[0], a), ffz = lerp(fe.ff0[1], fe.ff[1], a), bfx = lerp(fe.bf0[0], fe.bf[0], a), bfz = lerp(fe.bf0[1], fe.bf[1], a);
    const step = Math.sin(Math.PI * raw) * (1 - p0) * 0.16, front = K.res.foot === 'front';
    const hc = smooth(clamp((u + DOWN) / (DOWN - 0.03), 0, 1)), h0y = K.T.hip;                                                       // his weight is over the front leg (or the back one) just before the ball is
    const sx0 = lerp((fe.ff0[0] + fe.bf0[0]) / 2, K.hipC.x, p0 * 0.8), sz0 = lerp((fe.ff0[1] + fe.bf0[1]) / 2, K.hipC.z, p0 * 0.8), sy0 = lerp(h0y, K.hipC.y, p0 * 0.6);
    // going down on one knee takes longer than a swing does: he is still going down as he hits it, and the knee touches just after
    const down = (over) => smooth(clamp((u + D) / (D + over), 0, 1)), hy = fe.kneel ? down(0.17) : hc, hh = fe.kneel ? down(0.08) : hc;
    hW.set(lerp(sx0, K.hipC.x, hh), lerp(sy0, K.hipC.y, hy), lerp(sz0, K.hipC.z, hh));
    if (u > 0 && !fe.kneel) hW.lerp(K.hipF, smooth(v));
    // the hands
    const G0 = K.G0, G = K.G, Gf = K.Gf;
    if (!K.Hn) K.Hn = ['x', 'y', 'z'].map((k) => { const l = Math.min(LEAD.hands, D * 0.25); return { l, k: handAim(l, D, F, G0[k], G[k], Gf[k]) }; });
    { const at = (i, k) => { const h = K.Hn[i]; return through(u + h.l, D - h.l, F, G0[k], h.k, Gf[k]); }; gW.set(at(0, 'x'), at(1, 'y'), at(2, 'z')); }
    if (K.Gm && u > 0) {                                                                  // a curve through all three
      const a = 0.42, t = v; if (t < a) { const q = t / a, q2 = q * q, q3 = q2 * q, m0 = 1.15, m1 = 0.62; for (const k of ['x', 'y', 'z']) { const s0 = (K.Gm[k] - G[k]) * m0, s1 = (Gf[k] - G[k]) * a * m1; gW[k] = G[k] * (2 * q3 - 3 * q2 + 1) + s0 * (q3 - 2 * q2 + q) + K.Gm[k] * (3 * q2 - 2 * q3) + s1 * (q3 - q2); } }
      else { const q = (t - a) / (1 - a), q2 = q * q, q3 = q2 * q; for (const k of ['x', 'y', 'z']) { const s1 = (Gf[k] - G[k]) * (1 - a) * 0.62; gW[k] = K.Gm[k] * (2 * q3 - 3 * q2 + 1) + s1 * (q3 - 2 * q2 + q) + Gf[k] * (3 * q2 - 2 * q3); } }
    }
    if (st.up && u < 0 && !st.knee) {
      // coming down, the hands drop in front of his back hip and go out to the ball from there: past him, not through him
      const a = 0.55, m = s; dn.set(hW.x + 0.30, hW.y + (front ? 0.17 : 0.22), hW.z + 0.07); if (st === ST.scoop) dn.y += 0.1;
      const w = m < a ? smooth(m / a) : 1 - smooth((m - a) / (1 - a)), k = w * 0.8; gW.x += (Math.max(dn.x, gW.x) - gW.x) * k; gW.y += (dn.y - gW.y) * k * 0.85; gW.z += (dn.z - gW.z) * k * 0.6;
    }
    if (type === 'defend' && u > 0) gW.copy(G).lerp(Gf, smooth(v));
    // shoulders within reach of the handle, head over the ball
    const ly0 = 0.5; let vx = gW.x - hW.x, vy = gW.y - (hW.y + ly0), vz = gW.z - hW.z;
    const len = Math.hypot(vx, vy, vz), want = 0.44; lW.set(0, ly0, 0);
    if (len > want) { const k = Math.min(0.36, len - want) / len; lW.x += vx * k; lW.y += vy * k * 0.6; lW.z += vz * k; }
    const into = smooth(s / 0.9) * (1 - 0.75 * smooth(v));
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
    p.twist = chain(K, u, K.Sh); p.hipTwist = (chain(K, u, K.Hi) - PF * p.twist) / (1 - PF);
    p.toeL = lerp(0, fe.toe[0], a) * (1 - 0.4 * smooth(v)); p.toeR = lerp(0, fe.toe[1], a) - p.hipTwist * 0.55 * (st.up ? 1 - 0.6 * smooth(v) : 0.35);
    if (!st.up && !front) p.toeL -= p.hipTwist * 0.25;
    toLocal(gW.x, gW.y, gW.z, yaw, p.batG); toLocal(Bt.x, Bt.y, Bt.z, yaw, p.batB); toLocal(Nt.x, Nt.y, Nt.z, yaw, p.batN);
    if (K.fit) { const X = fitAt(K, u); bend(p, X); p.elbL.set(X[12], X[13], X[14]).normalize(); p.elbR.set(X[15], X[16], X[17]).normalize(); p.phL = X[18]; p.phR = X[19]; }
    p.handL.copy(p.batG).addScaledVector(p.batB, -0.07); p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
    // the bottom hand comes off the bat as it goes through
    if (K.one && v > 0.2) { const w = smooth((v - 0.2) / 0.5); v4.set(p.hip.x - 0.30, p.hip.y + 0.30, p.hip.z + 0.22); p.handR.lerp(v4, w); }
    // eyes on the ball until it has gone
    toLocal(K.P.x - hW.x - lW.x, K.P.y - hW.y - lW.y - 0.35, K.P.z - hW.z - lW.z, yaw, v4);
    const hd = Math.hypot(v4.x, v4.z); p.headYaw = clamp(Math.atan2(v4.x, v4.z), -0.4, 1.9); p.headPitch = clamp(-Math.atan2(v4.y, Math.max(hd, 0.35)), -0.2, 0.75) * smooth(s / 0.8 + 0.2);
    if (u < 0) { const w = smooth((u + 0.06) / 0.06); p.headYaw = lerp(1.2, p.headYaw, w); p.headPitch = lerp(0.06, p.headPitch, w); }          // side on, looking up the pitch, and down on to the ball only as it arrives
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

  CK.Strokes = { build, plan, work, pose, leave, duck, ST, fit, nameOf, DOWN, FOLLOW, LEAD, COIL };
})(window.CK = window.CK || {});
