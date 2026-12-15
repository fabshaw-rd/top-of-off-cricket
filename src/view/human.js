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
    const hv = [];
    for (let i = 0; i < nv; i++) {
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
    P.head = { top: top_, rx: (box.x1 - box.x0) / 2, rz: (box.z1 - box.z0) / 2, cz: (box.z1 + box.z0) / 2, ear: (box.x1e - box.x0e) / 2, nose: box.z1f, chin: box.chin };
    return P;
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
  // tile sizes (per metre) and relief heights (metres) of the fine and the broad pattern; how much the colour varies
  const KIND = {
    skin:    { rough: 0.56, k: [34, 3.1, 0.00028, 0.0], tone: [0.05, 0.10], tex: 'skin', rim: [0.55, 0.9, 0.55, 0.4] },
    cloth:   { rough: 0.9, k: [42, 2.3, 0.00022, 0.008], tone: [0.10, 0.07], tex: 'cloth', rim: [0.75, 0.9, 0.9, 0.9] },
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
  function surface(kind, color, beard, photo, design) {
    const K = KIND[kind], pic = photo ? skinPhoto(photo) : null;
    const m = new THREE.MeshStandardMaterial({ color, vertexColors: true, roughness: K.rough, metalness: 0 });
    const U = { detailMap: { value: detailTex[K.tex] || (detailTex[K.tex] = noiseTex(K.tex)) }, detailK: { value: new THREE.Vector4(...K.k) }, detailTone: { value: new THREE.Vector2(...K.tone) }, rimK: { value: new THREE.Vector4(...K.rim) }, skyLevel: AMB,
                beardLevel: { value: beard ? beard.level : 2 }, beardAmount: { value: beard ? beard.amount : 0 }, beardColor: { value: new THREE.Color(beard ? beard.color : '#000') } };
    if (GFX.detail) m.defines.SURFACE_DETAIL = '';
    if (pic) { m.defines.SKIN_PHOTO = ''; U.skinMap = { value: pic }; }
    if (design) {
      m.defines.KIT_DESIGN = '';
      U.designType = { value: design.type }; U.color2 = { value: new THREE.Color(design.color2) }; U.color3 = { value: new THREE.Color(design.color3 || '#ffffff') };
      U.logoMap = { value: sponsorLogo(design.sponsor || '') }; U.logoOn = { value: design.sponsor ? 1 : 0 };
    }
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vRestP; varying vec3 vRestN; varying vec2 vSkinUv;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vRestP = position; vRestN = normal; vSkinUv = uv;');
      sh.fragmentShader = `varying vec3 vRestP; varying vec3 vRestN; varying vec2 vSkinUv;
        #ifdef SKIN_PHOTO
          uniform sampler2D skinMap;
        #endif
        #ifdef KIT_DESIGN
          uniform float designType, logoOn; uniform vec3 color2, color3; uniform sampler2D logoMap;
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
            diffuseColor.rgb *= vColor.rgb;
            beardGrow = (1.0 - vColor.a) / 0.9;
          #elif defined( USE_COLOR )
            diffuseColor.rgb *= vColor;
          #endif
          #ifdef KIT_DESIGN
          {
            vec3 q = vRestP, vsh = vec3(1.0);
            #ifdef USE_COLOR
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
            else if (t == 7) k = smoothstep(0.80, 0.86, abs(vRestN.x)) * step(q.y, 0.97) * step(0.12, ax);                       // stripe down the leg
            diffuseColor.rgb = mix(diffuseColor.rgb, color2 * vsh, k);
            if (t < 7) {
              // the sponsor across the chest and a badge over the heart
              vec2 uv = vec2((lx + 0.125) / 0.25, (1.262 - q.y) / 0.078);
              if (logoOn > 0.5 && vRestN.z > 0.2 && uv.x > 0.0 && uv.x < 1.0 && uv.y > 0.0 && uv.y < 1.0) diffuseColor.rgb = mix(diffuseColor.rgb, color3 * vsh, texture2D(logoMap, uv).r);
              float bd = length(vec2(lx - 0.092, (q.y - 1.345) * 0.9));
              if (vRestN.z > 0.2) diffuseColor.rgb = mix(diffuseColor.rgb, (bd < 0.016 ? color3 : color2) * vsh, (1.0 - smoothstep(0.022, 0.024, bd)) * (bd < 0.016 ? 1.0 : 1.0));
            }
          }
          #endif
          #ifdef SKIN_PHOTO
            diffuseColor.rgb *= min(texture2D(skinMap, vSkinUv).rgb * 2.0, vec3(1.9));
          #endif
          float dFine = 0.5, dBroad = 0.5;
          #ifdef SURFACE_DETAIL
            dFine = surfaceDetail(vRestP, detailK.x).r; dBroad = surfaceDetail(vRestP, detailK.y).g;
            diffuseColor.rgb *= 1.0 + (dFine - 0.5) * detailTone.x + (dBroad - 0.5) * detailTone.y;
          #endif
          {
            // hairs, not paint: the edge of the beard thins out into stubble, and the skin shows through it
            float hairs = surfaceDetail(vRestP, 95.0).r, patchy = surfaceDetail(vRestP, 16.0).g;
            beardOn = smoothstep(beardLevel - 0.20, beardLevel + 0.10, beardGrow + (patchy - 0.5) * 0.22 + (hairs - 0.5) * 0.16) * beardAmount;
            beardOn *= 0.72 + 0.5 * hairs;
            diffuseColor.rgb = mix(diffuseColor.rgb, beardColor * (0.6 + 0.9 * hairs), clamp(beardOn, 0.0, 1.0));
          }`)
        .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          #ifdef SURFACE_DETAIL
          {
            float hgt = dFine * detailK.z + dBroad * detailK.w;
            vec2 dH = vec2(dFdx(hgt), dFdy(hgt));
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
            float det = dot(sx, r1);
            normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2));
          }
          #endif`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          {
            // light from the sky catching the fuzz of cloth and the edge of skin, where the surface turns away
            float edge = pow(1.0 - clamp(dot(normal, normalize(vViewPosition)), 0.0, 1.0), 2.6) * (0.55 + 0.45 * normal.y);
            totalEmissiveRadiance += (diffuseColor.rgb * rimK.yzw * 1.6 + 0.02) * edge * rimK.x * skyLevel;
          }`)
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor + (dFine - 0.5) * 0.22 + beardOn * 0.3, 0.05, 1.0);`);
    };
    m.customProgramCacheKey = () => 'surface' + (pic ? 'P' : '') + (design ? 'D' : '');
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
  const tinted = (color, design) => {
    const key = 't' + color + (design ? design.type + design.color2 + (design.sponsor || '') : '');
    return mats[key] || (mats[key] = surface('cloth', color, null, null, design));
  };
  const leather = (color) => mats['l' + color] || (mats['l' + color] = surface('leather', color));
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
  function headgear(kit, H) {
    const g = new THREE.Group();                                  // origin at the top of the skull, +Z the face
    const add = (ge, m, x, y, z, sx, sy, sz) => { const o = new THREE.Mesh(ge, m); o.position.set(x || 0, y || 0, z || 0); if (sx) o.scale.set(sx, sy, sz); g.add(o); return o; };
    const rx = H.rx, rz = H.rz, cz = H.cz;
    if (kit.head === 'helmet') {
      const m = flat(kit.helmet || kit.shirt), steel = flat('#30353b');
      add(sphere('dome', 1, 20, 10, 0, Math.PI * 2, 0, Math.PI * 0.52), m, 0, -0.098, cz, rx + 0.030, 0.128, rz + 0.030);
      add(sphere('skirt', 1, 14, 5, Math.PI * 0.72, Math.PI * 1.56, Math.PI * 0.5, Math.PI * 0.26), m, 0, -0.098, cz, rx + 0.030, 0.128, rz + 0.030);
      add(cyl('peak', 1, 1, 1, 14, 1, false, -Math.PI / 2, Math.PI), m, 0, -0.088, cz + rz * 0.62, rx + 0.022, 0.012, 0.085).rotation.x = 0.16;
      for (let k = 0; k < 3; k++) {                               // the grille
        const bar = add(torus('bar', 1, 0.045, 5, 14, Math.PI * 0.94), steel, 0, -0.132 - k * 0.034, cz + 0.02, rx + 0.022, rz + 0.045, 0.085);
        bar.rotation.set(Math.PI / 2, 0, 0); bar.rotation.z = Math.PI * 0.03;
      }
      for (const s of [-1, 1]) add(boxG(0.008, 0.085, 0.008), steel, s * (rx + 0.004), -0.165, cz + rz * 0.82);
    } else if (kit.head === 'hat') {
      const m = flat('#f1eee4');
      add(cyl('brim', 1, 1, 1, 20), m, 0, -0.072, cz, rx + 0.095, 0.010, rz + 0.085);
      add(cyl('crown', 0.94, 1, 1, 16), m, 0, -0.030, cz, rx + 0.012, 0.085, rz + 0.012);
      add(cyl('band', 1.0, 1.0, 1, 16), flat('#3a3f46'), 0, -0.060, cz, rx + 0.014, 0.022, rz + 0.014);
    } else if (kit.head === 'cap') {
      // a team cap: cloth in the shirt's colour, six panels to a button, a stiff peak darker underneath, the badge on the front
      const m = cloth(kit.cap || shade2(kit.shirt, 0.92)), tr = flat(kit.trim), under = flat(shade2(kit.shirt, 0.45));
      const dome = add(sphere('capdome', 1, 22, 10, 0, Math.PI * 2, 0, Math.PI * 0.5), m, 0, -0.086, cz - 0.006, rx + 0.013, 0.094, rz + 0.015);
      dome.rotation.x = -0.12;                                    // sits a little lower at the back
      for (let k = 0; k < 3; k++) {                               // the seams between the panels
        const seam = add(torus('capseam', 1, 0.006, 4, 18, Math.PI), flat(shade2(kit.shirt, 0.6)), 0, -0.086, cz - 0.006, rx + 0.0135, 0.0945, rz + 0.0155);
        seam.rotation.set(-0.12, k * Math.PI / 3, 0, 'YXZ');
      }
      const peak = add(cyl('peak', 1, 1, 1, 18, 1, false, -Math.PI / 2, Math.PI), m, 0, -0.076, cz + rz * 0.84, rx + 0.002, 0.007, 0.098); peak.rotation.x = 0.26;
      const pu = add(cyl('peak', 1, 1, 1, 18, 1, false, -Math.PI / 2, Math.PI), under, 0, -0.0805, cz + rz * 0.84, rx + 0.0005, 0.003, 0.096); pu.rotation.x = 0.26;
      add(sphere('capbtn', 0.010, 8, 6), tr, 0, 0.008, cz - 0.014);
      const badge = add(sphere('capbadge', 1, 12, 8), tr, 0, -0.044, cz + rz + 0.003, 0.014, 0.017, 0.003); badge.rotation.x = -0.42;
    }
    return g;
  }

  const capsule = (key, ...a) => geo('k' + key, () => new THREE.CapsuleGeometry(...a));
  function pad() {
    const g = new THREE.Group();                                  // origin at the knee, +Y up the thigh, +Z the front of the leg
    const white = flat('#f3f1e8'), seam = flat('#d9d6ca');
    const add = (ge, m, y, z, sx, sy, sz) => { const o = new THREE.Mesh(ge, m); o.position.set(0, y, z); o.scale.set(sx, sy, sz); g.add(o); return o; };
    add(capsule('shin', 0.086, 0.27, 5, 14), white, -0.232, 0.036, 1, 1, 0.66);
    add(capsule('knee', 0.096, 0.03, 5, 14), white, 0.036, 0.046, 1, 0.74, 0.56);
    add(capsule('hat', 0.086, 0.03, 5, 14), white, 0.140, 0.056, 1, 0.58, 0.36);
    for (const y of [-0.004, 0.036, 0.076]) add(cyl('roll', 1, 1, 1, 14), seam, y, 0.047, 0.098, 0.006, 0.057);
    for (const x of [-0.045, 0, 0.045]) { const r = add(boxG(0.006, 0.34, 0.012), seam, -0.235, 0.036 + 0.058 * Math.sqrt(1 - (x / 0.088) * (x / 0.088)) - 0.004, 1, 1, 1); r.position.x = x; }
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

  class HumanRig {
    constructor(kit, proto) {
      const P = this.proto = proto;
      const g = this.g = new THREE.Group();
      const body = this.body = new THREE.Group();
      g.add(body);
      const root = P.root.clone(true);
      const list = this.bones = [];
      root.traverse((b) => { if (b !== root) list.push(b); });
      const skel = new THREE.Skeleton(P.jointIds.map((i) => list[i]), P.inverses);
      const colours = {
        skin: skinMat(kit.skin), shirt: tinted(kit.shirt, kit.design), trim: tinted(kit.trim), sleeve: kit.sleeves ? tinted(kit.undershirt || kit.shirt) : hidden(),
        pants: tinted(kit.pants || kit.shirt, kit.design ? { type: 7, color2: kit.trim } : null), shoes: leather(kit.shoes || '#f4f3ee'), gloves: kit.gloves ? leather(kit.gloveColor || '#f1eee4') : hidden(), eyes: eyeMat(), number: hidden(),
      };
      const mesh = this.mesh = new THREE.SkinnedMesh(P.geo, P.parts.map((n) => colours[n] || tinted(kit.shirt)));
      mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true;
      body.add(root, mesh);
      mesh.bind(skel, new M4());
      this.Rw = list.map(() => new Quat()); this.Pw = list.map(() => new V3()); this.stamp = new Int32Array(list.length); this.frame = 0;
      const I = P.idx;
      // equipment
      const head = list[I.head], hq = P.R0[I.head].clone().invert();
      const gear = headgear(kit, P.head);
      gear.position.set(0, P.head.top, 0).sub(P.P0[I.head]).applyQuaternion(hq); gear.quaternion.copy(hq);
      head.add(gear);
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
      put('skin', skinMat(lk.skin, lk.beard, lk.photo));
      put('sleeve', lk.sleeves ? tinted(kit.undershirt || kit.shirt) : hidden());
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
      const M = this.proto.morphIndex, inf = this.mesh.morphTargetInfluences;
      if (!M || !inf) return;
      inf.fill(0);
      if (shape) for (const k in shape) if (M[k] !== undefined) inf[M[k]] = shape[k];
    }

    step(dt, k) {
      if (this.fresh) { CK.copyPose(this.cur, this.tgt); this.fresh = false; }
      else CK.mixPose(this.cur, this.tgt, 1 - Math.exp(-(k || 16) * dt));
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
      this.frame++;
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
        pole.copy(sx).multiplyScalar(0.45 * sg).addScaledVector(lean, -1).addScaledVector(fw, -0.55);
        // first pass: reach for the target itself to learn where the forearm points
        ik(S_, hand, A.l1, A.l2, pole, J_, E_);
        fDir.subVectors(E_, J_).normalize();
        let grip = 0;
        if (batOn) {
          t4.subVectors(hand, p.batG); const along = t4.dot(hDir);
          t4.addScaledVector(hDir, -along);
          if (t4.length() < 0.05 && Math.abs(along) < 0.3) grip = 1;
        }
        if (grip) {
          // the handle lies across the fingers at an angle that suits the forearm, thumbs towards the blade
          const gam = clamp(Math.atan2(fDir.dot(hDir), fDir.dot(cV)), 0.45, 1.2);
          d1.copy(cV).multiplyScalar(Math.cos(gam)).addScaledVector(hDir, Math.sin(gam));
          aV.copy(hDir).multiplyScalar(Math.cos(gam)).addScaledVector(cV, -Math.sin(gam));
          basisQuat(aV, d1, qH).multiply(qI.copy(A.H0).invert());            // qH: hand's turn from rest
          o_.copy(d1).multiplyScalar(A.palmLen * 0.78).addScaledVector(bN, -sg * 0.027);
          W_.subVectors(hand, o_);
        } else {
          o_.copy(fDir);
          if (cup > 0) o_.lerp(cupD, cup).normalize();
          W_.copy(hand).addScaledVector(o_, -A.palmLen * 0.78);
        }
        const pd = ik(S_, W_, A.l1, A.l2, pole, J_, E_);
        n_.copy(pd);
        limbFrame(S_, J_, E_, n_, S_, J_, qU).multiply(qI.copy(A.F0u).invert());
        limbFrame(S_, J_, E_, n_, J_, E_, qF).multiply(qI.copy(A.F0f).invert());
        if (!grip) {
          qH.copy(qF);
          if (cup > 0) {
            if (sg > 0) aV.crossVectors(cupN, cupD); else aV.crossVectors(cupD, cupN);
            basisQuat(aV, cupD, qa).multiply(qI.copy(A.H0).invert());
            qH.slerp(qa, cup);
          }
        } else {
          // keep the wrist within what a wrist can do
          const wa = qF.angleTo(qH);
          if (wa > 1.25) { qa.copy(qH).slerp(qF, 1 - 1.25 / wa); qH.copy(qa); }
        }
        // share the hand's roll about the forearm with the forearm itself
        fDir.subVectors(E_, J_).normalize();
        qa.copy(qH).multiply(qI.copy(qF).invert());                           // from the neutral hand to the wanted hand
        const dq = qa.x * fDir.x + qa.y * fDir.y + qa.z * fDir.z;
        qb.set(fDir.x * dq, fDir.y * dq, fDir.z * dq, qa.w).normalize();      // its twist about the forearm
        qc.identity().slerp(qb, 0.5);
        qd.copy(qc).multiply(qF);
        this.drive(A.uarm, qU); this.drive(A.farm, qd); this.drive(A.hand, qH);
        e.copy(A.o0).applyQuaternion(qH).add(this.Pw[A.hand]).multiply(this.body.scale);
        // fingers
        const want = grip ? 0.92 : (s === 0 ? this.gripL : this.gripR) * (1 - cup) * (1 - 0.6 * armUp) + 0.16 * cup;
        const each = grip ? null : (s === 0 ? this.fingersL : this.fingersR);     // optional curl per finger, thumb first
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
        pole.copy(hipsFwd).addScaledVector(hxv, 0.18 * sg).addScaledVector(UP, 0.25);
        const pd = ik(S_, T_, A.t1, A.t2, pole, J_, E_);
        n_.copy(pd);
        limbFrame(S_, J_, E_, n_, S_, J_, qU).multiply(qI.copy(A.F0t).invert());
        limbFrame(S_, J_, E_, n_, J_, E_, qF).multiply(qI.copy(A.F0s).invert());
        this.drive(A.thigh, qU); this.drive(A.shin, qF);
        // foot: flat when planted, hanging from the shin with the toes down when it is in the air
        const liftF = smooth((foot.y - 0.075) / 0.14);
        t4.crossVectors(n_, t1.subVectors(E_, S_).normalize()).normalize();   // the knee's hinge
        qa.setFromAxisAngle(t4, 0.45); qb.copy(qa).multiply(qF);
        qc.copy(qYaw).slerp(qb, liftF);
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

    dispose() { this.mesh.skeleton.dispose(); }                 // geometry and materials are shared, the bone data is not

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
  // Shape keys for builds and faces (see tools/cook/cook_player.py): sparse, quantised offsets per vertex.
  function addMorphs(P, id) {
    const el = document.getElementById(id);
    if (!el) return;
    const j = JSON.parse(el.textContent), n = P.geo.attributes.position.count;
    if (j.verts !== n) throw new Error('shape keys are for another model');
    const dec = (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
    const list = [], names = {};
    for (const m of j.morphs) {
      const idx = n < 65536 ? new Uint16Array(dec(m.idx)) : new Uint32Array(dec(m.idx)), d = new Int16Array(dec(m.d));
      const a = new Float32Array(n * 3);
      for (let k = 0; k < idx.length; k++) { const o = idx[k] * 3; a[o] = d[k * 3] * m.scale; a[o + 1] = d[k * 3 + 1] * m.scale; a[o + 2] = d[k * 3 + 2] * m.scale; }
      names[m.name] = list.length;
      list.push(new THREE.Float32BufferAttribute(a, 3));
    }
    P.geo.morphAttributes.position = list;
    P.geo.morphTargetsRelative = true;
    P.morphIndex = names;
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
        try { addMorphs(Human.proto, 'asset-morphs'); } catch (err) { console.warn('Player shapes not loaded:', err.message); }
        return true;
      } catch (err) { Human.error = err; console.warn('Player model not loaded, using simple figures:', err.message); return false; }
    },
    load(buf) { Human.proto = buildProto(buf); return Human.proto; },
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
