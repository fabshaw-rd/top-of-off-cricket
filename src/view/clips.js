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
          restDir: c.restDir, child: c.child, hipsH: c.hipsH, bones: c.bones || j.bones, loop: !!c.loop };
      }
      // the bowlers' actions: the frame the ball goes, and how far the capture leaves them off the ground
      if (CK.actions) for (const t of ['fast', 'medium', 'offspin', 'legspin']) { const a = CK.actions.of(t), c = Clips.list[a.clip]; if (c) { c.drop = a.drop; c.relT = a.rel / j.fps; } }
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
      map.push({ k, i, C, arm: /shoulder|arm|hand/.test(c) });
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

  const qa = new Quat(), qc = new Quat();
  const procD = [];
  // Pose rig `r` from `clip` at time t (seconds), over whatever pose it already has, by weight w (0..1).
  // o.arms === false leaves the arms as they were (a batsman carrying his bat); o.hx scales the captured sideways sway.
  Clips.pose = function (r, clip, t, w, o) {
    if (!clip || w <= 0) return;
    const arms = !o || o.arms !== false, hxK = o && o.hx !== undefined ? o.hx : 0.6;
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
      const { i, arm } = B.map[n];
      if (arm && !arms) continue;
      r.ensure(i);
      (procD[n] || (procD[n] = new Quat())).copy(r.Rw[i]).multiply(qc.copy(P.R0[i]).invert());
    }
    r.frame++;                                                   // everything below is worked out afresh
    // the hips: height and sway from the capture (scaled to this man), the run itself from the game
    const hi = P.idx.hips, H = clip.hips;
    const hy = hipAt(1) * B.hipsScale + B.feet - (clip.drop || 0);
    const hx = hipAt(0) - H[clip.rel * 3];
    for (let n = 0; n < B.map.length; n++) {
      const { k, i, C, arm } = B.map[n];
      if (arm && !arms) continue;
      const o0 = (f0 * nb + k) * 4, oa = (fm * nb + k) * 4, oc = (f1 * nb + k) * 4, od = (f2 * nb + k) * 4;
      const x0 = Q[o0], y0 = Q[o0 + 1], z0 = Q[o0 + 2], w0 = Q[o0 + 3], sg = (o) => (Q[o] * x0 + Q[o + 1] * y0 + Q[o + 2] * z0 + Q[o + 3] * w0 < 0 ? -1 : 1);
      const ka = ca * sg(oa), kc = cc * sg(oc), kd = cd * sg(od);
      qa.set((ka * Q[oa] + cb * x0 + kc * Q[oc] + kd * Q[od]) * S, (ka * Q[oa + 1] + cb * y0 + kc * Q[oc + 1] + kd * Q[od + 1]) * S, (ka * Q[oa + 2] + cb * z0 + kc * Q[oc + 2] + kd * Q[od + 2]) * S, (ka * Q[oa + 3] + cb * w0 + kc * Q[oc + 3] + kd * Q[od + 3]) * S);
      qa.normalize().multiply(C);
      if (w < 1) qa.copy(procD[n]).slerp(qa, w);
      if (i === hi) {
        r.Rw[hi].multiplyQuaternions(qa, P.R0[hi]);
        const bp = r.bones[hi].position;
        bp.x = bp.x + (hx * B.hipsScale * hxK - bp.x) * w;
        bp.y = bp.y + (hy - bp.y) * w;
        bp.z = bp.z * (1 - w);
        r.bones[hi].quaternion.copy(r.Rw[hi]); r.Pw[hi].copy(bp); r.stamp[hi] = r.frame;
        for (let b = P.parent[hi]; b >= 0; b = P.parent[b]) r.stamp[b] = r.frame;
      } else r.drive(i, qa);
    }
    // bones the clip does not move (fingers, eye bones) just follow their parents
    for (let i = 0; i < P.list.length; i++) r.ensure(i);
    // half way between a crouch and an upright clip the legs can end up through the turf: stand him back on it
    if (P.idx.L && P.idx.R) {
      const fl = P.idx.L.foot, fr = P.idx.R.foot, sink = 0.085 - Math.min(r.Pw[fl].y, r.Pw[fr].y);
      if (sink > 0.004 && sink < 0.8) { r.bones[hi].position.y += sink; for (let i = 0; i < P.list.length; i++) r.Pw[i].y += sink; }
    }
    // a clip that lays the whole body out does its own leaning: take the game's tilt and lift away
    if (o && o.whole) { r.body.rotation.x *= 1 - w; r.body.rotation.z *= 1 - w; r.g.position.y *= 1 - w; }
    // the bat stays in the hand that holds it
    if (r.bat && r.bat.visible && r.batHand !== undefined) {
      const h = r.batHand;
      r.bat.quaternion.multiplyQuaternions(r.Rw[h], r.batRelQ);
      r.bat.position.copy(r.batRelP).applyQuaternion(r.Rw[h]).add(r.Pw[h]);
    }
  };

  // A figure's clip layer. Each frame the game says which clip it wants (or none) and where in it; the layer
  // fades between clips and back to the game's own posing, so nothing ever jumps.
  //   want: { name, t (absolute) | rate (seconds of clip per second), w, arms, hx, fade }
  Clips.layer = function (r, dt, want) {
    if (!Clips.ready || !r.proto) return;
    const L = r.CL || (r.CL = { cur: null, prev: null });
    const fade = (want && want.fade) || 0.2;
    if (want && Clips.list[want.name] && (!L.cur || L.cur.name !== want.name)) {
      L.prev = L.cur && L.cur.w > 0.02 ? L.cur : null;
      L.cur = { name: want.name, w: 0, t: want.t !== undefined ? want.t : (want.t0 || 0) };
    }
    const c = L.cur;
    if (c) {
      const target = want && want.name === c.name ? (want.w === undefined ? 1 : want.w) : 0;
      c.w = target > c.w ? Math.min(target, c.w + dt / fade) : Math.max(target, c.w - dt / fade);
      if (want && want.name === c.name) {
        if (want.t !== undefined) { if (dt > 0) c.rate = Math.max(0, Math.min(2, (want.t - c.t) / dt)); c.t = want.t; } else { c.rate = want.rate === undefined ? 1 : want.rate; c.t += dt * c.rate; }
        c.arms = want.arms; c.hx = want.hx; c.whole = want.whole;
      }
      if (c.w <= 0 && !(want && want.name === c.name)) L.cur = null;
    }
    const p = L.prev;
    // from one capture to the next the new one is laid over the old, which stays put underneath till it is covered; only with
    // nothing to follow it does it fade back to the game's own posing
    if (p) { const over = L.cur && want && want.name === L.cur.name; if (over) { p.t += dt * (p.rate || 0); if (L.cur.w >= 0.999) L.prev = null; } else { p.w -= dt / fade; if (p.w <= 0) L.prev = null; } }
    const smooth = (x) => x * x * (3 - 2 * x);
    if (r.body && !r.body.visible) return;                       // off screen: keep time, skip the work
    if (L.prev) Clips.pose(r, Clips.list[L.prev.name], L.prev.t, smooth(L.prev.w), L.prev);
    if (L.cur && L.cur.w > 0) Clips.pose(r, Clips.list[L.cur.name], L.cur.t, smooth(L.cur.w), L.cur);
  };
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
})();
