// Motion-captured actions played on the game's own players.
// A clip holds, for every bone and frame, how far the bone has turned in body space from the pose its skeleton was made in
// (body space: Y up, facing +Z): standing straight on flat feet, arms out to the sides, palms down. The rig puts that turn on top
// of its own rest pose, after first squaring the two where they differ (bind), so the skeletons need not match bone for bone.
import * as THREE from 'three';
import * as ACTS from '../core/actions.js';
import { asset } from '../ui/loader.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion;
const canon = (n) => n.toLowerCase().replace(/^mixamorig:?/, '').replace(/[^a-z0-9]/g, '');
const SKIP = /toeend/, FINGER = /^(left|right)hand(thumb|index|middle|ring|pinky)([123])$/;

export const Clips = { data: null, list: {}, ready: false };

Clips.load = function (id) {
  try {
    const file = asset.container(id || 'asset-bowl'); if (!file) return false;
    // every capture is a stretch of three long rows of numbers (tools/cook/pack_bin.js): the turns, the hips, the bowling hand
    const j = Clips.data = file.meta, q = file.array('q'), hips = file.array('hips'), hand = file.array('hand');
    for (const [name, [who, frames, rel, loop, qAt, hAt, events]] of Object.entries(j.clips)) {
      const S = j.skeletons[who], nq = frames * S.bones.length * 4, nh = frames * 3, fps = events && events.fps || j.fps;
      Clips.list[name] = { name, fps, frames, rel, relT: rel / fps, dur: (frames - 1) / fps, q: q.subarray(qAt, qAt + nq), hips: hips.subarray(hAt, hAt + nh), hand: hand.subarray(hAt, hAt + nh),
        restDir: S.restDir, side: S.side, ease: S.ease, hipsH: S.hipsH, bones: S.bones, loop: !!loop, events: events || {}, bat: S.bones.indexOf('Bat'), elbow: [S.bones.indexOf('ElbowL'), S.bones.indexOf('ElbowR')] };
    }
    // One that goes round has to end where it began. Some were saved a frame short of that (the run, the sprint), and leapt it every time round
    for (const c of Object.values(Clips.list)) {
      if (!c.loop) continue; const nb = c.bones.length * 4, last = (c.frames - 1) * nb; let off = 0;
      for (let k = 0; k < nb; k += 4) { let d = 0; for (let e = 0; e < 4; e++) d += c.q[last + k + e] * c.q[k + e]; off = Math.max(off, 1 - Math.min(1, Math.abs(d) / 32767 / 32767)); }
      if (off < 0.004) continue; const on = (A, n) => { const o = new A.constructor(A.length + n); o.set(A); o.set(A.subarray(0, n), A.length); return o; };
      c.q = on(c.q, nb); c.hips = on(c.hips, 3); if (c.hand && c.hand.length) c.hand = on(c.hand, 3); c.frames++; c.dur = (c.frames - 1) / c.fps; c.closed = off;
    }
    // the bowlers' actions: the frame the ball goes, and how far the capture leaves them off the ground
    for (const t of ['fast', 'medium', 'offspin', 'legspin']) { const a = ACTS.of(t), c = Clips.list[a.clip]; if (c) { c.drop = a.drop; c.relT = a.rel / j.fps; } }
    Clips.ready = true;
  } catch (err) { console.warn('Bowling actions not loaded:', err.message); }
  return Clips.ready;
};

// which captured action goes with which kind of bowler (left-armers are the right-arm action, mirrored)
Clips.forBowler = function (type) {
  const L = Clips.list;
  return { fast: L.RightArmFastBowler, medium: L.RightArmMediumFastBowler, offspin: L.RightArmOffSpinner, legspin: L.RightArmLegSpinner }[type]
    || L.RightArmMediumFastBowler || null;
};

// The takes there are of a filmed stroke: clips called 'bat_' and the stroke's name (strokes.js, nameOf: driveF, pullB ...), and the same with
// _2, _3 after it. `rel` is the frame in which bat meets ball, and the bat has a track of its own (batAt). What is done with them: filmed.js.
Clips.takes = (name) => { const L = Clips.list, out = []; for (let i = 1; ; i++) { const c = L['bat_' + name + (i > 1 ? '_' + i : '')]; if (!c || c.bat < 0) return out; out.push(c); } };
// Where that bat is at time t: how it is turned (q: +Y down the blade, +Z out of the face), and the middle of its grip, from half way between
// his shoulders and in lengths of his arm (g)
Clips.batAt = function (clip, t, q, g) {
  Clips.four(clip, clip.bat, t, f4); q.set(f4[0], f4[1], f4[2], f4[3]).normalize(); const h = clip.hand, [a, b, c, d] = fi, [e, f, i, j] = fc; for (let n = 0; n < 3; n++) f4[n] = h[a * 3 + n] * e + h[b * 3 + n] * f + h[c * 3 + n] * i + h[d * 3 + n] * j; g.set(f4[0], f4[1], f4[2]);
};
// any four numbers a clip keeps in the place of a bone, at time t, on a curve through the frames (turns: with their signs made to agree)
const f4 = [0, 0, 0, 0], fi = [0, 0, 0, 0], fc = [0, 0, 0, 0];
Clips.four = function (clip, k, t, out) {
  const n1 = clip.frames - 1, ft = Math.min(Math.max(t * clip.fps, 0), n1), f1 = Math.min(Math.floor(ft), n1 - 1), u = ft - f1, u2 = u * u, u3 = u2 * u, nb = clip.bones.length * 4, Q = clip.q, o1 = f1 * nb + k * 4;
  fi[0] = Math.max(0, f1 - 1); fi[1] = f1; fi[2] = f1 + 1; fi[3] = Math.min(n1, f1 + 2); fc[0] = -0.5 * u3 + u2 - 0.5 * u; fc[1] = 1.5 * u3 - 2.5 * u2 + 1; fc[2] = -1.5 * u3 + 2 * u2 + 0.5 * u; fc[3] = 0.5 * u3 - 0.5 * u2; out[0] = out[1] = out[2] = out[3] = 0;
  for (let i = 0; i < 4; i++) { const o = fi[i] * nb + k * 4, s = (Q[o] * Q[o1] + Q[o + 1] * Q[o1 + 1] + Q[o + 2] * Q[o1 + 2] + Q[o + 3] * Q[o1 + 3] < 0 ? -fc[i] : fc[i]) / 32767; for (let j = 0; j < 4; j++) out[j] += Q[o + j] * s; }
  return out;
};

// How a bone lies: along it, and across it, the way it folds; for a hand along it is wrist to knuckles, and across it is towards the thumb
const mb = new THREE.Matrix4();
function lie(along, side) { const y = along.clone().normalize(), x = side.clone().addScaledVector(y, -side.dot(y)); if (x.lengthSq() < 1e-6 || y.lengthSq() < 0.5) return null; x.normalize(); return new Quat().setFromRotationMatrix(mb.makeBasis(x, y, new V3().crossVectors(x, y))); }
// our own man's arms, legs, hands and fingers at rest, in the same terms as tools/anim/square.js has the captured man's
function lies(P) {
  if (P.lies) return P.lies; const I = P.idx, L = P.lies = new Map(), to = (a, b) => new V3().subVectors(P.P0[b], P.P0[a]).normalize(), left = new V3(1, 0, 0), ahead = new V3(0, 0, 1);
  for (const A of [I.L, I.R]) {
    const u = to(A.uarm, A.farm), f = to(A.farm, A.hand), fold = new V3().crossVectors(u, f); if (fold.length() < 0.15) fold.crossVectors(u, ahead);                       // (he was made with his elbows bent, which shows how they fold)
    L.set(A.uarm, lie(u, fold)); L.set(A.farm, lie(f, fold)); L.set(A.hand, lie(A.d0, A.a0)); L.set(A.thigh, lie(to(A.thigh, A.shin), left)); L.set(A.shin, lie(to(A.shin, A.foot), left));
    for (const c of A.fingers) c.forEach((b, k) => { const tip = k + 1 < c.length ? c[k + 1] : P.parent.indexOf(b); if (tip >= 0) L.set(b, lie(to(b, tip), A.pn0)); });
  }
  return L;
}

// How a clip lands on one particular skeleton: which of its bones each clip bone drives, and the turn that squares that bone's rest
// pose with the clip's. Worked out once per skeleton and clip.
// Both men stood straight on flat feet when they were made, so for trunk, neck, head and feet there is nothing to square, whatever the
// places of the joints inside them (put one body's joints where the other has them and the head goes down, the chest back and the toes into
// the ground). What hung differently is arms, legs and hands: those are laid along each other, length on length and fold on fold. And our
// man's shoulders were made as they are with the arms hanging: they are counted from how the captured man carries his when he just stands there.
function bind(proto, clip) {
  proto.clipBind = proto.clipBind || {};
  if (proto.clipBind[clip.name]) return proto.clipBind[clip.name];
  const byName = new Map(), ours = lies(proto), I = proto.idx, map = [], fingers = [], a = new V3(), b = new V3();
  proto.list.forEach((q, i) => byName.set(canon(q.name), i));
  clip.bones.forEach((nm, k) => {
    const c = canon(nm), i = byName.get(c); if (SKIP.test(c) || i === undefined) return;
    const C = new Quat(), f = FINGER.exec(c), mine = ours.get(i), his = clip.side && clip.side.length ? lie(a.fromArray(clip.restDir, k * 3), b.fromArray(clip.side, k * 3)) : null;
    if (mine && his) C.copy(his).multiply(mine.clone().invert()); else if (f) return;
    if (clip.ease && (i === I.L.clav || i === I.R.clav)) C.fromArray(clip.ease[i === I.L.clav ? 'L' : 'R']).invert();
    if (f) { const s = f[1] === 'left' ? 0 : 1; fingers.push({ k, i, C, s, d: +f[3], up: null }); return; }
    map.push({ k, i, C, arm: /shoulder|arm|hand/.test(c), leg: /hips|leg|foot|toe/.test(c) });
  });
  // order by depth so every parent is posed before its children
  const depth = (i) => { let d = 0; for (let p = proto.parent[i]; p >= 0; p = proto.parent[p]) d++; return d; };
  map.sort((x, y) => depth(x.i) - depth(y.i)); fingers.sort((x, y) => x.d - y.d);
  for (const f of fingers) f.up = fingers.find((x) => x.i === proto.parent[f.i]) || map.find((x) => x.i === proto.parent[f.i]) || null;                         // what each hangs on
  const hi = I.hips, feet = Math.min(proto.P0[I.L.foot].y, proto.P0[I.R.foot].y);
  const out = { map, fingers: fingers.filter((f) => f.up), hipsScale: (proto.P0[hi].y - feet) / clip.hipsH, feet };
  proto.clipBind[clip.name] = out;
  return out;
}

const qa = new Quat(), qc = new Quat(), qw = new Quat();
const procD = [], CATCH = new Set(['catch_boundary', 'catch_high', 'catch_jump', 'catch_low', 'catch_mid', 'dive_left', 'dive_right', 'pickup', 'pickup_run_l', 'pickup_run_r']);
// Pose rig `r` from `clip` at time t (seconds), over whatever pose it already has, by weight w (0..1).
// o.arms === false leaves the arms as they were (a batsman carrying his bat), o.legs === false the hips and everything below them (a man
// taking a catch on the run); o.hx scales the captured sideways sway. Fingers come with the clip unless there is something in them, or
// something on its way into them (a catch: the game shapes those hands round the ball).
Clips.pose = function (r, clip, t, w, o) {
  if (!clip || w <= 0) return;
  const arms = !o || o.arms !== false, legs = !o || o.legs !== false, hxK = o && o.hx !== undefined ? o.hx : 0.6;
  if (clip.loop) t = ((t % clip.dur) + clip.dur) % clip.dur;
  const P = r.proto, B = bind(P, clip), nb = clip.bones.length;
  const ft = Math.min(Math.max(t * clip.fps, 0), clip.frames - 1);
  const f0 = Math.floor(ft), f1 = Math.min(f0 + 1, clip.frames - 1), u = ft - f0;
  const Q = clip.q, S = 1 / 32767, n1 = clip.frames - 1;
  // the captures are 30 frames a second: carried through each one on a curve, not in straight lines, so nothing ticks
  const fm = f0 > 0 ? f0 - 1 : clip.loop ? n1 - 1 : 0, f2 = f1 < n1 ? f1 + 1 : clip.loop ? 1 : n1, u2 = u * u, u3 = u2 * u;
  const ca = -0.5 * u3 + u2 - 0.5 * u, cb = 1.5 * u3 - 2.5 * u2 + 1, cc = -1.5 * u3 + 2 * u2 + 0.5 * u, cd = 0.5 * u3 - 0.5 * u2;
  const hipAt = (c) => ca * clip.hips[fm * 3 + c] + cb * clip.hips[f0 * 3 + c] + cc * clip.hips[f1 * 3 + c] + cd * clip.hips[f2 * 3 + c];
  // the turns the procedural pose had given each bone, so the two can be blended
  if (w < 1) for (let n = 0; n < B.map.length; n++) {
    const { i, arm, leg } = B.map[n];
    if (arm && !arms || leg && !legs) continue;
    r.ensure(i);
    (procD[n] || (procD[n] = new Quat())).copy(r.Rw[i]).multiply(qc.copy(P.R0[i]).invert());
  }
  if (!legs) for (const m of B.map) if (m.leg) r.ensure(m.i);
  r.frame++;                                                   // everything below is worked out afresh
  // the hips: height and sway from the capture (scaled to this man), the run itself from the game
  const hi = P.idx.hips, H = clip.hips;
  const hy = hipAt(1) * B.hipsScale + B.feet - (clip.drop || 0);
  const hx = hipAt(0) - H[clip.rel * 3];
  // how far bone k has turned, there and then
  const turned = (k, out) => {
    const o0 = (f0 * nb + k) * 4, oa = (fm * nb + k) * 4, oc = (f1 * nb + k) * 4, od = (f2 * nb + k) * 4;
    const x0 = Q[o0], y0 = Q[o0 + 1], z0 = Q[o0 + 2], w0 = Q[o0 + 3], sg = (o) => (Q[o] * x0 + Q[o + 1] * y0 + Q[o + 2] * z0 + Q[o + 3] * w0 < 0 ? -1 : 1);
    const ka = ca * sg(oa), kc = cc * sg(oc), kd = cd * sg(od);
    return out.set((ka * Q[oa] + cb * x0 + kc * Q[oc] + kd * Q[od]) * S, (ka * Q[oa + 1] + cb * y0 + kc * Q[oc + 1] + kd * Q[od + 1]) * S, (ka * Q[oa + 2] + cb * z0 + kc * Q[oc + 2] + kd * Q[od + 2]) * S, (ka * Q[oa + 3] + cb * w0 + kc * Q[oc + 3] + kd * Q[od + 3]) * S).normalize();
  };
  for (let n = 0; n < B.map.length; n++) {
    const { k, i, C, arm, leg } = B.map[n];
    if (arm && !arms || leg && !legs) continue;
    turned(k, qa).multiply(C);
    if (w < 1) { qw.copy(qa); qa.copy(procD[n]).slerp(qw, w); }
    if (i === hi) {
      r.Rw[hi].multiplyQuaternions(qa, P.R0[hi]);
      const bp = r.bones[hi].position;
      bp.x = bp.x + (hx * B.hipsScale * hxK - bp.x) * w;
      bp.y = bp.y + (hy - bp.y) * w;
      bp.z = bp.z * (1 - w);
      if (o && o.root) { bp.x += (hipAt(0) * B.hipsScale - hx * B.hipsScale * hxK) * w; bp.z += hipAt(2) * B.hipsScale * w; }      // on the spot, with its own strides in it: a batsman
      r.bones[hi].quaternion.copy(r.Rw[hi]); r.Pw[hi].copy(bp); r.stamp[hi] = r.frame;
      for (let b = P.parent[hi]; b >= 0; b = P.parent[b]) r.stamp[b] = r.frame;
    } else r.drive(i, qa);
  }
  if (arms && (r.lod || 0) < 2 && !CATCH.has(clip.name)) for (const f of B.fingers) {
    const free = w * (o && o.fingers !== undefined ? o.fingers : 1) * (1 - Math.min(1, Math.max(r.onBat ? r.onBat[f.s] : 0, (f.s ? r.gripR : r.gripL) || 0))); if (free < 0.01) continue; const up = f.up;
    turned(up.k, qc).multiply(up.C).multiply(P.R0[up.i]); turned(f.k, qw).multiply(f.C).multiply(P.R0[f.i]); r.bones[f.i].quaternion.slerp(qc.invert().multiply(qw), free); r.stamp[f.i] = 0;
  }
  // bones the clip does not move (eye bones, and fingers that are busy) just follow their parents
  for (let i = 0; i < P.list.length; i++) r.ensure(i);
  // half way between a crouch and an upright clip the legs can end up through the turf: stand him back on it
  if (P.idx.L && P.idx.R) {
    const fl = P.idx.L.foot, fr = P.idx.R.foot, sink = 0.085 - Math.min(r.Pw[fl].y, r.Pw[fr].y);
    if (sink > 0.004 && sink < 0.8) { r.bones[hi].position.y += sink; for (let i = 0; i < P.list.length; i++) r.Pw[i].y += sink; }
  }
  // a clip that lays the whole body out does its own leaning: take the game's tilt and lift away
  if (o && o.whole) { r.body.rotation.x *= 1 - w; r.body.rotation.z *= 1 - w; r.g.position.y *= 1 - w; }
  r.tight = false; holdBat(r);                                 // the bat stays in the hand that holds it
};

// What a capture has a man's hips, chest and feet doing at time t, on this skeleton: how far each is turned from rest, and where the middle of
// his hips is (metres, on the spot he is standing on). For whoever wants to lay part of a capture under something else (bodies.js).
Clips.read = function (proto, clip, t, out) {
  const B = bind(proto, clip), nb = clip.bones.length, Q = clip.q, H = clip.hips, S = 1 / 32767, n1 = clip.frames - 1, ft = Math.min(Math.max(t * clip.fps, 0), n1), f1 = Math.min(Math.floor(ft), n1 - 1), u = ft - f1, u2 = u * u, u3 = u2 * u;
  const f0 = f1 > 0 ? f1 - 1 : clip.loop ? n1 - 1 : 0, f2 = f1 + 1, f3 = f2 < n1 ? f2 + 1 : clip.loop ? 1 : n1, a = -0.5 * u3 + u2 - 0.5 * u, b = 1.5 * u3 - 2.5 * u2 + 1, c = -1.5 * u3 + 2 * u2 + 0.5 * u, d = 0.5 * u3 - 0.5 * u2;
  if (!B.few) { const I = proto.idx, at = (i) => B.map.find((m) => m.i === i); B.few = { hips: at(I.hips), chest: at(I.chest), footL: at(I.L.foot), footR: at(I.R.foot) }; }
  for (const w in B.few) {
    const { k, C } = B.few[w], o = [(f0 * nb + k) * 4, (f1 * nb + k) * 4, (f2 * nb + k) * 4, (f3 * nb + k) * 4], s = (x) => (Q[x] * Q[o[1]] + Q[x + 1] * Q[o[1] + 1] + Q[x + 2] * Q[o[1] + 2] + Q[x + 3] * Q[o[1] + 3] < 0 ? -S : S), g = [a * s(o[0]), b * S, c * s(o[2]), d * s(o[3])], at = (j) => g[0] * Q[o[0] + j] + g[1] * Q[o[1] + j] + g[2] * Q[o[2] + j] + g[3] * Q[o[3] + j];
    out[w].set(at(0), at(1), at(2), at(3)).normalize().multiply(C);
  }
  const h = (j) => (a * H[f0 * 3 + j] + b * H[f1 * 3 + j] + c * H[f2 * 3 + j] + d * H[f3 * 3 + j]) * B.hipsScale; out.hip.set(h(0), h(1), h(2)); return out;
};

// ---- from one thing to the next
// A figure's clip layer. Each frame the game says which clip it wants (or none) and where in it, and what he was doing
// turns into it over FADE seconds, every joint by the shortest way round and the hips with them, so nothing ever jumps.
//   want: { name, t (absolute) | rate (seconds of clip per second), w, arms, legs, pace, hx, fade, cut }
// With legs: false the clip has him from the waist up and whatever had him before, running as a rule, keeps the rest of him (pace: how fast that goes on now); from the
// moment it is asked for his legs as well he turns into that like into anything else.
// A clip that is fully in carries on underneath while the next is laid over it. If he is still on his way into one thing
// when the next is called for, or the clip is wound to another place, it is whatever he looks like at that instant that turns.
// The game's own poses are treated the same way: r.mode names what is driving him, and when that changes, he turns into it.
const FADE = [0.15, 0.25], smooth = (x) => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * (3 - 2 * x));
const fadeOf = (o) => (o && o.cut ? 1e-3 : Math.max(FADE[0], Math.min(FADE[1], (o && o.fade) || 0.2)));
// running is running: from one gait to another, or from any stride at all, he comes in on the frame that finds his legs where they are
const GAIT = { walk: 1, jog: 1, run: 1, sprint: 1, run_back: 1, strafe_left: 1, strafe_right: 1 };
function stride(r, clip) {
  const P = r.proto, B = bind(P, clip), I = P.idx, legs = [I.L.thigh, I.L.shin, I.R.thigh, I.R.shin], nb = clip.bones.length, Q = clip.q, S = 1 / 32767, L = [];
  for (const m of B.map) if (legs.includes(m.i)) { r.ensure(m.i); L.push({ k: m.k, q: new Quat().copy(r.Rw[m.i]).multiply(qc.copy(P.R0[m.i]).invert()).multiply(qw.copy(m.C).invert()) }); }
  let best = 9, at = 0; const n = clip.frames - 1;
  for (let f = 0; f < n; f++) { let d = 0; for (const e of L) { const o = (f * nb + e.k) * 4; d += 1 - Math.abs((Q[o] * e.q.x + Q[o + 1] * e.q.y + Q[o + 2] * e.q.z + Q[o + 3] * e.q.w) * S); } if (d < best) { best = d; at = f; } }
  return at / clip.fps;
}
// how he is, every joint of him
function keep(r, S) {
  const B = r.bones, n = B.length; if (!S || S.q.length !== n) S = { q: B.map(() => new Quat()), hip: new V3(), tx: 0, tz: 0, up: 0 };
  for (let i = 0; i < n; i++) S.q[i].copy(B[i].quaternion);
  S.hip.copy(B[r.proto.idx.hips].position); S.tx = r.body.rotation.x; S.tz = r.body.rotation.z; S.up = r.g.position.y; return S;
}
// and back towards that, by w
function ease(r, S, w) {
  if (w <= 0) return; const B = r.bones, n = B.length, hi = r.proto.idx.hips;
  for (let i = 0; i < n; i++) B[i].quaternion.slerp(S.q[i], w);
  B[hi].position.lerp(S.hip, w); r.body.rotation.x += (S.tx - r.body.rotation.x) * w; r.body.rotation.z += (S.tz - r.body.rotation.z) * w; r.g.position.y += (S.up - r.g.position.y) * w;
  r.refresh(); for (let i = 0; i < r.proto.list.length; i++) r.ensure(i);
  r.tight = false; holdBat(r);
}
function holdBat(r) {
  if (!(r.bat && r.bat.visible && r.batHand !== undefined)) return; const h = r.batHand;
  r.bat.quaternion.multiplyQuaternions(r.Rw[h], r.batRelQ); r.bat.position.copy(r.batRelP).applyQuaternion(r.Rw[h]).add(r.Pw[h]);
}
Clips.keep = keep; Clips.ease = ease; Clips.holdBat = holdBat;

// Before he is posed afresh (human.js, step): if this frame begins something new, note how he stands and where his legs are.
Clips.before = function (r, want, dt) {
  const L = r.CL || (r.CL = { cur: null, prev: null, from: null, last: null, step: [], left: 0, span: 0 }); L.begin = null; if (!Clips.ready || !r.proto) return;
  const turned = r.mode !== L.mode, loose = r.held_ && !r.fix; L.mode = r.mode; r.held_ = !!r.fix;                     // loose: his hands were being held on the ball, and now they are not
  if (r.fresh) { L.cur = L.prev = null; L.left = 0; L.at = undefined; L.first = true; L.seen = false; return; }                       // a cut: nothing to come from
  if (r.body && !r.body.visible) L.seen = false; else { L.last = keep(r, L.last); L.seen = true; }                                     // as he was last seen
  const c = L.cur, clip = want && Clips.list[want.name], other = clip && (!c || c.name !== want.name), wound = clip && !other && (want.t !== undefined && Math.abs(want.t - c.t - dt * (c.rate || 0)) > 0.12 || (want.legs === false) !== (c.legs === false));
  const mid = L.left > 0.02 || L.prev || (c && c.w > 0.02 && c.w < 0.98);
  if (wound || loose || (turned && (!c || c.w < 0.98)) || (other && mid) || (!clip && c && L.prev)) { L.from = keep(r, L.from); L.begin = 'here'; } else if (other) L.begin = 'over';
  L.at = other && GAIT[want.name] && want.t === undefined ? stride(r, clip) : undefined;
};
// does the clip have a say in what his fingers do? (Not a catch, and not a capture that was made without them: then the game shapes them.)
const fingered = (r, c) => c.arms !== false && !CATCH.has(c.name) && bind(r.proto, Clips.list[c.name]).fingers.length > 0;
Clips.layer = function (r, dt, want) {
  if (!Clips.ready || !r.proto) return;
  const L = r.CL || (r.CL = { cur: null, prev: null, from: null, left: 0, span: 0 }), fade = L.first ? 1e-3 : fadeOf(want), clip = want && Clips.list[want.name];
  if (clip && (!L.cur || L.cur.name !== want.name)) {
    L.prev = L.begin === 'here' ? null : L.cur && L.cur.w > 0.02 ? L.cur : null;
    L.cur = { name: want.name, w: L.begin === 'here' ? 1 : 0, t: want.t !== undefined ? want.t : L.at !== undefined ? L.at : want.t0 || 0 };
  }
  if (L.begin === 'here') { L.left = L.span = fade; if (!clip) L.cur = null; L.prev = null; } L.begin = null; L.first = false;
  const c = L.cur;
  if (c) {
    const mine = clip && want.name === c.name, target = mine ? (want.w === undefined ? 1 : want.w) : 0;
    c.w = target > c.w ? Math.min(target, c.w + dt / fade) : Math.max(target, c.w - dt / fade);
    if (mine) {
      if (want.t !== undefined) { if (dt > 0) c.rate = Math.max(0, Math.min(2, (want.t - c.t) / dt)); c.t = want.t; } else { c.rate = want.rate === undefined ? 1 : want.rate; c.t += dt * c.rate; }
      c.arms = want.arms; c.legs = want.legs; c.hx = want.hx; c.whole = want.whole; c.root = want.root;
    } else c.t += dt * (c.rate || 0);
    if (c.w <= 0 && !mine) L.cur = null;
  }
  const p = L.prev;
  // from one capture to the next the new one is laid over the old, which carries on underneath till it is covered; only with
  // nothing to follow it does it fade back to the game's own posing
  if (p) { if (clip && want.legs === false && want.pace !== undefined) p.rate = want.pace; p.t += dt * (p.rate || 0); if (L.cur && clip && want.name === L.cur.name) { if (L.cur.w >= 0.999 && L.cur.legs !== false) L.prev = null; } else { p.w -= dt / fade; if (p.w <= 0) L.prev = null; } }
  if (r.body && !r.body.visible) return;                       // off screen: keep time, skip the work
  if (L.prev) { L.prev.fingers = L.cur && !fingered(r, L.cur) ? 1 - smooth(L.cur.w) : 1; Clips.pose(r, Clips.list[L.prev.name], L.prev.t, smooth(L.prev.w), L.prev); }
  if (L.cur && L.cur.w > 0) Clips.pose(r, Clips.list[L.cur.name], L.cur.t, smooth(L.cur.w), L.cur);
};
// The last word on how he is posed, before his eyes and hands are put on the ball. And a safety net: no joint of a body goes from
// still to 28 degrees further round in one frame. If one is about to, he turns into it instead.
// r.sure: he is hitting or letting go of a ball this very moment, and is where he should be
const NET = 28 * Math.PI / 180, QUICK = 16 * Math.PI / 180;
Clips.finish = function (r, dt) {
  finish(r, dt); if (r.tight === false && (!r.body || r.body.visible)) r.tendons();                                  // and his wrists, whoever has had hold of them
};
function finish(r, dt) {
  const L = r.CL; if (!L || !Clips.ready || !r.proto) return;
  L.left = Math.max(0, L.left - dt); if (r.body && !r.body.visible) return;
  const I = r.proto.idx, B = r.bones, J = L.J || (L.J = [I.hips, I.chest, I.L.uarm, I.L.farm, I.R.uarm, I.R.farm, I.L.thigh, I.L.shin, I.R.thigh, I.R.shin]), was = L.seen ? L.last : null;
  if (L.left > 0) ease(r, L.from, (1 - smooth(1 - L.left / L.span)) * (1 - (r.atBall || 0)));                           // (as bat meets ball he is exactly where the stroke has him)
  if (!was) return; const far = (j) => was.q[J[j]].angleTo(B[J[j]].quaternion), lim = NET * Math.max(1, Math.min(2.5, dt * 60));
  if (dt > 0 && !r.fix && !r.sure) for (let j = 0; j < J.length; j++) if (far(j) - (L.step[j] || 0) > lim) { if (Clips.tell) Clips.tell.push([j, (far(j) * 57.3).toFixed(0), ((L.step[j] || 0) * 57.3).toFixed(0), L.cur && L.cur.name]); L.last = L.from; L.from = was; L.left = L.span = 0.18; ease(r, was, 1 - smooth(dt / L.span)); Clips.caught = (Clips.caught || 0) + 1; break; }
  for (let j = 0; j < J.length; j++) L.step[j] = r.fix ? 0 : was.q[J[j]].angleTo(B[J[j]].quaternion);
  // nor does a hand open or shut in one: a finger takes its time, 16 degrees a joint in a sixtieth of a second, whether he lets go of a ball or one capture takes over from another
  if (dt > 0 && (r.lod || 0) < 2) for (let s = 0; s < 2; s++) {
    const most = QUICK * r.fr; let late = false; const F = (s ? I.R : I.L).fingers;
    for (const c of F) for (const b of c) { const a = was.q[b].angleTo(B[b].quaternion); if (a > most) { B[b].quaternion.slerp(was.q[b], 1 - most / a); late = true; } }
    if (late) for (const c of F) for (const b of c) r.stamp[b] = 0;
  }
}
Clips.active = (r) => !!(r.CL && r.CL.cur && r.CL.cur.w > 0.5) && r.CL.cur.name;

// where the bowling hand is in the clip at time t, in metres, body space (for the ball before it is let go)
Clips.handAt = function (clip, t, out) {
  const ft = Math.min(Math.max(t * clip.fps, 0), clip.frames - 1), f0 = Math.floor(ft), f1 = Math.min(f0 + 1, clip.frames - 1), u = ft - f0;
  const H = clip.hand, Hp = clip.hips;
  return out.set(
    H[f0 * 3] + (H[f1 * 3] - H[f0 * 3]) * u - (Hp[f0 * 3] + (Hp[f1 * 3] - Hp[f0 * 3]) * u),
    H[f0 * 3 + 1] + (H[f1 * 3 + 1] - H[f0 * 3 + 1]) * u,
    H[f0 * 3 + 2] + (H[f1 * 3 + 2] - H[f0 * 3 + 2]) * u - (Hp[f0 * 3 + 2] + (Hp[f1 * 3 + 2] - Hp[f0 * 3 + 2]) * u));
};
