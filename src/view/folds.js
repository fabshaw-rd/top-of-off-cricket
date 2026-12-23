// How his clothes sit as he moves. A real shirt was cut, sewn and hung on a real man's body in a couple of hundred moments of the
// game's own (tools/mhr/drape.py); what it did beyond following the bones was boiled down to a table (tools/mhr/folds.py): for each
// arm, the trunk and each leg, a dozen or so bends, and where every point of the cloth goes at each. Every frame each man finds the
// four bends nearest to how he stands now, and the graphics chip mixes them.
import * as THREE from 'three';
import { uniform, uniformTexture } from 'three/tsl';
import { asset } from '../ui/loader.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, NEAR = 4, half = THREE.DataUtils.toHalfFloat, whole = THREE.DataUtils.fromHalfFloat;
const none = new THREE.DataTexture(new Uint16Array(8), 2, 1, THREE.RGBAFormat, THREE.HalfFloatType); none.needsUpdate = true;
// For the shader (wear.js). table: for each bend and each point of cloth two entries side by side, how far it moves (metres) and how its normal turns;
// dim: points in the shirt and where its part of the table begins, then the same of the trousers; on: whether the table is there
const nodes = { table: uniformTexture(none), dim: uniform(new THREE.Vector4(1, 0, 1, 0)), on: uniform(0) };
// cols: for every point of the model 0, or its column + 1 with 1 (shirt) or 2 (trousers) in the upper half. sewn: called when the table has come (wear.js)
export const Folds = { ok: true, nodes, table: null, cols: null, sewn: null, SLOTS: 4, k: 1 };

// ---- the table, when it has come. P: the model everyone is made from
Folds.take = function (j, P) {
  const g = P.geo, pos = g.attributes.position, ix = g.index.array, W = 2048, S = j.shirt, T = j.pants; let texels = 0; for (const q of [S, T]) if (q) { q.base = texels; texels += q.rows * q.n * 2; }
  const H = Math.ceil(texels / W), D = new Uint16Array(W * H * 4), cols = new Uint32Array(pos.count), n0 = new Float32Array(pos.count * 3), n1 = new Float32Array(pos.count * 3), put = new Float32Array(pos.array);
  const face = (tri, p, out) => { out.fill(0); for (let i = 0; i < tri.length; i += 3) { const a = tri[i] * 3, b = tri[i + 1] * 3, c = tri[i + 2] * 3, ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2], vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2], x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx; for (const q of [a, b, c]) { out[q] += x; out[q + 1] += y; out[q + 2] += z; } } };
  for (const q of [S, T]) {
    if (!q) continue; const mm = q.z ? asset.unpack(q.mm, 3, false) : new Int16Array(asset.unbase(q.mm).buffer), ids = new Int32Array(q.n); for (let i = 0; i < q.n; i++) { ids[i] = q.num && i >= q.num[1] ? q.num[0] + i - q.num[1] : q.start + i; cols[ids[i]] = (i + 1) | (q === S ? 1 : 2) << 16; }
    const mine = new Set(ids), tri = []; for (let i = 0; i < ix.length; i += 3) if (mine.has(ix[i])) tri.push(ix[i], ix[i + 1], ix[i + 2]);
    // points sewn together share a normal
    const seam = new Map(), join = new Int32Array(q.n); ids.forEach((v, i) => { const k = q.num && i >= q.num[1] ? 'n' + i : Math.round(put[v * 3] * 2e4) + ',' + Math.round(put[v * 3 + 1] * 2e4) + ',' + Math.round(put[v * 3 + 2] * 2e4); if (!seam.has(k)) seam.set(k, i); join[i] = seam.get(k); });
    const even = (nn) => { for (let i = 0; i < q.n; i++) if (join[i] !== i) { const a = ids[i] * 3, b = ids[join[i]] * 3; nn[b] += nn[a]; nn[b + 1] += nn[a + 1]; nn[b + 2] += nn[a + 2]; } for (let i = 0; i < q.n; i++) { const b = ids[join[i]] * 3, a = ids[i] * 3, l = join[i] === i ? Math.hypot(nn[b], nn[b + 1], nn[b + 2]) || 1 : 0; if (l) { nn[b] /= l; nn[b + 1] /= l; nn[b + 2] /= l; } else { nn[a] = nn[b]; nn[a + 1] = nn[b + 1]; nn[a + 2] = nn[b + 2]; } } };
    // a normal and its neighbours' even out a little, so that a tight crumple does not glitter
    const e0 = [], sumN = new Float32Array(put.length), calm = (nn) => { sumN.fill(0); for (let i = 0; i < e0.length; i += 2) { const a = e0[i] * 3, b = e0[i + 1] * 3; for (let c = 0; c < 3; c++) { sumN[a + c] += nn[b + c]; sumN[b + c] += nn[a + c]; } } for (const v of ids) { const o = v * 3, l = Math.hypot(sumN[o], sumN[o + 1], sumN[o + 2]) || 1; for (let c = 0; c < 3; c++) nn[o + c] = 0.55 * nn[o + c] + 0.45 * sumN[o + c] / l; } even(nn); };
    for (let i = 0; i < tri.length; i += 3) e0.push(tri[i], tri[i + 1], tri[i + 1], tri[i + 2], tri[i + 2], tri[i]);
    face(tri, put, n0); even(n0); for (let k = 0; k < 2; k++) calm(n0); const was = put.slice(), u = q.unit;
    for (let r = 0; r < q.rows; r++) {
      for (let i = 0; i < q.n; i++) { const v = ids[i] * 3, o = (r * q.n + i) * 3; for (let c = 0; c < 3; c++) put[v + c] = was[v + c] + mm[o + c] * u; }
      face(tri, put, n1); even(n1); for (let k = 0; k < 2; k++) calm(n1);
      for (let i = 0; i < q.n; i++) { const v = ids[i] * 3, o = (r * q.n + i) * 3, t = (q.base + (r * q.n + i) * 2) * 4; for (let c = 0; c < 3; c++) { D[t + c] = half(mm[o + c] * u); D[t + 4 + c] = half(n1[v + c] - n0[v + c]); } }
    }
    put.set(was);
  }
  const tex = new THREE.DataTexture(D, W, H, THREE.RGBAFormat, THREE.HalfFloatType); tex.magFilter = tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; tex.needsUpdate = true; nodes.table.value.dispose(); nodes.table.value = tex;
  nodes.dim.value.set(S ? S.n : 1, S ? S.base : 0, T ? T.n : 1, T ? T.base : 0); Folds.cols = cols; if (Folds.sewn) Folds.sewn(); nodes.on.value = 1;
  const I = P.idx, dir = (a, b) => new V3().subVectors(P.P0[b], P.P0[a]).normalize(); Folds.dirs = { aL: dir(I.L.uarm, I.L.farm), aR: dir(I.R.uarm, I.R.farm), lL: dir(I.L.thigh, I.L.shin), lR: dir(I.R.thigh, I.R.shin), kL: dir(I.L.shin, I.L.foot), kR: dir(I.R.shin, I.R.foot) };
  Folds.table = [S, T].map((q, k) => { if (!q) return null; let row = 0; return q.sets.map((s, i) => { const o = { key: s.key, c: s.c, row, at: k * 32 + i * NEAR * 2, d: new Float32Array(s.c.length) }; row += s.c.length; return o; }); });
};
Folds.load = function (P) {
  if (!asset.has('asset-folds')) return;
  const go = (j) => { if (!j) return; try { const t = performance.now(); Folds.take(j, P); Folds.ms = Math.round(performance.now() - t); } catch (err) { console.warn('Folds of the clothes not loaded:', err.message); } };
  let j = null; try { j = asset.json('asset-folds'); } catch (err) { j = null; }                       // (a file can be read out only once)
  if (j) setTimeout(() => go(j), 0); else asset.load('asset-folds').then(() => go(asset.json('asset-folds'))).catch(() => { /* the clothes follow the bones */ });
};

// the same sum as in the shader, for the tools: what the cloth adds at one point of the resting model
Folds.add = function (rig, i, v) {
  const w = rig.folds, c = Folds.cols && Folds.cols[i]; if (!Folds.table || !w || !c) return v; const D = nodes.table.value.image.data, M = nodes.dim.value, pants = c >> 16 === 2, col = (c & 0xffff) - 1, cols = pants ? M.z : M.x, base = pants ? M.w : M.y, o = pants ? 32 : 0;
  for (let k = 0; k < 12; k++) { const g = w[o + k * 2 + 1]; if (!g) continue; const q = (base + (w[o + k * 2] * cols + col) * 2) * 4; v.x += whole(D[q]) * g; v.y += whole(D[q + 1]) * g; v.z += whole(D[q + 2]) * g; } return v;
};

// ---- how he stands now, as numbers. The same sums as feats() in tools/mhr/folds.py
const q1 = new Quat(), v1 = new V3(), F = { aL: new Float32Array(3), aR: new Float32Array(3), lL: new Float32Array(4), lR: new Float32Array(4), t: new Float32Array(5) };
Folds.mix = function (P, B, out) {
  const T = Folds.table; if (!T || !Folds.k) { out.fill(0); return; } const I = P.idx, D = Folds.dirs;
  for (const [s, k] of [['L', 'aL'], ['R', 'aR']]) { q1.copy(B[I[s].uarm].quaternion); if (I[s].clav >= 0) q1.premultiply(B[I[s].clav].quaternion); v1.copy(D[k]).applyQuaternion(q1).toArray(F[k]); }
  for (const [s, k, n] of [['L', 'lL', 'kL'], ['R', 'lR', 'kR']]) { v1.copy(D[k]).applyQuaternion(B[I[s].thigh].quaternion).toArray(F[k]); v1.copy(D[n]).applyQuaternion(B[I[s].shin].quaternion); F[k][3] = 0.55 * Math.atan2(-v1.z, -v1.y); }
  q1.identity(); for (const b of I.spine) q1.multiply(B[b].quaternion); if (q1.w < 0) q1.set(-q1.x, -q1.y, -q1.z, -q1.w); const sn = Math.hypot(q1.x, q1.y, q1.z), a = sn < 1e-6 ? 2 : 2 * Math.atan2(sn, q1.w) / sn; F.t[0] = q1.x * a; F.t[1] = q1.y * a; F.t[2] = q1.z * a; F.t[3] = 0.4 * F.lL[2]; F.t[4] = 0.4 * F.lR[2];
  for (const sets of T) if (sets) for (const s of sets) {
    const f = F[s.key], d = s.d, n = s.c.length; for (let i = 0; i < n; i++) { let q = 0; const c = s.c[i]; for (let k = 0; k < f.length; k++) { const e = f[k] - c[k]; q += e * e; } d[i] = q; }
    // the nearest four; the fifth says how far they reach
    const best = [-1, -1, -1, -1, -1]; for (let i = 0; i < n; i++) for (let k = 0; k < 5; k++) if (best[k] < 0 || d[i] < d[best[k]]) { for (let m = 4; m > k; m--) best[m] = best[m - 1]; best[k] = i; break; }
    const R = Math.max(1e-9, d[best[4]]); let sum = 0; const w = [0, 0, 0, 0]; for (let k = 0; k < NEAR; k++) { const e = 1 - d[best[k]] / R; w[k] = e > 0 ? e * e : 0; sum += w[k]; }
    for (let k = 0; k < NEAR; k++) { out[s.at + k * 2] = s.row + best[k]; out[s.at + k * 2 + 1] = sum > 0 ? w[k] / sum * Folds.k : 0; }
  }
};
// The four slots after his bones carry the mix to the graphics chip, and in the room that is left over how his clothes trail behind him
// (human.js drape): which way and how far, where he is in his stride, and how full his chest is
Folds.wear = function (rig, skel, first) {
  const w = new Float32Array(Folds.SLOTS * 16), up = skel.update; rig.folds = w;
  skel.update = function () { if (Folds.table) Folds.mix(rig.proto, rig.bones, w); const S = rig.sway; if (S) { w[24] = S.x.x; w[25] = S.x.y; w[26] = S.x.z; w[27] = S.ph * 6.2832; w[28] = S.full; } up.call(this); this.boneMatrices.set(w, first * 16); };
};
