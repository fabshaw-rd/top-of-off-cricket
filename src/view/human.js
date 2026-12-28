// Human players: a real body mesh on a skeleton, driven by the same pose targets as the
// capsule rig (hips, lean, twist, hands, feet, bat). The model is a standard GLB whose
// skeleton uses Mixamo (or Unreal-style) bone names; see tools/cook for how it is made.
// Local frame of a player: +X is his left, +Y up, +Z the way he faces.
import * as THREE from 'three';
import { clamp, smooth } from '../core/util.js';
import { Arms } from './arms.js';
import { Bodies } from './bodies.js';
import { Clips } from './clips.js';
import { Folds } from './folds.js';
import { kitArt } from './kit.js';
import { HANDS, Poses, copyPose, newPose, followPose, Rig } from './rig.js';
import { AMB, DETAIL, Skins, batMat, bodyFor, crestArt, dressKit, dressMan, forgetSheets, meshes, newLook, pictures, restLimbs, stockFor } from './wear.js';
import { asset } from '../ui/loader.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, M4 = THREE.Matrix4;
const UP = new V3(0, 1, 0);

// ------------------------------------------------------------------ GLB reader (just what a cooked character needs)
function parseGlb(buf) {
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) throw new Error('not a GLB file');
  let off = 12, doc = null, bin = null;
  while (off < buf.byteLength) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (type === 0x4e4f534a) doc = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = buf.slice(off + 8, off + 8 + len);
    off += 8 + len;
  }
  if (!doc || !bin) throw new Error('GLB has no data');
  const TYPES = { 5120: Int8Array, 5121: Uint8Array, 5122: Int16Array, 5123: Uint16Array, 5125: Uint32Array, 5126: Float32Array };
  const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };
  const cache = {};
  function accessor(i) {
    if (cache[i]) return cache[i];
    const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], T = TYPES[a.componentType], n = SIZE[a.type];
    if (v.byteStride && v.byteStride !== n * T.BYTES_PER_ELEMENT) throw new Error('interleaved GLB buffers are not supported');
    return (cache[i] = { array: new T(bin, (v.byteOffset || 0) + (a.byteOffset || 0), a.count * n), size: n, normalized: !!a.normalized, count: a.count });
  }
  return { doc, accessor };
}

const NAMES = {
  hips: ['hips', 'pelvis'], head: ['head'],
  clav: ['{s}shoulder', 'clavicle{c}'], uarm: ['{s}arm', 'upperarm{c}'], farm: ['{s}forearm', 'lowerarm{c}'], hand: ['{s}hand', 'hand{c}'],
  thigh: ['{s}upleg', 'thigh{c}'], shin: ['{s}leg', 'calf{c}'], foot: ['{s}foot', 'foot{c}'], toe: ['{s}toebase', 'ball{c}'],
  thumb: ['{s}handthumb{n}', 'thumb0{n}{c}'], index: ['{s}handindex{n}', 'index0{n}{c}'], middle: ['{s}handmiddle{n}', 'middle0{n}{c}'],
  ring: ['{s}handring{n}', 'ring0{n}{c}'], pinky: ['{s}handpinky{n}', 'pinky0{n}{c}'],
};
const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'];
const canon = (name) => name.toLowerCase().replace(/^mixamorig:?/, '').replace(/[^a-z0-9]/g, '');

const a1 = new V3(), a2 = new V3(), a3 = new V3(), a4 = new V3(), a5 = new V3();
const m1 = new M4();
// Orientation of a limb segment: x = hinge axis, y = along the bone, z = x cross y.
function limbFrame(S, J, E, fallback, yFrom, yTo, out) {
  a1.subVectors(E, S); const L = a1.length() || 1; a1.multiplyScalar(1 / L);                // dir
  a2.subVectors(J, S); a2.addScaledVector(a1, -a2.dot(a1));                                // perp
  if (a2.length() < 0.02 * L) { a2.copy(fallback).addScaledVector(a1, -fallback.dot(a1)); }
  if (a2.lengthSq() < 1e-10) a2.set(0, 0, 1).addScaledVector(a1, -a1.z);
  a2.normalize();
  a3.crossVectors(a2, a1);                                                                 // hinge
  a4.subVectors(yTo, yFrom).normalize();
  a3.addScaledVector(a4, -a3.dot(a4)).normalize();
  a5.crossVectors(a3, a4);
  return out.setFromRotationMatrix(m1.makeBasis(a3, a4, a5));
}
function basisQuat(x, y, out) {                                                            // x and y orthonormal
  a5.crossVectors(x, y);
  return out.setFromRotationMatrix(m1.makeBasis(x, y, a5));
}

// ------------------------------------------------------------------ prototype: geometry + rest pose data, shared by every player
function buildProto(buf) {
  const { doc, accessor } = parseGlb(buf);
  const skin = doc.skins[0];
  const meshNode = doc.nodes.find((n) => n.mesh !== undefined && n.skin !== undefined);
  const mesh = doc.meshes[meshNode.mesh];
  const at = mesh.primitives[0].attributes;
  const geo = new THREE.BufferGeometry();
  const set = (name, key) => { if (at[key] === undefined) return; const a = accessor(at[key]); geo.setAttribute(name, new THREE.BufferAttribute(a.array, a.size, a.normalized)); };
  set('position', 'POSITION'); set('normal', 'NORMAL'); set('uv', 'TEXCOORD_0'); set('color', 'COLOR_0'); set('skinIndex', 'JOINTS_0'); set('skinWeight', 'WEIGHTS_0');
  const nv = geo.attributes.position.count;
  let total = 0;
  for (const pr of mesh.primitives) {
    if (pr.attributes.POSITION !== at.POSITION) throw new Error('character parts must share one vertex buffer');
    total += accessor(pr.indices).count;
  }
  const index = new (nv > 65535 ? Uint32Array : Uint16Array)(total);
  const parts = [];
  let o = 0;
  mesh.primitives.forEach((pr, k) => {
    const ia = accessor(pr.indices);
    index.set(ia.array, o); geo.addGroup(o, ia.count, k); o += ia.count;
    parts.push((doc.materials[pr.material] || {}).name || 'part' + k);
  });
  geo.setIndex(new THREE.BufferAttribute(index, 1));
  geo.computeBoundingSphere();

  const objs = doc.nodes.map((n) => {
    const b = new THREE.Bone(); b.name = n.name || '';
    if (n.translation) b.position.fromArray(n.translation);
    if (n.rotation) b.quaternion.fromArray(n.rotation);
    if (n.scale) b.scale.fromArray(n.scale);
    return b;
  });
  const parentOf = new Array(doc.nodes.length).fill(-1);
  doc.nodes.forEach((n, i) => (n.children || []).forEach((c) => { objs[i].add(objs[c]); parentOf[c] = i; }));
  let top = skin.joints[0];
  while (parentOf[top] >= 0) top = parentOf[top];
  const root = objs[top];
  root.updateMatrixWorld(true);
  const inv = accessor(skin.inverseBindMatrices).array;
  const joints = skin.joints.map((j) => objs[j]);
  const inverses = joints.map((_, k) => new M4().fromArray(inv, k * 16));

  // every node under the root, parent first
  const list = [];
  root.traverse((b) => { if (b !== root) list.push(b); });
  const idOf = new Map(list.map((b, i) => [b, i]));
  const n = list.length;
  const P = { geo, parts, root, list, jointIds: joints.map((b) => idOf.get(b)), inverses, n };
  P.parent = list.map((b) => (idOf.has(b.parent) ? idOf.get(b.parent) : -1));
  P.localP = list.map((b) => b.position.clone());
  P.localQ = list.map((b) => b.quaternion.clone());
  P.P0 = list.map((b) => new V3().setFromMatrixPosition(b.matrixWorld));
  P.R0 = list.map((b) => { const q = new Quat(), s = new V3(), t = new V3(); b.matrixWorld.decompose(t, q, s); return q; });
  const byName = {};
  list.forEach((b, i) => { byName[canon(b.name)] = i; });
  const find = (key, side, num) => {
    for (const pat of NAMES[key]) {
      const nm = pat.replace('{s}', side === 'L' ? 'left' : 'right').replace('{c}', side === 'L' ? 'l' : 'r').replace('{n}', num || '');
      if (byName[nm] !== undefined) return byName[nm];
    }
    return -1;
  };
  const I = P.idx = { hips: find('hips'), head: find('head') };
  for (const side of ['L', 'R']) {
    const A = I[side] = {};
    for (const k of ['clav', 'uarm', 'farm', 'hand', 'thigh', 'shin', 'foot', 'toe']) A[k] = find(k, side);
    A.fingers = FINGERS.map((f) => [1, 2, 3].map((d) => find(f, side, String(d))).filter((x) => x >= 0));
  }
  for (const k of ['uarm', 'farm', 'hand', 'thigh', 'shin', 'foot']) if (I.L[k] < 0 || I.R[k] < 0) throw new Error('character skeleton is missing ' + k);
  if (I.hips < 0 || I.head < 0) throw new Error('character skeleton is missing hips or head');
  // spine: hips -> the bone the arms hang from; neck: from there up to the head
  const chestTop = P.parent[I.L.clav >= 0 ? I.L.clav : I.L.uarm];
  const path = (from, to) => { const out = []; for (let b = to; b >= 0 && b !== from; b = P.parent[b]) out.unshift(b); return out; };
  I.spine = path(I.hips, chestTop);
  I.neck = path(chestTop, P.parent[I.head]);
  I.chest = chestTop;

  const P0 = P.P0;
  const len = (a, b) => P0[a].distanceTo(P0[b]);
  const back = new V3(0, 0, -1), fwd = new V3(0, 0, 1);
  for (const side of ['L', 'R']) {
    const A = I[side], sg = side === 'L' ? 1 : -1;
    A.l1 = len(A.uarm, A.farm); A.l2 = len(A.farm, A.hand);
    A.t1 = len(A.thigh, A.shin); A.t2 = len(A.shin, A.foot);
    A.F0u = limbFrame(P0[A.uarm], P0[A.farm], P0[A.hand], back, P0[A.uarm], P0[A.farm], new Quat());
    A.F0f = limbFrame(P0[A.uarm], P0[A.farm], P0[A.hand], back, P0[A.farm], P0[A.hand], new Quat());
    A.F0t = limbFrame(P0[A.thigh], P0[A.shin], P0[A.foot], fwd, P0[A.thigh], P0[A.shin], new Quat());
    A.F0s = limbFrame(P0[A.thigh], P0[A.shin], P0[A.foot], fwd, P0[A.shin], P0[A.foot], new Quat());
    // the hand: d = wrist to knuckles, a = little finger towards the index finger, pn = out of the palm
    const mid = A.fingers[2][0] >= 0 && A.fingers[2].length ? A.fingers[2][0] : -1;
    const d = new V3(), a = new V3(), pn = new V3();
    if (mid >= 0 && A.fingers[1].length && A.fingers[4].length) {
      d.subVectors(P0[mid], P0[A.hand]).normalize();
      a.subVectors(P0[A.fingers[1][0]], P0[A.fingers[4][0]]); a.addScaledVector(d, -a.dot(d)).normalize();
      A.palmLen = P0[mid].distanceTo(P0[A.hand]);
    } else {
      d.subVectors(P0[A.hand], P0[A.farm]).normalize(); a.set(0, 0, 1).addScaledVector(d, -d.z).normalize(); A.palmLen = 0.09;
    }
    pn.crossVectors(d, a).multiplyScalar(sg);
    A.H0 = basisQuat(a, d, new Quat());
    A.d0 = d; A.a0 = a; A.pn0 = pn;
    A.o0 = d.clone().multiplyScalar(A.palmLen * 0.78).addScaledVector(pn, 0.024);          // wrist to the middle of the grip
    // finger hinges, in each bone's own frame
    A.hinge = A.fingers.map((chain, fi) => chain.map((b, k) => {
      const kids = list[b].children;
      const tip = k + 1 < chain.length ? P0[chain[k + 1]] : (kids.length ? new V3().setFromMatrixPosition(kids[0].matrixWorld) : P0[b].clone().add(d));
      const dir = new V3().subVectors(tip, P0[b]).normalize();
      const to = fi === 0 ? pn.clone().multiplyScalar(0.55).addScaledVector(a, -0.5).addScaledVector(d, 0.6) : pn;
      const ax = new V3().crossVectors(dir, to).normalize();
      return ax.applyQuaternion(P.R0[b].clone().invert());
    }));
    // along the forearm, and at right angles to that towards the thumb: what a wrist is measured by (arms.js)
    A.uF = new V3().subVectors(P0[A.hand], P0[A.farm]).normalize(); A.eF = a.clone().addScaledVector(A.uF, -a.dot(A.uF)).normalize();
    // the model was made with its fingers spread: how far each stands off from the middle one, and the axes to close it up again
    // and to bring the thumb over in front of the palm
    const own = (b, v) => v.clone().applyQuaternion(P.R0[b].clone().invert()), along = (c) => { const v = new V3().subVectors(P0[c[1]], P0[c[0]]); return v.addScaledVector(pn, -v.dot(pn)).normalize(); };
    A.splay = A.fingers.map((c, fi) => { if (fi === 0 || c.length < 2 || A.fingers[2].length < 2) return null; const v = along(c), m = along(A.fingers[2]); return { ax: own(c[0], pn), an: Math.atan2(new V3().crossVectors(m, v).dot(pn), m.dot(v)) }; });
    A.thumbIn = A.fingers[0].length ? own(A.fingers[0][0], d.clone().multiplyScalar(sg)) : null;
  }
  I.hipMid = new V3().addVectors(P0[I.L.thigh], P0[I.R.thigh]).multiplyScalar(0.5);
  P.hipsOff = new V3().subVectors(P0[I.hips], I.hipMid);
  P.yOff = P0[I.L.foot].y - 0.07;                              // the motion targets put a standing ankle at 0.07
  // head size, for caps and helmets: the part of the skull above the brow
  const pos = geo.attributes.position, sj = geo.attributes.skinIndex, sw = geo.attributes.skinWeight;
  const headJoint = P.jointIds.indexOf(I.head);
  const wscale = sw.normalized ? 1 / 255 : 1;
  let top_ = -1e9;
  const hv = [], isSkin = new Uint8Array(nv), g0 = geo.groups[parts.indexOf('skin')] || geo.groups[0];      // hair is not skull
  for (let i = g0.start; i < g0.start + g0.count; i++) isSkin[index[i]] = 1;
  for (let i = 0; i < nv; i++) {
    if (!isSkin[i]) continue;
    let w = 0;
    for (let k = 0; k < 4; k++) if (sj.getComponent(i, k) === headJoint) w += sw.array[i * 4 + k] * wscale;
    if (w > 0.6) { hv.push(i); top_ = Math.max(top_, pos.getY(i)); }
  }
  const box = { x0: 1e9, x1: -1e9, z0: 1e9, z1: -1e9, x0e: 1e9, x1e: -1e9, z1f: -1e9, chin: 1e9 };
  for (const i of hv) {
    const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    if (y > top_ - 0.075) { box.x0 = Math.min(box.x0, x); box.x1 = Math.max(box.x1, x); box.z0 = Math.min(box.z0, z); box.z1 = Math.max(box.z1, z); }
    box.x0e = Math.min(box.x0e, x); box.x1e = Math.max(box.x1e, x); box.z1f = Math.max(box.z1f, z); box.chin = Math.min(box.chin, y);
  }
  addTwists(P);
  Arms.setup(P); Poses.LEG = P.idx.L.t1 + P.idx.L.t2;
  P.head = { top: top_, rx: (box.x1 - box.x0) / 2, rz: (box.z1 - box.z0) / 2, cz: (box.z1 + box.z0) / 2, ear: (box.x1e - box.x0e) / 2, nose: box.z1f, chin: box.chin };
  return P;
}

// When a man turns his hand over, the skin of his forearm turns with it a little more all the way down from the elbow; and
// the same between shoulder and elbow. One bone cannot do that: all the turn lands on the wrist, which wrings like a wet
// cloth. So each upper arm gets two helpers (at the shoulder and half way) and each forearm three (elbow, middle, wrist),
// riding on the bone itself and turned only about its length, and the skin is shared out between them.
function addTwists(P) {
  const I = P.idx, g = P.geo, sj = g.attributes.skinIndex, sw = g.attributes.skinWeight, pos = g.attributes.position, nv = pos.count, k1 = sw.normalized ? 1 / 255 : 1;
  P.twists = []; const base = P.jointIds.length, d = new V3(), v = new V3(), info = [];
  for (const side of ['L', 'R']) {
    const A = I[side], T = A.tw = { u: [], f: [], ju: P.jointIds.indexOf(A.uarm), jf: P.jointIds.indexOf(A.farm) };
    if (T.ju < 0 || T.jf < 0) return;
    const add = (bone, k) => { P.twists.push({ bone, side, k }); P.inverses.push(P.inverses[P.jointIds.indexOf(bone)]); return base + P.twists.length - 1; };
    T.u = [add(A.uarm, 0), add(A.uarm, 0.5)]; T.f = [add(A.farm, 0), add(A.farm, 0.5), add(A.farm, 1)];
    A.axU = P.localP[A.farm].clone().normalize(); A.axF = P.localP[A.hand].clone().normalize();                       // along each bone, in its own frame
    // "not turned" for an upper arm is what it would be if it had swung there by way of hanging a little forward and out, so
    // that nothing he ever does with it is near the far side, where the count of turns would flip over
    { const par = P.R0[P.parent[A.uarm]].clone().invert(), out = side === 'L' ? 1 : -1, r0 = P.P0[A.farm].clone().sub(P.P0[A.uarm]).normalize(), rf = new V3(0.45 * out, -0.55, 0.70).normalize();
      A.refU = rf.clone().applyQuaternion(par); A.toRef = new Quat().setFromUnitVectors(r0.clone().applyQuaternion(par), A.refU).multiply(P.localQ[A.uarm]); }
    A.rU = P.localQ[A.uarm].clone().invert(); A.rF = P.localQ[A.farm].clone().invert(); A.rH = P.localQ[A.hand].clone().invert();
    info.push({ T, S: P.P0[A.uarm], J: P.P0[A.farm], W: P.P0[A.hand] });
  }
  const along = (i, a, b) => { d.subVectors(b, a); const L2 = d.lengthSq(); v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(a); return Math.min(1, Math.max(0, v.dot(d) / L2)); };
  const ja = new Uint8Array(nv * 4), wa = new Uint8Array(nv * 4), m = new Map();
  for (let i = 0; i < nv; i++) {
    m.clear(); const put = (j, w) => { if (w > 0.0005) m.set(j, (m.get(j) || 0) + w); };
    for (let k = 0; k < 4; k++) {
      const j = sj.array[i * 4 + k], w = sw.array[i * 4 + k] * k1; if (!w) continue; let done = false;
      for (const q of info) {
        if (j === q.T.ju) { const t = along(i, q.S, q.J); if (t < 0.5) { put(q.T.u[0], w * (1 - 2 * t)); put(q.T.u[1], w * 2 * t); } else { put(q.T.u[1], w * (2 - 2 * t)); put(j, w * (2 * t - 1)); } done = true; }
        else if (j === q.T.jf) { const t = along(i, q.J, q.W); if (t < 0.5) { put(q.T.f[0], w * (1 - 2 * t)); put(q.T.f[1], w * 2 * t); } else { put(q.T.f[1], w * (2 - 2 * t)); put(q.T.f[2], w * (2 * t - 1)); } done = true; }
      }
      if (!done) put(j, w);
    }
    const L = [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4); let tot = 0; for (const e of L) tot += e[1]; let left = 255;
    L.forEach((e, k) => { const w = k === L.length - 1 ? left : Math.min(left, Math.round(e[1] / tot * 255)); left -= w; ja[i * 4 + k] = e[0]; wa[i * 4 + k] = w; });
  }
  g.setAttribute('skinIndex', new THREE.BufferAttribute(ja, 4)); g.setAttribute('skinWeight', new THREE.BufferAttribute(wa, 4, true));
}

// The skin his gloves hide (the cook has already left out what his clothes do), so that it can be left undrawn when he wears them
function underShirt(P) {
  const g = P.geo, pos = g.attributes.position, ix = g.index.array, grp = (n) => g.groups[P.parts.indexOf(n)], K = grp('skin'), W = grp('gloves'); if (!W || !K) return null;
  const cell = 0.04, key = (x, y, z) => Math.floor(x / cell) + 500 + (Math.floor(y / cell) + 500) * 1000 + (Math.floor(z / cell) + 500) * 1000000, out = new Uint8Array(pos.count), Q = new Map();
  const wool = new Set(); for (let t = W.start; t < W.start + W.count; t++) wool.add(ix[t]); for (const i of wool) { const k = key(pos.getX(i), pos.getY(i), pos.getZ(i)); (Q.get(k) || Q.set(k, []).get(k)).push(i); }
  const near = (i, r) => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of Q.get(key(x + a * cell, y + b * cell, z + c * cell)) || []) if (Math.hypot(pos.getX(j) - x, pos.getY(j) - y, pos.getZ(j) - z) < r) return true; return false; };
  // (rim: how far up his forearm the cuff goes. The skin well inside it is left out as well: it comes through when he folds his wrist)
  const hands = [P.idx.L, P.idx.R].map((A) => { const a = P.P0[A.farm], b = P.P0[A.hand], d = b.clone().sub(a).normalize(), v = new V3(); let rim = 0; for (const i of wool) { v.set(pos.getX(i), pos.getY(i), pos.getZ(i)).sub(b); if (v.length() < 0.26) rim = Math.min(rim, v.dot(d)); } return [a, b, rim]; });
  for (let t = K.start; t < K.start + K.count; t++) { const i = ix[t]; if (out[i]) continue; out[i] = 2; const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
    for (const [a, b, rim] of hands) { const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z, L = Math.hypot(dx, dy, dz); if (((x - b.x) * dx + (y - b.y) * dy + (z - b.z) * dz) / L > Math.min(-0.012, rim + 0.028) && Math.hypot(x - b.x, y - b.y, z - b.z) < 0.26 && near(i, 0.04)) out[i] = 3; } }
  buried(P, out); return out;
}
// The skin of his arms and sides that is well up inside his shirt. It cannot be seen there, and when he lifts his arms and the cloth is drawn in
// under them it comes through: left out (1)
function buried(P, out) {
  const g = P.geo, pos = g.attributes.position, nor = g.attributes.normal, ix = g.index.array, S = g.groups[P.parts.indexOf('shirt')], K = g.groups[P.parts.indexOf('skin')]; if (!S || !nor) return;
  const at = (i) => Math.round(pos.getX(i) * 5e3) + 'a' + Math.round(pos.getY(i) * 5e3) + 'a' + Math.round(pos.getZ(i) * 5e3), ids = new Map(), one = new Int32Array(S.count), E = new Map(), cell = 0.05, key = (x, y, z) => Math.floor(x / cell) + 500 + (Math.floor(y / cell) + 500) * 1000 + (Math.floor(z / cell) + 500) * 1000000, C = new Map(), H = new Map(), put = (M, i) => { const k = key(pos.getX(i), pos.getY(i), pos.getZ(i)); (M.get(k) || M.set(k, []).get(k)).push(i); };
  for (let t = 0; t < S.count; t++) { const i = ix[S.start + t], k = at(i); let n = ids.get(k); if (n === undefined) { ids.set(k, n = i); put(C, i); } one[t] = n; }
  for (let t = 0; t < S.count; t += 3) for (let e = 0; e < 3; e++) { const a = one[t + e], b = one[t + (e + 1) % 3], k = Math.min(a, b) * 1e6 + Math.max(a, b); E.set(k, (E.get(k) || 0) + 1); }           // an edge with a triangle on one side only is a hem
  const hem = new Set(); for (const [k, n] of E) if (n === 1) { hem.add(Math.floor(k / 1e6)); hem.add(k % 1e6); } for (const i of hem) put(H, i);
  const nearest = (M, i, r) => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); let best = r, j = -1; for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const q of M.get(key(x + a * cell, y + b * cell, z + c * cell)) || []) { const d = Math.hypot(pos.getX(q) - x, pos.getY(q) - y, pos.getZ(q) - z); if (d < best) { best = d; j = q; } } return j; };
  const seen = new Uint8Array(pos.count); for (let t = K.start; t < K.start + K.count; t++) { const i = ix[t]; if (seen[i]) continue; seen[i] = 1; if (Math.abs(pos.getX(i)) < 0.09 || pos.getY(i) > 1.5) continue;
    const j = nearest(C, i, cell); if (j < 0 || (pos.getX(i) - pos.getX(j)) * nor.getX(j) + (pos.getY(i) - pos.getY(j)) * nor.getY(j) + (pos.getZ(i) - pos.getZ(j)) * nor.getZ(j) > 0) continue; if (nearest(H, i, 0.035) < 0) out[i] = 1; }
}
function trimSkin(P, index, groups) {
  const c = P.under === undefined ? (P.under = underShirt(P)) : P.under, k = P.parts.indexOf('skin'); if (!c) return groups; if (P.parts[P.parts.length - 1] !== 'hands') P.parts.push('hands');
  const a = index.array, res = [];
  groups.forEach((q, i) => {
    const mi = q.materialIndex === undefined ? i : q.materialIndex; if (mi !== k) { res.push(q); return; }
    const bare = [], hands = [], is = (t, v) => c[a[t]] === v && c[a[t + 1]] === v && c[a[t + 2]] === v;
    for (let t = q.start; t < q.start + q.count; t += 3) if (!is(t, 1)) (is(t, 3) ? hands : bare).push(a[t], a[t + 1], a[t + 2]);
    a.set(bare, q.start); a.set(hands, q.start + bare.length); res.push({ start: q.start, count: bare.length, materialIndex: k }); if (hands.length) res.push({ start: q.start + bare.length, count: hands.length, materialIndex: P.parts.length - 1 });
  });
  return res;
}

// what he looks like: view/wear.js
let batGeo = null;
const flat = {}, plain = (color) => flat[color] || (flat[color] = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));
function batMesh(trim) {
  const bat = new THREE.Group();                                // origin at the grip, +Y towards the toe, +Z the face
  if (batGeo) { const m = new THREE.Mesh(batGeo[0], batMat(trim)); m.userData = { lods: batGeo, trim }; bat.add(m); return bat; }
  const box = (x, y, z, c, py, pz) => { const m = new THREE.Mesh(new THREE.BoxGeometry(x, y, z), plain(c)); m.position.set(0, py, pz); bat.add(m); };
  box(0.034, 0.30, 0.034, '#2d3a52', 0, 0); box(0.108, 0.57, 0.04, '#e6cf9c', 0.435, 0); box(0.06, 0.5, 0.03, '#d9bf86', 0.43, -0.03); box(0.11, 0.12, 0.042, trim, 0.26, 0); return bat;
}
// a single static thing out of a GLB, such as the bat: one geometry for each level of detail, sharing their points
function readStatic(buf) {
  const { doc, accessor } = parseGlb(buf), at = {};
  return doc.meshes[0].primitives.map((pr) => {
    const g = new THREE.BufferGeometry();
    for (const [name, key] of [['position', 'POSITION'], ['normal', 'NORMAL'], ['uv', 'TEXCOORD_0']]) { if (pr.attributes[key] === undefined) continue; const a = accessor(pr.attributes[key]); g.setAttribute(name, at[key] || (at[key] = new THREE.BufferAttribute(a.array, a.size, a.normalized))); }
    g.setIndex(new THREE.BufferAttribute(accessor(pr.indices).array, 1)); return g;
  });
}

// ------------------------------------------------------------------ the rig
const t1 = new V3(), t2 = new V3(), t3 = new V3(), t4 = new V3();
const lean = new V3(), sx = new V3(), fw = new V3(), hxv = new V3(), pole = new V3(), hipsFwd = new V3();
const S_ = new V3(), J_ = new V3(), E_ = new V3(), T_ = new V3(), W_ = new V3(), n_ = new V3(), o_ = new V3();
const cupN = new V3(), cupD = new V3(), cupUp = new V3();
const hDir = new V3(), bN = new V3(), cV = new V3(), d1 = new V3(), aV = new V3(), fDir = new V3();
const qChest = new Quat(), qPelvis = new Quat(), qYaw = new Quat(), qHead = new Quat(), qa = new Quat(), qb = new Quat(), qc = new Quat(), qd = new Quat(), qFoot = new Quat(), qToe = new Quat(), XX = new V3(1, 0, 0), c0v = new V3(), c1v = new V3();
const qU = new Quat(), qF = new Quat(), qH = new Quat(), qN = new Quat(), qI = new Quat();
const eul = new THREE.Euler(), mtx = new M4();
const gC = new Quat(), gI = new Quat(), gP = new Quat(), gW = new Quat(), RAD = Math.PI / 180;
const GAZE = { neck: 0.35, yaw: 45 * RAD, pitch: 25 * RAD, side: 84 * RAD, up: -50 * RAD, down: 45 * RAD };
const HEAD_MAX = 1.35;

function ik(S, T, l1, l2, poleDir, J, E) {                      // as the capsule rig's, so limbs bend the same way
  t1.subVectors(T, S);
  let d = t1.length();
  const maxd = l1 + l2 - 0.004, mind = Math.abs(l1 - l2) + 0.03;
  if (d < 1e-5) { t1.set(0, -1, 0); d = 1; }
  const dc = Math.min(maxd, Math.max(mind, d));
  t1.multiplyScalar(1 / d);
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  t2.copy(poleDir).addScaledVector(t1, -poleDir.dot(t1));
  if (t2.lengthSq() < 1e-6) t2.set(0, 0, 1).addScaledVector(t1, -t1.z);
  t2.normalize();
  J.copy(S).addScaledVector(t1, a).addScaledVector(t2, h);
  E.copy(S).addScaledVector(t1, dc);
  return t2;                                                    // the direction the joint was pushed
}

const el_ = new V3(), wG = new V3(), qG = new Quat();

// where the chest is, for hips at `hip` turned by pel and a chest turned by chest
function chestAt(P, hip, pel, chest, out) {
  const S = P.idx.spine, n = S.length; out.copy(P.hipsOff).applyQuaternion(pel).add(hip); out.y += P.yOff;
  for (let k = 0; k < n; k++) { qa.copy(pel); if (k) qa.slerp(chest, k / n); out.add(t1.subVectors(P.P0[S[k]], P.P0[k ? S[k - 1] : P.idx.hips]).applyQuaternion(qa)); }
  return out;
}

class HumanRig {
  constructor(kit, proto) {
    const P = this.proto = proto;
    const g = this.g = new THREE.Group();
    const body = this.body = new THREE.Group();
    g.add(body);
    const root = P.root.clone(true), tw0 = P.twists || (P.twists = []);
    const list = this.bones = [];
    root.traverse((b) => { if (b !== root) list.push(b); });
    if (tw0.length) { const up = body.updateMatrixWorld; body.updateMatrixWorld = (f) => { this.wring(); up.call(body, f); }; }
    const tw = this.tw = P.twists.map((t) => { const b = new THREE.Bone(); list[t.bone].add(b); return b; });
    this.flow = new THREE.Bone(); body.add(this.flow); this.sway = { x: new V3(), v: new V3(), at: new V3(), ph: Math.random(), br: Math.random(), puff: 0, dt: 0, on: false, full: 0 };            // carries how his clothes trail behind him
    const slots = Array.from({ length: Folds.SLOTS }, () => new THREE.Bone());          // carry how his clothes sit (view/folds.js)
    const skel = new THREE.Skeleton(P.jointIds.map((i) => list[i]).concat(tw, [this.flow], slots), P.inverses.concat([new M4()], slots.map(() => new M4()))), foldAt = P.jointIds.length + tw.length + 1; Folds.wear(this, skel, foldAt);
    // what he is drawn with (wear.js): his numbers, his pictures, and the three meshes that share them
    if (!P.limbs) restLimbs(P); this.kit = kit; this.look44 = newLook(); dressKit(this.look44, kit); this.stock = stockFor(P, kit); this.has = dressMan(this.look44, kit, { skin: kit.skin }, P.head);
    const D = kit.design ? Object.assign({ trim: kit.trim }, kit.design) : { type: 0, color2: kit.trim, trim: kit.trim }; D.crest = crestArt(kit.shirt, kit.trim || '#f0e8d0');
    this.art = { shirt: kitArt('shirt', { color: kit.shirt, design: D }), pants: kitArt('pants', { color: kit.pants || kit.shirt, design: kit.design ? { type: 7, color2: kit.trim, whites: kit.design.type === 0, sponsor: kit.design.type === 0 ? kit.design.sponsor : '' } : null, plain: !kit.design }) };
    this.wears = { look: this.look44, tex: pictures(kit, null, this.art), slot: foldAt };
    this.flesh = bodyFor(P, this.stock, null); this.lod = 0; const M = meshes(skel, this.wears, this.flesh.body(0, this.has)); this.mesh = M.body; this.hair = M.hair; this.caster = M.shadow;
    body.add(root, this.mesh, this.hair, this.caster);
    this.Rw = list.map(() => new Quat()); this.Pw = list.map(() => new V3()); this.stamp = new Int32Array(list.length); this.frame = 0;
    const I = P.idx;
    if (kit.bat) { this.bat = batMesh(kit.trim); body.add(this.bat); }
    this.lod = -1; this.setDetail(0);
    this.cur = newPose(); this.tgt = newPose();
    this.eL = new V3(); this.eR = new V3();
    this.fresh = true; this.phase = Math.random() * 6; this.seed = Math.random() * 10;
    this.blob = null;
    this.gripL = 0; this.gripR = 0; this.faded = false;                                  // how much of a ball there is in each hand
    this.fing = [HANDS.RELAXED.slice(), HANDS.RELAXED.slice()]; this.onBat = [0, 0]; this.tight = true;
  }

  // Share the turn of each arm out along it, whatever has just posed the bones: the game's own arms or a captured clip.
  // His clothes trail behind him and settle again: one spring for the whole of him, and the cloth itself knows how free each
  // point of it is (tools/cook/cook_player.py). He breathes, too, and harder after a run.
  drape() {
    const S = this.sway, dt = Math.min(S.dt, 0.05), h = this.bones[this.proto.idx.hips].position, c = Math.cos(this.g.rotation.y), s = Math.sin(this.g.rotation.y), m = this.body.scale.x * this.g.scale.x < 0 ? -1 : 1; S.dt = 0;
    const x = h.x * m, wx = this.g.position.x + x * c + h.z * s, wy = this.g.position.y + h.y, wz = this.g.position.z - x * s + h.z * c;
    let vx = (wx - S.at.x) / dt, vy = (wy - S.at.y) / dt, vz = (wz - S.at.z) / dt; S.at.set(wx, wy, wz); let sp = Math.hypot(vx, vy, vz); if (!S.on || sp > 14) { vx = vy = vz = sp = 0; S.on = true; }
    S.puff += (Math.min(1, sp / 6) - S.puff) * Math.min(1, dt * (sp > 2 ? 0.35 : 0.06)); S.ph = (S.ph + dt * (0.55 + 0.42 * sp)) % 1; S.br = (S.br + dt * (0.25 + 0.55 * S.puff)) % 1;
    const gust = 0.5 + 0.5 * Math.sin(S.ph * 6.283 + wx * 0.2), ax = vx - 0.9 * gust, az = vz - 0.5 * gust, k = 0.0072, tx = -(ax * c - az * s) * m * k, tz = -(ax * s + az * c) * k, ty = -vy * k * 0.8;
    for (let i = 0; i < 2; i++) { const d = dt / 2; S.v.x += ((tx - S.x.x) * 190 - S.v.x * 15) * d; S.v.y += ((ty - S.x.y) * 190 - S.v.y * 15) * d; S.v.z += ((tz - S.x.z) * 190 - S.v.z * 15) * d; S.x.addScaledVector(S.v, d); }
    const L = S.x.length(); if (L > 0.06) S.x.multiplyScalar(0.06 / L); if (!(L < 9)) { S.x.set(0, 0, 0); S.v.set(0, 0, 0); }
    this.flow.position.copy(S.x); S.full = (0.5 - 0.5 * Math.cos(S.br * 6.283)) * (0.45 + 0.55 * S.puff); this.flow.scale.set(1 + S.ph, 1 + S.full, 1);
  }
  wring() {
    if (this.sway.dt > 0) this.drape();
    const P = this.proto, B = this.bones, T = P.twists; if (!T.length) return;
    for (let s = 0; s < 2; s++) {
      const A = s === 0 ? P.idx.L : P.idx.R;
      const turn = (q, ax) => { let a = 2 * Math.atan2(q.x * ax.x + q.y * ax.y + q.z * ax.z, q.w); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; return a; };
      t1.copy(A.axU).applyQuaternion(B[A.uarm].quaternion); qa.setFromUnitVectors(A.refU, t1).multiply(A.toRef).invert().multiply(B[A.uarm].quaternion);
      const u = turn(qa, A.axU), f = turn(qa.copy(A.rF).multiply(B[A.farm].quaternion), A.axF), h = turn(qa.copy(B[A.hand].quaternion).multiply(A.rH), A.axF);
      // past a certain point (an arm that has gone right round, as a bowler's does) stop helping, so there is never a jump
      const ease = (a) => { const b = Math.abs(a); return b < 1.8 ? a : a / b * 1.8 * (Math.PI - b) / (Math.PI - 1.8); }, eu = ease(u), ef = ease(f), eh = ease(h);
      if (this.wrung) { const m = this.wrung; m[s * 3] = u; m[s * 3 + 1] = f; m[s * 3 + 2] = h; }
      for (let k = s * 5, e = k + 5; k < e; k++) { const t = T[k]; if (t.bone === A.uarm) this.tw[k].quaternion.setFromAxisAngle(A.axU, -eu * (1 - t.k)); else this.tw[k].quaternion.setFromAxisAngle(A.axF, -ef * (1 - t.k) + eh * t.k); }
    }
  }

  place(x, z, yaw) { this.g.position.x = x; this.g.position.z = z; this.g.rotation.y = yaw; }
  // Who this figure is: skin tone, sleeves, build and the name and number on his back.
  // Draw this player see-through (used when he stands between the camera and the action).
  setFade(on) {
    on = !!on;
    if (on === this.faded) return;
    this.faded = on;
    this.mesh.material = on ? Skins.bodyGhost : Skins.body; this.hair.material = on ? Skins.hairGhost : Skins.hair;
    if (this.bat) for (const m of this.bat.children) if (m.userData.trim) m.material = batMat(m.userData.trim, on);
  }
  setLook(lk) {
    this.look = lk; this.has = dressMan(this.look44, this.kit, lk, this.proto.head); Object.assign(this.wears.tex, pictures(this.kit, lk, this.art));
    this.setBuild(lk.h || 1, lk.w || 1);
    this.setShape(lk.shape);
  }
  // height and width of this player relative to the model (1 = as modelled)
  setBuild(height, width) { this.body.scale.set(width, height, width); }
  // build and face: { heavy: 0.4, noseWide: 0.7, ... } (shape keys by name, 0..1 or a little over)
  setShape(shape) {
    this.shape = shape; if (this.expr) this.express(null);
    this.flesh = bodyFor(this.proto, this.stock, shape); this.lod = -1; this.setDetail(0);
  }
  // how finely he is drawn: 0 close to, 1 across the pitch, 2 in the deep
  setDetail(l) {
    l = Math.min(l, this.stock.levels - 1); if (l === this.lod) return; this.lod = l; const B = this.flesh, H = this.has;
    this.mesh.geometry = B.body(l, H); this.caster.geometry = B.body(Math.min(this.stock.levels - 1, l + 1), H); this.look44[8].x = l < 2 ? 1 : 0;       // (a shadow needs no more than the next version down)
    this.hair.visible = l < 2 && (H.hair || H.beard); if (this.hair.visible) this.hair.geometry = B.fur(l, H);
    if (this.bat) for (const m of this.bat.children) if (m.userData.lods) m.geometry = m.userData.lods[Math.min(l, m.userData.lods.length - 1)];
  }
  // the face: { blink, smile, shout, squint, frown, brow, sad } 0..1 (tools/cook/expressions.py). Only worked out for someone the camera is close to.
  express(e) {
    const B = this.flesh, M = this.proto.morphs; if (!B || !M) return;
    const key = e ? FACE.map((k) => Math.round((e[k] || 0) * 20)).join() : '';
    if (key === B.face || (!key && !B.face)) return;
    const a = B.pos.array, at = B.at; let lo = 1e9, hi = 0;
    for (const k of FACE) { const m = M[k]; if (!m) continue; for (let q = 0; q < m.idx.length; q++) { const o = at[m.idx[q]] * 3; if (o < 0) continue; a[o] = B.base[o]; a[o + 1] = B.base[o + 1]; a[o + 2] = B.base[o + 2]; if (o < lo) lo = o; if (o > hi) hi = o; } }
    if (e) for (const k of FACE) { const m = M[k], w = e[k]; if (!m || !w) continue; const s = m.scale * w; for (let q = 0; q < m.idx.length; q++) { const o = at[m.idx[q]] * 3; if (o < 0) continue; a[o] += m.d[q * 3] * s; a[o + 1] += m.d[q * 3 + 1] * s; a[o + 2] += m.d[q * 3 + 2] * s; } }
    if (B.jaw) { const q = B.jaw, w = (e && e.shout) || 0; for (let i = q.from; i < q.to; i += 3) { a[i + 1] = B.base[i + 1] + q.d[1] * w; a[i + 2] = B.base[i + 2] + q.d[2] * w; } lo = Math.min(lo, q.from); hi = Math.max(hi, q.to - 3); }
    B.face = key; this.expr = e;
    if (hi > lo) { B.pos.clearUpdateRanges(); B.pos.addUpdateRange(lo, hi + 3 - lo); B.pos.needsUpdate = true; }
  }
  // Head and eyes. Look at a point (body space), over whatever pose or clip he is in: the neck takes 35% of the turn from
  // the chest and the head the rest. Call after the pose. With no point he just holds his head up. w: how completely, k: how
  // quickly the head comes round (per second). It is steered in the frame of the ground and not of the chest, so when the
  // shoulders turn under it, as they do in a stroke, the head stays where it was.
  // How far: no more than 45 degrees round and 25 up or down from where the pose has his head (a batsman stands side on and
  // the pose has already turned it to the bowler), and never past what a neck will do from the chest.
  gaze(at, w, dt, k) {
    const I = this.proto.idx, P = this.proto, H = I.head, N = I.neck.length ? I.neck[I.neck.length - 1] : -1, g = this.gz || (this.gz = { q: new Quat(), on: false, w: 0, to: 1 });
    g.w = this.cut || !g.on ? w : g.w + (w - g.w) * (1 - Math.exp(-dt * 9)); w = g.w > 0.995 ? 1 : g.w; if (w < 0.004) { g.on = false; return; }           // taken up and let go of gently
    this.refresh(); this.ensure(I.chest); this.ensure(H);
    gC.copy(this.Rw[I.chest]).multiply(qI.copy(P.R0[I.chest]).invert());                      // the chest's turn from rest: the frame the neck works in
    gP.copy(this.Rw[H]).multiply(qI.copy(P.R0[H]).invert());                                  // the head's, as posed
    gI.copy(gC).invert(); eul.setFromQuaternion(qa.copy(gI).multiply(gP), 'YXZ'); const near = (now, was) => (this.cut || !g.on || was === undefined ? now : was + clamp((now - was) * (1 - Math.exp(-dt * 10)), -12 * dt, 12 * dt));
    const y0 = g.y0 = near(clamp(eul.y, -GAZE.side, GAZE.side), g.y0), p0 = g.p0 = near(clamp(eul.x, GAZE.up, GAZE.down), g.p0);
    if (at) t1.set(at.x - this.Pw[H].x, at.y - this.Pw[H].y - 0.09, at.z - this.Pw[H].z); else { t1.set(0, 0, 1).applyQuaternion(gC); t1.y = -0.03; }
    t1.normalize().applyQuaternion(gI);
    const L = GAZE, held = (yaw, pit) => { eul.set(clamp(clamp(pit, p0 - L.pitch, p0 + L.pitch), L.up, L.down), clamp(clamp(yaw, y0 - L.yaw, y0 + L.yaw), -L.side, L.side), 0, 'YXZ'); return qc.setFromEuler(eul).premultiply(gC); };
    let yaw = Math.atan2(t1.x, t1.z); if (Math.abs(yaw) > 2.5 && g.on && yaw * g.to < 0) yaw = -yaw; else g.to = yaw < 0 ? -1 : 1;                     // right behind him: over the same shoulder as before
    held(yaw, -Math.asin(clamp(t1.y, -1, 1)));
    // round towards it, by the shortest way
    qd.setFromAxisAngle(UP, this.g.rotation.y * (this.g.scale.x < 0 ? -1 : 1)); gW.copy(qd).multiply(qc);
    if (this.cut || !g.on) g.q.copy(gW); else if (dt > 0) { const an = g.q.angleTo(gW); if (an > 1e-4) g.q.slerp(gW, Math.min(1 - Math.exp(-dt * (k || 9)), 12 * dt / an)); } g.on = true;     // and no faster than a head can go
    // where that leaves the head on a chest that has moved meanwhile
    eul.setFromQuaternion(qa.copy(gI).multiply(qd.invert()).multiply(g.q), 'YXZ'); held(eul.y, eul.x); g.q.copy(qd.invert()).multiply(qc);                        // (when the shoulders turn further than a neck can hold out against, the head goes with them)
    gP.slerp(qc, w);
    if (N >= 0 && N !== I.chest) { gW.copy(this.Rw[N]).multiply(qI.copy(P.R0[N]).invert()); qd.copy(gC).slerp(gP, L.neck); this.drive(N, gW.slerp(qd, w)); }
    this.drive(H, gP);
  }

  // The captured body under a stroke: qPelvis, qChest and the hips take the differences bodies.js has worked out, his legs reach the ground
  // whatever they do, and the bat goes with his chest as far as it is not wanted anywhere in particular (und.ride). Gives the pose so changed
  bodyUnder(p, U) {
    const P = this.proto, I = P.idx, o = this.underP || (this.underP = newPose()); copyPose(o, p); chestAt(P, p.hip, qPelvis, qChest, c0v);
    qChest.premultiply(U.dC); qPelvis.premultiply(U.dP); o.hip.add(U.hip); o.heelL = Math.max(p.heelL, U.heel[0]); o.heelR = Math.max(p.heelR, U.heel[1]);
    for (let s = 1; s >= 0; s--) { const A = s === 0 ? I.L : I.R; t3.subVectors(P.P0[A.thigh], P.P0[I.hips]).add(P.hipsOff).applyQuaternion(qPelvis).add(o.hip); Poses.drag(t3, s === 0 ? o.footL : o.footR, s === 0 ? o.heelL : o.heelR); }      // his hips have moved: a boot that is out of reach comes after them
    chestAt(P, o.hip, qPelvis, qChest, c1v); if (U.ride > 0.001) {
      qd.identity().slerp(U.dC, U.ride); for (const v of [o.batG, o.handL, o.handR]) { t4.copy(v).sub(c0v).applyQuaternion(U.dC).add(c1v); v.lerp(t4, U.ride); } o.batB.applyQuaternion(qd); o.batN.applyQuaternion(qd); o.elbL.applyQuaternion(qd); o.elbR.applyQuaternion(qd);
    }
    return o;
  }

  step(dt, k) {
    this.sway.dt += dt; this.dt = dt; this.cut = this.fresh; this.fr = clamp(dt * 60, 0.25, 2.5);              // how much of a sixtieth of a second this is
    Clips.before(this, this.alone ? null : this.want, dt);
    followPose(this, dt, k);
    // however quickly what he is to look at changes, a head takes its time to come round
    { const c = this.cur, l = 12 * dt; if (!this.cut && this.hd) { c.headYaw = this.hd[0] + clamp(c.headYaw - this.hd[0], -l, l); c.headPitch = this.hd[1] + clamp(c.headPitch - this.hd[1], -l, l); } this.hd = [c.headYaw, c.headPitch]; }
    // (atBall: how nearly bat is meeting ball this instant. Then it is where the ball is, whatever his arms think of it)
    if (this.bat && this.cur.batOn > 0.5) Arms.clear(this.cur, 1 - (this.atBall || 0));
    if (this.bat) Bodies.step(this, dt);
    this.apply(this.cur);
  }

  // His wrists, whatever has just posed him: the game's own arms, a captured clip, two hands brought to a ball. The turn of each hand is
  // shared with its forearm, and what no wrist can do is taken back (wrist, in arms.js). Where the wrist is does not change by it.
  tendons() {
    const P = this.proto, B = this.bones; this.tight = true;
    for (let s = 0; s < 2; s++) {
      const A = s === 0 ? P.idx.L : P.idx.R; if (!A.axF) continue; this.ensure(A.hand);
      // the forearm as it would be if it had not been turned over at all, and the hand's turn on that
      const f = Arms.turnOf(qa.copy(A.rF).multiply(B[A.farm].quaternion), A.axF.x, A.axF.y, A.axF.z);
      qF.copy(this.Rw[A.farm]).multiply(qb.setFromAxisAngle(A.axF, -f)); qH.copy(qF).multiply(qI.copy(P.R0[A.farm]).invert());
      qc.copy(qH).invert().multiply(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert());
      // how it was in the last picture. (It is gone through more than once a frame: the game's own pose first, then the capture over it, then the ball)
      const m = (this.lay || (this.lay = [0, 1].map(() => ({ n: -9, on: false, now: new Float32Array(5), was: new Float32Array(5) }))))[s], bat = this.onBat[s];
      if (m.n !== this.posed) { m.on = m.n === this.posed - 1 && !this.cut; m.was.set(m.now); m.n = this.posed; }
      const w = Arms.wrist(qc, A.uF, A.eF, s, m.on ? m.was[0] : undefined, bat, smooth((this.fing[s][6] - 0.8) / 0.4) * (1 - bat));
      if (this.wrists) { const m = this.wrists[s]; m.T = w.T; m.fore = w.fore; m.hand = w.hand; m.flex = w.flex; m.dev = w.dev; m.asked = Object.assign(m.asked || {}, w.asked); m.bat = this.onBat[s]; }
      // and nothing turns over all at once, unless he is letting go of a ball: over by 9 degrees a frame and 9 more for the forearm, folded and leaned by 16; twice and three times that with a bat to swing
      if (m.on && !(this.clipW > 0)) { const over = (0.16 + 0.40 * bat) * this.fr, bend = (0.28 + 0.28 * bat) * this.fr, to = (x, i, most) => m.was[i] + clamp(x - m.was[i], -most, most); w.fore = to(w.fore, 1, over); w.hand = to(w.hand, 2, over); w.flex = to(w.flex, 3, bend); w.dev = to(w.dev, 4, bend); Arms.lay(w, A.uF, A.eF, s); }
      m.now[0] = w.T; m.now[1] = w.fore; m.now[2] = w.hand; m.now[3] = w.flex; m.now[4] = w.dev;
      this.Rw[A.farm].copy(qF).multiply(qb.setFromAxisAngle(A.axF, w.fore)); B[A.farm].quaternion.copy(this.Rw[P.parent[A.farm]]).invert().multiply(this.Rw[A.farm]);
      qH.multiply(qb.setFromAxisAngle(A.uF, w.fore)).multiply(w.q); this.Rw[A.hand].copy(qH).multiply(P.R0[A.hand]); B[A.hand].quaternion.copy(this.Rw[A.farm]).invert().multiply(this.Rw[A.hand]);
      for (const c of A.fingers) for (const b of c) this.stamp[b] = 0;
    }
  }

  // world (body-space) orientation and position of a bone that just follows its parent
  ensure(i) {
    if (this.stamp[i] === this.frame) return;
    const P = this.proto, p = P.parent[i];
    if (p < 0) { this.Rw[i].copy(this.bones[i].quaternion); this.Pw[i].copy(this.bones[i].position); }
    else {
      this.ensure(p);
      this.Rw[i].multiplyQuaternions(this.Rw[p], this.bones[i].quaternion);
      this.Pw[i].copy(P.localP[i]).applyQuaternion(this.Rw[p]).add(this.Pw[p]);
    }
    this.stamp[i] = this.frame;
  }
  // turn bone i by `delta` (a rotation in body space) away from its rest orientation
  drive(i, delta) {
    const P = this.proto, p = P.parent[i];
    this.Rw[i].multiplyQuaternions(delta, P.R0[i]);
    if (p < 0) { this.bones[i].quaternion.copy(this.Rw[i]); }
    else {
      this.ensure(p);
      this.bones[i].quaternion.copy(this.Rw[p]).invert().multiply(this.Rw[i]);
      this.Pw[i].copy(P.localP[i]).applyQuaternion(this.Rw[p]).add(this.Pw[p]);
    }
    this.stamp[i] = this.frame;
  }
  jointPos(i, out) {                                            // where bone i sits, given its parent's current pose
    const P = this.proto, p = P.parent[i];
    this.ensure(p);
    return out.copy(P.localP[i]).applyQuaternion(this.Rw[p]).add(this.Pw[p]);
  }

  apply(p) {
    const P = this.proto, I = P.idx, B = this.bones;
    this.frame++; this.held = false; this.posed = (this.posed || 0) + 1;
    Bodies.trunk(p, qPelvis, qChest);
    qYaw.setFromAxisAngle(UP, p.hipTwist);
    hxv.set(Math.cos(p.hipTwist), 0, -Math.sin(p.hipTwist));
    const under = this.und && this.und.on ? this.und : null; if (under) p = this.bodyUnder(p, under);           // a batsman: the captured body goes in under the stroke (bodies.js)
    sx.set(1, 0, 0).applyQuaternion(qChest); lean.set(0, 1, 0).applyQuaternion(qChest); fw.set(0, 0, 1).applyQuaternion(qChest);

    // hips: the pose's hip point is the middle of the two hip joints
    const hi = I.hips;
    this.Rw[hi].multiplyQuaternions(qPelvis, P.R0[hi]);
    this.Pw[hi].copy(P.hipsOff).applyQuaternion(qPelvis).add(p.hip); this.Pw[hi].y += P.yOff;
    B[hi].position.copy(this.Pw[hi]); B[hi].quaternion.copy(this.Rw[hi]);
    this.stamp[hi] = this.frame;
    for (let b = P.parent[hi]; b >= 0; b = P.parent[b]) this.stamp[b] = this.frame;   // anything above the hips stays at rest

    // spine, neck and head (the head keeps its own heading, like the capsule rig's)
    const ns = I.spine.length;
    for (let k = 0; k < ns; k++) { qa.copy(qPelvis).slerp(qChest, (k + 1) / ns); this.drive(I.spine[k], qa); }
    eul.set(p.headPitch, p.headYaw, 0, 'YXZ'); qHead.setFromEuler(eul);
    const ang = qChest.angleTo(qHead);
    if (ang > HEAD_MAX) { qa.copy(qChest).slerp(qHead, HEAD_MAX / ang); qHead.copy(qa); }
    const nn = I.neck.length;
    for (let k = 0; k < nn; k++) { qa.copy(qChest).slerp(qHead, (k + 1) / (nn + 1)); this.drive(I.neck[k], qa); }
    this.drive(I.head, qHead);

    // is each hand on the bat handle?
    const batOn = this.bat && p.batOn > 0.5;
    if (batOn) {
      hDir.copy(p.batB).normalize();
      bN.copy(p.batN).addScaledVector(hDir, -p.batN.dot(hDir));
      if (bN.lengthSq() < 1e-6) bN.set(1, 0, 0).addScaledVector(hDir, -hDir.x);
      bN.normalize();
      cV.crossVectors(bN, hDir);
    }

    // two hands brought together make a cup that faces the ball: fingers up for a high one, down for a low one
    const together = batOn ? 0 : smooth((0.27 - p.handL.distanceTo(p.handR)) / 0.1) * 0.85;
    let front = 0; if (together > 0) {
      this.ensure(I.chest);
      cupN.addVectors(p.handL, p.handR).multiplyScalar(0.5);
      const high = smooth((cupN.y - this.Pw[I.chest].y + 0.10) / 0.24);
      cupN.sub(this.Pw[I.chest]); front = smooth((cupN.dot(fw) + 0.04) / 0.12);                       // (but not behind his back)
      cupN.normalize().multiplyScalar(0.6).addScaledVector(fw, 0.8); cupN.addScaledVector(UP, 0.9 * (1 - high) * smooth(-cupN.y / 0.8)); cupN.normalize();             // (down by his boots the palms look up at it too)
      cupUp.copy(lean).multiplyScalar(2 * high - 1);
    }

    for (let s = 0; s < 2; s++) {
      const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1, hand = s === 0 ? p.handL : p.handR;
      // collarbone: lift and reach with the arm
      if (A.clav >= 0) {
        qa.multiplyQuaternions(qChest, P.R0[A.clav]);
        this.jointPos(A.clav, t3);
        S_.copy(P.localP[A.uarm]).applyQuaternion(qa).add(t3);
        t4.subVectors(hand, S_); const dl = t4.length() || 1;
        const up = t4.dot(lean) / dl, fo = t4.dot(fw) / dl;
        qb.setFromAxisAngle(fw, sg * 0.42 * clamp(up + 0.15, 0, 1));
        qc.setFromAxisAngle(lean, -sg * 0.22 * clamp(fo, -0.4, 1));
        qa.copy(qb).multiply(qc).multiply(qChest);
        this.drive(A.clav, qa);
      }
      this.jointPos(A.uarm, S_);
      // the elbow hangs down and behind, unless the arm is reaching across the chest: then it has to come round in front of it
      t4.subVectors(hand, S_); const over = smooth(clamp((-0.02 - t4.dot(sx) * sg) / 0.24, 0, 1));
      pole.copy(sx).multiplyScalar(0.45 * sg * (1 - 0.6 * over)).addScaledVector(lean, -1 + 0.35 * over).addScaledVector(fw, -0.55 + 1.45 * over);
      if (!batOn) { const h = s === 0 ? p.elbL : p.elbR, l = Math.min(1, h.length()); if (l > 0.02) pole.normalize().multiplyScalar(1 - l).addScaledVector(h, l / h.length()); }          // (unless he has been told where to put it)
      // first pass: reach for the target itself to learn where the forearm points
      ik(S_, hand, A.l1, A.l2, pole, J_, E_);
      fDir.subVectors(E_, J_).normalize();
      // how much of the bat this hand has: all of it, none, or on its way on or off
      let grip = 0;
      if (batOn) {
        t4.subVectors(hand, p.batG); const along = t4.dot(hDir);
        t4.addScaledVector(hDir, -along);
        grip = (1 - smooth((t4.length() - 0.015) / 0.26)) * (Math.abs(along) < 0.3 ? 1 : 0);
      }
      o_.copy(fDir);
      // the fingers go on the way the forearm is going as far as they can, and up or down where it points straight at the ball
      let cup = together * front; if (cup > 0) { cupD.copy(fDir).addScaledVector(cupUp, 0.45); cupD.addScaledVector(cupN, -cupD.dot(cupN)); const l = cupD.length(); cup *= smooth(l / 0.35); cupD.multiplyScalar(1 / (l || 1)); o_.lerp(cupD, cup).normalize(); }
      W_.copy(hand).addScaledVector(o_, -A.palmLen * 0.78);
      if (grip > 0) {
        // hands on a handle: wrists, forearm and elbow all follow from it (arms.js)
        const M = Arms, m = (this.hold || (this.hold = [{ e: new V3(), f: 0, on: -9 }, { e: new V3(), f: 0, on: -9 }]))[s], hint = s === 0 ? p.elbL : p.elbR, told = hint.lengthSq() > 0.04, known = !this.fresh && m.on === this.posed - 1;
        if (s === 0 || !this.held) { if (under) { this.ensure(I.head); M.bodyOf(qChest, this.Pw[I.chest], this.Pw[I.head]); } else M.body(p); this.held = true; }
        const ph = s === 0 ? p.phL : p.phR, len = Math.min(1, hint.length()), alone = Math.max(0, (s === 0 ? p.handR : p.handL).distanceTo(p.batG) - 0.14) > 0.03;
        // follow the stroke's own idea of where the elbow goes as it takes hold, from wherever the elbow is now
        if (told) { el_.copy(hint).multiplyScalar(1 / hint.length()); if (known && len < 1) el_.multiplyScalar(len).addScaledVector(m.e, 1 - len).normalize(); } else if (known) el_.copy(m.e);
        // (on its own it lay any way round the handle that suited it: once the other hand is there too it goes back to where it belongs, and does not just stay as it was)
        let lost = known && !told && !alone && Math.abs(m.f - M.LIE[s]) > 0.46;
        // (nor does it stay in some corner it got into on the way, if there is a much easier way to hold it: he looks for one every now and then)
        if (known && !told && !alone && !lost) { if (m.free > 0) { m.free--; lost = true; } else if ((this.posed + 4 * s) % 8 === 0) { M.aim(s, hand, hDir, bN, S_, M.C, null, 0, 0, 0, false); const q = M.cost(M.psiOf(m.e), m.f); if (M.solve(0, 0, false, 4) < q - 0.6) { m.free = 10; lost = true; } } }
        const near = told || known && !lost, f0 = told ? (known ? m.f + (ph - m.f) * len : ph) : lost ? M.LIE[s] : m.f;
        M.aim(s, hand, hDir, bN, S_, M.C, near ? el_ : null, told ? 1.2 + 2.6 * len : 1.4, f0, near ? 2.0 : 0, alone && !told);
        if (near) M.solve(M.psiOf(el_), f0, true, told ? 3 : 5); else M.solve(0, 0, false, 6);
        M.cost(M.out.psi, M.out.phi, true); const o = M.out;
        // an elbow does not jump: at most so far round in one frame
        if (known) { const c = clamp(o.e.dot(m.e), -1, 1), an = Math.acos(c), fr = this.fr, df = clamp(o.phi - m.f, -0.16 * fr, 0.16 * fr), MAX = 0.42 * fr; if (an > MAX || Math.abs(o.phi - m.f) > 0.16 * fr) { if (an > MAX) { t4.copy(o.e).addScaledVector(m.e, -c); if (t4.lengthSq() < 1e-4) t4.crossVectors(m.e, UP); t4.normalize(); el_.copy(m.e).multiplyScalar(Math.cos(MAX)).addScaledVector(t4, Math.sin(MAX)); } else el_.copy(o.e); M.cost(M.psiOf(el_), m.f + df, true); } }
        m.e.copy(o.e); m.f = o.phi; m.on = this.posed; (this.strain || (this.strain = []))[s] = { dev: o.dev, flex: o.flex, pro: o.pro, phi: o.phi, slip: o.slip, gam: o.gam, rot: o.rot, q: o.q };
        basisQuat(o.a, o.d, qG).multiply(qI.copy(A.H0).invert());          // the hand's turn from rest
        if (grip < 1) { pole.normalize().lerp(o.e, grip); W_.lerp(o.W, grip); } else { pole.copy(o.e); W_.copy(o.W); }
      }
      n_.copy(ik(S_, W_, A.l1, A.l2, pole, J_, E_));
      if (!batOn) {
        // an elbow does not whip round in one frame, however suddenly he has changed his mind about where it goes (his hand is where it was to be all the same)
        const m = (this.elbow || (this.elbow = [{ d: new V3(), n: -9 }, { d: new V3(), n: -9 }]))[s], c = clamp(m.d.dot(n_), -1, 1), an = Math.acos(c), most = 0.4 * this.fr;
        if (!this.cut && m.n === this.posed - 1 && an > most) { t4.copy(n_).addScaledVector(m.d, -c); if (t4.lengthSq() < 1e-4) t4.crossVectors(m.d, UP); t4.normalize(); el_.copy(m.d).multiplyScalar(Math.cos(most)).addScaledVector(t4, Math.sin(most)); n_.copy(ik(S_, W_, A.l1, A.l2, el_, J_, E_)); }
        m.d.copy(n_); m.n = this.posed;
      }
      if (batOn && this.hold) {
        // the same limit as he takes a hand off the bat or puts it back
        const m = this.hold[s], was = m.pd || (m.pd = new V3()), c = clamp(was.dot(n_), -1, 1), an = Math.acos(c); if (!this.fresh && m.pn === this.posed - 1 && an > 0.45 * this.fr) { t4.copy(n_).addScaledVector(was, -c); if (t4.lengthSq() < 1e-4) t4.crossVectors(was, UP); t4.normalize(); el_.copy(was).multiplyScalar(Math.cos(0.45 * this.fr)).addScaledVector(t4, Math.sin(0.45 * this.fr)); n_.copy(ik(S_, W_, A.l1, A.l2, el_, J_, E_)); }
        was.copy(n_); m.pn = this.posed;
      }
      limbFrame(S_, J_, E_, n_, S_, J_, qU).multiply(qI.copy(A.F0u).invert());
      limbFrame(S_, J_, E_, n_, J_, E_, qF).multiply(qI.copy(A.F0f).invert());
      qH.copy(qF);
      if (cup > 0) {
        if (sg > 0) aV.crossVectors(cupN, cupD); else aV.crossVectors(cupD, cupN);
        basisQuat(aV, cupD, qa).multiply(qI.copy(A.H0).invert());
        qH.slerp(qa, cup);
      }
      if (grip > 0) qH.slerp(qG, grip);
      // the way he is showing his palm, as near as his arm lets him: fingers on along the forearm, and turned over until it faces there
      const show = s === 0 ? p.palmL : p.palmR, much = Math.min(1, show.length()) * (1 - grip);
      if (much > 0.02) { t4.subVectors(E_, J_).normalize(); aV.copy(show).addScaledVector(t4, -show.dot(t4)); if (aV.lengthSq() > 1e-4) { aV.normalize(); el_.crossVectors(aV, t4).multiplyScalar(sg); qH.slerp(basisQuat(el_, t4, qa).multiply(qI.copy(A.H0).invert()), much); } }
      qd.copy(qF);
      this.drive(A.uarm, qU); this.drive(A.farm, qd); this.drive(A.hand, qH);
      this.onBat[s] = grip;
      // fingers: from what they were doing to what they are asked for, in about a tenth of a second
      const N = this.fing[s], want = HANDS[s === 0 ? p.hL : p.hR] || HANDS.RELAXED, ball = s === 0 ? this.gripL : this.gripR, k = this.cut || !this.dt ? 1 : 1 - Math.exp(-this.dt * 18);
      for (let i = 0; i < N.length; i++) N[i] += ((want[i] + (HANDS.BALL[i] - want[i]) * ball) - N[i]) * k;
      const at = (i) => N[i] + (HANDS.BAT[i] - N[i]) * grip;
      for (let f = 0; f < A.fingers.length; f++) {
        const chain = A.fingers[f];
        for (let j = 0; j < chain.length; j++) {
          const q = B[chain[j]].quaternion.copy(P.localQ[chain[j]]);
          if (j === 0) { const v = A.splay[f]; if (v) q.multiply(qa.setFromAxisAngle(v.ax, -v.an * (1 - at(16)))); else if (f === 0 && A.thumbIn) q.multiply(qa.setFromAxisAngle(A.thumbIn, at(15))); }
          q.multiply(qa.setFromAxisAngle(A.hinge[f][j], at(f * 3 + j))); this.stamp[chain[j]] = 0;
        }
      }
    }
    this.tendons();
    for (let s = 0; s < 2; s++) { const A = s === 0 ? I.L : I.R; (s === 0 ? this.eL : this.eR).copy(A.o0).applyQuaternion(qa.copy(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert())).add(this.Pw[A.hand]).multiply(this.body.scale); }

    // legs: knees point the way the hips face
    hipsFwd.set(-hxv.z, 0, hxv.x);
    for (let s = 0; s < 2; s++) {
      const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1, foot = s === 0 ? p.footL : p.footR;
      this.jointPos(A.thigh, S_);
      T_.copy(foot); T_.y += P.yOff;
      const toe = s === 0 ? p.toeL : p.toeR, heel = s === 0 ? p.heelL : p.heelR;
      if (heel > 0.004 && A.toe >= 0) {                                    // up on the ball of that foot: it stays where it is, and the ankle goes up and over it
        qc.copy(qYaw); if (toe) qc.premultiply(qd.setFromAxisAngle(UP, toe)); t3.subVectors(P.P0[A.toe], P.P0[A.foot]); T_.add(t4.copy(t3).applyQuaternion(qc)); qFoot.copy(qc).multiply(qd.setFromAxisAngle(XX, heel)); T_.sub(t3.applyQuaternion(qFoot)); qToe.copy(qc);
      }
      pole.copy(hipsFwd).addScaledVector(hxv, 0.18 * sg).addScaledVector(UP, 0.25);
      if (toe) pole.applyAxisAngle(UP, toe * 0.7);                       // the knee goes where the foot points
      const pd = ik(S_, T_, A.t1, A.t2, pole, J_, E_);
      n_.copy(pd);
      limbFrame(S_, J_, E_, n_, S_, J_, qU).multiply(qI.copy(A.F0t).invert());
      limbFrame(S_, J_, E_, n_, J_, E_, qF).multiply(qI.copy(A.F0s).invert());
      this.drive(A.thigh, qU); this.drive(A.shin, qF);
      // foot: flat when planted, hanging from the shin with the toes down when it is in the air
      const liftF = smooth((foot.y - 0.075) / 0.14);
      t4.crossVectors(n_, t1.subVectors(E_, S_).normalize()).normalize();   // the knee's hinge
      qa.setFromAxisAngle(t4, 0.45); qb.copy(qa).multiply(qF);
      qc.copy(qYaw); if (toe) qc.premultiply(qd.setFromAxisAngle(UP, toe)); qc.slerp(qb, liftF);
      if (heel > 0.004 && A.toe >= 0) { this.drive(A.foot, qFoot); this.drive(A.toe, qToe); } else { this.drive(A.foot, qc); if (A.toe >= 0) this.drive(A.toe, qc); }
    }

    if (this.bat) {
      this.bat.visible = p.batOn > 0.5;
      if (this.bat.visible) {
        t1.copy(p.batB).normalize();
        t2.copy(p.batN).addScaledVector(t1, -p.batN.dot(t1));
        if (t2.lengthSq() < 1e-6) t2.set(1, 0, 0).addScaledVector(t1, -t1.x);
        t2.normalize();
        t3.crossVectors(t1, t2);
        this.bat.quaternion.setFromRotationMatrix(mtx.makeBasis(t3, t1, t2));
        this.bat.position.copy(p.batG);
        // remember how the bat sits in the nearer hand, so it can go with that hand if a captured clip moves the arms
        const hl = I.L.hand, hr = I.R.hand;
        this.ensure(hl); this.ensure(hr);
        const h = this.Pw[hl].distanceToSquared(p.batG) < this.Pw[hr].distanceToSquared(p.batG) ? hl : hr;
        this.batHand = h;
        qa.copy(this.Rw[h]).invert();
        (this.batRelQ || (this.batRelQ = new Quat())).copy(qa).multiply(this.bat.quaternion);
        (this.batRelP || (this.batRelP = new V3())).copy(p.batG).sub(this.Pw[h]).applyQuaternion(qa);
      }
    }
    this.body.rotation.set(p.tiltX, 0, p.tiltZ);
    this.g.position.y = p.lift;
  }

  // A captured stroke has posed him: bring both hands, and the bat in them, on to `bat` ({ G, B, N }, body space) by blendWeight
  // (see arms.js). Nothing from the shoulders down to his boots is touched, and at 0 nothing at all.
  // only: how much of that each hand is to have (left, right), when one of them is on its way off or on. how: for each arm what arms.js, hold, may be told
  gripBat(bat, blendWeight, only, how) {
    const w = blendWeight === undefined ? 1 : blendWeight; if (w <= 0 || !this.bat) return; const I = this.proto.idx, P = this.proto, M = Arms;
    this.refresh(); const H = this.hy || (this.hy = { cap: { S: new V3(), J: new V3(), W: new V3(), H: new Quat() }, res: { W: new V3(), e: new V3(), H: new Quat() }, b: { G: new V3(), B: new V3(), N: new V3() } }), b = H.b, cap = H.cap, res = H.res;
    this.ensure(I.head); M.bodyOf(qa.copy(this.Rw[I.chest]).multiply(qI.copy(P.R0[I.chest]).invert()), this.Pw[I.chest], this.Pw[I.head]);
    // the bat, on its way from the captured hands to the ball
    t1.copy(bat.B).normalize(); t2.copy(bat.N).addScaledVector(t1, -bat.N.dot(t1)).normalize(); t3.crossVectors(t1, t2); qb.setFromRotationMatrix(mtx.makeBasis(t3, t1, t2));
    this.bat.quaternion.slerp(qb, w); this.bat.position.lerp(bat.G, w); b.G.copy(this.bat.position); b.B.set(0, 1, 0).applyQuaternion(this.bat.quaternion); b.N.set(0, 0, 1).applyQuaternion(this.bat.quaternion);
    for (let s = 0; s < 2; s++) {
      const h = only ? w * only[s] : w, A = s === 0 ? I.L : I.R; if (h <= 0) continue; this.ensure(A.hand); cap.S.copy(this.Pw[A.uarm]); cap.J.copy(this.Pw[A.farm]); cap.W.copy(this.Pw[A.hand]); cap.H.copy(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert());
      M.hold(s, b, cap, (a, d, q) => basisQuat(a, d, q).multiply(qI.copy(A.H0).invert()), res, h, how && how[s]); (this.lie || (this.lie = [0, 0]))[s] = M.out.phi;                       // (how far that hand is turned round the handle)
      ik(cap.S, res.W, A.l1, A.l2, res.e, J_, E_);
      // each bone goes the short way from where the capture has it, so it keeps the capture's own turn along its length
      d1.subVectors(cap.J, cap.S).normalize(); t3.subVectors(J_, cap.S).normalize(); qU.setFromUnitVectors(d1, t3).multiply(this.Rw[A.uarm]);
      d1.subVectors(cap.W, cap.J).normalize(); t3.subVectors(E_, J_).normalize(); qF.setFromUnitVectors(d1, t3).multiply(this.Rw[A.farm]);
      this.put(A.uarm, qU); this.put(A.farm, qF); this.put(A.hand, qH.copy(res.H).multiply(P.R0[A.hand]));
    }
    this.refresh();
  }

  // Bend the arms so the palms go to a point (body space), over whatever pose the body is in. w: how completely.
  // Used after a captured clip, so a catch or a pick-up ends with the ball in the hands and not near them.
  palmsTo(px, py, pz, w, only) {
    if (w <= 0) return;
    // first with his hands as they are; then his wrists have their say (tendons); and once more, for whatever that has moved his palms by
    const to = this.palms || (this.palms = [new V3(), new V3()]); this.reachTo(px, py, pz, w, only, to, false); this.tendons(); this.reachTo(px, py, pz, 1, only, to, true);
  }
  // to: where that puts the middle of each palm; again: straight there
  reachTo(px, py, pz, w, only, to, again) {
    const I = this.proto.idx, P = this.proto;
    this.frame++; for (let b = I.hips; b >= 0; b = P.parent[b]) { this.stamp[b] = this.frame; }
    this.Rw[I.hips].copy(this.bones[I.hips].quaternion); this.Pw[I.hips].copy(this.bones[I.hips].position);
    for (let s = 0; s < 2; s++) {
      if (only && only !== (s === 0 ? 'L' : 'R')) continue;
      const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1;
      this.ensure(A.hand); this.ensure(A.farm); this.ensure(A.uarm);
      S_.copy(this.Pw[A.uarm]); J_.copy(this.Pw[A.farm]); W_.copy(this.Pw[A.hand]);
      o_.copy(A.o0).applyQuaternion(qa.copy(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert()));       // wrist to the middle of the palm, as the hand is now
      if (again) T_.copy(to[s]).sub(o_); else { T_.set(px + (only ? 0 : sg * 0.045), py, pz).sub(o_); T_.lerpVectors(W_, T_, w); to[s].copy(T_).add(o_); }
      pole.subVectors(J_, S_); t4.subVectors(W_, S_).normalize(); pole.addScaledVector(t4, -pole.dot(t4));
      if (pole.lengthSq() < 1e-5) pole.set(sg * 0.4, -1, -0.4);
      d1.subVectors(J_, S_).normalize(); aV.subVectors(W_, J_).normalize();                                  // how the two bones lie now
      ik(S_, T_, A.l1, A.l2, pole, J_, E_);
      t3.subVectors(J_, S_).normalize(); qU.setFromUnitVectors(d1, t3);
      t3.subVectors(E_, J_).normalize(); qF.setFromUnitVectors(aV, t3);
      const nU = qb.copy(qU).multiply(this.Rw[A.uarm]), nF = qc.copy(qF).multiply(this.Rw[A.farm]), nH = qd.copy(qF).multiply(this.Rw[A.hand]);
      this.put(A.uarm, nU); this.put(A.farm, nF); this.put(A.hand, nH);
    }
  }
  // Turn a bone about an axis of the body, over whatever pose he is in; everything beyond it goes with it.
  bendStart() { this.refresh(); }
  refresh() {
    const P = this.proto, h = P.idx.hips; this.frame++;
    this.Rw[h].copy(this.bones[h].quaternion); this.Pw[h].copy(this.bones[h].position); this.stamp[h] = this.frame;
    for (let b = P.parent[h]; b >= 0; b = P.parent[b]) this.stamp[b] = this.frame;
  }
  bend(i, axis, ang) {
    if (i < 0 || Math.abs(ang) < 1e-4) return;
    const p = this.proto.parent[i]; this.ensure(p);
    qa.setFromAxisAngle(axis, ang); qb.copy(this.Rw[p]).invert().multiply(qa).multiply(this.Rw[p]);
    this.bones[i].quaternion.premultiply(qb); this.tight = false; this.refresh();
  }
  // A wrist: fold it by `fold` (+ towards the palm), turn it over with the forearm by `roll` (+ thumb inwards, palm down)
  wrist(right, fold, roll) {
    const P = this.proto, A = P.idx[right ? 'R' : 'L'], sg = right ? -1 : 1, q = new Quat(), ax = new V3(); this.refresh(); this.ensure(A.hand);
    ax.subVectors(this.Pw[A.hand], this.Pw[A.farm]).normalize(); if (roll) this.bend(A.hand, ax, sg * roll); this.ensure(A.hand);
    q.copy(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert()); ax.crossVectors(A.d0, A.pn0).applyQuaternion(q); if (fold) this.bend(A.hand, ax, fold);
  }
  // Get down (or up) by dy metres with the feet staying where they are: the knees take it up.
  settle(dy) {
    const I = this.proto.idx, P = this.proto; if (Math.abs(dy) < 0.002) return;
    this.refresh(); const F = [];
    for (const A of [I.L, I.R]) { this.ensure(A.foot); F.push(this.Pw[A.foot].clone(), this.Rw[A.foot].clone()); }
    this.bones[I.hips].position.y -= dy; this.refresh();
    [I.L, I.R].forEach((A, s) => { const T = F[s * 2]; T.y = Math.max(T.y, P.yOff + 0.07); this.legTo(A, T, F[s * 2 + 1]); });
    this.bendEnd();
  }
  // One leg: the ankle to T and the boot turned to q (body space), folding at the knee the way it was folding
  legTo(A, T, q) {
    const P = this.proto, I = P.idx; this.ensure(A.foot);
    S_.copy(this.Pw[A.thigh]); J_.copy(this.Pw[A.shin]); W_.copy(this.Pw[A.foot]);
    pole.subVectors(J_, S_); t4.subVectors(W_, S_).normalize(); pole.addScaledVector(t4, -pole.dot(t4)); if (pole.lengthSq() < 0.0004) pole.set(0, 0, 1).applyQuaternion(qa.copy(this.Rw[I.hips]).multiply(qI.copy(P.R0[I.hips]).invert()));
    d1.subVectors(J_, S_).normalize(); aV.subVectors(W_, J_).normalize();
    ik(S_, T, A.t1, A.t2, pole, J_, E_);
    t3.subVectors(J_, S_).normalize(); qU.setFromUnitVectors(d1, t3); t3.subVectors(E_, J_).normalize(); qF.setFromUnitVectors(aV, t3);
    const nU = qb.copy(qU).multiply(this.Rw[A.thigh]), nF = qc.copy(qF).multiply(this.Rw[A.shin]);
    this.put(A.thigh, nU); this.put(A.shin, nF); this.put(A.foot, q); if (A.toe >= 0) this.stamp[A.toe] = 0;
  }
  // Bone i turned to q (body space), and where that leaves it
  // (normalised: a hand feeling its way to the bat goes round this many times in a picture, each go starting from the last, and what the sums lose would add up)
  put(i, q) { const P = this.proto, p = P.parent[i]; this.ensure(p); this.bones[i].quaternion.copy(this.Rw[p]).invert().multiply(q).normalize(); this.Rw[i].copy(q).normalize(); this.Pw[i].copy(P.localP[i]).applyQuaternion(this.Rw[p]).add(this.Pw[p]); this.stamp[i] = this.frame; }
  bendEnd() { for (let i = 0; i < this.proto.list.length; i++) this.ensure(i); }
  // a point of the world of play in this figure's own body space
  toBody(v) { this.g.updateMatrixWorld(true); return this.body.worldToLocal(v); }

  dispose() { if (this.expr) this.express(null); this.mesh.skeleton.dispose(); }                 // geometry and materials are shared, the bone data is not

  handWorld(right, out) {
    out.copy(right ? this.eR : this.eL);
    this.g.updateMatrixWorld(true);
    return this.body.localToWorld(out);
  }
  // the middle of the palm as the skeleton actually has it (not where the pose asked the hand to go)
  palmWorld(right, out) {
    const A = this.proto.idx[right ? 'R' : 'L'], f = A.fingers && A.fingers[2] && A.fingers[2][0];
    this.ensure(A.hand); out.copy(this.Pw[A.hand]);
    if (f !== undefined) { this.ensure(f); out.lerp(this.Pw[f], 0.75); }
    this.g.updateMatrixWorld(true);
    return this.body.localToWorld(out);
  }
  batPoint(dist, out) {
    out.copy(this.cur.batG).addScaledVector(t1.copy(this.cur.batB).normalize(), dist);
    this.g.updateMatrixWorld(true);
    return this.body.localToWorld(out);
  }
}

// ------------------------------------------------------------------ loading
// Shape keys for builds and faces (see tools/cook/cook_player.py): sparse, quantised offsets per vertex. Nobody's shape
// changes while he plays, so each man's own body is worked out once, here, and the graphics card just draws it.
function addMorphs(P, id) {
  const file = asset.container(id), j = file && file.meta; if (!j) return;
  const n = P.geo.attributes.position.count;
  if (j.verts !== n) throw new Error('shape keys are for another model');
  const idx = file.array('idx'), d = file.array('d'), al = file.array('alias'); P.morphs = {}; P.morphIndex = {};
  j.morphs.forEach((m, i) => { P.morphs[m.name] = { idx: idx.subarray(m.at, m.at + m.n), d: d.subarray(m.at * 3, (m.at + m.n) * 3), scale: m.scale }; P.morphIndex[m.name] = i; });
  // The layers of hair and beard stand on the skin, and go where it goes: in his shape that is seen to in one go (wear.js, shapeOf).
  // What a face does while he plays touches few points, so there they are written out
  P.layers = j.alias.map((a) => ({ start: a.start, layers: a.layers, ids: al.subarray(a.at, a.at + a.n) }));
  const bag = P.morphs.bag, col = P.geo.attributes.color; if (bag && col) for (let q = 0; q < bag.idx.length; q++) col.setZ(bag.idx[q], bag.d[q * 3] * bag.scale);                      // which points are inside his mouth, for the shader
  for (const k of FACE) { const m = P.morphs[k]; if (!m) continue; const at = new Map(), I = [], D = []; for (let q = 0; q < m.idx.length; q++) at.set(m.idx[q], q); for (const a of P.layers) for (let v = 0; v < a.ids.length; v++) { const q = at.get(a.ids[v]); if (q === undefined) continue; for (let l = 0; l < a.layers; l++) { I.push(a.start + l * a.ids.length + v); D.push(m.d[q * 3], m.d[q * 3 + 1], m.d[q * 3 + 2]); } }
    if (I.length) { const i2 = new m.idx.constructor(m.idx.length + I.length), d2 = new Int16Array(i2.length * 3); i2.set(m.idx); i2.set(I, m.idx.length); d2.set(m.d); d2.set(D, m.d.length); m.own = m.idx.length; m.idx = i2; m.d = d2; } }
}
const FACE = ['blink', 'smile', 'shout', 'squint', 'frown', 'brow', 'sad'];
function addLods(P, id) {
  const file = asset.container(id), g = P.geo; P.lods = [{ index: g.index, groups: g.groups }];                      // (the full model: measured, and drawn only if the lighter ones are missing)
  if (!file) return; const j = file.meta, ix = file.array('index');
  if (j.verts !== g.attributes.position.count) throw new Error('lighter models are for another model');
  for (const L of j.lods) { const o = L[0][0], end = L[L.length - 1][0] + L[L.length - 1][1]; P.lods.push({ index: new THREE.BufferAttribute(ix.slice(o, end), 1), groups: L.map(([at, count], k) => ({ start: at - o, count, materialIndex: k })).filter((q) => q.count) }); }       // (a copy: trimSkin sorts it)
  if (j.near) P.lods.shift();
}
export const setAmbient = (v) => { AMB.value = v; };                    // how much sky light there is (less under floodlights)
export { setReflections } from './wear.js';
export const setSurfaceDetail = (on) => { DETAIL.value = on ? 1 : 0; };

export const Human = {
  proto: null, error: null,
  // The models come as base64 text (ui/vault.js).
  loadFromPage(id) {
    const bytes = asset.bytes;
    try { const b = bytes('asset-bat'); if (b) batGeo = readStatic(b); } catch (err) { console.warn('Bat model not loaded, using the simple bat:', err.message); }
    try {
      const buf = bytes(id || 'asset-player');
      if (!buf) return false;
      Human.proto = buildProto(buf);
      try { addLods(Human.proto, 'asset-lods'); } catch (err) { console.warn('Lighter players not loaded:', err.message); }
      try { for (const L of Human.proto.lods) L.groups = trimSkin(Human.proto, L.index, L.groups); } catch (err) { console.warn('Skin under the shirt left in:', err.message); }
      Folds.load(Human.proto);
      try { addMorphs(Human.proto, 'asset-morphs'); } catch (err) { console.warn('Player shapes not loaded:', err.message); }
      return true;
    } catch (err) { Human.error = err; console.warn('Player model not loaded, using simple figures:', err.message); return false; }
  },
  load(buf) { Human.proto = buildProto(buf); Human.proto.lods = [{ index: Human.proto.geo.index, groups: Human.proto.geo.groups }]; return Human.proto; },
  // Forget the sheets of names and numbers (call when the sides change, after the old figures are gone).
  resetNumbers: forgetSheets,
};
Human.batMesh = batMesh;
export { HumanRig };
// One place to make a player figure: the human body if the model loaded, else the simple capsule figure.
export const makeRig = function (kit) { return Human.proto ? new HumanRig(kit, Human.proto) : new Rig(kit); };
