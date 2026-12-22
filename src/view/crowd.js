// The crowd: tens of thousands of seated people, drawn as instances and moved in the vertex shader. They fidget while
// nothing is happening and get to their feet, arms up, when something does. Lit by the same sun, and shaded by the
// same roof, as everything else. Among them, people waving flags.
(function (CK) {
  'use strict';
  // what people really wear to the cricket: a lot of white, grey, navy and denim, and some of everything else
  const SHIRTS = ['#e8e6df', '#d9d8d2', '#f0efea', '#9aa0a6', '#6d747b', '#3b4148', '#23272d', '#1f2f4a', '#2c4a78', '#5b7ea6', '#8fa9c2', '#4c6b52', '#7b3230', '#a8463a', '#b98a4b', '#c9b48c', '#6a4a7c', '#b7646f'];
  const TROUSERS = ['#2b3850', '#3a4a66', '#23262b', '#4a4640', '#7c735f', '#1c1f25'];

  // One spectator, sitting, facing +Z. kind: 0 shirt, 1 skin, 2 left arm, 3 right arm, 4 trousers, 5 hair.
  function figure(detail) {
    const pos = [], nor = [], kind = [];
    const tri = (a, b, c, na, nb, nc, k) => { for (const p of [a, b, c]) pos.push(...p); for (const n of [na, nb, nc]) nor.push(...n); kind.push(k, k, k); };
    // an upright prism with rounded shading: rings of [y, half width, half depth, z]
    const prism = (rings, n, k, cx, cap, front) => {
      const P = rings.map((r) => { const o = []; for (let i = 0; i < n; i++) { const a = (i / (front ? n - 1 : n)) * (front ? Math.PI : Math.PI * 2) - (front ? 0 : 0.5); const c = Math.cos(a), s = Math.sin(a); o.push({ p: [cx + c * r[1], r[0], (r[3] || 0) + s * r[2]], n: [c, 0.12, s] }); } return o; });
      for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i < (front ? n - 1 : n); i++) { const a = P[j][i], b = P[j][(i + 1) % n], c = P[j + 1][(i + 1) % n], d = P[j + 1][i]; tri(a.p, c.p, b.p, a.n, c.n, b.n, k); tri(a.p, d.p, c.p, a.n, d.n, c.n, k); }
      if (cap) { const t = P[P.length - 1]; for (let i = 1; i + 1 < t.length; i++) tri(t[0].p, t[i + 1].p, t[i].p, [0, 1, 0.1], [0, 1, 0.1], [0, 1, 0.1], k); }
    };
    if (detail) {
      prism([[0.02, 0.17, 0.12, 0], [0.38, 0.205, 0.13, 0.01], [0.58, 0.10, 0.08, 0]], 5, 0, 0, false, true);
      prism([[0.60, 0.062, 0.075, 0.02], [0.70, 0.088, 0.105, 0.02], [0.79, 0.080, 0.095, 0.01]], 5, 1, 0, false, true);
      prism([[0.74, 0.094, 0.090, -0.02], [0.83, 0.086, 0.092, -0.01], [0.875, 0.045, 0.05, -0.015]], 5, 5, 0, true, true);
      for (const s of [-1, 1]) prism([[0.18, 0.040, 0.045, 0.06], [0.55, 0.055, 0.055, 0.0]], 3, s < 0 ? 3 : 2, s * 0.235, false, true);
      // lap and shins
      const q = (a, b, c, d, n) => { tri(a, b, c, n, n, n, 4); tri(a, c, d, n, n, n, 4); };
      for (const s of [-1, 1]) { const x0 = s * 0.10 - 0.07, x1 = s * 0.10 + 0.07; q([x0, 0.10, 0.44], [x1, 0.10, 0.44], [x1, 0.13, 0.05], [x0, 0.13, 0.05], [0, 1, 0.1]); q([x0, -0.32, 0.40], [x1, -0.32, 0.40], [x1, 0.10, 0.44], [x0, 0.10, 0.44], [0, 0.1, 1]); }
    } else {
      prism([[0.02, 0.20, 0.12, 0], [0.57, 0.15, 0.10, 0]], 4, 0, 0, false, true);
      prism([[0.60, 0.085, 0.10, 0.02], [0.76, 0.088, 0.10, 0.02]], 3, 1, 0, false, true);
      prism([[0.76, 0.092, 0.10, 0.0], [0.87, 0.06, 0.07, 0.0]], 3, 5, 0, true, true);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    return g;
  }

  const LIT = 'uniform vec3 uSunC, uSkyC;\n vec3 crowdLight(vec3 wp, vec3 n, float deep) { float s = stadiumLight(wp); return uSunC * s * max(dot(n, uSunW.xyz) * 0.85 + 0.15, 0.0) + uSkyC * (0.70 + 0.30 * n.y) * deep + uSunC * 0.045 * deep; }\n';
  function material(U) {
    return new THREE.ShaderMaterial({ side: THREE.DoubleSide,
      uniforms: Object.assign({}, CK.Lens.U, U),
      vertexShader: CK.GLSL.light + CK.GLSL.haze + LIT + `
        uniform float uTime, uCheer;
        attribute float aKind, aSeed, aDeep; attribute vec3 aTint, aLegs;
        varying vec3 vCol;
        void main() {
          vec3 p = position, n = normal;
          // everyone has his own idea of what is worth standing up for
          float up = smoothstep(aSeed * 0.82, aSeed * 0.82 + 0.16, uCheer);
          float beat = uTime * (5.0 + aSeed * 3.5) + aSeed * 40.0;
          if (aKind > 1.5 && aKind < 3.5) {
            // arms: up and pumping for a big moment, clapping for a small one
            float ang = up * (2.45 + 0.45 * sin(beat * 1.3)) + (1.0 - up) * 0.55 * step(0.86, fract(aSeed * 13.7));
            float c = cos(ang), s = sin(ang); vec2 q = vec2(p.y - 0.55, p.z);
            p.y = 0.55 + q.x * c - q.y * s; p.z = q.x * s + q.y * c; p.z = abs(ang) > 0.0 ? -p.z * -1.0 : p.z;
          }
          if (aKind > 3.5 && aKind < 4.5) { p.z = mix(p.z, 0.10 + (p.z - 0.2) * 0.25, up); p.y -= up * 0.20 * step(0.05, p.y); }
          float bodyUp = up * (0.36 + 0.09 * abs(sin(beat)));
          p.y += bodyUp * step(aKind, 3.9) + bodyUp * step(4.9, aKind) + bodyUp * 0.5 * step(3.9, aKind) * step(aKind, 4.9) + 0.010 * sin(uTime * (0.7 + aSeed) + aSeed * 31.0);
          float lean = 0.035 * sin(uTime * (0.35 + aSeed * 0.6) + aSeed * 17.0); p.x += lean * max(p.y, 0.0);
          if (aKind > 0.5 && aKind < 1.5 || aKind > 4.5) { float t = 0.5 * sin(uTime * 0.3 + aSeed * 60.0); p.xz = mat2(cos(t), -sin(t), sin(t), cos(t)) * p.xz; }
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
          float skin = fract(aSeed * 7.31), hair = fract(aSeed * 23.7);
          vec3 flesh = skin < 0.3 ? vec3(0.58, 0.36, 0.24) : skin < 0.62 ? vec3(0.42, 0.24, 0.14) : skin < 0.86 ? vec3(0.21, 0.11, 0.06) : vec3(0.66, 0.44, 0.32);
          vec3 top = hair < 0.55 ? vec3(0.018, 0.014, 0.012) : hair < 0.68 ? vec3(0.09, 0.05, 0.025) : hair < 0.74 ? vec3(0.32, 0.30, 0.28) : hair < 0.88 ? aTint * 0.8 : vec3(0.72, 0.70, 0.64);
          vec3 base = aKind < 0.5 || (aKind > 1.5 && aKind < 3.5 && skin > 0.45) ? aTint : aKind > 4.5 ? top : aKind > 3.5 ? aLegs : flesh;
          if (aKind > 1.5 && aKind < 3.5) base = mix(base, flesh, smoothstep(0.42, 0.30, position.y));
          float low = mix(0.42, 1.0, smoothstep(-0.1, 0.62, position.y));      // down among the seats it is darker
          vCol = base * crowdLight(wp.xyz, wn, aDeep * low) * mix(0.75, 1.0, low);
          vec4 mv = viewMatrix * wp; vec3 vd = wp.xyz - cameraPosition; float d = length(vd);
          vCol = haze(vCol, vd / d, d, uSunW.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `varying vec3 vCol; void main() { gl_FragColor = vec4(vCol, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }
  function flagMaterial(U) {
    return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({}, CK.Lens.U, U),
      vertexShader: CK.GLSL.light + CK.GLSL.haze + LIT + `
        uniform float uTime, uCheer; attribute float aSeed; attribute vec3 aA, aB; varying vec3 vL, vA, vB; varying vec2 vQ; varying float vD; varying vec3 vV;
        void main() { vec3 p = position; float w = uv.x, t = uTime * (3.2 + aSeed * 2.0) + aSeed * 50.0, sw = sin(uTime * (1.0 + uCheer * 1.6) + aSeed * 40.0) * (0.25 + 0.55 * uCheer);
          float dz = sin(w * 7.0 - t) * 0.13 * w + sin(w * 13.0 - t * 1.7) * 0.04 * w; p.z += dz; p.y -= w * w * 0.16; float c = cos(sw), s = sin(sw); p.xy = mat2(c, s, -s, c) * p.xy; p.y += 0.5 * uCheer;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0); vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(-cos(w * 7.0 - t) * 0.8, 0.0, 1.0)); vec3 vd = wp.xyz - cameraPosition; vD = length(vd); vV = vd / vD; if (dot(n, vd) > 0.0) n = -n;
          vL = crowdLight(wp.xyz, n, 1.0); vA = aA; vB = aB; vQ = uv; gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: CK.GLSL.haze + `uniform vec4 uSunW; varying vec3 vL, vA, vB; varying vec2 vQ; varying float vD; varying vec3 vV;
        void main() { vec3 c = vQ.x < 0.02 ? vec3(0.5) : abs(vQ.y - 0.5) < 0.16 ? vB : vA; if (length((vQ - vec2(0.5)) * vec2(1.6, 1.0)) < 0.20) c = abs(vQ.y - 0.5) < 0.16 ? vA : vB; gl_FragColor = vec4(haze(c * vL, vV, vD, uSunW.xyz), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }

  // ---- the people close to the camera: real bodies (see tools/cook/cook_fan.js), five poses blended in the vertex shader -
  // sitting, clapping with the hands apart and together, on their feet with the arms high and lower.
  let fanData;
  function fanGeometry() {
    if (fanData !== undefined) return fanData;
    fanData = null;
    try {
      const J = CK.asset.json('asset-fan'); if (!J) return null;
      const i16 = (t, k) => { const b = atob(t), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return Float32Array.from(new Int16Array(u.buffer), (x) => x / k); };
      const g = new THREE.BufferGeometry(), P = J.pos.map((t) => i16(t, 8000)), N = J.nor.map((t) => i16(t, 32000)), ib = atob(J.index), iu = new Uint8Array(ib.length); for (let i = 0; i < ib.length; i++) iu[i] = ib.charCodeAt(i);
      const p0 = new Float32Array(J.n * 4); for (let i = 0; i < J.n; i++) p0.set([P[0][i * 3], P[0][i * 3 + 1], P[0][i * 3 + 2], J.kind[i]], i * 4);
      g.setIndex(new THREE.BufferAttribute(new Uint16Array(iu.buffer), 1)); g.setAttribute('position', new THREE.BufferAttribute(P[0], 3)); g.setAttribute('a0', new THREE.BufferAttribute(p0, 4));
      const fb = J.face ? atob(J.face) : '', fu = new Uint8Array(J.n * 3); for (let i = 0; i < fb.length; i++) fu[i] = fb.charCodeAt(i); g.setAttribute('aFace', new THREE.BufferAttribute(fu, 3, true));
      for (let q = 1; q < 5; q++) g.setAttribute('a' + q, new THREE.BufferAttribute(P[q], 3));
      g.setAttribute('normal', new THREE.BufferAttribute(N[0], 3)); g.setAttribute('nUp', new THREE.BufferAttribute(N[1], 3));
      fanData = { g, eye: J.eye || [0.75, 0.42], face: J.head.map((h) => new THREE.Vector3(...h)), tris: J.tris };
    } catch (e) { console.warn('Spectators not loaded:', e.message); }
    return fanData;
  }
  // the eight photographed faces of the players' skins, small, side by side: everybody in the near seats wears one
  let facesTex = null;
  function faces() {
    if (facesTex) return facesTex;
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 768; const g = cv.getContext('2d'); g.fillStyle = '#bcbcbc'; g.fillRect(0, 0, 1024, 768);
    const t = facesTex = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.flipY = false; t.anisotropy = 2;
    ['ya', 'ma', 'ys', 'ms', 'yc', 'yd', 'mc', 'oc'].forEach((k, i) => { if (!CK.asset.has('asset-tx-face_' + k)) return; const im = new Image(); im.onload = () => { g.drawImage(im, (i % 4) * 256, Math.floor(i / 4) * 384, 256, 384); t.needsUpdate = true; }; CK.asset.image('asset-tx-face_' + k).then((u) => { if (u) im.src = u; }); });
    return t;
  }
  function fanMaterial(U, face) {
    return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({ uF0: { value: face[0] }, uF3: { value: face[3] }, uFaces: { value: faces() }, uEye: { value: new THREE.Vector2(...(fanData ? fanData.eye : [0.75, 0.42])) } }, CK.Lens.U, U),
      vertexShader: CK.GLSL.light + `
        uniform float uTime, uCheer; uniform vec3 uF0, uF3;
        attribute vec4 a0, iAt, iB; attribute vec3 a1, a2, a3, a4, nUp, iTint, iLegs, aFace; varying vec3 vF;
        flat varying float vK; varying vec3 vN, vW, vP, vTint, vLegs; varying vec4 vS; varying float vShade;
        void main() {
          float seed = iB.y, k = a0.w, s2 = fract(seed * 91.7), s3 = fract(seed * 47.3), head = fract(seed * 23.7);
          float up = smoothstep(seed * 0.82, seed * 0.82 + 0.16, uCheer), beat = uTime * (4.6 + s2 * 3.0) + seed * 40.0;
          // clapping: a few always, most of them when something has happened
          float clap = smoothstep(s3 * 0.55, s3 * 0.55 + 0.05, uCheer * 1.1) * (1.0 - up); float hit = pow(0.5 + 0.5 * sin(beat * 2.6), 1.5);
          vec3 sit = mix(a0.xyz, mix(a1, a2, hit), clap);
          float pump = 0.5 + 0.5 * sin(beat * 1.35 + s2 * 6.0), low = step(0.62, s3); vec3 stand = mix(a4, a3, mix(pump, 0.25 * pump, low));
          float rise = up * up * (3.0 - 2.0 * up); vec3 p = mix(sit, stand, rise), n = normalize(mix(normal, nUp, rise) + vec3(1e-4, 2e-4, 1e-4));
          p.y += rise * 0.07 * abs(sin(beat)) * (1.0 - low);
          // looking about, and shifting in the seat
          vec3 nk = mix(vec3(0.0, uF0.y, uF0.z - 0.10), vec3(0.0, uF3.y, uF3.z - 0.10), rise);
          float hd = step(1.02, a0.y) * step(abs(a0.x), 0.30) * (k > 4.5 && k < 8.5 || k < 1.5 && k > 0.5 ? 1.0 : 0.0), t = 0.55 * sin(uTime * 0.31 + seed * 60.0) * (1.0 - 0.6 * rise), c = cos(t), s = sin(t);
          if (hd > 0.5) { p.xz = nk.xz + mat2(c, -s, s, c) * (p.xz - nk.xz); n.xz = mat2(c, -s, s, c) * n.xz; }
          float sway = 0.022 * sin(uTime * (0.35 + s2 * 0.5) + seed * 17.0); p.x += sway * max(p.y - 0.45, 0.0);
          // one head of hair, cap or scarf each: the rest are folded away
          float pick = head < 0.50 ? 5.0 : head < 0.70 ? 6.0 : head < 0.87 ? 7.0 : 8.0; if (k > 4.5 && k < 8.5 && abs(k - pick) > 0.5) p = nk;
          float girl = step(0.70, head); p.x *= iB.w * mix(1.0, 0.90, girl * step(p.y, nk.y - 0.12)); p *= iB.x;
          float cy = cos(iAt.w), sy = sin(iAt.w); vec3 q = vec3(p.x * cy + p.z * sy, p.y, -p.x * sy + p.z * cy), m = vec3(n.x * cy + n.z * sy, n.y, -n.x * sy + n.z * cy);
          vec4 wp = modelMatrix * vec4(q + iAt.xyz, 1.0); vW = wp.xyz; vN = mat3(modelMatrix) * m; vP = a0.xyz; vF = aFace; vK = k; vTint = iTint; vLegs = iLegs; vS = vec4(seed, s2, s3, head); vShade = clamp(stadiumLight(wp.xyz), 0.01, 0.99) + 2.0 * floor(iB.z * 100.0);                // (how deep in the stand he sits rides along)
          gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: CK.GLSL.haze + `
        uniform vec3 uSunC, uSkyC, uF0; uniform vec4 uSunW; uniform sampler2D uFaces; uniform vec2 uEye; flat varying float vK; varying vec3 vF, vN, vW, vP, vTint, vLegs; varying vec4 vS; varying float vShade;
        float blob(vec2 p, vec2 r) { return 1.0 - smoothstep(0.7, 1.15, length(p / r)); }
        void main() {
          float deep = floor(vShade * 0.5) * 0.01, sun = vShade - floor(vShade * 0.5) * 2.0, k = floor(vK + 0.5), skin = fract(vS.x * 7.31), girl = step(0.70, vS.w), scarf = step(0.87, vS.w);
          vec3 flesh = skin < 0.3 ? vec3(0.50, 0.30, 0.19) : skin < 0.62 ? vec3(0.34, 0.185, 0.105) : skin < 0.86 ? vec3(0.17, 0.085, 0.045) : vec3(0.62, 0.41, 0.30), c = vTint, hairC = vS.y < 0.72 ? vec3(0.017, 0.013, 0.011) : vS.y < 0.88 ? vec3(0.07, 0.04, 0.02) : vec3(0.27, 0.25, 0.23);
          if (k > 0.5 && k < 1.5 || k > 9.5 || k > 2.5 && k < 3.5) {
            c = flesh; float sleeve = max(scarf, step(0.72, vS.z)); if (k > 2.5 && k < 3.5) c = mix(flesh, vTint, sleeve);
            if (k < 1.5) { float dk = step(0.62, skin) * step(skin, 0.86), cell = dk > 0.5 ? floor(vS.y * 1.99) : 2.0 + floor(vS.y * 5.99);
              if (vF.z > 0.01) {
                vec3 ph = texture2D(uFaces, (vec2(mod(cell, 4.0), floor(cell / 4.0)) + clamp(vF.xy, 0.004, 0.996)) * vec2(0.25, 0.5)).rgb * 2.0; c = mix(c, flesh * min(ph, vec3(1.8)), vF.z);
                vec2 f = vec2((abs(vF.y - 0.5) - abs(uEye.y - 0.5)) * 0.48, (uEye.x - vF.x) * 0.256);               // metres out from the eye, and up
                float eye = blob(f, vec2(0.0145, 0.0058)), iris = blob(f, vec2(0.0062, 0.0066)), brow = blob(f - vec2(0.002, 0.0205 - f.x * f.x * 9.0), vec2(0.0225, 0.0042)), lid = blob(f - vec2(0.0, 0.0052), vec2(0.0165, 0.0026));
                float beard = (1.0 - girl) * step(vS.z, 0.42) * smoothstep(-0.052, -0.066, f.y) * smoothstep(-0.14, -0.11, f.y); c = mix(c, hairC * 1.6, beard * 0.62 * vF.z);
                c = mix(c, vec3(0.40), eye * vF.z); c = mix(c, vec3(0.03, 0.02, 0.015), iris * eye * vF.z); c = mix(c, c * 0.25, lid * 0.8 * vF.z); c = mix(c, hairC * 1.3, brow * vF.z * 0.85); } }
          } else if (k > 3.5 && k < 4.5) c = vLegs; else if (k > 8.5) c = vS.z < 0.5 ? vec3(0.55) : vec3(0.03);
          else if (k > 4.5 && k < 5.5 || k > 6.5 && k < 7.5) c = hairC; else if (k > 5.5 && k < 6.5) c = vS.y < 0.6 ? vTint * 0.85 : vS.y < 0.8 ? vec3(0.6) : vec3(0.03);
          else if (k > 7.5) c = vS.y < 0.35 ? vec3(0.03) : vS.y < 0.70 ? mix(vTint, vec3(dot(vTint, vec3(0.33))), 0.55) * 0.75 + 0.02 : vec3(0.50, 0.46, 0.40);
          else { float y = vP.y; c *= 0.84 + 0.20 * smoothstep(-0.8, 0.9, sin(y * 41.0 + vP.x * 23.0 + vS.x * 50.0) * sin(vP.x * 34.0 - y * 9.0)); if (vS.y < 0.16) c = mix(c, vec3(0.62), step(0.5, fract(y * 13.0)) * 0.85); else if (vS.y < 0.30) c = mix(c, c * 0.35, step(y, 0.80)); else if (vS.y < 0.44) c = mix(c, vec3(0.66), blob(vec2(vP.x, y - 0.86), vec2(0.10, 0.035)) * step(0.02, vP.z)); else if (vS.y < 0.52) c = mix(c, vec3(0.03), step(abs(vP.x), 0.012)); }
          vec3 n = normalize(vN + vec3(1e-4, 2e-4, 1e-4)), V = normalize(cameraPosition - vW); if (dot(n, V) < 0.0) n = -n;
          float low = mix(0.50, 1.0, smoothstep(0.30, 0.95, vP.y)) * deep;
          vec3 col = c * (uSunC * sun * max(dot(n, uSunW.xyz) * 0.92 + 0.08, 0.0) + uSkyC * (0.66 + 0.34 * n.y) * low + uSunC * 0.05 * low);
          vec3 vd = vW - cameraPosition; float d = length(vd); gl_FragColor = vec4(haze(col, vd / d, d, uSunW.xyz), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }

  // Cards held up: the number when it goes for one, HOWZAT for a wicket, and a few people with something to say all afternoon.
  const CARDS = ['4', '6', 'HOWZAT!', 'HELLO MUM', 'CATCH IT!', 'LOVE CRICKET'];
  function cardMaterial(U) {
    const cv = document.createElement('canvas'); cv.width = 768; cv.height = 384; const g = cv.getContext('2d'), INK = ['#c2272d', '#14408c', '#111111', '#14408c', '#c2272d', '#0b6b3a'], BG = ['#ffffff', '#ffe14a', '#ffffff', '#fdfdfb', '#ffe14a', '#ffffff'];
    const paint = () => { CARDS.forEach((w, i) => { const x = (i % 3) * 256, y = Math.floor(i / 3) * 192; g.fillStyle = BG[i]; g.fillRect(x, y, 256, 192); g.strokeStyle = INK[i]; g.lineWidth = 8; g.strokeRect(x + 8, y + 8, 240, 176); g.fillStyle = INK[i]; g.textAlign = 'center'; g.textBaseline = 'middle'; const ws = w.split(' '), big = w.length === 1; g.font = '900 ' + (big ? 178 : ws.length > 1 ? 74 : 66) + 'px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; ws.forEach((t, k) => g.fillText(t, x + 128, y + 100 + (k - (ws.length - 1) / 2) * 76)); }); tx.needsUpdate = true; };
    const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; paint(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
    return new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({ uMap: { value: tx } }, CK.Lens.U, U),
      vertexShader: CK.GLSL.light + CK.GLSL.haze + LIT + `
        uniform float uTime; uniform vec2 uCard; attribute vec2 aSC; varying vec3 vL, vV; varying vec2 vQ; varying float vD;
        void main() { float seed = aSC.x, cell = aSC.y, all = step(2.5, cell); float show = all > 0.5 ? smoothstep(0.55, 0.75, sin(uTime * 0.23 + seed * 60.0)) : step(abs(cell - uCard.x), 0.5) * smoothstep(seed * 0.5, seed * 0.5 + 0.2, uCard.y);
          vec3 p = position * vec3(show, show, 1.0); p.z += 0.42; p.y += 1.25 + show * 0.55 + 0.04 * sin(uTime * 5.0 + seed * 30.0) * (1.0 - all); float t = 0.10 * sin(uTime * 2.2 + seed * 20.0); p.xy = mat2(cos(t), sin(t), -sin(t), cos(t)) * p.xy;
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0); vec3 n = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * vec3(0.0, 0.15, 1.0)); vec3 vd = wp.xyz - cameraPosition; vD = length(vd); vV = vd / vD; vL = crowdLight(wp.xyz, n, 1.0); vQ = (vec2(mod(cell, 3.0), 1.0 - floor(cell / 3.0)) + uv) * vec2(1.0 / 3.0, 0.5); gl_Position = projectionMatrix * viewMatrix * wp; }`,
      fragmentShader: CK.GLSL.haze + `uniform vec4 uSunW; uniform sampler2D uMap; varying vec3 vL, vV; varying vec2 vQ; varying float vD;
        void main() { vec3 c = gl_FrontFacing ? texture2D(uMap, vQ).rgb : vec3(0.6); gl_FragColor = vec4(haze(c * 0.85 * vL, vV, vD, uSunW.xyz), 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
  }

  // tiers: [{ d0, y0, d1, y1, rows, detail }] measured out from the boundary ellipse (A, B).
  function create(scene, A, B, tiers) {
    const U = { uTime: { value: 0 }, uCheer: { value: 0 }, uCard: { value: new THREE.Vector2(-1, 0) }, uSunC: { value: new THREE.Color(1, 1, 1) }, uSkyC: { value: new THREE.Color(0.3, 0.35, 0.4) } };
    const mat = material(U), fmat = flagMaterial(U); let nmat = null, cmat = null, cards = null, cardT = 0;
    let group = null, level = 'off', cheer = 0, want = 0, hold = 0, time = 0, plan = null, teamA = '#1f6b3a', teamB = '#e0b43c', trimA = '#f0efe8', trimB = '#1f5a34';
    const meshes = []; let flags = null;
    const SECTORS = 20;

    function build(lv) {
      dispose();
      level = lv; seatBench();
      if (lv === 'off') return;
      group = new THREE.Group();
      let seed = 7;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(), flagAt = [], cardAt = [];
      tiers.forEach((tier, ti) => {
        const geo = figure(tier.detail && lv === 'full'), pitch = lv === 'light' ? 1.1 : 0.58, buckets = [];
        for (let i = 0; i < SECTORS; i++) buckets.push([]);
        for (let r = 0; r < tier.rows; r++) {
          const t = (r + 0.36) / tier.rows, d = tier.d0 + (tier.d1 - tier.d0) * t, y = tier.y0 + (tier.y1 - tier.y0) * (r / tier.rows) + 0.12, a = A + d, b = B + d;
          const deep = ti === 0 ? 1 - 0.62 * Math.pow(Math.max(0, (r / tier.rows - 0.45) / 0.55), 1.3) : 0.92 - 0.52 * Math.pow(r / tier.rows, 1.2);
          let th = rnd() * 0.01;
          while (th < Math.PI * 2) {
            const sp = Math.hypot(a * Math.sin(th), b * Math.cos(th)), x = a * Math.cos(th), z = b * Math.sin(th);
            // fuller in the good seats, thinner at the back of the top tier, with the odd gap where a party has gone for a drink
            const full = 0.95 - (ti ? 0.22 * r / tier.rows : 0) - 0.30 * Math.max(0, Math.sin(th * 23 + r * 0.7) * Math.sin(th * 9 - r) - 0.55);
            if (rnd() < full && (!plan || plan(th, ti, r, x, z, y))) { buckets[Math.min(SECTORS - 1, Math.floor(th / (Math.PI * 2) * SECTORS))].push(x, y, z, rnd(), deep); if (rnd() < 0.0042) flagAt.push([x, y, z, rnd()]); else if (rnd() < (ti ? 0.016 : 0.042)) cardAt.push([x, y, z, rnd()]); }
            th += pitch * (0.93 + rnd() * 0.14) / sp;
          }
        }
        for (const list of buckets) {
          const n = list.length / 5;
          if (!n) continue;
          const g = geo.clone(), seeds = new Float32Array(n), deep = new Float32Array(n), mesh = new THREE.InstancedMesh(g, mat, n);
          for (let i = 0; i < n; i++) {
            const x = list[i * 5], y = list[i * 5 + 1], z = list[i * 5 + 2];
            q.setFromAxisAngle(up, Math.atan2(-x, -z) + (rnd() - 0.5) * 0.35);
            const k = 0.90 + rnd() * 0.2;
            m4.compose(v.set(x, y, z), q, sc.set(k * (0.93 + rnd() * 0.2), k, k));
            mesh.setMatrixAt(i, m4);
            seeds[i] = list[i * 5 + 3]; deep[i] = list[i * 5 + 4];
          }
          g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1)); g.setAttribute('aDeep', new THREE.InstancedBufferAttribute(deep, 1));
          g.setAttribute('aTint', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3)); g.setAttribute('aLegs', new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3));
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.boundingSphere.radius += 1.5;                        // room for arms in the air
          mesh.matrixAutoUpdate = false;
          group.add(mesh); meshes.push(mesh); if (ti === 0) { mesh.userData.list = list; const pt = mesh.userData.pts = []; for (let i = 0; i < n; i += 23) if (list[i * 5 + 1] > tier.y0 + 2.2) pt.push(new THREE.Vector3(list[i * 5], list[i * 5 + 1] + 0.6, list[i * 5 + 2])); }
        }
        geo.dispose();
      });
      if (flagAt.length) {
        const fg = new THREE.PlaneGeometry(1.5, 0.95, 10, 1); fg.translate(0.75, 1.75, 0.1);
        flags = new THREE.InstancedMesh(fg, fmat, flagAt.length); const sd = new Float32Array(flagAt.length);
        flagAt.forEach((f, i) => { q.setFromAxisAngle(up, Math.atan2(-f[0], -f[2]) + (f[3] - 0.5)); m4.compose(v.set(f[0], f[1], f[2]), q, sc.setScalar(0.75 + f[3] * 0.6)); flags.setMatrixAt(i, m4); sd[i] = f[3]; });
        fg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(sd, 1)); fg.setAttribute('aA', new THREE.InstancedBufferAttribute(new Float32Array(flagAt.length * 3), 3)); fg.setAttribute('aB', new THREE.InstancedBufferAttribute(new Float32Array(flagAt.length * 3), 3));
        flags.frustumCulled = false; group.add(flags);
      }
      if (cardAt.length) {
        cmat = cmat || cardMaterial(U); const cg = new THREE.PlaneGeometry(0.62, 0.46), sc2 = new Float32Array(cardAt.length * 2); cards = new THREE.InstancedMesh(cg, cmat, cardAt.length);
        cardAt.forEach((f, i) => { q.setFromAxisAngle(up, Math.atan2(-f[0], -f[2]) + (f[3] - 0.5) * 0.5); const say = (f[3] * 97) % 1 < 0.10; m4.compose(v.set(f[0], f[1] - 0.44, f[2]), q, sc.setScalar(say ? 1.7 : 1.15)); cards.setMatrixAt(i, m4); sc2[i * 2] = f[3]; sc2[i * 2 + 1] = say ? 3 + Math.floor(((f[3] * 389) % 1) * 3) : Math.floor(((f[3] * 211) % 1) * 3); });
        cg.setAttribute('aSC', new THREE.InstancedBufferAttribute(sc2, 2)); cards.frustumCulled = false; group.add(cards);
      }
      scene.add(group);
      paint();
    }

    // shirts: everyday clothes, with each side's supporters sitting together more often than not
    function paint() {
      const c = new THREE.Color(), pal = SHIRTS.map((s) => new THREE.Color(s)), leg = TROUSERS.map((s) => new THREE.Color(s)), ca = new THREE.Color(teamA), cb = new THREE.Color(teamB);
      for (const mesh of meshes) {
        const at = mesh.geometry.attributes, im = mesh.instanceMatrix.array;
        for (let i = 0; i < at.aSeed.count; i++) {
          const s = at.aSeed.getX(i), k = (s * 977.0) % 1, h = (s * 331.0) % 1, th = Math.atan2(im[i * 16 + 14], im[i * 16 + 12]);
          const block = 0.5 + 0.5 * Math.sin(th * 3 + 1) * Math.cos(th * 5), fan = 0.10 + 0.34 * block, away = 0.06 + 0.22 * (1 - block);
          if (h < fan) c.copy(ca); else if (h < fan + away) c.copy(cb); else c.copy(pal[Math.floor(k * pal.length) % pal.length]);
          const v = 0.62 + 0.42 * ((s * 71.0) % 1); at.aTint.setXYZ(i, c.r * v, c.g * v, c.b * v);
          const l = leg[Math.floor(((s * 193.0) % 1) * leg.length) % leg.length]; at.aLegs.setXYZ(i, l.r, l.g, l.b);
        }
        at.aTint.needsUpdate = at.aLegs.needsUpdate = true;
        const fan = mesh.userData.fan; if (fan) fan.geometry.attributes.iTint.needsUpdate = fan.geometry.attributes.iLegs.needsUpdate = true;
      }
      if (flags) { const a = flags.geometry.attributes, t1 = new THREE.Color(trimA), t2 = new THREE.Color(trimB); for (let i = 0; i < a.aSeed.count; i++) { const home = (a.aSeed.getX(i) * 53) % 1 < 0.6, x = home ? ca : cb, y = home ? t1 : t2; a.aA.setXYZ(i, x.r, x.g, x.b); a.aB.setXYZ(i, y.r, y.g, y.b); } a.aA.needsUpdate = a.aB.needsUpdate = true; }
    }
    // Sectors of the lower stand that fill enough of the picture get real people in place of the simple ones: a handful at a
    // time, made the first time they are looked at. `tall` is the height of the picture in pixels; `soft` that the stands are out of focus.
    const box = new THREE.Sphere(), fr = new THREE.Frustum(), pv = new THREE.Matrix4(); let near = [], lookT = 0;
    const vp = new THREE.Vector3();
    const inView = (m) => { let n = 0; for (const p of m.userData.pts) { vp.copy(p).applyMatrix4(m.matrixWorld).applyMatrix4(pv); if (vp.z < 1 && Math.abs(vp.x) < 1.02 && Math.abs(vp.y) < 1.02 && ++n > 1) return true; } return false; };
    function look(cam, tall, soft, fine) {
      const F = level === 'full' && fine ? fanGeometry() : null; const pick = [];
      if (F && !soft) {
        pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pv); const k = tall * 1.05 / (2 * Math.tan(cam.fov * Math.PI / 360));
        for (const m of meshes) { if (!m.userData.list) continue; box.copy(m.boundingSphere).applyMatrix4(m.matrixWorld); const d = Math.max(4, box.center.distanceTo(cam.position) - box.radius * 0.35), px = k / d; if (px > (m.userData.on ? 24 : 28) * (fine > 1 ? 1 : 1.45) && fr.intersectsSphere(box) && inView(m)) pick.push([px, m]); }
        pick.sort((a, b) => b[0] - a[0]); pick.length = Math.min(pick.length, fine > 1 ? 4 : 2);
      }
      let fresh = 0;                                   // (one new sector a frame, so that a pan along the stands stays smooth)
      for (const m of meshes) { if (!m.userData.list) continue; const on = pick.some((p) => p[1] === m) && (!!m.userData.fan || fresh++ < 1); if (on && !m.userData.fan) m.userData.fan = people(m, F); if (on !== !!m.userData.on) { m.userData.on = on; m.visible = !on; if (m.userData.fan) m.userData.fan.visible = on; } }
      near = pick.map((p) => p[1]); lookT++;
      // keep no more than a few made at once
      if (near.length < 4) { const made = meshes.filter((m) => m.userData.fan); if (made.length > 8) { const m = made.find((x) => !x.userData.on); if (m) { group.remove(m.userData.fan); m.userData.fan.geometry.dispose(); m.userData.fan = null; } } }
    }
    // the reserves in the dugouts, the photographers and the cameramen: always sitting, always there. [x, y, z, who, facing]
    let bench = null, benchAt = null;
    function setBench(list) { benchAt = list; seatBench(); }
    function seatBench() {
      if (bench) { bench.parent.remove(bench); bench.geometry.dispose(); bench = null; }
      const F = level !== 'off' && benchAt ? fanGeometry() : null; if (!F) return; if (!nmat) nmat = fanMaterial(U, F.face);
      const n = benchAt.length, g = new THREE.InstancedBufferGeometry(), at = new Float32Array(n * 4), b = new Float32Array(n * 4), t = new Float32Array(n * 3), l = new Float32Array(n * 3), c = new THREE.Color(); g.index = F.g.index; for (const k in F.g.attributes) g.setAttribute(k, F.g.attributes[k]); g.instanceCount = n;
      benchAt.forEach((p, i) => { const side = p[3], j = (i * 0.618034) % 1; let sd = 1.31 + j * 0.6; if (side === 'a' || side === 'b') for (let q = 0; q < 60 && !((sd * 91.7) % 1 > 0.55 && (sd * 23.7) % 1 < 0.68); q++) sd += 0.0137; at.set([p[0], p[1], p[2], p[4] === undefined ? Math.atan2(-p[0], -p[2]) : p[4] + (side === 'a' || side === 'b' ? (j - 0.5) * 0.4 : 0)], i * 4); b.set([1.0, sd, 0.95, 1.0], i * 4); c.set(side === 'a' ? teamA : side === 'b' ? teamB : side === 'c' ? '#39414b' : j < 0.5 ? '#c9e04a' : '#e8e6df'); t.set([c.r * 0.9, c.g * 0.9, c.b * 0.9], i * 3); if (side === 'p' || side === 'c') c.set('#23272d'); l.set([c.r * 0.8, c.g * 0.8, c.b * 0.8], i * 3); });
      g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('iTint', new THREE.InstancedBufferAttribute(t, 3)); g.setAttribute('iLegs', new THREE.InstancedBufferAttribute(l, 3));
      bench = new THREE.Mesh(g, nmat); bench.frustumCulled = false; (scene.parent || scene).add(bench);                 // (measured in the ground itself, not in the stretched stands)
    }
    // have the picture-making ready before it is wanted, so the first look at the stands does not stutter
    function warm(renderer, cam) { const F = level === 'full' ? fanGeometry() : null; if (!F) return; nmat = nmat || fanMaterial(U, F.face); const t = new THREE.Scene(); t.add(new THREE.Mesh(F.g, nmat)); renderer.compile(t, cam); }
    function people(m, F) {
      if (!nmat) nmat = fanMaterial(U, F.face);
      const list = m.userData.list, n = list.length / 5, g = new THREE.InstancedBufferGeometry(), im = m.instanceMatrix.array; g.index = F.g.index; for (const k in F.g.attributes) g.setAttribute(k, F.g.attributes[k]); g.instanceCount = n;
      const at = new Float32Array(n * 4), b = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) { const s = list[i * 5 + 3], c0 = im[i * 16], c2 = im[i * 16 + 8]; void c0; at.set([list[i * 5], list[i * 5 + 1] - 0.44, list[i * 5 + 2], Math.atan2(c2, im[i * 16 + 10])], i * 4); b.set([0.93 + 0.13 * ((s * 613) % 1), s, Math.min(0.99, list[i * 5 + 4]), 0.90 + 0.26 * ((s * 287) % 1)], i * 4); }
      g.setAttribute('iAt', new THREE.InstancedBufferAttribute(at, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(b, 4)); g.setAttribute('iTint', new THREE.InstancedBufferAttribute(m.geometry.attributes.aTint.array, 3)); g.setAttribute('iLegs', new THREE.InstancedBufferAttribute(m.geometry.attributes.aLegs.array, 3));
      const f = new THREE.Mesh(g, nmat); f.frustumCulled = false; f.matrixAutoUpdate = false; f.visible = false; group.add(f); f.updateMatrixWorld(true); return f;
    }
    function colors(a, b, ta, tb) { if (a) teamA = a; if (b) teamB = b; if (ta) trimA = ta; if (tb) trimB = tb; paint(); seatBench(); }
    function setPlan(f) { plan = f; if (group) build(level); }

    function dispose() {
      if (!group) return;
      scene.remove(group);
      for (const m of meshes) { m.geometry.dispose(); m.dispose(); if (m.userData.fan) { m.userData.fan.geometry.dispose(); m.userData.fan = null; } }
      if (flags) { flags.geometry.dispose(); flags.dispose(); flags = null; }
      if (cards) { cards.geometry.dispose(); cards.dispose(); cards = null; }
      meshes.length = 0; group = null;
    }

    // amount 0..1: how big the moment is. seconds: how long they stay up.
    function react(amount, seconds, card) {
      if (card) { U.uCard.value.set(card === 'four' ? 0 : card === 'six' ? 1 : 2, 0); cardT = (seconds || 2) + 2.5; }
      if (amount >= want || hold <= 0) { want = amount; hold = seconds || 1.5; }
    }
    function update(dt) {
      time += dt;
      if (hold > 0) { hold -= dt; if (hold <= 0) want = 0; }
      const target = Math.max(want, 0.03);                           // there is always somebody on his feet
      cheer += (target - cheer) * Math.min(1, dt * (target > cheer ? 5 : 0.9));
      if (cardT > 0) { cardT -= dt; U.uCard.value.y += ((cardT > 0 ? 1 : 0) - U.uCard.value.y) * Math.min(1, dt * 4); } else if (U.uCard.value.y > 0) U.uCard.value.y = Math.max(0, U.uCard.value.y - dt * 1.5);
      U.uTime.value = time; U.uCheer.value = cheer;
    }

    function setLight(k) { U.uSunC.value.copy(k.sun); U.uSkyC.value.copy(k.sky); }
    return { build, colors, react, update, look, warm, setBench, setLight, setPlan, get close() { return near.length; }, get mood() { return cheer; }, get level() { return level; }, get count() { let n = 0; for (const m of meshes) n += m.count; return n; } };
  }

  CK.Crowd = { create };
})(window.CK = window.CK || {});
