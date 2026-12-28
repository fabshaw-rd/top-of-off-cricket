// What two arms holding a bat can and cannot do. Given where the shoulders are and where the handle is, this finds how a
// person would hold it: wrists nearly straight, forearms not wrung, elbows clear of the ribs and the face. And it says how
// uncomfortable that is, so a stroke can be arranged round the man playing it (see strokes.js) instead of bending his
// wrists to suit the stroke. The figure itself (human.js) is posed with the very same sums.
//
// Body space: his left is +x, up +y, the way he faces +z.
import * as THREE from 'three';

const V3 = THREE.Vector3, Quat = THREE.Quaternion;
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x), smooth = (t) => { t = clamp(t, 0, 1); return t * t * (3 - 2 * t); }, sq = (x) => x * x, past = (x, lo, hi) => (x < lo ? lo - x : x > hi ? x - hi : 0);
const UP = new V3(0, 1, 0), PELVIS_FOLLOW = 0.45;
// How far each hand is turned round the handle when he takes hold of it (left, right; radians). At nought the V between thumb and finger is over the outside edge, at a
// right angle it is down the middle of the back. Both in one line, just to the outside of the middle, is how it is taught, it is how the men in the films hold it, and of
// the grips tried it is the one that the game's own strokes come easiest with (tools/warm.js says how hard each is on him)
const LIE = [1.2, 1.4];
let R = null;                                           // the skeleton at rest
function setup(P) {
  const I = P.idx, d = (a, b) => new V3().subVectors(P.P0[b], P.P0[a]), spine = [I.hips, ...I.spine];
  R = { hipsOff: P.hipsOff.clone(), yOff: P.yOff, spine: spine.slice(1).map((b, k) => d(spine[k], b)), neck: [], arm: [] };
  let from = I.chest; for (const b of I.neck.concat(I.head)) { R.neck.push(d(from, b)); from = b; }
  for (const s of ['L', 'R']) { const A = I[s]; R.arm.push({ clav: d(I.chest, A.clav), uarm: d(A.clav, A.uarm), l1: A.l1, l2: A.l2, palm: A.palmLen * 0.78 }); }
}

// the chest a pose gives: which way it faces, where it is, where the head is
const C = { sx: new V3(), up: new V3(), fw: new V3(), chest: new V3(), head: new V3(), q: new Quat() };
const qP = new Quat(), qa = new Quat(), qb = new Quat(), qc = new Quat(), mt = new THREE.Matrix4(), t1 = new V3(), t2 = new V3(), t3 = new V3();
function body(p) {
  const { sx, up, fw } = C; up.copy(p.lean).normalize();
  sx.set(Math.cos(p.twist), 0, -Math.sin(p.twist)); sx.addScaledVector(up, -sx.dot(up)).normalize(); fw.crossVectors(sx, up);
  C.q.setFromRotationMatrix(mt.makeBasis(sx, up, fw)); qP.setFromAxisAngle(UP, p.hipTwist).slerp(C.q, PELVIS_FOLLOW);
  C.chest.copy(R.hipsOff).applyQuaternion(qP).add(p.hip); C.chest.y += R.yOff;
  const n = R.spine.length; for (let k = 0; k < n; k++) { qa.copy(qP); if (k) qa.slerp(C.q, k / n); C.chest.add(t1.copy(R.spine[k]).applyQuaternion(qa)); }
  C.head.copy(C.chest); for (const v of R.neck) C.head.add(t1.copy(v).applyQuaternion(C.q));
  C.head.addScaledVector(up, 0.09).addScaledVector(fw, 0.05);
  return C;
}
// the shoulder, with the collarbone lifting and reaching for the hand
function shoulder(s, hand, S) {
  const sg = s ? -1 : 1, A = R.arm[s]; t2.copy(A.clav).applyQuaternion(C.q).add(C.chest);
  t3.copy(A.uarm).applyQuaternion(C.q).add(t2); t1.subVectors(hand, t3); const l = t1.length() || 1;
  qa.setFromAxisAngle(C.fw, sg * 0.42 * clamp(t1.dot(C.up) / l + 0.15, 0, 1)); qb.setFromAxisAngle(C.up, -sg * 0.22 * clamp(t1.dot(C.fw) / l, -0.4, 1));
  return S.copy(A.uarm).applyQuaternion(qa.multiply(qb).multiply(C.q)).add(t2);
}

// ---- one arm. aim() says what it has to do; cost() tries one arrangement: psi, where the elbow is on its circle; phi,
// how far the hand is turned round the handle.
// (psi is counted from where the elbow would be if the arm had swung to where it is from being held out in front of him, A, with the elbow under it, O. Counted from
// straight down, which is what comes to mind first, it means nothing when the hand is right below the shoulder, and there is where a batsman has it before he plays)
let sg, l1, l2, pl, Sx, Sy, Sz, Hx, Hy, Hz, Dx, Dy, Dz, Nx, Ny, Nz, Cx, Cy, Cz, Ux, Uy, Uz, Xx, Xy, Xz, Fx, Fy, Fz, Kx, Ky, Kz, Ex, Ey, Ez, Ax, Ay, Az, Ox, Oy, Oz, qx, qy, qz, lead, f0, fw_, loose = 0, lie = 0, fMax = 0.45, gMin = 0.55;
const S_ = new V3(), hw = new V3();
// hand: middle of the grip. B: towards the blade. N: out of the face. hint: which way the elbow should go, how much it matters. single: the other hand is
// off the bat, and this one goes where it likes round the handle; 'film': so do both, and the handle may turn in the fingers till it lies straight across them (and, in
// the bottom hand, which is a loose one while the bat is up, some way past that)
function aim(s, hand, B, N, S, body_, hint, k, phi0, kf, single) {
  const A = R.arm[s]; sg = s ? -1 : 1; l1 = A.l1; l2 = A.l2; pl = A.palm; Sx = S.x; Sy = S.y; Sz = S.z; Hx = hand.x; Hy = hand.y; Hz = hand.z;
  const b = 1 / (Math.hypot(B.x, B.y, B.z) || 1); Dx = B.x * b; Dy = B.y * b; Dz = B.z * b;
  let d = N.x * Dx + N.y * Dy + N.z * Dz; Nx = N.x - Dx * d; Ny = N.y - Dy * d; Nz = N.z - Dz * d; d = Math.hypot(Nx, Ny, Nz); if (d < 1e-4) { Nx = 1 - Dx * Dx; Ny = -Dx * Dy; Nz = -Dx * Dz; d = Math.hypot(Nx, Ny, Nz) || 1; } Nx /= d; Ny /= d; Nz /= d;
  Cx = Ny * Dz - Nz * Dy; Cy = Nz * Dx - Nx * Dz; Cz = Nx * Dy - Ny * Dx;
  const c = body_; Ux = c.up.x; Uy = c.up.y; Uz = c.up.z; Xx = c.sx.x; Xy = c.sx.y; Xz = c.sx.z; Fx = c.fw.x; Fy = c.fw.y; Fz = c.fw.z; Kx = c.chest.x; Ky = c.chest.y; Kz = c.chest.z; Ex = c.head.x; Ey = c.head.y; Ez = c.head.z;
  Ax = 0.8 * Fx - 0.6 * Ux; Ay = 0.8 * Fy - 0.6 * Uy; Az = 0.8 * Fz - 0.6 * Uz; Ox = -0.6 * Fx - 0.8 * Ux; Oy = -0.6 * Fy - 0.8 * Uy; Oz = -0.6 * Fz - 0.8 * Uz;
  if (hint) { qx = hint.x; qy = hint.y; qz = hint.z; } else { qx = Xx * 0.55 * sg - Ux - Fx * 0.10; qy = Xy * 0.55 * sg - Uy - Fy * 0.10; qz = Xz * 0.55 * sg - Uz - Fz * 0.10; }
  d = 1 / (Math.hypot(qx, qy, qz) || 1); qx *= d; qy *= d; qz *= d; lead = hint ? k : 0.22; f0 = phi0 || 0; fw_ = kf || 0; loose = single ? 1 : 0; lie = loose ? 0 : LIE[s]; fMax = single ? 3.3 : 0.45; gMin = single === 'film' ? (s ? -0.60 : -0.20) : 0.55;
}
const out = { W: new V3(), d: new V3(), a: new V3(), e: new V3(), psi: 0, phi: 0, q: 0, dev: 0, flex: 0, pro: 0, slip: 0, gam: 0, rot: 0 };
function cost(psi, phi, keep) {
  const c = Math.cos(phi), n = Math.sin(phi), Px = Cx * c + Nx * n, Py = Cy * c + Ny * n, Pz = Cz * c + Nz * n, Bx = Nx * c - Cx * n, By = Ny * c - Cy * n, Bz = Nz * c - Cz * n, cp = Math.cos(psi), sp = Math.sin(psi);
  let gam = 0.95, cg, sn, hx, hy, hz, wx, wy, wz, tx, ty, tz, D, dc, jx, jy, jz, fx, fy, fz, ex, ey, ez, slip;
  for (let k = 0; k < 2; k++) {
    cg = Math.cos(gam); sn = Math.sin(gam); hx = Px * cg + Dx * sn; hy = Py * cg + Dy * sn; hz = Pz * cg + Dz * sn;                                // wrist to knuckles
    wx = Hx - hx * pl + Bx * sg * 0.027; wy = Hy - hy * pl + By * sg * 0.027; wz = Hz - hz * pl + Bz * sg * 0.027;                              // the wrist
    tx = wx - Sx; ty = wy - Sy; tz = wz - Sz; D = Math.hypot(tx, ty, tz) || 1e-4; dc = clamp(D, Math.abs(l1 - l2) + 0.03, l1 + l2 - 0.004); slip = D - dc; tx /= D; ty /= D; tz /= D;
    const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc), h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
    const u = (Ox * tx + Oy * ty + Oz * tz) / (1.0001 + Ax * tx + Ay * ty + Az * tz), ax = Ox - (Ax + tx) * u, ay = Oy - (Ay + ty) * u, az = Oz - (Az + tz) * u, bx = ty * az - tz * ay, by = tz * ax - tx * az, bz = tx * ay - ty * ax;
    ex = ax * cp + bx * sp; ey = ay * cp + by * sp; ez = az * cp + bz * sp;                                                                     // the way the elbow points
    jx = Sx + tx * a + ex * h; jy = Sy + ty * a + ey * h; jz = Sz + tz * a + ez * h;
    fx = Sx + tx * dc - jx; fy = Sy + ty * dc - jy; fz = Sz + tz * dc - jz; const l = Math.hypot(fx, fy, fz); fx /= l; fy /= l; fz /= l;               // along the forearm
    // the handle lies more along the palm or more across it to suit the forearm
    if (k === 0) gam = clamp(0.95 + 0.8 * (Math.atan2(fx * Dx + fy * Dy + fz * Dz, fx * Px + fy * Py + fz * Pz) - 0.08 - 0.95), gMin, 1.25);
  }
  const ax = Dx * cg - Px * sn, ay = Dy * cg - Py * sn, az = Dz * cg - Pz * sn;                                                                  // towards the thumb
  const dev = Math.atan2(fx * ax + fy * ay + fz * az, fx * hx + fy * hy + fz * hz), flex = Math.asin(clamp(sg * (fx * Bx + fy * By + fz * Bz), -1, 1));
  let q = 0.8 * sq(dev - 0.10) + 0.6 * sq(flex) + 14 * sq(past(dev, -0.30, 0.60)) + 14 * sq(past(flex, -0.90, 0.80)) + (loose ? 0 : 1.2) * sq(phi - lie) + 0.2 * sq(gam - 0.95) + 160 * sq(slip);
  // how far the forearm is turned over from thumb-up
  let px = Sx - jx, py = Sy - jy, pz = Sz - jz, d = px * fx + py * fy + pz * fz; px -= fx * d; py -= fy * d; pz -= fz * d; d = Math.hypot(px, py, pz) || 1; px /= d; py /= d; pz /= d;
  d = ax * fx + ay * fy + az * fz; let rx = ax - fx * d, ry = ay - fy * d, rz = az - fz * d; d = Math.hypot(rx, ry, rz) || 1; rx /= d; ry /= d; rz /= d;
  const kx = py * rz - pz * ry, ky = pz * rx - px * rz, kz = px * ry - py * rx, pro = sg * Math.atan2(kx * fx + ky * fy + kz * fz, px * rx + py * ry + pz * rz);
  q += 0.14 * sq(pro) + 8 * sq(past(pro, -1.35, 1.35));
  // clear of the ribs and of the face
  for (let k = 0; k < 3; k++) {
    const w = k === 1 ? 0.5 : k === 0 ? 0 : 1, mx = jx + (wx - jx) * w, my = jy + (wy - jy) * w, mz = jz + (wz - jz) * w, rx = mx - Kx, ry = my - Ky, rz = mz - Kz, y = rx * Ux + ry * Uy + rz * Uz, x = rx * Xx + ry * Xy + rz * Xz, z = rx * Fx + ry * Fy + rz * Fz;
    if (y < 0.18 && y > -0.62) { const e = Math.sqrt(sq(x / 0.235) + sq((z - 0.01) / 0.20)); if (e < 1) q += 34 * sq(1 - e); }
    const dh = Math.hypot(mx - Ex, my - Ey, mz - Ez); if (dh < 0.185) q += 90 * sq(0.185 - dh);
    if (k === 0) q += 6 * sq(past(x * sg, -0.02, 9)) + 4 * sq(past(z, -0.32, 9)) + 3 * sq(past(y, -9, 0.22));                                       // the elbow: not across the breastbone, nor far behind, nor up by the ears
  }
  // the upper arm: level with the shoulder at most, unless the hands are up there too; the lower the easier
  { const up = ((jx - Sx) * Ux + (jy - Sy) * Uy + (jz - Sz) * Uz) / l1, hu = ((wx - Sx) * Ux + (wy - Sy) * Uy + (wz - Sz) * Uz) / l1; q += 9 * sq(past(up, -9, (sg > 0 ? 0.14 : 0.0) + 0.55 * clamp(hu, 0, 1.4))) + (sg > 0 ? 0.14 : 0.36) * sq(up + 1) + 9 * sq(past(jy, 0.05, 9)); }
  // and how far it is turned in its socket: a shoulder goes about a right angle inwards from forearm-ahead, less outwards.
  // In the chest's own terms, x outwards for either arm; "not turned" is carried over from hanging a little out and forward
  {
    const vx = (jx - Sx) / l1, vy = (jy - Sy) / l1, vz = (jz - Sz) / l1, ux = sg * (vx * Xx + vy * Xy + vz * Xz), uy = vx * Ux + vy * Uy + vz * Uz, uz = vx * Fx + vy * Fy + vz * Fz;
    const gx = sg * (ex * Xx + ey * Xy + ez * Xz), gy = ex * Ux + ey * Uy + ez * Uz, gz = ex * Fx + ey * Fy + ez * Fz, gu = gx * ux + gy * uy + gz * uz, bx = ux * gu - gx, by = uy * gu - gy, bz = uz * gu - gz;
    const k = (ux * -0.3179 + uy * 0.3885 + uz * 0.5101) / (1 + ux * 0.4511 - uy * 0.5513 + uz * 0.7017 + 1e-3), nx = -0.3179 - k * (ux + 0.4511), ny = 0.3885 - k * (uy - 0.5513), nz = 0.5101 - k * (uz + 0.7017);
    const rot = Math.atan2((ny * bz - nz * by) * ux + (nz * bx - nx * bz) * uy + (nx * by - ny * bx) * uz, nx * bx + ny * by + nz * bz); q += 0.05 * sq(rot) + 7 * sq(past(rot, -1.15, 1.45)); if (keep) out.rot = rot;
  }
  q += lead * (1 - ex * qx - ey * qy - ez * qz) + fw_ * sq(phi - f0);
  if (keep) { out.W.set(wx, wy, wz); out.d.set(hx, hy, hz); out.a.set(ax, ay, az); out.e.set(ex, ey, ez); out.psi = psi; out.phi = phi; out.q = q; out.dev = dev; out.flex = flex; out.pro = pro; out.slip = slip; out.gam = gam; }
  return q;
}
// the best arrangement. from: start from one already known (psi, phi) and only look near it
function solve(psi, phi, near, steps) {
  let best = 1e9, bp = psi, bf = phi;
  if (near) best = cost(psi, phi); else for (let i = 0; i < 16; i++) for (let j = loose ? -6 : -1; j <= (loose ? 6 : 1); j++) { const a = i * Math.PI / 8, f = lie + j * (loose ? 0.5 : 0.25), q = cost(a, f); if (q < best) { best = q; bp = a; bf = f; } }
  let st = near ? 0.16 : 0.2; const n = steps || 5;
  for (let k = 0; k < n; k++) {
    let hit = false, q = cost(bp + st, bf); if (q < best) { best = q; bp += st; hit = true; } else { q = cost(bp - st, bf); if (q < best) { best = q; bp -= st; hit = true; } }
    const f1 = clamp(bf + st * 0.7, lie - fMax, lie + fMax), f2 = clamp(bf - st * 0.7, lie - fMax, lie + fMax); q = cost(bp, f1); if (q < best) { best = q; bf = f1; hit = true; } else { q = cost(bp, f2); if (q < best) { best = q; bf = f2; hit = true; } }
    if (!hit) st *= 0.45;
  }
  out.psi = bp; out.phi = bf; out.q = best; return best;
}
const ax_ = new V3(), eg = new V3(), cr = new V3();
// An elbow that points along e when the wrist is that way (t) from the shoulder: where it points when the wrist is this way (a), the arm having swung over from the one to the other
// without turning in its socket. (Both unit vectors. Left as it was, e would mean nothing for a hand that has gone to where the elbow pointed)
function carry(e, t, a, v) { const k = 1 / (1.0001 + t.dot(a)), et = e.dot(t), m = (et + e.dot(a)) * k; return v.set(e.x - m * (t.x + a.x) + 2 * et * a.x, e.y - m * (t.y + a.y) + 2 * et * a.y, e.z - m * (t.z + a.z) + 2 * et * a.z); }
// where on its circle an elbow is, if it points as near as it can to e (t: that being for a wrist which was that way from the shoulder)
function psiOf(e, t) {
  const sn = 0.81, cc = 0.58 * Math.cos(lie), cn = 0.58 * Math.sin(lie), wx = Hx - (Cx * cc + Nx * cn + Dx * sn) * pl, wy = Hy - (Cy * cc + Ny * cn + Dy * sn) * pl, wz = Hz - (Cz * cc + Nz * cn + Dz * sn) * pl; let tx = wx - Sx, ty = wy - Sy, tz = wz - Sz; const D = Math.hypot(tx, ty, tz) || 1; tx /= D; ty /= D; tz /= D;
  const u = (Ox * tx + Oy * ty + Oz * tz) / (1.0001 + Ax * tx + Ay * ty + Az * tz), ax = Ox - (Ax + tx) * u, ay = Oy - (Ay + ty) * u, az = Oz - (Az + tz) * u, bx = ty * az - tz * ay, by = tz * ax - tx * az, bz = tx * ay - ty * ax;
  if (t) e = carry(e, t, ax_.set(tx, ty, tz), eg); return Math.atan2(e.x * bx + e.y * by + e.z * bz, e.x * ax + e.y * ay + e.z * az);
}

// the same to the degree, for a hand turned round the handle by phi: an arm bent double has its wrist close to its shoulder, and there every centimetre of it counts
function psiTo(e, phi, t) {
  // (that wrist goes with the elbow, so it is found by looking again; and if looking again leads nowhere, by looking all the way round)
  const off = (psi) => { cost(psi, phi, true); ax_.set(out.W.x - Sx, out.W.y - Sy, out.W.z - Sz).normalize(); if (t) carry(e, t, ax_, eg); else eg.copy(e); eg.addScaledVector(ax_, -eg.dot(ax_)); return eg.lengthSq() < 1e-4 ? 0 : Math.atan2(cr.crossVectors(out.e, eg).dot(ax_), out.e.dot(eg)); };
  let psi = psiOf(e, t); for (let k = 0; k < 5; k++) { const d = off(psi); if (Math.abs(d) < 0.01) return psi; psi += d; } if (Math.abs(off(psi)) < 0.05) return psi;
  const far = (x) => -Math.abs(off(x)); let best = -9, at = 0; for (let i = 0; i < 20; i++) { const d = far(i * Math.PI / 10); if (d > best) { best = d; at = i * Math.PI / 10; } }
  for (let st = 0.16; st > 0.004; st *= 0.5) for (const x of [at - st, at + st]) { const d = far(x); if (d > best) { best = d; at = x; } } return at;
}
// where the last cost() has the elbow, from the shoulder, in upper arms (and, so that it is still known which side it is on when the arm is straight, a little
// further out than that). Gives how far out of the straight it is
function elbowAt(v) { ax_.set(out.W.x - Sx, out.W.y - Sy, out.W.z - Sz); const D = clamp(ax_.length(), Math.abs(l1 - l2) + 0.03, l1 + l2 - 0.004), a = (l1 * l1 - l2 * l2 + D * D) / (2 * D), h = Math.sqrt(Math.max(0, l1 * l1 - a * a)); v.copy(ax_.normalize()).multiplyScalar(a / l1).addScaledVector(out.e, h / l1 + 0.15); return h / l1; }
// and the way round that brings it nearest to such a place. (Bent double, the wrist goes with the elbow, and there is more than one place to look)
function psiNear(v, phi) {
  const far = (psi) => { cost(psi, phi, true); elbowAt(eg); return eg.distanceToSquared(v); }; let best = 9, at = 0; for (let i = 0; i < 20; i++) { const d = far(i * Math.PI / 10); if (d < best) { best = d; at = i * Math.PI / 10; } }
  for (let st = 0.16; st > 0.004; st *= 0.5) for (const x of [at - st, at + st]) { const d = far(x); if (d < best) { best = d; at = x; } } cost(at, phi, true); return at;
}

// Both arms for a whole pose: how hard it is on him. mem: [{e, f}, {e, f}] where the arms were a moment ago (or null)
function strain(p, mem, near, steps) {
  body(p); let q = 0;
  for (let s = 0; s < 2; s++) {
    hw.copy(p.batG).addScaledVector(p.batB, s ? 0.06 : -0.07); shoulder(s, hw, S_); const m = mem && mem[s];
    aim(s, hw, p.batB, p.batN, S_, C, m ? m.e : null, m ? m.k || 0.35 : 0, m ? m.f : 0, m ? 0.6 : 0);
    if (near) { solve(near[s].psi, near[s].phi, true, steps || 3); } else solve(0, 0, false, steps || 5);
    if (near) { near[s].psi = out.psi; near[s].phi = out.phi; } q += out.q;
  }
  return q;
}
// Hands on their way past a shoulder go round in front of it. Through it, an arm has nowhere to fold to, and spins.
// Moves the bat, and the hands on it, straight out from his chest by as much as it takes, times w.
const ROOM = 0.27, EASE = 0.07;
function clear(p, w) {
  if (!R || w <= 0) return; body(p); let out_ = 0;
  const need = (s) => { shoulder(s, hw, S_); hw.sub(S_); const z = hw.dot(C.fw), r2 = Math.max(0, hw.lengthSq() - z * z) / (ROOM * ROOM); if (r2 >= 1) return 0; const lo = ROOM * (1 - r2) * (1 - r2), x = z - lo; return x < EASE ? lo + (x < -EASE ? 0 : (x + EASE) * (x + EASE) / (4 * EASE)) - z : 0; };
  for (let k = 0; k < 2; k++) for (let s = 0; s < 2; s++) { hw.copy(p.batG).addScaledVector(p.batB, s ? 0.06 : -0.07); if (hw.distanceToSquared(s ? p.handR : p.handL) > 0.03) continue; hw.addScaledVector(C.fw, out_); out_ += need(s); }
  if (out_ > 0) { t1.copy(C.fw).multiplyScalar(out_ * w); p.batG.add(t1); p.handL.add(t1); p.handR.add(t1); }
  // and a hand that has come off the bat finds its own way past
  for (let s = 0; s < 2; s++) { const h = s ? p.handR : p.handL; hw.copy(p.batG).addScaledVector(p.batB, s ? 0.06 : -0.07); if (hw.distanceToSquared(h) < 1e-4) continue; hw.copy(h); const d = need(s); if (d > 0) h.addScaledVector(C.fw, d * w); }
}
// The same for a man in a capture (bodyOf has his chest; SL, SR: his shoulders), for a bat with both hands on it at G along B: a wrist never comes nearer to its own
// shoulder than an arm bent double allows. It goes past on the side it is on, that much further out. Moves G, by w of it, and gives how far it had to go (apart: which way)
const NEAR = 0.23, apart = new V3(), rd = new V3();
function room(G, B, SL, SR, w) {
  apart.set(0, 0, 0);
  for (let k = 0; k < 3; k++) for (let s = 0; s < 2; s++) {
    hw.copy(G).addScaledVector(B, s ? 0.06 : -0.07).add(apart).sub(s ? SR : SL); const d = hw.length(), x = d - NEAR; if (x >= EASE) continue;
    rd.copy(hw).addScaledVector(C.fw, 0.06).normalize(); apart.addScaledVector(rd, x < -EASE ? -x : (x - EASE) * (x - EASE) / (4 * EASE));
  }
  if (w > 0) G.addScaledVector(apart, w); return apart.length();
}
// ---- with a captured stroke moving the whole man (filmed.js)
// The capture has the body, the legs and the bat; the sums above are wanted to put his hands on it.
//   blendWeight  how much of the arm is theirs: 0 leaves the arm exactly as it is, 1 is the full solution
//   how          { e, t, f } when it is known which way the elbow is to point (with the wrist that way, t, from the shoulder) and how far the hand is turned round the handle
//                ({ was, wt, wf, w, w0 }: on its way there, with w still to go, from having them that way; tied: right to the end, because where it is going is somebody else's pose);
//                without it the elbow stays near where it is
// the chest as the skeleton has it, whatever posed it. q: its turn from rest
function bodyOf(q, chest, head) {
  C.q.copy(q); C.sx.set(1, 0, 0).applyQuaternion(q); C.up.set(0, 1, 0).applyQuaternion(q); C.fw.set(0, 0, 1).applyQuaternion(q);
  C.chest.copy(chest); C.head.copy(head).addScaledVector(C.up, 0.09).addScaledVector(C.fw, 0.05); return C;
}
// One arm (0 left, 1 right) on a handle. cap: how the capture has it, { S shoulder, J elbow, W wrist, H the hand's turn }.
// bat: { G, B, N }. toHand(a, d, q): the hand's turn from the way its thumb and its fingers point. Gives res { W, e, H }: where
// the wrist goes, which way the elbow points, how the hand is turned.
const ln = new V3(), hq = new Quat(), ce = new V3(), el = new V3();
function hold(s, bat, cap, toHand, res, blendWeight, how) {
  const w = blendWeight === undefined ? 1 : clamp(blendWeight, 0, 1); ln.subVectors(cap.W, cap.S).normalize(); ce.subVectors(cap.J, cap.S); ce.addScaledVector(ln, -ce.dot(ln)); if (ce.lengthSq() < 1e-6) ce.copy(C.up).negate(); ce.normalize();
  res.W.copy(cap.W); res.e.copy(ce); res.H.copy(cap.H); if (w <= 0) return res;
  hw.copy(bat.G).addScaledVector(bat.B, s ? 0.06 : -0.07); if (how) {
    const u = how.w || 0, f = u > 0 ? how.f + (how.wf - how.f) * u : how.f; aim(s, hw, bat.B, bat.N, cap.S, C, how.e, 10, f, 8, 'film'); let psi = psiTo(how.e, how.f, how.t);
    // On its way there from somewhere else, with w of it still to go (was: how it was when he set out; w0: how much there was to go in the last picture, in which it was at
    // last): the elbow goes round the line from shoulder to wrist, from where it is now, and does not look for anything better on the way. If it is a long way, it goes round the easier side
    if (u > 0) {
      const on = how.mem && how.mem.on && how.w0 > 0; let d = (on ? psiNear(eh.copy(how.mem.last).applyQuaternion(C.q), f) : psiTo(how.was, how.wf, how.wt)) - psi; d = Math.atan2(Math.sin(d), Math.cos(d));
      if (Math.abs(d) > 1.8) { const o = d - 2 * Math.PI * Math.sign(d), hard = (x) => cost(psi + x * 0.33, f) + cost(psi + x * 0.67, f); if (hard(o) + Math.abs(o) < hard(d) + Math.abs(d)) d = o; }
      psi += d * (on ? Math.min(1, u / how.w0) : u);
    }
    { cost(psi, f, true); el.copy(out.e); const k = how.tied ? 1 : smooth(u * 5); aim(s, hw, bat.B, bat.N, cap.S, C, el, 10 + 400 * k, f, 8 + 300 * k, 'film'); }
    solve(psi, f, true, 14);
    // An elbow that has found its place stays on that side, unless the other one is a good deal easier for it
    if (how.mem) { const m = how.mem; if (m.on && u <= 0) { const p = out.psi, g = out.phi, q = out.q; solve(psiNear(eh.copy(m.had).applyQuaternion(C.q), m.hf), m.hf, true, 8); if (!(out.q < q + 0.5)) { out.psi = p; out.phi = g; } } settle(m, how.dt, how.leap); }
  } else { aim(s, hw, bat.B, bat.N, cap.S, C, ce, 1.6, LIE[s], 0.6); solve(psiOf(ce), lie, true, 8); } cost(out.psi, out.phi, true);
  res.W.lerp(out.W, w); res.e.lerp(out.e, w); if (res.e.lengthSq() < 1e-4) res.e.copy(out.e); res.e.normalize(); res.H.slerp(toHand(out.a, out.d, hq), w); return res;
}
// An elbow does not leap. When the place it wants (out) is suddenly somewhere else, it goes on the way it was going and is brought round from there: how far it still has to go
// round the line from shoulder to wrist (d), and the hand round the handle (g), dies away in a tenth of a second. m: what it remembers of itself, in the axes of his chest.
// had: the place it wanted, go: how that was moving; last: the place it had, with went: how that was; hf, lf: the hand on the handle, the same. m.on: it was there in the picture before
const memory = () => ({ on: false, had: new V3(), go: new V3(), last: new V3(), went: new V3(), hf: 0, lf: 0, d: 0, v: 0, g: 0, w: 0 }), SOON = 32, el1 = new V3(), eh = new V3(), qk = new Quat();
function settle(m, dt, leap = 1.2) {
  const p = out.psi, g = out.phi; qk.copy(C.q).invert(); cost(p, g, true); elbowAt(el1); el1.applyQuaternion(qk); let leapt = false;
  if (!m.on || !(dt > 0)) { if (!m.on) { m.d = m.v = m.g = m.w = 0; m.go.set(0, 0, 0); m.went.set(0, 0, 0); } }
  else {
    const most = 0.05 + 0.13 * (dt * 60) ** 2; leapt = eh.copy(m.had).add(m.go).distanceTo(el1) > most || Math.abs(g - m.hf) > 1.6 * most;
    if (leapt) {
      const g0 = clamp(m.lf, g - 1.2, g + 1.2); let d = psiNear(eh.copy(m.last).addScaledVector(m.went, 0.8).applyQuaternion(C.q), g0) - p; d = Math.atan2(Math.sin(d), Math.cos(d));
      // (a long way round: by the easier side)
      if (Math.abs(d) > 1.8) { const o = d - 2 * Math.PI * Math.sign(d), hard = (x) => cost(p + x * 0.33, g) + cost(p + x * 0.67, g); if (hard(o) + 2 * Math.abs(o) < hard(d) + 2 * Math.abs(d)) d = o; }
      m.d = d; m.g = g0 - g; m.v = m.w = 0;
    } else if (m.d || m.g || m.v || m.w) { const e = Math.exp(-SOON * dt), a = m.v + SOON * m.d, b = m.w + SOON * m.g; m.d = (m.d + a * dt) * e; m.v = (m.v - SOON * a * dt) * e; m.g = (m.g + b * dt) * e; m.w = (m.w - SOON * b * dt) * e; if (Math.abs(m.d) + Math.abs(m.g) + 0.02 * (Math.abs(m.v) + Math.abs(m.w)) < 2e-3) m.d = m.g = m.v = m.w = 0; }
  }
  if (m.on && dt > 0 && !leapt) m.go.subVectors(el1, m.had); m.had.copy(el1); m.hf = g;
  if (m.d || m.g) {
    // (his hand does not come off the handle for that, not by more than a glove hides, nor his wrist go far where a wrist does not: then he goes over to it as much faster as it takes. leap: how much he minds that)
    const hard = () => Math.max(0, Math.abs(out.flex) - 1.5) + Math.max(0, Math.abs(out.dev) - 1.05) + Math.max(0, Math.abs(out.pro) - 1.85) + 4 * Math.max(0, Math.abs(out.slip) - 0.02), far = Math.abs(m.d) + 0.5 * Math.abs(m.g); let f = 1, best = 1e9;
    for (let k = 0; k <= 8; k++) { const x = 1 - k / 8; if (leap * k / 8 * far >= best) break; cost(p + m.d * x, g + m.g * x, true); const v = leap * k / 8 * far + hard(); if (v < best - 1e-3) { best = v; f = x; } }
    if (f < 1) { m.d *= f; m.g *= f; m.v *= f; m.w *= f; } cost(p + m.d, g + m.g, true); elbowAt(el1); el1.applyQuaternion(qk);
  }
  if (m.on && dt > 0) m.went.subVectors(el1, m.last); m.last.copy(el1); m.lf = out.phi; m.on = true;
}
// ---- the wrist. A hand is turned over by the forearm, one of its bones rolling round the other all the way down from the elbow; the
// joint at the end of it only folds and leans, and gives a little. So the turn a hand has about its forearm is shared: half of it
// each, and as soon as the wrist has had its 20 degrees all the rest is the forearm's, as far as that goes. What neither can do is
// not done: whatever asked for it (a hand placed behind a back, a captured clip, a ball to be reached) gets the nearest a man has.
// Radians. flex: towards the palm or the back of the hand; dev: towards the thumb or the little finger; roll: about the forearm;
// fore: how far the forearm turns from thumb-up (which is how the model was made)
// fist: how far it folds with the fingers clenched, towards the palm and back. (Try it: the tendons are too short for more.)
// bat: with a handle in it, that being held firmly and the gloves hiding most of it. It gets a little more before he lets the grip slip
const D = Math.PI / 180, WRIST = { flex: 65 * D, dev: 25 * D, roll: 20 * D, fore: 78 * D, fist: [18 * D, 42 * D], bat: { flex: 72 * D, dev: 45 * D, fore: 92 * D } };
// up to four fifths of the way it is as free as asked, and from there on it gives less and less: no joint ever hits a stop
const give = (x, most) => { const a = Math.abs(x), k = 0.8 * most; return a <= k ? x : Math.sign(x) * (k + (most - k) * (1 - Math.exp((k - a) / (most - k)))); };
const turnOf = (q, x, y, z) => { let a = 2 * Math.atan2(q.x * x + q.y * y + q.z * z, q.w); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; return a; };
const share = (T) => clamp(T * 0.5, -WRIST.roll, WRIST.roll);               // the hand's part of a turn T; the forearm's is the rest
const res_ = { q: new Quat(), T: 0, fore: 0, hand: 0, flex: 0, dev: 0, asked: { T: 0, flex: 0, dev: 0 } }, su = new V3(), wx_ = new V3(), qe = new Quat();
// rel: the hand's turn on a forearm that has not been turned at all, both from how the model was made. u: along the forearm, a: towards the
// thumb and at right angles to it, both at rest. s: 0 left, 1 right. was: T a moment ago: a hand at the end of what it can do that way
// stays there until it is a good deal nearer from the other side. held: 0..1, how firmly the hand is on a bat, which settles how it
// lies. clench: 0..1, an open hand to a fist. Gives fore, the turn for the forearm, and q, the hand's turn on it after that.
function wrist(rel, u, a, s, was, held, clench) {
  let T = turnOf(rel, u.x, u.y, u.z); if (was !== undefined) { const n = T + 2 * Math.PI * Math.round((was - T) / (2 * Math.PI)); if (Math.abs(n) < 1.25 * Math.PI) T = n; }
  // (round a handle it is where the handle has it right up to the end of what it can do)
  const h0 = share(T), k = held || 0, most = (x, a, b) => { const g = give(x, a); return k > 0 ? g + (clamp(x, -b, b) - g) * k : g; }, fore = most(T - h0, WRIST.fore, WRIST.bat.fore);
  // which way the hand points, seen from the forearm once that has been turned
  su.copy(u).applyQuaternion(rel); wx_.crossVectors(u, a); const c = Math.cos(fore), n = Math.sin(fore), x0 = su.dot(a), z0 = su.dot(wx_), al = su.dot(u), x = x0 * c + z0 * n, y = (z0 * c - x0 * n) * (s ? -1 : 1);
  // (asked to lean right over, how far it is folded means less and less)
  const dev = Math.asin(clamp(x, -1, 1)), flex = Math.atan2(y, al) * smooth(2 * Math.cos(dev)), F_ = most(flex, WRIST.flex + (WRIST.fist[flex > 0 ? 0 : 1] - WRIST.flex) * (clench || 0), WRIST.bat.flex), V = most(dev, WRIST.dev, WRIST.bat.dev);
  res_.asked.T = T; res_.asked.flex = flex; res_.asked.dev = dev; res_.T = T; res_.fore = fore; res_.hand = h0; res_.flex = F_; res_.dev = V;
  lay(res_, u, a, s); return res_;
}
// the hand's turn from how far it is folded, leaned and rolled
function lay(w, u, a, s) {
  const cv = Math.cos(w.dev); wx_.crossVectors(u, a); su.copy(u).multiplyScalar(cv * Math.cos(w.flex)).addScaledVector(a, Math.sin(w.dev)).addScaledVector(wx_, cv * Math.sin(w.flex) * (s ? -1 : 1));
  return w.q.setFromUnitVectors(u, su).multiply(qe.setFromAxisAngle(u, w.hand));
}
export const Arms = { setup, body, bodyOf, shoulder, aim, cost, solve, psiOf, psiTo, strain, clear, room, hold, settle, memory, wrist, lay, turnOf, WRIST, LIE, out, C, apart, get ready() { return !!R; } };
