// Players are built from capsules and posed with two-bone IK: every animation
// is just a set of targets for the hips, hands, feet (and the bat).
// Local frame of a player: +X is his left, +Y up, +Z the way he faces.
import * as THREE from 'three';
import * as BATS from '../core/batsmen.js';
import { clamp, lerp, smooth, DEG } from '../core/util.js';

const V3 = THREE.Vector3;
const COIL = { hips: -0.20, shoulders: -0.27 };        // a batsman wound up, at the top of the backlift
const UP = new V3(0, 1, 0);
const SPINE = 0.50, SH_W = 0.19, HIP_W = 0.09, UARM = 0.29, FARM = 0.27, THIGH = 0.44, SHIN = 0.44;
const geos = {}, mats = {};
const cap = (r, len) => geos['c' + r + '_' + len] || (geos['c' + r + '_' + len] = new THREE.CapsuleGeometry(r, len, 3, 8));
const ball = (r) => geos['s' + r] || (geos['s' + r] = new THREE.SphereGeometry(r, 10, 8));
const box = (x, y, z) => geos['b' + x + '_' + y + '_' + z] || (geos['b' + x + '_' + y + '_' + z] = new THREE.BoxGeometry(x, y, z));
const mat = (color) => mats[color] || (mats[color] = new THREE.MeshLambertMaterial({ color }));
const t1 = new V3(), t2 = new V3(), t3 = new V3();
const sx = new V3(), fw = new V3(), hxv = new V3(), neck = new V3(), sL = new V3(), sR = new V3(), hL = new V3(), hR = new V3();
const jA = new V3(), pole = new V3();
const mtx = new THREE.Matrix4();

function newPose() {
  return {
    hip: new V3(0, 0.93, 0), lean: new V3(0, 1, 0), twist: 0, hipTwist: 0, headYaw: 0, headPitch: 0,
    handL: new V3(0.27, 0.86, 0.03), handR: new V3(-0.27, 0.86, 0.03),
    footL: new V3(0.11, 0.07, 0), footR: new V3(-0.11, 0.07, 0),
    tiltX: 0, tiltZ: 0, lift: 0,
    toeL: 0, toeR: 0,                                    // each foot's own turn, on top of the hips'
    heelL: 0, heelR: 0,                                  // how far each heel is up, the ball of the foot staying where it is
    batOn: 0, batG: new V3(-0.2, 0.8, 0.24), batB: new V3(0, -1, 0), batN: new V3(1, 0, 0),
    elbL: new V3(), elbR: new V3(), phL: 0, phR: 0,      // which way each elbow points and, with a bat, how far each hand is turned round the handle (nothing: work it out)
    palmL: new V3(), palmR: new V3(),                    // which way each palm is shown, and by its length how much that matters (nothing: as the arm brings it)
    hL: 'RELAXED', hR: 'RELAXED',                        // and what the fingers are doing: one of HANDS
  };
}

// ---- what a hand can be doing. Degrees each finger is bent at its three joints, from the knuckle out: thumb, index, middle, ring,
// little; `across` is how far the thumb has come over in front of the palm, `apart` how much of the model's own spread is left
// between the fingers (1: as wide as it was made, 0: closed up). The body (human.js) puts them on, and goes from one to the next.
const hand = (thumb, index, middle, ring, little, across, apart) => Float32Array.from([].concat(thumb, index, middle, ring, little, across).map((x) => x * DEG).concat(apart));
const HANDS = {
  RELAXED: hand([10, 14, 16], [18, 26, 15], [22, 30, 18], [26, 33, 20], [29, 35, 22], 24, 0.30),       // hanging, walking, running, resting: each finger a little more than the last
  FIST: hand([18, 26, 40], [72, 96, 48], [74, 98, 48], [76, 98, 48], [78, 96, 46], 40, 0.10),           // clenched, the thumb across the front of the fingers
  LOOSE: hand([14, 20, 26], [42, 62, 30], [46, 66, 32], [50, 68, 33], [54, 68, 34], 32, 0.15),          // half shut, as a man has them who is running
  POINT_OUT: hand([22, 26, 36], [-4, 4, 3], [74, 96, 46], [76, 98, 48], [78, 96, 46], 48, 1),           // that is out: the first finger as straight as it goes, the rest a fist
  CUPPED_CATCH: hand([12, 14, 16], [20, 28, 18], [23, 31, 20], [26, 33, 21], [28, 34, 22], 34, 0.60),   // ready for the ball: open, rounded, the little fingers brought in
  // and round something: a cricket ball, the handle of a bat
  BALL: hand([14, 12, 18], [42, 50, 34], [45, 52, 36], [46, 52, 36], [48, 52, 36], 30, 0.55),
  BAT: hand([18.4, 15.8, 26.4], [66, 76.5, 52.7], [66, 76.5, 52.7], [66, 76.5, 52.7], [66, 76.5, 52.7], 0, 1),
};

function copyPose(a, b) {
  a.hip.copy(b.hip); a.lean.copy(b.lean); a.twist = b.twist; a.hipTwist = b.hipTwist; a.headYaw = b.headYaw; a.headPitch = b.headPitch;
  a.handL.copy(b.handL); a.handR.copy(b.handR); a.footL.copy(b.footL); a.footR.copy(b.footR);
  a.tiltX = b.tiltX; a.tiltZ = b.tiltZ; a.lift = b.lift; a.toeL = b.toeL; a.toeR = b.toeR; a.heelL = b.heelL; a.heelR = b.heelR; a.batOn = b.batOn; a.batG.copy(b.batG); a.batB.copy(b.batB); a.batN.copy(b.batN); a.elbL.copy(b.elbL); a.elbR.copy(b.elbR); a.phL = b.phL; a.phR = b.phR;
  a.palmL.copy(b.palmL); a.palmR.copy(b.palmR); a.hL = b.hL; a.hR = b.hR;
}
// a direction swings round to another at an even rate (rather than cutting the corner and whipping through the middle)
const tv = new V3();
function turnTo(a, b, k) {
  if (k <= 0) return; if (k >= 1) { a.copy(b); return; } const la = a.length(), lb = b.length(); if (la < 1e-4 || lb < 1e-4) { a.lerp(b, k); return; }
  const c = Math.max(-1, Math.min(1, a.dot(b) / la / lb)), an = Math.acos(c); if (an < 0.02) { a.lerp(b, k); return; }
  tv.copy(b).multiplyScalar(1 / lb).addScaledVector(a, -c / la); if (tv.lengthSq() < 1e-5) tv.set(0.3, 0.1, 1).addScaledVector(a, -tv.dot(a) / la / la); tv.normalize();
  a.multiplyScalar(Math.cos(an * k) / la).addScaledVector(tv, Math.sin(an * k)).multiplyScalar(la + (lb - la) * k);
}
function mixPose(a, b, k) {
  a.hip.lerp(b.hip, k); a.lean.lerp(b.lean, k); a.handL.lerp(b.handL, k); a.handR.lerp(b.handR, k); a.footL.lerp(b.footL, k); a.footR.lerp(b.footR, k);
  a.twist += (b.twist - a.twist) * k; a.hipTwist += (b.hipTwist - a.hipTwist) * k;
  a.headYaw += (b.headYaw - a.headYaw) * k; a.headPitch += (b.headPitch - a.headPitch) * k;
  a.tiltX += (b.tiltX - a.tiltX) * k; a.tiltZ += (b.tiltZ - a.tiltZ) * k; a.lift += (b.lift - a.lift) * k;
  a.toeL += (b.toeL - a.toeL) * k; a.toeR += (b.toeR - a.toeR) * k; a.heelL += (b.heelL - a.heelL) * k; a.heelR += (b.heelR - a.heelR) * k;
  a.batOn = b.batOn; a.batG.lerp(b.batG, k); turnTo(a.batB, b.batB, k); turnTo(a.batN, b.batN, k); a.elbL.lerp(b.elbL, k); a.elbR.lerp(b.elbR, k); a.phL += (b.phL - a.phL) * k; a.phR += (b.phR - a.phR) * k;
  a.palmL.lerp(b.palmL, k); a.palmR.lerp(b.palmR, k); if (k > 0.1) { a.hL = b.hL; a.hR = b.hR; }                 // (the fingers have a pace of their own)
}

// For moves that must be where they should be when they should be (a bat meeting a ball, hands meeting a throw): follow
// the target exactly, and only let the difference from the pose he was in when the move began die away over T seconds.
const VEC = ['hip', 'lean', 'handL', 'handR', 'footL', 'footR', 'batG', 'batB', 'batN', 'elbL', 'elbR', 'palmL', 'palmR'], NUM = ['phL', 'phR', 'twist', 'hipTwist', 'headYaw', 'headPitch', 'tiltX', 'tiltZ', 'lift', 'toeL', 'toeR', 'heelL', 'heelR'];
// Tb: the same for his feet, hips and shoulders, if they may take longer about it
const SLOW = { hip: 1, lean: 1, footL: 1, footR: 1, twist: 1, hipTwist: 1, toeL: 1, toeR: 1, heelL: 1, heelR: 1 };
// by: seconds until his hands have to be somewhere. By then his body is near enough for them to get there, whatever Tb says
const NEAR = 0.14;
function trackPose(r, dt, key, T, Tb, by) {
  const c = r.cur, g = r.tgt;
  if (r.trKey !== key) {
    r.trKey = key; r.trT = 0; const o = r.trOff || (r.trOff = newPose());
    for (const k of VEC) o[k].subVectors(c[k], g[k]);
    for (const k of NUM) o[k] = c[k] - g[k];
    if (!c.batOn && g.batOn) { o.batG.set(0, 0, 0); o.batB.set(0, 0, 0); o.batN.set(0, 0, 0); }
  }
  r.trT += dt;
  const w = 1 - smooth(r.trT / T), o = r.trOff, far = by ? Math.min(1, NEAR / (o.hip.length() + 0.5 * o.lean.length() + 1e-6)) : 1, wb = (1 - smooth(r.trT / (Tb || T))) * (1 + (far - 1) * smooth(r.trT / (by || 1)));
  copyPose(c, g);
  if (w > 0 || wb > 0) { for (const k of VEC) c[k].addScaledVector(o[k], SLOW[k] ? wb : w); for (const k of NUM) c[k] += o[k] * (SLOW[k] ? wb : w); }
}
// k: how stiffly to follow the target, or { key, T } to track it exactly
function followPose(r, dt, k) {
  if (r.fresh) { copyPose(r.cur, r.tgt); r.fresh = false; r.trKey = null; return; }
  if (k && k.key !== undefined) trackPose(r, dt, k.key, k.T || 0.09, k.Tb, k.by);
  else { r.trKey = null; mixPose(r.cur, r.tgt, 1 - Math.exp(-(k || 16) * dt)); }
}

// Two-bone IK: joint J and (clamped) end E for a limb from S reaching for T.
function ik(S, T, l1, l2, poleDir, J, E) {
  t1.subVectors(T, S);
  let d = t1.length();
  const maxd = l1 + l2 - 0.004, mind = Math.abs(l1 - l2) + 0.03;
  if (d < 1e-5) { t1.set(0, -1, 0); d = 1; }
  const dc = Math.min(maxd, Math.max(mind, d));
  t1.multiplyScalar(1 / d);
  const a = (l1 * l1 - l2 * l2 + dc * dc) / (2 * dc);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  t2.copy(poleDir).addScaledVector(t1, -poleDir.dot(t1));
  if (t2.lengthSq() < 1e-6) t2.set(0, 0, 1).addScaledVector(t1, -t1.z);
  t2.normalize();
  J.copy(S).addScaledVector(t1, a).addScaledVector(t2, h);
  E.copy(S).addScaledVector(t1, dc);
}
function seg(mesh, A, Bv) {
  mesh.position.addVectors(A, Bv).multiplyScalar(0.5);
  t3.subVectors(Bv, A);
  if (t3.lengthSq() < 1e-8) t3.set(0, 1, 0);
  mesh.quaternion.setFromUnitVectors(UP, t3.normalize());
}

class Rig {
  // kit: { shirt, pants, skin, trim, head: 'cap'|'helmet'|'hat', pads, gloves, bat }
  constructor(kit) {
    const g = this.g = new THREE.Group();
    const body = this.body = new THREE.Group();
    g.add(body);
    const shirt = mat(kit.shirt), pants = mat(kit.pants || kit.shirt), skin = mat(kit.skin), trim = mat(kit.trim);
    const padM = mat('#f1eee4'), shoe = mat('#f4f3ee'), glove = mat(kit.gloveColor || '#f1eee4');
    const add = (geo, m) => { const x = new THREE.Mesh(geo, m); body.add(x); return x; };
    this.torso = add(cap(0.15, 0.30), shirt); this.torso.scale.set(1.14, 1, 0.74);
    this.pelvis = add(cap(0.115, 0.10), pants);
    this.uaL = add(cap(0.052, UARM), shirt); this.uaR = add(cap(0.052, UARM), shirt);
    this.faL = add(cap(0.042, FARM), kit.sleeves ? shirt : skin); this.faR = add(cap(0.042, FARM), kit.sleeves ? shirt : skin);
    this.hdL = add(ball(kit.gloves ? 0.062 : 0.046), kit.gloves ? glove : skin);
    this.hdR = add(ball(kit.gloves ? 0.062 : 0.046), kit.gloves ? glove : skin);
    this.thL = add(cap(0.078, THIGH), pants); this.thR = add(cap(0.078, THIGH), pants);
    this.shL = add(cap(kit.pads ? 0.082 : 0.058, SHIN), kit.pads ? padM : pants);
    this.shR = add(cap(kit.pads ? 0.082 : 0.058, SHIN), kit.pads ? padM : pants);
    this.ftL = add(box(0.1, 0.08, 0.27), shoe); this.ftR = add(box(0.1, 0.08, 0.27), shoe);
    // head
    const head = this.head = new THREE.Group();
    body.add(head);
    const skull = new THREE.Mesh(ball(0.105), skin); head.add(skull);
    if (kit.head === 'helmet') {
      const sh = new THREE.Mesh(ball(0.128), mat(kit.helmet || kit.shirt)); sh.scale.set(1, 0.92, 1.05); sh.position.y = 0.025; head.add(sh);
      const peak = new THREE.Mesh(box(0.2, 0.02, 0.1), mat(kit.helmet || kit.shirt)); peak.position.set(0, 0.03, 0.15); head.add(peak);
      const grille = new THREE.Mesh(box(0.17, 0.085, 0.012), mat('#2b2f33')); grille.position.set(0, -0.045, 0.125); head.add(grille);
    } else if (kit.head === 'hat') {
      const brim = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.2, 0.014, 14), mat('#f1eee4')); brim.position.y = 0.06; head.add(brim);
      const crown = new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.112, 0.09, 12), mat('#f1eee4')); crown.position.y = 0.105; head.add(crown);
    } else {
      const capM = new THREE.Mesh(new THREE.SphereGeometry(0.111, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.5), trim); capM.position.y = 0.012; head.add(capM);
      const brim = new THREE.Mesh(box(0.15, 0.012, 0.1), trim); brim.position.set(0, 0.03, 0.13); head.add(brim);
    }
    // bat: origin at the grip, +Y towards the toe, +Z the face
    if (kit.bat) {
      const bat = this.bat = new THREE.Group();
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.30, 8), mat('#2d3a52')); handle.position.y = 0.0;
      const blade = new THREE.Mesh(box(0.108, 0.57, 0.04), mat('#e6cf9c')); blade.position.y = 0.435;
      const spine = new THREE.Mesh(box(0.06, 0.5, 0.03), mat('#d9bf86')); spine.position.set(0, 0.43, -0.03);
      const sticker = new THREE.Mesh(box(0.11, 0.12, 0.042), trim); sticker.position.y = 0.26;
      bat.add(handle, blade, spine, sticker);
      body.add(bat);
    }
    this.cur = newPose(); this.tgt = newPose();
    this.eL = new V3(); this.eR = new V3();            // where the hands ended up
    this.kL = new V3(); this.kR = new V3();
    this.fresh = true; this.phase = Math.random() * 6; this.seed = Math.random() * 10;
    this.blob = null;
  }

  place(x, z, yaw) { this.g.position.x = x; this.g.position.z = z; this.g.rotation.y = yaw; }

  // Move towards the target pose; k is the stiffness (higher = snappier).
  step(dt, k) {
    followPose(this, dt, k);
    this.apply(this.cur);
  }

  apply(p) {
    const hip = p.hip;
    t1.copy(p.lean).normalize();
    const lean = neck.copy(t1);                        // reuse neck as the lean dir for a moment
    sx.set(Math.cos(p.twist), 0, -Math.sin(p.twist));
    sx.addScaledVector(lean, -sx.dot(lean)).normalize();
    fw.crossVectors(sx, lean);
    // torso
    mtx.makeBasis(sx, lean, fw);
    this.torso.quaternion.setFromRotationMatrix(mtx);
    this.torso.position.copy(hip).addScaledVector(lean, 0.29);
    sL.copy(hip).addScaledVector(lean, SPINE - 0.06).addScaledVector(sx, SH_W);
    sR.copy(hip).addScaledVector(lean, SPINE - 0.06).addScaledVector(sx, -SH_W);
    this.head.position.copy(hip).addScaledVector(lean, SPINE + 0.165);
    this.head.rotation.set(p.headPitch, p.headYaw, 0, 'YXZ');
    // pelvis and hip joints
    hxv.set(Math.cos(p.hipTwist), 0, -Math.sin(p.hipTwist));
    this.pelvis.position.copy(hip).addScaledVector(lean, 0.02);
    this.pelvis.quaternion.setFromUnitVectors(UP, hxv);
    hL.copy(hip).addScaledVector(hxv, HIP_W); hR.copy(hip).addScaledVector(hxv, -HIP_W);
    // arms: elbows hang down, back and out
    pole.copy(sx).multiplyScalar(0.45).addScaledVector(lean, -1).addScaledVector(fw, -0.55);
    ik(sL, p.handL, UARM, FARM, pole, jA, this.eL);
    seg(this.uaL, sL, jA); seg(this.faL, jA, this.eL); this.hdL.position.copy(this.eL);
    pole.copy(sx).multiplyScalar(-0.45).addScaledVector(lean, -1).addScaledVector(fw, -0.55);
    ik(sR, p.handR, UARM, FARM, pole, jA, this.eR);
    seg(this.uaR, sR, jA); seg(this.faR, jA, this.eR); this.hdR.position.copy(this.eR);
    // legs: knees point forward
    t3.set(-hxv.z, 0, hxv.x);                          // hips' forward
    const fyaw = Math.atan2(t3.x, t3.z);
    pole.copy(t3).addScaledVector(hxv, 0.18).addScaledVector(UP, 0.25);
    ik(hL, p.footL, THIGH, SHIN, pole, this.kL, jA);
    seg(this.thL, hL, this.kL); seg(this.shL, this.kL, jA);
    this.ftL.position.set(jA.x + Math.sin(fyaw) * 0.07, jA.y - 0.03, jA.z + Math.cos(fyaw) * 0.07); this.ftL.rotation.y = fyaw;
    t3.set(-hxv.z, 0, hxv.x);
    pole.copy(t3).addScaledVector(hxv, -0.18).addScaledVector(UP, 0.25);
    ik(hR, p.footR, THIGH, SHIN, pole, this.kR, jA);
    seg(this.thR, hR, this.kR); seg(this.shR, this.kR, jA);
    this.ftR.position.set(jA.x + Math.sin(fyaw) * 0.07, jA.y - 0.03, jA.z + Math.cos(fyaw) * 0.07); this.ftR.rotation.y = fyaw;
    // bat
    if (this.bat) {
      this.bat.visible = p.batOn > 0.5;
      if (this.bat.visible) {
        t1.copy(p.batB).normalize();
        t2.copy(p.batN).addScaledVector(t1, -p.batN.dot(t1));
        if (t2.lengthSq() < 1e-6) t2.set(1, 0, 0).addScaledVector(t1, -t1.x);
        t2.normalize();
        t3.crossVectors(t1, t2);
        mtx.makeBasis(t3, t1, t2);
        this.bat.quaternion.setFromRotationMatrix(mtx);
        this.bat.position.copy(p.batG);
      }
    }
    this.body.rotation.set(p.tiltX, 0, p.tiltZ);
    this.g.position.y = p.lift;
  }

  // World position of a hand (after apply and a matrix update).
  handWorld(right, out) {
    out.copy(right ? this.eR : this.eL);
    this.g.updateMatrixWorld(true);
    return this.body.localToWorld(out);
  }
  batPoint(dist, out) {                                // a point along the blade
    out.copy(this.cur.batG).addScaledVector(t1.copy(this.cur.batB).normalize(), dist);
    this.g.updateMatrixWorld(true);
    return this.body.localToWorld(out);
  }
}

// ------------------------------------------------------------------ poses
const P = {};
function hands(p, left, right) { p.hL = left; p.hR = right || left; }
function base(p) {
  p.hip.set(0, 0.93, 0); p.lean.set(0, 1, 0); p.twist = 0; p.hipTwist = 0; p.headYaw = 0; p.headPitch = 0;
  p.handL.set(0.27, 0.86, 0.03); p.handR.set(-0.27, 0.86, 0.03);
  p.footL.set(0.11, 0.07, 0); p.footR.set(-0.11, 0.07, 0);
  p.tiltX = 0; p.tiltZ = 0; p.lift = 0; p.batOn = 0; p.toeL = 0; p.toeR = 0; p.heelL = 0; p.heelR = 0; p.elbL.set(0, 0, 0); p.elbR.set(0, 0, 0); p.phL = 0; p.phR = 0;
  p.palmL.set(0, 0, 0); p.palmR.set(0, 0, 0); hands(p, 'RELAXED'); return p;
}
P.base = base;

P.idle = function (p, t, seed) {
  base(p);
  const s = Math.sin(t * 1.6 + seed);
  p.hip.y += 0.004 * s; p.handL.z += 0.012 * s; p.handR.z -= 0.012 * s;
  p.headYaw = 0.22 * Math.sin(t * 0.37 + seed * 3);
};

// Fielders walking in and setting themselves as the bowler runs up. w: 0 upright .. 1 crouched.
P.ready = function (p, t, w, seed) {
  base(p);
  p.hip.set(0, 0.93 - 0.16 * w, -0.05 * w); p.lean.set(0, 1, 0.48 * w);
  p.handL.set(0.17 + 0.1 * (1 - w), 0.86 - 0.22 * w, 0.03 + 0.36 * w);
  p.handR.set(-0.17 - 0.1 * (1 - w), 0.86 - 0.22 * w, 0.03 + 0.36 * w);
  p.footL.set(0.11 + 0.11 * w, 0.07, 0.03); p.footR.set(-0.11 - 0.11 * w, 0.07, -0.03);
  p.headPitch = -0.25 * w; if (w > 0.4) hands(p, 'CUPPED_CATCH');
  p.hip.y += 0.004 * Math.sin(t * 2 + (seed || 0));
};

// An easy walk: heel down in front, the body riding over it, the heel peeling off behind; the hips roll and the arms hang
// and swing against the legs. ph: 0 as the left heel lands.
const WALK = 1.30, footAt = (f, q) => {
  f -= Math.floor(f);
  if (f < 0.62) { const k = f / 0.62; q.z = 0.38 - 0.62 * WALK * k; q.y = 0.07 + 0.09 * Math.pow(clamp((k - 0.70) / 0.30, 0, 1), 1.6); }
  else { const u = (f - 0.62) / 0.38, e = u * u * (3 - 2 * u); q.z = 0.38 - 0.62 * WALK + 0.62 * WALK * (0.35 * u + 0.65 * e); q.y = 0.07 + 0.09 * Math.pow(1 - u, 1.3) + 0.045 * Math.sin(Math.PI * u); }
};
const easy = (sp) => clamp(sp / 0.12, 0.3, 1);              // slower still, and the steps get shorter
P.walk = function (p, ph, sp) {
  base(p); const a = sp === undefined ? 1 : easy(sp);
  const c = Math.cos(ph), s = Math.sin(ph), f = ph / (Math.PI * 2);
  footAt(f, p.footL); footAt(f + 0.5, p.footR); p.footL.x = 0.085; p.footR.x = -0.085;
  if (a < 1) { p.footL.z *= a; p.footR.z *= a; p.footL.y = 0.07 + (p.footL.y - 0.07) * (0.4 + 0.6 * a); p.footR.y = 0.07 + (p.footR.y - 0.07) * (0.4 + 0.6 * a); }
  p.hip.set(0.020 * s, 0.908 - 0.016 * a * Math.cos(2 * ph) + 0.018 * (1 - a), 0.01); p.lean.set(-0.012 * s, 1, 0.035);
  p.handL.set(0.285, 0.855 + 0.035 * Math.max(0, -c), 0.045 - 0.17 * a * c); p.handR.set(-0.285, 0.855 + 0.035 * Math.max(0, c), 0.045 + 0.17 * a * c);
  p.twist = 0.10 * a * c; p.hipTwist = -0.07 * a * c;
};
let wpose = null; const walkPose = () => wpose || (wpose = newPose());

// ph: stride phase in radians, sp: 0 walk .. 1 sprint
P.run = function (p, ph, sp) {
  if (sp < 0.24) { P.walk(p, ph, sp); return; }
  base(p);
  const c = Math.cos(ph), s = Math.sin(ph);
  const S = 0.17 + 0.41 * sp, Lh = 0.05 + 0.31 * sp, A = 0.10 + 0.30 * sp;
  p.hip.set(0, 0.91 - 0.03 * sp + (0.012 + 0.022 * sp) * Math.cos(2 * ph), 0);
  p.lean.set(0, 1, 0.05 + 0.33 * sp);
  // the swinging foot comes through high (knee drive) after kicking up behind
  const upL = Math.max(0, -s), upR = Math.max(0, s);
  p.footL.set(0.10, 0.07 + Lh * upL + 0.14 * sp * upL * Math.max(0, -c), S * c + 0.03);
  p.footR.set(-0.10, 0.07 + Lh * upR + 0.14 * sp * upR * Math.max(0, c), -S * c + 0.03);
  // arms: elbows bent, the hand rises as it comes forward
  const hang = 0.15 * clamp(1 - sp / 0.3, 0, 1);            // at a walk the arms just hang and swing
  p.handL.set(0.21 + 0.2 * hang, 1.02 - hang - (0.07 + 0.11 * sp) * c, 0.08 - 0.4 * hang - A * c);
  p.handR.set(-0.21 - 0.2 * hang, 1.02 - hang + (0.07 + 0.11 * sp) * c, 0.08 - 0.4 * hang + A * c);
  p.twist = (0.08 + 0.16 * sp) * c;
  p.hipTwist = -0.06 * sp * c;
  if (sp < 0.36) { P.walk(walkPose(), ph); mixPose(p, walkPose(), 1 - (sp - 0.24) / 0.12); }
};
// how far one full stride cycle carries a runner at that effort (keeps the feet from skating)
P.strideLen = function (sp) { const run = 0.78 + 1.58 * sp; return sp < 0.24 ? WALK * easy(sp) : sp < 0.36 ? WALK + (run - WALK) * (sp - 0.24) / 0.12 : run; };

// rise: 0 crouched behind the stumps .. 1 up on his feet
P.keeper = function (p, t, rise) {
  base(p);
  const w = 1 - rise;
  p.hip.set(0, 0.86 - 0.36 * w, -0.06 - 0.06 * w); p.lean.set(0, 1, 0.35 + 0.25 * w);
  p.footL.set(0.20 + 0.06 * w, 0.07, 0.03); p.footR.set(-0.20 - 0.06 * w, 0.07, 0.03);
  p.handL.set(0.09, 0.72 - 0.34 * w, 0.42); p.handR.set(-0.09, 0.72 - 0.34 * w, 0.42); hands(p, 'CUPPED_CATCH');
  p.headPitch = -0.2 - 0.2 * w;
};

// The keeper skipping sideways to cover the line. dir: +1 to his left, -1 to his right.
P.keeperShuffle = function (p, t, rise, ph, dir) {
  P.keeper(p, t, Math.max(rise, 0.35));
  const s = Math.sin(ph);
  p.footL.y += 0.07 * Math.max(0, s); p.footR.y += 0.07 * Math.max(0, -s);
  p.footL.x += 0.07 * dir * s; p.footR.x += 0.07 * dir * s;
  p.hip.y += 0.02 * Math.abs(s); p.lean.x += 0.10 * dir;
};

// Bring both hands to a point (local coordinates), bending and leaning to get there.
P.reach = function (p, tx, ty, tz, w) {
  const d = Math.hypot(tx, tz);
  if (d > 0.75) { tx *= 0.75 / d; tz *= 0.75 / d; }
  ty = clamp(ty, 0.08, 2.3);
  t1.set(tx + 0.07, ty, tz); p.handL.lerp(t1, w);
  t1.set(tx - 0.07, ty, tz); p.handR.lerp(t1, w);
  p.lean.x += tx * 0.5 * w; p.lean.z += tz * 0.5 * w;
  if (ty < 0.8) { p.hip.y -= (0.8 - ty) * 0.55 * w; p.lean.z += (0.8 - ty) * 0.5 * w; }
  if (ty > 1.9) p.lift += (ty - 1.9) * 0.5 * w;
  p.headPitch = (ty > 1.5 ? -0.5 : 0.3) * w; if (w > 0.25) hands(p, 'CUPPED_CATCH');
};

// side: +1 to his left, -1 to his right. u: 0..1 through the dive and getting up.
// A full-length dive: sink and push off, go out flat with the arms after the ball, land, then get the knees
// under and stand. u: 0..1 over the whole thing. The body turns about its middle, so the view moves the feet
// by diveShift(u) along the dive to keep it there.
function diveAngle(u) { return 1.38 * smooth((u - 0.07) / 0.17) * (1 - smooth((u - 0.60) / 0.26)); }
P.diveShift = function (u) { return 0.5 * smooth((u - 0.07) / 0.17) - 0.9 * Math.sin(diveAngle(u)); };
P.dive = function (p, side, u) {
  base(p);
  const dip = smooth(u / 0.09), go = smooth((u - 0.07) / 0.17), up = smooth((u - 0.60) / 0.26), stand = smooth((u - 0.82) / 0.18);
  const ext = go * (1 - up), crouch = 0.20 * dip * (1 - go) + 0.40 * up * (1 - stand);
  p.tiltZ = -side * diveAngle(u);
  p.hip.set(0, 0.93 - crouch, 0);
  p.lean.set(side * (0.22 * dip * (1 - go) + 0.14 * ext), 1, 0.05 + 0.5 * up * (1 - stand));
  t1.set(side * 0.24 + 0.09, 1.90, 0.16); p.handL.lerp(t1, ext);
  t1.set(side * 0.24 - 0.09, 1.90, 0.16); p.handR.lerp(t1, ext);
  const push = up * (1 - stand);                        // hands down by the knees as he gets up
  t1.set(0.12, 0.70, 0.30); p.handL.lerp(t1, push); t1.set(-0.12, 0.70, 0.30); p.handR.lerp(t1, push);
  p.footL.set(0.12 + 0.06 * ext, 0.07 + (side > 0 ? 0 : 0.12) * ext, -0.04 - 0.10 * ext);
  p.footR.set(-0.12 - 0.06 * ext, 0.07 + (side > 0 ? 0.12 : 0) * ext, 0.06 + 0.12 * ext);
  p.lift = 0.05 * ext + 0.22 * Math.sin(Math.PI * clamp((u - 0.07) / 0.2, 0, 1));
  p.headPitch = -0.3 * ext + 0.2 * push; if (stand < 0.5) hands(p, 'CUPPED_CATCH');
};

P.pick = function (p, u) {
  base(p);
  const w = Math.sin(Math.PI * clamp(u, 0, 1)), rise = smooth((u - 0.5) / 0.5);
  p.hip.set(0, 0.93 - 0.40 * w, -0.04 * w); p.lean.set(0, 1 - 0.5 * w, 0.9 * w);
  p.handR.set(-0.06, 0.86 - 0.76 * w + 0.24 * rise, 0.03 + 0.44 * w); p.handL.set(0.10, 0.86 - 0.70 * w + 0.24 * rise, 0.03 + 0.40 * w);
  p.footL.set(0.14, 0.07, 0.30 * w); p.footR.set(-0.13, 0.07 + 0.05 * w, -0.34 * w);
  p.headPitch = 0.45 * w; hands(p, 'CUPPED_CATCH');
};

P.hold = function (p) {
  base(p);
  p.handL.set(0.06, 1.14, 0.26); p.handR.set(-0.06, 1.14, 0.26); hands(p, 'CUPPED_CATCH');
};

// u: 0..1 - turn side-on and draw the arm back, step and whip it through, follow through over the front leg.
P.throwing = function (p, u) {
  base(p);
  const cock = smooth(u / 0.38), whip = smooth((u - 0.38) / 0.26), fol = smooth((u - 0.62) / 0.38);
  t1.set(-0.15, 1.2, 0.15); t2.set(-0.36, 1.64, -0.34); p.handR.copy(t1).lerp(t2, cock);
  t2.set(-0.12, 1.78, 0.50); p.handR.lerp(t2, whip);
  t2.set(0.16, 0.86, 0.42); p.handR.lerp(t2, fol);
  t1.set(0.20, 1.42, 0.52); t2.set(0.27, 1.02, 0.08); p.handL.copy(t1).lerp(t2, whip);
  p.twist = -1.05 * cock + 1.75 * whip + 0.25 * fol;
  p.hipTwist = -0.55 * cock + 0.95 * whip;
  p.lean.set(0, 1, -0.14 * cock + 0.50 * whip + 0.18 * fol);
  // the front foot steps at the target; the back leg comes through after release
  const step = Math.sin(Math.PI * clamp(u / 0.4, 0, 1));
  p.footL.set(0.12, 0.07 + 0.10 * step, 0.10 + 0.36 * cock);
  p.footR.set(-0.13, 0.07 + 0.16 * Math.sin(Math.PI * fol), -0.30 + 0.52 * fol);
  p.hip.set(0, 0.90 - 0.05 * whip, 0.10 * whip + 0.10 * fol);
  p.headPitch = 0.05; if (fol < 0.5) p.hR = 'CUPPED_CATCH';
};

// A flick from close in: down low, the arm swinging through past the knee. q: seconds from letting go
P.underarm = function (p, q, T) {
  base(p);
  const back = smooth((q + T) / (T * 0.55)), go = smooth((q + T * 0.45) / (T * 0.45)), fol = smooth(q / 0.25);
  const dn = back * (1 - 0.7 * fol);
  p.hip.set(0, 0.92 - 0.26 * dn, 0.10 * go); p.lean.set(-0.06 * dn, 1, 0.62 * dn); p.twist = -0.35 * back + 0.75 * go;
  t1.set(-0.28, 0.80, -0.34); p.handR.lerp(t1, back); t1.set(-0.12, 0.80, 0.55); p.handR.lerp(t1, go); t1.set(0.02, 1.25, 0.55); p.handR.lerp(t1, fol);
  t1.set(0.32, 0.95, 0.30); p.handL.lerp(t1, back);
  p.footL.set(0.13, 0.07 + 0.08 * Math.sin(Math.PI * clamp(go, 0, 1)), 0.05 + 0.40 * go); p.footR.set(-0.14, 0.07 + 0.05 * fol, -0.24 * back);
  p.headPitch = 0.15;
  const done = smooth((q - 0.22) / 0.3);                 // and up on his feet again to watch it
  if (done > 0) { base(underS); mixPose(p, underS, done); }
};
const underS = newPose();

P.celebrate = function (p, t) {
  base(p);
  const j = Math.abs(Math.sin(t * 6.5));
  p.handL.set(0.3, 1.86 + 0.05 * j, 0.1); p.handR.set(-0.3, 1.86 + 0.05 * j, 0.1);
  p.lift = 0.1 * j; p.headPitch = -0.25; hands(p, 'FIST');
};
// howzat: up go the arms, fists clenched, at the umpire. a: how far up they are
P.appeal = function (p, t, seed, a) {
  P.idle(p, t, seed); p.hip.y += 0.03 * a; p.lean.z -= 0.10 * a; p.headPitch = -0.18 * a;
  p.handL.set(0.30, lerp(p.handL.y, 2.02, a), lerp(p.handL.z, 0.10, a)); p.handR.set(-0.30, lerp(p.handR.y, 2.02, a), lerp(p.handR.z, 0.10, a));
  if (a > 0.15) hands(p, 'FIST');
};

// The bowling action. u: 0..1 from the start of the gather to release; f: 0..1 follow-through.
P.bowl = function (p, u, f, ph) {
  P.run(p, ph, 0.7);
  const gather = smooth(u / 0.38), coil = smooth((u - 0.32) / 0.25), drive = smooth((u - 0.62) / 0.38), fs = smooth(f / 0.7);
  const fa = smooth(f / 0.36);                        // the arm is through and past the hip long before the body has finished
  const bound = Math.sin(Math.PI * clamp(u / 0.48, 0, 1));
  // bowling arm: a circle about the shoulder. 0 deg = straight up, turning backwards over the top.
  const phi = (u < 0.35 ? 150 : 150 + 210 * Math.pow((u - 0.35) / 0.65, 1.5) + 158 * fa) * DEG;
  const hipY = 0.93 + 0.13 * bound + 0.05 * drive * (1 - fs) - 0.10 * fs;
  const lz = -0.16 * coil * (1 - drive) + 0.42 * drive + 0.95 * fs;      // the trunk goes right over after the ball has gone
  t1.set(-SH_W - 0.04 + 0.50 * fa, hipY + 0.44 + 0.57 * Math.cos(phi), lz * 0.45 + 0.57 * Math.sin(phi));
  t2.set(-0.10, hipY + 0.50, 0.20);                   // ball held up by the chin
  const toCircle = smooth((u - 0.27) / 0.16);
  p.handR.lerp(t2, gather).lerp(t1, toCircle);
  // front arm: thrown up, then pulled down hard
  t1.set(0.15, hipY + 1.02, 0.30); p.handL.lerp(t1, gather);
  t1.set(0.22, hipY + 0.12, 0.10); p.handL.lerp(t1, drive);
  t1.set(0.32, hipY + 0.0, -0.28); p.handL.lerp(t1, fs);
  p.hip.set(0, hipY, 0);
  p.lean.set(0, 1, lz);
  p.twist = -1.25 * coil * (1 - drive) - 0.1 * drive + 0.85 * fs * drive;
  p.hipTwist = -0.9 * coil * (1 - drive);
  p.headPitch = -0.1 * drive;
  // feet through the bound, back-foot landing and front-foot landing
  if (u < 0.45) {
    const k = gather;
    t1.set(-0.10, 0.07 + 0.20 * bound, -0.12); p.footR.lerp(t1, k);
    t1.set(0.10, 0.07 + 0.30 * bound, 0.28); p.footL.lerp(t1, k);
  } else if (u < 0.8) {
    const k = (u - 0.45) / 0.35;
    p.footR.set(-0.08, 0.07, -0.12 - 0.5 * k);
    p.footL.set(0.10, 0.07 + 0.26 * Math.sin(Math.PI * (0.5 + 0.5 * k)), 0.28 + 0.52 * k);
  } else {
    const k = (u - 0.8) / 0.2;
    p.footL.set(0.10, 0.07, 0.80 - 0.45 * k - 0.5 * fs);
    p.footR.set(-0.10, 0.07 + 0.30 * Math.sin(Math.PI * Math.min(1, k * 0.6 + fs * 0.6)), -0.62 + 0.5 * k + 0.75 * fs);
  }
};

// ---- batting. A right-hander stands side-on: his left (+X) points at the bowler.
function toLocal(wx, wy, wz, yaw, out) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return out.set(wx * c - wz * s, wy, wx * s + wz * c);
}
const g0 = new V3(), g1 = new V3(), b0 = new V3(), b1 = new V3();

// Whose way of batting is being drawn just now (see core/batsmen.js), and how far through his trigger movement he is.
P.tech = null; P.trig = 0;
const TT = () => P.tech || BATS.T.classic;
// where his feet are (pitch-aligned: front x, z, back x, z) after `q` of his trigger movement
P.techFeet = function (q, out) {
  const T = TT(), o = Math.sin(T.open) * T.w * 1.3, g = T.trig;
  out[0] = 0.02 - o * 0.8 + g[0] * q; out[1] = -T.w + g[1] * q; out[2] = 0.02 + o * 0.5 + g[2] * q; out[3] = T.w + g[3] * q; return out;
};
const ft0 = [0, 0, 0, 0], SEAT = { back: 0.045, up: 0.065, over: 0.30 };
// lift: 0 as he stands .. 1 full backlift. (Batting faces +x of the pitch, which is this figure's own +z.)
P.OPEN = 80 * Math.PI / 180;                 // how far, from a face that has only swung back like a pendulum
// the way the face looks, on a blade B: (ax..) shut, turned by `an` towards (bx..)
P.face = function (B, ax, ay, az, bx, by, bz, an, out) {
  const l = Math.hypot(ax, ay, az) || 1; t2.set(ax / l, ay / l, az / l); t3.set(bx, by, bz).addScaledVector(B, -(bx * B.x + by * B.y + bz * B.z)); t3.addScaledVector(t2, -t3.dot(t2)); if (t3.lengthSq() < 1e-6) t3.crossVectors(t2, B); t3.normalize();
  return out.copy(t2).multiplyScalar(Math.cos(an)).addScaledVector(t3, Math.sin(an));
};
P.batStance = function (p, lift, t, trig) {
  base(p); const T = TT(), q = trig === undefined ? P.trig : trig, f = P.techFeet(q, ft0), up = Math.sin(Math.PI * clamp(q, 0, 1)) * 0.05;
  const L = (wx, y, wz, o) => o.set(-wz, y, wx), n = T.trig;                                      // pitch-aligned to his own frame (he stands facing the off side)
  L(f[0], 0.07 + (Math.abs(n[0]) + Math.abs(n[1]) > 0.05 ? up : 0), f[1], p.footL); L(f[2], 0.07 + (Math.abs(n[2]) + Math.abs(n[3]) > 0.05 ? up : 0), f[3], p.footR);
  const mx = (f[0] + f[2]) / 2 - 0.02, mz = (f[1] + f[3]) / 2, op = T.open;
  // bent from the hips and not sitting down: his seat goes back a little, his trunk comes forward over it (a real batter waits 25 to 35
  // degrees over), and his weight is on the balls of his feet
  L(mx - SEAT.back, T.hip + SEAT.up + 0.004 * Math.sin((t || 0) * 2.2), mz, p.hip); p.lean.set(0.06, 1, T.lean + SEAT.over);
  p.twist = op * 0.9; p.hipTwist = op * 0.6; p.toeL = op * 0.7; p.toeR = -0.05;
  p.headYaw = 1.2; p.headPitch = 0.02;
  const k = clamp(lift, 0, 1); p.twist -= 0.36 * smooth(k); p.hipTwist -= 0.10 * smooth(k);                // the front shoulder comes round under his chin as the bat goes back
  // on the ground by his back toe, or already up if that is how he waits
  g0.set(-0.20 - mz, T.hip - 0.04, 0.25 + mx - 0.02); L(T.top.G[0] + mx - 0.02, T.top.G[1] - (0.84 - T.hip) * 0.6, T.top.G[2] + mz, g1);
  b0.set(-0.17, -0.97, 0.03); L(T.top.B[0], T.top.B[1], T.top.B[2], b1); b1.normalize();
  p.batG.copy(g0).lerp(g1, k);
  // the blade swings up past his back leg, not through it
  const an = smooth(k); t1.set(-0.85, -0.10, 0.22).normalize();
  p.batB.copy(b0).multiplyScalar((1 - an) * (1 - an)).addScaledVector(t1, 2 * an * (1 - an)).addScaledVector(b1, an * an).normalize();
  // and the face opens towards point as it goes, the way the wrists take it, instead of staying shut or turning right over
  P.face(p.batB, -p.batB.y, p.batB.x, 0, 0, 0, 1, P.OPEN * smooth(k / 0.45), p.batN);
  p.handL.copy(p.batG).addScaledVector(p.batB, -0.07);
  p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
  p.batOn = 1;
};

// Where the feet and hips go for a ball, in pitch-aligned coordinates relative to where the batsman stands.
// step: 0 still in the stance .. 1 fully into the stride (front foot to the pitch of the ball, or back and across).
const FT = { ffx: 0, ffz: 0, bfx: 0, bfz: 0, bfy: 0, hipY: 0, hipBias: 0 };
function batFeet(foot, step, px, py, pz) {
  const T = TT(), f = P.techFeet(P.trig, ft0);
  let ffx = f[0], ffz = f[1], bfx = f[2], bfz = f[3], bfy = 0, hipY = T.hip, hipBias = 0.5;                       // (bfy: the back heel, off the ground)
  if (foot === 'front') {
    // a full stride to the pitch of the ball: weight over a bent front knee, back heel coming up
    ffx = lerp(ffx, clamp(px - 0.17, -0.30, 0.66), step); ffz = lerp(ffz, clamp(pz + 0.12, -1.25, -0.42), step);
    bfx = lerp(bfx, clamp((px - 0.17) * 0.25, -0.05, 0.12), step); bfz = lerp(bfz, 0.20, step); bfy = 0.07 * step;
    hipY = lerp(T.hip, clamp(0.63 + py * 0.24, 0.65, 0.80), step); hipBias = lerp(0.5, 0.30, step);
  } else {
    // right back towards his stumps and across, up on his toes, weight on the back leg
    const tx = clamp(px - 0.22, -0.15, 0.42);
    bfx = lerp(bfx, tx, step); bfz = lerp(bfz, 0.70, step);
    ffx = lerp(ffx, tx - 0.04, step); ffz = lerp(ffz, 0.16, step);
    hipY = lerp(T.hip, 0.95, step); hipBias = lerp(0.5, 0.62, step);
  }
  FT.ffx = ffx; FT.ffz = ffz; FT.bfx = bfx; FT.bfz = bfz; FT.bfy = bfy; FT.hipY = hipY; FT.hipBias = hipBias;
  return FT;
}
const HEEL = 0.15;                        // from the ball of the foot to the ankle, near enough
const PRE_STEP = 0.72;                    // how much of the stride is made before the bat comes down
P.SEAT = SEAT; P.HEEL = HEEL;
P.LIFT = 0.42;                            // how far up the bat has come by the time the ball is bowled (for a man who starts with it on the ground)

// A leg is only so long. As a man strides out his hips sink a little (GIVE at the most), and after that the foot he has left behind comes with him,
// its toe dragging on the ground: nobody nails his back boot down and squats. Both begin just before the leg is straight, so nothing jerks.
// LEG: hip to ankle, of the figure that is drawn (human.js puts it in)
P.LEG = 0.86;
const GIVE = 0.045, past = (x, soft) => soft * Math.log(1 + Math.exp(Math.min(40, x / soft)));
// joint: where that hip is; foot: the ankle, the ball of the foot on the ground, heel its angle. How far along the ground it is out of reach
P.short = function (joint, foot, heel) { const h = joint.y - foot.y - HEEL * Math.sin(heel), r = Math.sqrt(Math.max(0.01, (0.985 * P.LEG) ** 2 - h * h)); return past(Math.hypot(joint.x - foot.x, joint.z - foot.z) - r, 0.02); };
P.drag = function (joint, foot, heel) { const e = P.short(joint, foot, heel), x = joint.x - foot.x, z = joint.z - foot.z, d = Math.hypot(x, z); if (d > 1e-4) { foot.x += x / d * Math.min(e, d); foot.z += z / d * Math.min(e, d); } };
const joint = new V3();
P.footing = function (p) {
  const c = Math.cos(p.hipTwist) * 0.09, s = -Math.sin(p.hipTwist) * 0.09, L = 0.985 * P.LEG; let low = 0;
  for (let i = 0; i < 2; i++) { const f = i ? p.footR : p.footL, g = i ? -1 : 1, x = p.hip.x + g * c - f.x, z = p.hip.z + g * s - f.z; low = Math.max(low, past(p.hip.y - f.y - HEEL * Math.sin(i ? p.heelR : p.heelL) - Math.sqrt(Math.max(0.04, L * L - x * x - z * z)), 0.03)); }
  p.hip.y -= GIVE * (1 - Math.exp(-low / GIVE));
  P.drag(joint.set(p.hip.x - c, p.hip.y, p.hip.z - s), p.footR, p.heelR); P.drag(joint.set(p.hip.x + c, p.hip.y, p.hip.z + s), p.footL, p.heelL); return p;
};

// Trigger and backlift, from the ball leaving the hand until the bat starts down (strokes.js has the rest of the stroke).
// A press on to the back foot as he picks it up, then the stride, forward or back; hips and shoulders wind up as the bat
// goes to the top.
// sh: { foot, Px, Py, Pz } (where the ball will be met), q: 0..1 through the stride. up: 0..1 through the backlift.
// go: 0..1, the hips already letting go for a stroke he is only now playing
P.batReady = function (p, sh, q, rx, rz, yaw, t, up_, go) {
  const rise = up_ === undefined ? 1 : up_, C = COIL;
  P.batStance(p, up_ === undefined ? lerp(0.88, 1, q) : lerp(Math.max(TT().guard, P.LIFT), 1, smooth(rise)) - 0.42 * smooth(go || 0), t);        // (the ball nearly on him and no stroke yet: his hands have started without him)
  const T = TT(), s0 = P.techFeet(P.trig, ft0), h0x = (s0[0] + s0[2]) / 2, h0z = (s0[1] + s0[3]) / 2, e = PRE_STEP * smooth(q), front = sh.foot === 'front';
  const F = batFeet(sh.foot, e, sh.Px - rx, sh.Py, sh.Pz - rz);
  const hx = lerp(F.ffx, F.bfx, F.hipBias), hz = lerp(F.ffz, F.bfz, F.hipBias), up = Math.sin(Math.PI * clamp(q, 0, 1));
  toLocal(hx - h0x, F.hipY - T.hip, hz - h0z, yaw, t1);        // how far the body has gone with the feet
  p.hip.add(t1); p.batG.add(t1); p.handL.add(t1); p.handR.add(t1);
  p.batG.y += 0.05 * q; p.handL.y += 0.05 * q; p.handR.y += 0.05 * q;
  // forward he leads with the head and front shoulder; back he stays tall and lets it come
  toLocal(0, 0, (front ? -0.20 : 0.07) * e, yaw, t2); p.lean.add(t2); if (!front) p.lean.z *= 1 - 0.45 * e;
  const press = Math.sin(Math.PI * clamp(rise * 1.5, 0, 1)) * (front ? 0.045 : -0.030);       // on to one leg to come off it on to the other
  toLocal(0, -0.012 * Math.abs(press) / 0.045, press, yaw, t2); p.hip.add(t2); p.batG.add(t2); p.handL.add(t2); p.handR.add(t2);
  const wind = smooth(rise); p.twist = lerp(p.twist, C.shoulders, wind); p.hipTwist = lerp(p.hipTwist, C.hips, wind) + 0.16 * smooth(go || 0);
  toLocal(F.ffx, 0.07 + (front ? 0.13 * up : 0.05 * e), F.ffz, yaw, p.footL); if (front) p.toeL = lerp(p.toeL, 0.5, e);
  toLocal(F.bfx, 0.07 + (front ? 0 : 0.10 * up), F.bfz, yaw, p.footR); p.heelR = Math.asin(clamp(F.bfy / HEEL, 0, 0.9));
  P.footing(p);
};

// sh: { foot, arc, az (deg), type, Px, Py, Pz, pre } - s: 0 top of backlift, 1 contact, >1 follow-through.
// pre: how far through the first movement (batReady's q) he already is, so the feet carry on from there.
P.batShot = function (p, sh, s, rx, rz, yaw) {
  P.batStance(p, 1, 0);
  // Off the front foot everything is played with a straight bat coming down through the line: a flick or a square
  // drive is that same swing with the wrists turning it, not a swipe across. Cross-bat swings are for the back
  // foot (cut, pull, hook) and the sweeps.
  const upright = sh.arc === 'v' || sh.type === 'defend' || (sh.foot === 'front' && !sh.sweep);
  const wristy = upright && sh.arc !== 'v' && sh.type !== 'defend';
  const az = (wristy ? clamp(sh.az, -58, 62) : sh.az) * DEG, type = sh.type;
  const dhx = Math.sin(az), dhz = -Math.cos(az);
  const down = clamp(s, 0, 1), fol = clamp((s - 1) / 1.4, 0, 1);
  const eIn = down * down, eOut = 1 - (1 - fol) * (1 - fol);
  const px = clamp(sh.Px - rx, -0.55, 1.0), py = clamp(sh.Py, 0.05, 1.95), pz = sh.Pz - rz;      // within a bat's reach of where he stands
  let bx, by, bz, nx, ny, nz, gx, gy, gz, swing = false;
  if (upright) {
    const a0 = type === 'defend' ? -75 : -150;
    const ac = type === 'loft' ? 18 : type === 'defend' ? -16 : -10;
    const af = type === 'defend' ? -8 : type === 'push' ? 40 : type === 'loft' ? 212 : wristy ? 150 : 196;
    const beta = (s <= 1 ? a0 + (ac - a0) * eIn : ac + (af - ac) * eOut) * DEG;
    const sb = Math.sin(beta), cb = Math.cos(beta);
    bx = dhx * sb; by = -cb; bz = dhz * sb;
    nx = dhx * cb; ny = sb; nz = dhz * cb;
    const acr = ac * DEG;
    const gcx = px - dhx * Math.sin(acr) * 0.5, gcy = py + Math.cos(acr) * 0.5, gcz = pz - dhz * Math.sin(acr) * 0.5;
    const sx0 = 0.22, sy0 = type === 'defend' ? 0.9 : 1.05, sz0 = 0.34;
    let fx, fy, fz;
    if (type === 'defend') { fx = gcx + dhx * 0.05; fy = gcy; fz = gcz + dhz * 0.05; }
    else if (type === 'push') { fx = gcx + dhx * 0.22; fy = gcy + 0.15; fz = gcz + dhz * 0.22; }
    else { fx = NaN; fy = 0; fz = 0; }                // full swing: finishes by the front shoulder (set below, once the hips are known)
    if (s <= 1) { const e = smooth(down); gx = lerp(sx0, gcx, e); gy = lerp(sy0, gcy, e); gz = lerp(sz0, gcz, e); }
    else if (fx === fx) { gx = lerp(gcx, fx, eOut); gy = lerp(gcy, fy, eOut); gz = lerp(gcz, fz, eOut); }
    else { gx = gcx; gy = gcy; gz = gcz; swing = true; }
  } else {
    const rv = sh.reverse ? -1 : 1;                  // a reverse sweep comes round the other way
    const ga0 = az + rv * 115 * DEG, gaf = az - rv * 110 * DEG;
    const gam = s <= 1 ? ga0 + (az - ga0) * eIn : az + (gaf - az) * eOut;
    const dip = s <= 1 ? lerp(0.55, -0.10, eIn) : lerp(-0.10, 0.45, eOut);
    const ba = gam + Math.PI / 2, l = Math.hypot(1, dip);
    bx = Math.sin(ba) / l; by = dip / l; bz = -Math.cos(ba) / l;
    nx = Math.sin(gam); ny = 0; nz = -Math.cos(gam);
    const bca = az + Math.PI / 2, lc = Math.hypot(1, 0.1);
    const gcx = px - Math.sin(bca) / lc * 0.5, gcy = py + 0.1 / lc * 0.5, gcz = pz + Math.cos(bca) / lc * 0.5;
    const fx = sh.sweep ? (sh.reverse ? 0.55 : -0.45) : az < 0 ? -0.30 : 0.45, fy = sh.sweep ? 0.95 : 1.35, fz = az < 0 ? -0.15 : -0.30;
    if (s <= 1) { const e = smooth(down); gx = lerp(0.20, gcx, e); gy = lerp(1.25, gcy, e); gz = lerp(0.30, gcz, e); }
    else { gx = lerp(gcx, fx, eOut); gy = lerp(gcy, fy, eOut); gz = lerp(gcz, fz, eOut); }
  }
  // feet: carry on with the stride already begun, finishing it as the bat comes down
  const raw = clamp(s / 0.8, 0, 1), pre = PRE_STEP * smooth(clamp(sh.pre || 0, 0, 1));
  const step = pre + (1 - pre) * smooth(raw);
  const F = batFeet(sh.foot, step, px, py, pz);
  if (sh.sweep) {
    // down on the back knee, front leg stretched out towards the pitch of the ball
    const k = smooth(clamp(s / 0.9, 0, 1));
    F.hipY = lerp(F.hipY, 0.5, k); F.ffz = lerp(F.ffz, Math.min(F.ffz, -0.78), k); F.ffx = lerp(F.ffx, clamp(px - 0.05, -0.2, 0.5), k);
    F.bfz = lerp(F.bfz, 0.42, k); F.bfx = lerp(F.bfx, -0.08, k); F.bfy = 0.02; F.hipBias = lerp(F.hipBias, 0.55, k);
  }
  const ffx = F.ffx, ffz = F.ffz, bfx = F.bfx, bfz = F.bfz, hipY = F.hipY, hipBias = F.hipBias;
  const stepLift = sh.foot === 'front' ? 0.1 * Math.sin(Math.PI * raw) * (1 - pre / PRE_STEP) : 0;
  const hx = lerp(ffx, bfx, hipBias), hz = lerp(ffz, bfz, hipBias);
  if (swing) {
    // through the line, then up: the hands go on along the stroke before they come up to the shoulder
    const thru = Math.sin(Math.PI * Math.min(1, fol * 1.15)) * 0.16, e = eOut;
    const fx = hx + dhx * 0.26, fy = hipY + (type === 'loft' ? 0.80 : 0.68), fz = hz + dhz * 0.26 - 0.10;
    gx = lerp(gx, fx, e) + dhx * thru; gy = lerp(gy, fy, e * e * (3 - 2 * e)); gz = lerp(gz, fz, e) + dhz * thru;
  }
  // lean so the shoulders can reach the handle
  let vx = gx - hx, vy = gy - (hipY + 0.5), vz = gz - hz;
  const len = Math.hypot(vx, vy, vz), reachLen = 0.5;
  let lx = 0.0, ly = 0.5, lzz = 0.0;
  if (len > reachLen) { const k = Math.min(0.34, len - reachLen) / len; lx += vx * k; ly += vy * k; lzz += vz * k; }
  // head over the ball: into the stride on the front foot, tall and a touch back on the back foot
  const into = smooth(clamp(s / 0.9, 0, 1)) * (1 - 0.5 * smooth(fol));
  if (sh.foot === 'front' && !sh.sweep) { lzz -= 0.13 * into; lx += clamp(px - 0.1, -0.1, 0.25) * 0.25 * into; }
  else if (sh.foot === 'back') lzz += 0.04 * into;
  toLocal(hx, hipY, hz, yaw, p.hip);
  toLocal(lx, Math.max(0.2, ly), lzz, yaw, p.lean);
  toLocal(ffx, 0.07 + stepLift, ffz, yaw, p.footL);
  toLocal(bfx, 0.07 + F.bfy, bfz, yaw, p.footR);
  toLocal(gx, gy, gz, yaw, p.batG);
  toLocal(bx, by, bz, yaw, p.batB); p.batB.normalize();
  toLocal(nx, ny, nz, yaw, p.batN);
  p.handL.copy(p.batG).addScaledVector(p.batB, -0.07);
  p.handR.copy(p.batG).addScaledVector(p.batB, 0.06);
  toLocal(dhx, 0, dhz, yaw, t1);
  const full = clamp(Math.atan2(t1.x, t1.z), -2.2, 2.2);
  // the shoulders open with the stroke, but he never turns his back on the bowler
  p.twist = clamp(full * (0.34 + 0.3 * smooth(fol)), -1.05, 1.05) * smooth(clamp(s / 1.2, 0, 1));
  p.hipTwist = p.twist * 0.45;
  p.headYaw = lerp(1.2, full, smooth(fol));
  p.batOn = 1;
};

// Standing up out of a shot (or after letting one go) to watch the ball, bat down in the right hand.
P.batWatch = function (p, t) {
  base(p);
  p.hip.set(0, 0.92 + 0.004 * Math.sin((t || 0) * 1.7), 0); p.lean.set(0.02, 1, 0.07);
  p.footL.set(0.17, 0.07, 0.03); p.footR.set(-0.17, 0.07, 0);
  p.handL.set(0.26, 0.87, 0.06); p.handR.set(-0.27, 0.82, 0.13);
  p.batG.copy(p.handR); p.batB.set(0.12, -1, 0.10).normalize(); p.batN.set(0.2, 0, 1);
  p.batOn = 1;
};

// Running or standing with the bat in the right hand.
P.batCarry = function (p, running) {
  if (running) { p.batG.copy(p.handR); p.batB.set(0.05, -0.5, 0.86); p.batN.set(1, 0, 0); }
  else {
    p.handR.set(-0.3, 0.86, 0.12);
    p.batG.set(-0.3, 0.84, 0.12); p.batB.set(0.04, -1, 0.06); p.batN.set(0, 0, 1);
  }
  p.batB.normalize(); p.batOn = 1;
};

// The umpire. a: seconds since he made up his mind. Every signal has its own way of starting, holding and coming down.
P.umpire = function (p, sig, t, a) {
  P.idle(p, t, 2); if (a === undefined) a = 1;
  const st = (x0, x1) => smooth(clamp((a - x0) / (x1 - x0), 0, 1)), put = (h, x, y, z, w) => { t1.set(x, y, z); h.lerp(t1, w); };
  // at rest: hands behind him in the small of his back, the left one flat against it and the right wrist lying in it. Both palms look back
  // (an arm folded behind a man brings them round that way by itself); the elbows go out to the sides, clear of his ribs
  p.handL.set(-0.015, 1.05, -0.185); p.handR.set(0.045, 1.035, -0.235); p.hip.x = 0.012 * Math.sin(t * 0.6); p.lean.z = -0.02;
  p.palmL.set(0, 0, -1); p.palmR.set(0, 0, -1); p.elbL.set(0.85, -0.1, -0.5); p.elbR.set(-0.85, -0.1, -0.5);
  // a hand that is wanted for a signal lets go of all that
  const free = (l, r) => { p.palmL.multiplyScalar(1 - l); p.palmR.multiplyScalar(1 - r); p.elbL.multiplyScalar(1 - Math.min(1, 4 * l)); p.elbR.multiplyScalar(1 - Math.min(1, 4 * r)); };          // (his elbows first: an arm on its way out to the side cannot have its elbow pointing there)
  // each is held for a little over a second once it is all the way up
  if (sig === 'out') {
    // the pause, then the arm goes up and the finger with it
    const u = st(0.45, 0.95), d = st(2.15, 2.65); free(st(0.1, 0.5), st(0.35, 0.6)); if (a > 0.42 && d < 0.6) p.hR = 'POINT_OUT'; put(p.handL, 0.26, 0.86, 0.02, st(0.2, 0.6)); put(p.handR, -0.34, 1.28, 0.30, st(0.40, 0.72)); put(p.handR, -0.25, 2.05, 0.14, u * (1 - d)); p.headPitch = -0.02 + 0.10 * st(0, 0.35) * (1 - u); p.lean.z += 0.03 * u;
  } else if (sig === 'six') {
    const u = st(0.10, 0.75); const w = Math.sin(Math.PI * u) * 0.42; free(st(0, 0.14), st(0, 0.14));
    put(p.handL, 0.24 + w, 0.95 + 1.05 * u, 0.12, st(0, 0.14)); put(p.handR, -0.24 - w, 0.95 + 1.05 * u, 0.12, st(0, 0.14)); p.headPitch = -0.10 * u; p.hip.y += 0.012 * u;
    const d = st(1.95, 2.45); put(p.handL, 0.26, 0.88, 0.05, d); put(p.handR, -0.26, 0.88, 0.05, d);
  } else if (sig === 'four') {
    // the arm swept across the chest and back, palm down
    const u = st(0, 0.28), d = st(2.0, 2.4), w = Math.sin((a - 0.2) * 5.6); free(st(0, 0.3), u); put(p.handL, 0.26, 0.87, 0.04, st(0, 0.3));
    put(p.handR, -0.30 + 0.40 * w, 1.30 + 0.03 * Math.cos(a * 5.6), 0.40 - 0.05 * Math.abs(w), u * (1 - d)); p.twist = 0.14 * w * u * (1 - d); put(p.handR, -0.26, 0.88, 0.05, d);
  } else if (sig === 'wide') {
    const u = st(0, 0.42), d = st(1.6, 2.0); free(u, u); put(p.handL, 0.76, 1.44, 0.04, u * (1 - d)); put(p.handR, -0.76, 1.44, 0.04, u * (1 - d));
  } else if (sig === 'noball') {
    const u = st(0, 0.35), d = st(1.5, 1.9); free(u, u); put(p.handL, 0.26, 0.87, 0.04, u); put(p.handR, -0.76, 1.45, 0.04, u * (1 - d));
  } else if (sig === 'freehit') {
    const u = st(0, 0.35); free(u, u); p.hR = 'POINT_OUT'; put(p.handR, -0.24 + 0.10 * Math.cos(a * 9), 1.98, 0.16 + 0.10 * Math.sin(a * 9), u); put(p.handL, 0.26, 0.87, 0.04, u);
  } else if (sig === 'bye') { const u = st(0, 0.4), d = st(1.6, 2.0); free(u, u); put(p.handR, -0.26, 1.98, 0.08, u * (1 - d)); put(p.handL, 0.26, 0.87, 0.04, u); }
  else if (sig === 'legbye') { const u = st(0, 0.35), d = st(1.5, 1.9), w = u * (1 - d); free(0, w); p.footR.y += 0.34 * w; p.footR.z += 0.20 * w; put(p.handR, -0.14, 0.78 + 0.05 * Math.sin(a * 14), 0.34, w); }
};
// arms thrown wide as he runs away to celebrate; or into the huddle, arms round shoulders
P.wings = function (p, t, seed) { const s = Math.sin(t * 5 + seed); p.handL.set(0.72, 1.46 + 0.10 * s, -0.10); p.handR.set(-0.72, 1.46 - 0.10 * s, -0.10); p.lean.z += 0.02; };
P.huddle = function (p, t, seed) {
  base(p); const j = Math.abs(Math.sin(t * 4.2 + seed * 3)); p.lift = 0.05 * j; p.lean.set(0, 1, 0.20); p.hip.y -= 0.03 * (1 - j);
  p.handL.set(0.34, 1.46 + 0.05 * j, 0.48); p.handR.set(-0.30, 1.50 + (seed % 1 > 0.5 ? 0.30 * j : 0.05 * j), 0.46); p.footL.set(0.14, 0.07, 0.10); p.footR.set(-0.14, 0.07, -0.08);
};

export { HANDS, Rig, newPose, copyPose, mixPose, followPose, P as Poses, toLocal, COIL };
