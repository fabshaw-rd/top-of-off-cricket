// The body under a batsman. His hands and his bat go where the engine needs them (strokes.js, arms.js); what his hips, trunk and heels do
// about it is a real man's, from the captures called bat_... (tools/anim/make_batting.py): how he shifts his weight while he waits, how
// the hips and then the chest let go, and above all what happens once the ball has gone: a man who has swung hard goes on round, is
// carried up on to his front leg, comes up on his back toe, and gives a little way back. None of that stops dead.
//
// A capture is laid on a stroke by its impactFrame: that frame is the instant bat meets ball. It was filmed for another ball, so it is
// turned and moved to agree with the stroke at that instant (chest, hips), and from there it goes its own way. All of it is kept as
// differences from the pose the stroke gives (und, below), so that it comes in and goes out without a join, and at contact there is none.
//
// The bat rides on the chest the whole way (his arms are then as comfortable as the stroke found them), but for the last 100 ms before
// contact, over which it comes on to the exact path to the ball, and the 120 ms after, over which it is let go of again: LOCK.
import * as THREE from 'three';
import { clamp, smooth } from '../core/util.js';
import { Clips } from './clips.js';
import { newPose } from './rig.js';
import { Strokes } from './strokes.js';

const V3 = THREE.Vector3, Quat = THREE.Quaternion, UP = new V3(0, 1, 0), D = Math.PI / 180;
const PELVIS_FOLLOW = 0.45;                              // how far the hips go with the chest in the game's own poses
const LOCK = { on: 0.100, off: 0.120 };                  // seconds
const lock = (u) => (u <= 0 ? smooth(1 + u / LOCK.on) : 1 - smooth(u / LOCK.off));
// how much of the captured trunk he has, u seconds from contact: some as he winds up and lets go, none as he hits it (there the two agree),
// nearly all as he follows through, and then less and less as he stands up out of it
const BEFORE = 0.45, AFTER = 0.92, STAY = 0.72, LEAVE = 0.55;
const before = (u) => BEFORE * smooth((u + 0.50) / 0.15) * (1 - smooth((u + 0.10) / 0.08)), leave = (u) => 1 - smooth((u - STAY) / LEAVE), after = (u) => AFTER * smooth((u - 0.015) / 0.14) * leave(u);

const OF = { square: 'bat_front_drive', flick: 'bat_front_drive', glance: 'bat_block', late: 'bat_block', scoop: 'bat_block', pull: 'bat_pull', hook: 'bat_pull', slog: 'bat_loft_slog', cut: 'bat_cut', upper: 'bat_cut', sweep: 'bat_sweep', slogsweep: 'bat_sweep', paddle: 'bat_sweep', reverse: 'bat_cut' };
// which of the eight goes with a stroke
function clipOf(K) {
  const how = K.name.slice(0, -1), type = K.res.type, front = K.res.foot === 'front';
  return type === 'defend' || type === 'push' ? 'bat_block' : type === 'loft' && K.st.up && !K.st.knee && how !== 'scoop' ? 'bat_loft_slog' : how === 'drive' || how === 'punch' ? (front ? 'bat_front_drive' : 'bat_back_punch') : OF[how] || 'bat_block';
}

// which way a pose has his hips and his chest: how far each is turned from rest
const lean = new V3(), sx = new V3(), fw = new V3(), mt = new THREE.Matrix4(), yq = new Quat();
function trunk(p, pel, chest) {
  lean.copy(p.lean).normalize(); sx.set(Math.cos(p.twist), 0, -Math.sin(p.twist)); sx.addScaledVector(lean, -sx.dot(lean)).normalize(); fw.crossVectors(sx, lean);
  chest.setFromRotationMatrix(mt.makeBasis(sx, lean, fw)); pel.copy(yq.setFromAxisAngle(UP, p.hipTwist)).slerp(chest, PELVIS_FOLLOW);
}

const I = new Quat(), pP = new Quat(), pC = new Quat(), tP = new Quat(), tC = new Quat(), q1 = new Quat(), v1 = new V3(), tH = new V3(), rd = () => ({ hips: new Quat(), chest: new Quat(), footL: new Quat(), footR: new Quat(), hip: new V3() }), now = rd();
const heelOf = (q) => { v1.set(0, 0, 1).applyQuaternion(q); return Math.asin(clamp(-v1.y, -1, 1)); };
const yawOf = (q) => { v1.set(0, 0, 1).applyQuaternion(q); return Math.atan2(v1.x, v1.z); };

// How the capture has to be turned and moved for this stroke: once for each
function meet(r, K, clip) {
  const c = rd(), M = { clip, chest: new Quat(), hips: new Quat(), hip: new V3(), at: new V3(), yaw: new Quat() }, P0 = Strokes.pose(newPose(), K, 0, 1);
  Clips.read(r.proto, clip, clip.rel / clip.fps, c); trunk(P0, pP, pC); M.chest.copy(pC).multiply(q1.copy(c.chest).invert()); M.hips.copy(pP).multiply(q1.copy(c.hips).invert());
  M.hip.copy(P0.hip); M.at.copy(c.hip); M.yaw.setFromAxisAngle(UP, yawOf(M.chest)); return M;
}

// Each frame, before he is put into his pose. r.under says what he is doing, or nothing: { K, u } a stroke, u seconds from contact;
// { idle } waiting, that many seconds into it, `w` how much
function step(r, dt) {
  const U = r.und || (r.und = { on: false, dP: new Quat(), dC: new Quat(), hip: new V3(), heel: [0, 0], ride: 0 }), a = Clips.ready && r.proto ? r.under : null; let hL = 0, hR = 0, ride = U.ride, k = r.cut ? 1 : 1 - Math.exp(-dt * (a ? 24 : 8));
  tP.copy(I); tC.copy(I); tH.set(0, 0, 0);
  if (a && a.K && !a.K.todo) {
    const { K, u } = a, clip = Clips.list[clipOf(K)];
    if (clip) {
      const M = K.under && K.under.clip === clip ? K.under : (K.under = meet(r, K, clip)), t = clip.rel / clip.fps + u, w1 = before(u), w2 = after(u), w = w1 + w2; Clips.read(r.proto, clip, clamp(t, 0, clip.dur), now); trunk(r.cur, pP, pC);
      tC.copy(M.chest).multiply(now.chest).multiply(q1.copy(pC).invert()); tP.copy(M.hips).multiply(now.hips).multiply(q1.copy(pP).invert()); tC.slerpQuaternions(I, q1.copy(tC), w); tP.slerpQuaternions(I, q1.copy(tP), w);
      tH.subVectors(now.hip, M.at).applyQuaternion(M.yaw).add(M.hip).sub(r.cur.hip).multiplyScalar(w2);
      if (!K.st.knee) { const h = smooth((u + 0.12) / 0.14) * leave(u - 0.1); hR = Math.min(K.res.foot === 'front' ? 1.15 : 0.7, Math.max(0, heelOf(now.footR))) * h; }        // up on his back toe as the hips go through
      ride = 1 - lock(u);
    }
  } else if (a && a.idle !== undefined) {
    const clip = Clips.list.bat_idle_stance;
    if (clip) {
      const m = r.proto.sway || (r.proto.sway = middle(r.proto, clip)); Clips.read(r.proto, clip, a.idle % clip.dur, now);
      tC.copy(now.chest).multiply(q1.copy(m.chest).invert()); tP.copy(now.hips).multiply(q1.copy(m.hips).invert()); if (a.w < 1) { tC.slerpQuaternions(I, q1.copy(tC), a.w); tP.slerpQuaternions(I, q1.copy(tP), a.w); } tH.subVectors(now.hip, m.hip).multiplyScalar(a.w); ride = 0;
    }
  }
  U.dP.slerp(tP, k); U.dC.slerp(tC, k); U.hip.lerp(tH, k); U.heel[0] += (hL - U.heel[0]) * k; U.heel[1] += (hR - U.heel[1]) * k; U.ride = ride;
  U.on = Math.abs(U.dP.w) < 0.999999 || Math.abs(U.dC.w) < 0.999999 || U.hip.lengthSq() > 1e-6 || U.heel[1] > 0.004;
}
// the middle of a loop: what he is swaying about
function middle(proto, clip) {
  const m = rd(), c = rd(), n = clip.frames - 1; let k = 0; for (let f = 0; f < n; f++) { Clips.read(proto, clip, f / clip.fps, c); k++; if (k === 1) { m.chest.copy(c.chest); m.hips.copy(c.hips); m.hip.copy(c.hip); } else { m.chest.slerp(c.chest, 1 / k); m.hips.slerp(c.hips, 1 / k); m.hip.lerp(c.hip, 1 / k); } }
  return m;
}

export const Bodies = { step, trunk, clipOf, lock, LOCK, before, after, D };
