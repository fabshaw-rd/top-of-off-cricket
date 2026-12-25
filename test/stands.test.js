// The files with the stands (assets/ground_*.bin, made by tools/ground): do they fit the ground the game believes in? Where the gaps are, how high the seats
// rise and what colour they are is written down twice, there and in src/view/stadium.js; the crowd sits where the one says, on benches the other has made.
import fs from 'fs';
import { open } from '../src/view/container.js';
globalThis.LOADER = { asset: { has: () => false }, mark() {}, here: Promise.resolve(), times: {} };
const { Stadium } = await import('../src/view/stadium.js'), dir = new URL('../assets/', import.meta.url).pathname, TAU = Math.PI * 2; let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
const files = fs.readdirSync(dir).filter((f) => /^ground_\w+\.bin$/.test(f)), same = (a, b) => JSON.stringify(a) === JSON.stringify(b), tier = (t) => [t.d0, t.y0, t.d1, t.y1, t.rows];
ok(files.length > 0, files.length + ' grounds have stands of their own');
for (const f of files) {
  const key = f.slice(7, -4), b = fs.readFileSync(dir + f), file = open(new Uint8Array(b).buffer), M = file.meta, L = Stadium.LAYOUT[key], say = [];
  if (M.ground !== key) say.push('it is for ' + M.ground); if (!L) { ok(false, key + ': no such ground'); continue; }
  if (!same(M.gaps, L.gaps)) say.push('the gaps are elsewhere'); if (!same(M.seat, [L.seat, L.seat2])) say.push('seats of another colour'); if (!same(M.tiers.slice(0, 2), [tier(Stadium.LO), tier(Stadium.HI)])) say.push('other rows of seats');
  const pos = file.array('pos'), idx = file.array('index'), n = pos.length / 4, B = M.bound; let far = 0, top = 0; for (const i of idx) if (i > top) top = i; if (top >= n) say.push('a corner that is not there');
  if (M.parts.reduce((s, p) => s + p[2], 0) !== idx.length) say.push('parts and faces do not add up');
  for (const [, at, count, x, y, z, r] of M.parts) for (let i = at; i < at + count; i += 7) { const q = idx[i] * 4, d = Math.hypot(pos[q] / 32767 * B[0] - x, pos[q + 1] / 32767 * B[1] - y, pos[q + 2] / 32767 * B[2] - z); if (d > r + 0.05) far++; } if (far) say.push(far + ' corners outside their part');
  for (const k of ['nrm', 'tint', 'light']) if (file.array(k).length !== n) say.push(k + ' of another length'); if (file.array('uv').length !== n * 2) say.push('uv of another length');
  // everybody who sits there has some light, by day and under the lamps
  const seats = file.array('seats'), free = Stadium.seatFree(L, Stadium.A, Stadium.B, [], true); let all = 0, dark = 0, dim = 0;
  [Stadium.LO, Stadium.HI].forEach((t, ti) => { for (let r = 0; r < t.rows; r++) for (let j = 0; j < M.seats[1]; j++) { const th = (j + 0.5) / M.seats[1] * TAU, d = t.d0 + (t.d1 - t.d0) * (r + 0.36) / t.rows, y = t.y0 + (t.y1 - t.y0) * r / t.rows + 0.12; if (!free(th, ti, r, (Stadium.A + d) * Math.cos(th), (Stadium.B + d) * Math.sin(th), y)) continue; all++; const v = seats[(ti ? 21 + r : r) * M.seats[1] + j]; if ((v & 255) < 40) dark++; if ((v >>> 8 & 255) < 40) dim++; } });
  if (dark > all * 0.01) say.push(dark + ' of ' + all + ' seats dark by day'); if (dim > all * 0.03) say.push(dim + ' of ' + all + ' seats dark at night');
  const m = M.people.length; if (m && file.array('members').length !== m) say.push('members without light');
  ok(!say.length, key.padEnd(9) + (say.length ? say.join('; ') : `${n} corners, ${idx.length / 3} triangles, ${m} members, ${(b.length / 1048576).toFixed(1)} MB in the open`));
}
console.log(bad ? 'stands: ' + bad + ' wrong' : 'stands: all ok'); process.exit(bad ? 1 : 0);
