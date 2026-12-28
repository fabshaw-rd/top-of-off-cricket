// Ball physics: gravity, quadratic drag, swing (side force from the seam),
// Magnus force from spin, and impulse-based bounces with Coulomb friction so
// spin and surface decide how the ball comes off the pitch.
//
// The ball has a velocity v (vx, vy, vz: metres a second) and turns with w (wx, wy, wz: radians a second, about an axis through its middle: turning
// about +x it rolls over towards the batsman, about +y to its left, about +z towards the off side). Both are carried 240 times a second, and each time
// the air pushes a turning ball sideways of both: a = C (w x v), however it is going and whatever way it turns. Nothing about drift, dip or carry is
// written down anywhere. A spinner's ball that turns over forwards is pushed down, more and more as it loses pace, and drops shorter than it looked
// like doing; one that turns like a top drifts across; one with back spin on it holds up and carries.
import { clamp, F } from './util.js';

const G = 9.81;
const R = F.BALL_R;
const MASS = 0.156;                 // 5.5 oz
const RHO = 1.2;                    // air density on an ordinary day (b.air: how much more or less of it there is today)
const AREA = Math.PI * R * R;
// Drag falls as the ball gets quicker and the air round it turns turbulent: a hard-hit ball holds its pace and then
// dies in the air, and a quick bowler loses less off the pitch-to-bat journey than a slow one.
const CDK = 0.5 * RHO * AREA / MASS;
const cd = (sp) => (sp < 14 ? 0.50 : sp > 38 ? 0.345 : 0.50 - 0.155 * (sp - 14) / 24);
const kd = (sp) => CDK * cd(sp);                // a_drag = kd(|v|) * |v| * v
const KD = CDK * 0.41;
const KS = 0.5 * RHO * AREA / MASS;             // a_swing = KS * Cs * v^2
const CLS = 0.9, CLMAX = 0.36;                  // lift coefficient ~ CLS * spin ratio, capped
const KM = 0.5 * RHO * AREA * CLS * R / MASS;   // a_magnus = KM * b.air * b.grip * (w x v)
const SPIN_LOSS = 0.001;                        // of its spin the air takes this much in every metre
const H = 1 / 240;                              // fixed physics step
const SPIN_PICKUP = 0.4;

// e: restitution, mu: friction, seam: how much the seam grips, roll: rolling deceleration
// hard: how much of the bounce is lost to a heavier landing; vary: how true it is (spread of the bounce from ball to ball)
// wear: how hard it is on the ball (see ballCondition)
const SURF = {
  green: { key: 'green', name: 'Green top', e: 0.655, mu: 0.27, seam: 1.0, roll: 1.4, hard: 0.010, vary: 0.030, wear: 0.75 },
  flat:  { key: 'flat',  name: 'Flat deck', e: 0.625, mu: 0.30, seam: 0.4, roll: 1.2, hard: 0.010, vary: 0.014, wear: 1 },
  dusty: { key: 'dusty', name: 'Dust bowl', e: 0.555, mu: 0.50, seam: 0.55, roll: 1.7, hard: 0.012, vary: 0.055, wear: 1.5 },
};
const OUTFIELD = { e: 0.47, mu: 0.36, roll: 2.2, hard: 0.014, vary: 0 };

function newBall() {
  return { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, wx: 0, wy: 0, wz: 0,
           swing: 0, seamKick: 0, lift: 0, worn: 0, air: 1, grip: 1, bounces: 0, rolling: false, t: 0, cx: 0, cz: 0 };
}

function onPitch(x, z) { return Math.abs(x) < F.PITCH_HALF_W && Math.abs(z) < F.PITCH_HALF_L; }

// Conventional swing works best around 105-130 km/h and fades for the quickest balls.
function swingFactor(sp) {
  if (sp < 29) return clamp(0.45 + (sp - 18) * 0.05, 0.3, 1);
  if (sp <= 36) return 1;
  return clamp(1 - (sp - 36) * 0.085, 0.4, 1);
}

// ---- the state of the ball. shine: 1 new, 0 gone; scuff: 0 unmarked, 1 rough all over. Both follow from how many overs it has been in use
// and how hard the ground is on it: the lacquer goes first, the leather roughens after it.
const WEAR = { shine: 12, scuff: 24, red: 0.7 };                 // overs on a flat pitch in which about two thirds of either change has happened; a red ball lasts longer than a white one
const NEW = { shine: 1, scuff: 0 };
const ballCondition = (overs, harsh) => ({ shine: Math.exp(-overs * harsh / WEAR.shine), scuff: 1 - Math.exp(-overs * harsh / WEAR.scuff) });
// Conventional swing needs the shine: with none left there is under half of it. Reverse swing is locked until the ball is old enough for it and
// the man quick enough, and then it goes the other way instead: 0.4 of what there can be to begin with, all of it once the ball is badly scuffed.
const CONVENTIONAL = 0.45, REVERSE = { shine: 0.35, scuff: 0.6, speed: 132 / 3.6, most: 1.1 };
const conventional = (shine) => CONVENTIONAL + (1 - CONVENTIONAL) * shine;
function reversal(ball, speed) {
  if (!(ball.shine < REVERSE.shine && ball.scuff > REVERSE.scuff && speed > REVERSE.speed)) return 0;
  return (0.4 + 0.6 * clamp((ball.scuff - REVERSE.scuff) / 0.2, 0, 1)) * Math.min(1, 0.7 + 0.3 * (speed - REVERSE.speed) / 4);
}
// The side force this ball gets out of the seam. cs: what a new one would get in still air (+ away from a right-hander); weather: what the day adds
// to the conventional sort, and what it leaves of the reverse; least: what an upright seam alone is worth to him once it reverses
function swingOf(cs, ball, speed, weather, least) {
  const w = weather || {}, rv = clamp(reversal(ball, speed) * (w.reverse === undefined ? 1 : w.reverse), 0, 1), usual = cs * conventional(ball.shine) * (w.swing || 1);
  return { cs: rv ? -(cs || least || 0) * REVERSE.most * rv : usual, reverse: rv };
}

// How well its skin takes hold of the air as it turns (b.grip): lacquered leather slips round in it, rough leather drags it along, and so does a seam
// that comes round every way at once (scrambled: 0 to 1)
const airGrip = (ball, scrambled) => 0.92 + 0.24 * (ball ? ball.scuff : 0) + 0.10 * (scrambled || 0);

let ax = 0, ay = 0, az = 0;
function accel(b, vx, vy, vz) {
  const sp = Math.sqrt(vx * vx + vy * vy + vz * vz);
  const k0 = kd(sp) * sp * b.air;
  ax = -k0 * vx; ay = -G - k0 * vy; az = -k0 * vz;
  const wm2 = b.wx * b.wx + b.wy * b.wy + b.wz * b.wz;
  if (wm2 > 1 && sp > 1) {
    let k = KM * b.air * b.grip;
    const cl = CLS * R * Math.sqrt(wm2) / sp;
    if (cl > CLMAX) k *= CLMAX / cl;
    ax += k * (b.wy * vz - b.wz * vy);
    ay += k * (b.wz * vx - b.wx * vz);
    az += k * (b.wx * vy - b.wy * vx);
  }
  if (b.swing !== 0 && b.bounces === 0) {
    const hs = Math.sqrt(vx * vx + vz * vz);
    if (hs > 8) {
      const a = KS * b.air * b.swing * swingFactor(sp) * sp * sp;
      ax += a * vz / hs; az -= a * vx / hs;      // sideways, perpendicular to travel
    }
  }
}

// Impact with the ground. Friction acts on the slip velocity of the contact
// point, which is what makes a spinning ball turn and a skidding ball slow.
function bounce(b, env) {
  const pitch = onPitch(b.x, b.z);
  const s = pitch ? env.pitch : env.outfield;
  const vy = b.vy;
  let e = s.e * (1 + 0.04 - s.hard * Math.min(-vy, 22));
  if (pitch && b.bounces === 0 && b.lift) e *= 1 + b.lift;       // this one climbed, or kept low
  const jn = (1 + e) * -vy;                      // normal impulse per unit mass
  const ux = b.vx + R * b.wz, uz = b.vz - R * b.wx;
  const u = Math.sqrt(ux * ux + uz * uz), worn = pitch && b.bounces === 0 ? b.worn : 0;
  if (u > 1e-5) {
    const dv = Math.min((2 / 7) * u, s.mu * jn); // grip, or slide at the friction limit
    let dx = -dv * ux / u; const dz = -dv * uz / u;
    if (worn) dx *= 1 + worn;                                    // a patch that is breaking up (patches.js): it turns that much more
    b.vx += dx; b.vz += dz;
    // the seam and the ball's give absorb part of the torque
    b.wx += SPIN_PICKUP * -dz / (0.4 * R); b.wz += SPIN_PICKUP * dx / (0.4 * R);
  }
  b.vy = -e * vy;
  b.wy *= 0.7;
  if (pitch && b.bounces === 0 && b.seamKick) b.vx += b.seamKick * s.seam;
  b.bounces++;
}

// Advance one step. Returns 1 if the ball bounced during the step.
function stepBall(b, env, dt) {
  b.t += dt;
  if (b.rolling) {
    const sp = Math.sqrt(b.vx * b.vx + b.vz * b.vz);
    if (sp < 0.08) { b.vx = 0; b.vz = 0; return 0; }
    const dec = (onPitch(b.x, b.z) ? env.pitch.roll : env.outfield.roll) + kd(sp) * sp * sp;
    const ns = Math.max(0, sp - dec * dt) / sp;
    b.vx *= ns; b.vz *= ns;
    b.x += b.vx * dt; b.z += b.vz * dt; b.y = R; b.vy = 0;
    return 0;
  }
  accel(b, b.vx, b.vy, b.vz);
  const mx = b.vx + ax * dt * 0.5, my = b.vy + ay * dt * 0.5, mz = b.vz + az * dt * 0.5;
  accel(b, mx, my, mz);
  const py = b.y;
  b.x += mx * dt; b.y += my * dt; b.z += mz * dt;
  b.vx += ax * dt; b.vy += ay * dt; b.vz += az * dt;
  if (b.wx || b.wy || b.wz) { const s = 1 - SPIN_LOSS * dt * Math.sqrt(mx * mx + my * my + mz * mz); b.wx *= s; b.wy *= s; b.wz *= s; }
  if (b.y <= R && b.vy < 0) {
    const f = py > R ? (py - R) / (py - b.y) : 0;  // part of the step before contact
    const back = (1 - f) * dt;
    b.x -= mx * back; b.z -= mz * back; b.y = R;
    b.cx = b.x; b.cz = b.z;                        // contact point
    bounce(b, env);
    if (b.vy < 0.55) { b.vy = 0; b.rolling = true; }
    else { b.x += b.vx * back; b.z += b.vz * back; b.y += b.vy * back; }
    return 1;
  }
  return 0;
}

function snap(b) {
  return { t: b.t, x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, b: b.bounces, r: b.rolling };
}

// Run a copy of the ball forward and record its path.
function simulate(b0, env, o) {
  o = o || {};
  const b = Object.assign({}, b0);
  const maxT = o.maxT || 12, every = o.every || 4;
  const t0 = b.t;
  const out = [snap(b)];
  let n = 0, firstBounce = null;
  while (b.t - t0 < maxT) {
    const ev = stepBall(b, env, H);
    n++;
    if (ev === 1 && !firstBounce) firstBounce = { t: b.t, x: b.cx, z: b.cz };
    if (n % every === 0) out.push(snap(b));
    if (o.stopZ !== undefined && b.z > o.stopZ) break;
    if (o.stopBoundary && !F.inField(b.x, b.z)) { out.push(snap(b)); break; }
    if (b.rolling && b.vx === 0 && b.vz === 0) { out.push(snap(b)); break; }
  }
  return { s: out, firstBounce, end: b };
}

// State of a recorded delivery where it crosses the plane z (z increases along the path).
function atZ(traj, z) {
  const s = traj.s;
  let lo = 0, hi = s.length - 1;
  if (z <= s[0].z) return s[0];
  if (z >= s[hi].z) return s[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].z < z) lo = m; else hi = m; }
  const a = s[lo], c = s[hi];
  const f = (z - a.z) / ((c.z - a.z) || 1e-9);
  return {
    t: a.t + (c.t - a.t) * f, x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f, z,
    vx: a.vx + (c.vx - a.vx) * f, vy: a.vy + (c.vy - a.vy) * f, vz: a.vz + (c.vz - a.vz) * f,
    b: a.b, r: a.r,
  };
}

function atT(traj, t) {
  const s = traj.s;
  let lo = 0, hi = s.length - 1;
  if (t <= s[0].t) return s[0];
  if (t >= s[hi].t) return s[hi];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (s[m].t < t) lo = m; else hi = m; }
  const a = s[lo], c = s[hi];
  const f = (t - a.t) / ((c.t - a.t) || 1e-9);
  return {
    t, x: a.x + (c.x - a.x) * f, y: a.y + (c.y - a.y) * f, z: a.z + (c.z - a.z) * f,
    vx: a.vx + (c.vx - a.vx) * f, vy: a.vy + (c.vy - a.vy) * f, vz: a.vz + (c.vz - a.vz) * f,
    b: a.b, r: a.r,
  };
}

// Find the release velocity that lands the ball on (tx, tz), accounting for
// drag, swing and spin: shoot, measure the miss, correct, repeat.
function solveLaunch(p0, tx, tz, speed, tpl, env) {
  const dx = tx - p0.x, dz = tz - p0.z;
  const dist = Math.hypot(dx, dz);
  const psi0 = Math.atan2(dx, dz);
  const sn = Math.sin(psi0), cs = Math.cos(psi0);
  const along = (x, z) => (x - p0.x) * sn + (z - p0.z) * cs;
  const lateral = (x, z) => (x - p0.x) * cs - (z - p0.z) * sn;
  const T = dist / speed;
  let th = Math.asin(clamp((0.5 * G * T * T - p0.y) / (speed * T), -0.9, 0.9));
  let psi = psi0;
  const b = newBall();
  function land(th, psi) {
    Object.assign(b, tpl);
    b.x = p0.x; b.y = p0.y; b.z = p0.z; b.t = 0; b.bounces = 0; b.rolling = false;
    const ch = Math.cos(th);
    b.vx = speed * ch * Math.sin(psi); b.vy = speed * Math.sin(th); b.vz = speed * ch * Math.cos(psi);
    for (let i = 0; i < 1400; i++) {
      if (stepBall(b, env, H) === 1) return { x: b.cx, z: b.cz };
    }
    return { x: b.x, z: b.z };
  }
  let best = { th, psi, err: 1e9 };
  for (let i = 0; i < 14; i++) {
    const L = land(th, psi);
    const err = Math.hypot(tx - L.x, tz - L.z);
    if (err < best.err) best = { th, psi, err };
    if (err < 0.01) break;
    const d = 0.003;
    const L2 = land(th + d, psi);
    const rL = along(L.x, L.z), dR = (along(L2.x, L2.z) - rL) / d;
    if (Math.abs(dR) > 1e-3) th += clamp((dist - rL) / dR, -0.06, 0.06);
    psi += Math.atan2(-lateral(L.x, L.z), Math.max(1, rL));
  }
  th = best.th; psi = best.psi;
  const ch = Math.cos(th);
  return { vx: speed * ch * Math.sin(psi), vy: speed * Math.sin(th), vz: speed * ch * Math.cos(psi), err: best.err };
}

// Flat throw from p0 that arrives at height ty above (tx, tz).
function solveThrow(p0, tx, ty, tz, speed) {
  const dx = tx - p0.x, dz = tz - p0.z;
  const D = Math.max(0.5, Math.hypot(dx, dz));
  const psi = Math.atan2(dx, dz);
  const dy = ty - p0.y;
  function fly(th) {
    let x = 0, y = p0.y, vx = speed * Math.cos(th), vy = speed * Math.sin(th), t = 0;
    const dt = 1 / 120;
    while (x < D && t < 6) {
      const sp = Math.hypot(vx, vy), k = kd(sp) * sp;
      vx += -k * vx * dt; vy += (-G - k * vy) * dt;
      x += vx * dt; y += vy * dt; t += dt;
    }
    return { y, t };
  }
  const v2 = speed * speed;
  const disc = v2 * v2 - G * (G * D * D + 2 * dy * v2);
  let th, reach = true;
  if (disc < 0) { th = 36 * Math.PI / 180; reach = false; }
  else {
    th = Math.atan((v2 - Math.sqrt(disc)) / (G * D));
    for (let i = 0; i < 6; i++) {
      const a = fly(th), d = 0.004, c = fly(th + d);
      const slope = (c.y - a.y) / d;
      if (Math.abs(slope) < 1e-4) break;
      const step = clamp((ty - a.y) / slope, -0.08, 0.08);
      th += step;
      if (Math.abs(step) < 1e-4) break;
    }
    th = clamp(th, -0.3, 0.72);
  }
  const f = fly(th);
  const ch = Math.cos(th);
  return { vx: speed * ch * Math.sin(psi), vy: speed * Math.sin(th), vz: speed * ch * Math.cos(psi), t: f.t, reach };
}

// Beyond the rope: the ball runs into the boards and comes back off them, or drops among the crowd and stays there.
// Returns 'board', 'crowd' or null.
const BOARD_D = 4.4, BOARD_H = 1.0;
function beyond(b, dt) {
  const f = F.edgeFactor(b.x, b.z), L = Math.hypot(b.x, b.z) || 1, d = L * (1 - 1 / Math.max(f, 1e-6));
  if (d < BOARD_D) return null;
  let nx = b.x / (F.BOUND_A * F.BOUND_A), nz = b.z / (F.BOUND_B * F.BOUND_B); const m = Math.hypot(nx, nz) || 1; nx /= m; nz /= m;
  const out = b.vx * nx + b.vz * nz;
  if (d < BOARD_D + 1.2 && b.y < BOARD_H) {
    if (out <= 0) return null;
    b.vx -= 1.32 * out * nx; b.vz -= 1.32 * out * nz; b.vx *= 0.8; b.vz *= 0.8; b.vy = b.vy * 0.5 + 0.06 * out;
    const back = d - BOARD_D + 0.02; b.x -= nx * back; b.z -= nz * back; b.rolling = false;
    return 'board';
  }
  if (d > 6.6 && b.y < 2.3 + (d - 7.1) * 0.59) { b.vx = b.vy = b.vz = 0; b.wx = b.wy = b.wz = 0; b.lost = true; return 'crowd'; }
  return null;
}

export { kd, beyond, G, R, H, KD, SURF, OUTFIELD, newBall, onPitch, stepBall, simulate, atZ, atT, solveLaunch, solveThrow, swingFactor, WEAR, REVERSE, NEW, ballCondition, conventional, reversal, swingOf, airGrip };
