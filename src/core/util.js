// Shared helpers and field dimensions. Everything in the core is plain data and
// plain math so it runs the same in the browser and in Node tests.
(function (CK) {
  'use strict';

  const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); };
  const DEG = Math.PI / 180;

  // Every chance in the engine comes from here: nothing in src/core may ask Math.random or the clock. A match has one generator
  // (mulberry32), made from its seed and kept with it (match.js). What must not disturb the rest gets a fork of it: a generator
  // of its own that follows from the seed and a name alone, however many numbers have been drawn in the meantime.
  function mixSeed(seed, name) {
    let h = (seed ^ 0x9E3779B9) >>> 0;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619);
    h = Math.imul(h ^ (h >>> 16), 0x85EBCA6B); h = Math.imul(h ^ (h >>> 13), 0xC2B2AE35);
    return ((h ^ (h >>> 16)) >>> 0) || 1;
  }
  function makeRng(seed) {
    const root = (seed >>> 0) || 1;
    let s = root;
    const r = function () {
      s = (s + 0x6D2B79F5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    let spare = null;
    r.gauss = function () {
      if (spare !== null) { const g = spare; spare = null; return g; }
      let u, v, q;
      do { u = r() * 2 - 1; v = r() * 2 - 1; q = u * u + v * v; } while (q >= 1 || q === 0);
      const f = Math.sqrt(-2 * Math.log(q) / q);
      spare = v * f;
      return u * f;
    };
    r.seed = root;
    r.fork = (name) => makeRng(mixSeed(root, String(name)));
    // where it has got to, for a saved match; and back there again
    r.state = () => [s, spare];
    r.restore = (q) => { if (q) { s = q[0] | 0; spare = q[1] === undefined ? null : q[1]; } return r; };
    // the same things in another order (sorting by a coin toss gives a different order in different browsers)
    r.shuffle = (arr) => { const a = arr.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)), t = a[i]; a[i] = a[j]; a[j] = t; } return a; };
    r.range = (a, b) => a + (b - a) * r();
    r.chance = (p) => r() < p;
    r.pick = (arr) => arr[Math.floor(r() * arr.length)];
    r.weighted = function (items, weights) {
      let tot = 0;
      for (let i = 0; i < weights.length; i++) tot += weights[i];
      let x = r() * tot;
      for (let i = 0; i < items.length; i++) { x -= weights[i]; if (x <= 0) return items[i]; }
      return items[items.length - 1];
    };
    return r;
  }

  // Field dimensions in metres. The pitch runs along Z: the bowler delivers
  // from -Z towards the striker at +Z. For a right-hander +X is the off side.
  const F = {
    STUMP_Z: 10.06,        // half of 22 yards
    CREASE_Z: 8.84,        // popping crease, 4 ft in front of the stumps
    STUMP_H: 0.711,
    STUMP_HALF_W: 0.1143,  // 9 in wide wicket
    BALL_R: 0.0364,
    PITCH_HALF_W: 1.525,
    PITCH_HALF_L: 11.6,
    BOUND_A: 62,           // boundary ellipse, square
    BOUND_B: 66,           // boundary ellipse, straight
    WIDE_OFF: 0.89,
    WIDE_LEG: 0.46,
    inField(x, z) { const a = x / this.BOUND_A, b = z / this.BOUND_B; return a * a + b * b < 1; },
    edgeFactor(x, z) { const a = x / this.BOUND_A, b = z / this.BOUND_B; return Math.sqrt(a * a + b * b); },
  };

  CK.util = { clamp, lerp, smooth, DEG, makeRng };
  CK.F = F;
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
