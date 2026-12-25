// The three versions of the gear that the game draws: close to, across the pitch, in the deep (same points as the full pieces, fewer triangles):
//   node tools/cook/cook_gear_lod.js assets/gear.json
const fs = require('fs');
(async () => { const { MeshoptSimplifier: S } = await import('meshoptimizer'); await S.ready; const { inOrder } = await require('./order.js')(), f = process.argv[2], G = JSON.parse(fs.readFileSync(f, 'utf8')), un = (s, T) => { const b = Buffer.from(s, 'base64'); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const WANT = { shades: [420, 160, 60], shadesUp: [420, 160, 60], bandL: [300, 100, 40], bandR: [300, 100, 40], helmet: [2400, 760, 290], cap: [1500, 520, 180], hat: [1200, 420, 150], pad: [1700, 520, 160], kpad: [1600, 520, 160] };
  for (const k in G) { const g = G[k], p = Float32Array.from(un(g.p, Int16Array), (v) => v * g.s), n = Float32Array.from(un(g.nr, Int8Array), (v) => v / 127), all = un(g.i, Uint16Array), c = un(g.c, Uint8Array), M = [], R = [];
    for (let t = 0; t < all.length; t += 3) (Math.round(c[all[t] * 2 + 1] / 255 * 8) === 6 ? M : R).push(all[t], all[t + 1], all[t + 2]); const i = Uint32Array.from(R), mk = Uint32Array.from(M), want = WANT[k] || [1200, 420, 150];   // (badges and makers' names keep their own points: a picture is on them)
    g.l = want.map((q, j) => { const m2 = mk.length ? S.simplify(mk, p, 3, Math.floor(mk.length * [0.8, 0.3, 0.12][j] / 3) * 3, 0.02, ['LockBorder'])[0] : mk, r = S.simplifyWithAttributes(i, p, 3, n, 3, [0.2, 0.1, 0.05].slice(j, j + 1).flatMap((w) => [w, w, w]), null, Math.max(30, q - m2.length / 3) * 3, [0.012, 0.05, 0.2][j])[0]; return Buffer.from(Uint16Array.from(inOrder([...r, ...m2])).buffer).toString('base64'); });
    console.log(k.padEnd(7), all.length / 3, '>', g.l.map((s) => Buffer.from(s, 'base64').length / 6).join(' > ')); }
  fs.writeFileSync(f, JSON.stringify(G)); console.log((fs.statSync(f).size / 1024).toFixed(0) + ' KB'); })();
