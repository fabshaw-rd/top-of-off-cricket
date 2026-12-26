// What a team wears, drawn flat as the cloth is cut (tools/cook/shirt.py, trousers.py) and printed on it: the pattern, the
// collar and placket, the badge, the sponsors, the stitching. One picture for a side's shirts, one for its trousers.
import * as THREE from 'three';

// small: this is a phone or a slow machine (main.js says so before anything is made). The big pictures are then kept at half their size, which is a
// quarter of the memory, and still finer than the screen can show
const GFX = { detail: true, small: false };
const thin = (pic) => { if (!GFX.small || Math.max(pic.width, pic.height) <= 512) return pic; const c = document.createElement('canvas'); c.width = pic.width >> 1; c.height = pic.height >> 1; const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.drawImage(pic, 0, 0, c.width, c.height); return c; };
const M = 1.16, cache = new Map();                                             // metres of cloth across the picture
const AT = { front: [0.285, 0.006], back: [0.862, 0.006], sleeveL: [0.225, 0.745], sleeveR: [0.690, 0.745] };
const FAM = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
const rgb = (c) => { const q = new THREE.Color(c); return [q.r, q.g, q.b].map((v) => Math.round(255 * Math.pow(v, 1 / 2.2))); };
const mix = (a, b, k) => { const p = rgb(a), q = rgb(b); return 'rgb(' + p.map((v, i) => Math.round(v + (q[i] - v) * k)).join(',') + ')'; };
const lum = (c) => { const q = rgb(c); return (0.3 * q[0] + 0.59 * q[1] + 0.11 * q[2]) / 255; };
function sheet(size) {
  const cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'), s = size / M;
  // draw in metres on one piece: x to the right, y up from the shoulder point
  const on = (name, box, fn) => { const [x, y] = AT[name]; g.save(); g.setTransform(s, 0, 0, -s, x * s, y * s); g.beginPath(); g.rect(...box); g.clip(); fn(g); g.restore(); };
  return { cv, g, s, on };
}
const BODY = [-0.285, -0.739, 0.57, 0.744], SLV = [-0.228, -0.262, 0.456, 0.264];
const each = (S, fn) => { S.on('front', BODY, (g) => fn(g, 'front')); S.on('back', BODY, (g) => fn(g, 'back')); };
const arms = (S, fn) => { S.on('sleeveL', SLV, (g) => fn(g, 'L')); S.on('sleeveR', SLV, (g) => fn(g, 'R')); };
const poly = (g, p, c) => { g.fillStyle = c; g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.closePath(); g.fill(); };
const line = (g, p, c, w, dash) => { g.strokeStyle = c; g.lineWidth = w; g.setLineDash(dash || []); g.beginPath(); p.forEach((q, i) => (i ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]))); g.stroke(); g.setLineDash([]); };
function words(g, t, x, y, h, c, maxW, weight, italic, edge) {                       // upright letters h metres tall, middle at x, y
  if (!t) return; g.save(); g.translate(x, y); g.scale(h / 100, -h / 100); g.font = (italic ? 'italic ' : '') + (weight || 800) + ' 130px ' + FAM; g.textAlign = 'center'; g.textBaseline = 'middle'; const w = g.measureText(t).width, k = maxW ? Math.min(1, maxW * 100 / h / w) : 1; g.scale(k, k); if (edge) { g.strokeStyle = edge; g.lineWidth = 16; g.lineJoin = 'round'; g.strokeText(t, 0, 6); } g.fillStyle = c; g.fillText(t, 0, 6); g.restore();
}

// the patterns a side can have (a team's design number)
const PATTERN = {
  1(S, c, d) {                                                                 // panels down the sides, running on under the arm
    const P = (g) => { for (const s of [1, -1]) { g.fillStyle = d; g.beginPath(); g.moveTo(s * 0.30, -0.20); g.bezierCurveTo(s * 0.205, -0.27, s * 0.205, -0.42, s * 0.225, -0.75); g.lineTo(s * 0.30, -0.75); g.closePath(); g.fill(); g.strokeStyle = mix(d, '#ffffff', 0.55); g.lineWidth = 0.0035; g.beginPath(); g.moveTo(s * 0.275, -0.215); g.bezierCurveTo(s * 0.198, -0.27, s * 0.197, -0.42, s * 0.217, -0.75); g.stroke(); } };
    each(S, P); arms(S, (g) => { for (const s of [1, -1]) poly(g, [[s * 0.23, -0.08], [s * 0.135, -0.27], [s * 0.23, -0.27]], d); });
  },
  2(S, c, d) {                                                                 // a band across the chest and round the arms
    each(S, (g) => { g.fillStyle = d; g.fillRect(-0.3, -0.345, 0.6, 0.105); line(g, [[-0.3, -0.232], [0.3, -0.232]], d, 0.004); line(g, [[-0.3, -0.353], [0.3, -0.353]], d, 0.004); });
    arms(S, (g) => { g.fillStyle = d; g.fillRect(-0.24, -0.185, 0.48, 0.052); });
  },
  3(S, c, d) {                                                                 // a sash from the shoulder to the hip
    S.on('front', BODY, (g) => { poly(g, [[-0.30, 0.02], [-0.135, 0.02], [0.30, -0.40], [0.30, -0.56]], d); line(g, [[-0.120, 0.02], [0.31, -0.395]], mix(d, '#ffffff', 0.5), 0.004); });
    S.on('back', BODY, (g) => { poly(g, [[0.30, 0.02], [0.135, 0.02], [-0.30, -0.40], [-0.30, -0.56]], d); });
    arms(S, (g) => { g.fillStyle = d; g.fillRect(-0.24, -0.27, 0.48, 0.075); });
  },
  4(S, c, d) {                                                                 // breaks up into diamonds towards the hem
    each(S, (g) => { const q = 0.030; for (let j = 0; j < 30; j++) for (let i = -11; i < 12; i++) { const y = -0.30 - j * q * 0.5, x = i * q + (j % 2 ? q / 2 : 0), k = Math.min(1, Math.max(0, (-y - 0.30) / 0.36)), r = q * 0.54 * Math.pow(k, 0.75); if (r > 0.001) poly(g, [[x - r, y], [x, y + r * 0.62], [x + r, y], [x, y - r * 0.62]], d); } });
    arms(S, (g) => { const q = 0.026; for (let j = 0; j < 14; j++) for (let i = -10; i < 11; i++) { const y = -0.10 - j * q * 0.5, x = i * q + (j % 2 ? q / 2 : 0), r = q * 0.54 * Math.min(1, Math.max(0, (-y - 0.10) / 0.14)); if (r > 0.001) poly(g, [[x - r, y], [x, y + r * 0.62], [x + r, y], [x, y - r * 0.62]], d); } });
  },
  5(S, c, d) {                                                                 // pinstripes
    each(S, (g) => { for (let x = -0.285; x < 0.29; x += 0.030) line(g, [[x, 0.02], [x, -0.75]], d, 0.0032); }); arms(S, (g) => { for (let x = -0.24; x < 0.25; x += 0.030) line(g, [[x, 0.02], [x, -0.27]], d, 0.0032); });
  },
  6(S, c, d) {                                                                 // contrast shoulders and sleeves
    each(S, (g, w) => { const y = w === 'front' ? -0.112 : -0.118; g.fillStyle = d; g.beginPath(); g.moveTo(-0.3, 0.02); g.lineTo(0.3, 0.02); g.lineTo(0.3, y - 0.085); g.quadraticCurveTo(0.12, y, 0, y - 0.012); g.quadraticCurveTo(-0.12, y, -0.3, y - 0.085); g.closePath(); g.fill(); g.strokeStyle = mix(c, '#ffffff', 0.65); g.lineWidth = 0.004; g.beginPath(); g.moveTo(0.3, y - 0.092); g.quadraticCurveTo(0.12, y - 0.007, 0, y - 0.019); g.quadraticCurveTo(-0.12, y - 0.007, -0.3, y - 0.092); g.stroke(); });
    arms(S, (g) => { g.fillStyle = d; g.fillRect(-0.24, -0.27, 0.48, 0.3); });
  },
};
const PRINT = { 1: 'chevron', 2: 'none', 3: 'rays', 4: 'none', 5: 'none', 6: 'chevron' };   // a second pattern, woven in, only just seen
function woven(S, kind, c) {
  if (kind === 'none') return; const a = mix(c, lum(c) > 0.5 ? '#000000' : '#ffffff', 0.055), b = mix(c, '#000000', 0.10);
  each(S, (g) => { if (kind === 'chevron') for (let j = 0; j < 24; j++) { const y = -j * 0.046; poly(g, [[-0.3, y - 0.10], [0, y], [0.3, y - 0.10], [0.3, y - 0.120], [0, y - 0.020], [-0.3, y - 0.120]], j % 2 ? a : b); }
    else for (let j = 0; j < 26; j++) { const t = j / 26 * Math.PI * 2, u = t + 0.10; poly(g, [[0, -0.30], [1.2 * Math.cos(t), -0.30 + 1.2 * Math.sin(t)], [1.2 * Math.cos(u), -0.30 + 1.2 * Math.sin(u)]], j % 2 ? a : b); } });
}

function shirt(o) {
  const size = o.size || 1024, S = sheet(size), { g, s } = S, d = o.design || {}, c = o.color, two = d.color2 || c, trim = d.trim || two, ink = d.color3 || '#ffffff', white = lum(c) > 0.82; g.fillStyle = c; g.fillRect(0, 0, size, size);
  if (d.type) { woven(S, PRINT[d.type] || 'none', c); if (PATTERN[d.type]) PATTERN[d.type](S, c, two); }
  const thread = 'rgba(0,0,0,' + (white ? 0.16 : 0.22) + ')', lift = 'rgba(255,255,255,0.10)';
  // bands at the cuffs, stitching round the hems
  arms(S, (q) => { if (d.type !== undefined && !o.plain) { q.fillStyle = trim; if (white) { q.fillRect(-0.24, -0.256, 0.48, 0.0045); q.fillRect(-0.24, -0.247, 0.48, 0.0022); } else q.fillRect(-0.24, -0.262, 0.48, 0.021); } line(q, [[-0.24, -0.229], [0.24, -0.229]], thread, 0.0016, [0.004, 0.0022]); line(q, [[-0.24, -0.225], [0.24, -0.225]], thread, 0.0012, [0.004, 0.0022]); });
  each(S, (q, w) => { const y = w === 'front' ? -0.700 : -0.711; line(q, [[-0.3, y], [0.3, y]], thread, 0.0016, [0.004, 0.0022]); line(q, [[-0.3, y - 0.004], [0.3, y - 0.004]], thread, 0.0012, [0.004, 0.0022]); });
  // the placket and its buttons
  S.on('front', BODY, (q) => {
    const w = 0.0165, y1 = -0.205; q.fillStyle = o.plain || white ? mix(c, '#000000', 0.03) : mix(c, trim, 0.0); q.fillRect(-w, y1, w * 2, 0.3); line(q, [[w, 0], [w, y1], [-w, y1], [-w, 0]], thread, 0.0022); line(q, [[w - 0.003, 0], [w - 0.003, y1 + 0.003], [-w + 0.003, y1 + 0.003], [-w + 0.003, 0]], thread, 0.0012, [0.004, 0.0022]); line(q, [[-w, y1 + 0.012], [w, y1 + 0.012]], thread, 0.0014);
    for (const y of [-0.122, -0.172]) { q.fillStyle = 'rgba(0,0,0,0.35)'; q.beginPath(); q.arc(0.0010, y - 0.0012, 0.0062, 0, 7); q.fill(); q.fillStyle = white ? '#f4f0e6' : mix(trim, '#ffffff', 0.25); q.beginPath(); q.arc(0, y, 0.0056, 0, 7); q.fill(); q.fillStyle = 'rgba(0,0,0,0.45)'; for (const [x2, y2] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { q.beginPath(); q.arc(x2 * 0.0016, y + y2 * 0.0016, 0.0008, 0, 7); q.fill(); } }
    // the badge over his heart, the maker's mark across from it, the sponsor below
    if (d.crest) { q.save(); q.translate(0.098, -0.155); q.scale(1, -1); q.drawImage(d.crest, -0.030, -0.036, 0.060, 0.072); q.restore(); }
    const m = lum(d.type === 6 ? two : c) > 0.55 ? 'rgba(20,24,30,0.85)' : 'rgba(255,255,255,0.92)'; if (!o.plain) { poly(q, [[-0.112, -0.166], [-0.098, -0.142], [-0.092, -0.142], [-0.106, -0.166]], m); poly(q, [[-0.100, -0.166], [-0.086, -0.142], [-0.080, -0.142], [-0.094, -0.166]], m); }
    const band = d.type === 2 ? two : c, on = Math.abs(lum(ink) - lum(band)) > 0.25 ? ink : lum(band) > 0.5 ? '#14181e' : '#ffffff'; words(q, d.sponsor, 0, d.type === 2 ? -0.2925 : -0.290, d.type ? 0.056 : 0.046, on, d.type ? 0.245 : 0.215, 900, false, d.type === 3 ? (lum(on) > 0.5 ? mix(two, '#000000', 0.45) : '#ffffff') : null);        // (over the sash the letters cross two colours)
  });
  if (d.sponsor) { const ln = d.type === 6 ? two : c, on = lum(ln) > 0.5 ? '#14181e' : '#ffffff'; S.on('sleeveR', SLV, (q) => words(q, d.sponsor, 0, -0.150, 0.028, on, 0.13, 800)); S.on('back', BODY, (q) => words(q, d.sponsor, 0, -0.560, 0.040, lum(c) > 0.5 ? '#14181e' : '#ffffff', 0.24, 800)); }
  if (d.crest) S.on('sleeveL', SLV, (q) => { q.save(); q.translate(0, -0.135); q.scale(1, -1); q.drawImage(d.crest, -0.022, -0.026, 0.044, 0.053); q.restore(); });
  // the collar: knitted ribs, a stripe along the edge
  { const X = (x) => x * s, Y = (y) => y * s, col = o.collar || (o.plain ? c : white ? c : d.type ? trim : c); g.fillStyle = col; g.fillRect(0, Y(1.008), size, size); g.fillStyle = mix(col, '#000000', 0.10); for (let x = 0; x < 0.47; x += 0.0042) g.fillRect(X(x), Y(1.012), X(0.0016), Y(0.11)); const st = white ? two : lum(col) > 0.5 ? mix(c, '#000000', 0.15) : '#ffffff'; if (!o.plain && d.type !== undefined) { g.fillStyle = st; g.fillRect(0, Y(1.02 + 0.079), X(0.47), Y(0.0042)); } }
  void lift; return S.cv;
}
function pants(o) {
  const size = o.size || 1024, cv = document.createElement('canvas'); cv.width = cv.height = size; const g = cv.getContext('2d'), s = size / M, d = o.design || {}, c = o.color, two = d.color2 || c; g.fillStyle = c; g.fillRect(0, 0, size, size);
  // the four pieces lie side by side: left front, left back, right front, right back. The outside seam of each is where the stripe runs
  const EDGE = { LF: [0.006, 0.297, 1], LB: [0.272, 0.332, -1], RF: [0.572, 0.297, -1], RB: [0.838, 0.332, 1] };
  const out = (y) => { const t = [[0, 0.2065], [0.12, 0.2526], [0.20, 0.2525], [0.52, 0.2135], [0.985, 0.187]]; for (let i = 1; i < t.length; i++) if (y <= t[i][0]) { const a = t[i - 1], b = t[i], k = (y - a[0]) / (b[0] - a[0]); return a[1] + (b[1] - a[1]) * k; } return 0.187; };
  if (d.type && !o.plain && !d.whites) for (const k in EDGE) { const [x0, w, sg] = EDGE[k], seat = k[1] === 'F' ? 0.040 : 0.075, X = (y) => (sg > 0 ? x0 + seat + out(y) : x0 + w - seat - out(y)), run = (a, b, col) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= 40; i++) { const y = i / 40 * 1.0; g[i ? 'lineTo' : 'moveTo']((X(y) - sg * a) * s, (0.02 + y) * s); } for (let i = 40; i >= 0; i--) { const y = i / 40 * 1.0; g.lineTo((X(y) - sg * b) * s, (0.02 + y) * s); } g.closePath(); g.fill(); }; run(-0.02, 0.020, two); run(0.024, 0.027, two); }
  g.strokeStyle = 'rgba(0,0,0,0.2)'; g.lineWidth = 0.0016 * s; g.setLineDash([0.004 * s, 0.0022 * s]); g.beginPath(); g.moveTo(0, 0.985 * s); g.lineTo(size, 0.985 * s); g.stroke(); g.setLineDash([]);
  // the maker's mark on the left thigh
  if (!o.plain && d.type) { const m = lum(c) > 0.55 ? 'rgba(20,24,30,0.8)' : 'rgba(255,255,255,0.9)', x = d.whites ? 0.164 : 0.18, y = d.whites ? 0.298 : 0.30; g.fillStyle = m; for (const q of [0, 0.012]) { g.beginPath(); g.moveTo((x + q) * s, (y + 0.022) * s); g.lineTo((x + q + 0.013) * s, y * s); g.lineTo((x + q + 0.019) * s, y * s); g.lineTo((x + q + 0.006) * s, (y + 0.022) * s); g.fill(); } }
  if (d.whites && d.sponsor) { g.save(); g.scale(s, -s); words(g, d.sponsor, 0.176, -0.352, 0.024, lum(two) > 0.5 ? '#1b2027' : two, 0.115, 900); g.restore(); }
  return cv;
}
// kind: 'shirt' | 'pants'. o: { color, design: { type, color2, color3, trim, sponsor, crest }, plain }
export { GFX, thin };
export const kitArt = function (kind, o) {
  const d = o.design || {}, key = [kind, o.color, d.type, d.color2, d.color3, d.trim, d.sponsor, d.crest ? 1 : 0, d.whites ? 1 : 0, o.plain ? 1 : 0, o.collar || ''].join('|'); let t = cache.get(key); if (t) return t;
  t = new THREE.CanvasTexture((kind === 'shirt' ? shirt : pants)(Object.assign({ size: kind === 'shirt' && !GFX.small ? 2048 : 1024 }, o))); t.flipY = false; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; cache.set(key, t);
  // the lettering may still be on its way: draw it again once it is here
  if (document.fonts && document.fonts.status !== 'loaded') document.fonts.ready.then(() => { t.image = (kind === 'shirt' ? shirt : pants)(Object.assign({ size: t.image.width }, o)); t.needsUpdate = true; });
  if (cache.size > 16) { const [k0, old] = cache.entries().next().value; cache.delete(k0); old.dispose(); }
  return t;
};
