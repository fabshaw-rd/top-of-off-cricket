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

  // tiers: [{ d0, y0, d1, y1, rows, detail }] measured out from the boundary ellipse (A, B).
  function create(scene, A, B, tiers) {
    const U = { uTime: { value: 0 }, uCheer: { value: 0 }, uSunC: { value: new THREE.Color(1, 1, 1) }, uSkyC: { value: new THREE.Color(0.3, 0.35, 0.4) } };
    const mat = material(U), fmat = flagMaterial(U);
    let group = null, level = 'off', cheer = 0, want = 0, hold = 0, time = 0, plan = null, teamA = '#1f6b3a', teamB = '#e0b43c', trimA = '#f0efe8', trimB = '#1f5a34';
    const meshes = []; let flags = null;
    const SECTORS = 20;

    function build(lv) {
      dispose();
      level = lv;
      if (lv === 'off') return;
      group = new THREE.Group();
      let seed = 7;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3(), flagAt = [];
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
            if (rnd() < full && (!plan || plan(th, ti, r, x, z, y))) { buckets[Math.min(SECTORS - 1, Math.floor(th / (Math.PI * 2) * SECTORS))].push(x, y, z, rnd(), deep); if (rnd() < 0.0042) flagAt.push([x, y, z, rnd()]); }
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
          group.add(mesh); meshes.push(mesh);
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
      }
      if (flags) { const a = flags.geometry.attributes, t1 = new THREE.Color(trimA), t2 = new THREE.Color(trimB); for (let i = 0; i < a.aSeed.count; i++) { const home = (a.aSeed.getX(i) * 53) % 1 < 0.6, x = home ? ca : cb, y = home ? t1 : t2; a.aA.setXYZ(i, x.r, x.g, x.b); a.aB.setXYZ(i, y.r, y.g, y.b); } a.aA.needsUpdate = a.aB.needsUpdate = true; }
    }
    function colors(a, b, ta, tb) { if (a) teamA = a; if (b) teamB = b; if (ta) trimA = ta; if (tb) trimB = tb; paint(); }
    function setPlan(f) { plan = f; if (group) build(level); }

    function dispose() {
      if (!group) return;
      scene.remove(group);
      for (const m of meshes) { m.geometry.dispose(); m.dispose(); }
      if (flags) { flags.geometry.dispose(); flags.dispose(); flags = null; }
      meshes.length = 0; group = null;
    }

    // amount 0..1: how big the moment is. seconds: how long they stay up.
    function react(amount, seconds) {
      if (amount >= want || hold <= 0) { want = amount; hold = seconds || 1.5; }
    }
    function update(dt) {
      time += dt;
      if (hold > 0) { hold -= dt; if (hold <= 0) want = 0; }
      const target = Math.max(want, 0.03);                           // there is always somebody on his feet
      cheer += (target - cheer) * Math.min(1, dt * (target > cheer ? 5 : 0.9));
      U.uTime.value = time; U.uCheer.value = cheer;
    }

    function setLight(k) { U.uSunC.value.copy(k.sun); U.uSkyC.value.copy(k.sky); }
    return { build, colors, react, update, setLight, setPlan, get mood() { return cheer; }, get level() { return level; }, get count() { let n = 0; for (const m of meshes) n += m.count; return n; } };
  }

  CK.Crowd = { create };
})(window.CK = window.CK || {});
