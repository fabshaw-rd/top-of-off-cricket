// Everything that stands about outside the rope: dugouts, boundary cameras and the crane, the drinks cart and the doctor's
// buggy, the roller, the mower and the covers, the photographers' gear, the frames of the sight screens; and the cup.
// The models are built by tools/props (assets/props.json) and arrive behind the start of the game.
import * as THREE from 'three';
import { Fn, If, abs, attribute, clamp as clampN, dot, float, floor, fract, fwidth, int, length, max, min, mix, normalGeometry, normalize, positionGeometry, positionLocal, property, select, smoothstep, step, uniform, uniformArray, varying, vec3, vec4 } from 'three/tsl';
import { ss } from './gfx.js';
import { SPONSORS, Stadium } from './stadium.js';
import { asset } from '../ui/loader.js';

const TAU = Math.PI * 2, clamp = (x, a, b) => Math.max(a, Math.min(b, x)), angd = (a, b) => Math.abs(((a - b + Math.PI) % TAU + TAU) % TAU - Math.PI);
const FONT = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';

// ---- paint. One shader for all of it: the colour comes from a list by number, and age, dust, mud and chipped edges are worked
// out from where on the thing a point is, so nothing looks fresh from the factory and there are no pictures to fetch.
const ph = Fn(([q]) => { const p = fract(q.mul(vec3(0.1031, 0.1030, 0.0973))).toVar(); p.addAssign(dot(p, p.yxz.add(33.33))); return fract(p.x.add(p.y).mul(p.z)); });
const pn = Fn(([p]) => { const i = floor(p).toVar(), f = fract(p).toVar(); f.assign(f.mul(f).mul(f.mul(-2).add(3))); const h = (x, y, z) => ph(i.add(vec3(x, y, z))), row = (y, z) => mix(h(0, y, z), h(1, y, z), f.x); return mix(mix(row(0, 0), row(1, 0), f.y), mix(row(0, 1), row(1, 1), f.y), f.z); });
const SHINE = uniform(1);                       // metal needs surroundings to reflect; on the fast setting there are none
// aP: which paint, how shut in the place is, whose colours the team paint takes (0 nobody's, 1 and 2 the two sides) and whether it stands in the mud
function paintMaterial(paints, shine) {
  const pal = [], c = new THREE.Color();
  for (const p of paints) { c.set(p[0]); pal.push(new THREE.Vector4(c.r, c.g, c.b, p[1]), new THREE.Vector4(p[2], p[3], p[4], p[5])); }
  const m = new THREE.MeshStandardNodeMaterial({ roughness: 1, metalness: 1 }), P = uniformArray(pal, 'vec4'), sides = [new THREE.Vector4(0.5, 0.5, 0.5, 0), new THREE.Vector4(0.5, 0.5, 0.5, 0)], uSide = uniformArray(sides, 'vec4'), uShine = shine || SHINE; m.name = 'prop';
  m.userData = { tint(i, hex) { c.set(hex); sides[i].set(c.r * 0.92, c.g * 0.92, c.b * 0.92, 0); } };
  const aP = attribute('aP', 'vec4').mul(255), k = int(aP.x.add(0.5)).mul(2), uMud = varying(aP.w, 'vMud'), own = P.element(k), theirs = P.element(k.add(1)).w.greaterThan(0.5).and(aP.z.greaterThan(0.5)), vPc = varying(select(theirs, vec4(uSide.element(int(max(aP.z.sub(0.5), 0))).xyz, own.w), own), 'vPaint'), vPs = varying(P.element(k.add(1)), 'vPaintS'), vAo = varying(aP.y.div(255), 'vPaintAo'), vO = positionGeometry, vOn = normalGeometry;
  const open = mix(0.62, 1.0, smoothstep(0.05, 0.6, vAo));
  const gRough = property('float', 'propRough'), gMetal = property('float', 'propMetal');
  m.colorNode = Fn(() => {
    const w = vPs.y, px = length(fwidth(vO)).toVar(), n1 = pn(vO.mul(3.1).add(7)).toVar(), n2 = mix(pn(vO.mul(12)), 0.5, smoothstep(0.03, 0.10, px)).toVar(), n3 = mix(pn(vO.mul(52)), 0.5, smoothstep(0.006, 0.022, px)).toVar();
    const b = vPc.rgb.mul(float(0.5).sub(n1).mul(w).mul(-0.26).add(1)).toVar(), r = vPc.a.toVar(), me = vPs.x.toVar();
    const dust = smoothstep(0.25, 1.0, vOn.y).mul(n2.mul(0.7).add(0.3)).mul(w).mul(0.26).mul(smoothstep(0.35, 0.9, vAo)).toVar(); b.assign(mix(b, vec3(0.34, 0.30, 0.23), dust)); r.assign(mix(r, 0.9, dust.mul(1.6)));
    const cave = vAo.oneMinus().mul(w).mul(smoothstep(0.25, 0.75, n2.mul(0.7).add(n3.mul(0.3)).add(0.12))); b.assign(mix(b, b.mul(0.32).add(vec3(0.010, 0.008, 0.005)), cave.mul(0.75)));
    const mud = uMud.mul(w).mul(ss(0.62, 0.03, vO.y)).mul(smoothstep(0.30, 0.95, n2.mul(0.42).add(n3.mul(0.40)).add(ss(0.45, 0.0, vO.y).mul(0.30)))).toVar(); b.assign(mix(b, vec3(0.105, 0.078, 0.042), mud.mul(0.70))); r.assign(mix(r, 0.95, mud.mul(0.8))); me.mulAssign(mud.mul(0.9).oneMinus());
    const bare = smoothstep(0.70, 0.78, n3.mul(0.5).add(n2.mul(0.5))).mul(w).mul(w).mul(0.8); b.assign(mix(b, vPs.x.greaterThan(0.5).select(vec3(0.16, 0.075, 0.032), b.mul(0.35).add(0.02)), bare.mul(0.6)));
    const rust = step(0.5, vPs.x).mul(w).mul(smoothstep(0.55, 0.95, n1.mul(0.45).add(n2.mul(0.25)).add(n3.mul(0.30)))).mul(0.6).toVar(); b.assign(mix(b, vec3(0.19, 0.085, 0.036), rust)); r.assign(mix(r, 0.85, rust)); me.mulAssign(rust.oneMinus());
    gRough.assign(clampN(r.add(n2.sub(0.5).mul(0.18).mul(min(w.add(0.2), 1))).add(n3.sub(0.5).mul(0.10).mul(w)), 0.06, 1)); gMetal.assign(me);
    return vec4(b.mul(open), 1);                              // (corners keep some of the sun out as well)
  })();
  m.aoNode = min(vAo.div(open), 1);
  m.roughnessNode = gRough; m.metalnessNode = gMetal.mul(uShine); m.emissiveNode = vPc.rgb.mul(vPs.z);
  return m;
}

// ---- signs: one sheet of lettering for the lot. [x, y, width, height] on a sheet 2048 x 1024
const CELL = { teamA: [0, 0, 2048, 74], teamB: [0, 76, 2048, 74], strip: [0, 152, 2048, 98], drink: [0, 252, 1000, 190], cross: [1004, 252, 190, 190], medical: [1200, 252, 640, 156], tv: [0, 446, 1000, 126], staff: [1004, 446, 900, 126], load: [0, 576, 400, 126], cover: [404, 576, 1000, 250], plaque: [0, 706, 400, 316], champ: [404, 830, 1000, 100], drink2: [404, 934, 480, 90], camno: [1410, 576, 300, 126] };
function signSheet() {
  const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 1024; const g = cv.getContext('2d'), tx = new THREE.CanvasTexture(cv); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8;
  const S = SPONSORS, T = { a: { name: 'HOME', shirt: '#1f6b3a', trim: '#f0efe8' }, b: { name: 'AWAY', shirt: '#e0b43c', trim: '#1f5a34' }, event: ['TOP OF OFF', 'CRICKET'] };
  const word = (t, x, y, w, h, col, wt, sp) => { let px = h; g.fillStyle = col; g.textAlign = 'center'; g.textBaseline = 'middle'; const s = sp ? t.split('').join('\u200a') : t; g.font = (wt || 900) + ' ' + px + 'px ' + FONT; const m = g.measureText(s).width; if (m > w) { px = Math.floor(px * w / m); g.font = (wt || 900) + ' ' + px + 'px ' + FONT; } g.fillText(s, x, y + px * 0.04); };
  const fill = (k, col) => { const c = CELL[k]; g.clearRect(...c); if (col) { g.fillStyle = col; g.fillRect(...c); } return { x: c[0] + c[2] / 2, y: c[1] + c[3] / 2, w: c[2], h: c[3], X: c[0], Y: c[1] }; };
  const ink = (hex) => { const c = new THREE.Color(hex); return c.r * 0.3 + c.g * 0.59 + c.b * 0.11 > 0.32 ? '#12161a' : '#ffffff'; };
  function paint() {
    for (const [k, t] of [['teamA', T.a], ['teamB', T.b]]) { const c = fill(k, t.shirt); g.fillStyle = t.trim; g.fillRect(c.X, c.Y + c.h - 7, c.w, 7); word(t.name.toUpperCase(), c.x, c.y - 3, 900, 58, ink(t.shirt)); for (const s of [-1, 1]) word(S[s < 0 ? 0 : 3], c.x + s * 780, c.y - 3, 400, 40, ink(t.shirt), 700); }
    { const c = fill('strip', '#f1eee4'); for (let i = 0; i < 6; i++) { const w = c.w / 6; g.fillStyle = ['#b3261e', '#1d4e89', '#10231c'][i % 3]; g.fillRect(c.X + i * w, c.Y, w - 6, c.h); word(S[(i * 2 + 1) % S.length], c.X + (i + 0.5) * w, c.y, w - 50, 60, '#f3efe2'); } }
    { const c = fill('drink'); word('ZAPPO COLA', c.x, c.y, c.w - 30, 180, '#ffffff'); }
    { const c = fill('drink2'); word('ZAPPO COLA', c.x, c.y, c.w - 16, 84, '#b01c18'); }
    { const c = fill('cross', '#0c8a4a'); g.fillStyle = '#ffffff'; const a = c.w * 0.14, b = c.w * 0.38; g.fillRect(c.x - a, c.y - b, a * 2, b * 2); g.fillRect(c.x - b, c.y - a, b * 2, a * 2); }
    { const c = fill('medical'); word('MEDICAL', c.x, c.y, c.w - 20, 150, '#0c7a42', 900, 1); }
    { const c = fill('tv'); word('TOP OF OFF TELEVISION', c.x, c.y, c.w - 30, 96, '#e9e6da', 800); }
    { const c = fill('camno'); word('CAMERA', c.x, c.y, c.w - 30, 90, '#e9c46a', 800); }
    { const c = fill('staff'); word('GROUND STAFF', c.x, c.y, c.w - 20, 118, '#e9e2c8', 800, 1); }
    { const c = fill('load'); word('1200 KG', c.x, c.y, c.w - 40, 110, '#e9e2c8', 800); }
    { const c = fill('cover'); g.globalAlpha = 0.82; word(S[8] || S[0], c.x, c.y, c.w - 20, 220, '#eef2f2', 900); g.globalAlpha = 1; }
    { const c = fill('plaque', '#14110f'); g.strokeStyle = '#d9b25a'; g.lineWidth = 6; g.strokeRect(c.X + 14, c.Y + 14, c.w - 28, c.h - 28); word(T.event[0].toUpperCase(), c.x, c.y - 46, c.w - 70, 84, '#e6c678'); word(T.event[1].toUpperCase(), c.x, c.y + 52, c.w - 70, 58, '#e6c678', 700); }
    { const c = fill('champ'); word('CHAMPIONS', c.x, c.y, c.w - 20, 84, '#2a2622', 800, 1); }
    tx.needsUpdate = true;
  }
  paint(); if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', paint);
  return { tx, teams(a, b) { if (a) T.a = a; if (b) T.b = b; paint(); }, event(l) { T.event = l; paint(); } };
}
// where the lettering goes on each thing: a flat piece { at, n: facing, up, w, h } or one wrapped round a cylinder { c, r, from, to, y0, y1 } / { along x }
const FRONT = [0, 0, 1], BACK = [0, 0, -1], UP = [0, 1, 0], both = (k, x, y, z, w, h) => [{ k, at: [x, y, z], n: FRONT, up: UP, w, h }, { k, at: [x, y, -z], n: BACK, up: UP, w, h }];
const slope = Math.hypot(0.12, 0.15), COWL = { at: [1.262, 0.768, 0], n: [0.12 / slope, 0.15 / slope, 0], up: [-0.15 / slope, 0.12 / slope, 0] };
const SIGNS = {
  roller: [...both('staff', -0.16, 0.685, 0.6275, 1.0, 0.14), { k: 'load', at: [-1.1525, 1.0, 0], n: [-1, 0, 0], up: UP, w: 0.5, h: 0.158 }],
  drinks: [...both('drink', -0.90, 0.60, 0.5445, 0.86, 0.163), Object.assign({ k: 'drink', w: 0.74, h: 0.141 }, COWL), { k: 'drink2', c: [-1.16, 0], r: 0.1955, from: -0.95, to: 0.95, y0: 0.862, y1: 0.98 }, { k: 'drink2', c: [-1.16, 0], r: 0.1955, from: Math.PI - 0.95, to: Math.PI + 0.95, y0: 0.862, y1: 0.98 }],
  medical: [...both('cross', -0.10, 0.545, 0.5125, 0.22, 0.22), ...both('cross', -1.08, 0.665, 0.4815, 0.15, 0.15), Object.assign({ k: 'medical', w: 0.62, h: 0.151 }, COWL)],
  camera: [{ k: 'tv', at: [0, 0.125, 0.6715], n: FRONT, up: UP, w: 1.15, h: 0.145 }, { k: 'camno', at: [0.8515, 0.125, -0.3], n: [1, 0, 0], up: UP, w: 0.36, h: 0.15 }, { k: 'camno', at: [-0.8515, 0.125, -0.3], n: [-1, 0, 0], up: UP, w: 0.36, h: 0.15 }],
  dugout: [{ k: 'team', at: [0, 2.80, 0.9315], n: FRONT, up: UP, w: 7.34, h: 0.265 }, { k: 'strip', at: [0, 0.36, 0.6765], n: FRONT, up: UP, w: 7.36, h: 0.352 }, { k: 'strip', at: [0, 1.62, -0.6215], n: FRONT, up: UP, w: 7.2, h: 0.344 }],
  covers: [-1.6, 1.6].map((x) => ({ k: 'cover', x, w: 1.36, cy: 0.46, r: 0.381, from: 0.30, to: 1.19 })),
  plinth: [[0, 0.2515, FRONT], [0, -0.2515, BACK], [0.2515, 0, [1, 0, 0]], [-0.2515, 0, [-1, 0, 0]]].map(([x, z, n]) => ({ k: 'plaque', at: [x, 0.58, z], n, up: UP, w: 0.36, h: 0.284 })),
  trophy: [{ k: 'champ', c: [0, 0], r: 0.1012, from: -1.15, to: 1.15, y0: 0.0385, y1: 0.0635 }],
};

const bytes = (b64, T) => { const u = asset.unbase(b64); return T ? new T(u.buffer) : u; };
function geometry(j) {
  const n = j.n, q = bytes(j.p, Uint16Array), o = bytes(j.o, Int8Array), pos = new Float32Array(n * 3), nor = new Int8Array(n * 4), a2 = bytes(j.a), aP = new Uint8Array(n * 4);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = j.lo[k] + q[i * 3 + k] / 65535 * (j.hi[k] - j.lo[k]); let u = o[i * 2] / 127, v = o[i * 2 + 1] / 127, z = 1 - Math.abs(u) - Math.abs(v); if (z < 0) { const p = u; u = (1 - Math.abs(v)) * (p < 0 ? -1 : 1); v = (1 - Math.abs(p)) * (v < 0 ? -1 : 1); } const l = Math.hypot(u, v, z) || 1; nor[i * 4] = u / l * 127; nor[i * 4 + 1] = v / l * 127; nor[i * 4 + 2] = z / l * 127; aP[i * 4] = a2[i * 2]; aP[i * 4 + 1] = a2[i * 2 + 1]; }
  const at = { position: new THREE.BufferAttribute(pos, 3), normal: new THREE.BufferAttribute(nor, 4, true), aP: new THREE.BufferAttribute(aP, 4, true) }, clear = j.g ? bytes(j.g, Uint16Array) : new Uint16Array(0);
  const make = (ix) => { const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, at[k]); g.setIndex(new THREE.BufferAttribute(ix, 1)); g.computeBoundingSphere(); g.computeBoundingBox(); return g; };
  return { near: make(bytes(j.i, Uint16Array)), far: make(bytes(j.f, Uint16Array)), shade: j.s, clear: clear.length ? make(clear) : null };
}

// only the corners a list of triangles uses, marked with whose it is and whether it stands on the ground
function cutOut(g, side, mud) {
  const ix = g.index.array, to = new Map(), pick = []; const I = new Uint32Array(ix.length); for (let i = 0; i < ix.length; i++) { let k = to.get(ix[i]); if (k === undefined) { k = pick.length; to.set(ix[i], k); pick.push(ix[i]); } I[i] = k; }
  const out = new THREE.BufferGeometry(), P = g.attributes.position.array, N = g.attributes.normal.array, A = g.attributes.aP.array, p = new Float32Array(pick.length * 3), n = new Int8Array(pick.length * 4), a = new Uint8Array(pick.length * 4);
  pick.forEach((o, i) => { p.set(P.subarray(o * 3, o * 3 + 3), i * 3); n.set(N.subarray(o * 4, o * 4 + 4), i * 4); a[i * 4] = A[o * 4]; a[i * 4 + 1] = A[o * 4 + 1]; a[i * 4 + 2] = side; a[i * 4 + 3] = mud ? 1 : 0; });
  out.setAttribute('position', new THREE.BufferAttribute(p, 3)); out.setAttribute('normal', new THREE.BufferAttribute(n, 4, true)); out.setAttribute('aP', new THREE.BufferAttribute(a, 4, true)); out.setIndex(new THREE.BufferAttribute(I, 1)); return out;
}

function create(root, renderer, soon) {
  const all = new THREE.Group(); root.add(all);
  const sheet = signSheet(), v = new THREE.Vector3(), m4 = new THREE.Matrix4(), qt = new THREE.Quaternion(), e = new THREE.Euler(0, 0, 0, 'YXZ'), one = new THREE.Vector3(1, 1, 1);
  let D = null, geo = {}, mat = null, lot = null, shapes = null, glass = null, parts = [], ground = null, placed = [], cams = [], jib = null, wet = false, rain = null, cupAt = null, cupG = null, cupD = null, low = false, onBench = null, tm = 0, evt = null;
  const clearMat = new THREE.MeshStandardMaterial({ color: '#c4d6df', transparent: true, opacity: 0.20, roughness: 0.06, metalness: 0, side: THREE.DoubleSide, depthWrite: false });
  const signMat = new THREE.MeshStandardMaterial({ map: sheet.tx, transparent: true, roughness: 0.5, metalness: 0, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
  let signs = null, shade = null, shadeTex = null;
  const team = { a: { name: 'HOME', shirt: '#1f6b3a', trim: '#f0efe8' }, b: { name: 'AWAY', shirt: '#e0b43c', trim: '#1f5a34' } };

  function ready(j) {
    if (!j) return; D = j; for (const k in j.props) geo[k] = geometry(j.props[k]);
    mat = paintMaterial(j.paints); mat.userData.tint(0, team.a.shirt); mat.userData.tint(1, team.b.shirt); pack();
    shadeSheet(); if (ground) { layout(ground); if (soon) soon(all); } if (wet) covers(true);
  }
  if (asset.has('asset-props')) { let j = null; try { j = asset.json('asset-props'); } catch (err) { j = null; } if (j) setTimeout(() => ready(j), 0); else asset.load('asset-props').then(() => ready(asset.json('asset-props'))).catch(() => { /* the ground does without */ }); }

  // Everything there is, near and far version, in one BatchedMesh: the lot is a single draw, however many things stand about, each still
  // left out by itself when it is behind the camera. (0 and 1 below are the two sides, for what comes in their colours)
  const KINDS = [['dugout', 1, 1], ['dugout', 2, 1], ['bags', 1, 1], ['drinks', 0, 1], ['medical', 0, 1], ['roller', 0, 1], ['mower', 0, 1], ['covers', 0, 1], ['camera', 0, 1], ['jib', 0, 1], ['snapper', 0, 1], ['screenfoot', 0, 1], ['camhead', 0, 0], ['jibarm', 0, 0]];
  // (sorted so that those of a kind come one after another: WebGPU then draws them in one go. WebGL 2 needs only one call for everything)
  function pack() {
    const cut = KINDS.map(([k, side, mud]) => [k + side, cutOut(geo[k].near, side, mud), cutOut(geo[k].far, side, mud)]); let nv = 0, ni = 0; for (const c of cut) for (const g of [c[1], c[2]]) { nv += g.attributes.position.count; ni += g.index.count; }
    lot = new THREE.BatchedMesh(64, nv, ni, mat); lot.name = 'props'; lot.setCustomSort((l) => l.sort((a, b) => a.start - b.start)); lot.frustumCulled = false; lot.castShadow = !low; lot.receiveShadow = true; lot.matrixAutoUpdate = false; shapes = {}; for (const [k, a, b] of cut) { shapes[k] = { near: lot.addGeometry(a), far: lot.addGeometry(b) }; a.dispose(); b.dispose(); }
  }
  // the glass of the dugouts and the carts, where they stand
  function panes(list) {
    const P = [], N = [], I = []; for (const it of list) { const g = it.G && it.G.clear; if (!g) continue; m4.compose(v.set(it.x, it.y || 0, it.z), qt.setFromEuler(e.set(0, it.yaw, 0)), one); const to = new Map(), p = g.attributes.position, n = g.attributes.normal;
      for (const i of g.index.array) { if (!to.has(i)) { to.set(i, P.length / 3); P.push(...v.fromBufferAttribute(p, i).applyMatrix4(m4).toArray()); N.push(...v.fromBufferAttribute(n, i).transformDirection(m4).toArray()); } I.push(to.get(i)); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I); return g;
  }

  // the shade every thing throws on the grass, side by side on one sheet
  function shadeSheet() {
    const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256; const g = cv.getContext('2d'); let x = 1, y = 1, row = 0;
    for (const k in D.props) { const s = D.props[k].s; if (!s) continue; const [w, h] = s.n; if (x + w + 1 > 256) { x = 1; y += row + 2; row = 0; } const im = g.createImageData(w, h), b = bytes(s.d); for (let i = 0; i < b.length; i++) im.data[i * 4 + 3] = b[i] * 0.86; g.putImageData(im, x, y); s.uv = [(x + 0.5) / 256, 1 - (y + 0.5) / 256, (x + w - 0.5) / 256, 1 - (y + h - 0.5) / 256]; x += w + 2; row = Math.max(row, h); }
    shadeTex = new THREE.CanvasTexture(cv); shadeTex.generateMipmaps = false; shadeTex.minFilter = THREE.LinearFilter;
  }

  // everything has its place, worked out as an angle round the ground (0: square on the +x side) and moved along if it is taken
  function layout(g) {
    ground = g; if (!D) return; for (const o of [signs, shade, glass]) if (o) { all.remove(o); o.geometry.dispose(); } for (const q of parts) lot.deleteInstance(q.id); placed = []; parts = []; cams = []; jib = null;
    const A = Stadium.A, B = Stadium.B, sx = g.a / A, sz = g.b / B, L = (Stadium.LAYOUT[g.key] || Stadium.LAYOUT.standard), td = L.gaps[0] ? L.gaps[0][0] : 2.55;
    const spot = (th, d) => { const x = (A + d) * Math.cos(th) * sx, z = (B + d) * Math.sin(th) * sz, nx = Math.cos(th) / g.a, nz = Math.sin(th) / g.b; return { x, z, yaw: Math.atan2(-nx, -nz) }; };
    const taken = [[Math.PI / 2, 0.47], [-Math.PI / 2, 0.47], [Math.PI, 0.05]], room = (th, half) => { for (let k = 0; k < 90; k++) for (const s of k ? [1, -1] : [1]) { const t = th + s * k * 0.02; if (taken.every((o) => angd(o[0], t) > o[1] + half)) { taken.push([t, half]); return t; } } return th; };
    // (one more of a kind, at a place: `at` moves it afterwards)
    const add = (kind, m) => { const q = { kind, at: m.clone(), shape: shapes[kind], id: -1, near: false, x: m.elements[12], z: m.elements[14] }; parts.push(q); return q; };
    const stand = (name, whose, p, o) => { o = o || {}; const it = { name, G: geo[name], x: p.x, z: p.z, yaw: p.yaw + (o.turn || 0), y: 0, team: whose }; add(name + (whose === 'a' ? 1 : whose === 'b' ? 2 : 0), m4.compose(v.set(it.x, 0, it.z), qt.setFromEuler(e.set(0, it.yaw, 0)), one)); placed.push(it); return it; };
    const bench = [], seats = (it, side) => { const c = Math.cos(it.yaw), s = Math.sin(it.yaw); for (let i = 0; i < 11; i++) { if ((i * 7 + (side === 'a' ? 3 : 5)) % 11 < 2) continue; const lx = -3.10 + 0.62 * i, lz = 0.02; bench.push([it.x + lx * c + lz * s, 0.625, it.z - lx * s + lz * c, side, it.yaw]); } };
    // the dugouts stand with their backs to the wall, on the side the players come out from
    const wall = (th, off) => { const p = spot(th, 6.5); return { x: p.x + Math.sin(p.yaw) * off, z: p.z + Math.cos(p.yaw) * off, yaw: p.yaw }; };
    for (const s of [-1, 1]) { const th = room(td + s * 0.105, 0.072); seats(stand('dugout', s < 0 ? 'a' : 'b', wall(th, 0.74)), s < 0 ? 'a' : 'b'); }
    const on = (name, th, d, half, o) => stand(name, (o && o.mat) || 'plain', spot(room(th, half), d), o);
    { const p = spot(td, 3.3); stand('bags', 'a', { x: p.x, z: p.z, yaw: p.yaw + 0.25 }); }
    on('drinks', td + 0.27, 2.7, 0.034, { turn: Math.PI }); on('medical', td - 0.27, 2.7, 0.040);
    on('roller', -Math.PI / 2 + 0.53, 2.9, 0.028); on('mower', -Math.PI / 2 + 0.60, 2.6, 0.022, { turn: 0.5 }); on('covers', -Math.PI / 2 - 0.60, 3.4, 0.092); on('covers', Math.PI / 2 - 0.62, 3.4, 0.092, { turn: Math.PI });
    for (const th of [0.05, Math.PI - 0.13, -0.62, -Math.PI + 0.42]) { const it = on('camera', th, 2.25, 0.026), c = { part: add('camhead0', m4.compose(v.set(it.x, 1.135, it.z), qt.setFromEuler(e.set(0, it.yaw, 0)), one)), x: it.x, z: it.z, yaw: it.yaw, home: it.yaw, pitch: 0 }; cams.push(c); const s = Math.sin(it.yaw), k = Math.cos(it.yaw); bench.push([it.x - s * 0.97, 0.255, it.z - k * 0.97, 'c', it.yaw]); }
    { const it = on('jib', 0.62, 2.7, 0.03); jib = { part: add('jibarm0', m4.makeTranslation(it.x, 1.45, it.z)), x: it.x, z: it.z, yaw: it.yaw }; }
    // the photographers, in two rows of threes and fours either side of each screen
    for (let i = 0; i < 26; i++) { const far = i % 2, th = (far ? Math.PI / 2 : -Math.PI / 2) + (i % 4 < 2 ? 1 : -1) * (0.17 + 0.021 * Math.floor(i / 4) * 2.1 + (i * 0.618 % 1) * 0.010), p = spot(th, 3.45 + (i * 0.37 % 1) * 0.4), to = Math.atan2(-p.x, -p.z) + ((i * 0.618034) % 1 - 0.5) * 0.24; bench.push([p.x, 0, p.z, 'p', to]); add('snapper0', m4.compose(v.set(p.x, 0, p.z), qt.setFromEuler(e.set(0, to, 0)), one)); placed.push({ name: 'snapper', G: geo.snapper, x: p.x, z: p.z, yaw: to }); }
    for (const s of [-1, 1]) for (const x of [-7.1, -2.4, 2.4, 7.1]) add('screenfoot0', m4.compose(v.set(x * sx, 0, s * (B + Stadium.SCREEN_D) * sz), qt.setFromEuler(e.set(0, s > 0 ? Math.PI : 0, 0)), one));
    for (const q of parts) { q.id = lot.addInstance(q.shape.far); lot.setMatrixAt(q.id, q.at); }
    dress(); if (onBench) onBench(bench);
  }

  // the lettering and the shade on the grass go into one piece each
  function pieces(list, o) { const P = [], N = [], T = [], I = []; const quad = (a, b, c, d, n, u) => { const k = P.length / 3; P.push(...a, ...b, ...c, ...d); for (let i = 0; i < 4; i++) N.push(...(Array.isArray(n[0]) ? n[i] : n)); T.push(u[0], u[1], u[2], u[1], u[2], u[3], u[0], u[3]); I.push(k, k + 1, k + 2, k, k + 2, k + 3); };
    for (const it of list) for (const s of SIGNS[it.name] || []) { const cell = CELL[s.k === 'team' ? (it.team === 'a' ? 'teamA' : 'teamB') : s.k], uv = [cell[0] / 2048, 1 - (cell[1] + cell[3]) / 1024, (cell[0] + cell[2]) / 2048, 1 - cell[1] / 1024], cy = Math.cos(it.yaw || 0), sy = Math.sin(it.yaw || 0), at = o && o.local ? (p) => p : (p) => [it.x + p[0] * cy + p[2] * sy, (it.y || 0) + p[1], it.z - p[0] * sy + p[2] * cy], di = o && o.local ? (n) => n : (n) => [n[0] * cy + n[2] * sy, n[1], -n[0] * sy + n[2] * cy];
      if (s.at) { const r = [s.up[1] * s.n[2] - s.up[2] * s.n[1], s.up[2] * s.n[0] - s.up[0] * s.n[2], s.up[0] * s.n[1] - s.up[1] * s.n[0]], q = (a, b) => at([0, 1, 2].map((k) => s.at[k] + r[k] * a * s.w / 2 + s.up[k] * b * s.h / 2 + s.n[k] * 0.002)); quad(q(-1, -1), q(1, -1), q(1, 1), q(-1, 1), di(s.n), uv); }
      else { const S = 10; for (let i = 0; i < S; i++) { const f = (t) => s.from + (s.to - s.from) * t, a = f(i / S), b = f((i + 1) / S);
        if (s.c) { const p = (t, y) => at([s.c[0] + s.r * Math.sin(t), y, s.c[1] + s.r * Math.cos(t)]), n = (t) => di([Math.sin(t), 0, Math.cos(t)]), du = uv[2] - uv[0]; quad(p(a, s.y0), p(b, s.y0), p(b, s.y1), p(a, s.y1), [n(a), n(b), n(b), n(a)], [uv[0] + du * i / S, uv[1], uv[0] + du * (i + 1) / S, uv[3]]); }
        else { const p = (x, t) => at([s.x + x * s.w / 2, s.cy + s.r * Math.sin(t), s.r * Math.cos(t)]), n = (t) => di([0, Math.sin(t), Math.cos(t)]), dv = uv[3] - uv[1]; quad(p(-1, a), p(1, a), p(1, b), p(-1, b), [n(a), n(a), n(b), n(b)], [uv[0], uv[1] + dv * i / S, uv[2], uv[1] + dv * (i + 1) / S]); } } } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g; }
  function shades(list) { const P = [], T = [], I = []; for (const it of list) { const s = D.props[it.name] && D.props[it.name].s; if (!s) continue; const [x0, z0, w, d] = s.r, cy = Math.cos(it.yaw), sy = Math.sin(it.yaw), k = P.length / 3; for (const [a, b] of [[0, 0], [1, 0], [1, 1], [0, 1]]) { const x = x0 + a * w, z = z0 + b * d; P.push(it.x + x * cy + z * sy, 0.014, it.z - x * sy + z * cy); T.push(a ? s.uv[2] : s.uv[0], b ? s.uv[3] : s.uv[1]); } I.push(k, k + 2, k + 1, k, k + 3, k + 2); }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setIndex(I); return g; }
  const shadeMat = new THREE.MeshBasicMaterial({ color: '#000000', transparent: true, depthWrite: false });
  function dress() {
    signs = new THREE.Mesh(pieces(placed), signMat); signs.matrixAutoUpdate = false; signs.receiveShadow = true; signs.renderOrder = 2; all.add(signs);
    shadeMat.map = shadeTex; shade = new THREE.Mesh(shades(placed), shadeMat); shade.matrixAutoUpdate = false; shade.renderOrder = 3; all.add(shade);
    glass = new THREE.Mesh(panes(placed), clearMat); glass.matrixAutoUpdate = false; glass.receiveShadow = true; all.add(glass); all.add(lot);
  }

  // ---- rain: the covers go on over the whole of the square, held down with sandbags
  function covers(on) {
    wet = !!on; if (!D) return; if (api.onWet) api.onWet(wet); if (rain) rain.visible = wet; if (!wet || rain) return;
    rain = new THREE.Group(); root.add(rain); const W = 17, H = 31, nx = 68, nz = 124, g = new THREE.PlaneGeometry(W, H, nx, nz); g.rotateX(-Math.PI / 2); const p = g.attributes.position, N = (x, z) => { const s = Math.sin; return s(x * 1.9 + s(z * 0.7) * 1.6) * 0.5 + s(z * 1.3 + x * 0.6 + s(x * 1.1) * 1.4) * 0.5; };
    for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), edge = Math.min(1, Math.min(W / 2 - Math.abs(x), H / 2 - Math.abs(z)) / 0.8), wr = Math.max(0, N(x, z)), r = Math.max(0, N(x * 2.7 + 5, z * 2.3)); p.setY(i, 0.030 + edge * (0.055 * wr * wr + 0.022 * r * r)); } g.computeVertexNormals();
    const cv = document.createElement('canvas'); cv.width = 512; cv.height = 1024; const c = cv.getContext('2d'); c.fillStyle = '#8198a5'; c.fillRect(0, 0, 512, 1024); for (let i = 0; i < 1400; i++) { c.fillStyle = i % 2 ? 'rgba(255,255,255,0.03)' : 'rgba(20,35,45,0.035)'; const x = (i * 97.13) % 512, y = (i * 61.7) % 1024; c.beginPath(); c.ellipse(x, y, 6 + (i % 7) * 5, 3 + (i % 5) * 3, i, 0, 7); c.fill(); } c.strokeStyle = 'rgba(40,58,70,0.55)'; c.lineWidth = 2; for (let i = 1; i < 6; i++) { c.beginPath(); c.moveTo(0, i * 1024 / 6); c.lineTo(512, i * 1024 / 6); c.stroke(); } c.strokeStyle = '#e4e8e8'; c.lineWidth = 7; c.strokeRect(6, 6, 500, 1012);
    const word = () => { c.save(); c.translate(256, 512); c.rotate(-Math.PI / 2); c.fillStyle = 'rgba(240,244,244,0.88)'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.font = '900 210px ' + FONT; c.fillText((SPONSORS || [])[8] || '', 0, 0, 860); c.restore(); }; word(); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8;
    const s = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: t, roughness: 0.34, metalness: 0, side: THREE.DoubleSide })); s.receiveShadow = true; s.castShadow = false; s.renderOrder = 4; rain.add(s);
    const bags = []; const bag = (x, z, a) => bags.push(m4.clone().compose(v.set(x, 0.03, z), qt.setFromEuler(e.set(0, a, 0)), one)); for (let i = 0; i <= 14; i++) for (const k of [-1, 1]) bag(k * (W / 2 - 0.22), -H / 2 + 0.3 + i * (H - 0.6) / 14, Math.PI / 2 + Math.sin(i * 5.1 + k) * 0.35); for (let i = 1; i < 8; i++) for (const k of [-1, 1]) bag(-W / 2 + i * W / 8, k * (H / 2 - 0.22), Math.sin(i * 3.3 + k) * 0.35);
    const im = new THREE.InstancedMesh(geo.sandbag.near, mat, bags.length); bags.forEach((q, i) => im.setMatrixAt(i, q)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; rain.add(im);
  }

  // ---- the cup, on its stand. at: { x, z, yaw } or null to take it away; lines: what the plaque says
  function cup(at, lines, soon) {
    cupAt = at; if (lines) sheet.event(lines); if (!at) { if (cupG) cupG.visible = false; if (!soon) return; }                       // (soon: it will be wanted, so have it fetched)
    if (!cupG && D && asset.has('asset-cup')) { if (cupD === 'coming') return; cupD = 'coming'; asset.load('asset-cup').then(() => { const j = asset.json('asset-cup'); if (!j) return; geo.trophy = geometry(j.props.trophy); cupG = new THREE.Group(); const cm = paintMaterial(D.paints, uniform(1)); cm.envMap = lampRoom(); cm.envMapIntensity = 1.0; const add = (k, y) => { const m = new THREE.Mesh(geo[k].near, cm); m.position.y = y; m.castShadow = m.receiveShadow = true; const s = new THREE.Mesh(pieces([{ name: k }], { local: 1 }), signMat); s.position.y = y; s.renderOrder = 2; cupG.add(m, s); return m; }; add('plinth', 0); add('trophy', 1.0145); const s = D.props.plinth.s; if (s) { const q = new THREE.Mesh(shades([{ name: 'plinth', x: 0, z: 0, yaw: 0 }]), shadeMat); q.renderOrder = 3; cupG.add(q); } root.add(cupG); cup(cupAt); }).catch(() => { cupD = null; }); return; }
    if (cupG && at) { cupG.visible = true; cupG.position.set(at.x, 0, at.z); cupG.rotation.y = at.yaw || 0; }
  }

  // what the silver mirrors: a room of soft lamps, whatever the weather
  function lampRoom() {
    const sc = new THREE.Scene(), box = (w, h, x, y, z, k, c) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(c || '#ffffff').multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); sc.add(m); };
    const dm = new THREE.NodeMaterial(); dm.side = THREE.BackSide; dm.fragmentNode = Fn(() => { const h = normalize(positionLocal).y.toVar(), c = h.greaterThan(0).select(mix(vec3(0.42, 0.50, 0.60), vec3(0.10, 0.14, 0.22), smoothstep(0, 0.7, h)), mix(vec3(0.22, 0.26, 0.14), vec3(0.05, 0.065, 0.03), ss(0, -0.5, h))); return vec4(mix(c, vec3(0.07, 0.08, 0.10), ss(0.10, 0.03, abs(h.sub(0.07)))), 1); })();
    sc.add(new THREE.Mesh(new THREE.SphereGeometry(20, 32, 20), dm));
    box(5, 9, -9, 5, 6, 7); box(3, 9, 10, 4, 5, 4.5, '#ffe9c8'); box(10, 3, 0, 12, 2, 5); box(2.2, 8, 3, 3, -11, 3.2, '#cfe0ff'); box(2.5, 7, -12, 3, -3, 2.4);
    const pm = new THREE.PMREMGenerator(renderer), rt = pm.fromScene(sc, 0.012, 0.1, 60); pm.dispose(); sc.traverse((o) => { if (o.geometry) { o.geometry.dispose(); o.material.dispose(); } }); return rt.texture;
  }
  // every frame: which version of each thing is drawn, the cameras on the ball, the crane at work
  function update(dt, cam, ball) {
    if (!D || !ground) return; tm += dt; const k = Math.tan(cam.fov * Math.PI / 360); cam.getWorldDirection(v); const fl = Math.hypot(v.x, v.z) || 1, fx = v.x / fl, fz = v.z / fl;
    let close = false;
    for (const q of parts) { const dx = q.x - cam.position.x, dz = q.z - cam.position.z, d = Math.hypot(dx, cam.position.y, dz) * k, al = dx * fx + dz * fz, ahead = al > -6 && Math.abs(dx * fz - dz * fx) < Math.max(0, al) * k * cam.aspect * 1.1 + 12;                 // (in the picture, or throwing a shadow into it)
      const near = ahead && d < (q.near ? 6.4 : 5.6) * (low ? 0.4 : 1); if (near !== q.near) { q.near = near; lot.setGeometryIdAt(q.id, near ? q.shape.near : q.shape.far); } if (ahead && d < 60 * k) close = true; }
    lot.castShadow = close && !low;
    if (ball) for (const c of cams) { const dx = ball.x - c.x, dz = ball.z - c.z; let y = Math.atan2(dx, dz) - c.yaw; y = ((y + Math.PI) % TAU + TAU) % TAU - Math.PI; c.yaw += clamp(y, -1.5, 1.5) * Math.min(1, dt * 4); let off = ((c.yaw - c.home + Math.PI) % TAU + TAU) % TAU - Math.PI; off = clamp(off, -1.25, 1.25); c.yaw = c.home + off; const p = clamp(Math.atan2(1.52 - ball.y, Math.hypot(dx, dz)), -0.75, 0.2); c.pitch = (c.pitch || 0) + (p - (c.pitch || 0)) * Math.min(1, dt * 5); lot.setMatrixAt(c.part.id, m4.compose(v.set(c.x, 1.135, c.z), qt.setFromEuler(e.set(c.pitch, c.yaw, 0, 'YXZ')), one)); }
    if (jib) lot.setMatrixAt(jib.part.id, m4.compose(v.set(jib.x, 1.45, jib.z), qt.setFromEuler(e.set(0, jib.yaw + 0.22 * Math.sin(tm * 0.13) + 0.10 * Math.sin(tm * 0.31 + 1), 0.30 + 0.17 * Math.sin(tm * 0.17 + 2), 'YZX')), one)); e.order = 'YXZ';
  }
  function teams(a, b) { if (a) team.a = a; if (b) team.b = b; sheet.teams(team.a, team.b); if (mat) { mat.userData.tint(0, team.a.shirt); mat.userData.tint(1, team.b.shirt); } }
  const api = { onWet: null, layout, update, teams, covers, cup, bench(fn) { onBench = fn; }, setLow(x) { low = !!x; SHINE.value = low ? 0.3 : 1; }, get placed() { return placed; }, get ready() { return !!D; }, get cupAt() { return cupAt; }, group: all, get wet() { return wet && !!D; } };
  return api;
}
export const Props = { create };
