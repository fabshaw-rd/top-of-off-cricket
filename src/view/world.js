// The ground: sky, outfield, pitch, rope, stands, floodlights, scoreboards, wickets.
(function (CK) {
  'use strict';
  const F = CK.F;
  const A = F.BOUND_A, B = F.BOUND_B;

  const SCREEN_D = 5.62;                       // how far behind the rope the sight screens stand
  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
  function rnd(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  // A band that follows the boundary ellipse, from (a0,b0,y0) to (a1,b1,y1).
  function ringStrip(a0, b0, y0, a1, b1, y1, n, uRep) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      pos.push(a0 * c, y0, b0 * s, a1 * c, y1, b1 * s);
      uv.push((i / n) * uRep, 0, (i / n) * uRep, 1);
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Invented sponsors (any likeness to a real company is an accident) for the boards, the rope and the outfield.
  const SPONSORS = ['KESTREL AIR', 'NORDVIK', 'ZAPPO COLA', 'AURUM BANK', 'TERRA TYRES', 'VOLTA', 'BLUE HERON', 'MERIDIAN', 'KITE MOBILE', 'SOLARA'];
  CK.SPONSORS = SPONSORS;
  const FONT = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
  const repeat = (t, u, v) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (u) t.repeat.set(u, v || u); return t; };

  // Close-cropped turf seen from above: thousands of blades lying every way. Red: how high; green: a dry blade here and there.
  function bladeTexture() {
    const t = canvasTex(512, 512, (g, w, h) => {
      g.fillStyle = 'rgb(70,0,0)'; g.fillRect(0, 0, w, h);
      const r = rnd(17); g.lineCap = 'round';
      for (let i = 0; i < 15000; i++) {
        const x = r() * w, y = r() * h, a = -Math.PI / 2 + (r() - 0.5) * 2.5, l = 7 + r() * 15, k = i / 15000, v = Math.floor(60 + k * 120 + r() * 70), dry = r() < 0.13 ? Math.floor(90 + r() * 150) : 0;
        g.strokeStyle = 'rgb(' + v + ',' + dry + ',0)'; g.lineWidth = 1 + r() * 1.5;
        for (const ox of x < 24 ? [0, w] : x > w - 24 ? [0, -w] : [0]) for (const oy of y < 24 ? [0, h] : y > h - 24 ? [0, -h] : [0]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); }
      }
    });
    t.colorSpace = THREE.NoColorSpace; t.anisotropy = 16;
    return repeat(t);
  }
  function logoTexture(word) {
    const t = canvasTex(1024, 256, (g, w, h) => {
      g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
      let px = 236; g.font = '900 ' + px + 'px ' + FONT; const m = g.measureText(word).width; if (m > w * 0.94) { px = Math.floor(px * w * 0.94 / m); g.font = '900 ' + px + 'px ' + FONT; }
      g.save(); g.translate(w / 2, h / 2 + 8); g.scale(1, Math.min(1.5, 236 / px)); g.fillText(word, 0, 0); g.restore();
    });
    t.colorSpace = THREE.NoColorSpace; return t;
  }

  // The outfield. The stripes are not paint: the mower lays the grass over one way and then the other, and it looks
  // lighter where it leans away from you. So they are worked out from where the camera is, and change as it moves.
  const GRASS = `
    uniform vec4 uMow, uGround; uniform sampler2D uNoise, uBlades, uLogo; uniform vec3 uGLo, uGHi; varying vec3 vW;
    float mowBand(float t) { float f = abs(fract(t * 0.5) * 2.0 - 1.0) * 2.0 - 1.0; return clamp(f * 14.0, -1.0, 1.0); }
    float mowLean(vec2 p, vec2 vd) {
      vec2 q = p + (texture2D(uNoise, p * 0.05).rg - 0.5) * 0.35;
      if (uMow.x < 0.5) return mowBand(q.x / uMow.y + 0.5) * (vd.y * 0.96 + 0.10);
      if (uMow.x < 1.5) return 0.62 * (mowBand(q.x / uMow.y + 0.5) * (vd.y + 0.12) + mowBand(q.y / uMow.y + 0.5) * (vd.x + 0.12));
      if (uMow.x < 2.5) { vec2 r = vec2(q.x + q.y, q.y - q.x) * 0.70711, d = vec2(vd.x + vd.y, vd.y - vd.x) * 0.70711; return 0.62 * (mowBand(r.x / uMow.y + 0.5) * (d.y + 0.12) + mowBand(r.y / uMow.y + 0.5) * (d.x + 0.12)); }
      vec2 e = q / uGround.xy; float r = length(e) * uGround.x; vec2 tg = normalize(vec2(-e.y, e.x)); return mowBand(r / uMow.y) * (dot(vd, tg) * 0.95 + 0.10);
    }`;
  function outfieldMaterial(U) {
    const m = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.94, metalness: 0, envMapIntensity: 0.55 });
    m.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, U);
      sh.vertexShader = 'varying vec3 vW;\n' + sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.0)).xyz;');
      sh.fragmentShader = GRASS + '\n' + sh.fragmentShader.replace('#include <color_fragment>', `
        vec2 gp = vW.xz; vec2 gd = gp - cameraPosition.xz; float dist = length(vViewPosition); vec2 vd = normalize(gd + 1e-4);
        vec4 n1 = texture2D(uNoise, gp * 0.017), n2 = texture2D(uNoise, gp * 0.093 + 0.37), n3 = texture2D(uNoise, gp * 0.61);
        vec2 b1 = texture2D(uBlades, gp * 1.18).rg, b2 = texture2D(uBlades, vec2(gp.x * 0.8 - gp.y * 0.6, gp.x * 0.6 + gp.y * 0.8) * 0.43).rg;
        float near = 1.0 / (1.0 + dist * 0.06), blade = mix(b2.r, b1.r, 0.6);
        // tone: broad patches, then clumps, then blades
        float tone = 0.5 + (n1.r - 0.5) * 0.95 + (n2.r - 0.5) * 0.8 + (n3.g - 0.5) * 0.55 * (0.35 + near) + (blade - 0.45) * (0.45 + 0.9 * near);
        vec3 gc = mix(uGLo, uGHi, clamp(tone, 0.0, 1.0));
        gc = mix(gc, vec3(0.215, 0.180, 0.070), clamp((b1.g * 0.55 + b2.g * 0.3) * (0.10 + 0.5 * near) + max(n1.g - 0.60, 0.0) * 0.9, 0.0, 0.45));
        float mw = mowLean(gp, vd);
        // the square: cut shorter and drier, with last month's pitches fading back into it
        vec2 sq = abs(gp); float rag = (n2.g - 0.5) * 0.9 + (n3.r - 0.5) * 0.5;
        float inSq = smoothstep(0.5, -0.5, max(sq.x - 14.6, sq.y - 13.6) + rag);
        mw *= 1.0 - inSq * 0.85;
        gc *= 1.0 + mw * 0.235; gc.r *= 1.0 + mw * 0.05;
        gc = mix(gc, vec3(0.100, 0.110, 0.036) * (0.75 + 0.5 * tone), inSq * 0.62);
        float si = floor(gp.x / 3.66 + 0.5), sl = abs(gp.x - si * 3.66);
        if (abs(si) < 3.5 && abs(si) > 0.5) {
          float hs = fract(sin(si * 12.9898 + 4.1) * 43758.5453), on = smoothstep(0.16, -0.16, max(sl - 1.5, sq.y - 11.3) + rag * 0.30);
          vec3 st = mix(vec3(0.125, 0.122, 0.044), vec3(0.205, 0.165, 0.082), hs) * (0.72 + 0.55 * tone);
          float worn = smoothstep(2.6, 0.4, abs(sq.y - 9.6)) * 0.45 + 0.35;
          gc = mix(gc, st, on * (0.16 + 0.42 * hs * hs) * (0.50 + worn));
        }
        // bowlers' run-ups and the ends of the pitch, worn thin
        float ru = smoothstep(1.7, 0.2, abs(gp.x + sign(gp.y) * 0.9) + rag) * smoothstep(11.2, 12.4, sq.y) * smoothstep(27.0, 14.0, sq.y);
        float cr = smoothstep(2.6, 1.2, sq.x + rag * 0.6) * smoothstep(13.6, 11.8, sq.y + rag);
        gc = mix(gc, vec3(0.185, 0.145, 0.074) * (0.7 + 0.6 * tone), clamp(ru * 0.42 + cr * 0.55, 0.0, 0.7) * smoothstep(0.2, 0.7, n3.g + 0.15));
        // paint: the sponsor at each end, and the inner circle's discs
        float en = sign(gp.y); vec2 lu = vec2(gp.x * en, abs(gp.y) - uGround.y * 0.66) / vec2(33.0, 12.5); lu.y = -lu.y;
        if (abs(lu.x) < 0.5 && abs(lu.y) < 0.5) { float lg = texture2D(uLogo, vec2(0.5 - lu.x, 0.5 - lu.y)).r; gc = mix(gc, vec3(0.62, 0.65, 0.58) * (0.70 + 0.45 * blade), lg * (0.27 + 0.20 * smoothstep(0.25, 0.7, blade))); }
        float cz = max(sq.y - 10.06, 0.0), cr2 = length(vec2(gp.x, cz)); 
        if (abs(cr2 - 27.43) < 0.5) { float along = sq.y > 10.06 ? 10.06 + atan(cz, sq.x) * 27.43 : sq.y; float c1 = (fract(along / 4.57 + 0.5) - 0.5) * 4.57; gc = mix(gc, vec3(0.86), smoothstep(0.17, 0.13, length(vec2(c1, cr2 - 27.43)))); }
        // outside the rope it is not looked after as well
        float el = length(gp / uGround.xy); gc *= mix(1.0, 0.82, smoothstep(1.0, 1.01, el));
        diffuseColor.rgb = gc;`)
        .replace('#include <normal_fragment_maps>', `
        { float hgt = (blade * 0.012 + n3.g * 0.010) * near; vec2 dH = vec2(dFdx(hgt), dFdy(hgt)); vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition); vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1); normal = normalize(abs(det) * normal - sign(det) * (dH.x * r1 + dH.y * r2)); }`)
        .replace('#include <emissivemap_fragment>', `
        { // sunlight coming through the blades when you look towards it
          vec3 vv = normalize(vW - cameraPosition); float bl = pow(max(dot(normalize(vv.xz + 1e-4), normalize(uSunW.xz + 1e-4)), 0.0), 3.0) * (1.0 - abs(vv.y)) * step(uSunW.w, 1.5) * step(0.5, uSunW.w);
          totalEmissiveRadiance += gc * vec3(1.05, 1.15, 0.45) * bl * 0.62 * stadiumLight(vW) * (0.55 + 0.9 * blade); }`);
    };
    return m;
  }
  // blades standing up round a low camera, wrapped so that they are always underfoot wherever it goes
  function tufts(U) {
    const g = new THREE.InstancedBufferGeometry(), pos = [], tip = [];
    for (let k = 0; k < 5; k++) { const a = k * 1.257 + 0.3, ox = Math.cos(a * 2.1) * 0.02, oz = Math.sin(a * 1.7) * 0.02, dx = Math.cos(a) * 0.0035, dz = Math.sin(a) * 0.0035, lx = Math.cos(a * 3.3) * 0.012, lz = Math.sin(a * 2.9) * 0.012, h = 0.018 + 0.010 * ((k * 7) % 5) / 5; pos.push(ox - dx, 0, oz - dz, ox + dx, 0, oz + dz, ox + lx, h, oz + lz); tip.push(0, 0, 1); }
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('aTip', new THREE.Float32BufferAttribute(tip, 1));
    const N = 26000, off = new Float32Array(N * 3), r = rnd(3); for (let i = 0; i < N * 3; i++) off[i] = r();
    g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3)); g.instanceCount = N;
    const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: Object.assign({ uAt: { value: new THREE.Vector3() }, uSunC: U.uSunC, uSkyC: U.uSkyC }, CK.Lens.U, U),
      vertexShader: `attribute float aTip; attribute vec3 aOff; uniform vec3 uAt; varying float vT; varying vec3 vP; varying float vR;
        void main() { float R = 5.0; vec2 c = (fract(aOff.xy - uAt.xz / (2.0 * R)) - 0.5) * 2.0 * R; float d = length(c); float a = aOff.z * 6.283; vec3 p = position; p.xz = mat2(cos(a), -sin(a), sin(a), cos(a)) * p.xz;
          vec3 w = vec3(c.x + uAt.x, 0.0, c.y + uAt.z); vec2 s = abs(w.xz); float bare = step(s.x, 1.75) * step(s.y, 11.9), sq = step(s.x, 14.6) * step(s.y, 13.6);
          float k = (1.0 - bare) * (1.0 - sq) * smoothstep(5.0, 3.2, d) * (0.6 + 0.8 * aOff.z); vT = aTip; vR = aOff.z; w += p * vec3(1.0 + d * 0.25, 1.0, 1.0 + d * 0.25) * k; vP = w; gl_Position = projectionMatrix * viewMatrix * vec4(w, 1.0); }`,
      fragmentShader: GRASS.replace('varying vec3 vW;', '') + CK.GLSL.light + `uniform vec3 uSunC, uSkyC; varying float vT, vR; varying vec3 vP;
        void main() { vec2 vd = normalize(vP.xz - cameraPosition.xz); float mw = mowLean(vP.xz, vd); vec3 c = mix(uGLo, uGHi, 0.30 + 0.45 * vR) * (1.0 + mw * 0.2) * mix(0.72, 1.12, vT); c = mix(c, vec3(0.24, 0.21, 0.08), step(0.96, vR) * 0.5);
          float bl = pow(max(dot(vd, normalize(uSunW.xz)), 0.0), 3.0) * step(uSunW.w, 1.5);
          c *= uSunC * stadiumLight(vP) * (0.62 + 0.7 * bl) + c * uSkyC; gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; return mesh;
  }

  // The pitch: rolled clay with the grass shaved off it, cracks, foot holes at the ends, scuffs on a length, chalk.
  const pitchCache = {};
  function pitchTexture(kind) {
    if (pitchCache[kind]) return pitchCache[kind];
    const base = kind === 'green' ? [172, 168, 116] : kind === 'dusty' ? [199, 166, 122] : [192, 174, 136];
    const bump = document.createElement('canvas'); bump.width = 512; bump.height = 4096; const b = bump.getContext('2d');
    const t = canvasTex(512, 4096, (g, w, h) => {
      const sx = w / 3.3, sz = h / 23.6, cx = w / 2, cz = h / 2, r = rnd(kind === 'green' ? 11 : kind === 'dusty' ? 23 : 5);
      g.fillStyle = 'rgb(' + base + ')'; g.fillRect(0, 0, w, h); b.fillStyle = '#808080'; b.fillRect(0, 0, w, h);
      const soft = (x, y, rx, ry, c0) => { g.save(); g.translate(x, y); g.scale(rx, ry); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(' + c0 + ')'); q.addColorStop(1, 'rgba(' + c0.split(',').slice(0, 3).join(',') + ',0)'); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); };
      for (let i = 0; i < 260; i++) soft(r() * w, r() * h, 30 + r() * 90, 60 + r() * 260, r() < 0.5 ? '232,214,176,' + (0.10 + r() * 0.12) : '132,104,66,' + (0.07 + r() * 0.10));
      // the roller's lengthwise grain
      for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(244,232,202,0.055)' : 'rgba(96,72,40,0.06)'; g.fillRect(r() * w, r() * h, 1 + r() * 2, 40 + r() * 240); }
      for (let i = 0; i < 30000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,246,220,0.16)' : 'rgba(84,60,30,0.17)'; const q = 1 + r() * 2.4; g.fillRect(r() * w, r() * h, q, q * (1 + r())); }
      // grass left on it: dead and pale, or live on a green one
      const nG = kind === 'green' ? 26000 : kind === 'dusty' ? 1500 : 7000;
      for (let i = 0; i < nG; i++) { g.strokeStyle = kind === 'green' ? 'rgba(' + (74 + r() * 50 | 0) + ',' + (112 + r() * 44 | 0) + ',46,0.34)' : 'rgba(' + (150 + r() * 60 | 0) + ',' + (146 + r() * 40 | 0) + ',84,0.30)'; g.lineWidth = 1; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 7, y + (r() - 0.5) * 12); g.stroke(); }
      // cracks
      const crack = (x, y, a, len, wd) => { for (let i = 0; i < len; i++) { const nx = x + Math.cos(a) * 9, ny = y + Math.sin(a) * 9; g.strokeStyle = 'rgba(58,38,18,' + 0.55 * wd / 2.4 + ')'; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); g.strokeStyle = 'rgba(255,244,214,0.20)'; g.beginPath(); g.moveTo(x + 1.6, y + 1); g.lineTo(nx + 1.6, ny + 1); g.stroke(); b.strokeStyle = 'rgba(0,0,0,0.8)'; b.lineWidth = wd + 1; b.beginPath(); b.moveTo(x, y); b.lineTo(nx, ny); b.stroke(); x = nx; y = ny; a += (r() - 0.5) * 0.9; if (r() < 0.09 && wd > 1) crack(x, y, a + (r() < 0.5 ? 1 : -1) * (0.7 + r()), len * 0.45 | 0, wd * 0.65); } };
      const nC = kind === 'dusty' ? 46 : kind === 'green' ? 4 : 9; for (let i = 0; i < nC; i++) crack(r() * w, r() * h, r() < 0.65 ? Math.PI / 2 + (r() - 0.5) * 0.7 : r() * 6.28, (kind === 'dusty' ? 12 : 6) + r() * (kind === 'dusty' ? 26 : 12) | 0, (kind === 'dusty' ? 1.1 : 0.7) + r() * (kind === 'dusty' ? 1.5 : 0.7));
      for (const s of [-1, 1]) {
        // scuffs on a good length, and the holes the bowlers and batsmen have dug
        for (let i = 0; i < 90; i++) { const x = cx + (r() + r() - 1) * 0.75 * sx, y = cz + s * (2.2 + (r() + r()) * 2.9) * sz; soft(x, y, 3 + r() * 5, 5 + r() * 14, '92,62,30,' + (0.16 + r() * 0.22)); }
        soft(cx, cz + s * 4.8 * sz, 1.0 * sx, 3.2 * sz, '140,106,62,0.16');
        for (const [fx, fz, rx, rz, al] of [[0.62, 8.75, 0.34, 0.85, 0.34], [-0.62, 8.75, 0.34, 0.85, 0.34], [0.55, 7.5, 0.24, 0.8, 0.22], [-0.55, 7.5, 0.24, 0.8, 0.22], [0.08, 8.55, 0.42, 0.42, 0.26], [0.7, 10.1, 0.3, 0.7, 0.26], [-0.7, 10.1, 0.3, 0.7, 0.26]]) {
          soft(cx + fx * sx, cz + s * fz * sz, rx * sx, rz * sz, '96,68,36,' + al); b.save(); b.translate(cx + fx * sx, cz + s * fz * sz); b.scale(rx * sx, rz * sz); const q = b.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(0,0,0,' + al + ')'); q.addColorStop(1, 'rgba(0,0,0,0)'); b.fillStyle = q; b.fillRect(-1, -1, 2, 2); b.restore();
          for (let i = 0; i < 46; i++) { const x = cx + (fx + (r() + r() - 1) * rx) * sx, y = cz + s * (fz + (r() + r() - 1) * rz) * sz; g.fillStyle = r() < 0.6 ? 'rgba(74,50,24,0.42)' : 'rgba(240,224,190,0.38)'; g.fillRect(x, y, 1.5 + r() * 4, 2 + r() * 5); b.fillStyle = r() < 0.6 ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)'; b.fillRect(x, y, 3, 4); }
        }
      }
      g.globalCompositeOperation = 'multiply'; g.fillStyle = kind === 'green' ? 'rgb(208,206,184)' : 'rgb(207,196,174)'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
      // chalk: brushed on by hand, so not quite even, and worn where people stand
      const line = (x0, z0, x1, z1) => { const L = Math.hypot((x1 - x0) * sx, (z1 - z0) * sz), n = L / 2 | 0; for (let i = 0; i <= n; i++) { const k = i / n, x = cx + (x0 + (x1 - x0) * k) * sx, y = cz + (z0 + (z1 - z0) * k) * sz; const worn = Math.abs(z0) < 9.4 && Math.abs(x - cx) < 0.8 * sx ? 0.62 : 0.95; g.fillStyle = 'rgba(250,249,244,' + (worn * (0.7 + 0.3 * r())) + ')'; const q = 0.052 * (x0 === x1 ? sx : sz); if (x0 === x1) g.fillRect(x - q / 2 + (r() - 0.5), y, q, 3); else g.fillRect(x, y - q / 2 + (r() - 0.5), 3, q); } };
      for (const s of [-1, 1]) { line(-1.6, s * 8.84, 1.6, s * 8.84); line(-1.32, s * 10.06, 1.32, s * 10.06); for (const x of [-1.32, 1.32]) line(x, s * 8.84, x, s * 11.5); for (const x of [-0.89, 0.89]) line(x, s * 8.84, x, s * 9.35); }
      // ragged edge into the grass
      g.globalCompositeOperation = 'destination-out';
      const bite = (x, y, q, al) => { const c = g.createRadialGradient(x, y, 0, x, y, q); c.addColorStop(0, 'rgba(0,0,0,' + al + ')'); c.addColorStop(0.55, 'rgba(0,0,0,' + al * 0.7 + ')'); c.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = c; g.fillRect(x - q, y - q, q * 2, q * 2); };
      for (let i = 0; i < 4600; i++) { const side = r() < 0.5, k = r() * r(), x = k * 30 - 6; bite(side ? w - x : x, r() * h, 5 + r() * 13, 0.35 + r() * 0.4); }
      for (let i = 0; i < 1500; i++) { const e = r() < 0.5, k = r() * r() * 64 - 8; bite(r() * w, e ? k : h - k, 6 + r() * 14, 0.4 + r() * 0.4); }
      g.globalCompositeOperation = 'source-over';
    });
    t.anisotropy = 16;
    const bt = new THREE.CanvasTexture(bump); bt.anisotropy = 8;
    return (pitchCache[kind] = { map: t, bump: bt });
  }

  // ---- pictures for the stands
  function standTextures() {
    const T = {};
    T.seat = repeat(canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#ffffff'); q.addColorStop(1, '#a9a9a9'); g.fillStyle = q; g.beginPath(); g.roundRect ? g.roundRect(5, 3, 54, 61, 12) : g.rect(5, 3, 54, 61); g.fill(); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(10, 30, 44, 3); })); T.seat.wrapT = THREE.ClampToEdgeWrapping;
    const box = (glow) => repeat(canvasTex(512, 128, (g, w, h) => { const r = rnd(8); g.fillStyle = glow ? '#000' : '#5b6e7c'; g.fillRect(0, 0, w, h);
      for (let i = 0; i < 4; i++) { const x = i * 128, lit = r() < 0.75; if (glow) { if (lit) { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#fff3d6'); q.addColorStop(1, '#6b5a3a'); g.fillStyle = q; g.fillRect(x + 5, 6, 118, h - 12); } } else { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#8fa7b8'); q.addColorStop(1, '#33424d'); g.fillStyle = q; g.fillRect(x + 5, 6, 118, h - 12); }
        g.fillStyle = glow ? '#000' : '#1b242b'; for (let p = 0; p < 4; p++) { const px = x + 14 + r() * 96; g.fillRect(px, 62, 15, 70); g.beginPath(); g.arc(px + 7, 53, 9, 0, 7); g.fill(); } g.fillStyle = glow ? '#000' : '#dfe4e6'; g.fillRect(x, 0, 5, h); } g.fillRect(0, 0, w, 5); }));
    T.glass = box(false); T.glassGlow = box(true);
    T.rib = repeat(canvasTex(128, 32, (g, w, h) => { g.fillStyle = '#c9ced1'; g.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.16)'; g.fillRect(i * 16, 0, 8, h); } g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 5, h); }));
    T.stair = repeat(canvasTex(32, 512, (g, w, h) => { g.fillStyle = '#b9b7ae'; g.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { const y = i * 12.8; g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, y, w, 4); g.fillStyle = i % 2 ? '#e7d27a' : '#cfcdc4'; g.fillRect(0, y + 4, w, 2.4); } }));
    T.leafGeo = new THREE.IcosahedronGeometry(1, 2);
    T.leafMat = new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide });
    T.leafMat.onBeforeCompile = (sh) => { sh.uniforms.uNoise = { value: CK.Lens.noiseTexture() };
      sh.vertexShader = 'varying vec3 vL;\n' + sh.vertexShader.replace('#include <project_vertex>', '#include <project_vertex>\n vL = (modelMatrix * instanceMatrix * vec4(position, 1.0)).xyz;').replace('#include <begin_vertex>', 'vec3 transformed = position * (1.0 + 0.16 * sin(position.x * 7.0 + instanceMatrix[3].x) * sin(position.y * 6.0 + instanceMatrix[3].z) + 0.10 * sin(position.z * 13.0 + position.x * 9.0));');
      sh.fragmentShader = 'varying vec3 vL; uniform sampler2D uNoise;\n' + sh.fragmentShader.replace('#include <color_fragment>', 'float lf = texture2D(uNoise, vL.xy * 0.21 + vL.z * 0.13).g * 0.5 + texture2D(uNoise, vL.zy * 0.55 + vL.x * 0.2).g * 0.5; float ed = abs(dot(normalize(vNormal), normalize(vViewPosition))); if (ed < 0.75 * smoothstep(0.35, 0.62, texture2D(uNoise, vL.xy * 0.33 + vL.z * 0.21).g)) discard; diffuseColor.rgb = mix(vec3(0.018, 0.042, 0.010), vec3(0.105, 0.155, 0.035), smoothstep(0.32, 0.68, lf));'); };
    const cache = {};
    T.skyline = (kind) => cache[kind] || (cache[kind] = (() => { const t = canvasTex(4096, 256, (g, w, h) => {
      const r = rnd(kind.length * 31 + 7); g.clearRect(0, 0, w, h);
      const ridge = (base, amp, col, rough) => { const n = 7, ph = []; for (let i = 0; i < n; i++) ph.push(r() * 6.28); g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) { let y = 0; for (let i = 0; i < n; i++) y += Math.sin(x / w * 6.2832 * (i * 2 + 2) + ph[i]) / (i * rough + 1); g.lineTo(x, base - y * amp); } g.lineTo(w, h); g.fill(); };
      if (kind === 'hills') { ridge(112, 38, '#8797a6', 0.7); ridge(150, 26, '#6e8088', 0.8); ridge(192, 14, '#56674f', 1); }
      else if (kind === 'desert') { ridge(188, 14, '#c0a985', 1); ridge(208, 8, '#a98e67', 1); }
      else if (kind === 'sea') { ridge(196, 12, '#8ba0ae', 1); g.fillStyle = '#4c7f97'; g.fillRect(0, 216, w, 40); }
      else ridge(198, 9, '#7f9080', 1.2);
      if (kind === 'city' || kind === 'sea') for (let L = 0; L < 2; L++) for (let x = 0; x < w;) { const bw = 16 + r() * 44, tall = Math.pow(Math.max(0, Math.sin(x / w * 12.6 + 1)), 2), bh = (18 + r() * 40 + tall * r() * 130) * (L ? 0.75 : 1); if (r() < (kind === 'sea' ? 0.4 : 0.85)) { const v = (L ? 104 : 140) + r() * 26; g.fillStyle = 'rgb(' + (v - 8 | 0) + ',' + (v + 2 | 0) + ',' + (v + 14 | 0) + ')'; g.fillRect(x, 214 - bh, bw, bh + 42); g.fillStyle = 'rgba(40,52,66,0.30)'; for (let yy = 214 - bh + 5; yy < 214; yy += 6) g.fillRect(x + 3, yy, bw - 6, 2.6); g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x, 214 - bh, bw * 0.3, bh + 42); } x += bw + r() * 10; }
      for (let i = 0; i < 1500; i++) { const x = r() * w, q = 5 + r() * 11; g.fillStyle = kind === 'desert' ? 'rgb(' + (120 + r() * 26 | 0) + ',' + (112 + r() * 22 | 0) + ',72)' : 'rgb(' + (58 + r() * 26 | 0) + ',' + (78 + r() * 30 | 0) + ',' + (48 + r() * 16 | 0) + ')'; if (kind === 'desert' && r() < 0.8) continue; g.beginPath(); g.ellipse(x, 226 + r() * 18, q, q * 0.9, 0, 0, 7); g.fill(); }
      g.fillStyle = kind === 'sea' ? '#4c7f97' : kind === 'desert' ? '#a98f66' : '#5d6d49'; g.fillRect(0, 240, w, 16); }); t.wrapS = THREE.RepeatWrapping; return t; })());
    return T;
  }

  function boardsTexture() {
    return canvasTex(4096, 128, (g, w, h) => {
      g.setTransform(2, 0, 0, 2, 0, 0); w /= 2; h /= 2;
      const words = [SPONSORS[0], 'HOWZAT', SPONSORS[3], SPONSORS[1], 'TOP OF OFF', SPONSORS[2], SPONSORS[5], SPONSORS[4]];
      const cols = [['#b3261e', '#f3efe2'], ['#10231c', '#e9c46a'], ['#f3efe2', '#10231c'], ['#1d4e89', '#f3efe2'], ['#e9c46a', '#10231c'], ['#2a6f4f', '#f3efe2'], ['#f3efe2', '#b3261e'], ['#22303a', '#e9c46a']];
      const pw = w / words.length;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < words.length; i++) {
        g.fillStyle = cols[i][0]; g.fillRect(i * pw, 0, pw, h);
        g.fillStyle = cols[i][1]; g.font = '700 34px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
        g.fillText(words[i], i * pw + pw / 2, h / 2 + 2);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(i * pw, 0, 3, h);
      }
    });
  }

  // the perimeter screens when something has happened: one word, over and over
  function paintFlash(g, w, h, word, bg, fg) {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.font = '900 46px ' + FONT;
    const n = 8, pw = w / n;
    for (let i = 0; i < n; i++) { g.fillText(word, i * pw + pw / 2, h / 2 + 3); g.fillStyle = fg; }
  }
  // triangular cushions along the rope, in the sponsors' colours
  function cushionTexture() {
    return canvasTex(2048, 64, (g, w, h) => {
      g.setTransform(2, 0, 0, 2, 0, 0); w /= 2; h /= 2;
      const cols = [['#f4f1e6', '#b3261e'], ['#1d4e89', '#f4f1e6'], ['#e9c46a', '#10231c'], ['#f4f1e6', '#1d4e89']];
      const n = 8, pw = w / n;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 20px ' + FONT;
      for (let i = 0; i < n; i++) {
        const c = cols[i % cols.length];
        g.fillStyle = c[0]; g.fillRect(i * pw, 0, pw, h);
        g.fillStyle = c[1]; g.fillText(SPONSORS[(i * 3 + 1) % SPONSORS.length], i * pw + pw / 2, h / 2 + 1);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(i * pw, 0, 2, h);
      }
    });
  }

  function blobTexture() {
    return canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
  }

  function stumpTexture(plain) {
    return canvasTex(64, 512, (g, w, h) => {
      if (!plain) {                                                   // one-day stumps: painted, with the sponsor's name up them
        const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, '#123c8c'); q.addColorStop(0.5, '#2a68d8'); q.addColorStop(1, '#123c8c'); g.fillStyle = q; g.fillRect(0, 0, w, h);
        g.fillStyle = '#f4c430'; g.fillRect(0, h * 0.12, w, 9); g.fillRect(0, h * 0.80, w, 9);
        g.save(); g.translate(w / 2, h * 0.46); g.rotate(-Math.PI / 2); g.fillStyle = '#ffffff'; g.font = '900 52px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KESTREL AIR', 0, 3); g.restore(); return;
      }
      const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, '#d8b06c'); q.addColorStop(0.5, '#f0d29a'); q.addColorStop(1, '#d8b06c'); g.fillStyle = q; g.fillRect(0, 0, w, h);
      const r = rnd(4); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(120,76,30,' + (0.05 + r() * 0.12) + ')'; g.fillRect(r() * w, 0, 1 + r() * 2, h); }
      g.fillStyle = '#b3261e'; g.fillRect(0, h * 0.30, w, h * 0.34); g.fillStyle = '#f4f1e6'; g.fillRect(0, h * 0.285, w, 7); g.fillRect(0, h * 0.64, w, 7);
      g.save(); g.translate(w / 2, h * 0.47); g.rotate(-Math.PI / 2); g.fillStyle = '#f4f1e6'; g.font = '900 30px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText('KESTREL AIR', 0, 2); g.restore();
    });
  }
  // Three stumps and two bails, with lights in them that come on when the wicket is broken. A stump the ball hits
  // hard comes out of the ground and cartwheels; the others are knocked back.
  function makeWicket(mats) {
    const g = new THREE.Group(), stumps = [], bails = [];
    const led = new THREE.MeshStandardMaterial({ color: '#3a1512', emissive: '#ff2a12', emissiveIntensity: 0, roughness: 0.4 });
    const sg = new THREE.CylinderGeometry(0.0185, 0.0185, F.STUMP_H - 0.04, 14), tg = new THREE.CylinderGeometry(0.0188, 0.0188, 0.04, 14), pg = new THREE.ConeGeometry(0.0175, 0.09, 10); pg.rotateX(Math.PI);
    for (const x of [-0.095, 0, 0.095]) {
      const piv = new THREE.Group(); piv.position.set(x, 0, 0);       // pivot at the foot of the stump so it can topple
      const m = new THREE.Mesh(sg, mats.stump); m.position.y = (F.STUMP_H - 0.04) / 2; m.rotation.y = 1.6;
      const t = new THREE.Mesh(tg, led); t.position.y = F.STUMP_H - 0.02; const pt = new THREE.Mesh(pg, mats.bail); pt.position.y = -0.045;
      piv.add(m, t, pt); g.add(piv);
      stumps.push({ piv, x0: x, rx: 0, rz: 0, tx: 0, tz: 0, v: new THREE.Vector3(), w: new THREE.Vector3(), fly: false });
    }
    const bg = new THREE.CylinderGeometry(0.0105, 0.0105, 0.105, 10), kg = new THREE.CylinderGeometry(0.0135, 0.0135, 0.05, 10);
    for (const x of [-0.0475, 0.0475]) {
      const m = new THREE.Group(); m.add(new THREE.Mesh(bg, mats.bail), new THREE.Mesh(kg, led));
      m.rotation.z = Math.PI / 2; m.position.set(x, F.STUMP_H + 0.010, 0); g.add(m);
      bails.push({ m, home: m.position.clone(), v: new THREE.Vector3(), on: true, spin: 0 });
    }
    return { g, stumps, bails, led, broken: false, t: 0 };
  }
  function breakWicket(w, dirZ, force, rng) {
    if (w.broken) return;
    w.broken = true; w.t = 0;
    const f = Math.min(1, 0.45 + force / 30), hit = force > 17 ? Math.floor(rng() * 3) : -1;
    w.stumps.forEach((s, i) => {
      s.tx = dirZ * (0.10 + rng() * 0.55) * f; s.tz = (rng() - 0.5) * 0.5 * f;
      if (i === hit) { s.fly = true; s.v.set((rng() - 0.5) * 1.6, 1.6 + rng() * 1.5, dirZ * (2.6 + rng() * 2.6) * f); s.w.set(dirZ * (7 + rng() * 9), (rng() - 0.5) * 3, (rng() - 0.5) * 5); }
      else if (hit < 0 && force < 9) { s.tx *= 0.25; s.tz *= 0.25; }
    });
    for (const b of w.bails) { b.on = false; b.v.set((rng() - 0.5) * 2.5, 2.2 + rng() * 2.4 * f, dirZ * (1 + rng() * 3) * f); b.spin = 8 + rng() * 14; }
  }
  function resetWicket(w) {
    w.broken = false; w.t = 0; w.led.emissiveIntensity = 0;
    for (const s of w.stumps) { s.rx = s.rz = s.tx = s.tz = 0; s.fly = false; s.piv.position.set(s.x0, 0, 0); s.piv.rotation.set(0, 0, 0); }
    for (const b of w.bails) { b.on = true; b.m.position.copy(b.home); b.m.rotation.set(0, 0, Math.PI / 2); b.v.set(0, 0, 0); }
  }
  const upv = new THREE.Vector3();
  function updateWicket(w, dt) {
    if (!w.broken) return;
    w.t += dt; w.led.emissiveIntensity = w.t < 4 ? (Math.sin(w.t * 26) > -0.5 ? 9 : 2.5) : Math.max(0, 9 - (w.t - 4) * 9);
    const k = 1 - Math.exp(-12 * dt);
    for (const s of w.stumps) {
      if (!s.fly) { s.rx += (s.tx - s.rx) * k; s.rz += (s.tz - s.rz) * k; s.piv.rotation.set(s.rx, 0, s.rz); continue; }
      // a stick in the air: its middle falls, it turns about that, and an end catches the ground
      s.v.y -= 9.81 * dt; s.piv.rotation.x += s.w.x * dt; s.piv.rotation.y += s.w.y * dt; s.piv.rotation.z += s.w.z * dt; s.piv.position.addScaledVector(s.v, dt);
      upv.set(0, F.STUMP_H, 0).applyEuler(s.piv.rotation); const low = Math.min(s.piv.position.y, s.piv.position.y + upv.y) - 0.018;
      if (low < 0) { s.piv.position.y -= low; if (s.v.y < 0) s.v.y *= -0.3; s.v.x *= 0.72; s.v.z *= 0.72; s.w.multiplyScalar(0.55); const lie = Math.asin(Math.max(-1, Math.min(1, upv.y / F.STUMP_H))); if (Math.abs(s.v.y) < 0.5) { s.v.y = 0; s.piv.rotation.x += Math.sign(Math.cos(s.piv.rotation.x) * Math.sin(s.piv.rotation.x) || 1) * lie * Math.min(1, 9 * dt); } }
    }
    for (const b of w.bails) {
      if (b.on) continue;
      b.v.y -= 9.81 * dt;
      b.m.position.addScaledVector(b.v, dt);
      b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * 0.6 * dt;
      if (b.m.position.y < 0.012) { b.m.position.y = 0.012; b.v.set(b.v.x * 0.4, Math.abs(b.v.y) * 0.25, b.v.z * 0.4); b.spin *= 0.5; if (Math.abs(b.v.y) < 0.4) { b.v.set(0, 0, 0); b.spin = 0; } }
    }
  }

  function create(canvas, pitchKind) {
    const L = CK.Lens, LU = L.U;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    let maxDpr = Math.min(window.devicePixelRatio || 1, 2), scale = 1;
    renderer.setPixelRatio(maxDpr);
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    renderer.toneMapping = THREE.CustomToneMapping; renderer.toneMappingExposure = 1;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#c6dcf2', 220, 1100);                 // switches haze on; its colour and depth are set in gfx.js
    const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.25, 1600);

    // light: the sun (or the main bank of floodlights) with a shadow, a second light from across the ground, and the sky
    const sunDir = new THREE.Vector3(-0.62, 0.60, 0.34).normalize();
    const hemi = new THREE.HemisphereLight('#bcd6ff', '#5b6b34', 0.5); scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff1da', 4.4), fill = new THREE.DirectionalLight('#dfe9ff', 0.0), fill2 = new THREE.DirectionalLight('#e6eeff', 0.0); scene.add(fill2);
    sun.position.copy(sunDir).multiplyScalar(200); fill.position.set(80, 60, -50);
    scene.add(sun, sun.target, fill, fill.target);
    const lightDir = sunDir.clone();
    let shadowsOn = true, sx = 0, sz = 0, sr = 30, mapSize = 2048;
    sun.castShadow = true; sun.shadow.mapSize.set(mapSize, mapSize); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2;
    function focusShadow(x, z, radius) {
      if (!shadowsOn) return;
      // move in whole texels so the edges do not crawl as the camera pans
      const r = Math.min(95, Math.max(5, Math.ceil(radius))), step = (2 * r) / mapSize * 4;
      sr = r; sx = Math.round(x / step) * step; sz = Math.round(z / step) * step;
      sun.target.position.set(sx, 0, sz);
      sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position);
      const c = sun.shadow.camera;
      if (c.right !== r) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 20; c.far = 320; c.updateProjectionMatrix(); }
    }
    const shadowAt = (x, z) => shadowsOn && Math.abs(x - sx) < sr * 0.92 && Math.abs(z - sz) < sr * 0.92;
    function setShadows(on, size) {
      shadowsOn = !!on; sun.castShadow = shadowsOn;
      if (size && size !== mapSize) { mapSize = size; sun.shadow.mapSize.set(size, size); if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; } }
    }

    // sky, and the light it puts on everything that shines
    const sky = L.makeSky(); scene.add(sky.mesh);
    const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = L.makeSky(); let envRT = null;
    const envGround = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: '#3c5a22', toneMapped: false, fog: false })); envGround.rotation.x = -Math.PI / 2; envGround.position.y = -1;
    const envStand = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 3.4, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#565a5e', side: THREE.BackSide, toneMapped: false, fog: false })); envStand.position.y = 0.6;
    const envLamps = new THREE.Group(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.3, m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 16.5, 17), side: THREE.DoubleSide, toneMapped: false, fog: false })); m.position.set(Math.cos(a) * 7, 4.6, Math.sin(a) * 7); m.lookAt(0, 0, 0); envLamps.add(m); }
    envScene.add(envSky.mesh, envGround, envStand, envLamps);
    function relightEnv() { const rt = pmrem.fromScene(envScene, 0.02, 0.1, 40); if (envRT) envRT.dispose(); envRT = rt; useEnv(); }
    // the reflected surroundings light everything; the fast setting makes do with a stronger plain sky
    function useEnv() { const on = quality !== 'low', had = !!scene.environment; scene.environment = on ? envRT.texture : null; hemi.intensity = look.hemi[2] + (on ? 0 : look.env * (night ? 0.5 : 1.25)); if (had !== on) scene.traverse((o) => { for (const m of [].concat(o.material || [])) if (m.isMeshStandardMaterial) m.needsUpdate = true; }); }

    // outfield
    const GU = { uMow: { value: new THREE.Vector4(0, 5.6, 0, 0) }, uGround: { value: new THREE.Vector4(A, B, 0, 0) }, uNoise: { value: L.noiseTexture() }, uBlades: { value: bladeTexture() }, uLogo: { value: logoTexture(SPONSORS[0]) },
                 uGLo: { value: new THREE.Color(0.029, 0.054, 0.010) }, uGHi: { value: new THREE.Color(0.096, 0.142, 0.030) }, uSunC: { value: new THREE.Color(1.2, 1.1, 1.0) }, uSkyC: { value: new THREE.Color(0.3, 0.34, 0.4) } };
    const stadium = new THREE.Group(); scene.add(stadium);           // everything out to the skyline, stretched to the ground's size
    const ground = new THREE.Mesh(new THREE.RingGeometry(0.01, 1, 96, 6), outfieldMaterial(GU));
    ground.rotation.x = -Math.PI / 2; ground.scale.set(A + 4.8, B + 4.8, 1); ground.receiveShadow = true; stadium.add(ground);
    const turf = tufts(GU); scene.add(turf);

    // pitch
    const pt = pitchTexture(pitchKind || 'flat');
    const pitchMat = new THREE.MeshStandardMaterial({ map: pt.map, bumpMap: pt.bump, bumpScale: 1.6, roughness: 0.88, transparent: true, envMapIntensity: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 23.6), pitchMat);
    pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.004; pitch.receiveShadow = true; pitch.renderOrder = 1; scene.add(pitch);
    // where the ball has pitched in this match: the bruises stay on the surface
    const NM = 260, marks = new THREE.InstancedMesh(new THREE.CircleGeometry(1, 10), new THREE.MeshBasicMaterial({ color: '#5a3d20', transparent: true, opacity: 0.30, depthWrite: false }), NM); marks.count = 0; marks.frustumCulled = false; marks.renderOrder = 2; scene.add(marks);
    let nMark = 0; const mm = new THREE.Matrix4(), mq = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.PI / 2), mp = new THREE.Vector3(), ms = new THREE.Vector3();
    function addMark(x, z, speed) { mp.set(x, 0, z); playRoot.localToWorld(mp); if (Math.abs(mp.x) > 1.6 || Math.abs(mp.z) > 11.6) return; mp.y = 0.0075; const k = 0.018 + 0.0006 * (speed || 25); mm.compose(mp, mq, ms.set(k, k * 1.9, 1)); marks.setMatrixAt(nMark % NM, mm); nMark++; marks.count = Math.min(nMark, NM); marks.instanceMatrix.needsUpdate = true; }
    function clearMarks() { nMark = 0; marks.count = 0; }

    // rope, cushions and the screens round the boundary
    const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, o));
    const pts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(A * Math.cos(a), 0.05, B * Math.sin(a))); }
    const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 256, 0.045, 6, true), std({ color: '#f4f1e6' })); stadium.add(rope);
    const cush = cushionTexture(); cush.wrapS = THREE.RepeatWrapping;
    const cushM = std({ map: cush, side: THREE.DoubleSide, roughness: 0.6 });
    const cu = new THREE.Mesh(ringStrip(A + 0.08, B + 0.08, 0.02, A + 0.42, B + 0.42, 0.34, 160, 10), cushM); cu.castShadow = true; stadium.add(cu);
    stadium.add(new THREE.Mesh(ringStrip(A + 0.42, B + 0.42, 0.34, A + 0.72, B + 0.72, 0.02, 160, 10), std({ color: '#d9d6cc', side: THREE.DoubleSide })));
    const bt = boardsTexture(); bt.wrapS = THREE.RepeatWrapping;
    // light-emitting panels: brighter than anything the sun lights, with the dots showing when you are close
    const led = (map, k) => { const m = new THREE.MeshBasicMaterial({ map, side: THREE.DoubleSide }); m.color.setScalar(k); m.onBeforeCompile = (sh) => { sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      { vec2 px = vMapUv * vec2(2048.0, 64.0); float w = max(fwidth(px.x), fwidth(px.y)); vec2 q = fract(px) - 0.5; diffuseColor.rgb *= mix(1.15 - 1.5 * dot(q, q), 0.9, clamp(w * 1.6, 0.0, 1.0)); }`); }; return m; };
    const boardMat = led(bt, 1.15);
    const brd = new THREE.Mesh(ringStrip(A + 4.6, B + 4.6, 0.06, A + 4.68, B + 4.68, 1.08, 160, 5), boardMat); brd.castShadow = true; stadium.add(brd);
    stadium.add(new THREE.Mesh(ringStrip(A + 4.72, B + 4.72, 1.10, A + 5.2, B + 5.2, 0, 160, 1), std({ color: '#20262b', side: THREE.DoubleSide })));
    const flashTex = canvasTex(2048, 64, (g, w, h) => paintFlash(g, w, h, 'FOUR', '#e9c46a', '#10231c')); flashTex.wrapS = THREE.RepeatWrapping;
    const rt2 = bt.clone(); rt2.wrapS = THREE.RepeatWrapping; rt2.needsUpdate = true; const ribbonMat = led(rt2, 1.25);
    let flashT = 0, clock = 0;
    // the screens round the boundary: an event takes them over for a few seconds, flashing
    function boardsFlash(word, bg, fg, seconds) {
      const c = flashTex.image; paintFlash(c.getContext('2d'), c.width, c.height, word, bg, fg); flashTex.needsUpdate = true;
      flashT = seconds || 3; shout = { word, bg, fg }; shoutT = flashT + 0.8; drawBoard();
    }

    // the flame jets behind the rope: they go up for a six or a wicket
    const fire = { t: 0, T: 0, u: { uT: { value: 0 }, uK: { value: 0 } }, g: new THREE.Group() };
    {
      const m = new THREE.ShaderMaterial({ uniforms: fire.u, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide,
        vertexShader: 'varying vec2 vU; varying float vS; void main() { vU = uv; vec4 c = modelMatrix * vec4(0.0, 0.0, 0.0, 1.0); vS = fract(c.x * 0.37 + c.z * 0.11); vec4 v = viewMatrix * c; v.x += position.x * (0.55 + 0.9 * uv.y); vec4 w = modelMatrix * vec4(0.0, position.y, 0.0, 1.0); v.y = (viewMatrix * w).y; v.z = (viewMatrix * w).z; gl_Position = projectionMatrix * v; }',
        fragmentShader: `varying vec2 vU; varying float vS; uniform float uT, uK;
          float h(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
          float n(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f); return mix(mix(h(i), h(i + vec2(1.0, 0.0)), f.x), mix(h(i + vec2(0.0, 1.0)), h(i + vec2(1.0, 1.0)), f.x), f.y); }
          void main() { float x = vU.x * 2.0 - 1.0, y = vU.y; vec2 q = vec2(x * 2.2 + vS * 20.0, y * 3.2 - uT * 5.5);
            float f = n(q) * 0.6 + n(q * 2.3) * 0.3 + n(q * 5.0) * 0.12, top = uK * (0.75 + 0.25 * n(vec2(uT * 3.0, vS * 9.0)));
            float body = smoothstep(0.0, 0.35, (1.0 - abs(x) * (1.1 + y * 0.6)) * 1.1 - f * 0.55 * (0.4 + y)) * smoothstep(top, top - 0.45, y + f * 0.18);
            vec3 c = mix(vec3(1.0, 0.86, 0.45), vec3(1.0, 0.30, 0.04), smoothstep(0.05, 0.85, y + abs(x) * 0.5)); gl_FragColor = vec4(c * body * 3.2, body); }` });
      const ge = new THREE.PlaneGeometry(2.6, 7.5, 1, 6); ge.translate(0, 3.75, 0);
      for (let i = 0; i < 8; i++) { const a = (i + 0.5) / 8 * Math.PI * 2, o = new THREE.Mesh(ge, m); o.frustumCulled = false; o.userData.a = a; fire.g.add(o); }
      fire.g.visible = false; scene.add(fire.g);
    }
    function flames(sec) {
      fire.T = sec || 1.6; fire.t = 0;
      for (const o of fire.g.children) o.position.set((F.BOUND_A + 2.2) * Math.cos(o.userData.a), 0, (F.BOUND_B + 2.2) * Math.sin(o.userData.a));
    }
    function tickFlames(dt) {
      if (fire.T <= 0) { if (fire.g.visible) fire.g.visible = false; return; }
      fire.t += dt; const k = Math.min(1, fire.t / 0.18) * Math.min(1, Math.max(0, (fire.T - fire.t) / 0.5)); fire.g.visible = true; fire.u.uT.value += dt; fire.u.uK.value = k; if (fire.t >= fire.T) fire.T = 0;
    }

    // floodlight towers
    const T = standTextures(); T.ribbonMat = ribbonMat; T.lampMat = new THREE.MeshBasicMaterial({ color: '#dfe5ea' });
    const glowTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 1, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(240,246,255,0.5)'); gr.addColorStop(0.4, 'rgba(220,232,255,0.12)'); gr.addColorStop(1, 'rgba(220,232,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    const bank = canvasTex(256, 160, (g, w, h) => { g.fillStyle = '#15191d'; g.fillRect(0, 0, w, h); for (let j = 0; j < 5; j++) for (let i = 0; i < 8; i++) { const x = 16 + i * 32, y = 16 + j * 32, q = g.createRadialGradient(x, y, 1, x, y, 13); q.addColorStop(0, '#fff'); q.addColorStop(0.7, '#e8eef5'); q.addColorStop(1, '#59636c'); g.fillStyle = q; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); } });
    const towers = new THREE.Group(), glows = []; stadium.add(towers); const headMat = new THREE.MeshBasicMaterial({ map: bank }), steel = std({ color: '#aab1b6', roughness: 0.5, metalness: 0.4 });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2, x = (A + 52) * Math.cos(a), z = (B + 52) * Math.sin(a);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.5, 66, 10), steel); pole.position.set(x, 33, z); towers.add(pole);
      const head = new THREE.Group(); head.position.set(x * 0.985, 68, z * 0.985); head.lookAt(0, 0, 0); towers.add(head);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(15, 9.4), headMat); face.position.z = 0.7; const back = new THREE.Mesh(new THREE.BoxGeometry(15.4, 9.8, 1.2), steel); head.add(face, back);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, fog: false, transparent: true, depthWrite: false, depthTest: true, blending: THREE.AdditiveBlending, color: '#dfe9ff' }));
      glow.position.copy(head.position).multiplyScalar(0.965); glow.scale.set(60, 60, 1); glow.visible = false; towers.add(glow); glows.push(glow);
    }

    // sight screens, and the two big screens
    const sbCanvas = document.createElement('canvas'); sbCanvas.width = 1024; sbCanvas.height = 512;
    const sbTex = new THREE.CanvasTexture(sbCanvas); sbTex.colorSpace = THREE.SRGBColorSpace; sbTex.anisotropy = 4;
    const sbMat = new THREE.MeshBasicMaterial({ map: sbTex }); sbMat.color.setScalar(1.35);
    // two thirds of each screen shows the pictures going out on television, unless there is something to shout about
    const SBU = { uFeed: { value: null }, uLive: { value: 0 }, uGain: { value: 1 } };
    sbMat.onBeforeCompile = (sh) => { Object.assign(sh.uniforms, SBU); sh.fragmentShader = 'uniform sampler2D uFeed; uniform float uLive, uGain;\n' + sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
        { vec2 q = vMapUv / vec2(0.625, 1.0); vec2 px = fract(vMapUv * vec2(340.0, 170.0)) - 0.5; float led = 1.0 - 0.10 * smoothstep(0.30, 0.5, max(abs(px.x), abs(px.y))) * smoothstep(0.020, 0.006, fwidth(vMapUv.x));
          if (uLive > 0.5 && q.x < 1.0) diffuseColor.rgb = texture2D(uFeed, q).rgb * uGain / max(diffuse.r, 0.01); diffuseColor.rgb *= led; }`); };
    const SCREENS = [{ th: Math.atan2(-1, -0.52), half: 0.135 }, { th: Math.atan2(1, 0.52), half: 0.135 }];
    const slats = canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.02 + 0.03 * ((i * 0.618) % 1)) + ')'; g.fillRect(0, i * 16, w, 15); g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(0, i * 16 + 15, w, 1); } g.fillStyle = 'rgba(0,0,0,0.16)'; for (let i = 1; i < 6; i++) g.fillRect(i * w / 6, 0, 1.5, h); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 4, w, 4); g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h); });
    const sightMat = std({ color: '#f3f1ea', side: THREE.DoubleSide, roughness: 0.8, map: slats });
    for (const s of [-1, 1]) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(15, 6.4), sightMat);
      screen.position.set(0, 4.4, s * (B + SCREEN_D)); stadium.add(screen);                     // (its frames: props.js)
    }
    for (const S of SCREENS) {
      const g = new THREE.Group(), d = 26.6; g.position.set((A + d) * Math.cos(S.th), 24.4, (B + d) * Math.sin(S.th)); g.lookAt(0, 8, 0); stadium.add(g);
      const fr = new THREE.Mesh(new THREE.BoxGeometry(21.4, 11.4, 1.1), std({ color: '#14191d', roughness: 0.6 })), face = new THREE.Mesh(new THREE.PlaneGeometry(20.4, 10.2), sbMat); face.position.z = 0.57; g.add(fr, face);
      for (const x of [-8, 8]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 26, 0.8), steel); leg.position.set(x, -18, -0.4); g.add(leg); }
    }
    let board = null, shout = null, shoutT = 0;
    function drawBoard() {
      const g = sbCanvas.getContext('2d'), W = 1024, H = 512, X = 640, o = board || { name: 'TOP OF OFF', key: '', shirt: '#123c2e', trim: '#e9c46a', score: '', overs: '', line: '', bats: [], bowler: null }, ff = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
      const fit = (t, x, y, w, px, wt, al) => { g.textAlign = al || 'left'; g.font = wt + ' ' + px + 'px ' + ff; const m = g.measureText(t).width; if (m > w) g.font = wt + ' ' + Math.floor(px * w / m) + 'px ' + ff; g.fillText(t, x, y); };
      const ink = (hex) => { const c = parseInt(hex.slice(1), 16); return 0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255) > 150 ? '#101418' : '#ffffff'; };
      g.textBaseline = 'middle';
      // the window: a shout, or the name of the show when there is no picture to put in it
      const w = shout || { word: o.name, bg: o.shirt, fg: o.trim }, q = g.createLinearGradient(0, 0, X, H); q.addColorStop(0, w.bg); q.addColorStop(1, '#0b0f14'); g.fillStyle = q; g.fillRect(0, 0, X, H);
      g.save(); g.beginPath(); g.rect(0, 0, X, H); g.clip(); g.fillStyle = 'rgba(255,255,255,0.07)'; for (let i = -2; i < 8; i++) { g.beginPath(); g.moveTo(i * 130, H); g.lineTo(i * 130 + 60, H); g.lineTo(i * 130 + 230, 0); g.lineTo(i * 130 + 170, 0); g.fill(); } g.fillStyle = w.fg; fit(w.word, X / 2, H / 2 + 10, X - 70, shout ? 300 : 120, 900, 'center'); g.restore();
      // the card
      g.fillStyle = '#0e131a'; g.fillRect(X, 0, W - X, H); g.fillStyle = o.shirt; g.fillRect(X, 0, W - X, 74); g.fillStyle = o.trim; g.fillRect(X, 74, W - X, 6); g.fillStyle = ink(o.shirt); fit(o.name, X + 20, 40, W - X - 40, 52, 800);
      g.fillStyle = '#ffffff'; fit(o.score, X + 20, 146, 236, 122, 900); g.fillStyle = '#e9c46a'; fit(o.overs, W - 20, 132, 124, 54, 800, 'right'); g.fillStyle = '#9aa6b4'; fit('OVERS', W - 20, 174, 120, 26, 700, 'right');
      g.fillStyle = '#e9c46a'; g.fillRect(X, 212, W - X, 46); g.fillStyle = '#101418'; fit(o.line, X + 20, 237, W - X - 40, 36, 800);
      (o.bats || []).forEach((b, i) => { const y = 300 + i * 56; if (b.on) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X, y - 27, W - X, 54); g.fillStyle = '#e9c46a'; g.fillRect(X, y - 27, 7, 54); } g.fillStyle = b.on ? '#ffffff' : '#b7c0cc'; fit(b.name, X + 22, y + 2, 236, 40, 700); g.fillStyle = '#ffffff'; fit(String(b.r), W - 76, y + 2, 70, 48, 900, 'right'); g.fillStyle = '#9aa6b4'; fit(String(b.b), W - 18, y + 6, 50, 30, 700, 'right'); });
      if (o.bowler) { g.fillStyle = o.bshirt || '#26303c'; g.fillRect(X, 412, W - X, H - 412); g.fillStyle = ink(o.bshirt || '#26303c'); fit(o.bowler.name, X + 22, 464, 220, 42, 700); fit(o.bowler.fig, W - 18, 464, 120, 50, 900, 'right'); }
      sbTex.needsUpdate = true;
    }
    function setScoreboard(o) { board = Array.isArray(o) ? null : o; drawBoard(); }
    drawBoard();


    // everything that changes ends each over hangs off playRoot
    const playRoot = new THREE.Group();
    scene.add(playRoot);
    const mats = { stump: std({ color: '#d9b878', roughness: 0.45, map: stumpTexture(true) }), bail: std({ color: '#e6c78c', roughness: 0.45 }), led: null }, stumpMaps = [mats.stump.map, stumpTexture(false)];
    const wickets = [makeWicket(mats), makeWicket(mats)];
    wickets[0].g.position.set(0, 0, F.STUMP_Z);       // striker's end
    wickets[1].g.position.set(0, 0, -F.STUMP_Z);      // bowler's end
    playRoot.add(wickets[0].g, wickets[1].g);

    // red ball or white: the one is seen against white screens and played with wooden stumps, the other against black ones
    function setFormat(whites) { sightMat.color.set(whites ? '#f3f1ea' : '#0f1317'); mats.stump.map = stumpMaps[whites ? 0 : 1]; mats.stump.color.set(whites ? '#d9b878' : '#ffffff'); mats.stump.needsUpdate = true; mats.bail.color.set(whites ? '#e6c78c' : '#2a68d8'); }
    setFormat(false);

    const blobTex = blobTexture();
    function makeBlob(rx, rz, opacity) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, color: '#000', transparent: true, depthWrite: false, opacity: opacity || 0.5 })); m.userData.op = opacity || 0.5;
      m.rotation.x = -Math.PI / 2; m.scale.set(rx * 2, rz * 2, 1); m.position.y = 0.012; m.renderOrder = 3;
      return m;
    }

    function resize() {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      renderer.setPixelRatio(maxDpr * scale);
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    function setPitch(kind) { const t = pitchTexture(kind); pitchMat.map = t.map; pitchMat.bumpMap = t.bump; pitchMat.needsUpdate = true; clearMarks(); }

    // the stands, and the people in them
    let bowl = null, bowlKey = '';
    const crowd = CK.Crowd.create(stadium, A, B, [
      Object.assign({ detail: true }, CK.Stadium.LO), Object.assign({ detail: false }, CK.Stadium.HI),
    ]);
    const props = CK.Props.create(scene, renderer); props.bench((l) => crowd.setBench(l)); props.onWet = (w) => { pitch.visible = marks.visible = !w; };
    function buildBowl(key) {
      if (bowlKey === key) return;
      bowlKey = key;
      if (bowl) { stadium.remove(bowl.group); bowl.group.traverse((o) => { if (o.geometry && o.geometry !== T.leafGeo) o.geometry.dispose(); }); }
      bowl = CK.Stadium.build(key, A, B, T); stadium.add(bowl.group);
      towers.visible = bowl.layout.gaps.length > 0;                  // a full bowl carries its lights on the roof
      crowd.setPlan(CK.Stadium.seatFree(bowl.layout, A, B, SCREENS));
      const g = bowl.layout.gaps; LU.uGap.value.set(g[0] ? g[0][0] : 0, g[0] ? g[0][1] : 0, g[1] ? g[1][0] : 0, g[1] ? g[1][1] : 0);
    }

    // weather and light: 'sunny' | 'overcast' | 'hazy' | 'golden', and whether it is under the floodlights
    const lc = (r, g, b) => new THREE.Color(r, g, b);
    const LOOK = {
      sunny:    { top: lc(0.055, 0.17, 0.47), mid: lc(0.20, 0.42, 0.78), hor: lc(0.66, 0.79, 0.92), disc: lc(1.0, 0.92, 0.75), cloud: [0.555, 1.05, 0.95], sun: ['#fff0d6', 4.7], hemi: ['#a9c8ff', '#6f7048', 0.46], haze: [0.60, 0.71, 0.84, 0.0010], haze2: [1.0, 0.92, 0.76, 0.35], dir: [-0.66, 0.53, 0.36], shade: 1, env: 0.9, exp: 1.0 },
      overcast: { top: lc(0.27, 0.32, 0.38), mid: lc(0.42, 0.47, 0.53), hor: lc(0.62, 0.66, 0.70), disc: lc(0, 0, 0), cloud: [0.36, 0.66, 0.96], sun: ['#e9eef4', 1.15], hemi: ['#c3ccd6', '#56603c', 0.75], haze: [0.56, 0.60, 0.64, 0.0024], haze2: [0.6, 0.62, 0.64, 0.0], dir: [-0.4, 0.85, 0.3], shade: 0, env: 1.15, exp: 1.24 },
      hazy:     { top: lc(0.20, 0.32, 0.50), mid: lc(0.45, 0.56, 0.68), hor: lc(0.86, 0.82, 0.70), disc: lc(1.0, 0.86, 0.6), cloud: [0.63, 1.0, 0.5], sun: ['#ffe3b4', 4.0], hemi: ['#d9d4c4', '#77693f', 0.5], haze: [0.82, 0.76, 0.63, 0.0027], haze2: [1.1, 0.93, 0.66, 0.6], dir: [-0.55, 0.62, 0.36], shade: 1, env: 1.0, exp: 0.95 },
      golden:   { top: lc(0.07, 0.15, 0.36), mid: lc(0.34, 0.38, 0.52), hor: lc(1.02, 0.66, 0.36), disc: lc(1.3, 0.75, 0.35), cloud: [0.53, 1.0, 0.95], sun: ['#ffd9ae', 4.6], hemi: ['#a9b6dc', '#8a7440', 0.85], haze: [0.80, 0.60, 0.44, 0.0019], haze2: [1.5, 0.92, 0.45, 0.85], dir: [-0.78, 0.43, 0.38], shade: 1, roof: 19, env: 1.0, exp: 1.26 },
      night:    { top: lc(0.002, 0.004, 0.011), mid: lc(0.006, 0.011, 0.026), hor: lc(0.030, 0.042, 0.070), disc: lc(0, 0, 0), cloud: [0.60, 0.035, 0.6], sun: ['#f1f5ff', 3.5], hemi: ['#b4c4e6', '#666c50', 0.62], haze: [0.030, 0.042, 0.068, 0.0022], haze2: [0, 0, 0, 0], dir: [-0.50, 0.74, 0.45], shade: 2, env: 0.55, exp: 1.12 },
    };
    let quality = 'high', night = false, look = LOOK.sunny, wetKey = '';
    function setConditions(weather, isNight) {
      const key = weather + '|' + !!isNight; if (key === wetKey) return; wetKey = key;
      night = !!isNight;
      const K = look = night ? LOOK.night : LOOK[weather] || LOOK.sunny;
      lightDir.set(...K.dir).normalize(); LU.uSunW.value.set(lightDir.x, lightDir.y, lightDir.z, K.shade);
      for (const s of [sky.u, envSky.u]) { s.uTop.value.copy(K.top); s.uMid.value.copy(K.mid); s.uHor.value.copy(K.hor); s.uSunC.value.copy(K.disc); s.uCloud.value.set(night && weather === 'overcast' ? 0.42 : K.cloud[0], K.cloud[1], K.cloud[2], 0); s.uStars.value = night && weather !== 'overcast' ? 1 : 0; }
      envSky.u.uSunC.value.multiplyScalar(0.12);
      sun.color.set(K.sun[0]); sun.intensity = K.sun[1]; hemi.color.set(K.hemi[0]); hemi.groundColor.set(K.hemi[1]); hemi.intensity = K.hemi[2];
      sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position); sun.shadow.radius = K.shade === 0 ? 7 : 2;
      fill.intensity = night ? 2.1 : K === LOOK.golden ? 0.75 : 0.5; fill2.intensity = night ? 1.3 : 0; fill2.visible = night; fill2.position.set(lightDir.z * 100, 62, -lightDir.x * 100); fill.color.set(night ? '#e6eeff' : '#c9dcff'); fill.position.set(-lightDir.x * 100, night ? 80 : 40, -lightDir.z * 100);
      LU.uHaze.value.set(...K.haze); LU.uHaze2.value.set(...K.haze2); LU.uRoof.value.z = K.roof || CK.Stadium.ROOF.yIn;
      GU.uSunC.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI); GU.uSkyC.value.copy(K.mid).multiplyScalar(0.55).addScalar(0.05 * K.env);
      envLamps.visible = night; envStand.material.color.setScalar(night ? 0.035 : K.shade ? 0.17 : 0.22); envGround.material.color.setRGB(0.10, 0.118, 0.055).multiplyScalar(night ? 0.8 : K.shade ? 1.05 : 0.7);
      relightEnv(); renderer.toneMappingExposure = K.exp; envK = K.env;
      for (const g of glows) g.visible = night;
      headMat.color.setScalar(night ? 9 : 0.75); T.lampMat.color.setScalar(night ? 13 : 0.7);
      boardMat.color.setScalar(night ? 0.95 : 1.2); ribbonMat.color.setScalar(night ? 1.0 : 1.1); sbMat.color.setScalar(night ? 1.1 : 1.35);
      marks.material.opacity = 0.3;
      dressBowl();
      crowd.setLight({ sun: GU.uSunC.value, sky: lc(K.hemi[2] * 0.55, K.hemi[2] * 0.62, K.hemi[2] * 0.74).addScalar(night ? 0.012 : 0.05) });
      if (CK.setAmbient) CK.setAmbient(night ? 0.25 : weather === 'overcast' ? 0.5 : 0.6);
    }
    let envK = 1;
    function dressBowl() { if (!bowl) return; const u = bowl.group.userData; u.skyline.material.color.setScalar(night ? 0.035 : look === LOOK.golden ? 0.7 : 0.92); u.glass.emissiveIntensity = night ? 1.0 : 0.22; for (const m of u.signs) m.color.setScalar(night ? 1.6 : 1.05); u.lite.emissiveIntensity = night ? 0.03 : 0.16; }

    // camera flashes going off in the stands when the crowd is on its feet
    const NF = 60, fr = rnd(77), flPos = new Float32Array(NF * 3);
    const flG = new THREE.BufferGeometry(); flG.setAttribute('position', new THREE.BufferAttribute(flPos, 3));
    const flashes = new THREE.Points(flG, new THREE.PointsMaterial({ map: glowTex, size: 5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color(3, 3, 3.2) }));
    flashes.frustumCulled = false; stadium.add(flashes);
    let ledRed = 0;
    function tick(dt) {
      clock += dt; sky.u.uTime.value = clock;
      if (shoutT > 0) { shoutT -= dt; if (shoutT <= 0) { shout = null; drawBoard(); } }
      // screens: the adverts drift round; an event flashes on and off
      bt.offset.x = rt2.offset.x = (clock * 0.004) % 1;
      if (flashT > 0) { flashT -= dt; flashTex.offset.x = (clock * 0.05) % 1; const on = Math.sin(clock * 16) > -0.35 && flashT > 0; boardMat.map = on ? flashTex : bt; ribbonMat.map = on ? flashTex : rt2; }
      // flashes: a few new ones every frame, more the louder it is
      const lvl = crowd.mood || 0, n = Math.min(NF, Math.round(Math.max(0, lvl - 0.1) * 26 + (night ? 1.2 : 0.2) * (fr() < 0.3 ? 1 : 0)));
      for (let i = 0; i < n; i++) {
        const a = fr() * Math.PI * 2, hi = fr() < 0.45, u = fr(), r = hi ? 26 + u * 16 : 7.5 + u * 16, y = hi ? 16.6 + u * 13.5 : 2.2 + u * 9.6;
        flPos[i * 3] = (A + r) * Math.cos(a); flPos[i * 3 + 1] = y + 1.1; flPos[i * 3 + 2] = (B + r) * Math.sin(a);
      }
      flG.attributes.position.needsUpdate = true; flG.setDrawRange(0, n);
    }
    const MOW = { standard: 'stripes', bowl: 'rings', harbour: 'diamonds', mound: 'checks', fort: 'stripes', national: 'diamonds', mountain: 'checks' };
    const MOWN = { stripes: 0, checks: 1, diamonds: 2, rings: 3 };
    let groundKey = '';
    function setGround(g) {
      if (g.key === groundKey) return; groundKey = g.key;
      const m = MOW[g.key] || 'stripes', i = CK.GROUNDS ? Math.max(0, CK.GROUNDS.indexOf(g)) : 0;
      GU.uMow.value.set(MOWN[m], m === 'stripes' ? 5.6 : 6.6, 0, 0); GU.uGround.value.set(g.a, g.b, 0, 0);
      GU.uLogo.value.dispose(); GU.uLogo.value = logoTexture(SPONSORS[(i * 3) % SPONSORS.length]);
      stadium.scale.set(g.a / A, 1, g.b / B);
      LU.uRoof.value.set((A + CK.Stadium.ROOF.in) * g.a / A, (B + CK.Stadium.ROOF.in) * g.b / B, look.roof || CK.Stadium.ROOF.yIn, 10);
      buildBowl(g.key); dressBowl(); props.layout(g);
    }
    if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { const w = SPONSORS[((CK.GROUNDS ? Math.max(0, CK.GROUNDS.findIndex((g) => g.key === groundKey)) : 0) * 3) % SPONSORS.length]; GU.uLogo.value.dispose(); GU.uLogo.value = logoTexture(w); });

    // ---- drawing. Quality: 'high' everything; 'mid' film, glare and shadows; 'low' straight to the screen.
    // If frames take too long the picture is drawn a little smaller, and in the end more simply.
    let post = null, slow = 0, last = 0, seen = 0, auto = true;
    function setQuality(q, fixed) {
      quality = q; props.setLow(q === 'low'); auto = !fixed; scale = 1; slow = 0; seen = 0;
      maxDpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'mid' ? 1.5 : 1.25);
      setShadows(q !== 'low', q === 'high' ? 2048 : 1024);
      if (q !== 'low' && renderer.capabilities.isWebGL2 && !post) post = L.createPost(renderer);
      if (q === 'low' && post) { post.dispose(); post = null; }
      if (CK.setSurfaceDetail) CK.setSurfaceDetail(q !== 'low');
      if (envRT) useEnv();
      resize();
    }
    function govern() {
      const now = performance.now(), ms = now - last; last = now;
      if (!auto || ms > 1200 || ms < 2) return;                        // (a longer gap is a hidden tab, not a slow frame)
      seen++; if (seen < (slow > 90 ? 20 : 60)) { slow += (ms - slow) * 0.12; return; }                                 // let the first seconds of loading pass
      slow += (ms - slow) * 0.03;
      if ((seen % 60 === 0 && slow > 24) || (seen % 12 === 0 && slow > 60)) { if (scale > 0.62 && (slow < 60 || quality === 'low')) { scale *= 0.86; resize(); } else if (quality === 'high') { setQuality('mid'); } else if (quality === 'mid') setQuality('low'); slow = 16; seen = 60; }
    }
    // o.focus: distance to what the shot is about; o.blur: how shallow the focus is (0 none)
    function draw(cam, o) {
      o = o || {}; govern();
      sky.mesh.position.copy(cam.position);
      turf.visible = quality === 'high' && cam.position.y < 3.4 && cam.fov < 60;
      if (turf.visible) { cam.getWorldDirection(mp); const k = Math.min(3.2, cam.position.y * 1.6); turf.material.uniforms.uAt.value.set(cam.position.x + mp.x * k, 0, cam.position.z + mp.z * k); }
      if (!post) { renderer.setRenderTarget(null); renderer.render(scene, cam); return; }
      post.render(scene, cam, { ao: quality === 'high', dof: quality === 'high' && o.blur ? { at: o.focus || 10, range: o.range || 1.2, amount: o.blur } : null, exposure: look.exp, bloom: night ? 0.34 : 0.17, feed: true }); { const f = post.feed; SBU.uFeed.value = f; SBU.uLive.value = f && !shout ? 1 : 0; SBU.uGain.value = night ? 0.9 : 1.15; }
    }

    scene.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshStandardMaterial && !o.receiveShadow && o.parent !== stadium) o.receiveShadow = true; });
    for (const w of wickets) w.g.traverse((o) => { if (o.isMesh) { o.castShadow = true; o.receiveShadow = true; } });
    buildBowl('standard'); setConditions('sunny', false); if (CK.GROUNDS) props.layout(CK.GROUNDS[0]);
    return { renderer, scene, camera, playRoot, wickets, sunDir, makeBlob, focusShadow, shadowAt, setShadows, setQuality, draw, addMark, clearMarks, tick, boardsFlash, flames, tickFlames, sponsors: SPONSORS, setScoreboard, setPitch, setConditions, setFormat, setGround, resize, crowd, props,
             get quality() { return quality; }, get night() { return night; }, breakWicket, resetWicket, updateWicket };
  }

  CK.World = { create, A, B, SCREEN_D };
})(window.CK = window.CK || {});
