// No two bowlers run in and let go alike. Each man's action is one of the captured ones, cut to his own run-up and reshaped:
// where the arm comes over, how far the trunk falls away, the front arm, the leap into the gather, a pause, the angle he
// comes in at. The engine uses the same numbers as the figure that is drawn, so the ball really does come out of a slinger's
// hand lower and wider than out of a tall man's with a high arm.
(function (CK) {
  'use strict';
  const { smooth, clamp } = CK.util, A = CK.actions, FPS = 30, DEG = Math.PI / 180;
  // the shoulder and the hips as the ball goes, body space, measured on the figure (right-armer, facing +z)
  const JOINT = { fast: { sh: [0.043, 1.466, 0.227], hip: [-0.007, 0.938] }, medium: { sh: [0.073, 1.46, 0.238], hip: [0, 0.939] },
                  offspin: { sh: [-0.132, 1.496, 0.015], hip: [0, 0.947] }, legspin: { sh: [-0.137, 1.394, 0.204], hip: [0, 0.893] } };
  // The captured runs begin at full speed or from a standstill; one cycle of the run is 20 frames. A run-up is the standing
  // start (frames 6 to 28 of the medium-pacer's capture), then as many strides as this man takes, then the delivery.
  const CYC = 20, S0 = 6, S1 = 28, FIRST = { fast: 1, medium: 28 };
  // slot: degrees the arm comes over round of upright (minus: higher). trunk: the body falling away (minus) or staying up.
  // front: how high the front arm goes. leap: extra spring into the gather (m). run: strides. pause: held back at the top.
  // ang: how much he comes in from wide. fall: how he finishes. w: how common.
  const PACE = [
    { key: 'classic', name: 'Classical side-on', w: 3, slot: 2, trunk: 0, front: 14, leap: 0.02, run: 1, ang: 0.05, swing: 1.06 },
    { key: 'high', name: 'High arm, hits the deck', w: 2.4, slot: -20, trunk: 11, front: 40, leap: 0.05, run: 1, ang: 0.02, lift: 1 },
    { key: 'sling', name: 'Slinger', w: 1.5, slot: 40, trunk: 8, front: -18, leap: -0.02, run: 2, ang: 0.10, fall: 0.35, swing: 1.12, whip: 1 },
    { key: 'open', name: 'Open-chested', w: 1.8, slot: 14, trunk: 5, front: -62, leap: 0.0, run: 0, ang: 0.0, chest: -34, tuck: 1, fall: -0.15 },
    { key: 'bound', name: 'Big leap', w: 1.6, slot: -4, trunk: -6, front: 30, leap: 0.17, run: 2, ang: 0.08, fall: 0.25 },
    { key: 'whippy', name: 'Whippy, quick arm', w: 1.6, slot: 24, trunk: -5, front: -30, leap: 0.03, run: 0, ang: 0.13, fall: 0.3, whip: 1 },
  ];
  const SPIN = [
    { key: 'loop', name: 'Classical, side-on', w: 3, slot: 4, trunk: 0, front: 18, leap: 0.0, pause: 0 },
    { key: 'pause', name: 'Pause at the crease', w: 1.6, slot: 0, trunk: 2, front: 30, leap: 0.0, pause: 0.30 },
    { key: 'round', name: 'Round-arm', w: 1.5, slot: 38, trunk: 6, front: -14, leap: -0.02, pause: 0, fall: 0.2 },
    { key: 'hop', name: 'Skip and high arm', w: 1.6, slot: -8, trunk: 2, front: 10, leap: 0.08, pause: 0.08 },
    { key: 'quick', name: 'Bustles through', w: 1.5, slot: 13, trunk: -2, front: -22, leap: 0.02, pause: -0.14, fall: -0.15 },
  ];
  const cache = new Map();
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return h >>> 0; };
  const isSpin = (t) => t === 'offspin' || t === 'legspin';

  function of(b) {
    const id = (b.name || b.id || '') + '|' + b.type; let S = cache.get(id); if (S) return S;
    const spin = isSpin(b.type), list = spin ? SPIN : PACE, h = hash(id), tot = list.reduce((a, s) => a + s.w, 0);
    let r = (h % 10007) / 10007 * tot, st = list[0]; for (const s of list) { if (r < s.w) { st = s; break; } r -= s.w; }
    if (b.act) st = list.find((s) => s.key === b.act) || st;
    const j = (k) => ((h >>> k) % 101) / 50.5 - 1;                                    // his own small differences, -1..1
    S = Object.assign({}, st, { type: b.type, spin, slot: st.slot + 4 * j(5), trunk: st.trunk + 2 * j(9), front: st.front + 7 * j(13), leap: st.leap + 0.012 * j(3), rate: 1 + 0.03 * j(17) });
    // the run: which frame of the capture he joins, and how long that makes it
    if (!spin) {
      const a = A.of(b.type), first = FIRST[b.type], most = Math.floor((a.rel - first - 40) / CYC), want = b.type === 'fast' ? st.run : Math.min(1, st.run), k = most - clamp(want, 0, 2);
      S.join = first + CYC * Math.max(0, k); S.T = ((a.rel - S.join) + (S1 - S0)) / FPS;
    } else { S.join = 0; S.T = (A.of(b.type).rel / FPS) * (b.type === 'offspin' ? 1.04 : 1); }
    S.T = Math.round(S.T * 240) / 240;
    // where the hand is when he lets go
    const J = JOINT[b.type] || JOINT.medium, p = A.of(b.type).palm, t = S.trunk * DEG, q = (S.trunk + S.slot) * DEG;
    const sx = J.sh[0] - J.hip[0], sy = J.sh[1] - J.hip[1], ax = p[0] - J.sh[0], ay = p[1] - J.sh[1];
    S.palm = [J.hip[0] + sx * Math.cos(t) - sy * Math.sin(t) + ax * Math.cos(q) - ay * Math.sin(q), J.hip[1] + sx * Math.sin(t) + sy * Math.cos(t) + ax * Math.sin(q) + ay * Math.cos(q), p[2]];
    cache.set(id, S); return S;
  }

  // Seconds of clip from the release (negative before) when there is `left` seconds of run-up to go. A man who pauses hangs
  // at the top of his gather and then comes through quickly; the clock is back in step well before the ball goes.
  function clock(S, left) {
    let t = -left;
    if (S.pause) { const a = S.spin ? 1.0 : 0.8, u = clamp((t + a) / (a - 0.12), 0, 1); t += -S.pause * 0.30 * Math.sin(Math.PI * u) * Math.sin(Math.PI * u) * (u > 0 && u < 1 ? 1 : 0); }
    return t;
  }
  // which captured frame that is: { start: true } while he is still getting going
  function frame(S, tc) {
    const a = A.of(S.type), f = a.rel + tc * FPS;
    if (S.spin || f >= S.join) return { start: false, f };
    return { start: true, f: S1 + (f - S.join) };
  }
  // metres from where he lets it go
  function travel(S, tc) {
    const a = A.of(S.type), fr = frame(S, tc);
    if (!fr.start) return A.travel(S.type, tc);
    const m = A.of('medium').z, at = (f) => { f = clamp(f, 0, m.length - 1); const i = Math.floor(f), j = Math.min(i + 1, m.length - 1); return m[i] + (m[j] - m[i]) * (f - i); };
    return A.travel(S.type, (S.join - a.rel) / FPS) + at(fr.f) - at(S1);
  }
  // how far off his line he is, coming in from wide (metres, towards his bowling side), `d` metres short of the crease
  const bend = (S, d) => (S.ang || 0) * (d > 0 ? d * d / (d + 7) : 0);
  // after it has gone he falls away across the pitch or off it
  const drift = (S, t) => (S.fall || 0) * smooth(clamp(t / 0.9, 0, 1));

  CK.bowlers = { of, clock, frame, travel, bend, drift, PACE, SPIN, S1 };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
