// Batting: which shot, how well it was timed, and what the bat does to the ball.
// The exit velocity comes from an impulse collision between the incoming ball
// and a moving bat face; timing and reach change the face angle, the bat speed
// and where on the blade the ball lands (middle, edge or nothing).
(function (CK) {
  'use strict';
  const { clamp, lerp, DEG } = CK.util;
  const F = CK.F, PH = CK.physics;

  const T_SWING = 0.15;              // seconds from committing to the bat reaching the ball, when it is timed right
  const ZB = 9.0;                    // where the striker stands
  const Z_FRONT = 7.95;              // contact plane for front-foot shots
  const Z_BACK = 9.30;               // contact plane for back-foot shots
  const BLADE_HALF = 0.054;          // half the width of the blade
  const EDGE_BAND = 0.040;           // beyond the blade, how far out still catches the edge
  const V_STROKE = 17.0, V_LOFT = 25.6;   // bat speed at the sweet spot, m/s
  const MU_BAT = 0.35, SPIN_OFF = 0.45;    // grip of the face; how much of the slide ends up as spin
  const W_AI = 0.065;

  // az: where a well-timed shot goes, in degrees (0 = straight back past the
  // bowler, +90 = square on the off side, -90 = square leg).
  // face: for deflections the angle of the bat face; the ball's pace does the work.
  // zone: lateral reach from the batsman's bat line; yz: comfortable contact height.
  const SHOTS = {
    front: {
      U:  { name: 'Straight drive', style: 'drive', az: 0,    zone: [-0.20, 0.40], yz: [0.06, 1.00], pow: 1.00, arc: 'v', loft: 31 },
      UO: { name: 'Cover drive', style: 'drive',    az: 42,   zone: [0.08, 0.80],  yz: [0.06, 0.95], pow: 1.00, arc: 'v', loft: 30 },
      O:  { name: 'Square drive', style: 'square',   az: 82,   zone: [0.35, 1.05],  yz: [0.15, 1.15], pow: 0.94, arc: 'h', loft: 26 },
      DO: { name: 'Late cut', style: 'late',       face: 74, zone: [0.15, 0.90],  yz: [0.12, 1.20], pow: 0.26, arc: 'v', deflect: true },
      UL: { name: 'On drive', style: 'drive',       az: -40,  zone: [-0.38, 0.20], yz: [0.06, 1.00], pow: 0.96, arc: 'v', loft: 31 },
      L:  { name: 'Flick', style: 'flick',          az: -80,  zone: [-0.60, 0.10], yz: [0.06, 1.05], pow: 0.90, arc: 'h', loft: 28 },
      DL: { name: 'Leg glance', style: 'glance',     face: -74, zone: [-0.65, 0.02], yz: [0.08, 1.20], pow: 0.24, arc: 'v', deflect: true },
    },
    back: {
      U:  { name: 'Back-foot punch', style: 'punch', az: 0,   zone: [-0.15, 0.40], yz: [0.42, 1.40], pow: 0.86, arc: 'v', loft: 30 },
      UO: { name: 'Back-foot drive', style: 'punch', az: 45,  zone: [0.08, 0.80],  yz: [0.42, 1.40], pow: 0.90, arc: 'v', loft: 29 },
      O:  { name: 'Square cut', style: 'cut',      az: 88,  zone: [0.28, 1.15],  yz: [0.42, 1.65], pow: 1.04, arc: 'h', loft: 25 },
      DO: { name: 'Upper cut', style: 'upper',       face: 72, zone: [0.20, 1.00], yz: [0.60, 1.95], pow: 0.30, arc: 'h', deflect: true },
      UL: { name: 'Pull', style: 'pull',            az: -55, zone: [-0.45, 0.50], yz: [0.56, 1.78], pow: 0.98, arc: 'h', loft: 28, risk: 0.2 },
      L:  { name: 'Hook', style: 'hook',            az: -88, zone: [-0.55, 0.45], yz: [0.60, 2.02], pow: 0.98, arc: 'h', loft: 28, risk: 0.25 },
      DL: { name: 'Fine glance', style: 'glance',     face: -72, zone: [-0.65, 0.10], yz: [0.60, 1.90], pow: 0.26, arc: 'v', deflect: true },
    },
  };

  // Pressing to leg does not always mean the wrists: a ball sitting up, or outside off, is dragged across the line with
  // a cross bat. More reach than the flick, more risk, and it goes where the arrow says.
  const HEAVE = {
    L:  { name: 'Front-foot pull', loftName: 'Slog over square leg', style: 'slog', az: -76, zone: [-0.42, 0.55], yz: [0.42, 1.25], pow: 0.94, arc: 'h', loft: 29, risk: 0.35 },
    UL: { name: 'Front-foot pull', loftName: 'Slog over midwicket',  style: 'slog', az: -50, zone: [-0.40, 0.55], yz: [0.42, 1.25], pow: 0.96, arc: 'h', loft: 30, risk: 0.35 },
  };
  function heaves(key, type, dx, y) {
    const h = HEAVE[key];
    if (!h || type === 'defend' || type === 'push') return null;
    const flick = SHOTS.front[key];
    if (type === 'loft') return y > 0.26 && dx > -0.32 ? Object.assign({}, h, { yz: [0.16, 1.25], risk: 0.25 }) : null;
    return y > 0.60 || dx > flick.zone[1] + 0.10 ? (y > 0.34 ? Object.assign({}, h, { yz: [0.34, 1.25] }) : null) : null;
  }

  // Down on one knee: met low and early, in front of the batsman. Mostly for the spinners.
  const Z_SWEEP = 7.75;
  let ADV = 0;                        // how far down the pitch the striker has come to meet this ball (metres)
  const SWEEPS = {
    L:  { name: 'Sweep', style: 'sweep',          az: -86, zone: [-0.55, 0.45], yz: [0.0, 0.72], pow: 0.86, arc: 'h', loft: 12, sweep: 1 },
    UL: { name: 'Slog sweep', style: 'slogsweep',     az: -58, zone: [-0.45, 0.50], yz: [0.0, 0.70], pow: 0.98, arc: 'h', loft: 30, sweep: 1, big: 1, risk: 0.5 },
    U:  { name: 'Slog sweep', style: 'slogsweep',     az: -46, zone: [-0.40, 0.50], yz: [0.0, 0.70], pow: 0.96, arc: 'h', loft: 30, sweep: 1, big: 1, risk: 0.5 },
    DL: { name: 'Paddle sweep', style: 'paddle',   face: -64, el: -28, zone: [-0.60, 0.35], yz: [0.0, 0.70], pow: 0.30, arc: 'h', deflect: true, sweep: 1 },
    O:  { name: 'Reverse sweep', style: 'reverse',  az: 92,  zone: [-0.20, 0.60], yz: [0.0, 0.72], pow: 0.82, arc: 'h', loft: 12, sweep: 1, reverse: 1, risk: 0.5 },
    UO: { name: 'Reverse sweep', style: 'reverse',  az: 70,  zone: [-0.20, 0.60], yz: [0.0, 0.72], pow: 0.82, arc: 'h', loft: 14, sweep: 1, reverse: 1, risk: 0.5 },
    DO: { name: 'Reverse paddle', style: 'reverse', face: 64, el: -28, zone: [-0.15, 0.55], yz: [0.0, 0.70], pow: 0.30, arc: 'h', deflect: true, sweep: 1, reverse: 1, risk: 0.4 },
    D:  { name: 'Scoop', style: 'scoop',          face: 0, el: 75, poseAz: 180, zone: [-0.30, 0.35], yz: [0.15, 1.05], pow: 0.4, arc: 'v', deflect: true, scoop: 1, risk: 0.8 },
  };

  // Where a stroke likes to meet the ball, compared with the usual spot for that foot (metres; minus is further out in
  // front): a pull is hit well in front of the body, a cut under the eyes, a late cut almost off the stumps.
  const OUT = { pull: -0.55, hook: -0.50, slog: -0.10, punch: -0.18, cut: -0.08, upper: 0.02, late: 0.42, defend: 0 };

  function zoneScore(v, a, b, fall) {
    if (v < a) return clamp(1 - (a - v) / fall, 0, 1);
    if (v > b) return clamp(1 - (v - b) / fall, 0, 1);
    return 1;
  }
  function dirAzEl(az, el) {
    const c = Math.cos(el);
    return { x: Math.sin(az) * c, y: Math.sin(el), z: -Math.cos(az) * c };
  }

  // Ball meets a bat face with unit normal n moving at speed V along n.
  // eA is the apparent restitution (ball-bat bounce and the bat's recoil).
  function collide(vin, n, V, eA) {
    const un = -(vin.x * n.x + vin.y * n.y + vin.z * n.z);
    if (un + V <= 0.5) return null;
    const exitN = eA * un + (1 + eA) * V;
    const tx = vin.x + un * n.x, ty = vin.y + un * n.y, tz = vin.z + un * n.z;
    const slip = Math.sqrt(tx * tx + ty * ty + tz * tz);
    let k = 1;
    if (slip > 1e-6) k = 1 - Math.min((2 / 7) * slip, MU_BAT * (exitN + un)) / slip;
    // the face drags at the ball as it slides across it, and that is what spins it: under a lofted one, over the top of
    // one hit on the up, sideways off a cut. (rad/s; the torque of the friction about the ball's middle)
    const g = (1 - k) * 2.5 / PH.R * SPIN_OFF;                       // n x (change of sideways speed), change = -t (1 - k)
    let wx = g * (n.y * tz - n.z * ty), wy = g * (n.z * tx - n.x * tz), wz = g * (n.x * ty - n.y * tx);
    const w = Math.sqrt(wx * wx + wy * wy + wz * wz); if (w > 170) { const c = 170 / w; wx *= c; wy *= c; wz *= c; }
    return { x: n.x * exitN + tx * k, y: n.y * exitN + ty * k, z: n.z * exitN + tz * k, wx, wy, wz };
  }

  // Face angle that sends this particular ball towards the target direction.
  function solveFace(vin, target, V, eA) {
    let n = { x: target.x, y: target.y, z: target.z };
    for (let i = 0; i < 12; i++) {
      const o = collide(vin, n, V, eA);
      if (!o) break;
      const m = Math.sqrt(o.x * o.x + o.y * o.y + o.z * o.z) || 1;
      const nx = n.x + (target.x - o.x / m) * 0.85, ny = n.y + (target.y - o.y / m) * 0.85, nz = n.z + (target.z - o.z / m) * 0.85;
      const l = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1;
      n = { x: nx / l, y: ny / l, z: nz / l };
    }
    return n;
  }

  // Forward or back? Length first: anything he can reach the pitch of he goes forward to; anything short he goes back to, and
  // the cut and the pull he goes looking for. o: { key, type, pref } - the stroke he has in mind, and the foot if he has said.
  function footFor(sF, sB, fb, o) {
    o = o || {};
    if (ADV) return 'front';
    if (!fb || fb.z > Z_FRONT - 0.4) return sF.y > 1.15 ? 'back' : 'front';            // full: a yorker, a low full toss (or one at his chest)
    const L = F.STUMP_Z - fb.z, slow = clamp((33 - Math.hypot(sF.vx, sF.vz) * 1.12) / 9, 0, 1);
    if (o.pref === 'back' && L > 2.4) return 'back';
    if (o.pref === 'front' && sF.y < 1.30) return 'front';
    if (sF.y > 0.98) return 'back';
    if (sB.y < 0.34) return 'front';                                                    // keeping low: no time to go back to it
    const across = o.key === 'O' || o.key === 'DO' ? 6.5 : o.key === 'L' || o.key === 'UL' ? 6.9 : o.key === 'DL' ? 7.4 : o.key ? 7.9 : 7.3;
    return L > across + (o.type === 'defend' ? 0.4 : 0) - 2.0 * slow ? 'back' : 'front';
  }

  // What the batsman has to deal with: foot, contact point, late movement.
  function contactInfo(traj, xs, o) {
    const sF = PH.atZ(traj, Z_FRONT - ADV), sB = PH.atZ(traj, Z_BACK - ADV);
    const foot = footFor(sF, sB, traj.firstBounce, o);
    const c = foot === 'front' ? sF : sB;
    // late movement: how far the ball ends up from where it was heading 0.2 s earlier
    const p1 = PH.atT(traj, Math.max(0, c.t - 0.20));
    const M = Math.abs(c.x - (p1.x + p1.vx * (c.t - p1.t))) / 0.12;
    const fb = traj.firstBounce;
    let yk = 0;                                   // yorker: pitching in the blockhole
    if (fb && fb.z > 7.9 && fb.z < 10.2) yk = clamp(Math.min((fb.z - 7.9) / 0.6, (10.2 - fb.z) / 0.5), 0, 1);
    return { foot, c, dx: c.x - xs, M, yk, speed: Math.sqrt(c.vx * c.vx + c.vy * c.vy + c.vz * c.vz) };
  }

  function edgeOut(vin, sh, d, type, rng) {
    const frac = clamp((Math.abs(d) - BLADE_HALF) / EDGE_BAND, 0, 1);   // 0 thick ... 1 feather
    const hs = Math.sqrt(vin.x * vin.x + vin.z * vin.z);
    const a0 = Math.atan2(vin.x, vin.z);
    let a, keep, vy, kind;
    if (sh.arc === 'v') {
      const side = d > 0 ? 1 : -1;                // outside edge flies to the off side
      const defl = (lerp(34, 5, frac) + rng.gauss() * 2.5) * DEG;
      keep = lerp(0.58, 0.94, frac);
      a = a0 + side * defl;
      vy = vin.y * 0.75 + (side > 0 ? lerp(2.6, 0.4, frac) : -lerp(1.5, 0.2, frac)) + rng.gauss() * 0.7 + (type === 'loft' ? 1.2 : 0);
      kind = side > 0 ? 'Outside edge' : 'Inside edge';
    } else {
      const top = d > 0;
      const sideSign = (sh.az !== undefined ? sh.az : sh.face) >= 0 ? 1 : -1;
      const defl = (lerp(50, 10, frac) + rng.gauss() * 5) * DEG;
      keep = top ? lerp(0.30, 0.78, frac) : lerp(0.45, 0.85, frac);
      a = a0 + sideSign * defl;
      vy = top ? lerp(12.5, 5.5, frac) + rng.gauss() * 1.2 : -lerp(3.5, 1.0, frac);
      kind = top ? 'Top edge' : 'Bottom edge';
    }
    const m = type === 'defend' ? 0.55 : 1;
    return { kind, v: { wx: rng.gauss() * 40, wy: (d > 0 ? -1 : 1) * 60, wz: rng.gauss() * 40, x: Math.sin(a) * hs * keep * m, y: vy * (type === 'defend' ? 0.6 : 1), z: Math.cos(a) * hs * keep * m } };
  }

  // input: { t0: time the shot was committed, dir: 'U','UO','O','DO','D','DL','L','UL' or null, type: 'defend'|'stroke'|'loft' }
  // bat:   { skill, power, xs }        opts: { W: timing window in seconds }
  function planShot(traj, input, bat, opts, rng) {
    const ci = contactInfo(traj, bat.xs, { key: input.dir, type: input.type, pref: input.foot });
    let type = input.type, key = input.dir, auto = false, sw = null;
    if (type === 'sweep') {
      // the sweep family is met further forward, wherever the ball has got to by then
      const cs = PH.atZ(traj, (input.dir === 'D' ? Z_FRONT + 0.25 : Z_SWEEP) - ADV);
      ci.foot = 'front'; ci.c = cs; ci.dx = cs.x - bat.xs; ci.speed = Math.sqrt(cs.vx * cs.vx + cs.vy * cs.vy + cs.vz * cs.vz);
      sw = SWEEPS[key || 'L'] || SWEEPS.L;
      key = key || 'L';
      type = sw.big ? 'loft' : 'stroke';
    }
    const { foot, c, dx, M, yk } = ci;
    if (key === 'D' && !sw) key = dx < 0.1 ? 'DL' : 'DO';
    if (!key) {
      // no direction held: the batsman plays the ball on its merits, into the widest gap he can reach
      auto = true;
      key = foot === 'front' ? (dx > 0.45 ? 'UO' : dx < -0.14 ? 'UL' : 'U') : (dx > 0.3 ? 'O' : dx < -0.1 ? 'L' : 'UL');
      if (opts.field && type !== 'defend') {
        let best = 0;
        for (const k in SHOTS[foot]) {
          const c2 = SHOTS[foot][k];
          if (c2.deflect) continue;
          const sc = zoneScore(dx, c2.zone[0], c2.zone[1], 0.30) * zoneScore(c.y, c2.yz[0], c2.yz[1], 0.25);
          if (sc < 0.85) continue;
          const w = sc * fieldGap(opts.field, c2.az, type === 'loft') + (k === key ? 0.05 : 0);
          if (w > best) { best = w; key = k; }
        }
      }
    }
    let sh = sw || (foot === 'front' && heaves(key, type, dx, c.y)) || SHOTS[foot][key];
    if (foot === 'back' && key === 'L' && !sw && c.y < 1.22) sh = Object.assign({}, sh, { name: 'Pull', style: 'pull' });       // it is only a hook at the shoulder or above
    const res = {
      foot, key, type, arc: sh.arc, deflect: !!sh.deflect, sweep: !!sh.sweep, reverse: !!sh.reverse, scoop: !!sh.scoop,
      shot: type === 'defend' ? (foot === 'front' ? 'Forward defence' : 'Back-foot defence')
        : type === 'loft' && sh.loftName ? sh.loftName : type === 'loft' && !sh.deflect ? 'Lofted ' + sh.name.toLowerCase()
        : sw ? sh.name : type === 'push' && !sh.deflect ? 'Pushed ' + sh.name.toLowerCase() : sh.name,
      az: sh.poseAz !== undefined ? sh.poseAz : sh.az !== undefined ? sh.az : sh.face,
      zc: c.z, tc: c.t, P: { x: c.x, y: c.y, z: c.z }, M, yk, speedIn: ci.speed,
      style: type === 'defend' ? 'defend' : sh.style, t0: input.t0,
    };
    // the foot this ball asked for, whatever he did: for the coach's three boxes in the score bar
    { const fb = traj.firstBounce, L = fb ? F.STUMP_Z - fb.z : 0; res.ideal = sw ? 'front' : footFor(PH.atZ(traj, Z_FRONT - ADV), PH.atZ(traj, Z_BACK - ADV), fb, { key, type }); res.footing = foot === res.ideal ? 2 : foot === 'front' ? (c.y > 1.12 ? 0 : 1) : L < 4.6 ? 0 : 1; }
    const dt = input.t0 + T_SWING - c.t;
    // How the bat meets it (used to draw the stroke): n the way the face points, d how far off the middle the ball is.
    // A miss is a real swing that arrives when it arrives, with daylight between bat and ball.
    const finish = () => {
      if (!res.n) {
        const v0 = { x: c.vx, y: c.vy, z: c.vz };
        if (type === 'defend') res.n = dirAzEl((sh.az !== undefined ? sh.az * 0.3 : sh.face * 0.25) * DEG, -20 * DEG);
        else if (sh.deflect) res.n = dirAzEl(sh.face * DEG, (sh.el !== undefined ? sh.el : type === 'loft' ? 16 : -15) * DEG);
        else res.n = solveFace(v0, dirAzEl(sh.az * DEG, (type === 'loft' ? sh.loft : -3) * DEG), type === 'loft' ? 20 : 13, 0.2);
      }
      if (res.kind === 'miss') { const o = OUT[res.style] || 0; if (o) { const q = PH.atZ(traj, c.z + o); res.P = { x: q.x, y: Math.max(PH.R, q.y), z: c.z + o }; } }
      if (res.kind === 'miss') res.tc = clamp(input.t0 + T_SWING, input.t0 + 0.09, input.t0 + 0.24);
      res.swing = Math.max(0.05, res.tc - input.t0);
      return res;
    };
    const fav = (bat.tech && bat.tech.fav) || {}, own = (type === 'defend' ? 1 : fav[sh.style] || 1) * (type === 'loft' && fav.loft || 1);          // the strokes he grew up on
    const W = opts.W * (1 + (own - 1) * 0.8) * (type === 'defend' ? 1.5 : type === 'push' ? 1.25 : type === 'loft' ? 0.82 : 1) * (1 - 0.35 * yk);
    const tau = dt / W;
    res.dt = dt; res.tau = tau;
    res.label = tau < -1 ? 'Too early' : tau < -0.35 ? 'Early' : tau <= 0.35 ? 'Perfect' : tau <= 1 ? 'Late' : 'Too late';
    if (input.t0 >= c.t || Math.abs(tau) > 1.8) {
      res.kind = 'miss'; res.why = 'timing';
      res.d = (rng.chance(0.55) ? -1 : 1) * (0.11 + rng() * 0.1);
      return finish();
    }
    let sx = zoneScore(dx, sh.zone[0], sh.zone[1], 0.30);
    let sy = zoneScore(c.y, sh.yz[0], sh.yz[1], 0.25);
    if (type === 'defend') { sx = zoneScore(dx, -0.45, 0.60, 0.3); sy = zoneScore(c.y, 0, 1.5, 0.3); }
    const s = sx * sy;
    res.s = s;
    if (s <= 0.02) {
      res.kind = 'miss'; res.why = 'reach';
      res.d = dx > (sh.zone[0] + sh.zone[1]) / 2 ? 0.2 : -0.2;
      return finish();
    }
    // Early means meeting it further out in front, late means it is almost past him: the ball is taken where the swing
    // finds it, not where he would have liked it.
    const zs = c.z + (type === 'defend' ? (foot === 'back' ? -0.15 : 0) : OUT[sh.style] || 0) + clamp(dt * 6.5, foot === 'front' ? -0.42 : -0.38, foot === 'front' ? 0.20 : 0.10), at = PH.atZ(traj, zs);
    const vin = { x: at.vx, y: at.vy, z: at.vz };
    const meet = () => { res.zc = zs; res.tc = at.t; res.P = { x: at.x, y: Math.max(PH.R, at.y), z: zs }; };
    // beaten: misjudged the line altogether. Rare when the timing and the shot are right.
    let pMiss = lerp(0.07, 0.018, bat.skill) * (0.25 + 1.5 * tau * tau + 2 * (1 - s) + 0.8 * Math.min(M, 2) + 1.5 * yk + (type === 'loft' ? 0.9 : 0) + (sh.risk || 0) +
                (sw ? 1.6 * clamp((ci.speed - 24) / 8, 0, 1.5) : 0));           // sweeping the quicks is asking for trouble
    if (type === 'defend') pMiss *= 0.35;
    if (type === 'push') pMiss *= 0.7;
    if (rng.chance(clamp(pMiss, 0, 0.85))) {
      res.kind = 'miss';
      res.d = (rng.chance(dx > 0.1 ? 0.78 : 0.66) ? 1 : -1) * (0.10 + rng() * 0.12);
      res.why = res.d > 0 ? 'beaten outside' : 'beaten inside';
      return finish();
    }
    // where across the blade the ball arrives
    const sigma0 = lerp(0.026, 0.011, bat.skill);
    let sig = sigma0 * (1 + 1.0 * tau * tau + 2.4 * (1 - s) + 0.7 * Math.min(M, 2) + (type === 'loft' ? 0.55 : 0) + 1.3 * yk);
    if (type === 'defend') sig *= 0.5;
    if (type === 'push') sig *= 0.7;                    // soft hands
    const d = rng.gauss() * sig;
    const ad = Math.abs(d);
    res.d = d;
    if (ad >= BLADE_HALF + EDGE_BAND) { res.kind = 'miss'; res.why = d > 0 ? 'beaten outside' : 'beaten inside'; return finish(); }
    if (ad >= BLADE_HALF) {
      const e = edgeOut(vin, sh, d, type, rng);
      res.kind = 'edge'; res.edge = e.kind; res.vOut = e.v; res.quality = 0.1; meet();
      return finish();
    }
    // off the face
    const eta = 1 - 0.4 * (ad / BLADE_HALF) * (ad / BLADE_HALF);
    const ft = 1 / (1 + (type === 'loft' ? 1.6 : 0.9) * tau * tau);     // big hits need the timing to be spot on
    const tcl = clamp(tau, -1.8, 1.8);
    let V, eA = 0.20, n;
    if (type === 'defend') {
      V = 0.9; eA = 0.05;
      n = dirAzEl((sh.az !== undefined ? sh.az * 0.3 : sh.face * 0.25) * DEG, -20 * DEG);
    } else if (sh.deflect) {
      V = (sh.scoop ? 4 : (type === 'loft' ? 7 : 4) * (0.5 + 0.5 * ft)) * (own > 1 ? 1.25 : 1);
      n = dirAzEl(sh.face * DEG, (sh.el !== undefined ? sh.el : type === 'loft' ? 16 : -15) * DEG);
    } else {
      const base = type === 'loft' ? V_LOFT : type === 'push' ? V_STROKE * 0.5 : V_STROKE;
      const windUp = 1 + 0.10 * clamp((30 - ci.speed) / 12, 0, 1);    // more time to swing at a slower ball
      // getting under it: easy off a half-volley or a long hop, hard off a good length
      let under = 1;
      if (type === 'loft') {
        under = foot === 'front' ? 1 - 0.30 * clamp((c.y - 0.42) / 0.4, 0, 1)
          : 1 - 0.2 * clamp((c.y - 1.5) / 0.4, 0, 1) - 0.22 * clamp((0.98 - c.y) / 0.4, 0, 1);
      }
      V = base * windUp * under * sh.pow * bat.power * (0.30 + 0.70 * ft) * (0.55 + 0.45 * s) * eta * (1 - 0.4 * yk) * (auto ? 0.93 : 1) * own;
      n = solveFace(vin, dirAzEl(sh.az * DEG, (type === 'loft' ? sh.loft : type === 'push' ? -6 : -3) * DEG), V, eA);
    }
    // early or late: the bat has swung too far round, or not far enough
    let az = Math.atan2(n.x, -n.z), el = Math.asin(clamp(n.y, -1, 1));
    az += (sh.arc === 'h' ? 24 : 10) * DEG * tcl + rng.gauss() * (3.5 + 3 * Math.abs(tcl)) * DEG;   // nobody places it exactly
    el += (sh.arc === 'h' ? 4 * Math.abs(tcl) : -13 * tcl * Math.abs(tcl)) * DEG;
    n = dirAzEl(az, clamp(el, -40 * DEG, 62 * DEG));
    const out = collide(vin, n, V, eA);
    if (out && type === 'defend') {
      // soft hands and a dead bat: what is left of the pace dies in the wood, and it drops at his feet rather than running on
      const q = out.x * n.x + out.y * n.y + out.z * n.z;
      out.x = n.x * q + (out.x - n.x * q) * 0.32; out.y = n.y * q + (out.y - n.y * q) * 0.32; out.z = Math.min(-0.6, n.z * q + (out.z - n.z * q) * 0.22); out.wx = out.wy = out.wz = 0;
    }
    if (!out) { res.kind = 'miss'; res.why = 'no contact'; return finish(); }
    res.n = n; res.V = V; meet();
    res.kind = 'hit'; res.vOut = out; res.quality = ft * eta * s;
    res.exit = Math.sqrt(out.x * out.x + out.y * out.y + out.z * out.z);
    return finish();
  }

  // How open is the field in this direction? Fewer fielders in the way scores higher.
  function fieldGap(field, az, lofted) {
    let block = 0;
    const k = lofted ? 4 : 1.6;
    for (let i = 0; i < field.length; i++) {
      const f = field[i];
      const fx = f.x, fz = f.z - ZB;
      const d = Math.sqrt(fx * fx + fz * fz);
      let da = Math.abs(Math.atan2(fx, -fz) / DEG - az);
      if (da > 180) da = 360 - da;
      if (lofted) { if (d > 42 && da < 17) block += 1; }
      else if (d > 6 && d < 42 && da < 13) block += 1;
      else if (d >= 42 && da < 11) block += 0.35;
    }
    return 1 / (1 + k * block);
  }

  // Computer batsman: read the ball, pick a shot for the situation, swing with human error.
  function aiPlan(traj, bat, sit, field, rng, opts) {
    const ci = contactInfo(traj, bat.xs);
    const { foot, c, dx, M, yk } = ci;
    const sS = PH.atZ(traj, F.STUMP_Z);
    const hitting = Math.abs(sS.x) < 0.17 && sS.y < 0.80;
    if (dx > 1.0 || dx < -0.75 || c.y > 1.98) return null;                 // out of reach
    let a = sit.aggr;
    if (sit.freeHit) a = Math.max(a, 0.9);
    if (ci.speed < 26 && dx > -0.4 && dx < 0.5 && foot === 'front' && rng.chance(0.05 + 0.12 * a)) {
      const cs = PH.atZ(traj, Z_SWEEP);
      if (cs.y < 0.7) {
        const dir = a > 0.7 ? (rng.chance(0.2) ? 'O' : 'UL') : rng.chance(0.15 * a) ? 'O' : rng.chance(0.2) ? 'DL' : 'L';
        return { type: 'sweep', dir, t0: cs.t - T_SWING + rng.gauss() * lerp(0.05, 0.02, bat.skill) * opts.aiBat };
      }
    }
    if (!hitting && dx > 0.55 && c.y < 1.3 && rng.chance(0.5 * (1 - a) * (1 - a))) return null;   // leave it alone
    if (!hitting && c.y > 1.55 && rng.chance(0.6 * (1 - a))) return null;                          // sway out of the way
    const table = SHOTS[foot];
    const slot = foot === 'front' ? (c.y < 0.55 && yk < 0.3 && M < 0.8) : (c.y > 0.9 && c.y < 1.6);
    let pLoft = clamp(a * a * (slot ? 0.55 : 0.14), 0, 0.92);
    // with wickets to burn and few balls left, nearly everything goes
    pLoft = lerp(pLoft, slot ? 0.9 : 0.5, clamp((a - 0.8) / 0.17, 0, 1));
    let pDef = (hitting || M > 0.9 ? 0.85 : 0.25) * (1 - a) * (1 - a);
    if (yk > 0.5) { pLoft *= 0.3; pDef = Math.max(pDef, 0.35 * (1 - a)); }
    const pPush = 0.08 + 0.25 * (1 - a);                // working it around for ones and twos
    let type = 'stroke';
    const r = rng();
    if (r < pLoft) type = 'loft'; else if (r < pLoft + pDef) type = 'defend'; else if (r < pLoft + pDef + pPush) type = 'push';
    let keys = [], w = [];
    const options = (type) => {
      keys = []; w = [];
      let bestGap = 0;
      for (const k in table) {
        const sh = table[k];
        const s = zoneScore(dx, sh.zone[0], sh.zone[1], 0.30) * zoneScore(c.y, sh.yz[0], sh.yz[1], 0.25);
        if (s < 0.8) continue;
        if (sh.deflect && type === 'loft') continue;
        const az = sh.az !== undefined ? sh.az : (sh.face > 0 ? 150 : -150);
        const gap = fieldGap(field, az, type === 'loft');
        let wt = s * s * s * s * gap;
        if (sh.deflect) wt *= 0.5 + (1 - a) * 0.6;
        if (gap > bestGap) bestGap = gap;
        keys.push(k); w.push(wt);
      }
      return bestGap;
    };
    let bestGap = options(type);
    // going over the top only makes sense where there is no man back
    if (type === 'loft' && bestGap < 0.5 && rng.chance(0.3 + 0.6 * (1 - a))) { type = 'stroke'; options(type); }
    if (!keys.length && !hitting && rng.chance(0.6)) return null;
    const dir = keys.length ? rng.weighted(keys, w) : null;
    let sig = lerp(0.046, 0.016, bat.skill) * opts.aiBat * (1 + 0.3 * Math.min(M, 2) + 0.25 * clamp((ci.speed - 27) / 10, 0, 1) + 0.4 * yk);
    if (type === 'loft') sig *= 1.25;
    if (type === 'defend') sig *= 0.75;
    return { type, dir, foot, t0: c.t - T_SWING + rng.gauss() * sig };
  }

  CK.batting = { HEAVE, footFor, setAdvance(a) { ADV = a || 0; }, advance: () => ADV, T_SWING, ZB, Z_FRONT, Z_BACK, W_AI, SHOTS, planShot, aiPlan, contactInfo, collide, solveFace, dirAzEl, fieldGap };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
