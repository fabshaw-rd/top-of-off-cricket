// The bowl round the field: terraced stands with seats, aisles and tunnels, a mid-level of glass and screens, a
// cantilevered roof, trees and a skyline where the stands are low. Built for each ground from a short description.
import * as THREE from 'three';
import { F } from '../core/util.js';
import { thin } from './kit.js';
import { join, melt } from './onepiece.js';
import * as Stands from './stands.js';
import * as Far from './far.js';

const A = F.BOUND_A, B = F.BOUND_B;            // everything is built for the standard ground, then stretched (world.js)
const SCREEN_D = 5.62;                       // how far behind the rope the sight screens stand
const SPONSORS = ['KESTREL AIR', 'NORDVIK', 'ZAPPO COLA', 'AURUM BANK', 'TERRA TYRES', 'VOLTA', 'BLUE HERON', 'MERIDIAN', 'KITE MOBILE', 'SOLARA'];
const TAU = Math.PI * 2, AISLES = 30;
const LO = { d0: 7.1, y0: 1.95, d1: 24.6, y1: 12.25, rows: 21 }, HI = { d0: 25.6, y0: 16.35, d1: 42.6, y1: 30.7, rows: 20 };
const LOWROWS = 11, ROOF = { in: 24, out: 47, yIn: 42, yOut: 37.5 };
// gaps: [where, half its width] in radians round from the +x side: there the stand is a single open terrace
const LAYOUT = {
  // far: which horizon lies beyond it (far.js); wood: what grows behind the low stands, how thick and how tall
  standard: { far: 'city', wood: [['plane', 'lime', 'plane'], 60, 12, 9], gaps: [[2.55, 0.52]], seat: '#3f6f9e', seat2: '#e8e6dc', back: 'city', steel: '#e9ecee' },
  bowl: { gaps: [], seat: '#27496b', seat2: '#c9a640', back: 'city', steel: '#d8dde1' },
  harbour: { far: 'sea', gaps: [[0.35, 0.62], [3.6, 0.42]], seat: '#1f7f8c', seat2: '#eef0ec', back: 'sea', steel: '#f1f3f2' },
  mound: { far: 'town', wood: [['plane', 'lime', 'plane', 'lime'], 62, 12, 11], gaps: [[2.9, 0.85], [0.1, 0.8]], seat: '#8c2f34', seat2: '#e9e2d0', back: 'trees', steel: '#e6e3da' },
  fort: { far: 'coast', wood: [['gum', 'plane', 'gum'], 26, 10, 7], gaps: [[2.3, 0.45]], seat: '#c8742f', seat2: '#e9dcc0', back: 'desert', steel: '#e8dcc6' },
  national: { gaps: [], seat: '#2d6b45', seat2: '#efeee6', back: 'city', steel: '#e2e6e4' },
  mountain: { far: 'mountain', wood: [['pine', 'gum', 'pine', 'plane'], 46, 12, 9], gaps: [[2.75, 0.75], [5.6, 0.4]], seat: '#5a4b86', seat2: '#e7e5ee', back: 'hills', steel: '#e4e7ea' },
};
// what the stands are called (all made up), and which ground has a pavilion in which gap, and what it is built of
const NAMES = {
  standard: ['North Stand', 'Kestrel Air Stand', 'Mill Road End', 'Members'], bowl: ['Harbour Tier', 'Aurum Bank Stand', 'City End', 'The Gallery'],
  harbour: ['Lighthouse End', 'Dockside', 'Nordvik Stand', 'Ferry Road End'], mound: ['The Mound', 'Oak Stand', 'Orchard End', 'Members'],
  fort: ['Citadel End', 'Bazaar Stand', 'Old Gate End', 'Volta Stand'], national: ['East Tier', 'Zappo Cola Stand', 'Railway End', 'West Tier'], mountain: ['Ridge End', 'Cedar Stand', 'Valley End', 'Snowline'],
};
const PAV = { standard: { gap: 0, wall: '#d9cdb4', roof: '#7a3b2c', trim: '#f4f1e8' }, mound: { gap: 0, wall: '#b06a4a', roof: '#4b5a52', trim: '#f4f1e8' }, fort: { gap: 0, wall: '#cfa77a', roof: '#8a4a2c', trim: '#f3e6cd' }, mountain: { gap: 0, wall: '#e6e3da', roof: '#3d5a52', trim: '#5f6f45' } };
const angd = (a, b) => Math.abs(((a - b + Math.PI) % TAU + TAU) % TAU - Math.PI);
const inGap = (L, th, m) => L.gaps.some((g) => angd(th, g[0]) < g[1] + (m || 0));

function builder() {
  const pos = [], nor = [], col = [], uv = [], idx = [];
  const c = new THREE.Color();
  return {
    // one quad: four corners [x,y,z], a normal, a shade per corner, and texture coordinates
    quad(p, n, sh, t, tint) {
      const k = pos.length / 3; c.set(tint || '#fff');
      for (let i = 0; i < 4; i++) { pos.push(...p[i]); nor.push(...n); const s = sh[i]; col.push(c.r * s, c.g * s, c.b * s); uv.push(...(t ? t[i] : [0, 0])); }
      // wind it to face the way its normal points, or two-sided lighting would turn the normal round
      const a = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], b = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
      const f = (a[1] * b[2] - a[2] * b[1]) * n[0] + (a[2] * b[0] - a[0] * b[2]) * n[1] + (a[0] * b[1] - a[1] * b[0]) * n[2];
      if (f >= 0) idx.push(k, k + 1, k + 2, k, k + 2, k + 3); else idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
    },
    mesh(mat) {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
      const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; return m;
    },
  };
}

// clumps of leaves, all in one piece: balls, each knocked out of shape in its own way
function foliage(places) {
  const ball = new THREE.IcosahedronGeometry(1, 1).attributes.position, at = new Map(), V = [], F = []; for (let i = 0; i < ball.count; i++) { const p = [ball.getX(i), ball.getY(i), ball.getZ(i)], k = p.map((x) => x.toFixed(4)).join(); if (!at.has(k)) { at.set(k, V.length); V.push(p); } F.push(at.get(k)); }
  const n = V.length, P = new Float32Array(places.length * n * 3), N = new Float32Array(places.length * n * 3), I = new Uint32Array(places.length * F.length), v = new THREE.Vector3(), nm = new THREE.Matrix3();
  places.forEach((m, j) => { const e = m.elements; nm.getNormalMatrix(m); V.forEach((p, i) => { const s = 1 + 0.16 * Math.sin(p[0] * 7 + e[12]) * Math.sin(p[1] * 6 + e[14]) + 0.10 * Math.sin(p[2] * 13 + p[0] * 9); v.set(p[0] * s, p[1] * s, p[2] * s).applyMatrix4(m).toArray(P, (j * n + i) * 3); v.fromArray(p).applyMatrix3(nm).normalize().toArray(N, (j * n + i) * 3); }); F.forEach((f, i) => { I[j * F.length + i] = j * n + f; }); });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 3)); g.setIndex(new THREE.BufferAttribute(I, 1)); return g;
}

// steel: things that stand there on every ground, to be melted in with the concrete: [always, only where there are floodlight towers]
function build(key, A, B, T, steel) {
  const L = LAYOUT[key] || LAYOUT.standard, G = new THREE.Group(), made = Stands.ready(key);     // (made: the stands and the pavilion come from Blender, stands.js; what is lettered, lit up or grows is still built here)
  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }, o));
  const conc = builder(), seats = builder(), glass = builder(), ribbon = builder(), roof = builder(), dark = builder(), lite = builder();
  const N = 168, P = (th, d, y) => [(A + d) * Math.cos(th), y, (B + d) * Math.sin(th)];
  let arc = 0;
  // the angle steps land exactly on the edges of the gaps
  const ths = []; for (let i = 0; i <= N; i++) ths.push(i / N * TAU);
  for (const g of L.gaps) for (const s of [-1, 1]) { const e = ((g[0] + s * g[1]) % TAU + TAU) % TAU; let b = 0; for (let i = 1; i < N; i++) if (Math.abs(ths[i] - e) < Math.abs(ths[b] - e)) b = i; ths[b] = e; }
  const band = (B_, t0, t1, d0, y0, d1, y1, s0, s1, tint, u) => {
    const m = (t0 + t1) / 2, ox = Math.cos(m), oz = Math.sin(m), dd = d1 - d0, dy = y1 - y0, l = Math.hypot(dd, dy) || 1;
    // facing in towards the middle and up
    let n = [-dy / l * ox, dd / l, -dy / l * oz]; if (dd < 0 || (dd === 0 && dy < 0)) n = [-n[0], -n[1], -n[2]];
    B_.quad([P(t0, d0, y0), P(t1, d0, y0), P(t1, d1, y1), P(t0, d1, y1)], n, [s0, s0, s1, s1], u && [[u[0], u[2] || 0], [u[1], u[2] || 0], [u[1], u[3] || 1], [u[0], u[3] || 1]], tint);
  };
  const tier = (T0, t0, t1, rows, ao, u0, u1) => {
    const dd = (T0.d1 - T0.d0) / T0.rows, dy = (T0.y1 - T0.y0) / T0.rows;
    for (let r = 0; r < rows; r++) {
      const d = T0.d0 + dd * r, y = T0.y0 + dy * r - 0.32, k = ao(r / T0.rows);
      band(conc, t0, t1, d, y - dy, d, y, 0.42 * k, 0.8 * k, '#b4b3ac');              // riser
      band(conc, t0, t1, d, y, d + dd, y, 0.85 * k, 0.45 * k, '#b4b3ac');             // tread
      const block = Math.floor(((t0 + t1) / 2) / TAU * AISLES);
      band(seats, t0, t1, d + dd * 0.62, y + 0.06, d + dd * 0.70, y + 0.86, 0.6 * k, 1.0 * k, (block % 5 === 2) ? L.seat2 : L.seat, [u0 / 0.52, u1 / 0.52]);
    }
  };
  for (let i = 0; i < N; i++) {
    const t0 = ths[i], t1 = ths[i + 1], tm = (t0 + t1) / 2, len = Math.hypot((A + 15) * (Math.cos(t1) - Math.cos(t0)), (B + 15) * (Math.sin(t1) - Math.sin(t0)));
    const u0 = arc, u1 = arc + len; arc = u1;
    const gap = inGap(L, tm);
    if (made) { if (!gap) band(ribbon, t0, t1, 21.36, 14.86, 21.36, 16.05, 1, 1, '#ffffff', [u0 / 46, u1 / 46]); continue; }
    band(conc, t0, t1, 4.75, 0.0, 6.5, 0.0, 0.5, 0.4, '#8d9088');                      // the track behind the boards
    band(conc, t0, t1, 6.5, 0.0, 6.5, 1.65, 0.35, 0.8, '#39434b');
    band(conc, t0, t1, 6.5, 1.65, 7.1, 1.65, 0.8, 0.6, '#c9c8c0');
    tier(LO, t0, t1, gap ? LOWROWS : LO.rows, gap ? () => 1 : (x) => 1 - 0.62 * Math.pow(Math.max(0, (x - 0.45) / 0.55), 1.3), u0, u1);
    if (gap) {
      const d = LO.d0 + (LO.d1 - LO.d0) * LOWROWS / LO.rows, y = LO.y0 + (LO.y1 - LO.y0) * LOWROWS / LO.rows - 0.32;
      band(conc, t0, t1, d, y, d + 3.2, y, 0.9, 0.9, '#bdbcb4'); band(conc, t0, t1, d + 3.2, y, d + 3.2, y + 1.1, 0.7, 0.9, L.steel); band(conc, t0, t1, d + 3.3, y + 1.1, d + 3.3, 0, 0.7, 0.5, '#a5a69f');
      continue;
    }
    // the middle: a dark concourse, boxes behind glass, a run of screens, and the lip of the tier above
    band(dark, t0, t1, 24.9, 11.6, 24.9, 12.9, 0.35, 0.2, '#30383f');
    band(glass, t0, t1, 24.7, 12.8, 24.7, 14.9, 1, 1, '#ffffff', [u0 / 3.2, u1 / 3.2]);
    band(conc, t0, t1, 24.4, 12.55, 24.4, 12.85, 0.9, 0.9, L.steel);
    band(conc, t0, t1, 21.4, 14.75, 24.8, 14.9, 0.3, 0.22, '#8d918f');                  // soffit over the back rows
    band(ribbon, t0, t1, 21.4, 14.85, 21.4, 16.05, 1, 1, '#ffffff', [u0 / 46, u1 / 46]);
    band(conc, t0, t1, 21.35, 16.05, 25.6, 16.05, 0.9, 0.55, '#c3c2ba');
    band(conc, t0, t1, 21.3, 16.05, 21.3, 16.25, 1, 1, L.steel);
    tier(HI, t0, t1, HI.rows, (x) => 0.92 - 0.55 * Math.pow(x, 1.2), u0, u1);
    band(dark, t0, t1, 43, 30.2, 43.2, 37.5, 0.5, 0.18, '#59636a');
    band(conc, t0, t1, 46.8, 37.4, 46.8, 0, 0.9, 0.5, L.steel);
    // roof: a thin wing, pale on top, ribbed and dim beneath, with a deep front edge
    const uu = [u0 / 3.1, u1 / 3.1];
    const rIn = ROOF.in + 6.5, yR = ROOF.yIn + (ROOF.yOut - ROOF.yIn) * 6.5 / (ROOF.out - ROOF.in);
    band(lite, t0, t1, ROOF.in, ROOF.yIn, rIn, yR, 0.95, 0.80, '#dfe9ee', uu);
    band(roof, t0, t1, rIn, yR, ROOF.out, ROOF.yOut, 0.30, 0.20, '#b9c0c4', uu);
    band(conc, t0, t1, ROOF.in, ROOF.yIn + 1.3, ROOF.out, ROOF.yOut + 0.8, 1, 0.9, L.steel);
    band(conc, t0, t1, ROOF.in - 0.05, ROOF.yIn - 0.1, ROOF.in - 0.05, ROOF.yIn + 1.35, 0.85, 1, L.steel);
  }
  // close off the ends of the big stands where they meet a gap
  if (!made) for (const g of L.gaps) for (const s of [-1, 1]) {
    const th = g[0] + s * g[1], n = [s * Math.sin(th), 0, -s * Math.cos(th)];
    const cap = (pts, sh, tint) => conc.quad(pts.map((p) => P(th, p[0], p[1])), n, sh, null, tint);
    cap([[16.2, 0], [46.8, 0], [46.8, 12.3], [24.6, 12.3]], [0.5, 0.5, 0.8, 0.8], '#b9b8b0'); cap([[21.4, 14.8], [46.8, 14.8], [46.8, 37], [43, 31]], [0.7, 0.6, 0.9, 0.9], '#c6c5bd');
    cap([[24.6, 12.3], [46.8, 12.3], [46.8, 14.8], [24.6, 14.8]], [0.6, 0.6, 0.6, 0.6], '#6d757a');
  }
  if (made) G.add(Stands.build(key)); else G.add(conc.mesh(std({ roughness: 0.95 })), dark.mesh(std({ roughness: 1 })));
  if (!made) G.add(seats.mesh(std({ map: T.seat, alphaTest: 0.4, roughness: 0.55 })));
  const gm = std({ color: '#ffffff', map: T.glass, roughness: 0.18, metalness: 0.2, emissive: '#ffe2b0', emissiveMap: T.glassGlow, emissiveIntensity: 0.5 }); if (!made) G.add(glass.mesh(gm));
  G.add(ribbon.mesh(T.ribbonMat));
  if (!made) G.add(roof.mesh(std({ map: T.rib, roughness: 0.7 })));
  const lm = std({ map: T.rib, roughness: 0.5, transparent: true, opacity: 0.72, emissive: '#c9dcea', emissiveIntensity: 0.16, depthWrite: false }); if (!made) G.add(lite.mesh(lm));
  // the names of the stands, in letters as tall as a man and a half along the back wall under the roof
  const names = NAMES[key] || NAMES.standard, words = [], letters = builder();
  const sign = (text, th, d, y0, y1, w) => {
    const n = 14, half = w / 2 / Math.hypot((A + d) * Math.sin(th), (B + d) * Math.cos(th)), row = words.push(text) - 1;
    for (let i = 0; i < n; i++) band(letters, th - half + 2 * half * i / n, th - half + 2 * half * (i + 1) / n, d, y0, d, y1, 1, 1, '#ffffff', [i / n, (i + 1) / n, 1 - (row + 0.99) / 4, 1 - (row + 0.01) / 4]);
  };
  [Math.PI / 2, 0, -Math.PI / 2, Math.PI].forEach((th, i) => { let a = th; for (let k = 0; k < 7 && inGap(L, a, 0.26); k++) a += (k % 2 ? 1 : -1) * 0.13 * (k + 1); if (!inGap(L, a, 0.2)) sign(names[i], a, 42.7, 32.4, 35.4, 30); });
  const signM = new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, color: '#ffffff' });
  if (words.length) {                                              // the four names on one sheet
    const cv = document.createElement('canvas'); cv.width = 1024; cv.height = 512; const g = cv.getContext('2d');
    const paint = () => { g.clearRect(0, 0, 1024, 512); g.fillStyle = '#ffffff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '900 112px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; words.forEach((w, i) => { const t = w.toUpperCase().split('').join('\u200a'), m = g.measureText(t).width; g.save(); g.translate(512, 70 + i * 128); g.scale(Math.min(1.5, 980 / m), 1); g.fillText(t, 0, 0); g.restore(); }); };
    paint(); const tx = signM.map = new THREE.CanvasTexture(cv); tx.userData.own = true; tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; if (document.fonts && document.fonts.ready) document.fonts.ready.then(() => { paint(); tx.needsUpdate = true; });
    const m = letters.mesh(signM); m.renderOrder = 1; G.add(m);
  }

  // instances: stair flights, tunnels, roof trusses, columns, lamps
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
  const inst = (geo, mat, list) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); im.matrixAutoUpdate = false; G.add(im); return im; };
  const place = (th, d, y, tilt, sx, sy, sz) => { const p = P(th, d, y); e.set(tilt || 0, Math.atan2(-Math.cos(th) * (B + d), -Math.sin(th) * (A + d)) , 0, 'YXZ'); return m4.clone().compose(v.set(p[0], p[1], p[2]), q.setFromEuler(e), s3.set(sx || 1, sy || 1, sz || 1)); };
  const box = new THREE.BoxGeometry(1, 1, 1), plain = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r === undefined ? 0.9 : r, metalness: m || 0 });
  const stairs = [], mouths = [], frames = [];
  const slopeL = Math.hypot(LO.d1 - LO.d0, LO.y1 - LO.y0), aL = Math.atan2(LO.y1 - LO.y0, LO.d1 - LO.d0), slopeH = Math.hypot(HI.d1 - HI.d0, HI.y1 - HI.y0), aH = Math.atan2(HI.y1 - HI.y0, HI.d1 - HI.d0);
  for (let i = 0; i < AISLES && !made; i++) {
    const th = i / AISLES * TAU, gap = inGap(L, th, 0.02), k = gap ? LOWROWS / LO.rows : 1;
    stairs.push(place(th, LO.d0 + (LO.d1 - LO.d0) * k / 2, LO.y0 + (LO.y1 - LO.y0) * k / 2 - 0.22, aL, 1.25, 0.16, slopeL * k));
    if (!gap) {
      stairs.push(place(th, (HI.d0 + HI.d1) / 2, (HI.y0 + HI.y1) / 2 - 0.22, aH, 1.25, 0.16, slopeH));
      if (i % 2) { mouths.push(place(th, 15.3, 6.75, 0, 2.3, 1.9, 1.4)); frames.push(place(th, 15.5, 7.8, 0, 2.9, 0.2, 2.0)); }
    }
  }
  if (!made) { inst(box, new THREE.MeshStandardMaterial({ map: T.stair, roughness: 0.95 }), stairs); inst(box, plain('#0c0f12', 1), mouths); inst(box, plain(L.steel, 0.8), frames); }
  const beams = [], cols = [], lamps = [], NT = 72, wing = Math.hypot(ROOF.out - ROOF.in, ROOF.yIn - ROOF.yOut), aR = -Math.atan2(ROOF.yIn - ROOF.yOut, ROOF.out - ROOF.in);
  for (let i = 0; i < NT && !made; i++) {
    const th = (i + 0.5) / NT * TAU; if (inGap(L, th, 0.03)) continue;
    beams.push(place(th, (ROOF.in + ROOF.out) / 2, (ROOF.yIn + ROOF.yOut) / 2 - 0.45, aR, 0.28, 0.8, wing));
    if (i % 2 === 0) { cols.push(place(th, 43.4, 26, 0, 0.5, 24, 0.5)); cols.push(place(th, 24.2, 13.7, 0, 0.35, 2.4, 0.35)); }
    for (let k = -1; k <= 1; k++) lamps.push(place(th + k * 0.018, ROOF.in + 0.35, ROOF.yIn - 0.45, 0.55, 1.0, 0.55, 0.12));
  }
  if (beams.length) { inst(box, plain('#aab2b7', 0.6, 0.3), beams); inst(box, plain('#c4c9cc', 0.7), cols); }
  const lampMat = T.lampMat; if (lamps.length) inst(box, lampMat, lamps);

  // the pavilion, behind the terrace: two floors of balconies looking down the ground, a pitched roof and a clock
  const PV = PAV[key]; let pav = made && PV && L.gaps[PV.gap] ? L.gaps[PV.gap][0] : null;
  if (PV && L.gaps[PV.gap] && !made) {
    const gp = L.gaps[PV.gap], th = gp[0], W = Math.min(58, 2 * gp[1] * 95 * 0.62), H = 13.5, base = 4.2, D = 12, d0 = 21.5; pav = th;
    const cv = document.createElement('canvas'); cv.width = 2048; cv.height = 768; const g = cv.getContext('2d'), n = 13, bw = 2048 / n;
    g.fillStyle = PV.wall; g.fillRect(0, 0, 2048, 512); let sd = 5; const rr = () => { sd = (sd * 16807) % 2147483647; return sd / 2147483647; };
    for (let i = 0; i < 900; i++) { g.fillStyle = rr() < 0.5 ? 'rgba(0,0,0,0.035)' : 'rgba(255,255,255,0.05)'; g.fillRect(rr() * 2048, rr() * 512, 20 + rr() * 60, 6); }
    const floor = (y, h) => { for (let i = 0; i < n; i++) { const x = i * bw + 12, w = bw - 24; g.fillStyle = '#1a2129'; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + 34); g.quadraticCurveTo(x, y, x + w / 2, y); g.quadraticCurveTo(x + w, y, x + w, y + 34); g.lineTo(x + w, y + h); g.fill(); g.fillStyle = 'rgba(255,214,150,' + (0.12 + rr() * 0.35) + ')'; g.fillRect(x + 14, y + 40, w - 28, h - 86); g.fillStyle = PV.wall; g.fillRect(x + w / 2 - 3, y + 6, 6, h - 40); for (let k = 0; k < 5; k++) if (rr() < 0.75) { const px = x + 16 + rr() * (w - 40), c = ['#e9e6dc', '#23344f', '#8f2f2a', '#3f5a48', '#c9b28a'][Math.floor(rr() * 5)]; g.fillStyle = c; g.fillRect(px, y + h - 66, 17, 44); g.fillStyle = '#7a5038'; g.beginPath(); g.arc(px + 8, y + h - 74, 8, 0, 7); g.fill(); } g.fillStyle = PV.trim; for (let k = 0; k <= 12; k++) g.fillRect(x - 12 + k * (w + 24) / 12, y + h - 34, 4, 34); g.fillRect(x - 12, y + h - 38, w + 24, 8); } g.fillStyle = PV.trim; g.fillRect(0, y + h, 2048, 16); };
    floor(30, 214); floor(286, 200); const ft = new THREE.CanvasTexture(cv); ft.userData.own = true; ft.colorSpace = THREE.SRGBColorSpace; ft.anisotropy = 8;
    const P3 = new THREE.Group(), at = P(th, d0, 0); P3.position.set(at[0], base, at[2]); P3.lookAt(0, base, 0); const sm = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.92 }, o));
    const face = sm({ map: ft }), onto = (geo, x, y, w, h) => { const t = geo.attributes.uv; for (let i = 0; i < t.count; i++) t.setXY(i, x + t.getX(i) * w, y + t.getY(i) * h); return geo; };      // (the front has the top two thirds of the sheet, the clock a corner of the rest)
    const front = new THREE.Mesh(onto(new THREE.PlaneGeometry(W, H), 0, 1 / 3, 1, 2 / 3), face); front.position.set(0, H / 2, 0); const body = new THREE.Mesh(new THREE.BoxGeometry(W, H + base, D), sm({ color: PV.wall })); body.position.set(0, (H - base) / 2, -D / 2 - 0.05);
    const tile = new THREE.MeshStandardMaterial({ color: PV.roof, roughness: 0.85, side: THREE.DoubleSide, flatShading: true }), rh = 4.6, ov = 1.8, rg = new THREE.BufferGeometry(), x0 = -W / 2 - ov, x1 = W / 2 + ov, z0 = ov + 1.2, z1 = -D - ov, zm = -D / 2 + 0.5, xi = 7;
    const q4 = (a, b, c, d) => [...a, ...b, ...c, ...a, ...c, ...d]; rg.setAttribute('position', new THREE.Float32BufferAttribute([...q4([x0, 0, z0], [x1, 0, z0], [x1 - xi, rh, zm], [x0 + xi, rh, zm]), ...q4([x1, 0, z1], [x0, 0, z1], [x0 + xi, rh, zm], [x1 - xi, rh, zm]), ...[...[x0, 0, z1], ...[x0, 0, z0], ...[x0 + xi, rh, zm]], ...[...[x1, 0, z0], ...[x1, 0, z1], ...[x1 - xi, rh, zm]]], 3)); rg.computeVertexNormals();
    const top = new THREE.Mesh(rg, tile); top.position.y = H; const eave = new THREE.Mesh(new THREE.BoxGeometry(W + 2 * ov, 0.35, 0.35), sm({ color: PV.trim })); eave.position.set(0, H, z0);
    // the gable in the middle, with the clock
    const gb = new THREE.Shape(); gb.moveTo(-6, 0); gb.lineTo(6, 0); gb.lineTo(6, 3.0); gb.lineTo(0, 7.0); gb.lineTo(-6, 3.0); gb.closePath(); const gable = new THREE.Mesh(new THREE.ExtrudeGeometry(gb, { depth: 5, bevelEnabled: false }), sm({ color: PV.wall })); gable.position.set(0, H - 0.2, -4.2);
    const k = g; k.save(); k.translate(0, 512); k.fillStyle = '#f7f4ea'; k.beginPath(); k.arc(128, 128, 122, 0, 7); k.fill(); k.lineWidth = 10; k.strokeStyle = '#1c232b'; k.stroke(); for (let i = 0; i < 12; i++) { k.save(); k.translate(128, 128); k.rotate(i * Math.PI / 6); k.fillStyle = '#1c232b'; k.fillRect(-5, -108, 10, i % 3 ? 16 : 28); k.restore(); } k.fillStyle = '#1c232b'; for (const [r, l, w] of [[1.1, 60, 13], [3.7, 92, 9]]) { k.save(); k.translate(128, 128); k.rotate(r); k.fillRect(-w / 2, -l, w, l + 14); k.restore(); }
    k.restore(); ft.image = thin(cv); const clock = new THREE.Mesh(onto(new THREE.CircleGeometry(1.9, 28), 0, 0, 1 / 8, 1 / 3), face); clock.position.set(0, H + 3.0, 0.86);
    const posts = []; for (let i = 0; i <= 12; i++) { const x = -W / 2 + W * i / 12; for (const y of [H * 0.25, H * 0.76]) { const m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z0 - 0.3), new THREE.Quaternion(), new THREE.Vector3(0.22, H * 0.48, 0.22)); posts.push(m); } } const pi = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1), sm({ color: PV.trim }), posts.length); posts.forEach((m, i) => pi.setMatrixAt(i, m)); pi.frustumCulled = false;
    const deck = new THREE.Mesh(new THREE.BoxGeometry(W + 1, 0.28, z0 + 0.2), sm({ color: PV.trim })); deck.position.set(0, H * 0.5, z0 / 2); const deck2 = deck.clone(); deck2.position.y = 0.05; const rail = new THREE.Mesh(new THREE.BoxGeometry(W + 1, 0.12, 0.12), sm({ color: PV.trim })); rail.position.set(0, H * 0.5 + 1.1, z0); const rail2 = rail.clone(); rail2.position.y = 1.15;
    P3.add(front, body, top, eave, gable, clock, pi, deck, deck2, rail, rail2); G.add(P3); join(G, [front, clock]);
  }

  // trees behind the open terraces, and a skyline all round
  let seed = 91; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const crowns = [], trunks = [], grown = [], real = Far.has('trees') && Far.has(L.far);
  if (real && L.wood) for (const g of L.gaps) for (let i = 0, n = Math.round(g[1] * L.wood[1]); i < n; i++) {
    const th = g[0] + ((i + rnd()) / n * 2 - 1) * g[1] * 1.04, d = (pav === g[0] && Math.abs(th - pav) < 0.36 ? 44 : 27) + rnd() * rnd() * 40, p = P(th, d, -0.2);      // (thickest close behind the seats)
    grown.push([p[0], p[1], p[2], L.wood[2] + rnd() * L.wood[3], L.wood[0][Math.floor(rnd() * L.wood[0].length)], rnd()]);
  }
  if (grown.length) G.add(Far.trees(grown));
  if (!real) for (const g of L.gaps) { const n = made && /sea|desert/.test(L.back) ? 0 : Math.round(g[1] * (L.back === 'desert' ? 16 : 46)); for (let i = 0; i < n; i++) {
    const th = g[0] + (rnd() * 2 - 1) * g[1] * 0.98, d = (pav === g[0] && Math.abs(th - pav) < 0.36 ? 42 : 26) + rnd() * 34, h = 7 + rnd() * 8;
    trunks.push(place(th, d, h * 0.3, 0, 0.5, h * 0.6, 0.5));
    for (let k = 0; k < 13; k++) { const up = rnd(); crowns.push(place(th + (rnd() - 0.5) * 0.062 * (1.15 - up), d + (rnd() - 0.5) * 5 * (1.15 - up), h * (0.42 + up * 0.58), rnd() * 6, 1.0 + rnd() * 1.5, 0.9 + rnd() * 1.1, 1.0 + rnd() * 1.5)); } } }
  if (crowns.length) { const m = new THREE.Mesh(foliage(crowns), T.leafMat); m.matrixAutoUpdate = false; G.add(m); inst(box, plain('#4a3b2c', 1), trunks); }
  const sky = real ? Far.horizon(L.far) : new THREE.Mesh(new THREE.CylinderGeometry(620, 620, 130, 96, 1, true), new THREE.MeshBasicMaterial({ map: T.skyline(L.back), transparent: true, side: THREE.BackSide, depthWrite: false, color: '#ffffff' }));
  if (!real) { sky.position.y = 52; sky.renderOrder = -5; } if (!real || L.gaps.length) G.add(sky);
  const plainG = new THREE.Mesh(new THREE.RingGeometry(1, 1, 64, 1), new THREE.MeshStandardMaterial({ color: L.back === 'sea' ? '#3c6f86' : L.back === 'desert' ? '#33451c' : '#36461f', roughness: L.back === 'sea' ? 0.35 : 1 }));
  plainG.geometry = new THREE.RingGeometry(A + 17, 660, 64, 1); plainG.rotation.x = -Math.PI / 2; plainG.position.y = -0.12; G.add(plainG);
  melt(G, steel && [steel[0]].concat(L.gaps.length ? [steel[1]] : []));
  G.userData = { skyline: sky, glass: gm, signs: [signM], lite: lm };
  return { group: G, layout: L, made };
}

// is this seat taken out: by an aisle, a tunnel, a sight screen, a big screen, or because the stand stops there
function seatFree(L, A, B, screens, made) {
  return (th, tier, row, x, z, y) => {
    const f = th / TAU * AISLES, near = Math.abs(f - Math.round(f)) / AISLES * TAU * Math.hypot(x, z);
    if (near < 0.85) return false;
    const gap = inGap(L, th, 0.004); if (made && L.gaps.some((g) => Math.abs(angd(th, g[0]) - g[1]) * Math.hypot(x, z) < 0.95)) return false;       // (the beam at the end of the big stand)
    if (gap && (tier === 1 || row >= LOWROWS)) return false;
    if (tier === 0) {
      if (!gap && Math.round(f) % 2 && near < 1.75 && row >= 7 && row <= 13) return false;
      if (Math.abs(x) < 8.3 && y < 8.4) return false;
    }
    for (const s of screens) { const a = Math.atan2(z / B, x / A); if (angd(a, s.th) < s.half && (tier === 1 ? row < 17 : gap && row > 5)) return false; }
    return true;
  };
}
export { SPONSORS };
export const Stadium = { A, B, SCREEN_D, build, seatFree, LAYOUT, LO, HI, ROOF, inGap };
