// How a player is drawn. All of him - skin, shirt, trousers, shoes, gloves, eyes, the name on his back, his cap or helmet, his
// pads - is one piece and one shader: every point says what it is part of (aPart), and what is his alone (his colours, his face, his
// kit) comes with him as a short list of numbers and four pictures. So a man costs one draw, and near the camera a second for his
// hair. A lighter copy of him that the camera never sees throws his shadow. human.js moves him; this is only what he looks like.
import * as THREE from 'three';
import { Fn, If, Loop, OnObjectUpdate, abs, atan, attribute, clamp, cos, cross, dFdx, dFdy, determinant, diffuseColor, dot, exp, float, floor, fract, fwidth, int, ivec2, length, log2, mat3, max, min, mix, modelWorldMatrix, normalGeometry, normalLocal, normalMap, normalView, normalize, positionGeometry, positionView, pow,
  property, reference, select, sign, sin, smoothstep, sqrt, step, texture, textureSize, uint, uniform, uniformArray, uniformTexture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { asset } from '../ui/loader.js';
import { thin } from './kit.js';
import { Folds } from './folds.js';
import { CASTERS, envShare, sq, ss, sure, tilt } from './gfx.js';

const V3 = THREE.Vector3, V4 = THREE.Vector4;
const dec64 = (b64) => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return u.buffer; };
const FAM = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';

// ------------------------------------------------------------------ pictures
// fine relief (pores, weave, creases), worked out from where a point sits on the resting body. Red and green: skin, fine and broad; blue and alpha: cloth
function reliefTexture() {
  const N = 256, d = new Uint8Array(N * N * 4);
  ['skin', 'cloth'].forEach((kind, ch) => {
    let seed = kind === 'skin' ? 11 : 29; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const lattice = (n) => { const a = new Float32Array(n * n); for (let i = 0; i < a.length; i++) a[i] = rnd(); return a; }, sm = (t) => t * t * (3 - 2 * t);
    const value = (L, n, x, y) => { const fx = x * n, fy = y * n, x0 = Math.floor(fx), y0 = Math.floor(fy), u = sm(fx - x0), v = sm(fy - y0), at = (i, j) => L[((j % n + n) % n) * n + ((i % n + n) % n)]; return (at(x0, y0) * (1 - u) + at(x0 + 1, y0) * u) * (1 - v) + (at(x0, y0 + 1) * (1 - u) + at(x0 + 1, y0 + 1) * u) * v; };       // tiling value noise on an n x n lattice
    const A = lattice(48), B = lattice(96), C = lattice(6), D = lattice(13), E = lattice(27);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const u = x / N, v = y / N, o = (y * N + x) * 4 + ch * 2; let fine;
      if (kind === 'skin') { const p = value(A, 48, u, v) * 0.65 + value(B, 96, u, v) * 0.35; fine = 1 - Math.pow(Math.abs(p - 0.5) * 2, 0.6); }     // pores and fine lines
      else { const t = 20, wx = Math.sin(u * t * Math.PI * 2), wy = Math.sin(v * t * Math.PI * 2); fine = 0.5 + 0.5 * (Math.floor(u * t * 2) % 2 === Math.floor(v * t * 2) % 2 ? wx * wx : wy * wy) * 0.8 - 0.2 * value(B, 96, u, v); }
      d[o] = Math.max(0, Math.min(255, fine * 255)); d[o + 1] = (value(C, 6, u, v) * 0.55 + value(D, 13, u, v) * 0.3 + value(E, 27, u, v) * 0.15) * 255;
    }
  });
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// strands of hair seen end on. Red: how long; green: a number of its own
function strandTexture() {
  const N = 256, D = new Uint8Array(N * N * 4), H = new Float32Array(N * N), V = new Float32Array(N * N); let seed = 9; const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let k = 0; k < 1500; k++) { const x0 = rnd() * N, y0 = rnd() * N, h = 0.45 + 0.55 * rnd(), r = 3.6 + 2.2 * rnd(), v = rnd(); for (let y = Math.floor(y0 - r); y <= y0 + r; y++) for (let x = Math.floor(x0 - r); x <= x0 + r; x++) { const d = Math.hypot(x + 0.5 - x0, y + 0.5 - y0) / r; if (d >= 1) continue; const q = h * (1 - d * d), i = ((y + N) % N) * N + ((x + N) % N); if (q > H[i]) { H[i] = q; V[i] = v; } } }
  for (let i = 0; i < N * N; i++) { D[i * 4] = H[i] * 255; D[i * 4 + 1] = V[i] * 255; D[i * 4 + 3] = 255; }
  const t = new THREE.DataTexture(D, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true; return t;
}
// photographs (MakeHuman, CC0: skin and faces are stored as lighter-or-darker than the player's own tone). `first` stands in until the picture is there
const pics = {};
function photo(id, srgb, first) {
  if (pics[id]) return pics[id];
  const t = new THREE.Texture(), cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = cv.height = 2; g.fillStyle = first; g.fillRect(0, 0, 2, 2);
  t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.image = cv; t.needsUpdate = true;
  if (asset.has(id)) { const im = new Image(); im.onload = () => { t.dispose(); t.image = thin(im); t.needsUpdate = true; }; asset.image(id).then((u) => { if (u) im.src = u; }); }
  return (pics[id] = t);
}
const pic = (name, srgb, first) => photo('asset-tx-' + name, srgb, first), skinOf = (face) => photo('asset-skin-' + (face === 'ya' || face === 'ma' ? 'dark' : 'light'), true, '#bcbcbc'), faceOf = (face) => pic('face_' + face, true, '#bcbcbc');

// The lettering that is a man's own: his name and number, the badge on his cap and the maker's name on his pads, on one sheet of 512 x 256
const sheets = {};
function crest(g, a, b) {                                      // a stitched shield, 96 x 112
  const shield = (k) => { g.beginPath(); g.moveTo(48 - 40 * k, 56 - 46 * k); g.quadraticCurveTo(48, 56 - 58 * k, 48 + 40 * k, 56 - 46 * k); g.lineTo(48 + 40 * k, 56 + 6 * k); g.quadraticCurveTo(48 + 34 * k, 56 + 40 * k, 48, 56 + 52 * k); g.quadraticCurveTo(48 - 34 * k, 56 + 40 * k, 48 - 40 * k, 56 + 6 * k); g.closePath(); };
  g.fillStyle = b; shield(1); g.fill(); g.fillStyle = a; shield(0.84); g.fill(); g.save(); shield(0.84); g.clip(); g.fillStyle = b; g.fillRect(0, 62, 96, 9); g.fillRect(43, 71, 10, 50);
  g.beginPath(); for (let i = 0; i < 10; i++) { const an = -Math.PI / 2 + i * Math.PI / 5, rr = i % 2 ? 7.5 : 17; g.lineTo(48 + Math.cos(an) * rr, 38 + Math.sin(an) * rr); } g.closePath(); g.fill(); g.restore();
}
const crests = {};
export function crestArt(a, b) { const key = a + b; if (crests[key]) return crests[key]; const cv = document.createElement('canvas'); cv.width = 96; cv.height = 112; crest(cv.getContext('2d'), a, b); return (crests[key] = cv); }
// ink on a forearm, elbow to wrist across and once round it down (256 x 128, and it joins up): 1 bands and points, 2 leaves on a stem, 3 a sleeve of petals and dots
function tattoo(g, kind) {
  const C = '#10202a'; g.fillStyle = g.strokeStyle = C; g.lineWidth = 2; let s = kind * 7919; const r = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };
  const petal = (x, y, a, l, w) => { for (const dy of [-128, 0, 128]) { g.save(); g.translate(x, y + dy); g.rotate(a); g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(l * 0.5, -w, l, 0); g.quadraticCurveTo(l * 0.5, w, 0, 0); g.globalAlpha = 0.45; g.fill(); g.globalAlpha = 1; g.stroke(); g.beginPath(); g.moveTo(0, 0); g.lineTo(l * 0.8, 0); g.stroke(); g.restore(); } };
  if (kind === 1) { for (const [x, w] of [[40, 5], [52, 12], [150, 5], [162, 16], [186, 4]]) g.fillRect(x, 0, w, 128); for (let y = 0; y < 128; y += 16) { g.beginPath(); g.moveTo(70, y); g.lineTo(98, y + 8); g.lineTo(70, y + 16); g.fill(); g.beginPath(); g.moveTo(144, y); g.lineTo(120, y + 8); g.lineTo(144, y + 16); g.fill(); g.beginPath(); g.arc(109, y + 8, 3, 0, 7); g.fill(); } }
  else if (kind === 2) { g.lineWidth = 2.5; for (const y0 of [34, 98]) { g.beginPath(); for (let x = 20; x < 226; x += 4) g.lineTo(x, y0 + 12 * Math.sin(x / 24)); g.stroke(); g.lineWidth = 1.6; for (let x = 30; x < 220; x += 17) for (const q of [-1, 1]) petal(x, y0 + 12 * Math.sin(x / 24), q * 0.85, 21, 7); } }
  else for (let i = 0; i < 9; i++) { const x = 18 + i * 25, y = (i * 53) % 128, R = 17 + 8 * r(), n = 6 + (i % 3) * 2; g.lineWidth = 1.5; for (let k = 0; k < n; k++) petal(x, y, k / n * 6.283 + i, R, R * 0.42); for (const dy of [-128, 0, 128]) { g.beginPath(); g.arc(x, y + dy, 4, 0, 7); g.fill(); } for (let k = 0; k < 14; k++) { g.beginPath(); g.arc(x + (r() - 0.5) * 60, r() * 128, 1.6, 0, 7); g.fill(); } }
}
function drawSheet(cv, o) {
  const g = cv.getContext('2d'); g.clearRect(0, 0, 512, 256); g.fillStyle = o.color; g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  if (o.number) {
    if (o.label) { let px = 46; g.font = '800 ' + px + 'px ' + FAM; const w = g.measureText(o.label).width; if (w > 232) { px = Math.floor(px * 232 / w); g.font = '800 ' + px + 'px ' + FAM; } if (o.edge) { g.lineJoin = 'round'; g.strokeStyle = o.edge; g.lineWidth = 9; g.strokeText(o.label, 128, 58); } g.fillText(o.label, 128, 58); }
    g.font = '900 ' + (o.edge ? 164 : 172) + 'px ' + FAM; if (o.edge) { g.lineWidth = 17; g.strokeText(String(o.number), 128, 218); } g.fillText(String(o.number), 128, 220);
  }
  if (o.badge) { g.save(); g.translate(256, 0); g.scale(128 / 112, 128 / 112); crest(g, o.badge[0], o.badge[1]); g.restore(); }
  if (o.ink) { g.save(); g.translate(256, 128); g.beginPath(); g.rect(0, 0, 256, 128); g.clip(); tattoo(g, o.ink); g.restore(); }
}
function sheetFor(o) {
  const key = [o.label, o.number, o.color, o.edge || '', (o.badge || []).join(), o.ink || 0].join('|'); if (sheets[key]) return sheets[key].tex;
  const cv = document.createElement('canvas'); cv.width = 512; cv.height = 256; drawSheet(cv, o); const tex = new THREE.CanvasTexture(cv); tex.flipY = false; tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; sheets[key] = { tex, cv, o }; return tex;
}
function redraw() {                                            // the display font may arrive after the first drawing
  for (const k in sheets) { drawSheet(sheets[k].cv, sheets[k].o); sheets[k].tex.needsUpdate = true; }
  for (const k in batSkins) { paintBat(batSkins[k].image, k); batSkins[k].needsUpdate = true; }
}
if (document.fonts) { if (document.fonts.ready) document.fonts.ready.then(redraw); if (document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', redraw); }

// ------------------------------------------------------------------ what is his alone: LOOK, a list of lots of four numbers
const AT = { tat: 51, zinc: 52, skin: 0, hair: 1, beard: 2, brow: 3, beardK: 4, iris: 5, shirt: 6, sleeve: 7, misc: 8, furC: 9, furLen: 10, comb: 11, bfurC: 12, bfurLen: 13, shell: 14, cap: 15, gear: 16 }, LOOKS = 16 + 35 + 2;
export const newLook = () => Array.from({ length: LOOKS }, () => new V4());
const put = (L, k, hex, w) => { const c = new THREE.Color(hex); L[k].set(c.r, c.g, c.b, w === undefined ? L[k].w : w); };
// one set of paint for a piece of gear. main, second (padding, sole, palm), steel, the side's colour, seams, padding rolls, badge; and how rough each is
const shade = (hex, k) => '#' + new THREE.Color(hex).multiplyScalar(k).getHexString();
function gearPaint(L, set, o) { [[o.main, o.gloss || 0.52], [o.second || '#15171a', o.soft || 0.9], ['#8f949b', 0.30], [o.accent || o.main, o.acc || 0.6], [o.seam || shade(o.main, 0.62), 0.92], [o.roll || o.main, 0.52], [o.main, 0.7]].forEach(([c, r], i) => put(L, AT.gear + set * 7 + i, c, r)); }
const IRIS = { brown: [0.42, 0.26, 0.16], hazel: [0.55, 0.42, 0.20], blue: [0.35, 0.55, 0.80], grey: [0.50, 0.56, 0.60], dark: [0.22, 0.13, 0.08] };
// heads of hair, by name: how long on top and at the sides, how much it is faded towards the neck, how flat it lies, which way it is combed
const CUTS = {
  crop: { len: [0.010, 0.006], fade: 0.5, lay: 0.55, comb: [0.25, 0, 1] }, short: { len: [0.018, 0.0075], fade: 0.55, lay: 0.75, comb: [0.7, 0, 0.9] }, swept: { len: [0.026, 0.009], fade: 0.55, lay: 0.85, comb: [1, 0.25, 0.15] },
  quiff: { len: [0.028, 0.007], fade: 0.7, lay: 0.42, comb: [0.35, 0.8, -0.6] }, full: { len: [0.027, 0.018], fade: 0.15, lay: 0.8, comb: [0.5, 0, 0.9] }, buzz: { len: [0.004, 0.003], fade: 0.4, lay: 0.3 }, curls: { len: [0.022, 0.012], fade: 0.5, lay: 0.25, curl: 0.10, comb: [0.2, 0, 0.6] }, tight: { len: [0.011, 0.006], fade: 0.7, lay: 0.1, curl: 0.05 }, shaved: null,
};
const lumOf = (c) => { const q = new THREE.Color(c).convertLinearToSRGB(); return 0.3 * q.r + 0.59 * q.g + 0.11 * q.b; };
// what he has on (kit), and then who he is (lk)
export function dressKit(L, kit) {
  const light = lumOf(kit.shirt) > 0.8, own = light ? kit.trim : kit.shirt; put(L, AT.shirt, kit.shirt); put(L, AT.sleeve, kit.undershirt || kit.shirt); L[AT.misc].set(1, 1, 0, 0);
  if (kit.shoes) gearPaint(L, 0, { main: kit.shoes, second: '#101215', accent: kit.shoes, soft: 0.6 }); else gearPaint(L, 0, { main: '#f2f1ec', second: '#2c3138', accent: own, soft: 0.6, gloss: 0.5 });
  if (kit.gloves && kit.bat) gearPaint(L, 1, { main: '#f0eee8', roll: '#f6f4ee', second: '#e9e2d0', soft: 0.66, accent: own, gloss: 0.80 }); else if (kit.gloves) gearPaint(L, 1, { main: '#f0eee8', accent: own, second: '#c9702a', soft: 0.72, acc: 0.55 });
  if (kit.head === 'helmet') gearPaint(L, 2, { main: kit.helmet || kit.shirt, gloss: 0.24, second: '#17191d', soft: 0.95 });
  else if (kit.head === 'hat') { const c = kit.hat || '#f1eee4'; gearPaint(L, 2, { main: c, gloss: 0.96, accent: kit.hat === '#f1eee4' ? kit.trim : kit.hat ? shade(c, 0.6) : '#3a3f46', acc: 0.92 }); }
  else if (kit.head === 'cap') gearPaint(L, 2, { main: kit.cap || shade(kit.shirt, 0.92), gloss: 0.93 });
  if (kit.pads) gearPaint(L, 3, { main: '#efede6', gloss: 0.50, second: '#bdb8aa', soft: 0.95, accent: kit.trim === '#f3f1e8' ? kit.cap || '#1c3a2e' : own });
}
export function dressMan(L, kit, lk, head) {
  const hc = lk.hairColor || '#15110e', cut = CUTS[lk.cut || 'short'], bd = lk.beard, k = lk.browK || 1; put(L, AT.skin, lk.skin); put(L, AT.hair, hc); put(L, AT.beard, bd ? bd.color : hc);
  L[AT.brow].set((lk.brow || 0) % 2 ? 0 : k, (lk.brow || 0) % 2 ? k : 0, cut ? (lk.thin ? 0.5 : 0.96) : 0.22, 0); L[AT.beardK].set(...(bd ? bd.paint : [0, 0, 0]), 0); L[AT.iris].set(...(IRIS[lk.eyes] || IRIS.brown), 1);
  // under a cap only the sides and back show; under a helmet next to nothing
  L[AT.cap].set(...(kit.head === 'cap' ? [head.top - 0.066, 0.17, head.cz, 1] : kit.head === 'helmet' ? [head.top - 0.120, 0.35, head.cz, 2] : kit.head === 'hat' ? [head.top - 0.074, 0, head.cz, 3] : [99, 0, 0, 0]));
  if (cut) { put(L, AT.furC, hc, cut.curl || 0); L[AT.furLen].set(cut.len[0], cut.len[1], cut.fade || 0, cut.lay || 0.3); L[AT.comb].set(...(cut.comb || [0.3, 0, 1]), 0); }
  if (bd && bd.len) { put(L, AT.bfurC, bd.color, bd.curl || 0); L[AT.bfurLen].set(bd.len, 0, 0, 0.45); L[AT.shell].set(...(bd.shell || bd.paint), 0); }
  // small things of his own: ink on a forearm (which design, which arm), sun cream, dark glasses on or pushed up on his cap, bands round his wrists
  const x = lk.extra || {}, lens = x.lens || '#20242c'; L[AT.tat].set(lk.ink && !lk.sleeves ? 1 : 0, lk.ink ? lk.ink[1] : 0, lk.sleeves ? 1 : 0, 0); L[AT.zinc].set(lk.zinc || 0, 0, 0, 0);
  gearPaint(L, 4, { main: '#d9d0bd', gloss: 0.25, second: '#14161a', soft: 0.35, accent: x.band === 'white' ? '#eceae4' : lumOf(kit.shirt) > 0.8 ? kit.trim : kit.shirt, acc: 0.95 }); put(L, AT.gear + 4 * 7 + 2, lens, 0.12);
  const shades = kit.head === 'cap' && !kit.pads ? x.shades || 0 : kit.head === 'hat' && x.shades === 1 ? 1 : 0;
  return { shades: shades === 1, shadesUp: shades === 2, band: !!x.band && !lk.sleeves && !kit.gloves, hair: !!cut, beard: !!(bd && bd.len), sleeves: !!lk.sleeves };
}
const badgeOf = (kit) => (kit.head === 'cap' || kit.head === 'helmet' ? (kit.shirt === '#f3f1e8' ? [kit.trim, '#f3f1e8'] : [kit.shirt, kit.trim || '#f0e8d0']) : null);
export const pictures = (kit, lk, art) => { const f = lk && lk.face || 'yc'; return { shirt: art.shirt, pants: art.pants, skin: skinOf(f), face: faceOf(f), sheet: sheetFor({ label: lk && lk.label || '', number: lk && lk.number || 0, color: kit.numberColor || kit.trim, edge: kit.shirt, badge: badgeOf(kit), ink: lk && lk.ink ? lk.ink[0] : 0 }) }; };
// one of each see-through twin, for world.prepare
export function warmGhosts(rig, group) { for (const [src, m] of [[rig.mesh, Skins.bodyGhost], [rig.hair, Skins.hairGhost]]) { const o = new THREE.SkinnedMesh(src.geometry, m); o.bind(rig.mesh.skeleton, new THREE.Matrix4()); o.boundingSphere = round; o.userData = rig.wears; group.add(o); } if (rig.bat && rig.bat.children[0].userData.trim) group.add(new THREE.Mesh(rig.bat.children[0].geometry, batMat(rig.bat.children[0].userData.trim, true))); }
export function forgetSheets() { for (const k in sheets) { sheets[k].tex.dispose(); delete sheets[k]; } }

// ------------------------------------------------------------------ the shader
const K = { SKIN: 0, SHIRT: 1, PANTS: 2, SLEEVE: 3, GEAR: 4, EYES: 5, LASH: 6, HAIR: 8, BEARD: 9 }, PART = { skin: 0, hands: 0, shirt: 1, pants: 2, sleeve: 3, shoes: 4, gloves: 4, gloves2: 4, eyes: 5, lashes: 6, hair: 8, beard: 9 }, SET = { shoes: 0, gloves: 1, gloves2: 1 };
export const AMB = uniform(1), DETAIL = uniform(1);             // how much sky light there is (less under floodlights); whether the fine relief is drawn (not on slow devices)
let made = null, limbsAtRest = null;
export function restLimbs(P) { materials(); let o = 0; for (const [a, b] of Folds.limbs(P)) { const up = a === b ? 0.09 : 0; limbsAtRest[o++].set(P.P0[a].x, P.P0[a].y + up, P.P0[a].z, 0); limbsAtRest[o++].set(P.P0[b].x, P.P0[b].y + up, P.P0[b].z, 0); } }
function materials() {
  if (made) return made;
  const LOOK = uniformArray(newLook(), 'vec4').onObjectUpdate(({ object }, self) => { if (object.userData.look) self.array = object.userData.look; }), look = (k) => LOOK.element(typeof k === 'number' ? int(k) : k);
  const dot1 = () => { const t = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1); t.needsUpdate = true; return t; }, his = (k) => uniformTexture(dot1()).onObjectUpdate(({ object }) => (object.userData.tex ? object.userData.tex[k] : undefined));
  const T = { shirt: his('shirt'), pants: his('pants'), skin: his('skin'), face: his('face'), sheet: his('sheet') };
  const cloth = uniformTexture(pic('cloth', false, '#8080ff')), crease = (u, i) => cloth.sample(vec2(u.x, clamp(u.y, 0.002, 0.998).add(i).div(4))), eyes = uniformTexture(pic('eyes', true, '#d8d0c8')), pores = uniformTexture(pic('skinnrm', false, '#8080ff')), paintA = uniformTexture(pic('paint_a', false, '#000')), paintB = uniformTexture(pic('paint_b', false, '#000')), relief = uniformTexture(reliefTexture()), strand = uniformTexture(strandTexture());
  const aPart = attribute('aPart', 'vec4').mul(65535), part = aPart.x, tint = attribute('color', 'vec4');

  // ---- his bones, and how his clothes sit (folds.js). `change` works on the point as he stands at rest, `after` once he has moved
  const none = new THREE.DataTexture(new Float32Array(64), 4, 4, THREE.RGBAFormat, THREE.FloatType); none.needsUpdate = true;
  const posed = (change, after, shade2, fit) => Fn(() => {
    const bones = uniformTexture(none), W = int(textureSize(bones, 0).x).toVar(); OnObjectUpdate(({ object }) => { const s = object.skeleton; if (!s.boneTexture) s.computeBoneTexture(); bones.value = s.boneTexture; });
    const cell = (j) => { const k = j.toVar(), y = k.div(W).toVar(); return bones.load(ivec2(k.sub(y.mul(W)), y)); }, p = positionGeometry.toVar(), n = normalGeometry.toVar();
    if (change) change(p, n, cell);
    const si = attribute('skinIndex', 'uvec4'), sw = attribute('skinWeight', 'vec4'), row = (c) => ['x', 'y', 'z', 'w'].map((a) => cell(int(si[a]).mul(4).add(c)).xyz.mul(sw[a])).reduce((a, b) => a.add(b)).toVar();
    const c0 = row(0), c1 = row(1), c2 = row(2), c3 = row(3), back = reference('bindMatrixInverse', 'mat4');
    const nw = c0.mul(n.x).add(c1.mul(n.y)).add(c2.mul(n.z)).toVar(), w = c0.mul(p.x).add(c1.mul(p.y)).add(c2.mul(p.z)).add(c3).toVar(); if (fit) fit(w, cell); if (shade2) shade2(w, normalize(nw), cell); normalLocal.assign(mat3(back).mul(nw)); const q = back.mul(vec4(w, 1)).xyz.toVar();
    if (after) after(q, cell); return q;
  })();
  const slot = uniform(0).onObjectUpdate(({ object }) => (object.userData.slot || 0) * 4), sewn = Folds.nodes;
  // How much light gets to a point past the rest of him: his arms, legs, trunk and head as sausages (folds.js). What a point is part of does not count: at rest it was already that close
  const vSky = varying(float(1), 'vSky'), vHow = varying(vec4(0), 'vHow'), REST = uniformArray(Array.from({ length: Folds.LIMBS * 2 }, () => new V4()), 'vec4'); limbsAtRest = REST.array;
  const nearest = (p, a, b) => { const ab = b.sub(a).toVar(), t = clamp(dot(p.sub(a), ab).div(max(dot(ab, ab), 1e-6)), 0, 1); return p.sub(a.add(ab.mul(t))).toVar(); };
  const hidden = (w, nw, cell) => {
    const open = float(1).toVar();
    Loop(Folds.LIMBS, ({ i }) => { const a = cell(int(slot).add(16).add(i.mul(2))).toVar(), b = cell(int(slot).add(17).add(i.mul(2))).toVar(), v = nearest(w, a.xyz, b.xyz), d = max(length(v), 1e-4).toVar(), s = clamp(a.w.mul(1.12).div(d), 0, 1).toVar(), was = length(nearest(positionGeometry, REST.element(i.mul(2)).xyz, REST.element(i.mul(2).add(1)).xyz)).div(a.w), other = smoothstep(1.35, 2.3, was);
      open.mulAssign(s.mul(s).mul(clamp(dot(nw, v.div(d)).mul(-0.75).add(0.25), 0, 1)).mul(other).oneMinus()); });
    vSky.assign(open); vHow.assign(cell(int(slot).add(14)));
  };
  // An arm never comes through its sleeve: under the cloth it is drawn thinner than it is, and the cloth keeps clear of it down to the hem.
  // armAt: how far down his upper arm a point of the resting model is (0 shoulder, 1 elbow), and how far from the line through it
  const armAt = () => { const at = select(positionGeometry.x.greaterThan(0), int(4), int(12)), a = REST.element(at).xyz.toVar(), ab = REST.element(at.add(1)).xyz.sub(a).toVar(), t = dot(positionGeometry.sub(a), ab).div(dot(ab, ab)).toVar(), off = positionGeometry.sub(a.add(ab.mul(t))).toVar(); return { t, ab, off, d: length(off).toVar() }; };
  const roomy = (w, cell) => { If(aPart.w.greaterThan(0.5).and(aPart.w.lessThan(1.5)).and(uv().y.greaterThan(0.638)).and(uv().y.lessThan(0.87)), () => { const A = armAt(), k = smoothstep(0.52, 0.76, A.t).toVar();      // (the sleeves lie in that strip of the cloth)
    If(k.greaterThan(0.01), () => {
    const j = int(slot).add(select(positionGeometry.x.greaterThan(0), int(20), int(28))).toVar(); for (const [i, r] of [[0, 0.0525], [2, 0.0475]]) { const v = nearest(w, cell(j.add(i)).xyz, cell(j.add(i + 1)).xyz), l = max(length(v), 1e-4).toVar(); w.addAssign(v.div(l).mul(max(float(r).sub(l), 0).mul(k).mul(smoothstep(0.010, 0.030, l)))); } }); }); };
  const clothes = (p, n, cell) => {
    If(part.lessThan(0.5).or(abs(part.sub(3)).lessThan(0.5)), () => { const A = armAt(); If(A.t.greaterThan(0.1).and(A.t.lessThan(0.91)).and(A.d.lessThan(0.085)), () => { p.subAssign(A.off.mul(smoothstep(0.80, 0.64, A.t).mul(0.14).add(look(AT.tat).z.mul(smoothstep(0.90, 0.78, A.t)).mul(select(part.greaterThan(2.5), 0.22, 0.30))).add(smoothstep(0.66, 0.52, A.t).mul(0.26)))); p.subAssign(A.ab.mul(smoothstep(0.74, 0.62, A.t).mul(0.48))); });      // (and it reaches further up: where the skin was cut off could be seen when a sleeve rode up)
      If(p.y.greaterThan(1.29).and(p.y.lessThan(1.402)).and(abs(p.x).greaterThan(0.14)).and(A.t.lessThan(0.45)), () => { p.x.mulAssign(0.62); p.z.mulAssign(0.6); }); });      // (and the skin of the armpit, which showed through with the arm up)
    const kind = aPart.w, col = aPart.z.sub(1).toVar();
    If(kind.greaterThan(0.5).and(sewn.on.greaterThan(0.5)), () => {
      const trousers = kind.greaterThan(1.5), dim = select(trousers, sewn.dim.zw, sewn.dim.xy).toVar(), first = int(slot).add(select(trousers, int(8), int(0))).toVar(), o = vec3(0).toVar(), dn = vec3(0).toVar(), all = float(0).toVar(), wide = int(textureSize(sewn.table, 0).x).toVar();
      const one = (row, w) => { If(w.greaterThan(0), () => { const i = int(dim.y.add(row.mul(dim.x).add(col)).add(0.5)).toVar(), y = i.div(wide).toVar(), t = sewn.table.load(ivec2(i.sub(y.mul(wide)), y)).xy.toVar(), a = t.x, b = t.y, bits = (v, from, most) => float((from ? v.shiftRight(uint(from)) : v).bitAnd(uint(most)));
        o.addAssign(vec3(bits(a, 0, 1023), bits(b, 0, 1023), bits(b, 10, 1023)).mul(w)); dn.addAssign(vec3(bits(a, 10, 2047), bits(a, 21, 2047), bits(b, 20, 4095)).mul(w)); all.addAssign(w); }); };
      Loop(6, ({ i }) => { const v = cell(first.add(i)).toVar(); one(v.x, v.y); one(v.z, v.w); });
      p.addAssign(o.mul(sewn.step).add(sewn.lo.mul(all))); n.assign(normalize(n.add(dn.mul(sewn.nstep).add(sewn.nlo.mul(all)))));
    });
  };
  // the cloth trails behind him, flutters, and moves as he breathes: the red of a point says how free it is to
  const sway = (q, cell) => { If(part.greaterThan(0.5).and(part.lessThan(2.5)), () => {
    const v = cell(int(slot).add(6)).toVar(), fr = tint.r, g = positionGeometry, n = normalLocal;
    q.addAssign(v.xyz.mul(fr).mul(fr.mul(0.65).add(0.35)).add(n.mul(fr).mul(sin(v.w.add(g.y.mul(37)).add(g.x.mul(15)).add(g.z.mul(21)))).mul(length(v.xyz).mul(0.10).add(0.0014))));
    If(part.lessThan(1.5), () => { q.addAssign(n.mul(cell(int(slot).add(7)).x).mul(0.0065).mul(exp(sq(g.y.sub(1.28).mul(7)).negate())).mul(smoothstep(0.15, 0.20, abs(g.x)).oneMinus())); });
  }); };

  // light bleeds a little way round into skin, red furthest
  const pSkin = property('float', 'isSkin');
  class SkinLight extends THREE.PhysicalLightingModel { direct(d, b) { super.direct(d, b); const l = normalView.dot(d.lightDirection).toVar(); d.reflectedLight.directDiffuse.addAssign(clamp(vec3(l).add(vec3(0.22, 0.08, 0.05)).div(vec3(1.22, 1.08, 1.05)), 0, 1).sub(clamp(l, 0, 1)).mul(d.lightColor).mul(diffuseColor.rgb).mul(pSkin).mul(1 / Math.PI)); } }
  class Figure extends THREE.MeshStandardNodeMaterial { setupLightingModel() { return new SkinLight(); } }
  // light from the sky catching the fuzz of cloth and the edge of skin, where the surface turns away
  const turned = () => pow(clamp(dot(normalView, normalize(positionView.negate())), 0, 1).oneMinus(), 2.6).mul(normalView.y.mul(0.45).add(0.55));

  const m = new Figure({ side: THREE.DoubleSide, metalness: 0 }); m.name = 'player';
  const pRough = property('float', 'pRough'), pMetal = property('float', 'pMetal'), pEnv = property('float', 'pEnv'), pRim = property('vec4', 'pRim'), pBend = property('vec3', 'pBend'), pHigh = property('float', 'pHigh'), pCrease = property('float', 'pCrease');
  m.positionNode = posed(clothes, sway, hidden, roomy);
  const tame = (c) => mix(1.0, 0.72, smoothstep(0.35, 0.85, dot(c, vec3(0.3, 0.6, 0.1))));           // white cloth and leather throw back less than white paint: the sun must leave room for its folds
  m.colorNode = Fn(() => {
    const id = floor(part.add(0.5)).toVar(), is = (k) => id.equal(k), rest = positionGeometry, restN = normalGeometry, u = uv();
    const mirrored = dot(cross(dFdx(rest), dFdy(rest)), restN).lessThan(0).toVar();            // a left-hander is drawn as a mirror image: turn whatever is written on him back round
    const c = vec3(0.5).toVar(), rough = float(0.7).toVar(), metal = float(0).toVar(), env = float(1).toVar(), bend = vec3(0).toVar(), k = vec4(0).toVar(), tone = vec2(0).toVar(), rim = vec4(0).toVar(), stubble = float(0).toVar(), skin = float(0).toVar(), grain = float(0.22).toVar(), weave = float(0).toVar(), ink = float(0).toVar(), ux = dFdx(u).toVar(), uy = dFdy(u).toVar(), turnd = vec2(1).toVar();
    pCrease.assign(1);
    If(is(K.SKIN), () => {
      skin.assign(1); rough.assign(0.56); k.assign(vec4(34, 3.1, 0.00028, 0)); tone.assign(vec2(0.05, 0.10)); rim.assign(vec4(0.34, 0.9, 0.55, 0.4)); c.assign(look(AT.skin).rgb.mul(tint.r));
      const hu = vec2(u.x.sub(0.638).div(0.359), u.y.sub(0.179).div(0.675)).toVar(), ph = vec3(0).toVar(), onHead = tint.g.greaterThan(0.5).toVar();
      If(onHead, () => { ph.assign(T.face.sample(clamp(hu, 0.002, 0.998)).rgb); }).Else(() => { ph.assign(T.skin.sample(u).rgb); });
      c.mulAssign(min(ph.mul(2), vec3(1.7))); c.mulAssign(float(0.86).sub(smoothstep(0.18, 0.62, c.g).mul(0.32)));      // even the fairest skin is no white wall
      If(onHead, () => {                                                                   // brows, cropped hair and beard, drawn hair by hair; one half of the head is the other's mirror image
        const pu = vec2(hu.x, abs(u.y.sub(0.516832)).div(0.359)), pa = paintA.sample(pu).rgb.toVar(), pb = paintB.sample(pu).rgb, bk = look(AT.brow);
        const br = clamp(pa.r.mul(bk.x).add(pa.g.mul(bk.y)), 0, 1).toVar(), sc = pa.b.mul(bk.z).toVar(), bd = clamp(dot(pb, look(AT.beardK).xyz), 0, 0.96).toVar(), hc = look(AT.hair).rgb;
        c.assign(mix(c, hc.mul(0.9), br)); c.assign(mix(c, hc.mul(0.8), sc)); c.assign(mix(c, look(AT.beard).rgb.mul(0.85), bd)); stubble.assign(max(max(br, bd), sc)); env.mulAssign(stubble.mul(0.85).oneMinus()); rim.mulAssign(stubble.mul(0.75).oneMinus());              // (hair throws nothing back as skin does: from behind a cropped head shone like a helmet)
      });
      bend.assign(vec3(pores.sample(u).rg, 0.30));
      If(onHead, () => {                                                                   // pores and furrows, what light gets into them, where skin shines, and the wet of the lips (tools/cook/face_fine.py)
        const half = u.y.sub(0.516832), pu = vec2(hu.x, abs(half).div(0.359)).toVar(), ff = crease(vec2(clamp(pu.x, 0.004, 0.996).mul(0.5).add(0.5), pu.y), 3).rgb.toVar(), lum = smoothstep(0.02, 0.35, c.g);
        bend.assign(vec3(ff.r, select(half.lessThan(0), ff.g.oneMinus(), ff.g), 1.15)); const lit = smoothstep(0.25, 0.98, ff.b).toVar(); c.mulAssign(mix(vec3(0.62, 0.50, 0.46), vec3(1), lit)); pCrease.assign(mix(0.45, 1, lit));
        const spot = (x, y, a, b) => exp(sq(pu.x.sub(x).div(a)).add(sq(pu.y.sub(y).div(b))).negate()), lips = spot(0.766, 0, 0.022, 0.050).toVar(), oil = max(spot(0.46, 0, 0.06, 0.12), max(spot(0.60, 0, 0.04, 0.035), spot(0.60, 0.12, 0.03, 0.05).mul(0.7))).toVar();
        rough.assign(float(0.60).sub(oil.mul(0.13)).sub(lips.mul(0.20)));
        c.mulAssign(mix(vec3(1), vec3(1.05, 0.93, 0.91), max(spot(0.61, 0, 0.03, 0.05), spot(0.65, 0.14, 0.05, 0.06)).mul(lum)));                         // a day in the sun
        const zn = look(AT.zinc).x.mul(max(smoothstep(0.55, 0.75, spot(0.585, 0, 0.055, 0.040)), smoothstep(0.55, 0.75, spot(0.625, 0.125, 0.026, 0.070)))).mul(0.80); c.assign(mix(c, vec3(0.74, 0.73, 0.71), zn)); rough.assign(mix(rough, 0.85, zn));
      }).ElseIf(look(AT.tat).x.greaterThan(0.5), () => {                                     // ink round a forearm
        const left = rest.x.greaterThan(0), arm = select(left, int(6), int(14)), a = REST.element(arm).xyz.toVar(), ax = REST.element(arm.add(1)).xyz.sub(a).toVar(), len = length(ax), d = ax.div(len).toVar(), q = rest.sub(a).toVar(), t = dot(q, d).div(len).toVar(), r = q.sub(d.mul(dot(q, d))).toVar(), e = normalize(cross(d, vec3(0, 0, 1))).toVar(), f = cross(d, e);
        const which = look(AT.tat).y, on = select(left, which.lessThan(1.5), which.greaterThan(0.5)); If(on.and(length(r).lessThan(0.075)).and(t.greaterThan(-0.15)).and(t.lessThan(0.98)), () => {
          const an = atan(dot(r, e), dot(r, f)).div(6.28318).add(0.5), lod = clamp(log2(length(fwidth(rest)).mul(900)), 0, 5), ink = T.sheet.sample(vec2(clamp(t.mul(0.5).add(0.5), 0.505, 0.995), an.mul(0.49).add(0.505))).level(lod).a; c.mulAssign(mix(vec3(1), vec3(0.26, 0.32, 0.36), ink.mul(0.82).mul(smoothstep(0.98, 0.90, t)))); });
      });
      const bag = smoothstep(0.02, 0.45, tint.b).toVar(); c.assign(mix(c, vec3(0.055, 0.010, 0.009), bag)); pCrease.mulAssign(bag.mul(0.85).oneMinus()); skin.mulAssign(bag.oneMinus()); rough.assign(mix(rough, 0.9, tint.b)); env.assign(mix(env, 0.05, smoothstep(0, 0.3, tint.b)));                     // inside the mouth
    }).ElseIf(is(K.SHIRT).or(is(K.PANTS)), () => {
      const shirt = is(K.SHIRT), ku = u.toVar(), cu = vec2(clamp(u.x, 0.001, 0.999).mul(0.5).add(select(shirt, 0, 0.5)), u.y).toVar(), hb = select(shirt, vHow.x, vHow.z).toVar(), hc = select(shirt, vHow.y, vHow.w).toVar(), ct = crease(cu, 0).rgb.mul(max(hb.add(hc).oneMinus(), 0)).add(crease(cu, 1).rgb.mul(hb)).add(crease(cu, 2).rgb.mul(hc)).toVar();
      const print = (pic2) => pic2.sample(ku).grad(ux.mul(turnd), uy.mul(turnd)).rgb;      // (how finely to read is told from the cloth itself: where the picture is turned round, the jump at the edge drew a line of dashes down his thigh)
      If(shirt, () => { If(mirrored.and(ku.y.lessThan(0.87)), () => { const mid = select(ku.y.lessThan(0.639), select(ku.x.lessThan(0.4944), 0.24569, 0.74310), select(ku.x.lessThan(0.394), 0.19397, 0.59483)); ku.x.assign(mid.mul(2).sub(ku.x)); turnd.x.assign(-1); }); c.assign(print(T.shirt));
        // his name and number, printed on his back: flat from behind, on the cloth itself, so that they fold and flutter with it (they were a patch a hair's breadth above it, and the shirt of a man at full speed blew through)
        If(rest.z.lessThan(-0.03).and(abs(rest.x).lessThan(0.1232)).and(rest.y.greaterThan(1.1750)).and(rest.y.lessThan(1.4250)), () => { const nm = T.sheet.sample(vec2(rest.x.mul(select(mirrored, 2.0282, -2.0282)).add(0.25), rest.y.mul(-3.9943).add(5.6927))).toVar(); ink.assign(smoothstep(0.1, 0.9, nm.a)); c.assign(mix(c, nm.rgb.div(max(nm.a, 0.02)).min(1), ink)); });
      }).Else(() => { If(mirrored.and(abs(ku.x.sub(0.1517)).lessThan(0.056)).and(abs(ku.y.sub(0.285)).lessThan(0.045)), () => { ku.x.assign(float(0.3034).sub(ku.x)); turnd.x.assign(-1); }); c.assign(print(T.pants)); });
      const lit = smoothstep(0.0, 0.95, ct.b).toVar(); c.mulAssign(mix(0.82, 1.0, lit)); pCrease.assign(mix(0.50, 1.0, lit)); c.mulAssign(tame(c)); bend.assign(vec3(ct.rg, 1.5)); weave.assign(1);
    }).ElseIf(is(K.SLEEVE), () => { c.assign(look(AT.sleeve).rgb.mul(tint.rgb)); weave.assign(1); })
      .ElseIf(is(K.GEAR), () => {
        const g = floor(tint.g.mul(8).add(0.5)).toVar(), set = floor(aPart.y.add(0.5)).toVar(), pt = look(int(set.mul(7).add(g)).add(AT.gear)).toVar(), gc = pt.rgb.toVar(); rough.assign(pt.w); metal.assign(select(g.equal(2), 0.85, 0)); grain.assign(0.12);
        If(g.equal(6).and(set.greaterThan(1.5)), () => {        // a badge, or the maker's name
          const mu = vec2(select(mirrored, u.x.oneMinus(), u.x), u.y.oneMinus()), mk = T.sheet.sample(select(set.equal(2), mu.mul(vec2(0.2143, 0.5)).add(vec2(0.5, 0)), mu.mul(vec2(0.5, 0.25)).add(vec2(0.5, 0.5)))).toVar();
          mk.a.lessThan(0.5).discard(); gc.assign(mk.rgb);
        });
        If(set.equal(1).and(u.x.greaterThan(0.45)), () => {    // a batsman's glove: how it is stitched and creased, and the maker's name round the strap (tools/cook/gloves.py)
          const strap = g.equal(6), gu = vec2(select(strap.and(mirrored), float(STRAP).sub(u.x), u.x), u.y).toVar(), ln = crease(gu, 3).rgb.toVar();
          If(strap, () => { gc.assign(mix(look(AT.gear + 7 + 3).rgb, vec3(0.80, 0.79, 0.75), smoothstep(0.35, 0.65, ln.b))); rough.assign(0.62); }).Else(() => { gc.mulAssign(mix(0.42, 1.0, ln.b)); pCrease.assign(mix(0.35, 1.0, ln.b)); });
          bend.assign(vec3(ln.rg, 1.15));
        });
        If(set.equal(3).and(g.equal(0)).and(u.x.add(u.y).greaterThan(0.0005)), () => {      // a pad's face: its stitching and leather, what is printed on it and what the ball has left (tools/cook/gear_paint.py)
          const pu = vec2(clamp(select(mirrored, u.x.oneMinus(), u.x), 0.004, 0.996).mul(0.25), u.y).toVar(), ln = crease(pu, 3).rgb.toVar(), pr = crease(pu.add(vec2(0.25, 0)), 3).rgb.toVar();
          gc.assign(mix(gc, look(AT.gear + 3 * 7 + 3).rgb, smoothstep(0.25, 0.75, pr.r))); gc.assign(mix(gc, vec3(0.02, 0.025, 0.03), smoothstep(0.25, 0.75, pr.g)));
          gc.assign(mix(gc, gc.mul(vec3(0.80, 0.34, 0.30)), clamp(float(0.47).sub(pr.b).mul(2), 0, 1).mul(0.75))); gc.assign(mix(gc, vec3(0.34, 0.25, 0.15), clamp(pr.b.sub(0.53).mul(2), 0, 1).mul(0.55)));
          gc.mulAssign(mix(0.45, 1.0, ln.b)); pCrease.assign(ln.b); bend.assign(vec3(select(mirrored, ln.r.oneMinus(), ln.r), ln.g, 1.2));
        });
        const dim = pow(clamp(tint.r, 0.001, 1), select(set.equal(1), 1.7, 1.15)).toVar(); c.assign(gc.mul(mix(0.26, 1.0, dim))); pCrease.mulAssign(mix(0.4, 1.0, dim)); c.mulAssign(tame(c));
        k.assign(select(set.equal(2).or(g.equal(2)), vec4(60, 5, 0.00005, 0), vec4(26, 5, 0.00016, 0))); tone.assign(vec2(0.07, 0.05)); rim.assign(vec4(0.2, 1, 1, 1)); If(set.equal(4).and(g.equal(2)), () => { k.assign(vec4(0)); grain.assign(0); });
      })
      .ElseIf(is(K.EYES), () => {                              // a photographed iris, wet, and a little darker under the lid; blue, green and grey eyes from the brown one
        const e = eyes.sample(u).rgb.toVar(), mx = max(e.r, max(e.g, e.b)).toVar(), mn = min(e.r, min(e.g, e.b)), iris = smoothstep(0.35, 0.7, mx.sub(mn).div(max(mx, 0.02)));
        c.assign(mix(e.mul(vec3(0.80, 0.78, 0.76)), look(AT.iris).rgb.mul(mx.mul(3.2).add(0.25)), iris.mul(smoothstep(0.02, 0.06, mx)))); c.mulAssign(mix(0.45, 1.0, smoothstep(0.55, 0.05, restN.y))); rough.assign(0.12); env.assign(1.1);
      })
      .Else(() => { c.assign(vec3(0.006, 0.0040, 0.0033)); rough.assign(0.8); });               // lashes
    If(weave.greaterThan(0.5), () => { rough.assign(mix(0.9, 0.74, ink)); k.assign(vec4(60, 2.3, mix(0.00016, 0.00005, ink), 0)); tone.assign(vec2(mix(0.08, 0.03, ink), 0.03)); rim.assign(vec4(0.30, 0.9, 0.9, 0.9)); });
    // pores, weave and creases
    const fine = float(0.5).toVar(), broad = float(0.5).toVar();
    If(k.x.greaterThan(0).and(look(AT.misc).x.mul(DETAIL).greaterThan(0.5)), () => {
      const w = abs(restN).toVar(); w.mulAssign(w); w.divAssign(w.x.add(w.y).add(w.z)); const tri = (s) => { const q = rest.mul(s).toVar(); return relief.sample(q.yz).mul(w.x).add(relief.sample(q.xz).mul(w.y)).add(relief.sample(q.xy).mul(w.z)); };
      const a = tri(k.x).toVar(), b = tri(k.y).toVar(); fine.assign(select(weave.greaterThan(0.5), a.b, a.r)); broad.assign(select(weave.greaterThan(0.5), b.a, b.g));
      c.mulAssign(fine.sub(0.5).mul(tone.x).add(broad.sub(0.5).mul(tone.y)).add(1));
    });
    pRough.assign(clamp(rough.add(fine.sub(0.5).mul(grain)).add(stubble.mul(0.3)), 0.05, 1)); pMetal.assign(metal); pEnv.assign(env); pRim.assign(rim); pBend.assign(bend); pHigh.assign(fine.mul(k.z).mul(smoothstep(0.15, 0.5, length(fwidth(rest.mul(k.x)))).oneMinus()));      // (too small to see from here: it would only glitter)
    pSkin.assign(skin);
    return vec4(c, 1);
  })();
  m.normalNode = Fn(() => {
    // a photograph's own relief: its slopes (r, g) bend the surface, without needing tangents
    const n = normalView.toVar(), u = uv(), px = dFdx(positionView).toVar(), py = dFdy(positionView).toVar(), ux = dFdx(u).toVar(), uy = dFdy(u).toVar(), dH = vec2(dFdx(pHigh), dFdy(pHigh)).toVar(), dt = ux.x.mul(uy.y).sub(uy.x.mul(ux.y)).toVar();
    If(pBend.z.greaterThan(0).and(abs(dt).greaterThan(1e-12)), () => { const s = sign(dt), t = sure(px.mul(uy.y).sub(py.mul(ux.y)), vec3(0)).mul(s), b = sure(py.mul(ux.x).sub(px.mul(uy.x)), vec3(0)).mul(s), d = pBend.xy.mul(2).sub(1).mul(pBend.z).toVar(); n.assign(sure(n.add(t.mul(d.x)).sub(b.mul(d.y)), n)); });
    return tilt(n, dH);
  })();
  const sky = vSky.mul(pCrease); m.aoNode = sky; m.roughnessNode = pRough; m.metalnessNode = pMetal; m.envNode = envShare(pEnv);
  m.emissiveNode = diffuseColor.rgb.mul(pRim.yzw).mul(1.6).add(0.02).mul(turned()).mul(pRim.x).mul(AMB).mul(sky);

  // ---- hair and beards that stand off the head: the scalp and the jaw are drawn again in layers, each lifted a little further, and
  // every layer keeps only the hairs long enough to reach it
  const EYE = 1.6779, beardy = part.greaterThan(8.5), lenAt = look(int(select(beardy, AT.bfurLen, AT.furLen))), h = new THREE.MeshStandardNodeMaterial({ roughness: 0.52, metalness: 0, alphaToCoverage: true, envMapIntensity: 0.45 }); h.name = 'hair';      // EYE: how high his eyes are, standing at rest
  const vHigh = varying(float(0), 'vHairHigh');
  h.positionNode = posed((p, n) => {
    const fh = tint.b, P = positionGeometry, L = float(0).toVar(), cd = vec3(0, -1, 0).toVar(), len = lenAt.toVar();
    If(beardy, () => { L.assign(tint.g.mul(len.x)); cd.assign(vec3(P.x.mul(1.5), -1, 0.15)); }).Else(() => {
      const top = smoothstep(EYE + 0.036, EYE + 0.080, P.y.add(P.z.sub(0.03).mul(0.20))).toVar(); L.assign(tint.g.mul(mix(len.y.mul(mix(1.0, smoothstep(EYE - 0.080, EYE + 0.040, P.y), len.z)), len.x, top))); cd.assign(mix(vec3(P.x.mul(4), -1, -0.55), look(AT.comb).xyz, top)); });
    cd.assign(normalize(cd.sub(n.mul(dot(cd, n))).add(1e-5))); p.addAssign(n.mul(L).mul(fh).mul(len.w.mul(fh).mul(-0.45).add(1)).add(cd.mul(L).mul(len.w).mul(fh).mul(fh))); vHigh.assign(fh);
  });
  const pFur = property('float', 'pFur');
  h.colorNode = Fn(() => {
    const P = positionGeometry, hu = uv(), cap = look(AT.cap), fur = look(int(select(beardy, AT.bfurC, AT.furC))).toVar(), curl = fur.w, y = vHigh;
    P.y.greaterThan(cap.x.add(cap.y.mul(P.z.sub(cap.z)))).discard();                       // tucked under the cap
    const su = hu.mul(27).add(vec2(sin(y.mul(7).add(hu.y.mul(60))), cos(y.mul(8).add(hu.x.mul(70)))).mul(curl)).toVar(), st = strand.sample(su).rg.toVar(), odd = strand.sample(su.mul(0.23).add(0.31)).r, clump = strand.sample(vec2(hu.x.mul(3.1), hu.y.mul(9)).add(0.17)).g.toVar(), pu = vec2(hu.x.sub(0.638).div(0.359), abs(hu.y.sub(0.516832)).div(0.359)).toVar();
    const edge0 = float(0).toVar(), line = float(0).toVar(), bk = look(AT.shell).xyz;
    If(beardy, () => { edge0.assign(smoothstep(0.26, 0.80, dot(paintB.sample(pu).bias(2).rgb, bk))); line.assign(smoothstep(0.38, 0.98, dot(paintB.sample(pu).rgb, bk))); }).Else(() => { edge0.assign(smoothstep(0.14, 0.62, paintA.sample(pu).bias(2).b)); line.assign(smoothstep(0.42, 0.98, paintA.sample(pu).b)); });
    const cu = clamp(curl.mul(14), 0, 1), hv = mix(line.mul(0.85).add(select(beardy, 0.18, 0.30)), st.r.mul(1.15), cu.mul(0.60).add(0.22)), ha = hv.mul(odd.mul(0.28).add(clump.mul(0.22)).add(0.72)).mul(edge0).sub(y.mul(0.80)).toVar(); ha.assign(clamp(ha.div(max(fwidth(ha), 0.02)).add(0.5), 0, 1)); ha.lessThan(0.08).discard();
    pFur.assign(line.mul(0.6).add(st.r.mul(0.4)).add(clump.mul(0.8)).mul(0.0007));
    return vec4(fur.rgb.mul(1.25).add(vec3(0.010, 0.008, 0.007)).mul(mix(1.05, y.mul(1.15).add(0.25), smoothstep(0.55, 1.0, edge0))).mul(mix(line, st.g, cu.mul(0.5).add(0.45)).mul(1.5).add(clump.mul(0.55)).add(0.15)), ha);
  })();
  h.normalNode = tilt(normalView, vec2(dFdx(pFur), dFdy(pFur)));
  h.emissiveNode = diffuseColor.rgb.mul(0.9).add(0.012).mul(pow(clamp(abs(dot(normalView, normalize(positionView))), 0, 1).oneMinus(), 2.2).mul(normalView.y.mul(0.45).add(0.55))).mul(0.45).mul(AMB);

  // see-through twins, for a man who stands in the way
  const ghost = (a) => { const g = a.clone(); Object.assign(g, { transparent: true, forceSinglePass: true, depthWrite: true, alphaToCoverage: false, opacityNode: float(0.38), name: a.name + ' (faint)' }); return g; };
  made = { body: m, hair: h, bodyGhost: ghost(m), hairGhost: ghost(h), env: m.envNode }; setReflections(mirror); return made;
}
// whether he reflects his surroundings (on the fast setting there are none)
let mirror = true;
export function setReflections(on) { mirror = on; if (made) for (const k of ['body', 'bodyGhost']) { const e = on ? made.env : null; if (made[k].envNode !== e) { made[k].envNode = e; made[k].needsUpdate = true; } } }
export const Skins = { get body() { return materials().body; }, get hair() { return materials().hair; }, get bodyGhost() { return materials().bodyGhost; }, get hairGhost() { return materials().hairGhost; } };

// ------------------------------------------------------------------ the points of a man: his body with what he has on, for each sort of kit
// (batsman, keeper, fielder, umpire). Only the points that one of his three versions uses are kept.
const stocks = {}; let gearSet = null; const ownKey = (o) => ['sleeves', 'shades', 'shadesUp', 'band'].map((k) => (o[k] ? 1 : 0)).join('');
const STRAP = 2 * (1030 + 126) / 2048;                           // (twice the middle of the strap in the picture: what turns its lettering round)
const PIECES = { cap: 'cap', helmet: 'helmet', hat: 'hat' };
export function stockFor(P, kit) {
  const key = [kit.head || '', kit.pads ? (kit.bat ? 'bat' : 'keep') : '', kit.gloves ? (kit.bat ? 'gloves' : 'gloves2') : ''].join(); if (stocks[key]) return stocks[key];
  if (!gearSet) gearSet = asset.json('asset-gear') || {};
  const A = P.geo.attributes, want = ['skin', 'shirt', 'sleeve', 'pants', 'shoes', 'eyes', 'lashes', 'hair', 'beard'].concat(kit.gloves ? [kit.bat ? 'gloves' : 'gloves2'] : ['hands']), LV = P.lods.length;
  // a batsman's gloves are a piece of their own (tools/cook/gloves.py), held by hand, fingers and wrist; only from far off do the light ones do that came with the body
  const quilted = kit.gloves && kit.bat && gearSet.glove && P.idx.L.tw ? gearSet.glove : null;
  const lists = {}; for (const n of want) lists[n] = P.lods.map((L, l) => { const q = L.groups.filter((g) => P.parts[g.materialIndex] === n); return q.length && !(quilted && n === 'gloves' && l < LV - 1) ? L.index.array.slice(q[0].start, q[0].start + q[0].count) : new Uint16Array(0); });
  if (quilted) { const cuffs = ['L', 'R'].map((s) => { const w = P.P0[P.idx[s].hand]; return [w, P.P0[P.idx[s].farm].clone().sub(w).normalize()]; }), d = new V3(), in_ = (v) => cuffs.some(([w, a]) => { d.set(A.position.getX(v), A.position.getY(v), A.position.getZ(v)).sub(w); const t = d.dot(a); return t < 0.052 && d.length() < 0.25; });       // (the arm inside the cuff is never seen, and must not come through it)
    lists.skin = lists.skin.map((l) => { const o = []; for (let i = 0; i < l.length; i += 3) if (!(in_(l[i]) && in_(l[i + 1]) && in_(l[i + 2]))) o.push(l[i], l[i + 1], l[i + 2]); return new Uint16Array(o); }); }
  const kind = new Uint8Array(A.position.count).fill(255), set = new Uint8Array(A.position.count); for (const n of want) for (const l of lists[n]) for (const v of l) { kind[v] = PART[n]; set[v] = SET[n] || 0; }
  const ids = []; const at = new Int32Array(A.position.count).fill(-1); for (let v = 0; v < kind.length; v++) if (kind[v] !== 255) { at[v] = ids.length; ids.push(v); }
  // the gear, stood where it goes on the resting body and held by one bone
  const gear = [], I = P.idx, qa = new THREE.Quaternion(), mt = new THREE.Matrix4(), up = new V3(), fr = new V3(), sd = new V3(), hold = (n, bone, q, s, opt) => { const g = gearSet[n]; if (g) gear.push({ n, g, bone: P.jointIds.indexOf(bone), q, o: P.P0[bone], s, opt }); };      // opt: only on those who have one
  if (PIECES[kit.head]) hold(PIECES[kit.head], I.head, new THREE.Quaternion(), 2);
  if (kit.pads) for (const s of ['L', 'R']) { up.subVectors(P.P0[I[s].shin], P.P0[I[s].foot]).normalize(); fr.set(0, 0, 1).addScaledVector(up, -up.z).normalize(); sd.crossVectors(up, fr); hold(kit.bat ? 'pad' : 'kpad', I[s].shin, qa.setFromRotationMatrix(mt.makeBasis(sd, up, fr)).clone(), 3); }
  if ((kit.head === 'cap' || kit.head === 'hat') && !kit.pads) { const no = new THREE.Quaternion(); hold('shades', I.head, no, 4, 'shades'); if (kit.head === 'cap') hold('shadesUp', I.head, no, 4, 'shadesUp'); if (!kit.gloves) { hold('bandL', I.L.farm, no, 4, 'band'); hold('bandR', I.R.farm, no, 4, 'band'); } }
  for (const k of ['teethU', 'teethL']) hold(k, I.head, new THREE.Quaternion(), 4);
  if (quilted) for (const side of ['L', 'R']) gear.push({ n: 'glove', g: quilted, side, q: new THREE.Quaternion(), o: new V3(), s: 1, joints: quilted.names.map((n) => { const J = I[side], m = /Hand([A-Z][a-z]+)(\d)$/.exec(n); return m ? P.jointIds.indexOf(J.fingers[['Thumb', 'Index', 'Middle', 'Ring', 'Pinky'].indexOf(m[1])][m[2] - 1]) : /Hand$/.test(n) ? P.jointIds.indexOf(J.hand) : J.tw.f[2]; }) });
  const nb = ids.length; let n = nb; for (const q of gear) { const g = q.g, L = (g.l && g.l.length > 2 ? g.l : [g.i, ...(g.l || [])]).map((s) => new Uint16Array(dec64(s))).concat(q.joints ? [new Uint16Array(0)] : []), m = new Int32Array(g.n).fill(-1); q.ids = []; for (const l of L) for (const v of l) if (m[v] < 0) { m[v] = n++; q.ids.push(v); } q.lods = L.map((l) => l.map((v) => m[v])); if (q.side === 'R') for (const l of q.lods) for (let i = 0; i < l.length; i += 3) { const a = l[i]; l[i] = l[i + 1]; l[i + 1] = a; } }
  if (n > 65535) throw new Error('too many points on a player');
  const S = { key, at, ids, n, gear: [], bodies: new Map(), gearPos: new Float32Array((n - nb) * 3), gearNrm: new Int8Array((n - nb) * 4) }, u16 = (a, i, c) => Math.round(Math.max(0, Math.min(1, a.getComponent(i, c))) * 65535);
  const T = new Uint16Array(n * 2), C = new Uint8Array(n * 4), J = new Uint8Array(n * 4), W = new Uint8Array(n * 4), K4 = new Uint16Array(n * 4);
  ids.forEach((v, i) => { for (let c = 0; c < 2; c++) T[i * 2 + c] = u16(A.uv, v, c); for (let c = 0; c < 4; c++) { C[i * 4 + c] = Math.round(A.color.getComponent(v, c) * 255); J[i * 4 + c] = A.skinIndex.getComponent(v, c); W[i * 4 + c] = Math.round(A.skinWeight.getComponent(v, c) * 255); } K4[i * 4] = kind[v]; K4[i * 4 + 1] = set[v]; });
  const v = new V3(); let o = nb; for (const q of gear) { const g = q.g, P3 = new Int16Array(dec64(g.p)), N3 = new Int8Array(dec64(g.nr)), c2 = new Uint8Array(dec64(g.c)), t2 = g.uv2 ? new Uint16Array(dec64(g.uv2)) : new Uint8Array(dec64(g.uv)), tk = g.uv2 ? 1 : 257, jn = q.joints && new Uint8Array(dec64(g.j)), wn = q.joints && new Uint8Array(dec64(g.w)), sx = q.side === 'R' ? -1 : 1; if (/^teeth/.test(q.n)) S[q.n] = [o, o + q.ids.length];
    for (const k of q.ids) { v.set(P3[k * 3], P3[k * 3 + 1], P3[k * 3 + 2]).multiplyScalar(g.s).applyQuaternion(q.q).add(q.o); const e = o - nb; S.gearPos.set([v.x, v.y, v.z], e * 3); v.set(N3[k * 3], N3[k * 3 + 1], N3[k * 3 + 2]).normalize().applyQuaternion(q.q); S.gearNrm.set([v.x * 127, v.y * 127, v.z * 127], e * 4);
      if (sx < 0) { S.gearPos[e * 3] *= -1; S.gearNrm[e * 4] *= -1; }
      T[o * 2] = sx < 0 && Math.round(c2[k * 2 + 1] / 255 * 8) === 6 ? STRAP * 65535 - t2[k * 2] : t2[k * 2] * tk; T[o * 2 + 1] = t2[k * 2 + 1] * tk; C[o * 4] = c2[k * 2]; C[o * 4 + 1] = c2[k * 2 + 1]; C[o * 4 + 3] = 255; if (jn) for (let c = 0; c < 4; c++) { J[o * 4 + c] = q.joints[jn[k * 4 + c]]; W[o * 4 + c] = wn[k * 4 + c]; } else { J[o * 4] = q.bone; W[o * 4] = 255; } K4[o * 4] = K.GEAR; K4[o * 4 + 1] = q.s; o++; } }
  const attr = (a, w, norm) => new THREE.BufferAttribute(a, w, norm); S.shared = { uv: attr(T, 2, true), color: attr(C, 4, true), skinIndex: attr(J, 4), skinWeight: attr(W, 4, true), aPart: attr(K4, 4, true) };
  const move = (l) => l.map((x) => at[x]), parts = {}; for (const k of want) parts[k] = lists[k].map(move); const kept = {};
  const join = (key2, ls) => kept[key2] || (kept[key2] = (() => { const a = new Uint16Array(ls.reduce((s, l) => s + l.length, 0)); let q = 0; for (const l of ls) { a.set(l, q); q += l.length; } return attr(a, 1); })());
  S.levels = LV; S.index = (l, o2) => join('b' + l + ownKey(o2), want.filter((k) => k !== 'hair' && k !== 'beard' && (k !== 'sleeve' || o2.sleeves)).map((k) => parts[k][l]).concat(gear.filter((q) => !q.opt || o2[q.opt]).map((q) => q.lods[Math.min(l, q.lods.length - 1)])));
  S.fur = (l, o2) => join('h' + l + !!o2.hair + !!o2.beard, (o2.hair ? [parts.hair[l]] : []).concat(o2.beard ? [parts.beard[l]] : []));
  S.sew = () => { if (!Folds.cols) return; for (let i = 0; i < nb; i++) { const f = Folds.cols[ids[i]]; K4[i * 4 + 2] = f ? (f & 0xffff) : 0; K4[i * 4 + 3] = f ? f >> 16 : 0; } S.shared.aPart.needsUpdate = true; }; S.sew();
  return (stocks[key] = S);
}
Folds.sewn = () => { for (const k in stocks) stocks[k].sew(); };          // the table of folds has come: every point of cloth learns its place in it

// ---- his own body: builds and faces (shape keys) worked out once for the whole of him
function faceNormals(pos, ix, out) {                             // which way every point faces, from the triangles round it
  out.fill(0);
  for (let i = 0; i < ix.length; i += 3) {
    const a = ix[i] * 3, b = ix[i + 1] * 3, c = ix[i + 2] * 3, ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2], vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    out[a] += x; out[a + 1] += y; out[a + 2] += z; out[b] += x; out[b + 1] += y; out[b + 2] += z; out[c] += x; out[c + 1] += y; out[c + 2] += z;
  }
  for (let i = 0; i < out.length; i += 3) { const l = Math.hypot(out[i], out[i + 1], out[i + 2]) || 1; out[i] /= l; out[i + 1] /= l; out[i + 2] /= l; }
  return out;
}
const round = new THREE.Sphere(new V3(0, 1, 0), 2.6); let scratch = null, full = null;
export function shapeOf(P, shape) {                               // every point of the full model in this shape: { pos, nrm }, good until the next call
  const A = P.geo.attributes, src = A.position, n = src.count, ix = P.geo.index.array;
  if (!P.pos0) { P.pos0 = new Float32Array(n * 3); P.nrm0 = new Float32Array(n * 3); for (let i = 0; i < n; i++) { P.pos0.set([src.getX(i), src.getY(i), src.getZ(i)], i * 3); P.nrm0.set([A.normal.getX(i), A.normal.getY(i), A.normal.getZ(i)], i * 3); } P.fn0 = faceNormals(P.pos0, ix, new Float32Array(n * 3)); scratch = { pos: new Float32Array(n * 3), nrm: new Float32Array(n * 3), f: new Float32Array(n * 3) }; full = null; }
  if (full && full.shape === shape) return full; const { pos, nrm, f } = scratch; pos.set(P.pos0);
  if (shape && P.morphs) for (const k in shape) { const m = P.morphs[k], w = shape[k]; if (!m || !w) continue; const s = m.scale * w, n1 = m.own || m.idx.length; for (let q = 0; q < n1; q++) { const o = m.idx[q] * 3; pos[o] += m.d[q * 3] * s; pos[o + 1] += m.d[q * 3 + 1] * s; pos[o + 2] += m.d[q * 3 + 2] * s; } }
  if (shape) for (const a of P.layers || []) for (let v = 0; v < a.ids.length; v++) { const i = a.ids[v] * 3, x = pos[i] - P.pos0[i], y = pos[i + 1] - P.pos0[i + 1], z = pos[i + 2] - P.pos0[i + 2]; if (x || y || z) for (let l = 0, o = (a.start + v) * 3; l < a.layers; l++, o += a.ids.length * 3) { pos[o] += x; pos[o + 1] += y; pos[o + 2] += z; } }     // hair and beard go where the skin under them goes
  faceNormals(pos, ix, f); for (let i = 0; i < n * 3; i += 3) { const x = P.nrm0[i] + f[i] - P.fn0[i], y = P.nrm0[i + 1] + f[i + 1] - P.fn0[i + 1], z = P.nrm0[i + 2] + f[i + 2] - P.fn0[i + 2], l = 1 / (Math.hypot(x, y, z) || 1); nrm[i] = x * l; nrm[i + 1] = y * l; nrm[i + 2] = z * l; }
  return (full = { shape, pos, nrm });
}
function jawOf(P) {                                               // a point of the upper and one of the lower lip, and which way the lower one goes in a shout
  if (P.jaw !== undefined) return P.jaw; const m = P.morphs && P.morphs.shout; if (!m || !P.pos0) return null;
  const A = P.pos0, find = (y) => { let b = -1, e = 9; for (let q = 0; q < (m.own || m.idx.length); q++) { const v = m.idx[q], d = Math.hypot(A[v * 3], A[v * 3 + 1] - y, A[v * 3 + 2] - 0.160); if (d < e) { e = d; b = q; } } return b; }, u = find(1.609), l = find(1.598), s = m.scale;
  return (P.jaw = { up: m.idx[u], lo: m.idx[l], d: [0, m.d[l * 3 + 1] * s * 0.92, m.d[l * 3 + 2] * s * 0.92] });
}
export function bodyFor(P, S, shape) {
  const key = shape || P; let B = S.bodies.get(key); if (B) { S.bodies.delete(key); S.bodies.set(key, B); return B; }
  const { pos: p, nrm: q } = shapeOf(P, shape), nb = S.ids.length, pos = new Float32Array(S.n * 3), nrm = new Int8Array(S.n * 4);
  S.ids.forEach((v, i) => { for (let c = 0; c < 3; c++) { pos[i * 3 + c] = p[v * 3 + c]; nrm[i * 4 + c] = q[v * 3 + c] * 127; } }); pos.set(S.gearPos, nb * 3); nrm.set(S.gearNrm, nb * 4);
  // his teeth go where his own mouth is, and the lower ones with his jaw (human.js, express)
  const jaw = jawOf(P), low = S.teethL; for (const [r, v] of [[S.teethU, jaw && jaw.up], [low, jaw && jaw.lo]]) if (r && v !== undefined && v >= 0) for (let i = r[0]; i < r[1]; i++) for (let c = 1; c < 3; c++) pos[i * 3 + c] += p[v * 3 + c] - P.pos0[v * 3 + c];
  const pa = new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage), na = new THREE.BufferAttribute(nrm, 4, true), made2 = {};
  const geo = (k, index) => made2[k] || (made2[k] = (() => { const g = new THREE.BufferGeometry(); g.setAttribute('position', pa); g.setAttribute('normal', na); for (const a in S.shared) g.setAttribute(a, S.shared[a]); g.setIndex(index); g.boundingSphere = round; return g; })());
  B = { pos: pa, base: pos.slice(), jaw: low && jaw ? { from: low[0] * 3, to: low[1] * 3, d: jaw.d } : null, face: '', at: S.at, body: (l, o) => geo('b' + l + ownKey(o), S.index(l, o)), fur: (l, o) => geo('h' + l + !!o.hair + !!o.beard, S.fur(l, o)), dispose() { for (const k in made2) made2[k].dispose(); } };
  S.bodies.set(key, B); if (S.bodies.size > 40) { const [k0, old] = S.bodies.entries().next().value; S.bodies.delete(k0); old.dispose(); }
  return B;
}
// the three meshes of a man: what is seen, his hair, and what throws his shadow
export function meshes(skel, userData, geo) {
  const mk = (m) => { const o = new THREE.SkinnedMesh(geo, m); o.bind(skel, new THREE.Matrix4()); o.boundingSphere = round; o.userData = userData; return o; };
  const body = mk(Skins.body), hair = mk(Skins.hair), shadow = mk(Skins.body); body.frustumCulled = hair.frustumCulled = false; body.receiveShadow = hair.receiveShadow = true; shadow.castShadow = true; shadow.layers.set(CASTERS); return { body, hair, shadow };
}

// ------------------------------------------------------------------ the bat (its shape: tools/cook/cook_bat.py) wears a skin painted here: willow, a rubber grip with a band in the
// side's colour, and the game's own sticker. Left half of the picture is the face, right half the back; the knob is at the top.
const batSkins = {}, WOOD = 0.325;                                // the handle is this much of its length
function paintBat(cv, trim) {
  const g = cv.getContext('2d'), W = 128, H = 512, hy = Math.round(H * WOOD), k = cv.height / H; g.setTransform(k, 0, 0, k, 0, 0);
  const c = new THREE.Color(trim), ink = 0.3 * c.r + 0.59 * c.g + 0.11 * c.b > 0.3 ? '#12211b' : '#f6f2e4';
  for (let side = 0; side < 2; side++) {
    g.save(); g.translate(side * W, 0); g.beginPath(); g.rect(0, 0, W, H); g.clip();
    const wood = g.createLinearGradient(0, 0, W, 0); wood.addColorStop(0, '#d6bd88'); wood.addColorStop(0.5, side ? '#e1cb9a' : '#ebd9ab'); wood.addColorStop(1, '#d6bd88'); g.fillStyle = wood; g.fillRect(0, 0, W, H);
    // growth rings, seen as straight lines from splice to toe: eight or nine good ones across the face, finer ones between
    for (let i = 0; i < 10; i++) { const x = 9 + i * 12.4 + Math.sin(i * 2.3) * 2; g.strokeStyle = 'rgba(134,92,44,' + (0.20 + 0.12 * Math.sin(i * 1.7)) + ')'; g.lineWidth = 0.9; g.beginPath(); g.moveTo(x, hy); g.bezierCurveTo(x + 1.2 * Math.sin(i), hy + 110, x - 1.1 * Math.cos(i * 1.3), hy + 230, x + 1.6 * Math.sin(i * 0.7), H); g.stroke(); }
    for (let i = 0; i < 46; i++) { const x = 3 + (i * 37.7) % 122; g.strokeStyle = 'rgba(150,108,58,' + (0.04 + (i % 5) * 0.014) + ')'; g.lineWidth = 0.45 + (i % 3) * 0.3; g.beginPath(); g.moveTo(x, hy); g.bezierCurveTo(x + (i % 4) - 1.5, hy + 110, x - (i % 3) + 1, hy + 230, x + (i % 5) - 2, H); g.stroke(); }
    for (let i = 0; i < 90; i++) { g.fillStyle = 'rgba(122,82,40,0.10)'; g.fillRect((i * 53.3) % W, hy + (i * 97.1) % (H - hy), 0.7, 5 + (i % 6) * 3); }
    // where the ball has been: round smudges, thickest in the middle of the bat, and a few along the edges
    if (side === 0) for (let i = 0; i < 22; i++) { const a = (i * 0.618034) % 1, b = (i * 0.414214 + 0.13) % 1, x = W / 2 + (a - 0.5) * (i < 16 ? 70 : 112), y = hy + 205 + (b - 0.5) * (i < 16 ? 150 : 270) + 9 * Math.sin(i * 5.1), r = 5.5 + (i * 7 % 5) * 0.85, k = 0.045 + (i * 3 % 7) * 0.011, q = g.createRadialGradient(x, y, r * 0.2, x, y, r); q.addColorStop(0, 'rgba(116,58,44,' + k * 0.7 + ')'); q.addColorStop(0.7, 'rgba(116,58,44,' + k + ')'); q.addColorStop(1, 'rgba(116,58,44,0)'); g.fillStyle = q; g.beginPath(); g.ellipse(x, y, r, r * (1 + (i % 3) * 0.16), 0, 0, 7); g.fill(); }
    // sticker
    g.fillStyle = trim;
    if (side === 0) {
      g.beginPath(); g.moveTo(14, hy + 14); g.lineTo(W - 14, hy + 14); g.lineTo(W - 14, hy + 92); g.lineTo(14, hy + 118); g.closePath(); g.fill();
      g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 30px ' + FAM; g.fillText('TOP', W / 2, hy + 36); g.font = '800 17px ' + FAM; g.fillText('OF OFF', W / 2, hy + 62); g.fillStyle = trim; g.fillRect(14, hy + 128, W - 28, 5);
    } else {
      g.beginPath(); g.moveTo(34, hy + 22); g.lineTo(W - 34, hy + 22); g.lineTo(W - 34, hy + 236); g.lineTo(W / 2, hy + 262); g.lineTo(34, hy + 236); g.closePath(); g.fill();
      g.save(); g.translate(W / 2, hy + 132); g.rotate(-Math.PI / 2); g.fillStyle = ink; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 44px ' + FAM; g.fillText('TOP OF OFF', 0, 2, 200); g.restore();
    }
    // the splice: the cane goes down into the blade in a long point
    g.strokeStyle = 'rgba(96,62,28,0.55)'; g.lineWidth = 1; g.beginPath(); g.moveTo(W / 2 - 20, hy + 2); g.lineTo(W / 2, hy + 92); g.lineTo(W / 2 + 20, hy + 2); g.stroke();
    // grip: rubber, ribbed all the way round, and the band
    g.fillStyle = '#20262c'; g.fillRect(0, 0, W, hy); for (let y = -30; y < hy; y += 6) { g.strokeStyle = 'rgba(255,255,255,0.055)'; g.lineWidth = 2; g.beginPath(); g.moveTo(0, y); g.lineTo(W, y + 26); g.stroke(); } g.fillStyle = trim; g.fillRect(0, hy - 34, W, 10); g.fillStyle = '#11161a'; g.fillRect(0, hy - 5, W, 5);
    g.restore();
  }
}
function batSkin(trim) { if (batSkins[trim]) return batSkins[trim]; const cv = document.createElement('canvas'); cv.width = 512; cv.height = 1024; paintBat(cv, trim); const t = new THREE.CanvasTexture(cv); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return (batSkins[trim] = t); }
// its relief, worked out once: which way the surface leans (r, g), how rough it is (b), and where it is lacquered (a: the stickers)
function batRelief() {
  const W = 512, H = 1024, h = new Float32Array(W * H), R = new Uint8Array(W * H * 4), hy = WOOD, fr = (x) => x - Math.floor(x), noise = (i) => fr(Math.sin(i * 127.1 + 11.7) * 43758.5453);
  const ring = new Float32Array(W); for (let x = 0; x < W; x++) { const u = (x % 256) / 256; let a = 0; for (let i = 0; i < 10; i++) { const d = (u * 128 - (9 + i * 12.4 + Math.sin(i * 2.3) * 2)) / 1.1; a -= Math.exp(-d * d) * 0.55; } ring[x] = a; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const u = (x % 256) / 256, v = y / H, o = y * W + x, back = x >= 256; let z, r, lac = 0;
    if (v < hy) { const t = fr((v * 512 - u * 26) / 6), rib = Math.min(1, Math.min(t, 1 - t) * 5); z = rib * 1.7; r = 0.86 - 0.10 * rib; }          // ribs of rubber
    else { const wob = Math.sin(v * 9 + u * 3) * 1.5, X = Math.max(0, Math.min(255, Math.round((x % 256) + wob))); z = ring[X] + 0.22 * noise(X * 3 + (back ? 700 : 0)) + 0.10 * noise(X + Math.floor(y / 14) * 57); r = 0.66 + 0.08 * noise(Math.floor(X / 2) + 31) - 0.05 * ring[X];
      const q = u * 128, w = v * 512 - hy * 512; if (!back ? q > 14 && q < 114 && w > 14 && w < 118 - (q - 14) * 0.26 : q > 34 && q < 94 && w > 22 && w < 236) { z = 0.75 + 0.02 * z; r = 0.34; lac = 1; } }
    h[o] = z; R[o * 4 + 2] = r * 255; R[o * 4 + 3] = lac * 255;
  }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const o = y * W + x, s = x >= 256 ? 256 : 0, l = h[y * W + s + Math.max(0, x - s - 1)], r = h[y * W + s + Math.min(255, x - s + 1)], a = h[Math.max(0, y - 1) * W + x], b = h[Math.min(H - 1, y + 1) * W + x]; R[o * 4] = Math.max(0, Math.min(255, 128 + (l - r) * 60)); R[o * 4 + 1] = Math.max(0, Math.min(255, 128 + (a - b) * 60)); }
  const t = new THREE.DataTexture(R, W, H); t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true; return t;
}
let willow = null, batUv = null; const batMats = {};
export function batMat(trim, faint) {
  if (!willow) {
    // (a left-hander is drawn as a mirror image, and so is his bat: its lettering is turned back round, face and back each within its own half)
    batUv = Fn(() => { const u = uv(); return vec2(select(determinant(modelWorldMatrix).lessThan(0), select(u.x.lessThan(0.5), 0.5, 1.5).sub(u.x), u.x), u.y); })();
    const rel = uniformTexture(batRelief()), at = rel.sample(batUv), n = at.xy.mul(2).sub(1).toVar();
    willow = new THREE.MeshPhysicalNodeMaterial({ metalness: 0 }); willow.name = 'bat';                  // bare willow is matt: only the stickers, and the oil in the grain, shine at all
    willow.normalNode = normalMap(vec3(n, sqrt(max(dot(n, n).oneMinus(), 0.05))).mul(0.5).add(0.5), vec2(0.55, 0.55)); willow.roughnessNode = at.z; willow.clearcoatNode = at.w.mul(0.65); willow.clearcoatRoughnessNode = float(0.22);
  }
  const key = trim + (faint ? '*' : ''); if (batMats[key]) return batMats[key]; const m = willow.clone(); m.colorNode = texture(batSkin(trim), batUv); if (faint) Object.assign(m, { transparent: true, opacity: 0.38, forceSinglePass: true }); return (batMats[key] = m);
}
