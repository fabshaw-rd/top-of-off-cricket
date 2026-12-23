// The people in the near seats, made from the player's own body: posed five ways (sitting, clapping with the hands apart and
// together, up with the arms high, up with them lower), then cut down to a few hundred triangles that hold in all five.
//   node tools/cook/cook_fan.js assets/fan.json            (all of it, from the player)
//   node tools/cook/cook_fan.js assets/fan.json far        (only the plainer version for further off: another list of triangles over the same points)
const fs = require('fs'), path = require('path'), { open } = require('../play.js');
// about four hundred and fifty triangles for a man under a hundred and fifty points tall, of the thousand and more he has close up, and under two
// hundred for one of fifty
function far(S, J) { less(S, J, 'far', { 1: 96, 3: 60, 0: 84, 4: 48, 9: 18, 5: 34, 6: 34, 7: 44, 8: 44 }, 0.12); return less(S, J, 'tiny', { 1: 34, 3: 26, 0: 36, 4: 38, 9: 10, 5: 14, 6: 14, 7: 18, 8: 18 }, 0.35); }
function less(S, J, name, WANT, err) {
  const i16 = (t) => { const b = Buffer.from(t, 'base64'); return new Int16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }, P = J.pos.map(i16), b = Buffer.from(J.index, 'base64'), I = new Uint16Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)), F = Buffer.from(J.face, 'base64');
  const by = {}, out = []; for (let t = 0; t < I.length; t += 3) { const k = J.kind[I[t]] === 10 ? 3 : J.kind[I[t]]; (by[k] || (by[k] = [])).push(I[t], I[t + 1], I[t + 2]); }
  const pos = new Float32Array(J.n * 3), at = new Float32Array(J.n * 11); for (let i = 0; i < J.n; i++) { for (let c = 0; c < 3; c++) pos[i * 3 + c] = P[3][i * 3 + c] / 8000; [0, 1, 4].forEach((q, j) => { for (let c = 0; c < 3; c++) at[i * 11 + j * 3 + c] = P[q][i * 3 + c] / 8000; }); at[i * 11 + 9] = F[i * 3] / 255 * 0.26; at[i * 11 + 10] = F[i * 3 + 1] / 255 * 0.48; }
  for (const k in by) { const face = +k === 1, skin = face || +k === 3; let [R] = S.simplifyWithAttributes(Uint32Array.from(by[k]), pos, 3, at, 11, new Array(9).fill(0.5).concat(face ? [1, 1] : [0, 0]), null, WANT[k] * 3, err, []); if (R.length > WANT[k] * 3.6) { const q = S.simplifySloppy(Uint32Array.from(by[k]), pos, 3, null, WANT[k] * 3, 0.3); console.log('  (roughly)', k, R.length / 3, '->', (q[0] || q).length / 3); if ((q[0] || q).length > R.length * 0.3) R = q[0] || q; } void skin; console.log(name, k, by[k].length / 3, '->', R.length / 3); out.push(...R); }
  J[name] = Buffer.from(Uint16Array.from(out).buffer).toString('base64'); console.log(name + ':', out.length / 3, 'triangles'); return J;
}
(async () => {
  const { MeshoptSimplifier: S } = await import(path.join(__dirname, '../../node_modules/meshoptimizer/index.js')); await S.ready;
  const { inOrder } = await require('./order.js')(), tidy = (o) => { for (const k of ['index', 'far', 'tiny']) if (o[k]) o[k] = Buffer.from(Uint16Array.from(inOrder(new Uint16Array(new Uint8Array(Buffer.from(o[k], 'base64')).buffer))).buffer).toString('base64'); return o; };                    // (for the graphics chip: order.js)
  if (process.argv[3] === 'far') { fs.writeFileSync(process.argv[2], JSON.stringify(tidy(far(S, JSON.parse(fs.readFileSync(process.argv[2])))))); return; }
  const { browser, page } = await open(400, 300, { crowd: 'off' });
  const raw = await page.evaluate(() => {
    const T = THREE, b64 = (a) => { const u = new Uint8Array(a.buffer); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
    const r = CK.makeRig({ shirt: '#808080', pants: '#404040', skin: '#b98560', trim: '#ffffff', head: null, sleeves: false }); const root = new T.Group(); root.add(r.g);
    r.setLook({ skin: '#b98560', face: 'yd', cut: 'shaved', shape: { heavy: 0.35, belly: 0.3, f15: 0.6 }, hairColor: '#111111', eyes: 'brown', brow: 0, h: 1, w: 1 }); r.setDetail(0);
    const POSE = [
      (p) => { p.hip.set(0, 0.50, 0); p.lean.set(0, 1, 0.05); p.footL.set(0.14, 0.07, 0.44); p.footR.set(-0.14, 0.07, 0.42); p.handL.set(0.15, 0.62, 0.30); p.handR.set(-0.14, 0.62, 0.32); },
      (p) => { p.hip.set(0, 0.50, 0); p.lean.set(0, 1, 0.10); p.footL.set(0.14, 0.07, 0.44); p.footR.set(-0.14, 0.07, 0.42); p.handL.set(0.17, 1.00, 0.36); p.handR.set(-0.17, 0.98, 0.36); },
      (p) => { p.hip.set(0, 0.50, 0); p.lean.set(0, 1, 0.10); p.footL.set(0.14, 0.07, 0.44); p.footR.set(-0.14, 0.07, 0.42); p.handL.set(0.03, 1.02, 0.38); p.handR.set(-0.03, 1.00, 0.38); },
      (p) => { p.hip.set(0, 0.94, 0.26); p.lean.set(0, 1, -0.03); p.footL.set(0.15, 0.07, 0.30); p.footR.set(-0.15, 0.07, 0.26); p.handL.set(0.36, 1.98, 0.34); p.handR.set(-0.34, 2.02, 0.32); p.headPitch = -0.12; },
      (p) => { p.hip.set(0, 0.90, 0.24); p.lean.set(0, 1, 0.05); p.footL.set(0.15, 0.07, 0.30); p.footR.set(-0.15, 0.07, 0.26); p.handL.set(0.30, 1.66, 0.52); p.handR.set(-0.28, 1.74, 0.50); p.headPitch = -0.04; },
      (p) => { p.hip.set(0, 0.93, 0); },
    ];
    const mesh = r.mesh, v = new T.Vector3(), n = mesh.geometry.attributes.position.count, pos = [], head = [];
    for (const f of POSE) { CK.Poses.base(r.tgt); f(r.tgt); r.gripL = r.gripR = 0.25; r.fresh = true; r.step(0.01, 60); if (r.refresh) r.refresh(); root.updateMatrixWorld(true); mesh.skeleton.update(); const a = new Float32Array(n * 3); for (let i = 0; i < n; i++) { v.fromBufferAttribute(mesh.geometry.attributes.position, i); if (CK.Folds && r.stock.ids[i] !== undefined) CK.Folds.add(r, r.stock.ids[i], v); mesh.applyBoneTransform(i, v); v.applyMatrix4(mesh.matrixWorld); a[i * 3] = v.x; a[i * 3 + 1] = v.y; a[i * 3 + 2] = v.z; } pos.push(b64(a)); head.push(r.bones[r.proto.idx.head].matrixWorld.toArray()); }
    const part = mesh.geometry.attributes.aPart.array, ix = mesh.geometry.index.array, idx = {}; for (let t = 0; t < ix.length; t += 3) { const k = ix[t] * 4, nm = ({ 0: 'skin', 1: 'shirt', 2: 'pants', 4: 'shoes' })[part[k]]; if (nm) (idx[nm] || (idx[nm] = [])).push(ix[t], ix[t + 1], ix[t + 2]); }                  // (he is one mesh: each point knows what it is part of)
    const uv = mesh.geometry.attributes.uv, cl = mesh.geometry.attributes.color, U = []; for (let i = 0; i < n; i++) U.push(cl.getY(i) > 0.5 ? (uv.getX(i) - 0.638) / 0.359 : -1, (uv.getY(i) - 0.179) / 0.675);
    return { pos, idx, head, n, H: r.proto.head, U };
  });
  await browser.close();
  const P = raw.pos.map((s) => { const b = Buffer.from(s, 'base64'); return new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); }), REF = 5, NP = 5;
  console.log(Object.keys(raw.idx).map((k) => k + ':' + raw.idx[k].length / 3).join(' '), JSON.stringify(raw.H).slice(0, 200));
  const V = [], tris = [];                                       // V: { p: [5 poses], k }
  const X = (i) => P[REF][i * 3], Y = (i) => P[REF][i * 3 + 1], Z = (i) => P[REF][i * 3 + 2], cut = (ix, f) => { const o = []; for (let t = 0; t < ix.length; t += 3) if (f(ix[t]) && f(ix[t + 1]) && f(ix[t + 2])) o.push(ix[t], ix[t + 1], ix[t + 2]); return o; };
  // the skin that shows: his head and neck, and his arms below the sleeve
  const allSkin = raw.idx.skin.concat(raw.idx.hands || []); let hemY = 9; for (const i of raw.idx.shirt) if (Math.abs(X(i)) > 0.27) hemY = Math.min(hemY, Y(i));
  raw.idx.head = cut(allSkin, (i) => Y(i) > 1.497 && Math.abs(X(i)) < 0.092); raw.idx.arms = cut(allSkin, (i) => Math.abs(X(i)) > 0.2 && Y(i) < hemY + 0.022); console.log('sleeves end at', hemY.toFixed(3));
  { const eye = [0, 0, 0]; for (const i of new Set(raw.idx.head)) if (raw.U[i * 2] >= 0 && Math.hypot(X(i) - 0.030, Y(i) - 1.678, Z(i) - 0.140) < 0.017) { eye[0] += raw.U[i * 2]; eye[1] += raw.U[i * 2 + 1]; eye[2]++; } raw.eye = [eye[0] / eye[2], eye[1] / eye[2]]; console.log('eye at', raw.eye.map((x) => x.toFixed(4)).join(), eye[2]); }
  // trousers are drawn in a little under the shirt, so that they never come through it
  raw.idx.pants = cut(raw.idx.pants, (i) => Y(i) < 0.968); { const seen = new Set(raw.idx.pants); for (const i of seen) if (Y(i) > 0.86) { const cx = 0, k = 0.90; for (let q = 0; q < P.length; q++) { P[q][i * 3] = cx + (P[q][i * 3] - cx) * k; } } }
  const add = (name, kind, want, err) => { const faceIt = name === 'head', skinny = faceIt || name === 'arms', W_ = faceIt ? 11 : 9;
    const ix = raw.idx[name], key = new Map(), map = [], ref = [], src = [];
    const at = (i) => { const k = [0, 1, 2].map((c) => Math.round(P[REF][i * 3 + c] * 4000)).join(','); if (!key.has(k)) { key.set(k, src.length); src.push(i); ref.push(P[REF][i * 3], P[REF][i * 3 + 1], P[REF][i * 3 + 2]); } return key.get(k); };
    const I = []; for (let t = 0; t < ix.length; t += 3) { const a = at(ix[t]), b = at(ix[t + 1]), c = at(ix[t + 2]); if (a !== b && b !== c && a !== c) I.push(a, b, c); }
    const at2 = new Float32Array(src.length * W_); src.forEach((s, i) => { [0, 2, 3].forEach((q, j) => { for (let c = 0; c < 3; c++) at2[i * W_ + j * 3 + c] = P[q][s * 3 + c]; }); if (faceIt) { const on = raw.U[s * 2] >= 0 && Z(s) > 0.03; at2[i * W_ + 9] = on ? raw.U[s * 2] * 0.26 : 0; at2[i * W_ + 10] = on ? raw.U[s * 2 + 1] * 0.48 : 0; } });
    let [R] = S.simplifyWithAttributes(Uint32Array.from(I), Float32Array.from(ref), 3, at2, W_, new Array(9).fill(faceIt ? 0.05 : 0.6).concat(faceIt ? [2.0, 2.0] : []), null, want * 3, err, ['Prune']);
    if (R.length > want * 3.6) { const q = S.simplifySloppy(Uint32Array.from(I), Float32Array.from(ref), 3, null, want * 3, 0.2); R = (q[0] || q); }
    const m2 = new Map(); for (const i of R) { if (!m2.has(i)) { m2.set(i, V.length); V.push({ f: name === 'head' && raw.U[src[i] * 2] >= 0 ? [raw.U[src[i] * 2], raw.U[src[i] * 2 + 1], Math.min(1, Math.max(0, (P[REF][src[i] * 3 + 2] - 0.022) / 0.02))] : [0, 0, 0], p: P.slice(0, NP).map((a) => [a[src[i] * 3], a[src[i] * 3 + 1], a[src[i] * 3 + 2]]), k: name === 'arms' ? (P[REF][src[i] * 3 + 1] < 1.02 ? 10 : 3) : kind }); } tris.push(m2.get(i)); }
    console.log(name, R.length / 3); void map;
  };
  add('head', 1, 250, 0.04); add('arms', 1, 170, 0.05); add('shirt', 0, 240, 0.05); add('pants', 4, 120, 0.06); add('shoes', 9, 40, 0.2);
  // things on heads, modelled round the standing head and carried to where it is in each pose
  const { Matrix4, Vector3 } = require('../../node_modules/three/build/three.cjs'); const Href = new Matrix4().fromArray(raw.head[REF]).invert(), carry = raw.head.slice(0, NP).map((m) => new Matrix4().fromArray(m).multiply(Href));
  let top = -9, zb = 9, zf = -9, xw = 0; for (const i of new Set(raw.idx.skin)) { const y = P[REF][i * 3 + 1]; if (y > top) top = y; } for (const i of new Set(raw.idx.skin)) { const y = P[REF][i * 3 + 1], x = P[REF][i * 3], z = P[REF][i * 3 + 2]; if (y > top - 0.12) { zb = Math.min(zb, z); zf = Math.max(zf, z); xw = Math.max(xw, Math.abs(x)); } }
  const cz = (zb + zf) / 2, rz = (zf - zb) / 2, rx = Math.min(xw, 0.082); console.log('head top', top.toFixed(3), 'z', zb.toFixed(3), zf.toFixed(3), 'half width', xw.toFixed(3));
  const shell = (kind, rings, n, a0, a1) => { const base = V.length; for (const [y, sx, sz, dz] of rings) for (let i = 0; i <= n; i++) { const a = a0 + (a1 - a0) * i / n, q = new Vector3(Math.sin(a) * rx * sx, top + y, cz + (dz || 0) + Math.cos(a) * rz * sz); V.push({ p: carry.map((m) => q.clone().applyMatrix4(m).toArray()), k: kind }); }
    for (let r = 0; r + 1 < rings.length; r++) for (let i = 0; i < n; i++) { const a = base + r * (n + 1) + i, b = a + 1, c = a + n + 1, d = c + 1; tris.push(a, c, b, b, c, d); } };
  const TAU = Math.PI * 2;
  shell(5, [[0.012, 0.05, 0.05], [-0.010, 0.72, 0.74], [-0.052, 1.08, 1.06, -0.004], [-0.095, 1.10, 0.92, -0.022], [-0.135, 0.98, 0.72, -0.045]], 8, 0, TAU);                                 // short hair
  shell(6, [[0.026, 0.05, 0.05], [0.014, 0.74, 0.74], [-0.022, 1.10, 1.08], [-0.072, 1.15, 1.13]], 8, 0, TAU); shell(6, [[-0.070, 1.08, 1.08], [-0.084, 0.92, 1.85]], 3, -0.75, 0.75);         // a cap, and its peak
  shell(7, [[0.016, 0.05, 0.05], [-0.008, 0.78, 0.78], [-0.055, 1.18, 1.10, -0.006], [-0.14, 1.26, 1.02, -0.030], [-0.24, 1.30, 0.86, -0.052], [-0.33, 1.05, 0.62, -0.075]], 7, 0.80, TAU - 0.80); // long hair
  shell(7, [[0.017, 0.05, 0.05], [-0.006, 0.78, 0.80], [-0.026, 1.05, 1.02], [-0.044, 1.13, 1.045]], 8, 0, TAU);
  shell(8, [[0.022, 0.05, 0.05], [0.000, 0.84, 0.84], [-0.050, 1.24, 1.16], [-0.150, 1.32, 1.16, -0.012], [-0.235, 1.42, 1.24, -0.012], [-0.32, 2.15, 1.55, -0.02]], 8, 0.62, TAU - 0.62);        // a scarf round the face
  // normals for sitting and standing, then everything as 16-bit numbers in millimetres and a bit
  const nrm = (q) => { const N = V.map(() => [0, 0, 0]); for (let t = 0; t < tris.length; t += 3) { const [a, b, c] = [tris[t], tris[t + 1], tris[t + 2]].map((i) => V[i].p[q]); const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], w = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; for (let j = 0; j < 3; j++) for (let c2 = 0; c2 < 3; c2++) N[tris[t + j]][c2] += n[c2]; } return N.map((n) => { const l = Math.hypot(...n) || 1; return n.map((x) => x / l); }); };
  const n0 = nrm(0), n3 = nrm(3), I16 = (a) => Buffer.from(Int16Array.from(a).buffer).toString('base64');
  const out = { n: V.length, eye: raw.eye, tris: tris.length / 3, pos: [], nor: [], kind: V.map((v) => v.k), face: Buffer.from(Uint8Array.from(V.flatMap((v) => (v.f || [0, 0, 0]).map((x) => Math.round(Math.min(1, Math.max(0, x)) * 255)))).buffer).toString('base64'), index: Buffer.from(Uint16Array.from(tris).buffer).toString('base64'), head: carry.map((m) => new Vector3(0, top - 0.10, cz + rz * 0.95).applyMatrix4(m).toArray().map((x) => +x.toFixed(4))) };
  for (let q = 0; q < NP; q++) out.pos.push(I16(V.flatMap((v) => v.p[q].map((x) => Math.round(x * 8000)))));
  out.nor = [n0, n3].map((N) => I16(N.flatMap((n) => n.map((x) => Math.round(x * 32000)))));
  far(S, out); tidy(out); fs.writeFileSync(process.argv[2], JSON.stringify(out)); console.log('verts', out.n, 'triangles', out.tris, 'bytes', fs.statSync(process.argv[2]).size, 'face', JSON.stringify(out.head[0]), JSON.stringify(out.head[3]));
})();
