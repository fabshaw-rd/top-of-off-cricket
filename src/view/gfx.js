// Light and lens. Everything that decides how the picture is exposed: the renderer itself, the sky and the light it gives, the
// shade of the grandstand roofs, haze, and the camera's own behaviour (film response, glare, contact shadow, depth of field).
// The shaders are written in TSL, three.js's own language, which becomes WGSL for WebGPU and GLSL for WebGL 2.
import * as THREE from 'three';
import { Fn, If, Loop, abs, atan, clamp, cos, cross, dot, exp, float, fract, int, ivec2, length, max, min, mix, mod, normalize, output, pow, sin, smoothstep, sqrt, step, vec2, vec3, vec4, uniform, uniformTexture, uv,
  cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dFdx, dFdy, mat3, modelWorldMatrix, normalView, pmremTexture, positionGeometry, positionView, positionWorld, renderGroup, screenCoordinate, sign, uniformArray, varying } from 'three/tsl';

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

shared('uWet', 0, 0, 0, 0);                                    // rain and wet ground (weather.js)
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
// On WebGPU three.js leaves alone whatever looks as it did last time. A thing with a plain material that happened to be out of sight while the shadow's picture was
// made afresh (the quality changes by itself on a slow phone) went on pointing at the old one, and then the chip refuses the whole picture: a wide shot stood
// still. A thing with a node of any kind in its material is always looked after
export const minded = (m) => { m.minded = float(1); return m; };
export const CASTERS = 2;                                     // the layer of things that only throw a shadow
export const turn = (v, a) => { const c = cos(a).toVar(), s = sin(a).toVar(); return vec2(v.x.mul(c).add(v.y.mul(s)), v.y.mul(c).sub(v.x.mul(s))); };
// tilt a normal (in view space) by the slope of a height worked out for each point of the picture. extra: a slope that is already known
// (seen exactly edge on there is no slope to speak of, and then the surface stays as it is: a direction worked out of nothing burns as a spark)
export const sure = Fn(([v, n]) => { const l = dot(v, v).toVar(); return l.greaterThan(1e-24).and(l.lessThan(1e24)).select(v.div(sqrt(max(l, 1e-24))), n); });
export const tilt = Fn(([n, dH]) => { const sx = dFdx(positionView).toVar(), sy = dFdy(positionView).toVar(), r1 = cross(sy, n).toVar(), r2 = cross(n, sx).toVar(), det = dot(sx, r1).toVar(); return sure(abs(det).mul(n).sub(sign(det).mul(dH.x.mul(r1).add(dH.y.mul(r2)))), n); });
export const bump = (h) => tilt(normalView, vec2(dFdx(h), dFdy(h)));

// ---- film: a filmic curve with a broadcast grade. Used in the last pass, or by the renderer itself when there are no passes
const LUM = [0.2126, 0.7152, 0.0722];
const GRADE = { dark: shared('uGradeD', 0.972, 0.996, 1.03, 0), light: shared('uGradeL', 1.022, 1.0, 0.966, 1) };      // w: snap; strength of colour
export const grade = (d, l) => { GRADE.dark.value.set(...d); GRADE.light.value.set(...l); };
const film = Fn(([colour]) => {
  const c0 = colour.mul(0.80).toVar(), c1 = mix(vec3(dot(c0, vec3(...LUM))), c0, 1.06).toVar();
  // the brightest colours run to white, as they do on film and on a sensor
  const pk = max(c1.r, max(c1.g, c1.b)).toVar(), x = max(mix(c1, vec3(pk), smoothstep(1.2, 6.0, pk).mul(0.55)), 0).toVar();
  const o = clamp(x.mul(x.mul(2.43).add(0.05)).div(x.mul(x.mul(2.38).add(0.61)).add(0.13)), 0, 1).toVar(), lo = dot(o, vec3(...LUM));
  // The grade: each kind of day has its own (world.js, LOOK). A colour for the shadows and one for the lights, how strong the colours are, and how much snap there is
  // between dark and light; worked on what the film has made of it, as a colourist would
  const g = mix(o.mul(GRADE.dark.rgb), o.mul(GRADE.light.rgb), smoothstep(0.04, 0.72, lo)).toVar(), l2 = dot(g, vec3(...LUM)).toVar(); g.assign(max(mix(vec3(l2), g, GRADE.light.w), 0));
  const s = sqrt(clamp(g, 0, 1)).toVar(); s.assign(mix(s, s.mul(s).mul(float(3).sub(s.mul(2))), GRADE.dark.w)); return s.mul(s);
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
  const ao1 = target(B8), ao2 = target(B8), dof = target(HF), dofA = target(HF), dofB = target(HF), mips = Array.from({ length: MIPS }, () => target(HF));
  const pass = (name, f, extra) => { const m = new THREE.NodeMaterial(); Object.assign(m, { name, depthTest: false, depthWrite: false, toneMapped: false, fog: false, lights: false }, extra); m.fragmentNode = Fn(f)(); return m; };
  const v2 = () => uniform(new THREE.Vector2()), at = uv();
  const src0 = uniformTexture(main.texture), uNF = v2(), uTan = v2(), uSize = v2(), depth = uniformTexture(deep);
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

  // Light you can see: what the air itself catches on the way from the camera to whatever is behind it. A quarter of the size, and nothing is walked through in steps:
  // how far a line of sight runs through a beam, and how much light it meets on the way, can be written down. Each floodlight throws two cones, a bright one inside a wide
  // faint one, whose edges are soft because there the line only cuts a corner off them; the sun comes in over the edge of the roof (stadiumLight), and the edge's shadow
  // is an oval that the line enters and leaves
  const LN = 8, lampAt = Array.from({ length: LN }, () => new THREE.Vector4()), uLampAt = uniformArray(lampAt, 'vec4'), uAir = uniform(new THREE.Vector4(0, 0, 0, 0)), uAirC = uniform(new THREE.Color(1, 1, 1)), uSunA = uniform(new THREE.Color(1, 1, 1)), uCamW = uniform(new THREE.Matrix4()), uCamP = uniform(new THREE.Vector3());
  const air = target(HF), airB = target(HF), noiseT = noiseTexture(), nz = uniformTexture(noiseT);
  const mAir = pass('air', () => {
    const p0 = spot(at).toVar(), far = min(length(p0), 170).toVar(), dir = normalize(uCamW.mul(vec4(p0, 0)).xyz).toVar(), out = vec3(0).toVar();
    const puff = (p) => nz.sample(p.xz.mul(0.011).add(vec2(uAir.w.mul(0.006), p.y.mul(0.019)))).r.mul(1.5).add(0.25), some = (x) => abs(x).lessThan(1e-5).select(1e-5, x);
    If(uAir.x.greaterThan(0), () => { const sum = float(0).toVar(); Loop({ start: int(0), end: int(LN), name: 'n' }, ({ n }) => { const L = uLampAt.element(n).toVar(); If(L.w.greaterThan(0), () => {
      const v = uCamP.sub(L.xyz).toVar(), aim = normalize(vec3(L.x.mul(-0.62), L.y.negate(), L.z.mul(-0.62))).toVar(), da = dot(dir, aim).toVar(), va = dot(v, aim).toVar(), dv = dot(dir, v).toVar(), vv = dot(v, v).toVar(), h = sqrt(max(vv.sub(dv.mul(dv)), 0).add(117)).toVar();
      // through one cone (k: its cosine, squared): where the line goes in and out, and what 1 / (distance to the lamp squared) adds up to between
      const through = (k) => { const a = some(da.mul(da).sub(k)).toVar(), b = da.mul(va).sub(dv.mul(k)).toVar(), q = b.mul(b).sub(a.mul(va.mul(va).sub(vv.mul(k)))).toVar(), r = sqrt(max(q, 0)).toVar(), t1 = b.negate().sub(r).div(a).toVar(), t2 = b.negate().add(r).div(a).toVar(), lo = min(t1, t2).toVar(), hi = max(t1, t2).toVar();
        const within = a.lessThan(0), from = max(within.select(lo, da.greaterThan(0).select(hi, -1e4)), 0).toVar(), to = min(within.select(hi, da.greaterThan(0).select(1e4, lo)), far).toVar(), ahead = va.add(da.mul(from.add(to).mul(0.5))).greaterThan(0);
        return { on: q.greaterThan(0).and(to.greaterThan(from)).and(ahead), from, to, sum: atan(to.add(dv).div(h)).sub(atan(from.add(dv).div(h))).div(h.mul(0.0030)) }; };
      const wide = through(0.735); If(wide.on, () => {                                      // 31 degrees to either side, and 19
        const near = through(0.894), k = wide.sum.mul(0.30).toVar(), mid = clamp(dv.negate(), wide.from, wide.to).toVar(); If(near.on, () => { k.addAssign(near.sum.mul(0.70)); });
        const p = uCamP.add(dir.mul(mid)).toVar(), u = normalize(p.sub(L.xyz)).toVar(), ax = normalize(cross(aim, vec3(0, 1, 0))).toVar(), ay = cross(ax, aim), shaft = smoothstep(0.30, 0.72, nz.sample(vec2(dot(u, ax), dot(u, ay)).mul(1.15).add(float(n).mul(0.37)).add(uAir.w.mul(0.0012))).r).mul(1.55).add(0.22);
        const end = p.y.add(uCamP.y.add(dir.y.mul(wide.to))).mul(0.5);                    // (nothing of it down among the players)
        sum.addAssign(k.mul(shaft).mul(L.w).mul(puff(p)).mul(smoothstep(3, 26, end).mul(uAir.z.oneMinus()).add(uAir.z))); }); }); }); out.addAssign(uAirC.mul(sum.mul(uAir.x))); });
    If(uAir.y.greaterThan(0), () => {
      const s = max(dot(dir, uSunW.xyz), 0).toVar(), glow = float(0.10).add(pow(s, 6).mul(0.9)).add(pow(s, 2).mul(0.25)).toVar(), up = float(1).div(max(uSunW.y, 0.05)).toVar(), dy = some(dir.y).toVar();
      const roof = uRoof.z.sub(uCamP.y).div(dy).toVar(), under0 = dy.lessThan(0).select(clamp(roof, 0, far), 0).toVar(), under1 = dy.lessThan(0).select(far, clamp(roof, 0, far)).toVar();      // the part of the line that is lower than the roof; above it all is sun
      const q0 = uCamP.xz.add(uSunW.xz.mul(uRoof.z.sub(uCamP.y).mul(up))).div(uRoof.xy).toVar(), q1 = dir.xz.sub(uSunW.xz.mul(dir.y.mul(up))).div(uRoof.xy).toVar(), a = max(dot(q1, q1), 1e-7).toVar(), b = dot(q0, q1).toVar(), d = b.mul(b).sub(a.mul(dot(q0, q0).sub(1))).toVar(), r = sqrt(max(d, 0)).toVar();
      const lo = clamp(b.negate().sub(r).div(a), under0, under1).toVar(), hi = clamp(b.negate().add(r).div(a), under0, under1).toVar(), lit = far.sub(under1.sub(under0)).add(hi.sub(lo)).toVar();
      If(uGap.y.greaterThan(0), () => { const g = float(0).toVar(); for (const [x, y] of [[under0, lo], [hi, under1]]) { const l = y.sub(x).toVar(); If(l.greaterThan(0.5), () => { for (const f of [1 / 6, 0.5, 5 / 6]) g.addAssign(roofGap(q0.add(q1.mul(x.add(l.mul(f))))).mul(l).div(3)); }); } lit.addAssign(g); });      // where there is no roof
      const p = uCamP.add(dir.mul(lo.add(hi).mul(0.5))).toVar(); out.addAssign(uSunA.mul(lit.mul(glow).mul(uAir.y).mul(puff(p).add(puff(p.mul(1.7).add(9))).mul(0.25).add(0.5)))); });
    return vec4(min(out, vec3(6)), 1); });
  const airIn = uniformTexture(air.texture), uAirPx = v2(), mAirB = pass('air blur', () => { const z0 = lin(zAt(at)).toVar(), s = vec3(0).toVar(), w = float(0).toVar(); for (let y = -1.5; y <= 1.5; y++) for (let x = -1.5; x <= 1.5; x++) { const q = at.add(vec2(x, y).mul(uAirPx)).toVar(), k = float(1).div(abs(lin(zAt(q)).sub(z0)).div(z0.mul(0.08).add(0.3)).add(1)).toVar(); s.addAssign(airIn.sample(q).level(0).rgb.mul(k)); w.addAssign(k); } return vec4(s.div(w), 1); });

  // Speed: what moves while the shutter is open is drawn out along its way. Where each point was in the last picture: the ground and the stands stood still, and only the
  // camera moved; a man has moved as he has (mover: his middle now, and how far he has come), and what is near a bat has gone with the bat
  const MN = 16, mvAt = Array.from({ length: MN }, () => new THREE.Vector4()), mvBy = Array.from({ length: MN }, () => new THREE.Vector4()), uMvAt = uniformArray(mvAt, 'vec4'), uMvBy = uniformArray(mvBy, 'vec4'), uMvN = uniform(0, 'int'), uWas = uniform(new THREE.Matrix4()), uOpen = uniform(0.6);
  const uBatA = uniform(new THREE.Vector4()), uBatB = uniform(new THREE.Vector4()), uBatM = uniform(new THREE.Matrix4()), vel = target(HF), tile1 = target(HF, { minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter }), tile2 = target(HF), moved = target(HF);
  const mVel = pass('speed', () => {
    const z = zAt(at).toVar(), p = uCamP.add(uCamW.mul(vec4(spot(at), 0)).xyz).toVar(), old = p.toVar();
    If(z.lessThan(0.99999), () => {
      Loop(uMvN, ({ i }) => { const m = uMvAt.element(i).toVar(), d = p.xz.sub(m.xz), up = p.y; If(dot(d, d).lessThan(m.w.mul(m.w)).and(up.greaterThan(0.05)).and(abs(up.sub(m.y)).lessThan(1.5)), () => { old.assign(p.sub(uMvBy.element(i).xyz)); }); });
      If(uBatA.w.greaterThan(0), () => { const ab = uBatB.xyz.sub(uBatA.xyz).toVar(), t = clamp(dot(p.sub(uBatA.xyz), ab).div(max(dot(ab, ab), 1e-4)), 0, 1); If(length(p.sub(uBatA.xyz.add(ab.mul(t)))).lessThan(0.115), () => { old.assign(uBatM.mul(vec4(p, 1)).xyz); }); });
    });
    const q = uWas.mul(vec4(old, 1)).toVar(), was = q.xy.div(q.w).mul(vec2(0.5, -0.5)).add(0.5), v = q.w.greaterThan(0.05).select(at.sub(was).mul(uOpen), vec2(0)).toVar(), l = length(v.mul(vec2(uTan.x.div(uTan.y), 1))).toVar();
    return vec4(v.mul(min(float(1), float(0.021).div(max(l, 1e-6)))), lin(z), 1); });
  const velIn = uniformTexture(vel.texture), uTile = v2(), longest = (tex, n, by) => () => { const b = vec2(0).toVar(), m = float(0).toVar(); for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { const v = tex.sample(at.add(vec2(x - (n - 1) / 2, y - (n - 1) / 2).mul(by))).level(0).xy.toVar(), l = dot(v, v).toVar(); If(l.greaterThan(m), () => { m.assign(l); b.assign(v); }); } return vec4(b, 0, 1); };
  const mT1 = pass('speed tiles', longest(velIn, 6, uTile.div(6))), tileIn = uniformTexture(tile1.texture), mT2 = pass('speed spread', longest(tileIn, 3, uTile));
  const wide = uniformTexture(tile2.texture), mMove = pass('motion blur', () => {
    const c = src0.sample(at).level(0).rgb.toVar(), v = wide.sample(at).level(0).xy.toVar(), len = length(v.mul(uSize)).toVar();
    If(len.greaterThan(1.2), () => {
      const own = velIn.sample(at).level(0).xyz.toVar(), ownL = length(own.xy.mul(uSize)).toVar(), sum = c.mul(0.4).toVar(), w = float(0.4).toVar(), j = fract(fract(dot(screenCoordinate.xy, vec2(0.06711056, 0.00583715))).mul(52.9829189)).sub(0.5);
      Loop(20, ({ i }) => { const f = float(i).add(j.mul(0.25)).add(0.5).div(20).sub(0.5).toVar(), q = at.add(v.mul(f)).toVar(), s = velIn.sample(q).level(0).xyz.toVar(), off = abs(f).mul(len).toVar(), sL = length(s.xy.mul(uSize)).mul(0.5);
        const front = s.z.lessThan(own.z.add(0.4)), a = smoothstep(off.mul(0.75), off.mul(1.25).add(0.01), sL).mul(front.select(1, 0.25)).add(smoothstep(off.mul(0.75), off.mul(1.25).add(0.01), ownL.mul(0.5)).mul(front.select(0.25, 1))).toVar();
        sum.addAssign(min(src0.sample(q).level(0).rgb, vec3(20)).mul(a)); w.addAssign(a); });
      c.assign(sum.div(w)); });
    return vec4(c, 1); });

  // glare: the bright parts, ever smaller and softer, and added up again
  const src = uniformTexture(main.texture), uPx = v2(), uCut = uniform(0), uK = uniform(1);
  const mDown = pass('glare down', () => {
    const S = (x, y) => min(src.sample(at.add(vec2(x, y).mul(uPx))).level(0).rgb, vec3(40));
    const c = S(0, 0).mul(0.25).add(S(-1, -1).add(S(1, -1)).add(S(-1, 1)).add(S(1, 1)).mul(0.125)).add(S(-2, 0).add(S(2, 0)).add(S(0, -2)).add(S(0, 2)).mul(0.0625)).toVar();
    If(uCut.greaterThan(0), () => { c.mulAssign(smoothstep(uCut.mul(0.75), uCut.mul(1.9), max(c.r, max(c.g, c.b)))); });
    return vec4(c, 1); });
  const mUp = pass('glare up', () => { let c = vec3(0); for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) c = c.add(src.sample(at.add(vec2(i, j).mul(uPx))).level(0).rgb.mul((2 - Math.abs(i)) * (2 - Math.abs(j)))); return vec4(c.div(16).mul(uK), 1); },
    { blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, transparent: true });

  // Out of focus, at half size: the disc grows with how far a point is from the plane of focus. First a small copy, every colour in it counted by how far out of focus it is
  // (so what is sharp does not smear into the ground behind it); the disc out of that; and then the gaps between its points filled in, or a lamp in the stand would come
  // out as a scribble instead of a round light. Between them they read less than one pass over the full picture did
  const uF = uniform(new THREE.Vector3(10, 4, 0)), uAsp = v2(), picture = uniformTexture(main.texture), coc = (z) => clamp(abs(z.sub(uF.x)).sub(uF.y).div(z).mul(uF.z), 0, 1), capped = (q) => min(picture.sample(q).level(0).rgb, vec3(12));
  const mSmall = pass('focus small', () => { const s = vec4(0).toVar(); for (const x of [-0.5, 0.5]) for (const y of [-0.5, 0.5]) { const q = at.add(vec2(x, y).div(uSize)).toVar(), k = max(coc(lin(zAt(q))), 0.002).toVar(); s.addAssign(vec4(capped(q).mul(k), k)); } return s.mul(0.25); });
  const small = uniformTexture(dofA.texture), rings = [[13, 0.92, 0], [9, 0.56, 0.2], [4, 0.21, 0.5]].flatMap(([n, r, a]) => Array.from({ length: n }, (_, i) => new THREE.Vector2(r * Math.cos(a + i / n * 6.28319), r * Math.sin(a + i / n * 6.28319)))), DISC = uniformArray(rings, 'vec2'), mDof = pass('focus', () => {
    const c0 = coc(lin(zAt(at))).toVar(), s = capped(at).toVar(), w = float(1).toVar(), k0 = max(c0, 0.002);
    If(c0.greaterThan(0.01), () => { const m = small.sample(at).level(0).toVar(); s.assign(m.rgb.div(m.a)); Loop(rings.length, ({ i }) => {
      const t = small.sample(at.add(DISC.element(i).mul(c0).mul(uAsp))).level(0).toVar(), c = t.rgb.div(t.a).toVar();
      const k = t.a.greaterThan(c0.sub(0.08)).select(1, t.a).mul(smoothstep(0, 0.25, t.a)).mul(min(dot(c, vec3(0.2)), 2.4).add(1)).toVar();
      s.addAssign(c.mul(k)); w.addAssign(k); }); });
    return vec4(s.div(w).mul(k0), k0); });
  const rough = uniformTexture(dofB.texture), mFill = pass('focus fill', () => { const m = rough.sample(at).level(0).toVar(), s = m.toVar(), d = uAsp.mul(m.a.mul(0.118)).toVar(); for (const [x, y] of [[-1, -1], [0, -1], [1, -1], [-1, 0], [1, 0], [-1, 1], [0, 1], [1, 1]]) s.addAssign(rough.sample(at.add(d.mul(vec2(x, y)))).level(0)); return vec4(s.rgb.div(s.a), m.a); });

  const P = { ao: uniform(1), bloom: uniform(0.06), exp: uniform(1), dof: uniform(0), t: uniform(0), sharp: uniform(0.5), air: uniform(0) }, airOut = uniformTexture(airB.texture), soft = uniformTexture(dof.texture), glare = uniformTexture(mips[0].texture), hid = uniformTexture(ao2.texture);
  const mOut = pass('film', () => {
    const px = vec2(1).div(uSize), c = picture.sample(at).level(0).rgb.toVar(), near = (x, y) => picture.sample(at.add(vec2(px.x.mul(x), px.y.mul(y)))).level(0).rgb;
    const h = c.sub(near(1, 0).add(near(-1, 0)).add(near(0, 1)).add(near(0, -1)).mul(0.25)); c.assign(max(c.add(clamp(h.mul(P.sharp), c.mul(-0.12).sub(0.01), c.mul(0.12).add(0.01))), 0));
    If(P.ao.greaterThan(0), () => { const a = hid.sample(at).level(0).r.toVar(); c.mulAssign(mix(vec3(1), mix(vec3(0.94, 0.97, 1.0).mul(a), vec3(1), a), P.ao)); });
    If(P.dof.greaterThan(0), () => { const f = soft.sample(at).level(0).toVar(); c.assign(mix(c, f.rgb, smoothstep(0.04, 0.30, f.a))); });
    If(P.air.greaterThan(0), () => { c.addAssign(airOut.sample(at).level(0).rgb); });
    c.addAssign(glare.sample(at).level(0).rgb.mul(P.bloom));
    const v = at.sub(0.5).toVar(); c.mulAssign(dot(v, v).mul(0.42).oneMinus());
    const o = film(c.mul(P.exp)).toVar(); o.assign(mix(o.mul(12.92), pow(max(o, 1e-5), vec3(1 / 2.4)).mul(1.055).sub(0.055), step(0.0031308, o)));
    const g = fract(sin(dot(screenCoordinate.xy.add(fract(P.t).mul(61)), vec2(12.9898, 78.233))).mul(43758.5453)).sub(0.5);
    return vec4(o.add(g.mul(dot(o, vec3(0.33)).mul(-0.014).add(0.022))), 1);
  });
  // a small copy of the picture for the big screens in the ground to show, cut to the shape of their window
  const cut = uniform(new THREE.Vector4(0, 0, 1, 1)), feed = target(HF), mFeed = pass('feed', () => vec4(min(picture.sample(cut.xy.add(at.mul(cut.zw))).level(0).rgb, vec3(6)), 1)); let feedN = 0, fed = false;

  let W = 0, H = 0, time = 0; const all = [main, ao1, ao2, dof, dofA, dofB, feed, air, airB, vel, tile1, tile2, moved, ...mips], buf = new THREE.Vector2();
  feed.setSize(320, 256);
  function size(w, h) {
    if (w === W && h === H) return; W = w; H = h; const half = (n, k) => Math.max(2, n >> k);
    main.setSize(w, h); for (const t of [ao1, ao2, dof, dofA, dofB]) t.setSize(half(w, 1), half(h, 1)); mips.forEach((t, i) => t.setSize(half(w, i + 1), half(h, i + 1))); uSize.value.set(w, h);
    for (const t of [air, airB]) t.setSize(half(w, 2), half(h, 2)); vel.setSize(half(w, 1), half(h, 1)); const tw = Math.max(2, Math.ceil(w / 24)), th = Math.max(2, Math.ceil(h / 24)); tile1.setSize(tw, th); tile2.setSize(tw, th); moved.setSize(w, h); uTile.value.set(1 / tw, 1 / th); uAirPx.value.set(4 / w, 4 / h); seen = false;
  }
  // has anything moved far enough to show? Then the passes for it are gone through; a still camera on standing men costs nothing
  let seen = false; const VP = new THREE.Matrix4(), WAS = new THREE.Matrix4(), a4 = new THREE.Vector4(), b4 = new THREE.Vector4(), menWas = new Map(), batWas = new THREE.Matrix4(), v3 = new THREE.Vector3(), w3 = new THREE.Vector3(); let batSeen = null;
  function speed(camera, o) {
    VP.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); const list = o.men || []; let most = 0, n = 0;
    const put = (p, q, A, B) => { a4.set(p.x, p.y, p.z, 1).applyMatrix4(VP); b4.set(q.x, q.y, q.z, 1).applyMatrix4(WAS); return a4.w > 0.2 && b4.w > 0.2 && Math.abs(a4.x) < a4.w * 1.3 && Math.abs(a4.y) < a4.w * 1.3 ? Math.hypot((a4.x / a4.w - b4.x / b4.w) * 0.5, (a4.y / a4.w - b4.y / b4.w) * 0.5) : 0; };
    if (seen) for (const d of [12, 60]) for (const [x, y] of [[0, 0], [0.7, 0.5], [-0.7, 0.5]]) { v3.set(x, y, 0.5).unproject(camera).sub(camera.position).normalize().multiplyScalar(d).add(camera.position); most = Math.max(most, put(v3, v3)); }
    const cut = most > 0.22;                                     // (a new camera, not a fast one)
    for (const m of list) { m.o.getWorldPosition(v3); const was = menWas.get(m.o); if (n < MN && v3.distanceTo(camera.position) < 90) { mvAt[n].set(v3.x, v3.y + (m.up || 0), v3.z, m.r); w3.copy(was || v3); if (w3.distanceTo(v3) > 1.4) w3.copy(v3); mvBy[n].set(v3.x - w3.x, v3.y - w3.y, v3.z - w3.z, 0); if (seen && m.r > 0) most = Math.max(most, put(v3, w3)); n++; } if (was) was.copy(v3); else menWas.set(m.o, v3.clone()); }
    uMvN.value = n; uBatA.value.w = 0;
    if (o.bat && o.bat.visible) { const M = o.bat.matrixWorld, L = o.batLen || 0.72; if (batSeen === o.bat && seen) { uBatM.value.copy(M).invert().premultiply(batWas); v3.set(0, 0.05, 0).applyMatrix4(M); uBatA.value.set(v3.x, v3.y, v3.z, 1); v3.set(0, L, 0).applyMatrix4(M); uBatB.value.set(v3.x, v3.y, v3.z, 1); w3.set(0, L, 0).applyMatrix4(batWas); if (v3.distanceTo(w3) > 1.6) uBatA.value.w = 0; else most = Math.max(most, put(v3, w3)); } batWas.copy(M); batSeen = o.bat; }
    uWas.value.copy(WAS); const go = seen && !cut && most * uOpen.value > 0.0011; WAS.copy(VP); seen = true; return go;
  }
  const go = (m, t) => { quad.material = m; renderer.setRenderTarget(t); quad.render(renderer); };
  // o: { ao, dof: null | { at, range, amount }, exposure }
  function render(scene, camera, o) {
    renderer.getDrawingBufferSize(buf); size(buf.x, buf.y); time += 0.017;
    renderer.setRenderTarget(main); renderer.render(scene, camera);
    const was = [renderer.autoClear, renderer.toneMapping, renderer.outputColorSpace]; renderer.autoClear = false; renderer.toneMapping = THREE.NoToneMapping; renderer.outputColorSpace = THREE.ColorManagement.workingColorSpace;       // (the last pass does its own)
    const tanY = Math.tan(camera.fov * Math.PI / 360) / camera.zoom; uNF.value.set(camera.near, camera.far); uTan.value.set(tanY * camera.aspect, tanY);
    if (o.ao) { go(mAO, ao1); aoIn.value = ao1.texture; uDir.value.set(2 / W, 0); go(mAOb, ao2); aoIn.value = ao2.texture; uDir.value.set(0, 2 / H); go(mAOb, ao1); hid.value = ao1.texture; }
    uCamW.value.extractRotation(camera.matrixWorld); uCamP.value.setFromMatrixPosition(camera.matrixWorld);
    // (speed first: what is out of focus, or glares, is blurred already)
    let frame = main; P.sharp.value = 0.5; if (o.speed) { uOpen.value = o.speed.open; if (speed(camera, o.speed)) { go(mVel, vel); go(mT1, tile1); go(mT2, tile2); go(mMove, moved); frame = moved; P.sharp.value = 0.12; } } else seen = false; picture.value = frame.texture;
    P.air.value = 0; if (o.air) { const A = o.air; uAir.value.set(A.lamps, A.sun, A.low || 0, time); uAirC.value.copy(A.lampC); uSunA.value.copy(A.sunC); for (let i = 0; i < LN; i++) if (A.at[i]) lampAt[i].copy(A.at[i]); else lampAt[i].w = 0; go(mAir, air); go(mAirB, airB); P.air.value = 1; }
    if (o.dof) { uAsp.value.set(0.017 / camera.aspect, 0.017); uF.value.set(o.dof.at, o.dof.range, o.dof.amount); go(mSmall, dofA); go(mDof, dofB); go(mFill, dof); }
    let from = o.dof ? dof : frame; mips.forEach((m, i) => { src.value = from.texture; uPx.value.set(1 / from.width, 1 / from.height); uCut.value = i === 0 ? 1.5 : 0; go(mDown, m); from = m; });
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
