// The crowd: tens of thousands of seated people, drawn as instances and moved in the vertex shader. They fidget while
// nothing is happening and get to their feet, arms up, when something does. Lit by the same sun, and shaded by the
// same roof, as everything else. Among them, people waving flags.
import * as THREE from 'three';
import { Fn, If, abs, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, dot, float, floor, fract, frontFacing, length, mat3, max, min, mix, mod, modelWorldMatrix, normalize, pow, select, sin, smoothstep, step, uniform, uniformTexture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Lens, hazeAt, ss, stadiumLight, turn } from './gfx.js';
import { asset } from '../ui/loader.js';
import { flags as flags2 } from './stands.js';

// what people really wear to the cricket: a lot of white, grey, navy and denim, and some of everything else
const SHIRTS = ['#e8e6df', '#d9d8d2', '#f0efea', '#9aa0a6', '#6d747b', '#3b4148', '#23272d', '#1f2f4a', '#2c4a78', '#5b7ea6', '#8fa9c2', '#4c6b52', '#7b3230', '#a8463a', '#b98a4b', '#c9b48c', '#6a4a7c', '#b7646f'];
const TROUSERS = ['#2b3850', '#3a4a66', '#23262b', '#4a4640', '#7c735f', '#1c1f25'];

// One spectator, sitting, facing +Z. kind: 0 shirt, 1 skin, 2 left arm, 3 right arm, 4 trousers, 5 hair.
function figure(detail) {
  const pos = [], nor = [];                                      // (four numbers to a point: the fourth is its kind)
  const tri = (a, b, c, na, nb, nc, k) => { for (const p of [a, b, c]) pos.push(...p, k); for (const n of [na, nb, nc]) nor.push(...n); };
  // an upright prism with rounded shading: rings of [y, half width, half depth, z]
  const prism = (rings, n, k, cx, cap, front) => {
    const P = rings.map((r) => { const o = []; for (let i = 0; i < n; i++) { const a = (i / (front ? n - 1 : n)) * (front ? Math.PI : Math.PI * 2) - (front ? 0 : 0.5); const c = Math.cos(a), s = Math.sin(a); o.push({ p: [cx + c * r[1], r[0], (r[3] || 0) + s * r[2]], n: [c, 0.12, s] }); } return o; });
    for (let j = 0; j + 1 < P.length; j++) for (let i = 0; i < (front ? n - 1 : n); i++) { const a = P[j][i], b = P[j][(i + 1) % n], c = P[j + 1][(i + 1) % n], d = P[j + 1][i]; tri(a.p, c.p, b.p, a.n, c.n, b.n, k); tri(a.p, d.p, c.p, a.n, d.n, c.n, k); }
    if (cap) { const t = P[P.length - 1]; for (let i = 1; i + 1 < t.length; i++) tri(t[0].p, t[i + 1].p, t[i].p, [0, 1, 0.1], [0, 1, 0.1], [0, 1, 0.1], k); }
  };
  if (detail) {
    // a waist, a chest, shoulders that slope to a neck; a jaw, a brow and a crown; the arms bent, with the hands in the lap
    prism([[0.02, 0.155, 0.115, 0], [0.45, 0.190, 0.115, 0], [0.535, 0.125, 0.075, -0.005], [0.575, 0.055, 0.055, 0]], 5, 0, 0, false, true);
    prism([[0.55, 0.045, 0.050, 0.005], [0.645, 0.062, 0.088, 0.013], [0.735, 0.073, 0.092, 0.010], [0.790, 0.066, 0.078, 0.004]], 5, 1, 0, false, true);
    prism([[0.655, 0.074, 0.066, -0.032], [0.775, 0.083, 0.086, -0.012], [0.840, 0.046, 0.054, -0.006]], 5, 5, 0, true, false);
    for (const s of [-1, 1]) prism([[0.150, 0.030, 0.034, 0.255], [0.250, 0.046, 0.054, 0.045], [0.520, 0.056, 0.058, 0.0]], 3, s < 0 ? 3 : 2, s * 0.205, false, false);
    // lap and shins
    const q = (a, b, c, d, n) => { tri(a, b, c, n, n, n, 4); tri(a, c, d, n, n, n, 4); };
    for (const s of [-1, 1]) { const x0 = s * 0.10 - 0.07, x1 = s * 0.10 + 0.07; q([x0, 0.10, 0.44], [x1, 0.10, 0.44], [x1, 0.13, 0.05], [x0, 0.13, 0.05], [0, 1, 0.1]); q([x0, -0.32, 0.40], [x1, -0.32, 0.40], [x1, 0.10, 0.44], [x0, 0.10, 0.44], [0, 0.1, 1]); }
  } else {
    prism([[0.02, 0.20, 0.12, 0], [0.57, 0.15, 0.10, 0]], 4, 0, 0, false, true);
    prism([[0.60, 0.085, 0.10, 0.02], [0.76, 0.088, 0.10, 0.02]], 3, 1, 0, false, true);
    prism([[0.76, 0.092, 0.10, 0.0], [0.87, 0.06, 0.07, 0.0]], 3, 5, 0, true, true);
  }
  return { pos: new THREE.Float32BufferAttribute(pos, 4), nor: new THREE.Float32BufferAttribute(nor, 3) };
}

// Everybody carries three things with him, whichever body he is drawn with: where he sits and which way he faces, the colour of his
// shirt with his own number (0..1, from which all his habits come), and the colour of his trousers with how deep in the stand he is
const iAt = attribute('iAt', 'vec4'), iTint = attribute('iTint', 'vec4'), iLegs = attribute('iLegs', 'vec4');
const sunAt = Lens.U.uSunW, clip = (wp) => cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp, 1)), world = (p) => modelWorldMatrix.mul(vec4(p, 1)).xyz, worldDir = (n) => mat3(modelWorldMatrix).mul(n);
// (two numbers in one: in whole steps how much of the sky he sees, and in what is left over how much light the lamps give him at night)
const seatDay = (w) => floor(w).div(50), seatNight = (w) => fract(w).mul(fract(w)).mul(2.5);
export const seatLight = (day, night) => Math.min(63, Math.round(day * 50)) + Math.min(0.996, Math.sqrt(Math.max(0, night || 0) / 2.5));
const crowdLight = (U) => (wp, n, deep, lamps) => U.uSunC.mul(stadiumLight(wp)).mul(max(dot(n, sunAt.xyz).mul(0.85).add(0.15), 0)).add(U.uSkyC.mul(n.y.mul(0.30).add(0.70)).mul(deep)).add(U.uSunC.mul(0.045).mul(deep)).add(U.uLamps.mul(n.y.mul(0.35).add(0.65)).mul(lamps === undefined ? 0.8 : lamps));
const paint3 = (name, vertex, fragment, extra) => { const m = new THREE.NodeMaterial(); Object.assign(m, { side: THREE.DoubleSide, fog: false, name }, extra); m.vertexNode = vertex; m.fragmentNode = fragment; return m; };
const between = (x, a, b) => x.greaterThan(a).and(x.lessThan(b));
function material(U) {
  const light = crowdLight(U), out = {}, P = attribute('position', 'vec4'), kind = P.w, seed = iTint.w;
  // position and colour are worked out together, once for each corner
  const all = Fn(() => {
    const p = P.xyz.toVar(), n = attribute('normal', 'vec3').toVar(), arm = between(kind, 1.5, 3.5), t0 = U.uTime;
    // everyone has his own idea of what is worth standing up for
    const up = smoothstep(seed.mul(0.82), seed.mul(0.82).add(0.16), U.uCheer).toVar(), beat = t0.mul(seed.mul(3.5).add(5)).add(seed.mul(40)).toVar();
    // arms: up and pumping for a big moment, clapping for a small one
    If(arm, () => { const an = up.mul(sin(beat.mul(1.3)).mul(0.45).add(2.45)).add(up.oneMinus().mul(0.55).mul(step(0.86, fract(seed.mul(13.7))))).toVar(), c = cos(an).toVar(), s = sin(an).toVar(), q = vec2(p.y.sub(0.55), p.z).toVar(); p.y.assign(q.x.mul(c).sub(q.y.mul(s)).add(0.55)); p.z.assign(q.x.mul(s).add(q.y.mul(c))); });
    If(between(kind, 3.5, 4.5), () => { p.z.assign(mix(p.z, p.z.sub(0.2).mul(0.25).add(0.10), up)); p.y.subAssign(up.mul(0.20).mul(step(0.05, p.y))); });
    const rise = up.mul(abs(sin(beat)).mul(0.09).add(0.36)); p.y.addAssign(rise.mul(between(kind, 3.9, 4.9).select(0.5, 1)).add(sin(t0.mul(seed.add(0.7)).add(seed.mul(31))).mul(0.010)));
    p.x.addAssign(sin(t0.mul(seed.mul(0.6).add(0.35)).add(seed.mul(17))).mul(0.035).mul(max(p.y, 0)));
    If(between(kind, 0.5, 1.5).or(kind.greaterThan(4.5)), () => { p.xz.assign(turn(p.xz, sin(t0.mul(0.3).add(seed.mul(60))).mul(-0.5))); });
    const k = fract(seed.mul(613)).mul(0.2).add(0.90), wide = fract(seed.mul(287)).mul(0.2).add(0.93); p.mulAssign(vec3(k.mul(wide), k, k)); p.xz.assign(turn(p.xz, iAt.w)); n.xz.assign(turn(n.xz, iAt.w));
    const wp = world(p.add(iAt.xyz)).toVar(), wn = normalize(worldDir(n)).toVar();
    const skin = fract(seed.mul(7.31)).toVar(), hair = fract(seed.mul(23.7)).toVar();
    const flesh = select(skin.lessThan(0.3), vec3(0.44, 0.27, 0.18), select(skin.lessThan(0.62), vec3(0.31, 0.175, 0.105), select(skin.lessThan(0.86), vec3(0.16, 0.085, 0.048), vec3(0.52, 0.35, 0.26)))).toVar();
    const top = select(hair.lessThan(0.55), vec3(0.018, 0.014, 0.012), select(hair.lessThan(0.68), vec3(0.09, 0.05, 0.025), select(hair.lessThan(0.74), vec3(0.32, 0.30, 0.28), select(hair.lessThan(0.88), iTint.xyz.mul(0.8), vec3(0.72, 0.70, 0.64)))));
    const base = select(kind.lessThan(0.5).or(arm.and(skin.greaterThan(0.45))), iTint.xyz, select(kind.greaterThan(4.5), top, select(kind.greaterThan(3.5), iLegs.xyz, flesh))).toVar();
    If(arm, () => { base.assign(mix(base, flesh, ss(0.40, 0.30, P.y))); });
    const low = mix(0.42, 1.0, smoothstep(-0.1, 0.62, P.y)).toVar();                                           // down among the seats it is darker
    vCol.assign(hazeAt(base.mul(light(wp, wn, seatDay(iLegs.w).mul(low), seatNight(iLegs.w).mul(low))).mul(mix(0.75, 1.0, low)), wp));
    return clip(wp);
  });
  const vCol = varying(vec3(0), 'vFan'); void out;
  return paint3('crowd', all(), vec4(vCol, 1));
}
function flagMaterial(U) {
  const light = crowdLight(U), seed = iTint.w, w = uv().x, vL = varying(vec3(0), 'vFlagL'), vW = varying(vec3(0), 'vFlagW'), vA = varying(iTint.xyz, 'vFlagA'), vB = varying(iLegs.xyz, 'vFlagB');
  const vertex = Fn(() => {
    const p = attribute('position', 'vec3').toVar(), t = U.uTime.mul(seed.mul(2).add(3.2)).add(seed.mul(50)).toVar(), sw = sin(U.uTime.mul(U.uCheer.mul(1.6).add(1)).add(seed.mul(40))).mul(U.uCheer.mul(0.55).add(0.25));
    p.z.addAssign(sin(w.mul(7).sub(t)).mul(0.13).mul(w).add(sin(w.mul(13).sub(t.mul(1.7))).mul(0.04).mul(w))); p.y.subAssign(w.mul(w).mul(0.16)); p.xy.assign(turn(p.xy, sw.negate())); p.y.addAssign(U.uCheer.mul(0.5)); p.mulAssign(iLegs.w); p.xz.assign(turn(p.xz, iAt.w));
    const wp = world(p.add(iAt.xyz)).toVar(), n0 = vec3(cos(w.mul(7).sub(t)).mul(-0.8), 0, 1).toVar(); n0.xz.assign(turn(n0.xz, iAt.w)); const n = normalize(worldDir(n0)).toVar(); n.assign(select(dot(n, wp.sub(cameraPosition)).greaterThan(0), n.negate(), n));
    vL.assign(light(wp, n, float(1))); vW.assign(wp); return clip(wp);
  });
  return paint3('flags', vertex(), Fn(() => {
    const q = uv(), mid = abs(q.y.sub(0.5)).lessThan(0.16), c = select(q.x.lessThan(0.02), vec3(0.5), select(mid, vB, vA)).toVar();
    If(length(q.sub(0.5).mul(vec2(1.6, 1))).lessThan(0.20), () => { c.assign(select(mid, vA, vB)); }); return vec4(hazeAt(c.mul(vL), vW), 1);
  })());
}

// ---- the people close to the camera: real bodies (see tools/cook/cook_fan.js), five poses blended in the vertex shader -
// sitting, clapping with the hands apart and together, on their feet with the arms high and lower.
let fanData;
function fanGeometry() {
  if (fanData !== undefined) return fanData;
  fanData = null;
  try {
    const J = asset.json('asset-fan'); if (!J) return null;
    const raw = (t) => { const b = atob(t), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return u; }, i16 = (t) => new Int16Array(raw(t).buffer);
    // All that is known of a point lies side by side: where it is in each of the five poses (a unit is 1/8000 m), which way it faces sitting
    // and standing, what it is, and where on the face. One buffer, because WebGPU will take no more than eight for a draw
    const P = J.pos.map(i16), N = J.nor.map(i16), F = J.face ? raw(J.face) : new Uint8Array(J.n * 3), W = 32, D = new Int16Array(J.n * W), g = {}, near = (a, i) => a.subarray(i * 3, i * 3 + 3);
    for (let i = 0; i < J.n; i++) { for (let q = 0; q < 5; q++) D.set(near(P[q], i), i * W + q * 4); D[i * W + 3] = J.kind[i] * 1000; D.set(near(N[0], i), i * W + 20); D.set(near(N[1], i), i * W + 24); for (let c = 0; c < 3; c++) D[i * W + 28 + c] = Math.round(F[i * 3 + c] / 255 * 32767); }
    const ib = new THREE.InterleavedBuffer(D, W), at = {}; ['position', 'a1', 'a2', 'a3', 'a4', 'normal', 'nUp', 'aFace'].forEach((k, q) => { at[k] = new THREE.InterleavedBufferAttribute(ib, 4, q * 4, true); });
    g.index = new THREE.BufferAttribute(new Uint16Array(raw(J.index).buffer), 1); g.far = J.far ? new THREE.BufferAttribute(new Uint16Array(raw(J.far).buffer), 1) : g.index; g.tiny = J.tiny ? new THREE.BufferAttribute(new Uint16Array(raw(J.tiny).buffer), 1) : g.far; g.at = at;      // (far and tiny: the same points, with fewer of the triangles)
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
  ['ya', 'ma', 'ys', 'ms', 'yc', 'yd', 'mc', 'oc'].forEach((k, i) => { if (!asset.has('asset-tx-face_' + k)) return; const im = new Image(); im.onload = () => { g.drawImage(im, (i % 4) * 256, Math.floor(i / 4) * 384, 256, 384); t.needsUpdate = true; }; asset.image('asset-tx-face_' + k).then((u) => { if (u) im.src = u; }); });
  return t;
}
function fanMaterial(U, face) {
  const uF0 = uniform(face[0]), uF3 = uniform(face[3]), uFaces = uniformTexture(faces()), uEye = uniform(new THREE.Vector2(...(fanData ? fanData.eye : [0.75, 0.42]))), M = 32767 / 8000;
  const a0 = attribute('position', 'vec4'), where = (k) => attribute(k, 'vec4').xyz.mul(M), seed = iTint.w, K = a0.w.mul(32.767);
  const v = (n, x) => varying(x, n), vN = v('vN', vec3(0)), vW = v('vWp', vec3(0)), vP = v('vP', a0.xyz.mul(M)), vF = v('vF', attribute('aFace', 'vec4').xyz), vK = v('vK', K), vTint = v('vTint', iTint.xyz), vLegs = v('vLegs', iLegs.xyz), vS = v('vS', vec4(0)), vSun = v('vSun', float(1)), vDeep = v('vDeep', seatDay(iLegs.w)), vLamp = v('vLamp', seatNight(iLegs.w));
  const vertex = Fn(() => {
    const T = U.uTime, k = K, s2 = fract(seed.mul(91.7)).toVar(), s3 = fract(seed.mul(47.3)).toVar(), head = fract(seed.mul(23.7)).toVar(), p0 = a0.xyz.mul(M);
    const up = smoothstep(seed.mul(0.82), seed.mul(0.82).add(0.16), U.uCheer).toVar(), beat = T.mul(s2.mul(3).add(4.6)).add(seed.mul(40)).toVar();
    // clapping: a few always, most of them when something has happened
    const clap = smoothstep(s3.mul(0.55), s3.mul(0.55).add(0.05), U.uCheer.mul(1.1)).mul(up.oneMinus()), hit = pow(sin(beat.mul(2.6)).mul(0.5).add(0.5), 1.5), sit = mix(p0, mix(where('a1'), where('a2'), hit), clap);
    const pump = sin(beat.mul(1.35).add(s2.mul(6))).mul(0.5).add(0.5), low = step(0.62, s3).toVar(), stand = mix(where('a4'), where('a3'), mix(pump, pump.mul(0.25), low));
    const rise = up.mul(up).mul(up.mul(-2).add(3)).toVar(), p = mix(sit, stand, rise).toVar(), n = normalize(mix(attribute('normal', 'vec4').xyz, attribute('nUp', 'vec4').xyz, rise).add(vec3(1e-4, 2e-4, 1e-4))).toVar();
    p.y.addAssign(rise.mul(0.07).mul(abs(sin(beat))).mul(low.oneMinus()));
    // looking about, and shifting in the seat
    const nk = mix(vec3(0, uF0.y, uF0.z.sub(0.10)), vec3(0, uF3.y, uF3.z.sub(0.10)), rise).toVar(), onHead = p0.y.greaterThan(1.02).and(abs(p0.x).lessThan(0.30)).and(between(k, 4.5, 8.5).or(between(k, 0.5, 1.5)));
    If(onHead, () => { const t = sin(T.mul(0.31).add(seed.mul(60))).mul(-0.55).mul(rise.mul(-0.6).add(1)).toVar(); p.xz.assign(turn(p.xz.sub(nk.xz), t).add(nk.xz)); n.xz.assign(turn(n.xz, t)); });
    p.x.addAssign(sin(T.mul(s2.mul(0.5).add(0.35)).add(seed.mul(17))).mul(0.022).mul(max(p.y.sub(0.45), 0)));
    // one head of hair, cap or scarf each: the rest are folded away
    const pick = select(head.lessThan(0.50), 5, select(head.lessThan(0.70), 6, select(head.lessThan(0.87), 7, 8))); If(between(k, 4.5, 8.5).and(abs(k.sub(pick)).greaterThan(0.5)), () => { p.assign(nk); });
    const girl = step(0.70, head); p.x.mulAssign(fract(seed.mul(287)).mul(0.26).add(0.90).mul(mix(1.0, 0.90, girl.mul(step(p.y, nk.y.sub(0.12)))))); p.mulAssign(fract(seed.mul(613)).mul(0.13).add(0.93));
    p.xz.assign(turn(p.xz, iAt.w)); n.xz.assign(turn(n.xz, iAt.w)); const wp = world(p.add(iAt.xyz).sub(vec3(0, 0.44, 0))).toVar();
    vW.assign(wp); vN.assign(worldDir(n)); vS.assign(vec4(seed, s2, s3, head)); vSun.assign(stadiumLight(wp)); return clip(wp);
  });
  const blob = (p, r) => smoothstep(0.7, 1.15, length(p.div(r))).oneMinus();
  const fragment = Fn(() => {
    const k = floor(vK.add(0.5)).toVar(), skin = fract(vS.x.mul(7.31)).toVar(), girl = step(0.70, vS.w), scarf = step(0.87, vS.w), is = (a) => k.equal(a);
    const flesh = select(skin.lessThan(0.3), vec3(0.50, 0.30, 0.19), select(skin.lessThan(0.62), vec3(0.34, 0.185, 0.105), select(skin.lessThan(0.86), vec3(0.17, 0.085, 0.045), vec3(0.62, 0.41, 0.30)))).toVar(), c = vTint.toVar();
    const hairC = select(vS.y.lessThan(0.72), vec3(0.017, 0.013, 0.011), select(vS.y.lessThan(0.88), vec3(0.07, 0.04, 0.02), vec3(0.27, 0.25, 0.23))).toVar();
    If(is(1).or(k.greaterThan(9.5)).or(is(3)), () => {
      c.assign(flesh); If(is(3), () => { c.assign(mix(flesh, vTint, max(scarf, step(0.72, vS.z)))); });
      If(is(1).and(vF.z.greaterThan(0.01)), () => {
        const dk = step(0.62, skin).mul(step(skin, 0.86)), cell = select(dk.greaterThan(0.5), floor(vS.y.mul(1.99)), floor(vS.y.mul(5.99)).add(2)).toVar();
        const ph = uFaces.sample(vec2(mod(cell, 4), floor(cell.div(4))).add(clamp(vF.xy, 0.004, 0.996)).mul(vec2(0.25, 0.5))).level(0).rgb.mul(2); c.assign(mix(c, flesh.mul(min(ph, vec3(1.8))), vF.z));
        const f = vec2(abs(vF.y.sub(0.5)).sub(abs(uEye.y.sub(0.5))).mul(0.48), uEye.x.sub(vF.x).mul(0.256)).toVar();                     // metres out from the eye, and up
        const eye = blob(f, vec2(0.0145, 0.0058)).toVar(), iris = blob(f, vec2(0.0062, 0.0066)), brow = blob(f.sub(vec2(0.002, f.x.mul(f.x).mul(-9).add(0.0205))), vec2(0.0225, 0.0042)), lid = blob(f.sub(vec2(0, 0.0052)), vec2(0.0165, 0.0026));
        const beard = girl.oneMinus().mul(step(vS.z, 0.42)).mul(ss(-0.052, -0.066, f.y)).mul(smoothstep(-0.14, -0.11, f.y)); c.assign(mix(c, hairC.mul(1.6), beard.mul(0.62).mul(vF.z)));
        c.assign(mix(c, vec3(0.40), eye.mul(vF.z))); c.assign(mix(c, vec3(0.03, 0.02, 0.015), iris.mul(eye).mul(vF.z))); c.assign(mix(c, c.mul(0.25), lid.mul(0.8).mul(vF.z))); c.assign(mix(c, hairC.mul(1.3), brow.mul(vF.z).mul(0.85)));
      });
    }).ElseIf(is(4), () => { c.assign(vLegs); })
      .ElseIf(is(9), () => { c.assign(select(vS.z.lessThan(0.5), vec3(0.55), vec3(0.03))); })
      .ElseIf(is(5).or(is(7)), () => { c.assign(hairC); })
      .ElseIf(is(6), () => { c.assign(select(vS.y.lessThan(0.6), vTint.mul(0.85), select(vS.y.lessThan(0.8), vec3(0.6), vec3(0.03)))); })
      .ElseIf(is(8), () => { c.assign(select(vS.y.lessThan(0.35), vec3(0.03), select(vS.y.lessThan(0.70), mix(vTint, vec3(dot(vTint, vec3(0.33))), 0.55).mul(0.75).add(0.02), vec3(0.50, 0.46, 0.40)))); })
      .Else(() => { const y = vP.y; c.mulAssign(smoothstep(-0.8, 0.9, sin(y.mul(41).add(vP.x.mul(23)).add(vS.x.mul(50))).mul(sin(vP.x.mul(34).sub(y.mul(9))))).mul(0.20).add(0.84));
        If(vS.y.lessThan(0.16), () => { c.assign(mix(c, vec3(0.62), step(0.5, fract(y.mul(13))).mul(0.85))); }).ElseIf(vS.y.lessThan(0.30), () => { c.assign(mix(c, c.mul(0.35), step(y, 0.80))); })
          .ElseIf(vS.y.lessThan(0.44), () => { c.assign(mix(c, vec3(0.66), blob(vec2(vP.x, y.sub(0.86)), vec2(0.10, 0.035)).mul(step(0.02, vP.z)))); }).ElseIf(vS.y.lessThan(0.52), () => { c.assign(mix(c, vec3(0.03), step(abs(vP.x), 0.012))); }); });
    const n = normalize(vN.add(vec3(1e-4, 2e-4, 1e-4))).toVar(); n.assign(select(dot(n, cameraPosition.sub(vW)).lessThan(0), n.negate(), n));
    const up1 = mix(0.50, 1.0, smoothstep(0.30, 0.95, vP.y)), low = up1.mul(vDeep).toVar();
    return vec4(hazeAt(c.mul(U.uSunC.mul(vSun).mul(max(dot(n, sunAt.xyz).mul(0.92).add(0.08), 0)).add(U.uSkyC.mul(n.y.mul(0.34).add(0.66)).mul(low)).add(U.uSunC.mul(0.05).mul(low)).add(U.uLamps.mul(n.y.mul(0.35).add(0.65)).mul(vLamp).mul(up1))), vW), 1);
  });
  return paint3('spectators', vertex(), fragment());
}

// Cards held up: the number when it goes for one, HOWZAT for a wicket, and a few people with something to say all afternoon.
const CARDS = ['4', '6', 'HOWZAT!', 'HELLO MUM', 'CATCH IT!', 'LOVE CRICKET'];
function cardMaterial(U) {
  const cv = document.createElement('canvas'); cv.width = 768; cv.height = 384; const g = cv.getContext('2d'), INK = ['#c2272d', '#14408c', '#111111', '#14408c', '#c2272d', '#0b6b3a'], BG = ['#ffffff', '#ffe14a', '#ffffff', '#fdfdfb', '#ffe14a', '#ffffff'];
  const paint = () => { CARDS.forEach((w, i) => { const x = (i % 3) * 256, y = Math.floor(i / 3) * 192; g.fillStyle = BG[i]; g.fillRect(x, y, 256, 192); g.strokeStyle = INK[i]; g.lineWidth = 8; g.strokeRect(x + 8, y + 8, 240, 176); g.fillStyle = INK[i]; g.textAlign = 'center'; g.textBaseline = 'middle'; const ws = w.split(' '), big = w.length === 1; g.font = '900 ' + (big ? 178 : ws.length > 1 ? 74 : 66) + 'px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; ws.forEach((t, k) => g.fillText(t, x + 128, y + 100 + (k - (ws.length - 1) / 2) * 76)); }); tx.needsUpdate = true; };
  const tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 4; paint(); if (document.fonts && document.fonts.ready) document.fonts.ready.then(paint);
  const map = uniformTexture(tx), light = crowdLight(U), seed = iTint.w, cell = iLegs.w, vL = varying(vec3(0), 'vCardL'), vW = varying(vec3(0), 'vCardW'), vQ = varying(vec2(mod(cell, 3), floor(cell.div(3)).oneMinus()).add(uv()).mul(vec2(1 / 3, 0.5)), 'vCardQ');
  const vertex = Fn(() => {
    const all = step(2.5, cell), show = select(all.greaterThan(0.5), smoothstep(0.55, 0.75, sin(U.uTime.mul(0.23).add(seed.mul(60)))), step(abs(cell.sub(U.uCard.x)), 0.5).mul(smoothstep(seed.mul(0.5), seed.mul(0.5).add(0.2), U.uCard.y))).toVar();
    const p = attribute('position', 'vec3').mul(vec3(show, show, 1)).toVar(); p.z.addAssign(0.42); p.y.addAssign(show.mul(0.55).add(1.25).add(sin(U.uTime.mul(5).add(seed.mul(30))).mul(0.04).mul(all.oneMinus()))); p.xy.assign(turn(p.xy, sin(U.uTime.mul(2.2).add(seed.mul(20))).mul(0.10)));
    p.mulAssign(iTint.x); p.xz.assign(turn(p.xz, iAt.w)); const n = vec3(0, 0.15, 1).toVar(); n.xz.assign(turn(n.xz, iAt.w)); const wp = world(p.add(iAt.xyz)).toVar(); vW.assign(wp); vL.assign(light(wp, normalize(worldDir(n)), float(1))); return clip(wp);
  });
  return paint3('cards', vertex(), Fn(() => { const c = select(frontFacing, map.sample(vQ).rgb, vec3(0.6)); return vec4(hazeAt(c.mul(0.85).mul(vL), vW), 1); })());
}

// tiers: [{ d0, y0, d1, y1, rows, detail }] measured out from the boundary ellipse (A, B).
function create(scene, A, B, tiers) {
  const U = { uTime: uniform(0), uCheer: uniform(0), uCard: uniform(new THREE.Vector2(-1, 0)), uSunC: uniform(new THREE.Color(1, 1, 1)), uSkyC: uniform(new THREE.Color(0.3, 0.35, 0.4)), uLamps: uniform(new THREE.Color(0, 0, 0)) };
  const mat = material(U), fmat = flagMaterial(U); let nmat = null, cmat = null, cards = null, cardT = 0;
  let group = null, level = 'off', cheer = 0, want = 0, hold = 0, time = 0, plan = null, shade = null, extra = null, teamA = '#1f6b3a', teamB = '#e0b43c', trimA = '#f0efe8', trimB = '#1f5a34';
  const meshes = [], wides = []; let flags = null;
  const SECTORS = 20, SPAN = 4;                                  // (a tier in twenty blocks; four neighbours can also be drawn as one, when the picture takes in a whole side of the ground)

  const KEPT = ['iAt', 'iTint', 'iLegs'], many = (n, of, from) => new THREE.InstancedBufferAttribute(of ? of.subarray(from * 4, (from + n) * 4) : new Float32Array(n * 4), 4), shapes = {}, figures = (d) => shapes[d] || (shapes[d] = figure(d));
  // a shape, worn by n people
  const dressed = (shape, index, own, n, round) => { const g = new THREE.InstancedBufferGeometry(); for (const k in shape) g.setAttribute(k, shape[k]); for (const k in own) g.setAttribute(k, own[k]); if (index) g.setIndex(index); g.instanceCount = n; g.boundingSphere = round || new THREE.Sphere(new THREE.Vector3(), 1e4); return g; };
  function build(lv) {
    dispose();
    level = lv; seatBench();
    if (lv === 'off') return;
    group = new THREE.Group();
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const flagAt = [], cardAt = [];
    tiers.forEach((tier, ti) => {
      const pitch = lv === 'light' ? 1.1 : 0.58, buckets = [];
      for (let i = 0; i < SECTORS; i++) buckets.push([]);
      for (let r = 0; r < tier.rows; r++) {
        const t = (r + 0.36) / tier.rows, d = tier.d0 + (tier.d1 - tier.d0) * t, y = tier.y0 + (tier.y1 - tier.y0) * (r / tier.rows) + 0.12, a = A + d, b = B + d;
        const deep = ti === 0 ? 1 - 0.62 * Math.pow(Math.max(0, (r / tier.rows - 0.45) / 0.55), 1.3) : 0.92 - 0.52 * Math.pow(r / tier.rows, 1.2), here = (th) => { const q = shade && shade(ti, r, th); return q ? seatLight(q[0], q[1]) : seatLight(deep, 0); };
        let th = rnd() * 0.01;
        while (th < Math.PI * 2) {
          const sp = Math.hypot(a * Math.sin(th), b * Math.cos(th)), x = a * Math.cos(th), z = b * Math.sin(th);
          // fuller in the good seats, thinner at the back of the top tier, with the odd gap where a party has gone for a drink
          const full = 0.95 - (ti ? 0.22 * r / tier.rows : 0) - 0.30 * Math.max(0, Math.sin(th * 23 + r * 0.7) * Math.sin(th * 9 - r) - 0.55);
          if (rnd() < full && (!plan || plan(th, ti, r, x, z, y))) { buckets[Math.min(SECTORS - 1, Math.floor(th / (Math.PI * 2) * SECTORS))].push(x, y, z, rnd(), here(th)); if (rnd() < 0.0042) flagAt.push([x, y, z, rnd()]); else if (rnd() < (ti ? 0.016 : 0.042)) cardAt.push([x, y, z, rnd()]); }
          th += pitch * (0.93 + rnd() * 0.14) / sp;
        }
      }
      let side = null;
      buckets.forEach((list, bi) => {
        const n = list.length / 5;
        if (bi % SPAN === 0) { const all = buckets.slice(bi, bi + SPAN).reduce((a, l) => a + l.length / 5, 0); side = { n: all, k: 0, own: { iAt: many(all), iTint: many(all), iLegs: many(all) }, parts: [] }; }
        if (!n) return;
        const own = {}; for (const k of KEPT) own[k] = many(n, side.own[k].array, side.k); side.k += n; const at = own.iAt.array;          // (the same numbers, seen twice)
        for (let i = 0; i < n; i++) { const [x, y, z, sd, deep] = list.slice(i * 5, i * 5 + 5); at.set([x, y, z, Math.atan2(-x, -z) + (rnd() - 0.5) * 0.35], i * 4); own.iTint.array[i * 4 + 3] = sd; own.iLegs.array[i * 4 + 3] = deep; }
        // two simple bodies share what is known about the people: one for the lower stand nearby, one for the distance
        const box3 = new THREE.Box3(), pv3 = new THREE.Vector3(); for (let i = 0; i < n; i++) box3.expandByPoint(pv3.fromArray(at, i * 4)); const round = box3.getBoundingSphere(new THREE.Sphere()); round.radius += 1.5;       // room for arms in the air
        const bodies = [figures(false)].concat(ti === 0 && lv === 'full' ? [figures(true)] : []).map((f) => dressed({ position: f.pos, normal: f.nor }, null, own, n, round)), mesh = new THREE.Mesh(bodies[0], mat);
        Object.assign(mesh.userData, { own, bodies, count: n }); mesh.matrixAutoUpdate = false; group.add(mesh); meshes.push(mesh);
        if (ti === 0) { mesh.userData.near = true; const pt = mesh.userData.pts = []; for (let i = 0; i < n; i += 23) if (list[i * 5 + 1] > tier.y0 + 2.2) pt.push(new THREE.Vector3(list[i * 5], list[i * 5 + 1] + 0.6, list[i * 5 + 2])); }
        side.parts.push(mesh); if (side.k === side.n && side.parts.length > 2) { const f = figures(false), b3 = new THREE.Box3(), w = new THREE.Mesh(dressed({ position: f.pos, normal: f.nor }, null, side.own, side.n), mat); for (let i = 0; i < side.n; i++) b3.expandByPoint(pv3.fromArray(side.own.iAt.array, i * 4)); b3.getBoundingSphere(w.geometry.boundingSphere).radius += 1.5; w.userData = { own: side.own, parts: side.parts }; w.matrixAutoUpdate = false; w.visible = false; group.add(w); wides.push(w); }
      });
    });
    if (extra && extra.length) {
      const n = extra.length, own = { iAt: many(n), iTint: many(n), iLegs: many(n) }, box3 = new THREE.Box3(), at = own.iAt.array; extra.forEach((p, i) => { at.set([p[0], p[1] + 0.45, p[2], p[3] + (rnd() - 0.5) * 0.4], i * 4); box3.expandByPoint(new THREE.Vector3(p[0], p[1] + 0.9, p[2])); own.iTint.array[i * 4 + 3] = rnd(); own.iLegs.array[i * 4 + 3] = seatLight(p[4], p[5]); });
      const round = box3.getBoundingSphere(new THREE.Sphere()); round.radius += 1.5; const bodies = [figures(false)].concat(lv === 'full' ? [figures(true)] : []).map((f) => dressed({ position: f.pos, normal: f.nor }, null, own, n, round)), mesh = new THREE.Mesh(bodies[0], mat);
      Object.assign(mesh.userData, { own, bodies, count: n, near: true, pts: extra.filter((p, i) => i % 9 === 0).map((p) => new THREE.Vector3(p[0], p[1] + 1, p[2])) }); mesh.matrixAutoUpdate = false; group.add(mesh); meshes.push(mesh);
    }
    if (flagAt.length) {
      const fg = new THREE.PlaneGeometry(1.5, 0.95, 10, 1), n = flagAt.length, own = { iAt: many(n), iTint: many(n), iLegs: many(n) }; fg.translate(0.75, 1.75, 0.1);
      flagAt.forEach((f, i) => { own.iAt.array.set([f[0], f[1], f[2], Math.atan2(-f[0], -f[2]) + (f[3] - 0.5)], i * 4); own.iTint.array[i * 4 + 3] = f[3]; own.iLegs.array[i * 4 + 3] = 0.75 + f[3] * 0.6; });
      flags = new THREE.Mesh(dressed({ position: fg.attributes.position, uv: fg.attributes.uv }, fg.index, own, n), fmat); flags.userData = { own, count: n }; flags.frustumCulled = false; group.add(flags);
    }
    if (cardAt.length) {
      cmat = cmat || cardMaterial(U); const cg = new THREE.PlaneGeometry(0.62, 0.46), n = cardAt.length, own = { iAt: many(n), iTint: many(n), iLegs: many(n) };
      cardAt.forEach((f, i) => { const say = (f[3] * 97) % 1 < 0.10; own.iAt.array.set([f[0], f[1] - 0.44, f[2], Math.atan2(-f[0], -f[2]) + (f[3] - 0.5) * 0.5], i * 4); own.iTint.array.set([say ? 1.7 : 1.15, 0, 0, f[3]], i * 4); own.iLegs.array[i * 4 + 3] = say ? 3 + Math.floor(((f[3] * 389) % 1) * 3) : Math.floor(((f[3] * 211) % 1) * 3); });
      cards = new THREE.Mesh(dressed({ position: cg.attributes.position, uv: cg.attributes.uv }, cg.index, own, n), cmat); cards.frustumCulled = false; group.add(cards);
    }
    scene.add(group);
    paint();
  }

  // shirts: everyday clothes, with each side's supporters sitting together more often than not
  function paint() {
    const c = new THREE.Color(), pal = SHIRTS.map((s) => new THREE.Color(s)), leg = TROUSERS.map((s) => new THREE.Color(s)), ca = new THREE.Color(teamA), cb = new THREE.Color(teamB);
    for (const mesh of meshes) {
      const { iAt: A3, iTint: T3, iLegs: L3 } = mesh.userData.own;
      for (let i = 0; i < mesh.userData.count; i++) {
        const s = T3.array[i * 4 + 3], k = (s * 977.0) % 1, h = (s * 331.0) % 1, th = Math.atan2(A3.array[i * 4 + 2], A3.array[i * 4]);
        const block = 0.5 + 0.5 * Math.sin(th * 3 + 1) * Math.cos(th * 5), fan = 0.10 + 0.34 * block, away = 0.06 + 0.22 * (1 - block);
        if (h < fan) c.copy(ca); else if (h < fan + away) c.copy(cb); else c.copy(pal[Math.floor(k * pal.length) % pal.length]);
        const v = 0.50 + 0.42 * ((s * 71.0) % 1), g = (c.r * 0.3 + c.g * 0.6 + c.b * 0.1), fade = 0.10 + 0.25 * ((s * 157.0) % 1); c.lerp(new THREE.Color(g, g, g), fade);           /* cloth that has been washed: no two reds alike */ T3.array.set([c.r * v, c.g * v, c.b * v], i * 4);
        const l = leg[Math.floor(((s * 193.0) % 1) * leg.length) % leg.length]; L3.array.set([l.r, l.g, l.b], i * 4);
      }
      T3.needsUpdate = L3.needsUpdate = true;
    }
    for (const w of wides) w.userData.own.iTint.needsUpdate = w.userData.own.iLegs.needsUpdate = true;
    if (flags) { const { iTint: T3, iLegs: L3 } = flags.userData.own, t1 = new THREE.Color(trimA), t2 = new THREE.Color(trimB); for (let i = 0; i < flags.userData.count; i++) { const home = (T3.array[i * 4 + 3] * 53) % 1 < 0.6, x = home ? ca : cb, y = home ? t1 : t2; T3.array.set([x.r, x.g, x.b], i * 4); L3.array.set([y.r, y.g, y.b], i * 4); } T3.needsUpdate = L3.needsUpdate = true; }
  }
  // Sectors of the lower stand that fill enough of the picture get real people in place of the simple ones: a handful at a
  // time, made the first time they are looked at. `tall` is the height of the picture in pixels; `soft` that the stands are out of focus.
  const box = new THREE.Sphere(), fr = new THREE.Frustum(), pv = new THREE.Matrix4(); let near = [];
  const vp = new THREE.Vector3(), STEPS = [62, 150], closer = (f, px) => { const u = f.userData; let l = 0; for (const s of STEPS) if (px > s * (u.level > l ? 0.92 : 1)) l++; u.level = l; return u.kinds[l]; };                 // px: how many points a metre of him takes up
  const inView = (m) => { let n = 0; for (const p of m.userData.pts) { vp.copy(p).applyMatrix4(m.matrixWorld).applyMatrix4(pv); if (vp.z < 1 && Math.abs(vp.x) < 1.02 && Math.abs(vp.y) < 1.02 && ++n > 1) return true; } return false; };
  function look(cam, tall, soft, fine) {
    const F = level === 'full' && fine ? fanGeometry() : null; const pick = [];
    pv.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); fr.setFromProjectionMatrix(pv, cam.coordinateSystem); const k = tall * 1.05 / (2 * Math.tan(cam.fov * Math.PI / 360));
    for (const m of meshes) { if (!m.userData.near) continue; const u = m.userData; box.copy(u.bodies[0].boundingSphere).applyMatrix4(m.matrixWorld); const d = Math.max(4, box.center.distanceTo(cam.position) - box.radius * 0.35), px = k / d;
      // the plainest body once a man is only a few points tall
      if (u.bodies.length > 1) { u.fine = px > (u.fine ? 14.5 : 16); const g = u.bodies[u.fine ? 1 : 0]; if (m.geometry !== g) m.geometry = g; }
      if (F && (!soft || px > 55) && px > (u.on ? 24 : 28) * (fine > 1 ? 1 : 1.45) && fr.intersectsSphere(box) && inView(m)) pick.push([px, m]); }
    pick.sort((a, b) => b[0] - a[0]); pick.length = Math.min(pick.length, fine > 1 ? 4 : 2);
    let fresh = 0;                                   // (one new sector a frame, so that a pan along the stands stays smooth)
    for (const m of meshes) { const u = m.userData; if (!u.near) continue; const on = pick.some((p) => p[1] === m) && (!!u.fan || fresh++ < 1); if (on && !u.fan) u.fan = people(m, F); if (on !== !!u.on) { u.on = on; if (u.fan) u.fan.visible = on; } if (on) u.fan.geometry = closer(u.fan, pick.find((p) => p[1] === m)[0]); }
    near = pick.map((p) => p[1]);
    if (bench) { let best = 0; for (const p of benchAt) { vp.set(p[0], p[1] + 0.6, p[2]); const d = vp.distanceTo(cam.position); vp.applyMatrix4(pv); if (vp.z < 1 && Math.abs(vp.x) < 1.1 && Math.abs(vp.y) < 1.15) best = Math.max(best, k / Math.max(1, d)); } bench.visible = best > 0; if (best) bench.geometry = closer(bench, best); }
    // whole sides at a time, where at least three blocks of the four are in the picture and all four are drawn with the plainest body
    for (const m of meshes) m.visible = !m.userData.on;
    for (const w of wides) { const P = w.userData.parts; let n = 0, ok = true; for (const m of P) { const u = m.userData; if (u.on || u.fine) { ok = false; break; } if (fr.intersectsSphere(box.copy(u.bodies[0].boundingSphere).applyMatrix4(m.matrixWorld))) n++; } w.visible = ok && n > 2; if (w.visible) for (const m of P) m.visible = false; }
  }
  // the reserves in the dugouts, the photographers and the cameramen: always sitting, always there. [x, y, z, who, facing]
  let bench = null, benchAt = null;
  function setBench(list) { benchAt = list; seatBench(); }
  function seatBench() {
    if (bench) { bench.parent.remove(bench); for (const g of bench.userData.kinds) g.dispose(); bench = null; }
    const F = level !== 'off' && benchAt ? fanGeometry() : null; if (!F) return; if (!nmat) nmat = fanMaterial(U, F.face);
    const n = benchAt.length, own = { iAt: many(n), iTint: many(n), iLegs: many(n) }, c = new THREE.Color();
    benchAt.forEach((p, i) => { const side = p[3], j = (i * 0.618034) % 1; let sd = 1.31 + j * 0.6; if (side === 'a' || side === 'b') for (let q = 0; q < 60 && !((sd * 91.7) % 1 > 0.55 && (sd * 23.7) % 1 < 0.68); q++) sd += 0.0137; own.iAt.array.set([p[0], p[1] + 0.44, p[2], p[4] === undefined ? Math.atan2(-p[0], -p[2]) : p[4] + (side === 'a' || side === 'b' ? (j - 0.5) * 0.4 : 0)], i * 4); c.set(side === 'a' ? teamA : side === 'b' ? teamB : side === 'c' ? '#39414b' : j < 0.5 ? '#c9e04a' : '#e8e6df'); own.iTint.array.set([c.r * 0.9, c.g * 0.9, c.b * 0.9, sd], i * 4); if (side === 'p' || side === 'c') c.set('#23272d'); own.iLegs.array.set([c.r * 0.8, c.g * 0.8, c.b * 0.8, seatLight(0.95, 1.1)], i * 4); });
    const kinds = [F.g.tiny, F.g.far, F.g.index].map((ix) => dressed(F.g.at, ix, own, n));
    bench = new THREE.Mesh(kinds[0], nmat); bench.userData.kinds = kinds; bench.frustumCulled = false; (scene.parent || scene).add(bench);                 // (measured in the ground itself, not in the stretched stands)
  }
  // have the picture-making ready before it is wanted, so the first look at the stands does not stutter: one of each, for compileAsync
  function warm(scene) { const F = level === 'full' ? fanGeometry() : null, own = { iAt: many(1), iTint: many(1), iLegs: many(1) }; if (F) { nmat = nmat || fanMaterial(U, F.face); const m = new THREE.Mesh(dressed(F.g.at, F.g.index, own, 1), nmat); m.frustumCulled = false; scene.add(m); } }
  function people(m, F) {
    if (!nmat) nmat = fanMaterial(U, F.face);
    const u = m.userData, G = [F.g.tiny, F.g.far, F.g.index].map((ix) => dressed(F.g.at, ix, u.own, u.count, u.bodies[0].boundingSphere)), f = new THREE.Mesh(G[0], nmat); f.userData.kinds = G; f.matrixAutoUpdate = false; f.visible = false; group.add(f); f.updateMatrixWorld(true); return f;
  }
  function colors(a, b, ta, tb) { if (a) teamA = a; if (b) teamB = b; if (ta) trimA = ta; if (tb) trimB = tb; flags2(teamA, teamB, trimA, trimB); paint(); seatBench(); }
  // f: is this seat taken?  light(tier, row, angle): [by day, by night], or nothing for the usual.  more: people who sit elsewhere: [x, y, z, facing, by day, by night]
  function setPlan(f, light, more) { plan = f; shade = light || null; extra = more || null; if (group) build(level); }

  function dispose() {
    if (!group) return;
    scene.remove(group);
    for (const m of meshes) { for (const g of m.userData.bodies) g.dispose(); if (m.userData.fan) for (const g of m.userData.fan.userData.kinds) g.dispose(); }
    if (flags) { flags.geometry.dispose(); flags = null; }
    if (cards) { cards.geometry.dispose(); cards = null; }
    for (const w of wides) w.geometry.dispose();
    meshes.length = wides.length = 0; group = null;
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

  function setLight(k) { U.uSunC.value.copy(k.sun); U.uSkyC.value.copy(k.sky); if (k.lamps) U.uLamps.value.copy(k.lamps); else U.uLamps.value.setRGB(0, 0, 0); }
  return { get group() { return group; }, build, colors, react, update, look, warm, setBench, setLight, setPlan, get close() { return near.length; }, get mood() { return cheer; }, get level() { return level; }, get count() { let n = 0; for (const m of meshes) n += m.userData.count; return n; } };
}

export const Crowd = { create };
