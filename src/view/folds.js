// How his clothes sit as he moves. A real shirt was cut, sewn and hung on a real man's body in a couple of hundred moments of the
// game's own (tools/mhr/drape.py); what it did beyond following the bones was boiled down to a table (tools/mhr/folds.py): for each
// arm, the trunk and each leg, a dozen or so bends, and where every point of the cloth goes at each. Every frame each man finds the
// four bends nearest to how he stands now, and the graphics chip mixes them.
import * as THREE from 'three';
import { uniform, uniformTexture } from 'three/tsl';
import { asset } from '../ui/loader.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, NEAR = 4;
// two whole numbers for every bend and point of cloth, with six in them (tools/cook/pack_bin.js, folds)
const picture = (data, w, h) => { const t = new THREE.DataTexture(data, w, h, THREE.RGIntegerFormat, THREE.UnsignedIntType); t.magFilter = t.minFilter = THREE.NearestFilter; t.generateMipmaps = false; t.unpackAlignment = 4; t.needsUpdate = true; return t; };
const vec = () => uniform(new V3());
// For the shader (wear.js). table: how far each point moves (metres) and how its normal turns, each between bounds: lo + step * what is there;
// dim: points in the shirt and where its part of the table begins, then the same of the trousers; on: whether the table is there
const nodes = { table: uniformTexture(picture(new Uint32Array(2), 1, 1)), dim: uniform(new THREE.Vector4(1, 0, 1, 0)), on: uniform(0), lo: vec(), step: vec(), nlo: vec(), nstep: vec() };
// cols: for every point of the model 0, or its column + 1 with 1 (shirt) or 2 (trousers) in the upper half. sewn: called when the table has come (wear.js)
export const Folds = { ok: true, nodes, table: null, cols: null, sewn: null, SLOTS: 10, LIMBS: 10, k: 1 };

// ---- the table, when it has come: the file's own numbers go to the graphics chip as they are. P: the model everyone is made from
Folds.take = function (file, P) {
  const j = file.meta, D = file.array('table'), S = j.cloth.shirt, T = j.cloth.pants, cols = new Uint32Array(P.geo.attributes.position.count);
  for (const q of [S, T]) if (q) for (let i = 0; i < q.n; i++) cols[q.num && i >= q.num[1] ? q.num[0] + i - q.num[1] : q.start + i] = (i + 1) | (q === S ? 1 : 2) << 16;
  nodes.table.value.dispose(); nodes.table.value = picture(D, j.wide, D.length / 2 / j.wide); for (const k of ['lo', 'step', 'nlo', 'nstep']) nodes[k].value.fromArray(j[k]);
  nodes.dim.value.set(S ? S.n : 1, S ? S.base : 0, T ? T.n : 1, T ? T.base : 0); Folds.cols = cols; if (Folds.sewn) Folds.sewn(); nodes.on.value = 1;
  const I = P.idx, dir = (a, b) => new V3().subVectors(P.P0[b], P.P0[a]).normalize(); Folds.dirs = { aL: dir(I.L.uarm, I.L.farm), aR: dir(I.R.uarm, I.R.farm), lL: dir(I.L.thigh, I.L.shin), lR: dir(I.R.thigh, I.R.shin), kL: dir(I.L.shin, I.L.foot), kR: dir(I.R.shin, I.R.foot) };
  Folds.table = [S, T].map((q, k) => { if (!q) return null; let row = 0; return q.sets.map((s, i) => { const o = { key: s.key, c: s.c, row, at: k * 32 + i * NEAR * 2, d: new Float32Array(s.c.length) }; row += s.c.length; return o; }); });
};
Folds.load = function (P) {
  if (!asset.has('asset-folds')) return;
  const go = (file) => { if (!file) return; try { const t = performance.now(); Folds.take(file, P); Folds.ms = Math.round(performance.now() - t); } catch (err) { console.warn('Folds of the clothes not loaded:', err.message); } };
  let file = null; try { file = asset.container('asset-folds'); } catch (err) { file = null; }                       // (a file can be read out only once)
  if (file) setTimeout(() => go(file), 0); else asset.load('asset-folds').then(() => go(asset.container('asset-folds'))).catch(() => { /* the clothes follow the bones */ });
};

// the same sum as in the shader, for the tools: what the cloth adds at one point of the resting model
Folds.add = function (rig, i, v) {
  const w = rig.folds, c = Folds.cols && Folds.cols[i]; if (!Folds.table || !w || !c) return v; const D = nodes.table.value.image.data, M = nodes.dim.value, lo = nodes.lo.value, st = nodes.step.value, pants = c >> 16 === 2, col = (c & 0xffff) - 1, cols = pants ? M.z : M.x, base = pants ? M.w : M.y, o = pants ? 32 : 0;
  for (let k = 0; k < 12; k++) { const g = w[o + k * 2 + 1]; if (!g) continue; const q = (base + w[o + k * 2] * cols + col) * 2; v.x += (lo.x + (D[q] & 1023) * st.x) * g; v.y += (lo.y + (D[q + 1] & 1023) * st.y) * g; v.z += (lo.z + (D[q + 1] >>> 10 & 1023) * st.z) * g; } return v;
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
// The finest creases are three pictures (tools/mhr/creases.py): standing, waiting for the ball, driving. How he stood in each, as numbers; the nearer he is to one, the more it shows
const HOW = {"shirt": [[0.439, -0.705, -0.557, -0.225, -0.822, -0.523, 0.032, 0.07, -0.002, 0.243, 0.022], [-0.394, -0.82, 0.416, -0.07, -0.984, 0.164, 0.103, -0.076, -0.004, 0.16, 0.216], [-0.044, -0.55, 0.834, 0.413, -0.232, 0.881, 0.148, 0.531, 0.097, 0.332, -0.225]], "pants": [[0.083, -0.947, 0.309, 0.197, -0.159, -0.965, 0.208, 0.185], [0.299, -0.755, 0.583, 0.537, -0.189, -0.743, 0.642, 0.501], [0.237, -0.907, 0.348, 0.3, -0.079, -0.876, 0.476, 0.301]]}, near = (f, C, w, at) => { let s = 0; for (let i = 0; i < 3; i++) { let d = 0.02; for (let k = 0; k < f.length; k++) { const e = f[k] - C[i][k]; d += e * e; } s += w[at + i] = 1 / (d * d); } for (let i = 0; i < 3; i++) w[at + i] /= s; }, fs = new Float32Array(11), fp = new Float32Array(8), tw = new Float32Array(3);
Folds.crease = function (w) { fs.set(F.aL, 0); fs.set(F.aR, 3); fs.set(F.t, 6); fp.set(F.lL, 0); fp.set(F.lR, 4); near(fs, HOW.shirt, tw, 0); w[56] = tw[1]; w[57] = tw[2]; near(fp, HOW.pants, tw, 0); w[58] = tw[1]; w[59] = tw[2]; };
// His limbs as ten sausages, from joint to joint and so thick: they keep the light off one another (wear.js). `limbs` gives them for him as he stands at rest
const LIMBS = (I) => [[I.hips, I.chest, 0.135], [I.head, I.head, 0.105]].concat(...['L', 'R'].map((s) => [[I[s].uarm, I[s].farm, 0.052], [I[s].farm, I[s].hand, 0.042], [I[s].thigh, I[s].shin, 0.082], [I[s].shin, I[s].foot, 0.062]]));
Folds.limbs = (P) => P.limbs || (P.limbs = LIMBS(P.idx));
Folds.place = function (rig, w) { const L = Folds.limbs(rig.proto), B = rig.bones; let o = 64; for (const [a, b, r] of L) { const p = B[a].matrixWorld.elements, q = B[b].matrixWorld.elements, up = a === b ? 0.09 : 0; w[o++] = p[12] + p[4] * up; w[o++] = p[13] + p[5] * up; w[o++] = p[14] + p[6] * up; w[o++] = r; w[o++] = q[12] + q[4] * up; w[o++] = q[13] + q[5] * up; w[o++] = q[14] + q[6] * up; w[o++] = 0; } };
// The four slots after his bones carry the mix to the graphics chip, and in the room that is left over how his clothes trail behind him
// (human.js drape): which way and how far, where he is in his stride, and how full his chest is
Folds.wear = function (rig, skel, first) {
  const w = new Float32Array(Folds.SLOTS * 16), up = skel.update; rig.folds = w;
  skel.update = function () { if (Folds.table) { Folds.mix(rig.proto, rig.bones, w); Folds.crease(w); } const S = rig.sway; if (S) { w[24] = S.x.x; w[25] = S.x.y; w[26] = S.x.z; w[27] = S.ph * 6.2832; w[28] = S.full; } up.call(this); Folds.place(rig, w); this.boneMatrices.set(w, first * 16); };
};
