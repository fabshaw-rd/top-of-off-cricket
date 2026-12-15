// The crowd: tens of thousands of simple seated figures, drawn as instances and moved in the vertex shader.
// They sway while nothing is happening and get to their feet, arms up, when something does.
(function (CK) {
  'use strict';
  const SHIRTS = ['#e9e4d6', '#d9483b', '#2f6fb4', '#f0c53a', '#3a9a5a', '#e8e8f0', '#8a4fa8', '#f08a3c', '#1d2330', '#c9d2dc', '#e06a8a', '#58b8c9'];

  // One spectator, sitting, facing +Z. kind: 0 shirt, 1 skin, 2 left arm, 3 right arm. Only the faces that can be seen from the field.
  function figure(detail) {
    const pos = [], nor = [], kind = [];
    const quad = (a, b, c, d, n, k) => {
      for (const p of [a, b, c, a, c, d]) { pos.push(p[0], p[1], p[2]); nor.push(n[0], n[1], n[2]); kind.push(k); }
    };
    // a box open at the back and underneath: front, top, two sides
    const box = (x0, x1, y0, y1, z0, z1, k, sides) => {
      quad([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0.25, 1], k);
      quad([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0.2], k);
      if (sides) {
        quad([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0.2, 0.2], k);
        quad([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0.2, 0.2], k);
      }
    };
    box(-0.19, 0.19, 0.05, 0.60, -0.10, 0.12, 0, detail);          // body
    box(-0.10, 0.10, 0.63, 0.86, -0.08, 0.12, 1, detail);          // head
    if (detail) {
      box(0.20, 0.29, 0.20, 0.58, -0.04, 0.10, 2, false);          // arms hang from the shoulders
      box(-0.29, -0.20, 0.20, 0.58, -0.04, 0.10, 3, false);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('aKind', new THREE.Float32BufferAttribute(kind, 1));
    return g;
  }

  function material(sunDir) {
    return new THREE.ShaderMaterial({
      fog: true,
      uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uTime: { value: 0 }, uCheer: { value: 0 }, uSun: { value: sunDir.clone() }, uAmb: { value: 1 } }]),
      vertexShader: `
        uniform float uTime, uCheer, uAmb; uniform vec3 uSun;
        attribute float aKind, aSeed; attribute vec3 aTint;
        varying vec3 vCol;
        #include <fog_pars_vertex>
        void main() {
          vec3 p = position, n = normal;
          // everyone has his own idea of what is worth standing up for
          float up = smoothstep(aSeed * 0.82, aSeed * 0.82 + 0.16, uCheer);
          float beat = uTime * (5.0 + aSeed * 3.5) + aSeed * 40.0;
          if (aKind > 1.5) {
            // arms go up and pump: turn about the shoulder
            float ang = up * (2.5 + 0.45 * sin(beat * 1.3));
            float c = cos(ang), s = sin(ang);
            vec2 q = vec2(p.y - 0.58, p.z - 0.03);
            p.y = 0.58 + q.x * c - q.y * s; p.z = 0.03 + q.x * s + q.y * c;
          }
          p.y += up * (0.30 + 0.10 * abs(sin(beat))) + 0.012 * sin(uTime * (0.7 + aSeed) + aSeed * 31.0);
          p.x += 0.02 * sin(uTime * (0.5 + aSeed * 0.7) + aSeed * 17.0);
          vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
          vec3 wn = normalize(mat3(modelMatrix) * mat3(instanceMatrix) * n);
          float skin = fract(aSeed * 7.31);
          vec3 flesh = skin < 0.3 ? vec3(0.89, 0.71, 0.56) : skin < 0.6 ? vec3(0.75, 0.54, 0.37) : skin < 0.85 ? vec3(0.56, 0.37, 0.24) : vec3(0.94, 0.78, 0.66);
          vec3 base = aKind < 0.5 ? aTint : flesh;
          float light = (0.58 + 0.5 * max(dot(wn, uSun), 0.0)) * uAmb;
          vCol = base * light;
          vec4 mvPosition = viewMatrix * wp;
          gl_Position = projectionMatrix * mvPosition;
          #include <fog_vertex>
        }`,
      fragmentShader: `
        varying vec3 vCol;
        #include <fog_pars_fragment>
        void main() {
          gl_FragColor = vec4(vCol, 1.0);
          #include <colorspace_fragment>
          #include <fog_fragment>
        }`,
    });
  }

  // tiers: [{ d0, y0, d1, y1, rows, detail }] measured out from the boundary ellipse (A, B).
  function create(scene, A, B, sunDir, tiers) {
    const mat = material(sunDir);
    let group = null, level = 'off', cheer = 0, want = 0, hold = 0, time = 0;
    let palette = SHIRTS.slice();
    const meshes = [];
    const SECTORS = 16;

    function build(lv) {
      dispose();
      level = lv;
      if (lv === 'off') return;
      group = new THREE.Group();
      let seed = 7;
      const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
      const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), sc = new THREE.Vector3();
      for (const tier of tiers) {
        if (lv === 'light' && !tier.detail) continue;                 // the far tier stays painted
        const geo = figure(tier.detail);
        const pitch = lv === 'light' ? 1.05 : 0.62;
        const buckets = [];
        for (let i = 0; i < SECTORS; i++) buckets.push([]);
        for (let r = 0; r < tier.rows; r++) {
          const t = (r + 0.5) / tier.rows, d = tier.d0 + (tier.d1 - tier.d0) * t, y = tier.y0 + (tier.y1 - tier.y0) * t;
          const a = A + d, b = B + d;
          let th = rnd() * 0.01;
          while (th < Math.PI * 2) {
            const sp = Math.hypot(a * Math.sin(th), b * Math.cos(th));
            if (rnd() > 0.06) buckets[Math.min(SECTORS - 1, Math.floor(th / (Math.PI * 2) * SECTORS))].push(a * Math.cos(th), y, b * Math.sin(th), rnd());
            th += pitch / sp;
          }
        }
        for (const list of buckets) {
          const n = list.length / 4;
          if (!n) continue;
          const g = geo.clone();
          const seeds = new Float32Array(n), tint = new Float32Array(n * 3);
          const mesh = new THREE.InstancedMesh(g, mat, n);
          for (let i = 0; i < n; i++) {
            const x = list[i * 4], y = list[i * 4 + 1], z = list[i * 4 + 2], s = list[i * 4 + 3];
            q.setFromAxisAngle(up, Math.atan2(-x, -z) + (rnd() - 0.5) * 0.25);
            const k = 0.92 + rnd() * 0.2;
            m4.compose(v.set(x, y, z), q, sc.set(k, k, k));
            mesh.setMatrixAt(i, m4);
            seeds[i] = s;
          }
          g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 1));
          g.setAttribute('aTint', new THREE.InstancedBufferAttribute(tint, 3));
          mesh.instanceMatrix.needsUpdate = true;
          mesh.computeBoundingSphere();
          mesh.boundingSphere.radius += 1.5;                        // room for arms in the air
          mesh.matrixAutoUpdate = false;
          group.add(mesh); meshes.push(mesh);
        }
        geo.dispose();
      }
      scene.add(group);
      paint();
    }

    // shirts: a mix of everyday colours with plenty of both teams' in among them
    function paint() {
      const c = new THREE.Color();
      for (const mesh of meshes) {
        const seeds = mesh.geometry.getAttribute('aSeed'), tint = mesh.geometry.getAttribute('aTint');
        for (let i = 0; i < seeds.count; i++) {
          const s = seeds.getX(i), k = Math.floor((s * 977.0) % 1 * palette.length);
          c.set(palette[Math.min(palette.length - 1, k)]);
          tint.setXYZ(i, c.r, c.g, c.b);
        }
        tint.needsUpdate = true;
      }
    }
    function colors(a, b) {
      palette = SHIRTS.slice();
      if (a) for (let i = 0; i < 6; i++) palette.push(a);
      if (b) for (let i = 0; i < 4; i++) palette.push(b);
      paint();
    }

    function dispose() {
      if (!group) return;
      scene.remove(group);
      for (const m of meshes) { m.geometry.dispose(); m.dispose(); }
      meshes.length = 0; group = null;
    }

    // amount 0..1: how big the moment is. seconds: how long they stay up.
    function react(amount, seconds) {
      if (amount >= want || hold <= 0) { want = amount; hold = seconds || 1.5; }
    }
    function update(dt) {
      time += dt;
      if (hold > 0) { hold -= dt; if (hold <= 0) want = 0; }
      const target = Math.max(want, 0.035);                          // there is always somebody on his feet
      cheer += (target - cheer) * Math.min(1, dt * (target > cheer ? 5 : 0.9));
      mat.uniforms.uTime.value = time; mat.uniforms.uCheer.value = cheer;
    }

    function setLight(k) { mat.uniforms.uAmb.value = k; }
    return { build, colors, react, update, setLight, get level() { return level; }, get count() { let n = 0; for (const m of meshes) n += m.count; return n; } };
  }

  CK.Crowd = { create };
})(window.CK = window.CK || {});
