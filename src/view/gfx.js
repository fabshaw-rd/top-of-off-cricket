// Light and lens. Everything that decides how the picture is exposed: the sky and the light it gives, the shade of
// the grandstand roofs, haze, and the camera's own behaviour (film response, glare, contact shadow, depth of field).
(function (CK) {
  'use strict';
  const C = THREE.ShaderChunk;

  // ---- values shared by every material in the scene. A vector that hands itself back when three.js asks for a
  // copy stays one object everywhere, so changing it once changes it for all of them.
  const shared = (x, y, z, w) => { const v = new THREE.Vector4(x, y, z, w); v.clone = () => v; return v; };
  const U = {
    uRoof: { value: shared(86, 90, 42, 12) },        // inner edge of the roof (radii across and along), its height, and the low stands' height
    uSunW: { value: shared(-0.5, 0.6, 0.4, 1) },     // where the sun is; w: 1 day, 2 floodlit, 0 no hard shade
    uGap: { value: shared(0, 0, 0, 0) },             // stretches of the ground without a roof: centre, half width, twice
    uHaze: { value: shared(0.75, 0.84, 0.93, 0.0011) }, // colour of the air and how thick it is
    uHaze2: { value: shared(1.0, 0.93, 0.78, 0.35) },  // the same looking towards the sun
  };
  for (const k of ['lambert', 'standard', 'physical', 'phong', 'basic', 'sprite', 'points']) if (THREE.ShaderLib[k]) Object.assign(THREE.ShaderLib[k].uniforms, U);

  const GLSL_LIGHT = `
    uniform vec4 uRoof, uSunW, uGap;
    float roofGap(vec2 e) {
      float a = atan(e.y, e.x);
      float d1 = abs(mod(a - uGap.x + 3.14159265, 6.2831853) - 3.14159265), d2 = abs(mod(a - uGap.z + 3.14159265, 6.2831853) - 3.14159265);
      return max(uGap.y > 0.0 ? smoothstep(uGap.y + 0.004, uGap.y - 0.004, d1) : 0.0, uGap.w > 0.0 ? smoothstep(uGap.w + 0.004, uGap.w - 0.004, d2) : 0.0);
    }
    // how much of the sun (or of the floodlights) reaches a point: the roof throws its curved edge across the grass and the seats
    float stadiumLight(vec3 wp) {
      if (uSunW.w < 0.5) return 1.0;
      if (uSunW.w > 1.5) { float r = length(wp.xz / uRoof.xy); return mix(1.0, 0.13, smoothstep(0.80, 0.97, r)); }
      float t = (uRoof.z - wp.y) / max(uSunW.y, 0.05);
      if (t <= 0.0) return 1.0;
      vec2 q = (wp.xz + uSunW.xz * t) / uRoof.xy;
      float s = 0.0015 + t * 0.00007, sh = smoothstep(1.0 - s, 1.0 + s, length(q));
      if (sh > 0.0) sh *= 1.0 - roofGap(q);
      return 1.0 - sh;
    }`;
  const GLSL_HAZE = `
    uniform vec4 uHaze, uHaze2; 
    vec3 haze(vec3 c, vec3 view, float dist, vec3 sun) {
      float f = 1.0 - exp(-pow(dist * uHaze.w, 1.25));
      float g = pow(max(dot(view, sun), 0.0), 5.0) * uHaze2.w;
      return mix(c, mix(uHaze.rgb, uHaze2.rgb, g), clamp(f, 0.0, 0.96));
    }`;
  CK.GLSL = { light: GLSL_LIGHT, haze: GLSL_HAZE };

  // the roof's shade goes into the first (shadow casting) directional light of every lit material
  C.lights_pars_begin += GLSL_LIGHT;
  C.lights_fragment_begin = C.lights_fragment_begin.replace(/(getDirectionalLightInfo\([^;]*;)/, `$1
    #if UNROLLED_LOOP_INDEX == 0
      directLight.color *= stadiumLight((vec4(-vViewPosition, 0.0) * viewMatrix).xyz + cameraPosition);
    #endif`);
  // haze is mixed in with the light, before the film sees it (three.js would do it after)
  C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogP;\n#endif';
  C.fog_vertex = '#ifdef USE_FOG\n vFogP = mvPosition.xyz;\n#endif';
  C.fog_pars_fragment = '#ifdef USE_FOG\n varying vec3 vFogP;\n uniform vec4 uSunW2;\n' + GLSL_HAZE + '\n#endif';
  U.uSunW2 = { value: U.uSunW.value };
  for (const k of ['lambert', 'standard', 'physical', 'phong', 'basic', 'sprite', 'points']) if (THREE.ShaderLib[k]) THREE.ShaderLib[k].uniforms.uSunW2 = U.uSunW2;
  C.fog_fragment = '';
  C.opaque_fragment += `
    #ifdef USE_FOG
    { float fd = length(vFogP); vec3 fv = normalize((vec4(vFogP, 0.0) * viewMatrix).xyz); gl_FragColor.rgb = haze(gl_FragColor.rgb, fv, fd, uSunW2.xyz); }
    #endif`;

  // ---- film: a filmic curve with a broadcast grade. Used in the last pass, or in each material when there are no passes.
  const GLSL_FILM = `
    vec3 filmCurve(vec3 x) { x = max(x, 0.0); return clamp((x * (2.43 * x + 0.05)) / (x * (2.38 * x + 0.61) + 0.13), 0.0, 1.0); }
    vec3 film(vec3 c) {
      c *= 0.80;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      c = mix(vec3(l), c, 1.06);
      // the brightest colours run to white, as they do on film and on a sensor
      float pk = max(c.r, max(c.g, c.b)); c = mix(c, vec3(pk), smoothstep(1.2, 6.0, pk) * 0.55);
      vec3 o = filmCurve(c);
      float lo = dot(o, vec3(0.2126, 0.7152, 0.0722));
      return mix(o * vec3(0.972, 0.996, 1.03), o * vec3(1.022, 1.0, 0.966), smoothstep(0.05, 0.7, lo));      // cool shadows, warm lights
    }`;
  C.tonemapping_pars_fragment = C.tonemapping_pars_fragment.replace(/vec3 CustomToneMapping\([^}]*\}/, GLSL_FILM + '\n vec3 CustomToneMapping(vec3 color) { return film(color * toneMappingExposure); }');

  // ---- a tiling noise picture: r broad, g middling, b fine, a a cell pattern
  let noise = null;
  function noiseTexture() {
    if (noise) return noise;
    const N = 256, d = new Uint8Array(N * N * 4);
    let seed = 5; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const lat = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); a.n = n; return a; };
    const val = (L, u, v) => { const n = L.n, x = u * n, y = v * n, i = Math.floor(x), j = Math.floor(y), fx = x - i, fy = y - j, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy), at = (a, b) => L[(b % n) * n + (a % n)];
      return (at(i, j) * (1 - sx) + at(i + 1, j) * sx) * (1 - sy) + (at(i, j + 1) * (1 - sx) + at(i + 1, j + 1) * sx) * sy; };
    const L = [4, 8, 16, 32, 64, 128].map(lat), M = [16, 32, 64, 128].map(lat);
    const cells = []; for (let i = 0; i < 100; i++) cells.push([(i % 10 + rnd()) / 10, (Math.floor(i / 10) + rnd()) / 10]);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, o = (y * N + x) * 4;
      let a = 0, w = 0.5; for (const l of L) { a += w * val(l, u, v); w *= 0.5; }
      let b = 0; w = 0.5; for (const l of M) { b += w * val(l, u, v); w *= 0.6; }
      let d1 = 9, d2 = 9; const cx = Math.floor(u * 10), cy = Math.floor(v * 10);
      for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) { const c = cells[((cy + j + 10) % 10) * 10 + (cx + i + 10) % 10]; const px = c[0] + (cx + i < 0 ? -1 : cx + i > 9 ? 1 : 0), py = c[1] + (cy + j < 0 ? -1 : cy + j > 9 ? 1 : 0); const q = Math.hypot(px - u, py - v); if (q < d1) { d2 = d1; d1 = q; } else if (q < d2) d2 = q; }
      d[o] = Math.min(255, a * 1.02 * 255); d[o + 1] = Math.min(255, b / 1.09 * 255); d[o + 2] = rnd() * 255; d[o + 3] = Math.min(255, (d2 - d1) * 10 * 255);
    }
    noise = new THREE.DataTexture(d, N, N, THREE.RGBAFormat);
    noise.wrapS = noise.wrapT = THREE.RepeatWrapping; noise.minFilter = THREE.LinearMipmapLinearFilter; noise.magFilter = THREE.LinearFilter; noise.generateMipmaps = true; noise.anisotropy = 8; noise.needsUpdate = true;
    return noise;
  }

  // ---- sky: a clear blue thickening to haze at the horizon, the sun's glare, and drifting cloud lit from the sun's side
  function makeSky() {
    const u = { uTop: { value: new THREE.Color() }, uMid: { value: new THREE.Color() }, uHor: { value: new THREE.Color() }, uSunC: { value: new THREE.Color() }, uSun: U.uSunW,
                uCloud: { value: new THREE.Vector4(0.5, 1, 1, 0) }, uNoise: { value: noiseTexture() }, uTime: { value: 0 }, uStars: { value: 0 } };
    const mat = new THREE.ShaderMaterial({ uniforms: u, side: THREE.BackSide, depthWrite: false, fog: false,
      vertexShader: 'varying vec3 vD; void main() { vD = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * mat3(modelMatrix) * position, 1.0); gl_Position = p.xyww; }',
      fragmentShader: `
        uniform vec3 uTop, uMid, uHor, uSunC; uniform vec4 uSun, uCloud; uniform sampler2D uNoise; uniform float uTime, uStars; varying vec3 vD;
        float dens(vec2 p) {
          float n = texture2D(uNoise, p * 0.11 + uTime * 0.0006).r * 0.62 + texture2D(uNoise, p * 0.37 - uTime * 0.0004).r * 0.28 + texture2D(uNoise, p * 1.3).r * 0.13;
          return smoothstep(uCloud.x, uCloud.x + 0.17, n);
        }
        void main() {
          vec3 d = normalize(vD); float y = max(d.y, 0.0);
          vec3 c = mix(uHor, uMid, 1.0 - exp(-y * 7.0)); c = mix(c, uTop, smoothstep(0.08, 0.85, y));
          float s = max(dot(d, uSun.xyz), 0.0);
          c += uSunC * (pow(s, 900.0) * 24.0 + pow(s, 60.0) * 0.5 + pow(s, 7.0) * 0.14) * step(uSun.w, 1.5);
          if (d.y > 0.015) {
            vec2 p = d.xz / (d.y + 0.16) * 1.5;
            float k = dens(p);
            if (k > 0.0) {
              float toSun = dens(p + uSun.xz * 0.10), lit = clamp(0.95 - 0.62 * toSun * k, 0.0, 1.0);
              vec3 cc = mix(uCloud.y * vec3(0.52, 0.58, 0.68), uCloud.y * vec3(1.06, 1.02, 0.97), lit) + uSunC * pow(s, 10.0) * 0.35 * (1.0 - k);
              c = mix(c, cc, k * uCloud.z * smoothstep(0.015, 0.16, d.y));
            }
          }
          if (uStars > 0.0 && d.y > 0.05) { vec2 q = d.xz / (d.y + 0.3) * 3.0; float st = texture2D(uNoise, q).b; c += uStars * smoothstep(0.988, 1.0, st) * 0.5 * smoothstep(0.1, 0.5, d.y); }
          gl_FragColor = vec4(c, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` });
    const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
    mesh.frustumCulled = false; mesh.renderOrder = -10;
    return { mesh, u };
  }

  // ---- the lens: passes over the finished frame
  const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  function createPost(renderer) {
    const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(), qc = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    quad.frustumCulled = false; qs.add(quad);
    const pass = (frag, uniforms, extra) => new THREE.ShaderMaterial(Object.assign({ vertexShader: VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false, toneMapped: false }, extra));
    const tx = () => ({ value: null }), v2 = () => ({ value: new THREE.Vector2() });
    const LIN = 'float lin(float z) { return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }';

    const mAO = pass(`
      uniform sampler2D tD; uniform vec2 uNF, uTan, uPx; uniform float uR; varying vec2 vUv; ${LIN}
      vec3 vp(vec2 uv) { float z = lin(texture2D(tD, uv).r); return vec3((uv * 2.0 - 1.0) * uTan * z, -z); }
      void main() {
        float d0 = texture2D(tD, vUv).r; if (d0 > 0.99999) { gl_FragColor = vec4(1.0); return; }
        vec3 p = vp(vUv);
        vec3 r = vp(vUv + vec2(uPx.x, 0.0)) - p, l = p - vp(vUv - vec2(uPx.x, 0.0)), t = vp(vUv + vec2(0.0, uPx.y)) - p, b = p - vp(vUv - vec2(0.0, uPx.y));
        vec3 n = normalize(cross(abs(r.z) < abs(l.z) ? r : l, abs(t.z) < abs(b.z) ? t : b));
        float a0 = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) * 6.2831853;
        float rs = min(uR / -p.z / uTan.y * 0.5, 0.16), occ = 0.0;
        for (int i = 0; i < 11; i++) {
          float f = (float(i) + 0.6) / 11.0, a = a0 + float(i) * 2.39996;
          vec2 o = vec2(cos(a) * uTan.y / uTan.x, sin(a)) * rs * f;
          vec3 v = vp(vUv + o) - p; float dd = dot(v, v), nv = dot(v, n) / sqrt(dd + 1e-5);
          occ += max(nv - 0.10, 0.0) * smoothstep(1.0, 0.25, sqrt(dd) / uR);
        }
        float ao = clamp(1.0 - occ / 11.0 * 2.3, 0.0, 1.0);
        gl_FragColor = vec4(mix(ao, 1.0, smoothstep(45.0, 140.0, -p.z)), 0.0, 0.0, 1.0);
      }`, { tD: tx(), uNF: v2(), uTan: v2(), uPx: v2(), uR: { value: 0.55 } });
    const mAOb = pass(`
      uniform sampler2D tA, tD; uniform vec2 uNF, uDir; varying vec2 vUv; ${LIN}
      void main() { float z0 = lin(texture2D(tD, vUv).r), s = 0.0, w = 0.0;
        for (int i = -3; i <= 3; i++) { vec2 q = vUv + uDir * float(i); float z = lin(texture2D(tD, q).r), k = exp(-float(i * i) * 0.14) * step(abs(z - z0), 0.03 * z0 + 0.12); s += texture2D(tA, q).r * k; w += k; }
        gl_FragColor = vec4(s / max(w, 1e-4), 0.0, 0.0, 1.0); }`, { tA: tx(), tD: tx(), uNF: v2(), uDir: v2() });
    const mDown = pass(`
      uniform sampler2D tC; uniform vec2 uPx; uniform float uCut; varying vec2 vUv;
      vec3 S(vec2 o) { return min(texture2D(tC, vUv + o * uPx).rgb, vec3(40.0)); }
      void main() {
        vec3 c = S(vec2(0.0)) * 0.25 + (S(vec2(-1.0, -1.0)) + S(vec2(1.0, -1.0)) + S(vec2(-1.0, 1.0)) + S(vec2(1.0, 1.0))) * 0.125 + (S(vec2(-2.0, 0.0)) + S(vec2(2.0, 0.0)) + S(vec2(0.0, -2.0)) + S(vec2(0.0, 2.0))) * 0.0625;
        if (uCut > 0.0) { float b = max(c.r, max(c.g, c.b)); c *= smoothstep(uCut * 0.75, uCut * 1.9, b); }
        gl_FragColor = vec4(c, 1.0); }`, { tC: tx(), uPx: v2(), uCut: { value: 0 } });
    const mUp = pass(`
      uniform sampler2D tC; uniform vec2 uPx; uniform float uK; varying vec2 vUv;
      void main() { vec3 c = vec3(0.0); for (int j = -1; j <= 1; j++) for (int i = -1; i <= 1; i++) c += texture2D(tC, vUv + vec2(float(i), float(j)) * uPx).rgb * (2.0 - abs(float(i))) * (2.0 - abs(float(j)));
        gl_FragColor = vec4(c / 16.0 * uK, 1.0); }`, { tC: tx(), uPx: v2(), uK: { value: 1 } }, { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });
    // out-of-focus copy at half size: the disc grows with how far a point is from the plane of focus
    const COC = 'float coc(float z) { return clamp((abs(z - uF.x) - uF.y) / z * uF.z, 0.0, 1.0); }';
    const mDof = pass(`
      uniform sampler2D tC, tD; uniform vec2 uNF, uAsp; uniform vec3 uF; varying vec2 vUv; ${LIN} ${COC}
      void main() { float z0 = lin(texture2D(tD, vUv).r), c0 = coc(z0); vec3 s = min(texture2D(tC, vUv).rgb, vec3(12.0)); float w = 1.0;
        if (c0 > 0.01) for (int i = 0; i < 26; i++) { float f = sqrt((float(i) + 0.5) / 26.0), a = float(i) * 2.39996; vec2 q = vUv + vec2(cos(a), sin(a)) * f * c0 * uAsp;
          float z = lin(texture2D(tD, q).r), k = z > z0 - 0.4 ? 1.0 : coc(z) ; k *= smoothstep(0.0, 0.25, coc(z)); vec3 c = min(texture2D(tC, q).rgb, vec3(12.0)); k *= 1.0 + 0.6 * dot(c, vec3(0.33)); s += c * k; w += k; }
        gl_FragColor = vec4(s / w, c0); }`, { tC: tx(), tD: tx(), uNF: v2(), uAsp: v2(), uF: { value: new THREE.Vector3(10, 4, 0) } });
    const mOut = pass(`
      uniform sampler2D tC, tA, tB, tF; uniform vec2 uPx; uniform float uAO, uBloom, uExp, uDof, uT, uSharp; varying vec2 vUv;
      ${GLSL_FILM}
      void main() {
        vec3 c = texture2D(tC, vUv).rgb;
        if (uSharp > 0.0) { vec3 n = texture2D(tC, vUv + vec2(uPx.x, 0.0)).rgb + texture2D(tC, vUv - vec2(uPx.x, 0.0)).rgb + texture2D(tC, vUv + vec2(0.0, uPx.y)).rgb + texture2D(tC, vUv - vec2(0.0, uPx.y)).rgb;
          vec3 h = c - n * 0.25; c = max(c + clamp(h * uSharp, -0.12 * c - 0.01, 0.12 * c + 0.01), 0.0); }
        if (uAO > 0.0) { float a = texture2D(tA, vUv).r; c *= mix(vec3(1.0), mix(vec3(a) * vec3(0.94, 0.97, 1.0), vec3(1.0), a), uAO); }
        if (uDof > 0.0) { vec4 f = texture2D(tF, vUv); c = mix(c, f.rgb, smoothstep(0.04, 0.30, f.a)); }
        c += texture2D(tB, vUv).rgb * uBloom;
        vec2 v = vUv - 0.5; c *= 1.0 - dot(v, v) * 0.42;
        vec3 o = film(c * uExp);
        o = mix(o * 12.92, 1.055 * pow(max(o, 1e-5), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, o));
        float g = fract(sin(dot(gl_FragCoord.xy + fract(uT) * 61.0, vec2(12.9898, 78.233))) * 43758.5453) - 0.5;
        gl_FragColor = vec4(o + g * (0.022 - 0.014 * dot(o, vec3(0.33))), 1.0);
      }`, { tC: tx(), tA: tx(), tB: tx(), tF: tx(), uPx: v2(), uAO: { value: 1 }, uBloom: { value: 0.06 }, uExp: { value: 1 }, uDof: { value: 0 }, uT: { value: 0 }, uSharp: { value: 0.5 } });

    // a small copy of the picture for the big screens in the ground to show, cut to the shape of their window
    const mFeed = pass(`uniform sampler2D tC; uniform vec4 uCut; varying vec2 vUv; void main() { gl_FragColor = vec4(min(texture2D(tC, uCut.xy + vUv * uCut.zw).rgb, vec3(6.0)), 1.0); }`, { tC: tx(), uCut: { value: new THREE.Vector4(0, 0, 1, 1) } });
    let feed = null, feedN = 0;
    let W = 0, H = 0, main = null, ao1 = null, ao2 = null, dof = null; const mips = [];
    const rt = (w, h, type, format, opt) => new THREE.WebGLRenderTarget(Math.max(1, w | 0), Math.max(1, h | 0), Object.assign({ type, format, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }, opt));
    const HF = THREE.HalfFloatType, RGBA = THREE.RGBAFormat;
    function size(w, h) {
      if (w === W && h === H) return;
      W = w; H = h; dispose();
      const dt = new THREE.DepthTexture(w, h, THREE.UnsignedIntType);
      main = rt(w, h, HF, RGBA, { depthBuffer: true, samples: 4, depthTexture: dt });
      ao1 = rt(w / 2, h / 2, THREE.UnsignedByteType, RGBA); ao2 = ao1.clone();
      dof = rt(w / 2, h / 2, HF, RGBA);
      let a = w >> 1, b = h >> 1; for (let i = 0; i < 6 && a > 6 && b > 6; i++) { mips.push(rt(a, b, HF, RGBA)); a >>= 1; b >>= 1; }
    }
    function dispose() { for (const t of [main, ao1, ao2, dof, ...mips]) if (t) { if (t.depthTexture) t.depthTexture.dispose(); t.dispose(); } mips.length = 0; main = null; }
    const go = (m, target) => { quad.material = m; renderer.setRenderTarget(target); renderer.render(qs, qc); };
    let time = 0;
    // o: { ao, dof: null | { at, range, amount }, exposure }
    function render(scene, camera, o) {
      const s = renderer.getDrawingBufferSize(new THREE.Vector2()); size(s.x, s.y);
      const auto = renderer.autoClear; time += 0.017;
      renderer.setRenderTarget(main); renderer.render(scene, camera);
      renderer.autoClear = false; const sh = renderer.shadowMap.autoUpdate; renderer.shadowMap.autoUpdate = false;
      const tanY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom, nf = [camera.near, camera.far];
      if (o.ao) {
        const u = mAO.uniforms; u.tD.value = main.depthTexture; u.uNF.value.set(...nf); u.uTan.value.set(tanY * camera.aspect, tanY); u.uPx.value.set(1 / W, 1 / H); go(mAO, ao1);
        const b = mAOb.uniforms; b.tD.value = main.depthTexture; b.uNF.value.set(...nf); b.tA.value = ao1.texture; b.uDir.value.set(2 / W, 0); go(mAOb, ao2); b.tA.value = ao2.texture; b.uDir.value.set(0, 2 / H); go(mAOb, ao1);
      }
      if (o.dof) { const u = mDof.uniforms; u.tC.value = main.texture; u.tD.value = main.depthTexture; u.uNF.value.set(...nf); u.uAsp.value.set(0.017 / camera.aspect, 0.017); u.uF.value.set(o.dof.at, o.dof.range, o.dof.amount); go(mDof, dof); }
      let src = main.texture, sw = W, sh2 = H;
      mips.forEach((m, i) => { const u = mDown.uniforms; u.tC.value = src; u.uPx.value.set(1 / sw, 1 / sh2); u.uCut.value = i === 0 ? 1.5 : 0; go(mDown, m); src = m.texture; sw = m.width; sh2 = m.height; });
      for (let i = mips.length - 1; i > 0; i--) { const u = mUp.uniforms; u.tC.value = mips[i].texture; u.uPx.value.set(1 / mips[i].width, 1 / mips[i].height); u.uK.value = 0.85; go(mUp, mips[i - 1]); }
      const u = mOut.uniforms; u.tC.value = main.texture; u.tA.value = ao1.texture; u.tB.value = mips[0].texture; u.tF.value = dof.texture; u.uPx.value.set(1 / W, 1 / H);
      u.uAO.value = o.ao ? 1 : 0; u.uDof.value = o.dof ? 1 : 0; u.uExp.value = o.exposure; u.uBloom.value = o.bloom === undefined ? 0.22 : o.bloom; u.uT.value = time;
      go(mOut, null);
      if (o.feed && feedN++ % 2 === 0) {
        if (!feed) feed = new THREE.WebGLRenderTarget(320, 256, { type: HF, format: RGBA, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false });
        const a = W / H, b = 1.25, k = a > b ? b / a : 1, j = a > b ? 1 : a / b; mFeed.uniforms.tC.value = main.texture; mFeed.uniforms.uCut.value.set((1 - k) / 2, (1 - j) / 2, k, j); go(mFeed, feed); renderer.setRenderTarget(null);
      }
      renderer.autoClear = auto; renderer.shadowMap.autoUpdate = sh;
    }
    return { get feed() { return feed && feed.texture; }, render, dispose() { dispose(); W = H = 0; } };
  }

  CK.Lens = { U, makeSky, noiseTexture, createPost, shared };
})(window.CK = window.CK || {});
