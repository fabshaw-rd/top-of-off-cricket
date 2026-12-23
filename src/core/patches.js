// Where the ball has been landing: the pitch as a grid of small patches, each with the number of balls that have come down on it.
// Three on the same patch and it has begun to break up; a spinner who finds it again gets more out of it.
// The grid belongs to the ground, not to the batsman: it is measured from the middle of the pitch, the same way round whichever end
// is being bowled from and whichever hand the striker is. It is kept with the match (match.js) and filled in by the ball (sim.js).
import { clamp } from './util.js';

const W = 0.30, L = 0.60, NX = 11, NZ = 34;              // a patch is 30 cm by 60; the grid covers 3.3 m by 20.4
const WORN = 3, LEAST = 0.15, MOST = 0.25, STEP = 0.025;  // worn after three balls: 15% more, and 2.5% more again for each one after that, up to 25%
const make = () => new Uint8Array(NX * NZ);
// the patch under a point, or -1 off the pitch
function at(x, z) {
  const i = Math.floor(x / W + NX / 2), j = Math.floor(z / L + NZ / 2);
  return i < 0 || i >= NX || j < 0 || j >= NZ ? -1 : j * NX + i;
}
// From the engine's frame (the bowler runs towards +z, the striker is right-handed) to the ground's: `end` is 1 or -1 by the end
// being bowled from, `mir` -1 for a left-hander.
const ground = (x, z, end, mir) => [x * (mir || 1) * (end || 1), z * (end || 1)];
const count = (map, x, z) => { const k = at(x, z); return k < 0 ? 0 : map[k]; };
function land(map, x, z) { const k = at(x, z); if (k >= 0 && map[k] < 255) map[k]++; return k; }
// how much more a spinner gets from a patch that n balls have already hit: 0, or 0.15 to 0.25
const help = (n) => (n < WORN ? 0 : clamp(LEAST + STEP * (n - WORN), LEAST, MOST));
// kept small in a saved match: only the patches that have been hit, as [which, how often, which, how often ...]
const pack = (map) => { const o = []; map.forEach((n, k) => { if (n) o.push(k, n); }); return o; };
function unpack(list) { const m = make(); if (Array.isArray(list)) for (let i = 0; i + 1 < list.length; i += 2) if (list[i] >= 0 && list[i] < m.length) m[list[i]] = list[i + 1]; return m; }

export { W, L, NX, NZ, WORN, make, at, ground, count, land, help, pack, unpack };
