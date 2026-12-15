// Motion-captured actions played on the game's own players.
// A clip holds, for every bone and frame, how far the bone has turned in body space from its rest pose
// (body space: Y up, facing +Z). The rig puts that turn on top of its own rest pose, after first squaring its
// rest pose with the one the clip was captured on, so the two skeletons need not match bone for bone.
(function () {
  const CK = window.CK;
  const THREE = window.THREE;
  const V3 = THREE.Vector3, Quat = THREE.Quaternion;
  const canon = (n) => n.toLowerCase().replace(/^mixamorig:?/, '').replace(/[^a-z0-9]/g, '');
  const SKIP = /hand(thumb|index|middle|ring|pinky)|toeend/;          // the rig grips with its own fingers

  const Clips = CK.Clips = { data: null, list: {}, ready: false };

  function decode(b64, Type) {
    const bin = atob(b64), u8 = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i);
    return new Type(u8.buffer);
  }

  Clips.load = function (id) {
    const el = document.getElementById(id || 'asset-bowl');
    if (!el) return false;
    try {
      const j = JSON.parse(el.textContent);
      Clips.data = j;
      for (const [name, c] of Object.entries(j.clips)) {
        Clips.list[name] = { name, fps: j.fps, frames: c.frames, rel: c.rel, relT: c.rel / j.fps, dur: (c.frames - 1) / j.fps,
          q: decode(c.q, Int16Array), hips: decode(c.hips, Float32Array), hand: decode(c.hand, Float32Array),
          restDir: c.restDir, child: c.child, hipsH: c.hipsH, bones: j.bones };
      }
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

  // How a clip lands on one particular skeleton: which of its bones each clip bone drives, and the turn that
  // squares that bone's rest pose with the clip's. Worked out once per skeleton and clip.
  function bind(proto, clip) {
    proto.clipBind = proto.clipBind || {};
    if (proto.clipBind[clip.name]) return proto.clipBind[clip.name];
    const byName = new Map();
    proto.list.forEach((b, i) => byName.set(canon(b.name), i));
    const map = [];
    const a = new V3(), b = new V3();
    clip.bones.forEach((nm, k) => {
      const c = canon(nm);
      if (SKIP.test(c)) return;
      const i = byName.get(c);
      if (i === undefined) return;
      const C = new Quat();
      const kid = clip.child[k] && byName.get(canon(clip.child[k]));
      if (k > 0 && kid !== undefined) {                     // not the hips: they set the whole body's facing
        a.subVectors(proto.P0[kid], proto.P0[i]).normalize();
        b.set(clip.restDir[k * 3], clip.restDir[k * 3 + 1], clip.restDir[k * 3 + 2]);
        if (a.lengthSq() > 0.5 && b.lengthSq() > 0.5) C.setFromUnitVectors(a, b);
      }
      map.push({ k, i, C });
    });
    // order by depth so every parent is posed before its children
    const depth = (i) => { let d = 0; for (let p = proto.parent[i]; p >= 0; p = proto.parent[p]) d++; return d; };
    map.sort((x, y) => depth(x.i) - depth(y.i));
    const hi = proto.idx.hips;
    const feet = Math.min(proto.P0[proto.idx.L.foot].y, proto.P0[proto.idx.R.foot].y);
    const out = { map, hipsScale: (proto.P0[hi].y - feet) / clip.hipsH, feet };
    proto.clipBind[clip.name] = out;
    return out;
  }

  const qa = new Quat(), qb = new Quat(), qc = new Quat();
  const procD = [];
  // Pose rig `r` from `clip` at time t (seconds), over whatever pose it already has, by weight w (0..1).
  Clips.pose = function (r, clip, t, w) {
    if (!clip || w <= 0) return;
    const P = r.proto, B = bind(P, clip), nb = clip.bones.length;
    const ft = Math.min(Math.max(t * clip.fps, 0), clip.frames - 1);
    const f0 = Math.floor(ft), f1 = Math.min(f0 + 1, clip.frames - 1), u = ft - f0;
    const Q = clip.q, S = 1 / 32767;
    // the turns the procedural pose had given each bone, so the two can be blended
    if (w < 1) for (let n = 0; n < B.map.length; n++) {
      const { i } = B.map[n];
      r.ensure(i);
      (procD[n] || (procD[n] = new Quat())).copy(r.Rw[i]).multiply(qc.copy(P.R0[i]).invert());
    }
    r.frame++;                                                   // everything below is worked out afresh
    // the hips: height and sway from the capture (scaled to this man), the run itself from the game
    const hi = P.idx.hips, H = clip.hips;
    const hy = (H[f0 * 3 + 1] + (H[f1 * 3 + 1] - H[f0 * 3 + 1]) * u) * B.hipsScale + B.feet;
    const hx = (H[f0 * 3] + (H[f1 * 3] - H[f0 * 3]) * u) - H[clip.rel * 3];
    for (let n = 0; n < B.map.length; n++) {
      const { k, i, C } = B.map[n];
      let o = (f0 * nb + k) * 4;
      qa.set(Q[o] * S, Q[o + 1] * S, Q[o + 2] * S, Q[o + 3] * S);
      o = (f1 * nb + k) * 4;
      qb.set(Q[o] * S, Q[o + 1] * S, Q[o + 2] * S, Q[o + 3] * S);
      qa.slerp(qb, u).normalize().multiply(C);
      if (w < 1) qa.copy(procD[n]).slerp(qa, w);
      if (i === hi) {
        r.Rw[hi].multiplyQuaternions(qa, P.R0[hi]);
        const bp = r.bones[hi].position;
        bp.x = bp.x + (hx * B.hipsScale * 0.6 - bp.x) * w;
        bp.y = bp.y + (hy - bp.y) * w;
        bp.z = bp.z * (1 - w);
        r.bones[hi].quaternion.copy(r.Rw[hi]); r.Pw[hi].copy(bp); r.stamp[hi] = r.frame;
        for (let b = P.parent[hi]; b >= 0; b = P.parent[b]) r.stamp[b] = r.frame;
      } else r.drive(i, qa);
    }
    // bones the clip does not move (fingers, eye bones) just follow their parents
    for (let i = 0; i < P.list.length; i++) r.ensure(i);
  };

  // where the bowling hand is in the clip at time t, in metres, body space (for the ball before it is let go)
  Clips.handAt = function (clip, t, out) {
    const ft = Math.min(Math.max(t * clip.fps, 0), clip.frames - 1), f0 = Math.floor(ft), f1 = Math.min(f0 + 1, clip.frames - 1), u = ft - f0;
    const H = clip.hand, Hp = clip.hips;
    return out.set(
      H[f0 * 3] + (H[f1 * 3] - H[f0 * 3]) * u - (Hp[f0 * 3] + (Hp[f1 * 3] - Hp[f0 * 3]) * u),
      H[f0 * 3 + 1] + (H[f1 * 3 + 1] - H[f0 * 3 + 1]) * u,
      H[f0 * 3 + 2] + (H[f1 * 3 + 2] - H[f0 * 3 + 2]) * u - (Hp[f0 * 3 + 2] + (Hp[f1 * 3 + 2] - Hp[f0 * 3 + 2]) * u));
  };
})();
