// The performance display: how fast the pictures come and what each costs. Off unless asked for (G on the keyboard, the pause menu, the
// settings, or #perf after the address). It measures from one picture to the next, so it shows what the player gets, not what the game needs.
import { G, $ } from './state.js';

const N = 512, at = new Float64Array(N), gap = new Float32Array(N), work = new Float32Array(N), WINDOW = 3000, sorted = new Float32Array(N);
let k = 0, last = 0, shown = 0, box = null, cells = null;
const NAMES = { fps: 'Frames a second', p95: '95% of frames within', cpu: 'Work per frame', calls: 'Draw calls', tris: 'Triangles', how: '' };

function build() {
  box = document.createElement('div'); box.id = 'perf'; box.setAttribute('role', 'status'); box.setAttribute('aria-live', 'off'); box.setAttribute('aria-label', 'Performance'); cells = {};
  for (const n in NAMES) { const row = document.createElement('div'), b = document.createElement('b'); if (NAMES[n]) { const s = document.createElement('span'); s.textContent = NAMES[n]; row.append(s); } else row.className = 'how'; row.append(b); box.append(row); cells[n] = b; }
  $('app').append(box);
}
const count = (n) => (n >= 1e6 ? (n / 1e6).toFixed(2) + ' M' : n >= 1e4 ? Math.round(n / 1e3) + ' k' : String(n));
// the last three seconds: frames a second, the time nineteen frames in twenty stay under, and the time the game itself takes over one
function numbers(now) {
  let n = 0, sum = 0, busy = 0; for (let i = 0; i < N && i < k; i++) { const j = (k - 1 - i) % N; if (now - at[j] > WINDOW) break; sorted[n++] = gap[j]; sum += gap[j]; busy += work[j]; }
  if (!n) return null; const s = sorted.subarray(0, n).sort(); return { fps: 1000 * n / sum, p95: s[Math.min(n - 1, Math.ceil(n * 0.95) - 1)], cpu: busy / n, frames: n };
}
function show(now) {
  const r = G.world.renderer, i = r.info.render, q = numbers(now), c = r.domElement; if (!q) return;
  cells.fps.textContent = q.fps.toFixed(q.fps < 20 ? 1 : 0); cells.p95.textContent = q.p95.toFixed(1) + ' ms'; cells.cpu.textContent = q.cpu.toFixed(1) + ' ms'; cells.calls.textContent = i.drawCalls; cells.tris.textContent = count(i.triangles);
  cells.how.textContent = (r.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2') + ', ' + ({ high: 'high', mid: 'medium', low: 'fast' })[G.world.quality] + ', ' + c.width + ' × ' + c.height; box.classList.toggle('slow', q.p95 > 34);
}
export const Perf = {
  get on() { return !!G.set.perf; },
  // from: when the browser called for the frame; done: when the game had finished with it
  frame(from, done) {
    const d = from - last; last = from; if (d > 0 && d < 1000) { const j = k++ % N; at[j] = from; gap[j] = d; work[j] = done - from; }                  // (a longer gap is a hidden tab)
    const on = !!G.set.perf; if (!on) { if (box && !box.hidden) box.hidden = true; return; }
    if (!box) build(); if (box.hidden) box.hidden = false; if (from - shown > 250) { shown = from; show(from); }
  },
  numbers: () => { const q = numbers(last), i = G.world.renderer.info.render; return q && Object.assign(q, { calls: i.drawCalls, triangles: i.triangles }); },
};
