// Human players: a real body mesh on a skeleton, driven by the same pose targets as the
// capsule rig (hips, lean, twist, hands, feet, bat). The model is a standard GLB whose
// skeleton uses Mixamo (or Unreal-style) bone names; see tools/cook for how it is made.
// Local frame of a player: +X is his left, +Y up, +Z the way he faces.
(function (CK) {
  'use strict';
  const V3 = THREE.Vector3, Quat = THREE.Quaternion, M4 = THREE.Matrix4;
  const { clamp, smooth } = CK.util;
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
    if (CK.Arms) CK.Arms.setup(P);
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

  // What the shirt covers is never seen, and only ever shows by poking through it: which points of the skin those are
  function underShirt(P) {
    const g = P.geo, pos = g.attributes.position, ix = g.index.array, grp = (n) => g.groups[P.parts.indexOf(n)], S = grp('shirt'), K = grp('skin'); if (!S || !K) return null;
    const cell = 0.04, key = (x, y, z) => Math.floor(x / cell) + 500 + (Math.floor(y / cell) + 500) * 1000 + (Math.floor(z / cell) + 500) * 1000000, weld = new Map(), id = new Map();
    const wid = (i) => { let w = id.get(i); if (w === undefined) { const k = Math.round(pos.getX(i) * 2000) + ',' + Math.round(pos.getY(i) * 2000) + ',' + Math.round(pos.getZ(i) * 2000); w = weld.get(k); if (w === undefined) weld.set(k, w = weld.size); id.set(i, w); } return w; };
    const edges = new Map(), cloth = new Set(); for (let t = S.start; t < S.start + S.count; t += 3) for (let e = 0; e < 3; e++) { const a = ix[t + e], b = ix[t + (e + 1) % 3], u = wid(a), v = wid(b), k = u < v ? u + '_' + v : v + '_' + u, o = edges.get(k); cloth.add(a); if (o) o.n++; else edges.set(k, { n: 1, a, b }); }
    const grid = (set) => { const m = new Map(); for (const i of set) { const k = key(pos.getX(i), pos.getY(i), pos.getZ(i)); (m.get(k) || m.set(k, []).get(k)).push(i); } return m; };
    const hem = new Set(); for (const e of edges.values()) if (e.n === 1) { hem.add(e.a); hem.add(e.b); }
    const near = (m, i, r) => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) for (let c = -1; c < 2; c++) for (const j of m.get(key(x + a * cell, y + b * cell, z + c * cell)) || []) if (Math.hypot(pos.getX(j) - x, pos.getY(j) - y, pos.getZ(j) - z) < r) return true; return false; };
    const G = grid(cloth), rim = [...hem], atHem = (i) => { const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i), r = Math.abs(x) > 0.21 ? 0.065 : 0.014; for (const j of rim) if (Math.hypot(pos.getX(j) - x, pos.getY(j) - y, pos.getZ(j) - z) < r) return true; return false; }, out = new Uint8Array(pos.count); let n = 0;
    for (let t = K.start; t < K.start + K.count; t++) { const i = ix[t]; if (out[i]) continue; out[i] = near(G, i, 0.036) && !atHem(i) ? 1 : 2; if (out[i] === 1) n++; }
    P.covered = n;
    // and the hands, which gloves hide just the same
    const W = grp('gloves'); if (W) { const wool = new Set(); for (let t = W.start; t < W.start + W.count; t++) wool.add(ix[t]); const Q = grid(wool), hands = [P.idx.L, P.idx.R].map((A) => [P.P0[A.farm], P.P0[A.hand]]); for (let t = K.start; t < K.start + K.count; t++) { const i = ix[t]; if (out[i] !== 2) continue; const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i); let past = false; for (const [a, b] of hands) { const ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z; if (((x - a.x) * ux + (y - a.y) * uy + (z - a.z) * uz) / (ux * ux + uy * uy + uz * uz) > 0.98 && Math.hypot(x - b.x, y - b.y, z - b.z) < 0.24) past = true; } if (past && near(Q, i, 0.039)) out[i] = 3; } }
    return out;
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

  // ------------------------------------------------------------------ materials and equipment
  const mats = {}, geos = {};
  // ---- surfaces. Everything a player wears is lit physically; skin, cloth and leather also carry fine relief
  // (pores, weave, creases) worked out from where the point sits on the resting body, so no texture maps are needed.
  const GFX = CK.gfx = CK.gfx || { detail: true };
  function noiseTex(kind) {
    const N = 256, cv = document.createElement('canvas'); cv.width = cv.height = N;
    const g = cv.getContext('2d'), im = g.createImageData(N, N), d = im.data;
    let seed = kind === 'skin' ? 11 : 29;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; };
    const sm = (t) => t * t * (3 - 2 * t);
    const value = (L, n, x, y) => {                                  // tiling value noise on an n x n lattice
      const fx = x * n, fy = y * n, x0 = Math.floor(fx), y0 = Math.floor(fy), u = sm(fx - x0), v = sm(fy - y0);
      const at = (i, j) => L[((j % n + n) % n) * n + ((i % n + n) % n)];
      return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v;
    };
    const A = lattice(48), B = lattice(96), C = lattice(6), D = lattice(13), E = lattice(27);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, o = (y * N + x) * 4;
      let fine;
      if (kind === 'skin') { const p = value(A, 48, u, v) * 0.65 + value(B, 96, u, v) * 0.35; fine = 1 - Math.pow(Math.abs(p - 0.5) * 2, 0.6); }     // pores and fine lines
      else { const t = 20, wx = Math.sin(u * t * Math.PI * 2), wy = Math.sin(v * t * Math.PI * 2); fine = 0.5 + 0.5 * (Math.floor(u * t * 2) % 2 === Math.floor(v * t * 2) % 2 ? wx * wx : wy * wy) * 0.8 - 0.2 * value(B, 96, u, v); }
      const broad = value(C, 6, u, v) * 0.55 + value(D, 13, u, v) * 0.3 + value(E, 27, u, v) * 0.15;
      d[o] = Math.max(0, Math.min(255, fine * 255)); d[o + 1] = broad * 255; d[o + 2] = 0; d[o + 3] = 255;
    }
    g.putImageData(im, 0, 0);
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
    return t;
  }
  const detailTex = {};
  // How cloth hangs: ridges and valleys, drawn once. Red and green hold the slope, blue the height, so the folds stay
  // smooth however close the camera comes.
  let foldTex = null;
  function folds() {
    if (foldTex) return foldTex;
    const N = 256, H = new Float32Array(N * N); let seed = 77;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const mk = (a, b) => { const L = new Float32Array(a * b); for (let i = 0; i < L.length; i++) L[i] = rnd(); return (x, y) => { const fx = x * a, fy = y * b, i = Math.floor(fx), j = Math.floor(fy), q = (t) => t * t * t * (t * (t * 6 - 15) + 10), u = q(fx - i), v = q(fy - j), g = (m, n) => L[((n % b + b) % b) * a + ((m % a + a) % a)]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; }; };
    const w1 = mk(3, 3), w2 = mk(4, 3), a = mk(5, 3), b = mk(3, 6), c = mk(9, 7), d = mk(2, 2);
    const ridge = (v) => { const t = 1 - Math.abs(2 * v - 1) * 1.5; return t > 0 ? t * t * (3 - 2 * t) : 0; };
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, U = u + (w1(u, v) - 0.5) * 0.34, V = v + (w2(u, v) - 0.5) * 0.34, k = d(u, v);
      H[y * N + x] = ridge(a(U + V, V)) * 0.52 * (0.35 + k) + ridge(b(U, V - U)) * 0.46 * (1.35 - k) + ridge(c(U, V + U * 2)) * 0.13;
    }
    const D = new Uint8Array(N * N * 4), at = (x, y) => H[((y + N) % N) * N + ((x + N) % N)];
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const o = (y * N + x) * 4; D[o] = Math.max(0, Math.min(255, 128 + (at(x + 1, y) - at(x - 1, y)) * 900)); D[o + 1] = Math.max(0, Math.min(255, 128 + (at(x, y + 1) - at(x, y - 1)) * 900)); D[o + 2] = Math.max(0, Math.min(255, at(x, y) * 255)); D[o + 3] = 255; }
    foldTex = new THREE.DataTexture(D, N, N); foldTex.wrapS = foldTex.wrapT = THREE.RepeatWrapping; foldTex.magFilter = THREE.LinearFilter; foldTex.minFilter = THREE.LinearMipmapLinearFilter; foldTex.generateMipmaps = true; foldTex.anisotropy = 4; foldTex.needsUpdate = true;
    return foldTex;
  }
  // Clothes are cut fuller than the body inside them: how far each point of a shirt (1) or trousers (2) stands off it.
  const LOOSE = `
    uniform float looseFit;
    vec3 looseCloth(vec3 p, vec3 n) {
      float ax = abs(p.x), d = 0.0;
      if (looseFit > 0.5 && looseFit < 1.5) {
        float body = 1.0 - smoothstep(0.17, 0.22, ax), low = smoothstep(1.34, 1.06, p.y);
        d = body * (0.003 + 0.019 * low) + (1.0 - body) * 0.020 * smoothstep(0.19, 0.32, ax); d *= 1.0 - smoothstep(1.40, 1.47, p.y) * body;
        d += body * low * 0.006 * sin(p.x * 34.0 + p.z * 21.0 + p.y * 9.0);
      } else if (looseFit > 1.5) {
        float leg = 1.0 - smoothstep(0.84, 0.94, p.y), k = looseFit - 2.0;
        d = leg * k * (0.012 + 0.012 * smoothstep(0.62, 0.30, p.y)) + leg * k * 0.004 * sin(p.y * 46.0 + p.z * 30.0); d *= mix(0.35, 1.0, clamp(n.x * sign(p.x) + 1.0, 0.0, 1.0));
      }
      return n * d;
    }\n`;
  // tile sizes (per metre) and relief heights (metres) of the fine and the broad pattern; how much the colour varies
  const KIND = {
    skin:    { rough: 0.56, k: [34, 3.1, 0.00028, 0.0], tone: [0.05, 0.10], tex: 'skin', rim: [0.34, 0.9, 0.55, 0.4] },
    cloth:   { rough: 0.9, k: [60, 2.3, 0.00016, 0.0], tone: [0.08, 0.03], tex: 'cloth', rim: [0.30, 0.9, 0.9, 0.9] },
    leather: { rough: 0.62, k: [55, 5.0, 0.00012, 0.0012], tone: [0.04, 0.06], tex: 'skin', rim: [0.2, 1, 1, 1] },
  };
  // photographic skin (MakeHuman, CC0), stored as lighter-or-darker than the player's own tone
  const skinTex = {};
  function skinPhoto(name) {
    if (skinTex[name] !== undefined) return skinTex[name];
    const el = document.getElementById('asset-skin-' + name);
    if (!el || el.textContent.length < 1000) return (skinTex[name] = null);
    const t = new THREE.Texture(); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter;
    const cv = document.createElement('canvas'); cv.width = cv.height = 2;      // "his own tone" until the picture is in
    const g = cv.getContext('2d'); g.fillStyle = '#bcbcbc'; g.fillRect(0, 0, 2, 2);
    t.image = cv; t.needsUpdate = true;
    const im = new Image();
    im.onload = () => { t.dispose(); t.image = im; t.needsUpdate = true; };
    im.src = 'data:image/jpeg;base64,' + el.textContent.replace(/\s+/g, '');
    return (skinTex[name] = t);
  }
  // the other pictures the player wears: folds of the cloth, hair, eyes, shoes, the fine relief of the face
  const pics = {};
  function pic2(name, srgb, first) {
    if (pics[name] !== undefined) return pics[name];
    const el = document.getElementById('asset-tx-' + name);
    if (!el || el.textContent.length < 1000) return (pics[name] = null);
    const t = new THREE.Texture(); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping;
    const cv = document.createElement('canvas'); cv.width = cv.height = 2; const g = cv.getContext('2d'); g.fillStyle = first || '#8080ff'; g.fillRect(0, 0, 2, 2); t.image = cv; t.needsUpdate = true;
    const im = new Image(); im.onload = () => { t.dispose(); t.image = im; t.needsUpdate = true; }; im.src = 'data:image/jpeg;base64,' + el.textContent.replace(/\s+/g, '');
    return (pics[name] = t);
  }
  // light a photograph's own relief: turn a normal picture (r, g) into a bend of the surface, without needing tangents
  const BEND = `
    vec3 bendNormal(vec3 nrm, vec2 rg, vec2 uv, float k) {
      vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition); vec2 ux = dFdx(uv), uy = dFdy(uv);
      vec3 t = px * uy.y - py * ux.y, b = -px * uy.x + py * ux.x; float dt = ux.x * uy.y - uy.x * ux.y; if (abs(dt) < 1e-12) return nrm;
      t = normalize(t) * sign(dt); b = normalize(b) * sign(dt); vec2 d = (rg * 2.0 - 1.0) * k;
      return normalize(nrm + t * d.x - b * d.y);
    }\n`;
  const all = [], AMB = { value: 1 };
  CK.setAmbient = (v) => { AMB.value = v; };                  // how much sky light there is (less under floodlights)
  // a sponsor's name for the chest, white on nothing
  const logoTex = {};
  function sponsorLogo(name) {
    if (logoTex[name]) return logoTex[name];
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 80;
    const g = cv.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 256, 80);
    g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = 54; g.font = '800 ' + px + 'px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
    const w = g.measureText(name).width; if (w > 236) { px = Math.floor(px * 236 / w); g.font = '800 ' + px + 'px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; }
    g.fillText(name, 128, 42);
    const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.NoColorSpace; t.anisotropy = 4;
    return (logoTex[name] = t);
  }
  // design: { type 1..7, color2, sponsor } - the cut of a shirt or the stripe down a trouser leg
  function surface(kind, color, beard, photo, design, fit) {
    const K = KIND[kind], pic = photo ? skinPhoto(photo) : null;
    const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: K.rough, metalness: 0 });
    const U = { detailMap: { value: detailTex[K.tex] || (detailTex[K.tex] = noiseTex(K.tex)) }, detailK: { value: new THREE.Vector4(...K.k) }, detailTone: { value: new THREE.Vector2(...K.tone) }, rimK: { value: new THREE.Vector4(...K.rim) }, skyLevel: AMB,
                beardLevel: { value: beard ? beard.level : 2 }, beardAmount: { value: beard ? beard.amount : 0 }, beardColor: { value: new THREE.Color(beard ? beard.color : '#000') } };
    const garment = kind === 'cloth' && fit && pic2('cloth');
    if (garment) { m.defines.GARMENT = ''; U.clothMap = { value: garment }; U.trimC = { value: new THREE.Color((design && design.trim) || color) }; U.trimOn = { value: fit === 1 ? 1 : 0 }; }
    if (kind === 'skin' && pic2('skinnrm')) { m.defines.SKIN_RELIEF = ''; U.skinNrm = { value: pic2('skinnrm') }; }
    if (GFX.detail) m.defines.SURFACE_DETAIL = '';
    if (kind === 'cloth') { m.defines.CLOTH = ''; U.foldMap = { value: folds() }; U.looseFit = { value: garment ? 0 : fit || 0 }; m.side = THREE.DoubleSide; }
    if (pic) { m.defines.SKIN_PHOTO = ''; U.skinMap = { value: pic }; }
    if (design) {
      m.defines.KIT_DESIGN = '';
      U.designType = { value: design.type }; U.color2 = { value: new THREE.Color(design.color2) }; U.color3 = { value: new THREE.Color(design.color3 || '#ffffff') };
      U.logoMap = { value: sponsorLogo(design.sponsor || '') }; U.logoOn = { value: design.sponsor ? 1 : 0 }; if (design.type < 7) U.crestMap = { value: crestMat({ shirt: color, trim: design.trim || design.color2 }).map };
    }
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vRestP; varying vec3 vRestN; varying vec2 vSkinUv;\n' + (kind === 'cloth' ? LOOSE : '') + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRestP = position; vRestN = normal; vSkinUv = uv;' + (kind === 'cloth' ? ' transformed += looseCloth(position, normal);' : ''));
      sh.fragmentShader = `varying vec3 vRestP; varying vec3 vRestN; varying vec2 vSkinUv;
        #ifdef SKIN_PHOTO
          uniform sampler2D skinMap;
        #endif
        #ifdef KIT_DESIGN
          uniform float designType, logoOn; uniform vec3 color2, color3; uniform sampler2D logoMap, crestMap;
        #endif
        #ifdef GARMENT
          uniform sampler2D clothMap; uniform vec3 trimC; uniform float trimOn; vec3 clothT; vec3 seams;
        #endif
        #ifdef SKIN_RELIEF
          uniform sampler2D skinNrm;
        #endif
        #ifdef CLOTH
          uniform sampler2D foldMap;
          vec4 clothFold(vec3 p) {      // xyz: slope along the resting body, w: height
            vec3 w = abs(vRestN); w *= w; w /= (w.x + w.y + w.z); vec3 q = p * 1.75;
            vec3 a = texture2D(foldMap, vec2(q.z + 0.37, q.y)).rgb, b = texture2D(foldMap, vec2(q.x, q.z)).rgb, c = texture2D(foldMap, vec2(q.x, q.y + (vRestN.z < 0.0 ? 0.43 : 0.0))).rgb;
            vec2 ga = a.rg * 2.0 - 1.0, gb = b.rg * 2.0 - 1.0, gc = c.rg * 2.0 - 1.0;
            return vec4(w.y * gb.x + w.z * gc.x, w.x * ga.y + w.z * gc.y, w.x * ga.x + w.y * gb.y, w.x * a.b + w.y * b.b + w.z * c.b);
          }
        #endif
        uniform sampler2D detailMap; uniform vec4 detailK; uniform vec2 detailTone; uniform vec4 rimK; uniform float skyLevel;
        uniform float beardLevel; uniform float beardAmount; uniform vec3 beardColor;
        vec2 surfaceDetail(vec3 p, float s) {
          vec3 w = abs(vRestN); w *= w; w /= (w.x + w.y + w.z);
          vec3 q = p * s;
          return w.x * texture2D(detailMap, q.yz).rg + w.y * texture2D(detailMap, q.xz).rg + w.z * texture2D(detailMap, q.xy).rg;
        }\n` + sh.fragmentShader
        .replace('#include <color_fragment>', `
          float beardOn = 0.0, beardGrow = 0.0;
          #if defined( USE_COLOR_ALPHA )
            #ifdef GARMENT
              seams = vColor.rgb;
            #else
              diffuseColor.rgb *= vColor.rgb;
              beardGrow = (1.0 - vColor.a) / 0.9;
            #endif
          #elif defined( USE_COLOR )
            diffuseColor.rgb *= vColor;
          #endif
          #ifdef KIT_DESIGN
          {
            vec3 q = vRestP, vsh = vec3(1.0);
            #if defined( USE_COLOR ) && ! defined( GARMENT )
              vsh = vColor.rgb;
            #endif
            // a left-hander is drawn as a mirror image: turn the lettering back round so it still reads
            float hand = dot(cross(dFdx(vRestP), dFdy(vRestP)), vRestN) < 0.0 ? -1.0 : 1.0;
            float lx = q.x * hand;
            float ax = abs(q.x), k = 0.0; int t = int(designType + 0.5);
            if (t == 1) k = smoothstep(0.112, 0.120, ax) * (1.0 - smoothstep(0.196, 0.206, ax)) * step(q.y, 1.36);            // side panels
            else if (t == 2) k = smoothstep(1.262, 1.268, q.y) * (1.0 - smoothstep(1.338, 1.344, q.y)) * (1.0 - smoothstep(0.2, 0.215, ax));   // chest band
            else if (t == 3) k = 1.0 - smoothstep(0.040, 0.046, abs(lx * 0.75 + (q.y - 1.24)));                                 // sash
            else if (t == 4) k = 0.85 * smoothstep(1.34, 0.98, q.y);                                                             // fades down
            else if (t == 5) k = step(fract(q.x * 34.0 + 0.5), 0.14) * 0.7;                                                      // pinstripes
            else if (t == 6) k = smoothstep(1.352, 1.36, q.y - 0.32 * ax + 0.02 * sin(q.x * 60.0));                              // yoke over the shoulders
            else if (t == 7) { float cx = q.y > 0.54 ? mix(0.153, 0.108, (q.y - 0.54) / 0.42) : mix(0.200, 0.153, (q.y - 0.095) / 0.445), an = abs(atan(q.z - (q.y > 0.54 ? 0.010 : 0.018) + 0.012, ax - cx)); k = (1.0 - smoothstep(0.24, 0.27, an)) * step(q.y, 1.0); }      // stripe down the leg
            diffuseColor.rgb = mix(diffuseColor.rgb, color2 * vsh, k);
            if (t < 7) {
              // the sponsor across the chest and a badge over the heart
              vec2 uv = vec2((lx + 0.132) / 0.264, (1.292 - q.y) / 0.082);
              if (logoOn > 0.5 && vRestN.z > 0.2 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) diffuseColor.rgb = mix(diffuseColor.rgb, color3 * vsh, texture2D(logoMap, uv).r);
              vec2 cu = vec2((lx - 0.056) / 0.044, (q.y - 1.318) / 0.052);
              if (vRestN.z > 0.2 && cu.x > 0.0 && cu.x < 1.0 && cu.y > 0.0 && cu.y < 1.0) { vec4 cr = texture2D(crestMap, cu); diffuseColor.rgb = mix(diffuseColor.rgb, cr.rgb, cr.a); }
            }
          }
          #endif
          #ifdef GARMENT
            clothT = texture2D(clothMap, vSkinUv).rgb;
            if (trimOn > 0.5) {
              // the ribbed neck and the bands on the sleeves, drawn to a clean edge
              float e = fwidth(seams.r) + 0.02, e2 = fwidth(seams.g) + 0.02;
              float nb = 1.0 - smoothstep(0.34 - e, 0.34 + e, seams.r), cb = 1.0 - smoothstep(0.26 - e2, 0.26 + e2, seams.g);
              diffuseColor.rgb = mix(diffuseColor.rgb, trimC, max(nb, cb));
              diffuseColor.rgb *= 1.0 - 0.30 * (1.0 - smoothstep(0.0, 0.05, abs(seams.r - 0.36))) * step(seams.r, 0.9) - 0.22 * (1.0 - smoothstep(0.0, 0.05, abs(seams.g - 0.28))) * step(seams.g, 0.9);
              diffuseColor.rgb *= 1.0 - 0.25 * (1.0 - smoothstep(0.0, 0.03, abs(seams.b - 0.33)));                       // the stitched hem
              diffuseColor.rgb *= 1.0 - 0.10 * nb * step(0.5, fract(vRestP.y * 260.0 + vRestP.x * 0.0));
            }
            diffuseColor.rgb *= mix(0.34, 1.0, smoothstep(0.05, 1.0, clothT.b));
          #endif
          #ifdef SKIN_PHOTO
            diffuseColor.rgb *= min(texture2D(skinMap, vSkinUv).rgb * 2.0, vec3(1.7)); diffuseColor.rgb *= 0.86 - 0.32 * smoothstep(0.18, 0.62, diffuseColor.g);      // even the fairest skin is no white wall
          #endif
          float dFine = 0.5, dBroad = 0.5;
          #ifdef CLOTH
            vec4 fold = clothFold(vRestP);
            // most creased at the waist, the armpits and behind the knees; stretched smooth over the shoulders
            float creased = 0.55 + 0.55 * exp(-pow((vRestP.y - 1.04) * 7.0, 2.0)) + 0.5 * exp(-pow((vRestP.y - 0.52) * 6.0, 2.0)) + 0.35 * exp(-pow((vRestP.y - 0.17) * 11.0, 2.0)) + 0.35 * smoothstep(0.18, 0.26, abs(vRestP.x)) * step(1.1, vRestP.y);
            #ifdef GARMENT
              creased *= 0.35;
            #endif
            diffuseColor.rgb *= 1.0 - 0.34 * creased * (1.0 - smoothstep(0.0, 0.42, fold.w)) + 0.05 * fold.w;
          #endif
          #ifdef SURFACE_DETAIL
            dFine = surfaceDetail(vRestP, detailK.x).r; dBroad = surfaceDetail(vRestP, detailK.y).g;
            diffuseColor.rgb *= 1.0 + (dFine - 0.5) * detailTone.x + (dBroad - 0.5) * detailTone.y;
          #endif
          {
            // hairs, not paint: the edge of the beard thins out into stubble, and the skin shows through it
            float hairs = surfaceDetail(vRestP, 95.0).r, patchy = surfaceDetail(vRestP, 16.0).g;
            beardOn = smoothstep(beardLevel - 0.26, beardLevel + 0.24, beardGrow + (patchy - 0.5) * 0.26 + (hairs - 0.5) * 0.34) * beardAmount;
            beardOn *= 0.72 + 0.5 * hairs;
            diffuseColor.rgb = mix(diffuseColor.rgb, beardColor * (0.6 + 0.9 * hairs), clamp(beardOn, 0.0, 1.0));
          }`)
        .replace('#include <common>', '#include <common>\n' + BEND)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          #ifdef GARMENT
            normal = bendNormal(normal, clothT.rg, vSkinUv, 1.9);
          #endif
          #ifdef SKIN_RELIEF
            normal = bendNormal(normal, texture2D(skinNrm, vSkinUv).rg, vSkinUv, 0.38);
          #endif
          #ifdef SURFACE_DETAIL
          {
            float hgt = dFine * detailK.z + dBroad * detailK.w;
            vec2 dH = vec2(dFdx(hgt), dFdy(hgt));
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
            float det = dot(sx, r1);
            #ifdef CLOTH
              // slope along the resting body, turned into a slope across the picture
              vec3 fg = fold.xyz * (creased * 0.80); dH += vec2(dot(fg, dFdx(vRestP)), dot(fg, dFdy(vRestP)));
            #endif
            normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
          }
          #endif`)
        .replace('#include <lights_physical_pars_fragment>', kind !== 'skin' ? '#include <lights_physical_pars_fragment>' : THREE.ShaderChunk.lights_physical_pars_fragment.replace('reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );',
          `float wrapL = dot( geometryNormal, directLight.direction );
           reflectedLight.directDiffuse += clamp( ( vec3( wrapL ) + vec3( 0.22, 0.08, 0.05 ) ) / vec3( 1.22, 1.08, 1.05 ), 0.0, 1.0 ) * directLight.color * BRDF_Lambert( material.diffuseColor );          // light bleeds a little way round into skin, red furthest`))
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            // light from the sky catching the fuzz of cloth and the edge of skin, where the surface turns away
            float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6) * (0.55 + 0.45 * normal.y);
            totalEmissiveRadiance += (diffuseColor.rgb * rimK.yzw * 1.6 + 0.02) * edge * rimK.x * skyLevel;
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + (dFine - 0.5) * 0.22 + beardOn * 0.3, 0.05, 1.0);`);
    };
    m.customProgramCacheKey = () => 'surface' + kind + (garment ? 'G' : '') + (pic ? 'P' : '') + (design ? 'D' : '');
    all.push(m);
    return m;
  }
  // switch the fine relief on or off (off for slow devices)
  CK.setSurfaceDetail = function (on) {
    GFX.detail = !!on;
    for (const m of all) { if (on) m.defines.SURFACE_DETAIL = ''; else delete m.defines.SURFACE_DETAIL; m.needsUpdate = true; }
  };
  const flat = (color) => mats['f' + color] || (mats['f' + color] = new THREE.MeshStandardMaterial({ color, roughness: 0.55, metalness: 0 }));
  const skinMat = (color, beard, photo) => {
    photo = photo || 'light';
    const key = 's' + color + photo + (beard ? beard.level + '|' + beard.amount + beard.color : '');
    return mats[key] || (mats[key] = surface('skin', color, beard, photo));
  };
  const tinted = (color, design, fit) => {
    const key = 't' + color + '|' + (fit || 0) + (design ? design.type + design.color2 + (design.sponsor || '') + (design.trim || '') : '');
    return mats[key] || (mats[key] = surface('cloth', color, null, null, design, fit));
  };
  const leather = (color) => mats['l' + color] || (mats['l' + color] = surface('leather', color));
  // hair, brows and lashes share one picture: red is light and dark, green is where there is hair. tile: which eighth of it
  function hairMat(color, tile, o) {
    o = o || {}; const map = pic2('hairs', false, '#800080'); if (!map) return hidden();
    const key = 'h' + color + '|' + tile + '|' + (o.sub || 0) + '|' + (o.cap || 0);
    if (mats[key]) return mats[key];
    const m = mats[key] = new THREE.MeshStandardMaterial({ color, roughness: tile < 5 ? 0.62 : 0.8, metalness: 0, envMapIntensity: 0.6, side: THREE.DoubleSide, alphaToCoverage: true });
    const U = { hairMap: { value: map }, tileAt: { value: new THREE.Vector4((tile % 4) / 4, Math.floor(tile / 4) / 2, tile === 5 ? 0.125 : 0.25, tile === 5 ? 0.25 : 0.5) }, capAt: { value: new THREE.Vector4(o.capY === undefined ? 99 : o.capY, o.capS || 0, o.capZ || 0, 0) }, cut: { value: o.cut || 0.42 } };
    if (tile === 5) { const k = o.sub || 0; U.tileAt.value.x += (k % 2) * 0.125; U.tileAt.value.y += (k >> 1) * 0.25; }
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vRestP; varying vec2 vHairUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRestP = position; vHairUv = uv;');
      sh.fragmentShader = 'varying vec3 vRestP; varying vec2 vHairUv; uniform sampler2D hairMap; uniform vec4 tileAt, capAt; uniform float cut;\n' + sh.fragmentShader.replace('#include <color_fragment>', `
        if (vRestP.y > capAt.x + capAt.y * (vRestP.z - capAt.z)) discard;                  // tucked under the cap
        vec2 hu = clamp(vHairUv, 0.004, 0.996); vec4 ht = texture2D(hairMap, tileAt.xy + hu * tileAt.zw);
        float ha = ht.g; ha = clamp((ha - cut) / max(fwidth(ha), 0.0001) + 0.5, 0.0, 1.0); if (ha < 0.06) discard; diffuseColor.a = ha;
        diffuseColor.rgb *= 0.25 + 2.6 * ht.r * ht.r;`)
        .replace('#include <normal_fragment_maps>', '#include <normal_fragment_maps>\n { vec2 dH = vec2(dFdx(ht.r), dFdy(ht.r)) * 0.010; vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition), r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2)); }').replace('#include <opaque_fragment>', '#include <opaque_fragment>\n gl_FragColor.a = diffuseColor.a;');
    };
    m.customProgramCacheKey = () => 'hair';
    return m;
  }
  const shoeMat = () => mats.shoe || (mats.shoe = pic2('shoes', true) ? new THREE.MeshStandardMaterial({ map: pic2('shoes', true, '#e8e8e4'), roughness: 0.55, metalness: 0 }) : leather('#f4f3ee'));
  // eyes: a photographed iris, wet, and a little darker under the lid. tint: blue, green and grey eyes from the brown one
  const eyeOf = (tint) => mats['eye' + tint] || (mats['eye' + tint] = (() => {
    const map = pic2('eyes', true, '#d8d0c8'); if (!map) return eyeMat();
    const m = new THREE.MeshStandardMaterial({ map, roughness: 0.16, metalness: 0, envMapIntensity: 1.1 }), T = { value: new THREE.Vector4(...({ brown: [0.42, 0.26, 0.16, 1], hazel: [0.55, 0.42, 0.20, 1], blue: [0.35, 0.55, 0.80, 1], grey: [0.50, 0.56, 0.60, 1], dark: [0.22, 0.13, 0.08, 1] }[tint] || [0.42, 0.26, 0.16, 1])) };
    m.onBeforeCompile = (sh) => { sh.uniforms.irisC = T; sh.fragmentShader = 'uniform vec4 irisC;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { float mx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), mn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b)), iris = smoothstep(0.35, 0.7, (mx - mn) / max(mx, 0.02)) , l = mx;
        diffuseColor.rgb = mix(diffuseColor.rgb * vec3(0.80, 0.78, 0.76), irisC.rgb * (0.25 + 3.2 * l), iris * smoothstep(0.02, 0.06, mx)); }`); };
    m.customProgramCacheKey = () => 'iris'; return m; })());
  const eyeMat = () => mats.eye || (mats.eye = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, roughness: 0.12, metalness: 0 }));
  const hidden = () => mats.hidden || (mats.hidden = new THREE.MeshBasicMaterial({ visible: false }));
  // a see-through twin of a material (stippled, so nothing has to be sorted)
  const ghost = (m) => (m.visible === false ? m : m.userData.ghost || (m.userData.ghost = Object.assign(m.clone(), { transparent: true, opacity: 0.38, depthWrite: true, userData: {} })));
  const geo = (key, make) => geos[key] || (geos[key] = make());
  const sphere = (key, ...a) => geo('s' + key, () => new THREE.SphereGeometry(...a));
  const cyl = (key, ...a) => geo('c' + key, () => new THREE.CylinderGeometry(...a));
  const boxG = (x, y, z) => geo('b' + x + '_' + y + '_' + z, () => new THREE.BoxGeometry(x, y, z));
  const torus = (key, ...a) => geo('t' + key, () => new THREE.TorusGeometry(...a));

  // Name and number for the panel on the back of the shirt, drawn once per player and kit colour.
  const numMats = {};
  function drawNumber(cv, label, number, color) {
    const g = cv.getContext('2d');
    g.clearRect(0, 0, 256, 256);
    g.fillStyle = color; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
    const fam = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
    if (label) {
      let px = 46; g.font = '800 ' + px + 'px ' + fam;
      const w = g.measureText(label).width;
      if (w > 232) { px = Math.floor(px * 232 / w); g.font = '800 ' + px + 'px ' + fam; }
      g.fillText(label, 128, 58);
    }
    g.font = '900 172px ' + fam; g.fillText(String(number), 128, 220);
  }
  function numberMat(label, number, color) {
    const key = label + '|' + number + '|' + color;
    if (numMats[key]) return numMats[key];
    const cv = document.createElement('canvas'); cv.width = cv.height = 256;
    drawNumber(cv, label, number, color);
    const tex = new THREE.CanvasTexture(cv);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; tex.wrapS = THREE.RepeatWrapping;
    const m = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.8, metalness: 0, transparent: true, alphaTest: 0.3, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    m.onBeforeCompile = (sh) => { sh.uniforms.looseFit = { value: 1 }; sh.vertexShader = LOOSE + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n transformed += looseCloth(position, normal);'); };
    m.userData = { cv, label, number, color };
    return (numMats[key] = m);
  }
  function redrawNumbers() {                                      // the display font may arrive after the first drawing
    for (const k in numMats) { const u = numMats[k].userData; drawNumber(u.cv, u.label, u.number, u.color); numMats[k].map.needsUpdate = true; }
    for (const k in batSkins) { paintBat(batSkins[k].image, k); batSkins[k].needsUpdate = true; }
  }
  if (document.fonts) {
    if (document.fonts.ready) document.fonts.ready.then(redrawNumbers);
    if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', redrawNumbers);
  }

  const cloth = (color) => mats['c' + color] || (mats['c' + color] = new THREE.MeshStandardMaterial({ color, roughness: 0.92, metalness: 0 }));
  const shade2 = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
  // where the cloth of the cap is: az round the head from the front, t from the rim (0) to the button (1)
  function capPoint(rx, rz, cz, az, t) {
    const c = Math.cos(az), front = Math.max(0, c), back = Math.max(0, -c), rim = -0.074 + 0.012 * front - 0.020 * back, top = 0.0165;
    const ph = t * Math.PI / 2, sq = 0.62 + 0.10 * back, k = Math.pow(Math.max(0, Math.cos(ph)), sq), h = Math.pow(Math.sin(ph), 0.96 + 0.14 * front);
    const n = 1 + 0.018 * Math.sin(ph * 2) * front;
    return [Math.sin(az) * (rx + 0.0075) * k * n, rim + (top - rim) * h, cz + c * (rz + (c > 0 ? 0.0085 : 0.0065)) * k * n - 0.004 * h];
  }
  function capCrown(rx, rz, cz) {
    const nu = 72, nv = 22, P = [], C = [], ix = [];
    for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const az = i / nu * Math.PI * 2, t = Math.pow(j / nv, 0.9), q = capPoint(rx, rz, cz, az, t), sm = Math.abs(((az / (Math.PI / 3)) % 1 + 1) % 1 - 0.0), d = Math.min(sm, 1 - sm);
      const seam = Math.max(0, 1 - d / 0.055), band = t < 0.10 ? 1 : 0, w = 1 - 0.010 * seam;
      P.push(q[0] * w, q[1], cz + (q[2] - cz) * w); const v = (1 - 0.34 * seam) * (band ? 0.90 : 1) * (j === 0 ? 0.55 : 1); C.push(v, v, v);
      if (i && j) { const a = j * (nu + 1) + i, w2 = nu + 1; ix.push(a - w2 - 1, a - w2, a, a - w2 - 1, a, a - 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  }
  function capPeak(rx, rz, cz) {
    const P = [], C = [], ix = [], nu = 28, nv = 8, W = 1.16;
    for (const side of [0, 1]) for (let j = 0; j <= nv; j++) for (let i = 0; i <= nu; i++) {
      const u = i / nu * 2 - 1, az = u * W, b = capPoint(rx, rz, cz, az, 0.0), v = j / nv, L = 0.066 * Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.6)), 0.55);
      const x = b[0] * (1 + 0.10 * v * (1 - Math.abs(u))), z = b[2] + L * v, th = side ? -0.0022 : 0.0008;
      const bend = -0.55 * x * x / 0.09 * 0.115 * (0.35 + 0.65 * v) * 10 * 0.36;                              // the curve worn into it
      P.push(x, b[1] + 0.003 + th - 0.17 * L * v - 1.6 * L * v * v * 0.12 + bend * v, z);
      const ring = side ? 0 : Math.pow(Math.abs(Math.sin(v * Math.PI * 5)), 14) * 0.16, c = side ? 0.42 : (1 - ring) * (j === nv ? 0.8 : 1); C.push(c, c, c);
      if (i && j) { const o = side * (nu + 1) * (nv + 1), a = o + j * (nu + 1) + i, w = nu + 1; if (!side) ix.push(a - w - 1, a, a - w, a - w - 1, a - 1, a); else ix.push(a - w - 1, a - w, a, a - w - 1, a, a - 1); }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  }
  const capMat = (c) => mats['cap' + c] || (mats['cap' + c] = new THREE.MeshStandardMaterial({ color: c, vertexColors: true, roughness: 0.88, metalness: 0, side: THREE.DoubleSide }));
  // the side's badge: a stitched shield in its own colours
  function crestMat(kit) {
    const a = kit.shirt, b = kit.trim || '#f0e8d0', key = 'crest' + a + b; if (mats[key]) return mats[key];
    const cv = document.createElement('canvas'); cv.width = 96; cv.height = 112; const g = cv.getContext('2d');
    const shield = (k) => { g.beginPath(); g.moveTo(48 - 40 * k, 56 - 46 * k); g.quadraticCurveTo(48, 56 - 58 * k, 48 + 40 * k, 56 - 46 * k); g.lineTo(48 + 40 * k, 56 + 6 * k); g.quadraticCurveTo(48 + 34 * k, 56 + 40 * k, 48, 56 + 52 * k); g.quadraticCurveTo(48 - 34 * k, 56 + 40 * k, 48 - 40 * k, 56 + 6 * k); g.closePath(); };
    g.fillStyle = b; shield(1); g.fill(); g.fillStyle = a; shield(0.84); g.fill(); g.save(); shield(0.84); g.clip(); g.fillStyle = b; g.fillRect(0, 62, 96, 9); g.fillRect(43, 71, 10, 50);
    g.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 7.5 : 17; g.lineTo(48 + Math.cos(an) * rr, 38 + Math.sin(an) * rr); } g.closePath(); g.fill(); g.restore();
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return (mats[key] = new THREE.MeshStandardMaterial({ map: t, transparent: true, alphaTest: 0.35, roughness: 0.75, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
  }

  function headgear(kit, H) {
    const g = new THREE.Group();                                  // origin at the top of the skull, +Z the face
    const add = (ge, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(ge, m); o.position.set(x || 0, y || 0, z || 0); if (sx) o.scale.set(sx, sy, sz); g.add(o); return o; };
    const rx = H.rx, rz = H.rz, cz = H.cz;
    if (kit.head === 'helmet') {
      const shell = kit.helmet || kit.shirt, m = mats['gl' + shell] || (mats['gl' + shell] = new THREE.MeshStandardMaterial({ color: shell, roughness: 0.27, metalness: 0.05, side: THREE.DoubleSide }));
      const steel = mats.steel || (mats.steel = new THREE.MeshStandardMaterial({ color: '#8d9298', roughness: 0.32, metalness: 0.85 })), dark = flat('#14171a'), tr = flat(kit.trim || '#e8e6df');
      const X = rx + 0.030, Y = 0.128, Z = rz + 0.032, cy = -0.098;
      // the shell: a dome pressed with a raised centre panel, cut lower over the ears and the back of the neck
      add(geo('hshell', () => {
        const g0 = new THREE.SphereGeometry(1, 40, 22, 0, Math.PI * 2, 0, Math.PI * 0.80), p = g0.attributes.position, v = new V3();
        for (let i = 0; i < p.count; i++) {
          v.fromBufferAttribute(p, i); const az = Math.atan2(v.x, v.z), front = Math.max(0, Math.cos(az)), aa = Math.abs(az);
          const low = aa < 0.95 ? 0.02 : aa < 1.25 ? 0.02 - (aa - 0.95) / 0.30 * 0.62 : -0.60 + 0.10 * (aa - 1.25);          // the cut line round the head
          if (v.y < low) { const rr = Math.sqrt(Math.max(0.0001, 1 - low * low)), h = Math.hypot(v.x, v.z) || 1; v.set(v.x / h * rr, low, v.z / h * rr); }
          const flare = v.y < 0 ? 1 + 0.05 * -v.y : 1, ridge = 1 + 0.028 * (1 - Math.min(1, Math.max(0, (Math.abs(v.x) - 0.30) / 0.05))) * Math.max(0, v.y);
          p.setXYZ(i, v.x * flare * ridge, v.y * ridge, v.z * flare * ridge + 0.02 * front * (v.y < 0.2 ? 1 : 0));
        }
        g0.computeVertexNormals(); return g0; }), m, 0, cy, cz, X, Y, Z);
      const peak = add(geo('hpeak', () => { const P = [], ix = [], n = 18; for (let i = 0; i <= n; i++) { const a = (i / n - 0.5) * 2.0, s = Math.sin(a), c = Math.cos(a), k = 0.40 * Math.pow(Math.cos(a * 1.35 > 1.57 ? 1.57 : a * 1.35 < -1.57 ? -1.57 : a * 1.35), 0.7); P.push(s * 1.0, 0.10, c, s * 1.05, 0.02 - k * 0.12, c * 1.0 + k, s * 1.05, -0.03 - k * 0.12, c * 1.0 + k, s * 1.0, 0.03, c); if (i) for (let j = 0; j < 3; j++) { const q = (i - 1) * 4 + j; ix.push(q, q + 1, q + 4, q + 1, q + 5, q + 4); } } const g0 = new THREE.BufferGeometry(); g0.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g0.setIndex(ix); g0.computeVertexNormals(); return g0; }), m, 0, cy, cz, X, Y, Z); peak.castShadow = true;
      // vents over the crown and beside the temples
      for (const s of [-1, 1]) for (let k = 0; k < 3; k++) { const a = 0.52 + k * 0.30, x = s * 0.36; const o = add(sphere('vent', 1, 8, 6), dark, x * X, cy + Math.sin(a) * 0.95 * Y, cz + Math.cos(a) * 0.93 * Z, 0.0055, 0.0045, 0.015); o.rotation.x = -(Math.PI / 2 - a) + Math.PI / 2; }
      // the grille: steel rods, bowed round the face from ear to ear, with two uprights
      const rod = (key, pts, rad) => add(geo(key, () => new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 22, rad, 5, false)), steel, 0, 0, 0);
      const arc = (y, out) => { const o = []; for (let i = 0; i <= 10; i++) { const a = (i / 10 - 0.5) * 2.75; o.push(new V3(Math.sin(a) * (X + 0.002), y + 0.006 * Math.abs(Math.sin(a)), cz + Math.cos(a) * (Z + out) * (Math.cos(a) > 0 ? 1 : 0.6))); } return o; };
      [[-0.128, 0.030], [-0.152, 0.036], [-0.176, 0.038], [-0.200, 0.034], [-0.222, 0.024]].forEach((q, k) => rod('grb' + k, arc(q[0], q[1]), k === 0 || k === 4 ? 0.0032 : 0.0025));
      for (const s of [-1, 1]) rod('gru' + s, [[-0.118, 0.026], [-0.152, 0.037], [-0.176, 0.039], [-0.200, 0.035], [-0.224, 0.023]].map((q) => new V3(s * 0.034, q[0], cz + (Z + q[1]) * 0.94)), 0.0025);
      for (const s of [-1, 1]) add(sphere('bolt', 0.006, 8, 6), steel, s * (X + 0.002), -0.140, cz + 0.022);
      const bd = add(sphere('capbadge', 1, 12, 8), tr, 0, cy + 0.42 * Y, cz + Z * 0.955, 0.015, 0.018, 0.004); bd.rotation.x = -0.45;
    } else if (kit.head === 'hat') {
      const fk = 'felt' + (kit.hat || ''), m = mats[fk] || (mats[fk] = new THREE.MeshStandardMaterial({ color: kit.hat || '#f1eee4', roughness: 0.95, side: THREE.DoubleSide }));
      // a soft felt: the brim dips at the front and the sides turn down a little, the crown rounds over
      add(geo('hatbrim', () => { const g0 = new THREE.RingGeometry(0.62, 1, 36, 5); g0.rotateX(-Math.PI / 2); const p = g0.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), q = Math.max(0, Math.hypot(x, z) - 0.62) / 0.38; p.setY(i, -q * q * (0.55 + 0.9 * Math.abs(x) + 0.5 * Math.max(0, z))); } g0.computeVertexNormals(); return g0; }), m, 0, -0.068, cz, rx + 0.082, 0.016, rz + 0.078);
      add(geo('hatcrown', () => new THREE.LatheGeometry([[1.0, 0], [1.0, 0.25], [0.975, 0.55], [0.92, 0.80], [0.80, 0.95], [0.60, 1.0], [0.30, 0.965], [0, 0.94]].map((q) => new THREE.Vector2(q[0], q[1])), 28)), m, 0, -0.072, cz, rx + 0.012, 0.094, rz + 0.012);
      add(cyl('band', 1.0, 1.0, 1, 16), flat(kit.hat ? '#0c0e11' : '#3a3f46'), 0, -0.060, cz, rx + 0.014, 0.022, rz + 0.014);
    } else if (kit.head === 'cap') {
      // a team cap, cut like the real thing: six panels sewn to a button, stiff behind the badge, soft at the back, a curved peak
      const col = kit.cap || shade2(kit.shirt, 0.92), m = capMat(col);
      add(geo('capcrown', () => capCrown(rx, rz, cz)), m); add(geo('cappeak', () => capPeak(rx, rz, cz)), m);
      add(sphere('capbtn', 0.0065, 8, 6), capMat(kit.trim), 0, 0.0175, cz - 0.004, 1, 0.55, 1);
      add(geo('capcrest', () => { const c = capPoint(rx, rz, cz, 0, 0.36), G0 = new THREE.PlaneGeometry(0.036, 0.040, 6, 4), p = G0.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), t = 0.36 + p.getY(i) / 0.072, q = capPoint(rx, rz, cz, x / (rx * 1.02), t); p.setXYZ(i, q[0] * 1.012, q[1], cz + (q[2] - cz) * 1.014); } G0.computeVertexNormals(); return G0; }), crestMat(kit));
    }
    return g;
  }

  const capsule = (key, ...a) => geo('k' + key, () => new THREE.CapsuleGeometry(...a));
  // A batting pad, moulded in one piece: canes down the shin, three rolls across the knee, a flared top, wings round
  // the calf, and straps behind. Origin at the knee, +Y up the thigh, +Z the front of the leg.
  function padShell() {
    const P = [], C = [], ix = [], nu = 48, nv = 44, y0 = -0.405, y1 = 0.215;
    for (let j = 0; j <= nv; j++) {
      const v = j / nv, y = y0 + (y1 - y0) * v, knee = Math.exp(-Math.pow((y - 0.035) / 0.075, 2)), shin = 1 - Math.min(1, Math.max(0, (y + 0.07) / 0.03)), top = Math.max(0, (y - 0.10) / 0.115);
      const rx = 0.071 + 0.016 * Math.min(1, v * 1.8) + 0.010 * knee - 0.004 * top, rz = 0.072 + 0.012 * Math.min(1, v * 2) + 0.024 * knee + 0.016 * top * top, wrap = 1.95 - 0.55 * Math.max(0, y > 0.09 ? (y - 0.09) / 0.125 : 0) - 0.25 * Math.max(0, 1 - v * 8);
      for (let i = 0; i <= nu; i++) {
        const u = i / nu * 2 - 1, a = u * wrap, au = Math.abs(a);
        let h = 0, ao = 1;
        if (au < 1.12) {                                         // the padded front
          const cane = Math.pow(Math.abs(Math.cos(a * 3.5 / 1.12 * Math.PI / 2 * 1.0)), 0.45), roll = Math.pow(Math.abs(Math.sin((y + 0.045) / 0.052 * Math.PI)), 0.45), inRoll = y > -0.045 && y < 0.111 ? 1 : 0;
          const f = inRoll ? roll : y > 0.1 ? 0.75 : cane; h = 0.007 + 0.012 * f; ao = 0.60 + 0.40 * f; const e = Math.min(1, (1.12 - au) / 0.10); h *= Math.sqrt(e); ao *= 0.75 + 0.25 * e;
        } else ao = 0.92;
        const end = Math.min(1, v * 26, (1 - v) * 20); h *= Math.sqrt(end);
        P.push(Math.sin(a) * (rx + h), y - (v < 0.06 ? 0.022 * (1 - Math.cos(a)) * -1 : 0), 0.006 + Math.cos(a) * (rz + h)); C.push(ao, ao, ao * 0.985);
        if (i && j) { const q = j * (nu + 1) + i, w = nu + 1; ix.push(q - w - 1, q - w, q, q - w - 1, q, q - 1); }
      }
    }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(C, 3)); g.setIndex(ix); g.computeVertexNormals(); return g;
  }
  function pad(tint) {
    const g = new THREE.Group(), col = tint || '#f1efe6';
    const m = mats['pad' + col] || (mats['pad' + col] = new THREE.MeshStandardMaterial({ color: col, vertexColors: true, roughness: 0.62, metalness: 0, side: THREE.DoubleSide })), strap = flat('#e2dfd4');
    g.add(new THREE.Mesh(geo('padshell', padShell), m));
    for (const [y, rx, rz] of [[-0.31, 0.077, 0.074], [-0.16, 0.086, 0.084], [0.10, 0.090, 0.092]]) { const o = new THREE.Mesh(geo('padstrap', () => new THREE.CylinderGeometry(1, 1, 1, 14, 1, true, Math.PI * 0.55, Math.PI * 0.9)), strap); o.material.side = THREE.DoubleSide; o.position.set(0, y, 0.004); o.scale.set(rx, 0.026, rz); g.add(o); }
    return g;
  }

  // The bat is a real bat shape (see tools/cook/cook_bat.py) wearing a skin painted here: willow, a rubber
  // grip with a band in the side's colour, and the game's own sticker. Left half of the image is the face,
  // right half the back; the knob is at the top.
  let batGeo = null;
  const batSkins = {};
  function paintBat(cv, trim) {
    const g = cv.getContext('2d'), W = 128, H = cv.height, hy = Math.round(H * 0.325);
    const c = new THREE.Color(trim), ink = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b > 0.3 ? '#12211b' : '#f6f2e4';
    const fam = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
    for (let side = 0; side < 2; side++) {
      g.save(); g.translate(side * W, 0);
      g.beginPath(); g.rect(0, 0, W, H); g.clip();
      const wood = g.createLinearGradient(0, 0, W, 0);
      wood.addColorStop(0, '#d9c08a'); wood.addColorStop(0.5, side ? '#e3cd9b' : '#eedcae'); wood.addColorStop(1, '#d9c08a');
      g.fillStyle = wood; g.fillRect(0, 0, W, H);
      for (let i = 0; i < 24; i++) {                              // grain running down the blade
        const x = 5 + (i * 37) % 118;
        g.strokeStyle = 'rgba(138,98,48,' + (0.05 + (i % 5) * 0.022) + ')'; g.lineWidth = 0.6 + (i % 3) * 0.45;
        g.beginPath(); g.moveTo(x, hy); g.bezierCurveTo(x + (i % 4) - 1.5, hy + 110, x - (i % 3) + 1, hy + 230, x + (i % 5) - 2, H); g.stroke();
      }
      // sticker
      g.fillStyle = trim;
      if (side === 0) {
        g.beginPath(); g.moveTo(14, hy + 14); g.lineTo(W - 14, hy + 14); g.lineTo(W - 14, hy + 92); g.lineTo(14, hy + 118); g.closePath(); g.fill();
        g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle';
        g.font = '900 30px ' + fam; g.fillText('TOP', W / 2, hy + 36);
        g.font = '800 17px ' + fam; g.fillText('OF OFF', W / 2, hy + 62);
        g.fillStyle = trim; g.fillRect(14, hy + 128, W - 28, 5);
      } else {
        g.beginPath(); g.moveTo(34, hy + 22); g.lineTo(W - 34, hy + 22); g.lineTo(W - 34, hy + 236); g.lineTo(W / 2, hy + 262); g.lineTo(34, hy + 236); g.closePath(); g.fill();
        g.save(); g.translate(W / 2, hy + 132); g.rotate(-Math.PI / 2);
        g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 40px ' + fam; g.fillText('TOP OF OFF', 0, 2);
        g.restore();
        g.fillStyle = trim; g.fillRect(34, H - 46, W - 68, 6); g.fillRect(34, H - 34, W - 68, 3);
      }
      // handle: rubber grip with a band in the side's colour
      g.fillStyle = '#1f2227'; g.fillRect(0, 0, W, hy);
      g.fillStyle = trim; g.fillRect(0, hy * 0.34, W, hy * 0.32);
      g.strokeStyle = 'rgba(0,0,0,0.28)'; g.lineWidth = 1;
      for (let y = 3; y < hy; y += 5) { g.beginPath(); g.moveTo(0, y); g.lineTo(W, y); g.stroke(); }
      g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, hy - 3, W, 3);
      g.restore();
    }
  }
  function batSkin(trim) {
    if (batSkins[trim]) return batSkins[trim];
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 512;
    paintBat(cv, trim);
    const tex = new THREE.CanvasTexture(cv);
    tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
    return (batSkins[trim] = tex);
  }
  function batMesh(trim) {
    const bat = new THREE.Group();                                // origin at the grip, +Y towards the toe, +Z the face
    if (batGeo) {
      const key = 'bat' + trim;
      bat.add(new THREE.Mesh(batGeo, mats[key] || (mats[key] = new THREE.MeshStandardMaterial({ map: batSkin(trim), roughness: 0.5, metalness: 0 }))));
      return bat;
    }
    const handle = new THREE.Mesh(cyl('handle', 0.017, 0.017, 0.30, 8), flat('#2d3a52'));
    const blade = new THREE.Mesh(boxG(0.108, 0.57, 0.04), flat('#e6cf9c')); blade.position.y = 0.435;
    const spine = new THREE.Mesh(boxG(0.06, 0.5, 0.03), flat('#d9bf86')); spine.position.set(0, 0.43, -0.03);
    const sticker = new THREE.Mesh(boxG(0.11, 0.12, 0.042), flat(trim)); sticker.position.y = 0.26;
    bat.add(handle, blade, spine, sticker);
    return bat;
  }
  // a single static mesh out of a GLB (props such as the bat)
  function readStatic(buf) {
    const { doc, accessor } = parseGlb(buf);
    const pr = doc.meshes[0].primitives[0], g = new THREE.BufferGeometry();
    for (const [name, key] of [['position', 'POSITION'], ['normal', 'NORMAL'], ['uv', 'TEXCOORD_0']]) {
      if (pr.attributes[key] === undefined) continue;
      const a = accessor(pr.attributes[key]);
      g.setAttribute(name, new THREE.BufferAttribute(a.array, a.size, a.normalized));
    }
    if (pr.indices !== undefined) g.setIndex(new THREE.BufferAttribute(accessor(pr.indices).array, 1));
    return g;
  }

  // ------------------------------------------------------------------ the rig
  const t1 = new V3(), t2 = new V3(), t3 = new V3(), t4 = new V3();
  const lean = new V3(), sx = new V3(), fw = new V3(), hxv = new V3(), pole = new V3(), hipsFwd = new V3();
  const S_ = new V3(), J_ = new V3(), E_ = new V3(), T_ = new V3(), W_ = new V3(), n_ = new V3(), o_ = new V3();
  const cupN = new V3(), cupD = new V3();
  const hDir = new V3(), bN = new V3(), cV = new V3(), d1 = new V3(), aV = new V3(), fDir = new V3();
  const qChest = new Quat(), qPelvis = new Quat(), qYaw = new Quat(), qHead = new Quat(), qa = new Quat(), qb = new Quat(), qc = new Quat(), qd = new Quat();
  const qU = new Quat(), qF = new Quat(), qH = new Quat(), qN = new Quat(), qI = new Quat();
  const eul = new THREE.Euler(), mtx = new M4();
  const PELVIS_FOLLOW = 0.45, HEAD_MAX = 1.35;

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
      const skel = new THREE.Skeleton(P.jointIds.map((i) => list[i]).concat(tw), P.inverses);
      const colours = {
        skin: skinMat(kit.skin), shirt: tinted(kit.shirt, Object.assign({ type: 0, color2: kit.trim }, kit.design, { trim: kit.trim }), 1), sleeve: kit.sleeves ? tinted(kit.undershirt || kit.shirt) : hidden(),
        pants: tinted(kit.pants || kit.shirt, kit.design ? { type: 7, color2: kit.trim } : null, kit.pads ? 2.35 : 3), shoes: kit.shoes ? leather(kit.shoes) : shoeMat(), gloves: kit.gloves ? leather(kit.gloveColor || '#f1eee4') : hidden(), hands: kit.gloves ? hidden() : skinMat(kit.skin), eyes: eyeOf('brown'), number: hidden(), brows: hairMat('#17120f', 5, { sub: 2, cut: 0.52 }), lashes: hairMat('#0c0908', 6, { cut: 0.25 }),
      };
      this.flesh = bodyFor(P, null); this.lod = 0;
      const mesh = this.mesh = new THREE.SkinnedMesh(this.flesh.lods[0], P.parts.map((n) => colours[n] || hidden()));
      mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
      body.add(root, mesh);
      mesh.bind(skel, new M4());
      this.Rw = list.map(() => new Quat()); this.Pw = list.map(() => new V3()); this.stamp = new Int32Array(list.length); this.frame = 0;
      const I = P.idx;
      // equipment
      const head = list[I.head], hq = P.R0[I.head].clone().invert();
      const gear = headgear(kit, P.head);
      gear.position.set(0, P.head.top, 0).sub(P.P0[I.head]).applyQuaternion(hq); gear.quaternion.copy(hq);
      head.add(gear); this.gear = gear;
      if (kit.pads) {
        for (const side of ['L', 'R']) {
          const A = I[side], pd = pad();
          t1.subVectors(P.P0[A.shin], P.P0[A.foot]).normalize();                       // up the shin
          t2.set(0, 0, 1).addScaledVector(t1, -t1.z).normalize();
          t3.crossVectors(t1, t2);
          qa.setFromRotationMatrix(mtx.makeBasis(t3, t1, t2));
          pd.quaternion.copy(P.R0[A.shin]).invert().multiply(qa);
          list[A.shin].add(pd);
        }
      }
      if (kit.bat) { this.bat = batMesh(kit.trim); body.add(this.bat); }
      this.kit = kit;
      this.cur = CK.newPose(); this.tgt = CK.newPose();
      this.eL = new V3(); this.eR = new V3();
      this.fresh = true; this.phase = Math.random() * 6; this.seed = Math.random() * 10;
      this.blob = null;
      this.gripL = 0.35; this.gripR = 0.35; this.fingersL = null; this.fingersR = null; this.faded = false;
    }

    // Share the turn of each arm out along it, whatever has just posed the bones: the game's own arms or a captured clip.
    wring() {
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
      this.body.traverse((o) => {
        if (!o.isMesh) return;
        if (on) { o.userData.solid = o.material; o.material = Array.isArray(o.material) ? o.material.map(ghost) : ghost(o.material); }
        else if (o.userData.solid) { o.material = o.userData.solid; o.userData.solid = null; }
      });
    }
    setLook(lk) {
      const wasFaded = this.faded;
      if (wasFaded) this.setFade(false);
      this.look = lk;
      const M = this.mesh.material, parts = this.proto.parts, kit = this.kit;
      const put = (name, m) => { const i = parts.indexOf(name); if (i >= 0) M[i] = m; };
      put('skin', skinMat(lk.skin, lk.beard, lk.photo)); if (!kit.gloves) put('hands', skinMat(lk.skin, lk.beard, lk.photo));
      put('sleeve', lk.sleeves ? tinted(kit.undershirt || kit.shirt) : hidden());
      const H = this.proto.head, hs = lk.hair === undefined ? 0 : lk.hair, hc = lk.hairColor || '#15110e';
      // under a cap only the sides and back show; under a helmet next to nothing
      const cap = kit.head === 'cap' ? { capY: H.top - 0.080, capS: 0.17, capZ: H.cz, cap: 1 } : kit.head === 'helmet' ? { capY: H.top - 0.150, capS: 0.35, capZ: H.cz, cap: 2 } : kit.head === 'hat' ? { capY: H.top - 0.074, capS: 0, capZ: H.cz, cap: 3 } : {};
      for (let i = 0; i < 5; i++) put('hair' + i, i === hs ? hairMat(hc, i, cap) : hidden());
      const br = (lk.brow || 0) % 2; put('brows', br ? hidden() : hairMat(hc, 5, { sub: 2, cut: 0.52 })); put('brows1', br ? hairMat(hc, 5, { sub: 3, cut: 0.52 }) : hidden()); put('eyes', eyeOf(lk.eyes || 'brown'));
      put('number', lk.number ? numberMat(lk.label || '', lk.number, kit.numberColor || kit.trim) : hidden());
      this.setBuild(lk.h || 1, lk.w || 1);
      this.setShape(lk.shape);
      if (this.numFlip) { this.numFlip = false; this.flipNumber(true); }
      if (wasFaded) this.setFade(true);
    }
    // a mirrored figure (a left-hander) would wear his name backwards: turn the panel's picture round
    flipNumber(on) {
      on = !!on;
      if (on === !!this.numFlip) return;
      this.numFlip = on;
      const m = this.mesh.material[this.proto.parts.indexOf('number')];
      if (m && m.map) { m.map.repeat.x = on ? -1 : 1; m.map.offset.x = on ? 1 : 0; }
    }
    // height and width of this player relative to the model (1 = as modelled)
    setBuild(height, width) { this.body.scale.set(width, height, width); }
    // build and face: { heavy: 0.4, noseWide: 0.7, ... } (shape keys by name, 0..1 or a little over)
    setShape(shape) {
      this.shape = shape; if (this.expr) this.express(null);
      this.flesh = bodyFor(this.proto, shape); this.lod = -1; this.setDetail(0);
    }
    // how finely he is drawn: 0 close to, 1 across the pitch, 2 in the deep
    setDetail(l) {
      l = Math.min(l, this.flesh.lods.length - 1);
      if (l === this.lod) return;
      this.lod = l; this.mesh.geometry = this.flesh.lods[l];
    }
    // the face: { blink, smile, shout } 0..1. Only worked out for someone the camera is close to.
    express(e) {
      const B = this.flesh, M = this.proto.morphs; if (!B || !M) return;
      const key = e ? ['blink', 'smile', 'shout'].map((k) => Math.round((e[k] || 0) * 20)).join() : '';
      if (key === B.face || (!key && !B.face)) return;
      const a = B.pos.array; let lo = 1e9, hi = 0;
      for (const k of ['blink', 'smile', 'shout']) { const m = M[k]; if (!m) continue; for (let q = 0; q < m.idx.length; q++) { const o = m.idx[q] * 3; a[o] = B.base[o]; a[o + 1] = B.base[o + 1]; a[o + 2] = B.base[o + 2]; if (o < lo) lo = o; if (o > hi) hi = o; } }
      if (e) for (const k of ['blink', 'smile', 'shout']) { const m = M[k], w = e[k]; if (!m || !w) continue; const s = m.scale * w; for (let q = 0; q < m.idx.length; q++) { const o = m.idx[q] * 3; a[o] += m.d[q * 3] * s; a[o + 1] += m.d[q * 3 + 1] * s; a[o + 2] += m.d[q * 3 + 2] * s; } }
      B.face = key; this.expr = e;
      if (hi > lo) { B.pos.clearUpdateRanges(); B.pos.addUpdateRange(lo, hi + 3 - lo); B.pos.needsUpdate = true; }
    }
    // Look at a point (body space): the head does most of it and the neck helps, no further than a neck goes. Call after
    // the pose. With no point he just holds his head up. w: how completely, k: how quickly the head comes round.
    gaze(at, w, dt, k) {
      const I = this.proto.idx, P = this.proto, H = I.head;
      this.frame++; for (let b = I.hips; b >= 0; b = P.parent[b]) this.stamp[b] = this.frame;
      this.Rw[I.hips].copy(this.bones[I.hips].quaternion); this.Pw[I.hips].copy(this.bones[I.hips].position);
      this.ensure(I.chest); this.ensure(H);
      qa.copy(this.Rw[I.chest]).multiply(qI.copy(P.R0[I.chest]).invert());                      // the chest's turn from rest: the frame the neck works in
      qb.copy(qa).invert();
      if (at) t1.set(at.x - this.Pw[H].x, at.y - this.Pw[H].y - 0.09, at.z - this.Pw[H].z); else { t1.set(0, 0, 1).applyQuaternion(qa); t1.y = -0.03; }
      t1.normalize().applyQuaternion(qb);
      const yaw = clamp(Math.atan2(t1.x, t1.z), -1.25, 1.25), pit = clamp(-Math.asin(clamp(t1.y, -1, 1)), -0.85, 0.75), g = this.gz || (this.gz = { y: 0, p: 0, w: 0, on: false });
      const e = this.fresh || dt <= 0 || !g.on ? 1 : 1 - Math.exp(-dt * (k || 9)); g.on = true;
      g.y += (yaw - g.y) * e; g.p += (pit - g.p) * e;
      eul.set(g.p, g.y, 0, 'YXZ'); qc.setFromEuler(eul).premultiply(qa);                          // the head's wanted turn from rest
      for (const [i, s] of [[I.neck.length ? I.neck[I.neck.length - 1] : -1, 0.4], [H, 1]]) {
        if (i < 0 || i === I.chest) continue;
        qd.copy(this.Rw[i]).multiply(qI.copy(P.R0[i]).invert());                                  // as it is now
        this.drive(i, qd.slerp(qc, w * s));
      }
    }

    step(dt, k) {
      CK.followPose(this, dt, k);
      this.apply(this.cur);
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
      lean.copy(p.lean).normalize();
      sx.set(Math.cos(p.twist), 0, -Math.sin(p.twist)); sx.addScaledVector(lean, -sx.dot(lean)).normalize();
      fw.crossVectors(sx, lean);
      qChest.setFromRotationMatrix(mtx.makeBasis(sx, lean, fw));
      qYaw.setFromAxisAngle(UP, p.hipTwist);
      qPelvis.copy(qYaw).slerp(qChest, PELVIS_FOLLOW);
      hxv.set(Math.cos(p.hipTwist), 0, -Math.sin(p.hipTwist));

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
      const cup = batOn ? 0 : smooth((0.27 - p.handL.distanceTo(p.handR)) / 0.1) * 0.85;
      if (cup > 0) {
        this.ensure(I.chest);
        cupN.addVectors(p.handL, p.handR).multiplyScalar(0.5);
        const high = cupN.y > this.Pw[I.chest].y + 0.02;
        cupN.sub(this.Pw[I.chest]).normalize().multiplyScalar(0.6).addScaledVector(fw, 0.8).normalize();
        cupD.copy(lean).multiplyScalar(high ? 1 : -1);
        cupD.addScaledVector(cupN, -cupD.dot(cupN)).normalize();
      }

      for (let s = 0; s < 2; s++) {
        const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1, hand = s === 0 ? p.handL : p.handR, e = s === 0 ? this.eL : this.eR;
        let armUp = 0;
        // collarbone: lift and reach with the arm
        if (A.clav >= 0) {
          qa.multiplyQuaternions(qChest, P.R0[A.clav]);
          this.jointPos(A.clav, t3);
          S_.copy(P.localP[A.uarm]).applyQuaternion(qa).add(t3);
          t4.subVectors(hand, S_); const dl = t4.length() || 1;
          const up = t4.dot(lean) / dl, fo = t4.dot(fw) / dl;
          armUp = clamp(up, 0, 1);
          qb.setFromAxisAngle(fw, sg * 0.42 * clamp(up + 0.15, 0, 1));
          qc.setFromAxisAngle(lean, -sg * 0.22 * clamp(fo, -0.4, 1));
          qa.copy(qb).multiply(qc).multiply(qChest);
          this.drive(A.clav, qa);
        }
        this.jointPos(A.uarm, S_);
        // the elbow hangs down and behind, unless the arm is reaching across the chest: then it has to come round in front of it
        t4.subVectors(hand, S_); const over = smooth(clamp((-0.02 - t4.dot(sx) * sg) / 0.24, 0, 1));
        pole.copy(sx).multiplyScalar(0.45 * sg * (1 - 0.6 * over)).addScaledVector(lean, -1 + 0.35 * over).addScaledVector(fw, -0.55 + 1.45 * over);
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
        if (cup > 0) o_.lerp(cupD, cup).normalize();
        W_.copy(hand).addScaledVector(o_, -A.palmLen * 0.78);
        if (grip > 0) {
          // hands on a handle: wrists, forearm and elbow all follow from it (arms.js)
          const M = CK.Arms, m = (this.hold || (this.hold = [{ e: new V3(), f: 0, on: -9 }, { e: new V3(), f: 0, on: -9 }]))[s], hint = s === 0 ? p.elbL : p.elbR, told = hint.lengthSq() > 0.04, known = !this.fresh && m.on === this.posed - 1;
          if (s === 0 || !this.held) { M.body(p); this.held = true; }
          const ph = s === 0 ? p.phL : p.phR, len = Math.min(1, hint.length()), alone = Math.max(0, (s === 0 ? p.handR : p.handL).distanceTo(p.batG) - 0.14) > 0.03;
          // follow the stroke's own idea of where the elbow goes as it takes hold, from wherever the elbow is now
          if (told) { el_.copy(hint).multiplyScalar(1 / hint.length()); if (known && len < 1) el_.multiplyScalar(len).addScaledVector(m.e, 1 - len).normalize(); } else if (known) el_.copy(m.e);
          const f0 = told ? (known ? m.f + (ph - m.f) * len : ph) : m.f;
          M.aim(s, hand, hDir, bN, S_, M.C, told || known ? el_ : null, told ? 1.2 + 2.6 * len : 1.4, f0, told || known ? 2.0 : 0, alone && !told);
          if (told || known) M.solve(M.psiOf(el_), f0, true, told ? 3 : 5); else M.solve(0, 0, false, 6);
          M.cost(M.out.psi, M.out.phi, true); const o = M.out;
          // an elbow does not jump: at most so far round in one frame
          if (known) { const c = clamp(o.e.dot(m.e), -1, 1), an = Math.acos(c), df = clamp(o.phi - m.f, -0.16, 0.16), MAX = 0.42; if (an > MAX || Math.abs(o.phi - m.f) > 0.16) { if (an > MAX) { t4.copy(o.e).addScaledVector(m.e, -c); if (t4.lengthSq() < 1e-4) t4.crossVectors(m.e, UP); t4.normalize(); el_.copy(m.e).multiplyScalar(Math.cos(MAX)).addScaledVector(t4, Math.sin(MAX)); } else el_.copy(o.e); M.cost(M.psiOf(el_), m.f + df, true); } }
          m.e.copy(o.e); m.f = o.phi; m.on = this.posed; (this.strain || (this.strain = []))[s] = { dev: o.dev, flex: o.flex, pro: o.pro, phi: o.phi, slip: o.slip, gam: o.gam, rot: o.rot, q: o.q };
          basisQuat(o.a, o.d, qG).multiply(qI.copy(A.H0).invert());          // the hand's turn from rest
          if (grip < 1) { pole.normalize().lerp(o.e, grip); W_.lerp(o.W, grip); } else { pole.copy(o.e); W_.copy(o.W); }
        }
        n_.copy(ik(S_, W_, A.l1, A.l2, pole, J_, E_));
        if (batOn && this.hold) {
          // the same limit as he takes a hand off the bat or puts it back
          const m = this.hold[s], was = m.pd || (m.pd = new V3()), c = clamp(was.dot(n_), -1, 1), an = Math.acos(c); if (!this.fresh && m.pn === this.posed - 1 && an > 0.45) { t4.copy(n_).addScaledVector(was, -c); if (t4.lengthSq() < 1e-4) t4.crossVectors(was, UP); t4.normalize(); el_.copy(was).multiplyScalar(Math.cos(0.45)).addScaledVector(t4, Math.sin(0.45)); n_.copy(ik(S_, W_, A.l1, A.l2, el_, J_, E_)); }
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
        qd.copy(qF);
        this.drive(A.uarm, qU); this.drive(A.farm, qd); this.drive(A.hand, qH);
        e.copy(A.o0).applyQuaternion(qH).add(this.Pw[A.hand]).multiply(this.body.scale);
        // fingers
        const loose = (s === 0 ? this.gripL : this.gripR) * (1 - cup) * (1 - 0.6 * armUp) + 0.16 * cup, want = loose + (0.92 - loose) * grip;
        const each = grip > 0.5 ? null : (s === 0 ? this.fingersL : this.fingersR);     // optional curl per finger, thumb first
        for (let f = 0; f < A.fingers.length; f++) {
          const chain = A.fingers[f];
          for (let k = 0; k < chain.length; k++) {
            const b = chain[k];
            const w = each ? each[f] : want;
            const amt = f === 0 ? [0.35, 0.3, 0.5][k] * w : [1.25, 1.45, 1.0][k] * w;
            qa.setFromAxisAngle(A.hinge[f][k], amt);
            B[b].quaternion.copy(P.localQ[b]).multiply(qa);
            this.stamp[b] = 0;
          }
        }
      }

      // legs: knees point the way the hips face
      hipsFwd.set(-hxv.z, 0, hxv.x);
      for (let s = 0; s < 2; s++) {
        const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1, foot = s === 0 ? p.footL : p.footR;
        this.jointPos(A.thigh, S_);
        T_.copy(foot); T_.y += P.yOff;
        const toe = s === 0 ? p.toeL : p.toeR;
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
        this.drive(A.foot, qc);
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

    // Bend the arms so the palms go to a point (body space), over whatever pose the body is in. w: how completely.
    // Used after a captured clip, so a catch or a pick-up ends with the ball in the hands and not near them.
    palmsTo(px, py, pz, w, only) {
      const I = this.proto.idx, P = this.proto;
      if (w <= 0) return;
      this.frame++; for (let b = I.hips; b >= 0; b = P.parent[b]) { this.stamp[b] = this.frame; }
      this.Rw[I.hips].copy(this.bones[I.hips].quaternion); this.Pw[I.hips].copy(this.bones[I.hips].position);
      for (let s = 0; s < 2; s++) {
        if (only && only !== (s === 0 ? 'L' : 'R')) continue;
        const A = s === 0 ? I.L : I.R, sg = s === 0 ? 1 : -1;
        this.ensure(A.hand); this.ensure(A.farm); this.ensure(A.uarm);
        S_.copy(this.Pw[A.uarm]); J_.copy(this.Pw[A.farm]); W_.copy(this.Pw[A.hand]);
        o_.copy(A.o0).applyQuaternion(qa.copy(this.Rw[A.hand]).multiply(qI.copy(P.R0[A.hand]).invert()));       // wrist to the middle of the palm, as the hand is now
        T_.set(px + (only ? 0 : sg * 0.045), py, pz).sub(o_);
        T_.lerpVectors(W_, T_, w);
        pole.subVectors(J_, S_); t4.subVectors(W_, S_).normalize(); pole.addScaledVector(t4, -pole.dot(t4));
        if (pole.lengthSq() < 1e-5) pole.set(sg * 0.4, -1, -0.4);
        d1.subVectors(J_, S_).normalize(); aV.subVectors(W_, J_).normalize();                                  // how the two bones lie now
        ik(S_, T_, A.l1, A.l2, pole, J_, E_);
        t3.subVectors(J_, S_).normalize(); qU.setFromUnitVectors(d1, t3);
        t3.subVectors(E_, J_).normalize(); qF.setFromUnitVectors(aV, t3);
        const nU = qb.copy(qU).multiply(this.Rw[A.uarm]), nF = qc.copy(qF).multiply(this.Rw[A.farm]), nH = qd.copy(qF).multiply(this.Rw[A.hand]);
        const set = (i, q) => { const pr = P.parent[i]; this.ensure(pr); this.bones[i].quaternion.copy(this.Rw[pr]).invert().multiply(q); this.Rw[i].copy(q); this.Pw[i].copy(P.localP[i]).applyQuaternion(this.Rw[pr]).add(this.Pw[pr]); this.stamp[i] = this.frame; };
        set(A.uarm, nU); set(A.farm, nF); set(A.hand, nH);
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
      this.bones[i].quaternion.premultiply(qb); this.refresh();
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
      [I.L, I.R].forEach((A, s) => {
        this.ensure(A.foot); const T = F[s * 2]; T.y = Math.max(T.y, P.yOff + 0.07);
        S_.copy(this.Pw[A.thigh]); J_.copy(this.Pw[A.shin]); W_.copy(this.Pw[A.foot]);
        pole.subVectors(J_, S_); t4.subVectors(W_, S_).normalize(); pole.addScaledVector(t4, -pole.dot(t4)); if (pole.lengthSq() < 0.0004) pole.set(0, 0, 1).applyQuaternion(qa.copy(this.Rw[I.hips]).multiply(qI.copy(P.R0[I.hips]).invert()));
        d1.subVectors(J_, S_).normalize(); aV.subVectors(W_, J_).normalize();
        ik(S_, T, A.t1, A.t2, pole, J_, E_);
        t3.subVectors(J_, S_).normalize(); qU.setFromUnitVectors(d1, t3); t3.subVectors(E_, J_).normalize(); qF.setFromUnitVectors(aV, t3);
        const nU = qb.copy(qU).multiply(this.Rw[A.thigh]).clone(), nF = qc.copy(qF).multiply(this.Rw[A.shin]).clone();
        const set = (i, q) => { const pr = P.parent[i]; this.ensure(pr); this.bones[i].quaternion.copy(this.Rw[pr]).invert().multiply(q); this.Rw[i].copy(q); this.Pw[i].copy(P.localP[i]).applyQuaternion(this.Rw[pr]).add(this.Pw[pr]); this.stamp[i] = this.frame; };
        set(A.thigh, nU); set(A.shin, nF); set(A.foot, F[s * 2 + 1]);
      });
      this.bendEnd();
    }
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
  const dec64 = (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
  function addMorphs(P, id) {
    const el = document.getElementById(id);
    if (!el) return;
    const j = JSON.parse(el.textContent), n = P.geo.attributes.position.count;
    if (j.verts !== n) throw new Error('shape keys are for another model');
    P.morphs = {}; P.morphIndex = {};
    j.morphs.forEach((m, i) => { P.morphs[m.name] = { idx: n < 65536 ? new Uint16Array(dec64(m.idx)) : new Uint32Array(dec64(m.idx)), d: new Int16Array(dec64(m.d)), scale: m.scale }; P.morphIndex[m.name] = i; });
  }
  function addLods(P, id) {
    const el = document.getElementById(id), g = P.geo; P.lods = [{ index: g.index, groups: g.groups }];
    if (!el) return;
    const j = JSON.parse(el.textContent); if (j.verts !== g.attributes.position.count) throw new Error('lighter models are for another model');
    for (const L of j.lods) { const parts = L.map((s) => new Uint16Array(dec64(s))), all = new Uint16Array(parts.reduce((a, p) => a + p.length, 0)), groups = []; let o = 0; parts.forEach((p, k) => { all.set(p, o); if (p.length) groups.push({ start: o, count: p.length, materialIndex: k }); o += p.length; }); P.lods.push({ index: new THREE.BufferAttribute(all, 1), groups }); }
  }
  // which way every vertex faces, from the triangles round it
  function faceNormals(pos, ix, out) {
    out.fill(0);
    for (let i = 0; i < ix.length; i += 3) {
      const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
      const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      out[a] += x; out[a + 1] += y; out[a + 2] += z; out[b] += x; out[b + 1] += y; out[b + 2] += z; out[c] += x; out[c + 1] += y; out[c + 2] += z;
    }
    for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
    return out;
  }
  const bodies = new Map();                                          // shape -> that man's own geometry, one per level of detail
  function bodyFor(P, shape) {
    const key = shape || P; let B = bodies.get(key);
    if (B) { bodies.delete(key); bodies.set(key, B); return B; }
    const g = P.geo, A = g.attributes, src = A.position, n = src.count;
    if (!P.pos0) { P.pos0 = new Float32Array(n * 3); for (let i = 0; i < n; i++) { P.pos0[i * 3] = src.getX(i); P.pos0[i * 3 + 1] = src.getY(i); P.pos0[i * 3 + 2] = src.getZ(i); } P.nrm0 = new Float32Array(n * 3); for (let i = 0; i < n; i++) { P.nrm0[i * 3] = A.normal.getX(i); P.nrm0[i * 3 + 1] = A.normal.getY(i); P.nrm0[i * 3 + 2] = A.normal.getZ(i); } P.fn0 = faceNormals(P.pos0, g.index.array, new Float32Array(n * 3)); }
    const pos = P.pos0.slice(), nrm = new Int8Array(n * 4);
    if (shape && P.morphs) for (const k in shape) { const m = P.morphs[k], w = shape[k]; if (!m || !w) continue; const s = m.scale * w; for (let q = 0; q < m.idx.length; q++) { const o = m.idx[q] * 3; pos[o] += m.d[q * 3] * s; pos[o + 1] += m.d[q * 3 + 1] * s; pos[o + 2] += m.d[q * 3 + 2] * s; } }
    const f = faceNormals(pos, g.index.array, new Float32Array(n * 3));
    for (let i = 0; i < n; i++) { const o = i * 3, x = P.nrm0[o] + f[o] - P.fn0[o], y = P.nrm0[o + 1] + f[o + 1] - P.fn0[o + 1], z = P.nrm0[o + 2] + f[o + 2] - P.fn0[o + 2], l = 127 / (Math.hypot(x, y, z) || 1); nrm[i * 4] = x * l; nrm[i * 4 + 1] = y * l; nrm[i * 4 + 2] = z * l; }
    const pa = new THREE.BufferAttribute(pos, 3), na = new THREE.BufferAttribute(nrm, 4, true); pa.setUsage(THREE.DynamicDrawUsage);
    B = { pos: pa, base: pos.slice(), lods: P.lods.map((L) => { const q = new THREE.BufferGeometry(); for (const k in A) if (k !== 'position' && k !== 'normal') q.setAttribute(k, A[k]); q.setAttribute('position', pa); q.setAttribute('normal', na); q.setIndex(L.index); q.groups = L.groups; q.boundingSphere = g.boundingSphere; return q; }), face: '' };
    bodies.set(key, B);
    if (bodies.size > 60) { const [k0, old] = bodies.entries().next().value; bodies.delete(k0); old.lods.forEach((q) => { q.dispose(); }); }
    return B;
  }

  const Human = CK.Human = {
    proto: null, error: null,
    // The models travel inside the page as base64 text.
    loadFromPage(id) {
      const bytes = (elId) => {
        const el = document.getElementById(elId);
        if (!el) return null;
        const b64 = el.textContent.replace(/\s+/g, '');
        if (b64.length < 100) return null;
        const bin = atob(b64), out = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
        return out.buffer;
      };
      try { const b = bytes('asset-bat'); if (b) batGeo = readStatic(b); } catch (err) { console.warn('Bat model not loaded, using the simple bat:', err.message); }
      try {
        const buf = bytes(id || 'asset-player');
        if (!buf) return false;
        Human.proto = buildProto(buf);
        try { addLods(Human.proto, 'asset-lods'); } catch (err) { console.warn('Lighter players not loaded:', err.message); }
        try { for (const L of Human.proto.lods) L.groups = trimSkin(Human.proto, L.index, L.groups); } catch (err) { console.warn('Skin under the shirt left in:', err.message); }
        try { addMorphs(Human.proto, 'asset-morphs'); } catch (err) { console.warn('Player shapes not loaded:', err.message); }
        return true;
      } catch (err) { Human.error = err; console.warn('Player model not loaded, using simple figures:', err.message); return false; }
    },
    load(buf) { Human.proto = buildProto(buf); Human.proto.lods = [{ index: Human.proto.geo.index, groups: Human.proto.geo.groups }]; return Human.proto; },
    // Forget the name-and-number panels (call when the sides change, after the old figures are gone).
    resetNumbers() {
      for (const k in numMats) { const m = numMats[k]; if (m.userData.ghost) m.userData.ghost.dispose(); m.map.dispose(); m.dispose(); delete numMats[k]; }
    },
  };
  Human.batMesh = batMesh;
  CK.HumanRig = HumanRig;
  // One place to make a player figure: the human body if the model loaded, else the simple capsule figure.
  CK.makeRig = function (kit) { return Human.proto ? new HumanRig(kit, Human.proto) : new CK.Rig(kit); };
})(window.CK = window.CK || {});
