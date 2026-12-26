// Light and lens. Everything that decides how the picture is exposed: the renderer itself, the sky and the light it gives, the
// shade of the grandstand roofs, haze, and the camera's own behaviour (film response, glare, contact shadow, depth of field).
// The shaders are written in TSL, three.js's own language, which becomes WGSL for WebGPU and GLSL for WebGL 2.
import * as THREE from 'three';
import { Fn, If, Loop, abs, atan, clamp, cos, cross, dot, exp, float, fract, int, ivec2, length, max, min, mix, mod, normalize, output, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4, uniform, uniformTexture, uv,
  cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dFdx, dFdy, mat3, modelWorldMatrix, normalView, pmremTexture, positionGeometry, positionView, positionWorld, renderGroup, screenCoordinate, sign, varying } from 'three/tsl';

// ---- the renderer: WebGPU where the browser has it, WebGL 2 where it does not (three.js decides by trying). In the address of the
// page, #gpu=webgl asks for WebGL 2 in any case.
export async function createRenderer(canvas) {
  const make = (forceWebGL) => new THREE.WebGPURenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance', forceWebGL });
  const renderer = make(/[#&?]gpu=webgl\b/.test(location.hash + location.search)); await renderer.init();
  renderer.library.addToneMapping(filmTone, THREE.CustomToneMapping);
  renderer.toneMapping = THREE.CustomToneMapping; renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.frameAutoUpdate = false;                           // a frame is a picture of ours (world.js draw), not a tick of the browser's
  return renderer;
}

// ---- values shared by every material in the scene: change .value and it changes for all of them
const U = {};
const shared = (name, x, y, z, w) => (U[name] = uniform(new THREE.Vector4(x, y, z, w)).setGroup(renderGroup).setName(name));
const uRoof = shared('uRoof', 86, 90, 42, 12);                // inner edge of the roof (radii across and along), its height, and the low stands' height
const uSunW = shared('uSunW', -0.5, 0.6, 0.4, 1);             // where the sun is; w: 1 day, 2 floodlit, 0 no hard shade
const uGap = shared('uGap', 0, 0, 0, 0);                      // stretches of the ground without a roof: centre, half width, twice
const uHaze = shared('uHaze', 0.75, 0.84, 0.93, 0.0011);      // colour of the air and how thick it is
const uHaze2 = shared('uHaze2', 1.0, 0.93, 0.78, 0.35);       // the same looking towards the sun

// a smooth step that may run downwards (WGSL leaves that undefined)
export const ss = (a, b, x) => (typeof a === 'number' && typeof b === 'number' && a > b ? smoothstep(b, a, x).oneMinus() : smoothstep(a, b, x));
export const sq = (x) => { const v = float(x).toVar(); return v.mul(v); };
const TAU = 6.2831853, PI = 3.14159265;

const roofGap = Fn(([e]) => {
  const a = atan(e.y, e.x).toVar(), far = (c) => abs(mod(a.sub(c).add(PI), TAU).sub(PI)), hole = (c, w) => w.greaterThan(0).select(smoothstep(w.sub(0.004), w.add(0.004), far(c)).oneMinus(), 0);
  return max(hole(uGap.x, uGap.y), hole(uGap.z, uGap.w));
});
// how much of the sun (or of the floodlights) reaches a point: the roof throws its curved edge across the grass and the seats
export const stadiumLight = Fn(([wp]) => {
  const lit = float(1).toVar();
  If(uSunW.w.greaterThan(1.5), () => { lit.assign(mix(1.0, 0.13, smoothstep(0.80, 0.97, length(wp.xz.div(uRoof.xy))))); })
    .ElseIf(uSunW.w.greaterThan(0.5), () => {
      const t = uRoof.z.sub(wp.y).div(max(uSunW.y, 0.05)).toVar();
      If(t.greaterThan(0), () => {
        const q = wp.xz.add(uSunW.xz.mul(t)).div(uRoof.xy).toVar(), s = t.mul(0.00007).add(0.0015).toVar(), sh = smoothstep(s.oneMinus(), s.add(1), length(q)).toVar();
        If(sh.greaterThan(0), () => { sh.mulAssign(roofGap(q).oneMinus()); });
        lit.assign(sh.oneMinus());
      });
    });
  return lit;
});
export const haze = Fn(([c, view, dist]) => {
  const f = exp(pow(dist.mul(uHaze.w), 1.25).negate()).oneMinus(), g = pow(max(dot(view, uSunW.xyz), 0), 5).mul(uHaze2.w);
  return mix(c, mix(uHaze.rgb, uHaze2.rgb, g), clamp(f, 0, 0.96));
});
// the same for a point in the world, seen from the camera
export const hazeAt = (c, wp) => { const v = wp.sub(cameraPosition).toVar(), d = length(v).toVar(); return haze(c, v.div(d), d); };
// Haze goes over everything that is lit, before the film sees it: this stands where three.js has its fog
// On the way there anything that is no light at all is put right: at the very edge of a shape a point can come out at thousands of times too bright, or as no
// number, and would flare for one frame. A true glint is white; a colour is never more than a few times as bright as paper
const sane = Fn(([c0]) => { const c = max(c0, vec3(0)).toVar(), m = max(c.r, max(c.g, c.b)).toVar(), l = min(c.r, min(c.g, c.b)), top = mix(2.5, 24, smoothstep(0.35, 0.65, l.div(max(m, 1e-4)))); return m.lessThan(60).select(c.mul(min(float(1), top.div(max(m, 1e-4)))), vec3(0.05)); });
export const hazeNode = vec4(hazeAt(sane(output.rgb), positionWorld), output.a);
// The sun: its colour where it strikes, with the shade of the roofs taken off. `light` is the ordinary light it belongs to
export function shadeSun(light) {
  const c = uniform(new THREE.Color(1, 1, 1)).setGroup(renderGroup).onRenderUpdate((_, self) => { self.value.copy(light.color).multiplyScalar(light.intensity); });
  light.colorNode = c.mul(stadiumLight(positionWorld));
}

// ---- surroundings: what everything that shines reflects (world.js makes the picture and puts it in `light`). A material says how much of it
// it takes with envMapIntensity, as it always has; a shader may ask for its own share part by part
const light = pmremTexture(new THREE.CubeTexture()), share = uniform(1).onObjectUpdate(({ material }) => (material.envMapIntensity === undefined ? 1 : material.envMapIntensity));
export const envLight = light.mul(share); envLight.light = light;
export const envShare = (k) => light.mul(k);

// ---- small things that several shaders use
export const CASTERS = 2;                                     // the layer of things that only throw a shadow
export const turn = (v, a) => { const c = cos(a).toVar(), s = sin(a).toVar(); return vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s))); };
// tilt a normal (in view space) by the slope of a height worked out for each point of the picture. extra: a slope that is already known
// (seen exactly edge on there is no slope to speak of, and then the surface stays as it is: a direction worked out of nothing burns as a spark)
export const sure = Fn(([v, n]) => { const l = dot(v, v).toVar(); return l.greaterThan(1e-24).and(l.lessThan(1e24)).select(v.div(sqrt(max(l, 1e-24))), n); });
export const tilt = Fn(([n, dH]) => { const sx = dFdx(positionView).toVar(), sy = dFdy(positionView).toVar(), r1 = cross(sy, n).toVar(), r2 = cross(n, sx).toVar(), det = dot(sx, r1).toVar(); return sure(abs(det).mul(n).sub(sign(det).mul(dH.x.mul(r1).add(dH.y.mul(r2)))), n); });
export const bump = (h) => tilt(normalView, vec2(dFdx(h), dFdy(h)));

// ---- film: a filmic curve with a broadcast grade. Used in the last pass, or by the renderer itself when there are no passes
const LUM = [0.2126, 0.7152, 0.0722];
const film = Fn(([colour]) => {
  const c0 = colour.mul(0.80).toVar(), c1 = mix(vec3(dot(c0, vec3(...LUM))), c0, 1.06).toVar();
  // the brightest colours run to white, as they do on film and on a sensor
  const pk = max(c1.r, max(c1.g, c1.b)).toVar(), x = max(mix(c1, vec3(pk), smoothstep(1.2, 6.0, pk).mul(0.55)), 0).toVar();
  const o = clamp(x.mul(x.mul(2.43).add(0.05)).div(x.mul(x.mul(2.38).add(0.61)).add(0.13)), 0, 1).toVar(), lo = dot(o, vec3(...LUM));
  return mix(o.mul(vec3(0.972, 0.996, 1.03)), o.mul(vec3(1.022, 1.0, 0.966)), smoothstep(0.05, 0.7, lo));      // cool shadows, warm lights
});
const filmTone = Fn(([color, exposure]) => film(color.mul(exposure)));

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
  const col = () => uniform(new THREE.Color()), u = { uTop: col(), uMid: col(), uHor: col(), uSunC: col(), uCloud: uniform(new THREE.Vector4(0.5, 1, 1, 0)), uTime: uniform(0), uStars: uniform(0), uLow: uniform(new THREE.Vector4(0, 0, 0, 0)) };
  const N = noiseTexture(), pic = uniformTexture(N), at = (p) => pic.sample(p);
  const dens = Fn(([p]) => { const n = at(p.mul(0.11).add(u.uTime.mul(0.0006))).r.mul(0.62).add(at(p.mul(0.37).sub(u.uTime.mul(0.0004))).r.mul(0.28)).add(at(p.mul(1.3)).r.mul(0.13)); return smoothstep(u.uCloud.x, u.uCloud.x.add(0.17), n); });
  const mat = new THREE.NodeMaterial(); mat.side = THREE.BackSide; mat.depthWrite = false; mat.fog = false; mat.name = 'sky';
  const dir = varying(positionGeometry, 'vSkyD');
  mat.vertexNode = cameraProjectionMatrix.mul(vec4(mat3(cameraViewMatrix).mul(mat3(modelWorldMatrix)).mul(positionGeometry), 1)).xyww;
  mat.fragmentNode = Fn(() => {
    const d = normalize(dir).toVar(), y = max(d.y, 0).toVar();
    const c = mix(u.uHor, u.uMid, exp(y.mul(-7)).oneMinus()).toVar(); c.assign(mix(c, u.uTop, smoothstep(0.08, 0.85, y)));
    // a low sun: the glow stays on its side of the sky, and lies along the horizon
    const near = dot(normalize(d.xz.add(1e-4)), normalize(uSunW.xz.add(1e-4))).mul(0.5).add(0.5).toVar(); c.addAssign(u.uLow.rgb.mul(u.uLow.w).mul(pow(near, 3)).mul(exp(y.mul(-4.5)))); c.mulAssign(mix(vec3(1), vec3(0.72, 0.84, 1.06), near.oneMinus().mul(u.uLow.w)));
    const s = max(dot(d, uSunW.xyz), 0).toVar();
    c.addAssign(u.uSunC.mul(pow(s, 900).mul(24).add(pow(s, 60).mul(0.5)).add(pow(s, 7).mul(0.14))).mul(step(uSunW.w, 1.5)));
    If(d.y.greaterThan(0.015), () => {
      const p = d.xz.div(d.y.add(0.16)).mul(1.5).toVar(), k = dens(p).toVar();
      If(k.greaterThan(0), () => {
        const toSun = dens(p.add(uSunW.xz.mul(0.10))), lit = clamp(toSun.mul(k).mul(-0.62).add(0.95), 0, 1);
        const cc = mix(vec3(0.52, 0.58, 0.68).mul(u.uCloud.y), vec3(1.06, 1.02, 0.97).mul(u.uCloud.y), lit).add(u.uSunC.mul(pow(s, 10)).mul(0.35).mul(k.oneMinus()));
        c.assign(mix(c, cc, k.mul(u.uCloud.z).mul(smoothstep(0.015, 0.16, d.y))));
      });
    });
    If(u.uStars.greaterThan(0).and(d.y.greaterThan(0.05)), () => { const st = at(d.xz.div(d.y.add(0.3)).mul(3)).b; c.addAssign(u.uStars.mul(smoothstep(0.988, 1.0, st)).mul(0.5).mul(smoothstep(0.1, 0.5, d.y))); });
    return vec4(c, 1);
  })();
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(10, 32, 20), mat);
  mesh.frustumCulled = false; mesh.renderOrder = -10;
  return { mesh, u };
}

// ---- the lens: passes over the finished frame. In all of them (0, 0) is the top left corner of the picture
function createPost(renderer) {
  const quad = new THREE.QuadMesh(), HF = THREE.HalfFloatType, B8 = THREE.UnsignedByteType, MIPS = 6;
  const target = (type, opt) => new THREE.RenderTarget(4, 4, Object.assign({ type, format: THREE.RGBAFormat, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, depthBuffer: false, generateMipmaps: false }, opt));
  const deep = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType), main = target(HF, { depthBuffer: true, samples: 4, depthTexture: deep });
  const ao1 = target(B8), ao2 = target(B8), dof = target(HF), mips = Array.from({ length: MIPS }, () => target(HF));
  const pass = (name, f, extra) => { const m = new THREE.NodeMaterial(); Object.assign(m, { name, depthTest: false, depthWrite: false, toneMapped: false, fog: false, lights: false }, extra); m.fragmentNode = Fn(f)(); return m; };
  const v2 = () => uniform(new THREE.Vector2()), at = uv();
  const uNF = v2(), uTan = v2(), uSize = v2(), depth = uniformTexture(deep);
  const zAt = (q) => depth.load(ivec2(clamp(q, 0, 0.99999).mul(uSize))).x;                          // depth as the graphics chip keeps it
  const lin = (z) => uNF.x.mul(uNF.y).div(uNF.y.sub(z.mul(uNF.y.sub(uNF.x))));                        // and in metres

  // contact shadow: how much of the sky is hidden by what is near
  const REACH = 0.55, spot = Fn(([q]) => { const z = lin(zAt(q)).toVar(); return vec3(q.x.mul(2).sub(1).mul(uTan.x).mul(z), q.y.mul(-2).add(1).mul(uTan.y).mul(z), z.negate()); });
  const mAO = pass('ao', () => {
    const ao = float(1).toVar(), d0 = zAt(at).toVar();
    If(d0.lessThan(0.99999), () => {
      const px = vec2(1).div(uSize), p = spot(at).toVar(), r = spot(at.add(vec2(px.x, 0))).sub(p).toVar(), l = p.sub(spot(at.sub(vec2(px.x, 0)))).toVar(), t = spot(at.sub(vec2(0, px.y))).sub(p).toVar(), b = p.sub(spot(at.add(vec2(0, px.y)))).toVar();
      const n = normalize(cross(abs(r.z).lessThan(abs(l.z)).select(r, l), abs(t.z).lessThan(abs(b.z)).select(t, b))).toVar();
      const a0 = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).mul(TAU).toVar(), rs = min(float(REACH).div(p.z.negate()).div(uTan.y).mul(0.5), 0.16).toVar(), occ = float(0).toVar();
      Loop(11, ({ i }) => {
        const f = float(i).add(0.6).div(11), a = a0.add(float(i).mul(2.39996)).toVar(), v = spot(at.add(vec2(cos(a).mul(uTan.y).div(uTan.x), sin(a)).mul(rs).mul(f))).sub(p).toVar(), dd = dot(v, v).toVar(), nv = dot(v, n).div(sqrt(dd.add(1e-5)));
        occ.addAssign(max(nv.sub(0.10), 0).mul(ss(1.0, 0.25, sqrt(dd).div(REACH))));
      });
      ao.assign(mix(clamp(occ.div(11).mul(2.3).oneMinus(), 0, 1), 1, smoothstep(45, 140, p.z.negate())));
    });
    return vec4(ao, 0, 0, 1);
  });
  const uDir = v2(), aoIn = uniformTexture(ao1.texture);
  const mAOb = pass('ao blur', () => { const z0 = lin(zAt(at)).toVar(), s = float(0).toVar(), w = float(0).toVar();
    Loop({ start: int(-3), end: int(3), condition: '<=' }, ({ i }) => { const f = float(i).toVar(), q = at.add(uDir.mul(f)).toVar(), z = lin(zAt(q)), k = exp(f.mul(f).mul(-0.14)).mul(step(abs(z.sub(z0)), z0.mul(0.03).add(0.12))).toVar(); s.addAssign(aoIn.sample(q).level(0).r.mul(k)); w.addAssign(k); });
    return vec4(s.div(max(w, 1e-4)), 0, 0, 1); });

  // glare: the bright parts, ever smaller and softer, and added up again
  const src = uniformTexture(main.texture), uPx = v2(), uCut = uniform(0), uK = uniform(1);
  const mDown = pass('glare down', () => {
    const S = (x, y) => min(src.sample(at.add(vec2(x, y).mul(uPx))).level(0).rgb, vec3(40));
    const c = S(0, 0).mul(0.25).add(S(-1, -1).add(S(1, -1)).add(S(-1, 1)).add(S(1, 1)).mul(0.125)).add(S(-2, 0).add(S(2, 0)).add(S(0, -2)).add(S(0, 2)).mul(0.0625)).toVar();
    If(uCut.greaterThan(0), () => { c.mulAssign(smoothstep(uCut.mul(0.75), uCut.mul(1.9), max(c.r, max(c.g, c.b)))); });
    return vec4(c, 1); });
  const mUp = pass('glare up', () => { let c = vec3(0); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) c = c.add(src.sample(at.add(vec2(i, j).mul(uPx))).level(0).rgb.mul((2 - Math.abs(i)) * (2 - Math.abs(j)))); return vec4(c.div(16).mul(uK), 1); },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });

  // out-of-focus copy at half size: the disc grows with how far a point is from the plane of focus
  const uF = uniform(new THREE.Vector3(10, 4, 0)), uAsp = v2(), picture = uniformTexture(main.texture), coc = (z) => clamp(abs(z.sub(uF.x)).sub(uF.y).div(z).mul(uF.z), 0, 1);
  const mDof = pass('focus', () => {
    const z0 = lin(zAt(at)).toVar(), c0 = coc(z0).toVar(), s = min(picture.sample(at).level(0).rgb, vec3(12)).toVar(), w = float(1).toVar();
    If(c0.greaterThan(0.01), () => { Loop(26, ({ i }) => {
      const f = sqrt(float(i).add(0.5).div(26)), a = float(i).mul(2.39996).toVar(), q = at.add(vec2(cos(a), sin(a)).mul(f).mul(c0).mul(uAsp)).toVar(), z = lin(zAt(q)).toVar(), cz = coc(z).toVar();
      const c = min(picture.sample(q).level(0).rgb, vec3(12)).toVar(), k = z.greaterThan(z0.sub(0.4)).select(1, cz).mul(smoothstep(0, 0.25, cz)).mul(dot(c, vec3(0.33)).mul(0.6).add(1)).toVar();
      s.addAssign(c.mul(k)); w.addAssign(k); }); });
    return vec4(s.div(w), c0); });

  const P = { ao: uniform(1), bloom: uniform(0.06), exp: uniform(1), dof: uniform(0), t: uniform(0), sharp: uniform(0.5) }, soft = uniformTexture(dof.texture), glare = uniformTexture(mips[0].texture), hid = uniformTexture(ao2.texture);
  const mOut = pass('film', () => {
    const px = vec2(1).div(uSize), c = picture.sample(at).level(0).rgb.toVar(), near = (x, y) => picture.sample(at.add(vec2(px.x.mul(x), px.y.mul(y)))).level(0).rgb;
    const h = c.sub(near(1, 0).add(near(-1, 0)).add(near(0, 1)).add(near(0, -1)).mul(0.25)); c.assign(max(c.add(clamp(h.mul(P.sharp), c.mul(-0.12).sub(0.01), c.mul(0.12).add(0.01))), 0));
    If(P.ao.greaterThan(0), () => { const a = hid.sample(at).level(0).r.toVar(); c.mulAssign(mix(vec3(1), mix(vec3(0.94, 0.97, 1.0).mul(a), vec3(1), a), P.ao)); });
    If(P.dof.greaterThan(0), () => { const f = soft.sample(at).level(0).toVar(); c.assign(mix(c, f.rgb, smoothstep(0.04, 0.30, f.a))); });
    c.addAssign(glare.sample(at).level(0).rgb.mul(P.bloom));
    const v = at.sub(0.5).toVar(); c.mulAssign(dot(v, v).mul(0.42).oneMinus());
    const o = film(c.mul(P.exp)).toVar(); o.assign(mix(o.mul(12.92), pow(max(o, 1e-5), vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, o)));
    const g = fract(sin(dot(screenCoordinate.xy.add(fract(P.t).mul(61)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
    return vec4(o.add(g.mul(dot(o, vec3(0.33)).mul(-0.014).add(0.022))), 1);
  });
  // a small copy of the picture for the big screens in the ground to show, cut to the shape of their window
  const cut = uniform(new THREE.Vector4(0, 0, 1, 1)), feed = target(HF), mFeed = pass('feed', () => vec4(min(picture.sample(cut.xy.add(at.mul(cut.zw))).level(0).rgb, vec3(6)), 1)); let feedN = 0, fed = false;

  let W = 0, H = 0, time = 0; const all = [main, ao1, ao2, dof, feed, ...mips], buf = new THREE.Vector2();
  feed.setSize(320, 256);
  function size(w, h) {
    if (w === W && h === H) return; W = w; H = h; const half = (n, k) => Math.max(2, n >> k);
    main.setSize(w, h); for (const t of [ao1, ao2, dof]) t.setSize(half(w, 1), half(h, 1)); mips.forEach((t, i) => t.setSize(half(w, i + 1), half(h, i + 1))); uSize.value.set(w, h);
  }
  const go = (m, t) => { quad.material = m; renderer.setRenderTarget(t); quad.render(renderer); };
  // o: { ao, dof: null | { at, range, amount }, exposure }
  function render(scene, camera, o) {
    renderer.getDrawingBufferSize(buf); size(buf.x, buf.y); time += 0.017;
    renderer.setRenderTarget(main); renderer.render(scene, camera);
    const was = [renderer.autoClear, renderer.toneMapping, renderer.outputColorSpace]; renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;       // (the last pass does its own)
    const tanY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom; uNF.value.set(camera.near, camera.far); uTan.value.set(tanY * camera.aspect, tanY);
    if (o.ao) { go(mAO, ao1); aoIn.value = ao1.texture; uDir.value.set(2 / W, 0); go(mAOb, ao2); aoIn.value = ao2.texture; uDir.value.set(0, 2 / H); go(mAOb, ao1); hid.value = ao1.texture; }
    if (o.dof) { uAsp.value.set(0.017 / camera.aspect, 0.017); uF.value.set(o.dof.at, o.dof.range, o.dof.amount); go(mDof, dof); }
    let from = main; mips.forEach((m, i) => { src.value = from.texture; uPx.value.set(1 / from.width, 1 / from.height); uCut.value = i === 0 ? 1.5 : 0; go(mDown, m); from = m; });
    uK.value = 0.85; for (let i = MIPS - 1; i > 0; i--) { src.value = mips[i].texture; uPx.value.set(1 / mips[i].width, 1 / mips[i].height); go(mUp, mips[i - 1]); }
    P.ao.value = o.ao ? 1 : 0; P.dof.value = o.dof ? 1 : 0; P.exp.value = o.exposure; P.bloom.value = o.bloom === undefined ? 0.22 : o.bloom; P.t.value = time;
    go(mOut, o.into || null);                                  // (into: a target instead of the screen, for tools/look.js)
    if (o.feed && feedN++ % 2 === 0) { const a = W / H, b = 1.25, k = a > b ? b / a : 1, j = a > b ? 1 : a / b; cut.value.set((1 - k) / 2, (1 - j) / 2, k, j); go(mFeed, feed); renderer.setRenderTarget(null); fed = true; }
    [renderer.autoClear, renderer.toneMapping, renderer.outputColorSpace] = was;
  }
  // for compileAsync: the target that the scene is drawn into
  return { targets: { main, ao1, dof, glare: mips[0], feed }, get feed() { return fed ? feed.texture : null; }, get target() { renderer.getDrawingBufferSize(buf); size(buf.x, buf.y); return main; }, render, dispose() { for (const t of all) t.dispose(); deep.dispose(); W = H = 0; } };
}

export const Lens = { U, makeSky, noiseTexture, createPost };
