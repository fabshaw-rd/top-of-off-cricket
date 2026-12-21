// How a man bats. Two players can hit the same cover drive and nobody would mix them up: one stands tall and still, one
// crouches square-on and shuffles across, one has the bat up round his ears before the ball is bowled. Each batsman has one of
// these ways of doing it, fixed by his name and what sort of player he is. It shapes how he is drawn, and the strokes he
// grew up on come off a little better.
(function (CK) {
  'use strict';
  // Lengths in metres, pitch-aligned from where he stands: x to the off side, y up, z back towards the stumps.
  // w: half the width of the stance. hip: how tall. open: how square-on (radians). lean: how far over he bends.
  // guard: how high the bat is held as he waits (0 on the ground, 1 at the top of the backlift). tap: how he taps it.
  // top: hands and the way the blade points at the top of the backlift. trig: his movement as the bowler lets go: feet
  // (front x, z, back x, z). arc: length of swing back, and after. F: how long the follow-through lasts. fin: a flourish.
  const T = {
    classic: { name: 'Classical', w: 0.20, hip: 0.87, open: 0.0, lean: 0.24, guard: 0, tap: [5.2, 0.10], top: { G: [0.34, 1.12, 0.36], B: [0.10, 0.86, 0.50] }, trig: [0, -0.04, 0.02, 0.04], arc: [1.0, 1.06], F: 1.05, fin: 'high',
      say: 'Side-on, high elbow, plays straight', fav: { drive: 1.06, punch: 1.05, square: 1.04, defend: 1 } },
    power: { name: 'Power hitter', w: 0.33, hip: 0.81, open: 0.22, lean: 0.22, guard: 0.86, tap: [3.0, 0.05], top: { G: [0.30, 1.26, 0.40], B: [-0.10, 0.93, 0.36] }, trig: [-0.12, 0.03, 0.02, 0.10], arc: [1.10, 1.22], F: 1.12, fin: 'wrap',
      say: 'Wide base, bat held high, clears the front leg', fav: { slog: 1.09, pull: 1.06, slogsweep: 1.07, loft: 1.05 } },
    wristy: { name: 'Wristy', w: 0.17, hip: 0.90, open: 0.06, lean: 0.18, guard: 0.10, tap: [4.0, 0.16], top: { G: [0.40, 1.00, 0.30], B: [0.62, 0.62, 0.48] }, trig: [0.05, 0.0, 0.08, 0.05], arc: [0.92, 1.0], F: 0.96, fin: 'whip',
      say: 'Loose hands, late, flicks through the leg side', fav: { flick: 1.09, glance: 1.12, late: 1.12, paddle: 1.08 } },
    crouch: { name: 'Low and square-on', w: 0.29, hip: 0.76, open: 0.42, lean: 0.36, guard: 0.30, tap: [6.4, 0.08], top: { G: [0.26, 1.02, 0.36], B: [0.30, 0.70, 0.64] }, trig: [0.12, 0.05, 0.16, 0.12], arc: [0.96, 0.98], F: 0.95, fin: 'low',
      say: 'Crouched and open, back and across', fav: { sweep: 1.10, reverse: 1.10, cut: 1.06, late: 1.08, scoop: 1.06 } },
    shuffle: { name: 'Shuffler', w: 0.22, hip: 0.84, open: 0.10, lean: 0.27, guard: 0.62, tap: [7.2, 0.12], top: { G: [0.38, 1.20, 0.30], B: [0.50, 0.80, 0.30] }, trig: [0.22, -0.02, 0.24, 0.08], arc: [1.02, 1.05], F: 1.0, fin: 'point',
      say: 'Fidgets, steps right across his stumps', fav: { flick: 1.06, pull: 1.04, glance: 1.08, square: 1.04 } },
    tall: { name: 'Stand and deliver', w: 0.25, hip: 0.92, open: 0.12, lean: 0.15, guard: 0.72, tap: [2.2, 0.04], top: { G: [0.32, 1.24, 0.34], B: [0.02, 0.80, 0.60] }, trig: [-0.03, 0.0, 0.0, 0.02], arc: [1.04, 1.08], F: 1.0, fin: 'high',
      say: 'Upright and dead still, hits on the up', fav: { punch: 1.08, pull: 1.05, hook: 1.06, cut: 1.05, drive: 1.03 } },
  };
  for (const k in T) T[k].key = k;
  const hash = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return ((h ^ (h >>> 13)) >>> 0) / 4294967296; };
  const cache = new Map();
  // p: { name, power, skill, style, bowl } as the side's list has him
  function of(p) {
    if (!p) return T.classic;
    if (p.tech && T[p.tech]) return T[p.tech];
    const id = p.name + '|' + (p.power || 1).toFixed(2) + '|' + (p.style || ''); let t = cache.get(id); if (t) return t;
    const w = { classic: 1.5, power: 0.6, wristy: 1.1, crouch: 0.9, shuffle: 0.8, tall: 1.0 }, pw = p.power || 1;
    if (p.style === 'Aggressor' || pw > 1.05) { w.power += 2.0; w.tall += 0.6; w.classic -= 0.8; }
    if (p.style === 'Anchor') { w.classic += 1.2; w.shuffle += 0.4; w.power = 0.05; }
    if (p.style === 'Accumulator') { w.wristy += 0.8; w.crouch += 0.6; w.power = 0.15; }
    let tot = 0; for (const k in w) tot += w[k];
    let r = hash(p.name + '#tech') * tot; t = T.classic; for (const k in w) { if (r < w[k]) { t = T[k]; break; } r -= w[k]; }
    cache.set(id, t); return t;
  }
  CK.batsmen = { of, T };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
