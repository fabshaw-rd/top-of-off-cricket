// What can be seen over the low stands: the trees behind them, and beyond those half a horizon of real places, modelled and photographed in
// Blender (tools/far). The other half of the horizon is the same the other way round; the seams are where the stands are high.
import * as THREE from 'three';
import { Discard, Fn, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cross, dot, exp, float, floor, fract, length, log, max, mix, modelWorldMatrix, normalize, pow, sin, smoothstep, sqrt, step, uniform, uniformTexture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Lens, hazeAt } from './gfx.js';
import { asset } from '../ui/loader.js';
import { thin } from './kit.js';

const colour = (r, g, b) => uniform(new THREE.Color(r, g, b)), U = { sun: colour(1.5, 1.4, 1.2), sky: colour(0.3, 0.4, 0.55), day: colour(1, 1, 1), lamps: uniform(0), air: uniform(1), time: uniform(0) };
// how far up each picture goes (degrees), as tools/far/skyline.py has it
const LAT0 = -1.3, TOP = { city: 10.5, sea: 9.5, town: 9.5, coast: 9.5, mountain: 16.5 }, EYE = 9, R = 620, PI = Math.PI;
const id = (kind) => (kind === 'trees' ? 'asset-tx-trees' : 'asset-far-' + kind);
export const has = (kind) => asset.has(id(kind));

// the pictures: fetched when they are wanted; until then nothing is drawn
const kept = {};
function picture(kind, then) {
  if (kept[kind]) { if (kept[kind].ready) then(kept[kind]); else kept[kind].wait.push(then); return; }
  const t = kept[kind] = new THREE.Texture(); t.ready = false; t.wait = [then]; t.colorSpace = THREE.NoColorSpace; t.flipY = false; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 4;
  asset.image(id(kind)).then((u) => { if (!u) { delete kept[kind]; return; } const im = new Image(); im.onload = () => { t.image = thin(im); t.needsUpdate = true; t.ready = true; for (const f of t.wait.splice(0)) f(t); }; im.onerror = () => { delete kept[kind]; }; im.src = u; });
}

// ---- the horizon
const blank = () => { const t = new THREE.DataTexture(new Uint8Array([0, 0, 0, 0]), 1, 1); t.needsUpdate = true; return t; };
let hMat = null, hTex = null;
function horizonMaterial() {
  if (hMat) return hMat; hTex = uniformTexture(blank()); const m = hMat = new THREE.NodeMaterial(), at = uv(); Object.assign(m, { transparent: true, depthWrite: false, fog: false, side: THREE.BackSide, name: 'horizon' });
  m.fragmentNode = Fn(() => {
    // (the day is the upper half of the picture, the lights of the night and the air before it the lower; colours are kept as square roots)
    const y = clamp(at.y.oneMinus(), 0.012, 0.988).mul(0.5).toVar(), d = hTex.sample(vec2(at.x, y)).toVar(), n = hTex.sample(vec2(at.x, y.add(0.5))).toVar(), c = d.rgb.mul(d.rgb).add(vec3(0.016, 0.022, 0.012)).mul(U.day).add(n.rgb.mul(n.rgb).mul(U.lamps)).toVar();
    const f = exp(log(max(n.a.sub(0.3).div(0.7).oneMinus(), 0.004)).mul(U.air)).mul(0.94).oneMinus().toVar(), v = normalize(varying(modelWorldMatrix.mul(vec4(attribute('position', 'vec3'), 1)).xyz, 'vHor').sub(cameraPosition)), H = Lens.U.uHaze, H2 = Lens.U.uHaze2;
    c.assign(mix(c, mix(H.rgb, H2.rgb, pow(max(dot(v, Lens.U.uSunW.xyz), 0), 5).mul(H2.w)), clamp(f, 0, 0.94))); return vec4(c, d.a.mul(smoothstep(0.0, 0.02, at.y.oneMinus())));
  })();
  return m;
}
export function horizon(kind) {
  const N = 160, M = 8, top = TOP[kind], P = [], T = [], I = [];
  for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) { const a = PI / 2 + i / N * 2 * PI, l = (LAT0 + (top - LAT0) * j / M) * PI / 180; P.push(R * Math.cos(a), EYE + R * Math.tan(l), R * Math.sin(a)); T.push(i <= N / 2 ? i / N * 2 : 2 - i / N * 2, j / M); if (i < N && j < M) { const k = i * (M + 1) + j, q = k + M + 1; I.push(k, k + 1, q, k + 1, q + 1, q); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I);
  const m = new THREE.Mesh(g, horizonMaterial()); m.material.side = THREE.DoubleSide; m.renderOrder = -5; m.frustumCulled = false; m.matrixAutoUpdate = false; m.name = 'horizon'; picture(kind, (t) => { m.userData.pic = t; if (current === m) show(m); }); return m;
}
// (there is one material: the horizon that is on show has its picture in it)
let current = null;
export function show(m) { current = m; if (m && m.userData.pic && hTex) hTex.value = m.userData.pic; }

// ---- the trees. Each is a sheet that turns to face the camera; the picture says how much sky each leaf sees and which way it faces, and the light of
// the day is worked out here. SORT: where on the picture it is, how much of the picture's width is a tree's height, where the leaves begin, and their colour
const SORT = { plane: [0, 0, 1.059, 0.20, [0.095, 0.140, 0.034]], lime: [1, 0, 1.040, 0.16, [0.115, 0.158, 0.040]], gum: [0, 1, 1.027, 0.33, [0.120, 0.142, 0.066]], pine: [1, 1, 1.062, 0.56, [0.060, 0.096, 0.034]] };
let tMat = null, tTex = null;
function treeMaterial() {
  if (tMat) return tMat; tTex = uniformTexture(blank()); const m = tMat = new THREE.NodeMaterial(); Object.assign(m, { fog: false, side: THREE.DoubleSide, name: 'trees', alphaToCoverage: true });
  const c4 = attribute('aRoot', 'vec4'), q4 = attribute('aCard', 'vec4'), t4 = attribute('aHue', 'vec4'), vA = varying(vec2(0), 'vTreeUv'), vP = varying(vec3(0), 'vTreeP'), vR = varying(vec3(0), 'vTreeR'), vH = varying(vec4(0), 'vTreeH'), vK = varying(vec2(0), 'vTreeK');
  m.vertexNode = Fn(() => {
    const root = modelWorldMatrix.mul(vec4(c4.xyz, 1)).xyz.toVar(), to = cameraPosition.sub(root).toVar(), f = normalize(vec3(to.x, 0, to.z)).toVar(), r = vec3(f.z, 0, f.x.negate()).toVar(), cell = floor(q4.zw), flip = fract(q4.z).greaterThan(0.25).select(-1, 1).toVar(), sz = c4.w, y = q4.y;
    const sway = sin(U.time.mul(0.9).add(root.x.mul(0.31)).add(root.z.mul(0.17))).add(sin(U.time.mul(2.3).add(root.z.mul(0.4))).mul(0.4)).mul(y.mul(y)).mul(0.0045), wp = root.add(r.mul(q4.x.add(sway).mul(sz))).add(vec3(0, y.mul(sz), 0)).toVar();
    vA.assign(vec2(cell.x.add(q4.x.mul(flip).add(0.5).mul(0.994).add(0.003)), cell.y.add(y.oneMinus().mul(0.994).add(0.003))).mul(0.5)); vP.assign(wp); vR.assign(r.mul(flip)); vH.assign(t4); vK.assign(vec2(y, fract(root.x.mul(0.731).add(root.z.mul(0.417))))); return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp, 1));
  })();
  m.fragmentNode = Fn(() => {
    const t = tTex.sample(vA).toVar(); Discard(t.a.lessThan(0.30)); const n0 = t.gb.mul(2).sub(1).toVar(), r = normalize(vR), nz = sqrt(max(dot(n0, n0).oneMinus(), 0.04)), v = normalize(vP.sub(cameraPosition)).toVar(), f = normalize(vec3(v.x.negate(), 0, v.z.negate()));
    const n = normalize(r.mul(n0.x).add(vec3(0, n0.y, 0)).add(f.mul(nz))).toVar(), S = Lens.U.uSunW, ao = t.r, bark = smoothstep(vH.w, vH.w.sub(0.03), vK.x).toVar(), base = mix(vH.rgb, vec3(0.10, 0.082, 0.062), bark).toVar();
    const through = pow(max(dot(v, S.xyz), 0), 4).mul(ao).mul(0.55).mul(bark.oneMinus()), lit = max(dot(n, S.xyz).mul(0.80).add(0.20), 0).mul(ao.mul(0.85).add(0.15));
    const c = base.mul(U.sky.mul(n.y.mul(0.25).add(0.75)).mul(ao.mul(0.88).add(0.12))).add(base.mul(U.sun).mul(lit)).add(base.mul(vec3(1.25, 1.35, 0.5)).mul(U.sun).mul(through));
    return vec4(hazeAt(c, vP), smoothstep(0.30, 0.62, t.a));
  })();
  return m;
}
// places: [x, y, z, how tall, what sort, a number 0..1 of its own]
export function trees(places) {
  const n = places.length, A = new Float32Array(n * 16), C = new Float32Array(n * 16), H = new Float32Array(n * 16), I = [], P = new Float32Array(n * 12), b = new THREE.Box3(), v = new THREE.Vector3();
  places.forEach(([x, y, z, h, sort, k], i) => {
    const [cx, cy, m, lo, col] = SORT[sort], s = h * m, tone = 0.82 + 0.36 * k, warm = 0.90 + 0.22 * ((k * 7.3) % 1), flip = (k * 13.7) % 1 > 0.5 ? 0.5 : 0;
    [[-0.5, 0], [0.5, 0], [0.5, 1], [-0.5, 1]].forEach(([u, w], j) => { A.set([x, y, z, s], (i * 4 + j) * 4); C.set([u, w, cx + flip, cy], (i * 4 + j) * 4); H.set([col[0] * tone * warm, col[1] * tone, col[2] * tone, lo / m], (i * 4 + j) * 4); P.set([x, y + w * s, z], (i * 4 + j) * 3); });
    b.expandByPoint(v.set(x, y, z)); b.expandByPoint(v.set(x, y + s, z)); const q = i * 4; I.push(q, q + 1, q + 2, q, q + 2, q + 3);
  });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('aRoot', new THREE.BufferAttribute(A, 4)); g.setAttribute('aCard', new THREE.BufferAttribute(C, 4)); g.setAttribute('aHue', new THREE.BufferAttribute(H, 4)); g.setIndex(I); g.boundingSphere = b.getBoundingSphere(new THREE.Sphere()); g.boundingSphere.radius += 12;
  const m = new THREE.Mesh(g, treeMaterial()); m.matrixAutoUpdate = false; m.name = 'trees'; picture('trees', (t) => { tTex.value = t; }); return m;
}
// o: { sun, sky, day: colours; lamps: how bright the windows are; air: how thick it is }
export function light(o) { U.sun.value.copy(o.sun); U.sky.value.copy(o.sky); U.day.value.copy(o.day); U.lamps.value = o.lamps; U.air.value = o.air; }
export function tick(t) { U.time.value = t; }
