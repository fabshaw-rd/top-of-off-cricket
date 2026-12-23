// What a match leaves on the pitch: a scuff where every ball has come down, and the rough the bowlers' feet make as they follow through.
// It is drawn on a canvas of 512 by 1024 that covers the whole strip, and world.js lays that over the clay. Red is the dents the
// ball has made, blue the clay it has loosened round them, green what the feet have done. Every stamp is faint (none over 0.08), and they add
// up: a length that is hit again and again goes dark by itself. On a spot that has had many already each new one is smaller, as there is less
// left to break, so that after five days it is still a pitch and not a ditch.
// Nothing is sent to the graphics card but when something has been stamped.
import * as THREE from 'three';
import * as PATCH from '../core/patches.js';

const W = 512, H = 1024, WIDE = 3.3, LONG = 23.6, FAINT = [0.04, 0.08];       // the canvas; the strip in metres, as wide and long as the mesh in world.js
const CREASE = 8.84;                                       // the popping crease (core/util.js)
// a place on the ground (x across, z along, from the middle of the pitch) to one on the canvas. Its top edge is the far end, z = -LONG / 2
const toCanvas = (x, z) => [(x / WIDE + 0.5) * W, (z / LONG + 0.5) * H];

export function createPitchWear() {
  const pitchWearCanvas = document.createElement('canvas'); pitchWearCanvas.width = W; pitchWearCanvas.height = H;
  const g = pitchWearCanvas.getContext('2d'), pitchWearTexture = new THREE.CanvasTexture(pitchWearCanvas); pitchWearTexture.colorSpace = THREE.NoColorSpace; pitchWearTexture.anisotropy = 8;
  const hits = new Uint8Array(PATCH.NX * PATCH.NZ); let overs = 0, seed = 1, walks = {};
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; }, some = (a, b) => a + (b - a) * rnd();       // luck of its own, so that it disturbs nobody else's
  // one soft spot, rx by rz metres, turned a little: strongest in the middle and nothing at its edge
  function spot(x, z, rx, rz, colour, alpha) {
    const [u, v] = toCanvas(x, z); g.save(); g.translate(u, v); g.scale(rx / WIDE * W, rz / LONG * H); g.rotate(some(-0.4, 0.4));
    const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, `rgba(${colour},${alpha})`); q.addColorStop(0.5, `rgba(${colour},${alpha * 0.6})`); q.addColorStop(1, `rgba(${colour},0)`); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore();
  }
  const DENT = '255,0,0', FEET = '0,255,0', CLAY = '0,0,255', faint = () => some(...FAINT), flush = () => { pitchWearTexture.needsUpdate = true; };
  // The ball: a dent as big as the ball, longer the way it was going, and round it the clay it has loosened
  function dent(x, z, speed, before) {
    const k = (0.8 + (speed || 25) / 125) / Math.sqrt(1 + before / 5); spot(x, z, some(0.13, 0.20) * k, some(0.26, 0.44) * k, CLAY, faint());
    for (let i = 0; i < 4; i++) spot(x + some(-0.012, 0.012), z + some(-0.03, 0.03), some(0.032, 0.048) * k, some(0.065, 0.110) * k, DENT, FAINT[1]);
    if (rnd() < 0.6) spot(x + some(-0.06, 0.06), z + some(0.05, 0.16) * (rnd() < 0.5 ? -1 : 1), some(0.02, 0.05) * k, some(0.04, 0.09) * k, DENT, faint());
  }
  // His feet, an over's worth: down the side of the pitch he bowls from, past the popping crease and gradually off it. end: 1 when he
  // comes from the far end (z < 0), -1 from the near one; arm: 1 right, -1 left. A right-armer's rough is to the off of a right-hander
  function feet(end, arm) {
    const been = 'e' + end + arm, k = 1 / Math.sqrt(1 + (walks[been] || 0) / 5); walks[been] = (walks[been] || 0) + 1;
    const stride = some(0.62, 0.92), from = some(0.15, 0.55), wide = some(0.44, 0.62), off = some(0.08, 0.15);                           // no two of them come down quite the same way
    for (let step = 0; step < 5; step++) {
      const x = arm * (wide + step * off + (step % 2 ? 0.10 : -0.08)) * end, z = -(CREASE - from - step * stride) * end, last = 1 - step * 0.13;
      spot(x + some(-0.06, 0.06) / k, z + some(-0.15, 0.15) / k, some(0.17, 0.24) * k, some(0.34, 0.52) * k, FEET, faint() * last);
      for (let i = 0; i < 7; i++) spot(x + some(-0.13, 0.13) / k, z + some(-0.30, 0.30) / k, some(0.02, 0.06) * k, some(0.05, 0.13) * k, FEET, faint() * last);
    }
  }
  function clear() { g.globalCompositeOperation = 'source-over'; g.fillStyle = '#000'; g.fillRect(0, 0, W, H); g.globalCompositeOperation = 'lighter'; hits.fill(0); overs = 0; walks = {}; flush(); }
  clear();
  return {
    texture: pitchWearTexture, canvas: pitchWearCanvas, toCanvas, clear,
    // a ball has come down here
    bounce(x, z, speed) { const k = PATCH.at(x, z); dent(x, z, speed, k < 0 ? 0 : hits[k]); if (k >= 0 && hits[k] < 255) hits[k]++; flush(); },
    // Whatever was not seen to happen (overs that were simulated, a match taken up again): `map` says how often each patch has been hit
    // (core/patches.js), and `walked` whose feet have been where (footwork in core/match.js). What is missing is put in
    catchUp(map, walked) {
      let any = false;
      if (map) for (let k = 0; k < map.length; k++) while (hits[k] < map[k]) { dent((k % PATCH.NX + rnd() - PATCH.NX / 2) * PATCH.W, (Math.floor(k / PATCH.NX) + rnd() - PATCH.NZ / 2) * PATCH.L, 30, hits[k]++); any = true; }
      if (walked) for (; overs < walked.length; overs++) { feet(...walked[overs]); any = true; }
      if (any) flush();
    },
  };
}
