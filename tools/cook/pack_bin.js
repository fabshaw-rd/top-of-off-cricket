// Turns what the cooks make (JSON, in tools/cooked/) into the files the game reads (assets/*.bin, see src/view/container.js).
//   node tools/cook/pack_bin.js [clips morphs folds props cup player_lod]        all of them if none is named
// Needs nothing but what is in this repository. Every number comes out as the game had it from the JSON, bar one kind: the directions
// the cloth faces, which the game used to work out for itself each time it started and are now worked out here, to a thousandth.
const fs = require('fs'), path = require('path'), root = path.join(__dirname, '../..'), at = (f) => path.join(root, f);
const from = (name) => JSON.parse(fs.readFileSync([at('tools/cooked/' + name + '.json'), at('assets/' + name + '.json')].find((f) => fs.existsSync(f)) || at('tools/cooked/' + name + '.json')));
const un64 = (s, T) => { const u = new Uint8Array(Buffer.from(s || '', 'base64')); return T ? new T(u.buffer) : u; };
const joined = (T, list) => { const out = new T(list.reduce((n, a) => n + a.length, 0)); let o = 0; for (const a of list) { out.set(a, o); o += a.length; } return out; };

const make = {
  // Movement. Turns: four 16-bit numbers a bone and frame, all captures one after another; hips and bowling hand: metres.
  // The skeletons they were captured on are few, and are written once each
  clips(j) {
    const skins = [], seen = new Map(), clips = {}, q = [], hips = [], hand = []; let qAt = 0, hAt = 0;
    for (const [name, c] of Object.entries(j.clips)) {
      const S = Object.assign({ bones: c.bones || j.bones, restDir: c.restDir, side: c.side, hipsH: c.hipsH }, c.ease ? { ease: c.ease === true ? j.ease : c.ease } : {}), key = JSON.stringify(S); if (!seen.has(key)) { seen.set(key, skins.length); skins.push(S); }
      const Q = un64(c.q, Int16Array); if (Q.length !== c.frames * S.bones.length * 4) throw new Error(name + ': frames do not add up');
      clips[name] = [seen.get(key), c.frames, c.rel, c.loop ? 1 : 0, qAt, hAt]; if (c.events && Object.keys(c.events).length) clips[name].push(c.events);           // the frames in which something happens: impactFrame, releaseFrame, catchFrame
      q.push(Q); hips.push(un64(c.hips, Float32Array)); hand.push(un64(c.hand, Float32Array)); qAt += Q.length; hAt += c.frames * 3;
    }
    const wide = skins[0].bones.length * 4; if (skins.some((s) => s.bones.length * 4 !== wide)) throw new Error('skeletons of different sizes');
    return [{ kind: 'clips', fps: j.fps, unit: 1 / 32767, skeletons: skins, clips }, { q: [joined(Int16Array, q), [wide, 1]], hips: [joined(Float32Array, hips), [3, 1]], hand: [joined(Float32Array, hand), [3, 1]] }];
  },
  // Builds and faces: for each shape the points it moves and how far, in 16 bits (times scale, plus offset: metres).
  // alias: layers of hair and beard that go where the skin under them goes
  morphs(j) {
    const I = [], D = [], A = []; let n = 0, k = 0;
    const morphs = j.morphs.map((m) => { const idx = un64(m.idx, j.verts < 65536 ? Uint16Array : Uint32Array), d = un64(m.d, Int16Array); I.push(idx); D.push(d); const o = n; n += idx.length; return { name: m.name, at: o, n: idx.length, scale: m.scale, offset: 0 }; });
    const alias = (j.alias || []).map((a) => { const ids = un64(a.ids, Uint16Array); A.push(ids); const o = k; k += ids.length; return { start: a.start, layers: a.n, at: o, n: ids.length }; });
    return [{ kind: 'morphs', verts: j.verts, morphs, alias }, { idx: [joined(I[0].constructor, I), [1, 1]], d: [joined(Int16Array, D), [3, 0]], alias: joined(Uint16Array, A) }];
  },
  // The table of how the clothes hang (src/view/folds.js), laid out as the picture the graphics chip reads: two 32-bit numbers for every bend
  // and point of cloth, holding six. It moves by lo + step * (x, y, z), and its normal turns by the same with (nx, ny, nz):
  //   first number: x 10 bits, nx 11, ny 11      second: y 10, z 10, nz 12
  // The folds were cooked in steps of half a millimetre and none goes further than 0.2 m, which ten bits hold exactly.
  folds(j) {
    const W = 2048, G = glb(at('assets/player.glb')), units = Object.values(j).map((q) => q.unit), unit = units[0]; if (units.some((u) => u !== unit)) throw new Error('cooked in different steps');
    const parts = ['shirt', 'pants'].filter((k) => j[k]).map((k) => { const q = j[k], mm = un64(q.mm, Int16Array); return { k, q, mm, turn: facing(G, q, mm) }; }), n = parts.reduce((s, p) => s + p.q.rows * p.q.n, 0);
    const bound = (key) => { const lo = [9e9, 9e9, 9e9], hi = [-9e9, -9e9, -9e9]; for (const p of parts) p[key].forEach((x, i) => { const c = i % 3; if (x < lo[c]) lo[c] = x; if (x > hi[c]) hi[c] = x; }); return [lo, hi]; };
    const [lo, hi] = bound('mm'), [nlo, nhi] = bound('turn'), most = [2047, 2047, 4095], nstep = nhi.map((x, c) => (x - nlo[c]) / most[c]); if (hi.some((x, c) => x - lo[c] > 1023)) throw new Error('a fold goes further than ten bits hold');
    const T = new Uint32Array(W * 2 * Math.ceil(n / W)), meta = { kind: 'folds', wide: W, lo: lo.map((x) => x * unit), hi: hi.map((x) => x * unit), step: [unit, unit, unit], nlo, nhi, nstep, cloth: {} }; let o = 0;
    for (const p of parts) { const N = p.q.rows * p.q.n; meta.cloth[p.k] = { base: o, start: p.q.start, n: p.q.n, rows: p.q.rows, num: p.q.num || null, sets: p.q.sets };
      for (let i = 0; i < N; i++, o++) { const x = (c) => p.mm[i * 3 + c] - lo[c], y = (c) => Math.max(0, Math.min(most[c], Math.round((p.turn[i * 3 + c] - nlo[c]) / nstep[c]))); T[o * 2] = (x(0) | y(0) << 10 | y(1) << 21) >>> 0; T[o * 2 + 1] = (x(1) | x(2) << 10 | y(2) << 20) >>> 0; } }
    return [meta, { table: [T, [2, 1, [10, 11, 11, 10, 10, 12]]] }];
  },
  props: things,
  cup: things,
  // The three versions of the player: which points of the full model each joins up, material by material
  player_lod(j) {
    const all = [], lods = j.lods.map((L) => L.map((s) => { const ix = un64(s, Uint16Array), o = all.reduce((n, a) => n + a.length, 0); all.push(ix); return [o, ix.length]; }));
    return [{ kind: 'lods', verts: j.verts, near: !!j.near, lods }, { index: [joined(Uint16Array, all), [3, 1]] }];
  },
};

// Things round the ground. Points as the graphics chip takes them: place (metres), facing (three 8-bit numbers and a blank), and what they are
// painted with and how much shade they stand in. The triangles are put in the order that costs the chip least (order.js). Near and far version each have points of their own, in the order they are first used, so
// that either can be handed over as it lies in the file; the glass uses the near ones and a few more behind them.
function things(j, { inOrder }) {
  const P = [], N = [], A = [], I = [], S = [], props = {}; let v = 0, i = 0, s = 0;
  for (const [name, g] of Object.entries(j.props)) {
    const n = g.n, q = un64(g.p, Uint16Array), o = un64(g.o, Int8Array), a = un64(g.a), pos = new Float32Array(n * 3), nor = new Int8Array(n * 4);
    for (let k = 0; k < n; k++) { for (let c = 0; c < 3; c++) pos[k * 3 + c] = g.lo[c] + q[k * 3 + c] / 65535 * (g.hi[c] - g.lo[c]);
      let x = o[k * 2] / 127, y = o[k * 2 + 1] / 127; const z = 1 - Math.abs(x) - Math.abs(y); if (z < 0) { const w = x; x = (1 - Math.abs(y)) * (w < 0 ? -1 : 1); y = (1 - Math.abs(w)) * (y < 0 ? -1 : 1); } const l = Math.hypot(x, y, z) || 1; nor[k * 4] = x / l * 127; nor[k * 4 + 1] = y / l * 127; nor[k * 4 + 2] = z / l * 127; }
    const lot = (lists) => { const to = new Map(), pick = []; const out = lists.map((ix) => { const m = new Uint16Array(ix.length); for (let k = 0; k < ix.length; k++) { let t = to.get(ix[k]); if (t === undefined) { t = pick.length; to.set(ix[k], t); pick.push(ix[k]); } m[k] = t; } return [m, pick.length]; });
      const p = new Float32Array(pick.length * 3), m = new Int8Array(pick.length * 4), b = new Uint8Array(pick.length * 4); pick.forEach((f, k) => { p.set(pos.subarray(f * 3, f * 3 + 3), k * 3); m.set(nor.subarray(f * 4, f * 4 + 4), k * 4); b[k * 4] = a[f * 2]; b[k * 4 + 1] = a[f * 2 + 1]; }); P.push(p); N.push(m); A.push(b);
      const first = v; v += pick.length; return out.map(([m, points]) => { const r = [first, points, i, m.length]; I.push(m); i += m.length; return r; }); };
    const [near, clear] = lot([inOrder(un64(g.i, Uint16Array)), un64(g.g, Uint16Array)]), [far] = lot([inOrder(un64(g.f, Uint16Array))]), e = props[name] = { near, far }; if (clear[3]) e.clear = clear;       // [first point, points, first corner, corners]
    if (g.s) { const d = un64(g.s.d); e.shade = { r: g.s.r, n: g.s.n, at: s }; S.push(d); s += d.length; }
  }
  return [{ kind: 'props', paints: j.paints, props }, { pos: [joined(Float32Array, P), [3, 1]], nrm: joined(Int8Array, N), ap: joined(Uint8Array, A), index: [joined(Uint16Array, I), [3, 1]], shade: joined(Uint8Array, S) }];
}

// ---- which way every point of the cloth faces at each bend, as a turn from how it faces at rest
function glb(file) {
  const b = fs.readFileSync(file), jl = b.readUInt32LE(12), doc = JSON.parse(b.subarray(20, 20 + jl)), bin = b.subarray(28 + jl), T = { 5120: Int8Array, 5121: Uint8Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const acc = (i) => { const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], C = T[a.componentType], n = a.count * { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], o = (v.byteOffset || 0) + (a.byteOffset || 0); return new C(new Uint8Array(bin.subarray(o, o + n * C.BYTES_PER_ELEMENT)).buffer); };
  const pr = doc.meshes[0].primitives; return { pos: Float32Array.from(acc(pr[0].attributes.POSITION)), index: joined(Uint32Array, pr.map((p) => acc(p.indices))) };
}
function facing(G, q, mm) {
  const put = Float32Array.from(G.pos), ix = G.index, n0 = new Float32Array(put.length), n1 = new Float32Array(put.length), out = new Float32Array(mm.length), ids = new Int32Array(q.n); for (let i = 0; i < q.n; i++) ids[i] = q.num && i >= q.num[1] ? q.num[0] + i - q.num[1] : q.start + i;
  const face = (tri, p, o) => { o.fill(0); for (let i = 0; i < tri.length; i += 3) { const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const e of [a, b, c]) { o[e] += x; o[e + 1] += y; o[e + 2] += z; } } };
  const mine = new Set(ids), tri = []; for (let i = 0; i < ix.length; i += 3) if (mine.has(ix[i])) tri.push(ix[i], ix[i + 1], ix[i + 2]);
  // points sewn together share a normal
  const seam = new Map(), join = new Int32Array(q.n); ids.forEach((v, i) => { const k = q.num && i >= q.num[1] ? 'n' + i : Math.round(put[v * 3] * 2e4) + ',' + Math.round(put[v * 3 + 1] * 2e4) + ',' + Math.round(put[v * 3 + 2] * 2e4); if (!seam.has(k)) seam.set(k, i); join[i] = seam.get(k); });
  const even = (nn) => { for (let i = 0; i < q.n; i++) if (join[i] !== i) { const a = ids[i] * 3, b = ids[join[i]] * 3; nn[b] += nn[a]; nn[b + 1] += nn[a + 1]; nn[b + 2] += nn[a + 2]; } for (let i = 0; i < q.n; i++) { const b = ids[join[i]] * 3, a = ids[i] * 3, l = join[i] === i ? Math.hypot(nn[b], nn[b + 1], nn[b + 2]) || 1 : 0; if (l) { nn[b] /= l; nn[b + 1] /= l; nn[b + 2] /= l; } else { nn[a] = nn[b]; nn[a + 1] = nn[b + 1]; nn[a + 2] = nn[b + 2]; } } };
  // a normal and its neighbours' even out a little, so that a tight crumple does not glitter
  const e0 = [], sumN = new Float32Array(put.length), calm = (nn) => { sumN.fill(0); for (let i = 0; i < e0.length; i += 2) { const a = e0[i] * 3, b = e0[i + 1] * 3; for (let c = 0; c < 3; c++) { sumN[a + c] += nn[b + c]; sumN[b + c] += nn[a + c]; } } for (const v of ids) { const o = v * 3, l = Math.hypot(sumN[o], sumN[o + 1], sumN[o + 2]) || 1; for (let c = 0; c < 3; c++) nn[o + c] = 0.55 * nn[o + c] + 0.45 * sumN[o + c] / l; } even(nn); };
  for (let i = 0; i < tri.length; i += 3) e0.push(tri[i], tri[i + 1], tri[i + 1], tri[i + 2], tri[i + 2], tri[i]);
  face(tri, put, n0); even(n0); for (let k = 0; k < 2; k++) calm(n0); const was = put.slice();
  for (let r = 0; r < q.rows; r++) {
    for (let i = 0; i < q.n; i++) { const v = ids[i] * 3, o = (r * q.n + i) * 3; for (let c = 0; c < 3; c++) put[v + c] = was[v + c] + mm[o + c] * q.unit; }
    face(tri, put, n1); even(n1); for (let k = 0; k < 2; k++) calm(n1);
    for (let i = 0; i < q.n; i++) { const v = ids[i] * 3, o = (r * q.n + i) * 3; for (let c = 0; c < 3; c++) out[o + c] = n1[v + c] - n0[v + c]; }
  }
  return out;
}

const pack = async (names) => {
  const box = await import('../../src/view/container.js'), order = await require('./order.js')(), kb = (n) => (n / 1024).toFixed(0).padStart(6) + ' KB';
  for (const name of names) { const src = from(name), [meta, arrays] = make[name](src, order), file = box.make(meta, arrays); fs.writeFileSync(at('assets/' + name + '.bin'), Buffer.from(file)); console.log(('assets/' + name + '.bin').padEnd(24), kb(file.byteLength), ' contents', kb(new DataView(file).getUint32(8, true)), ' from', kb(JSON.stringify(src).length), 'of JSON'); }
};
module.exports = { pack, from, un64, make, glb, facing };
if (require.main === module) { const want = process.argv.slice(2); pack(want.length ? want : Object.keys(make)).catch((e) => { console.error(e); process.exit(1); }); }
