// One delivery, from the bowler's mark to dead ball: run-up, flight, the shot,
// fielders, running between the wickets, and every way of getting out.
// Runs at a fixed 240 Hz step and knows nothing about rendering.
import * as ACTS from './actions.js';
import * as AI from './ai.js';
import * as BATS from './batsmen.js';
import * as BAT from './batting.js';
import * as BWL from './bowlers.js';
import * as FLD from './fielding.js';
import * as PATCH from './patches.js';
import * as PH from './physics.js';
import { GROUNDS } from './teams.js';
import { clamp, F, makeRng, smooth } from './util.js';

const H = PH.H, R = F.BALL_R, ZB = BAT.ZB;
const GROUND_Z = 8.04;        // a batsman is home once he (and his bat) is past this
const RUN_TO = 8.95;
const REST_NS = -9.4;
const LANE_S = 1.0, LANE_NS = -1.3;
const REL_X = 0.50, REL_Z = -8.75;
const ACT = 0.62;             // length of the bowling action before release
const F_ACCEL = 7.5, F_BRAKE = 12;   // a fielder takes about a second to hit top speed, and leans into his turns and stops
const PULL_UP = 4.6;                      // m/s each second: how a bowler comes to a stop after letting go, in his own time
const RUN_TIME = 3.1;         // what one run really takes from the call, the second and third as much as the first
const GREEN = 0.93, EASE = 0.45;     // the green of the bowling meter runs from here to the line at 1; and how quickly a release short of it gets worse
const LATE = 3, LOOSE = 1.5;         // an effort ball against the computer: how many times over he is late on the time it gains, and how much wider a spinner's extra turn makes his judgement
const M_URGE = 1.07;          // the bowling meter runs this far past its line by the moment the ball actually goes
// how long before the ball arrives a fielder commits his body to it, by what he has to do
const ELBOW = 0.80;                 // how close two men can stand, middle to middle
const LEAD = { high: 0.46, mid: 0.40, low: 0.38, gather: 0.34, stretch: 0.34, dive: 0.44 };
// how far from his feet his hands are as he takes it
const HANDS = { high: 0.16, mid: 0.40, low: 0.44, gather: 0.36, stretch: 0.62, dive: 1.0 };

function mkBat(p, end, side) {                   // (the two of them keep to the other side of the pitch from the bowler)
  return {
    id: p.id, name: p.name, skill: p.skill, power: p.power, hand: p.hand || 1, conf: p.conf === undefined ? 0.25 : p.conf, tech: BATS.of(p),
    start: end, end, from: end, dest: end,
    x: end > 0 ? -0.24 : LANE_NS * side, z: end > 0 ? ZB : REST_NS,
    lane: (end > 0 ? LANE_S : LANE_NS) * side,
    v: 0, vmax: 7.0, turnT: 0, state: 'ground',
    face: end > 0 ? Math.PI / 2 : 0,
    act: end > 0 ? 'stance' : 'backup', actT: 0,
  };
}

// Earliest point on the ball's path this fielder can get to.
// Earliest point on the ball's path this fielder can get to. Fielders prefer
// to get right behind the ball; they only commit to a full-stretch effort for
// a catch, or when it would otherwise get past them.
function intercept(f, S, t0, react, bounces0) {
  const ta = Math.max(0, (f.spd - f.v) / F_ACCEL);     // time still needed to reach full speed
  const full = f.reach + 0.9 * f.dive;
  let stretch = null;
  for (let i = 1; i < S.length; i++) {
    const a = S[i - 1], s = S[i];
    const ex = s.x - a.x, ez = s.z - a.z;
    const l2 = ex * ex + ez * ez;
    let u = l2 > 1e-9 ? ((f.x - a.x) * ex + (f.z - a.z) * ez) / l2 : 1;
    u = u < 0 ? 0 : u > 1 ? 1 : u;                   // closest point on this stretch of the path
    const y = a.y + (s.y - a.y) * u;
    if (y > f.maxH) continue;
    const px = a.x + ex * u, pz = a.z + ez * u;
    const ts = a.t + (s.t - a.t) * u - t0;
    const dx = px - f.x, dz = pz - f.z;
    const d2 = dx * dx + dz * dz;
    const tm = ts - react;                             // time on the move
    const run = tm <= 0 ? 0 : tm < ta ? f.v * tm + 0.5 * F_ACCEL * tm * tm : f.spd * tm - 0.5 * (f.spd - f.v) * ta;
    const air = s.b === bounces0 && !s.r;
    const far = tm <= 0 ? 0.45 : run + full;          // still reacting: only one hit straight at him sticks
    if (!stretch && d2 <= far * far) stretch = { t: ts, x: px, z: pz, y, air };
    if (d2 <= (run + 0.3) * (run + 0.3)) {
      if (stretch && ((stretch.air && !air) || ts - stretch.t > 0.8)) return stretch;
      return { t: ts, x: px, z: pz, y, air };
    }
  }
  return stretch;
}

const UNDER = 13;                                    // inside this he flicks it in underarm
const windup = (dist) => (dist < UNDER ? 0.24 : 0.36);

const UMP = { x: 0, z: -12 }, STUMPS_S = { x: 0, z: F.STUMP_Z }, STUMPS_N = { x: 0, z: -F.STUMP_Z };

class Sim {
  // cfg: { rng: the match's generator (or seed: a number, for a sim on its own), pitch, diff, preDelay, ground: its key }
  // In a match every ball draws from a fork of the match's generator that belongs to that ball alone. So setting the field again
  // does not change its luck, and how long the last one was watched for (or at how many frames a second) does not touch the next.
  constructor(cfg) {
    this.cfg = cfg;
    this.root = cfg.rng || null; this.rng = cfg.rng ? cfg.rng.fork('sim') : makeRng(cfg.seed || 1);
    this.size = cfg.ground ? GROUNDS.find((g) => g.key === cfg.ground) || GROUNDS[0] : null;
    this.env = { pitch: PH.SURF[cfg.pitch] || PH.SURF.flat, outfield: PH.OUTFIELD };
    this.ball = PH.newBall();
    this.events = [];
    this.fielders = []; this.bats = [];
    this.phase = 'none'; this.acc = 0; this.t = 0;
  }

  emit(type, data) { const e = data || {}; e.type = type; e.at = this.t; this.events.push(e); }

  // d: { striker, nonStriker, bowler, names[11], field, freeHit, aggr, death, userBats, userBowls, autoRun,
  //      script: { x: where it passes the stumps, z: where it lands, varIdx, pace, overstep }, for a ball the computer has been told to bowl (the debut's lessons),
  //      order: { v, L, dx, q, nb }, for one it settled on beforehand and bowls like any other (daily.js; see planDelivery in ai.js),
  //      stamina: what the bowler has left this over, 0..1; ball: its state { shine, scuff } (physics.js), a new one if not given; patches: where the ball has been landing (patches.js), end: 1 or -1 }
  newBall(d) {
    this.d = d; if (this.root) this.rng = this.root.fork('ball ' + d.n);
    this.phase = 'pre'; this.tPhase = 0; this.t = 0; this.tPlay = 0; this.acc = 0;
    this.events.length = 0; this.outcome = null;
    this.shot = null; this.shotUsed = false; this.plan = null; this.leave = null; this.hint = null; this.party = null;
    this.runs = 0; this.wicket = null; this.noBall = false; this.wide = false; this.wideCand = false; this.boundary = 0; this.lbw = null; this.hitEnd = null; this.tv = null; this.whipped = {}; this.nerve = this.rng.gauss() * 0.22;
    this.touchedBat = false; this.padHit = false; this.liveCatch = false; this.hitT = -9; this.lastImpulseT = 0;
    this.holder = null; this.thrown = null; this.tDead = 0; this.lastThrower = null; this.traj = null; this.trajT0 = 0;
    this.deadT = 0; this.replanT = 0; this.primary = null;
    // the player in the field: he steers the man going for the ball, and says where the throw goes
    this.userCtl = !!d.userCtl; this.ctrl = null; this.steer = { x: 0, z: 0 }; this.userThrow = 0; this.waitT = 0;
    this.runActive = false; this.runQueued = false; this.aiRunT = 0;
    this.xs = 0; this.marker = null; this.markerShown = false;
    this.adv = 0; this.advT = 0; this.mine();
    this.launch = null; this.dTraj = null; this.spec = null; this.bx = undefined; this.prev = null; this.lent = null;
    const spin = AI.isSpin(d.bowler);
    this.isSpin = spin;
    // Everything here is worked out as if the striker were right-handed. For a left-hander the view draws it all
    // mirrored (mir = -1). armS is the bowler's arm in this frame: -1 bowls from the other side of the stumps.
    this.mir = (d.striker && d.striker.hand) || 1;
    this.armS = (d.bowler.arm || 1) * this.mir;
    // over or around the wicket: the computer goes round when the angle suits him (and sticks to it for the batsman)
    if (d.around === undefined && !d.userBowls) {
      let h = 0; const s = (d.bowler.id || '') + (d.striker ? d.striker.id : '');
      for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
      d.around = this.armS < 0 && (h % 100) / 100 < (spin ? 0.7 : 0.45);
    }
    this.around = !!d.around;
    this.side = this.armS * (this.around ? -1 : 1);
    const act = this.action = BWL.of(d.bowler);                       // his own run-up and action
    this.Trun = act.T; this.Tm = Math.min(act.T, spin ? 1.55 : 2.7);       // how long the run takes, and how much of it the meter spans
    const bt0 = this.btype = d.bowler.type;
    this.Tfollow = Math.min(spin ? 1.0 : 1.35, ACTS.after(bt0));     // how long the bowler's follow-through runs on
    this.aim = { x: spin ? 0.25 : 0.28, z: F.STUMP_Z - (spin ? 4.4 : 6.3) };
    this.varIdx = 0;
    this.meter = { u: 0, locked: false, at: 0, q: 0, overstep: false, auto: false, lo: GREEN, effort: false };       // lo: where the green begins
    this.stamina = d.stamina === undefined ? 1 : d.stamina; this.worn = 0;
    const pm = d.userBowls ? 1 : this.cfg.diff.aiPace;
    const kz = F.STUMP_Z + clamp((d.bowler.pace * pm - 22) * 0.62, 1.15, 11.5);
    this.fielders = FLD.build(d.field, spin, kz, d.names);
    if (d.fieldSkill) for (const f of this.fielders) f.spd *= 1 + (d.fieldSkill - 1) * 0.35;
    this.club = d.userBats && this.cfg.diff.field || 1; if (this.club < 1) for (const f of this.fielders) f.spd *= this.club;                 // an easy level: the men out there against a player are slower, and drop a few more
    const bw = this.bowlerF = this.fielders[0];
    this.keeper = this.fielders[1];
    this.hipRel = ACTS.of(bt0).hip; this.runAt(bw, 0.66 * this.side, BWL.clock(act, act.T), 0); bw.act = 'mark'; bw.u = 0;
    this.recv = { 1: this.keeper, '-1': bw };
    this.bats = [mkBat(d.striker, 1, this.side), mkBat(d.nonStriker, -1, this.side)];
    this.striker = this.bats[0];
    this.pads = this.padPlanes();
    const b = this.ball = PH.newBall();
    b.x = bw.x; b.y = 1.0; b.z = bw.z;
  }

  // where the bowler is, `tc` seconds of his action from letting it go
  runAt(bw, x0, tc, over) {
    const S = this.action, z = BWL.travel(S, Math.min(tc, 0)), o = BWL.bend(S, -z), o2 = BWL.bend(S, -z + 0.1);
    bw.x = x0 + o * this.side; bw.z = this.hipRel + z + (over || 0); bw.face = -Math.atan2(o2 - o, 0.1) * this.side;
  }

  // ---- between steps. The engine moves in steps of 1/240 s and the screen shows whatever moment it likes, so what is drawn
  // is eased between the last two steps; without that a runner advances three steps one frame and five the next, and judders.
  keepLast() {
    const P = this.prev || (this.prev = { f: [], b: [] }), b = this.ball;
    P.phase = this.phase; P.t = this.t; P.tPhase = this.tPhase; P.u = this.meter ? this.meter.u : 0; P.x = b.x; P.y = b.y; P.z = b.z; P.holder = this.holder;
    for (let i = 0; i < this.fielders.length; i++) { const f = this.fielders[i], q = P.f[i] || (P.f[i] = { x: 0, z: 0, a: 0 }); q.x = f.x; q.z = f.z; q.a = f.actT; }
    for (let i = 0; i < this.bats.length; i++) { const f = this.bats[i], q = P.b[i] || (P.b[i] = { x: 0, z: 0, a: 0 }); q.x = f.x; q.z = f.z; q.a = f.actT; }
  }
  lend(part) {                                         // call before drawing, with how far into the next step the picture is (0 to 1); giveBack() after
    const P = this.prev; this.lent = null;
    if (!P || P.phase !== this.phase || this.phase === 'none' || P.f.length < this.fielders.length) return;
    const w = clamp(part === undefined ? this.acc / H : part, 0, 1), L = (a, b) => a + (b - a) * w, K = this.lent = this.lentBuf || (this.lentBuf = { f: [], b: [] }), b = this.ball;
    K.t = this.t; K.tPhase = this.tPhase; K.u = this.meter.u; K.x = b.x; K.y = b.y; K.z = b.z;
    if (this.t >= P.t) this.t = L(P.t, this.t); if (this.tPhase >= P.tPhase) this.tPhase = L(P.tPhase, this.tPhase); this.meter.u = L(P.u, this.meter.u);
    if (P.holder === this.holder && Math.abs(b.x - P.x) + Math.abs(b.z - P.z) < 0.6) { b.x = L(P.x, b.x); b.y = L(P.y, b.y); b.z = L(P.z, b.z); }
    const run = (list, was, kp) => { for (let i = 0; i < list.length; i++) { const f = list[i], q = was[i], k = kp[i] || (kp[i] = { x: 0, z: 0, a: 0 }); k.x = f.x; k.z = f.z; k.a = f.actT; if (Math.abs(f.x - q.x) + Math.abs(f.z - q.z) < 0.3) { f.x = L(q.x, f.x); f.z = L(q.z, f.z); } if (f.actT >= q.a) f.actT = L(q.a, f.actT); } };
    run(this.fielders, P.f, K.f); run(this.bats, P.b, K.b);
  }
  giveBack() {
    const K = this.lent; if (!K) return; this.lent = null; const b = this.ball;
    this.t = K.t; this.tPhase = K.tPhase; this.meter.u = K.u; b.x = K.x; b.y = K.y; b.z = K.z;
    this.fielders.forEach((f, i) => { const k = K.f[i]; f.x = k.x; f.z = k.z; f.actT = k.a; }); this.bats.forEach((f, i) => { const k = K.b[i]; f.x = k.x; f.z = k.z; f.actT = k.a; });
  }

  // Two things are shared by everything in the engine: the size of the ground (F) and how far the striker has come down the
  // pitch (batting.js). They are set to this sim's own before it uses them, so that several matches can run side by side.
  mine() { BAT.setAdvance(this.adv); if (this.size) { F.BOUND_A = this.size.a; F.BOUND_B = this.size.b; } }

  // one step of 1/240 s. False when there is no ball to play
  step() {
    this.mine();
    switch (this.phase) {
      case 'pre': this.tickPre(); return true;
      case 'runup': this.tickRunup(); return true;
      case 'flight': this.tickFlight(); return true;
      case 'play': this.tickPlay(); return true;
      case 'dead': this.tickDead(); return true;
      default: return false;
    }
  }
  // For whoever has no frames of his own to count (the tests, overs that are only simulated): as many steps as fit. The page does
  // its own counting (src/ui/loop.js).
  update(dt) {
    this.acc += Math.min(dt, 0.1);
    while (this.acc >= H) {
      this.acc -= H;
      if (this.acc < H) this.keepLast();
      if (!this.step()) { this.acc = 0; return; }
    }
  }

  // ---------------------------------------------------------------- inputs
  // Down the wicket: the striker comes out of his ground to meet the ball on the full or the half-volley.
  // Miss it and the keeper has the bails off.
  stepOut() {
    if (this.adv || this.shotUsed || this.wicket) return false;
    if (!(this.phase === 'flight' && this.t < 0.22) && !(this.phase === 'runup' && this.meter.u > 0.55)) return false;
    this.adv = 1.2; this.advT = 0; this.mine();
    this.emit('stepout', {});
    return true;
  }
  moveStance(dir, dt) {
    if (this.phase !== 'pre' && this.phase !== 'runup') return;
    this.xs = clamp(this.xs + dir * 0.8 * dt, -0.35, 0.45);
    this.striker.x = this.xs - 0.24;
    this.pads = this.padPlanes();
  }
  aimMove(dx, dz, dt) {
    if (this.phase !== 'pre') return;
    this.aim.x = clamp(this.aim.x + dx * 1.3 * dt, -1.0, 1.3);
    this.aim.z = clamp(this.aim.z + dz * 7 * dt, -3.5, 10.3);
  }
  setVar(i) { if (this.phase === 'pre') { const n = AI.varsFor(this.d.bowler).length; this.varIdx = ((i % n) + n) % n; } }
  bowlStart() { if (this.phase === 'pre' && this.d.userBowls) this.beginRunup(); }
  // Putting everything into this one: asked for at the end of the run or on the way in, for as long as the ball is still in his hand,
  // and paid for as he lets it go. The green shrinks by a quarter, and a release that misses it is that much worse as well.
  canEffort() { return !!this.d.userBowls && (this.phase === 'pre' || this.phase === 'runup') && !this.meter.locked && this.stamina >= AI.EFFORT.cost - 1e-6; }
  setEffort(on) {
    const m = this.meter; if (!this.canEffort()) return m.effort;
    m.effort = !!on; m.lo = on ? 1 - (1 - GREEN) * AI.EFFORT.green : GREEN; return m.effort;
  }
  bowlPress() {
    const m = this.meter;
    if (this.phase !== 'runup' || !this.d.userBowls || m.locked || m.u < 0.3) return;
    m.locked = true; m.at = m.u;
    if (m.u > 1.0) { m.overstep = true; m.q = 0.9; }
    else m.q = m.u >= m.lo ? 1 : clamp(1 - (m.lo - m.u) / (EASE * (m.effort ? AI.EFFORT.green : 1)), 0.3, 0.97);
    this.emit('meter', { q: m.q, overstep: m.overstep, effort: m.effort });
  }
  // lead: seconds since the last simulation step that the key actually went down
  batInput(type, dir, lead, foot) {
    if (this.shotUsed || (this.phase !== 'flight' && this.phase !== 'runup')) return null;
    this.shotUsed = true; this.mine();
    const st = this.striker;
    if (this.phase === 'runup' || !this.dTraj) {
      const res = { kind: 'miss', why: 'timing', label: 'Too early', tau: -9, foot: 'front', key: dir || 'U', type, arc: 'v', az: 0,
                    shot: 'Swing', P: { x: 0.2, y: 0.5, z: BAT.Z_FRONT }, zc: BAT.Z_FRONT, tc: 0, d: 0.15 };
      this.shot = { res, zc: res.zc, done: true, t0: this.t };
    } else {
      const res = BAT.planShot(this.dTraj, { t0: this.t + (lead || 0), dir, type, neutral: !dir && !!this.d.userBats, foot: foot || (this.d.userBats && this.hint ? this.hint.foot : null) }, { skill: st.skill, power: st.power, xs: this.xs, tech: st.tech, conf: st.conf },
                               { W: (this.d.userBats ? this.cfg.diff.W : BAT.W_AI) * (0.84 + 0.3 * st.conf), field: this.fielders, ease: this.d.userBats ? this.cfg.diff.ease : 1, boost: this.d.userBats ? this.cfg.diff.boost : 1, env: this.env }, this.rng);
      this.shot = { res, zc: res.zc, done: this.ball.z >= res.zc, t0: this.t };
    }
    this.pads = this.padPlanes();
    st.act = 'shot'; st.actT = 0;
    this.emit('swing', { res: this.shot.res });
    if (this.shot.done) this.emit('bat', { kind: 'miss', res: this.shot.res });
    return this.shot.res;
  }
  callRun() {
    if (this.phase !== 'play' || this.wicket) return false;
    if (this.runActive) { this.runQueued = true; return true; }
    for (const bt of this.bats) {
      bt.from = bt.end; bt.dest = -bt.end; bt.state = 'run';
      bt.turnT = this.runs > 0 ? 0.22 : bt === this.striker ? 0.14 : 0.05;
      bt.act = 'run'; bt.actT = 0;
    }
    this.runActive = true; this.runQueued = false;
    this.emit('call');
    return true;
  }
  callBack() {
    if (this.phase !== 'play' || !this.runActive) return false;
    this.runQueued = false;
    if (this.bats.some((bt) => bt.state !== 'run')) return false;    // one of them is already home
    for (const bt of this.bats) { bt.dest = bt.from; bt.turnT = 0.25; bt.v = 0; }
    this.emit('back');
    return true;
  }

  // ---------------------------------------------------------------- bowling
  tickPre() {
    this.tPhase += H;
    for (const f of this.fielders) f.actT += H;
    for (const bt of this.bats) bt.actT += H;
    if (!this.d.userBowls && this.tPhase >= (this.cfg.preDelay === undefined ? 1.1 : this.cfg.preDelay)) this.beginRunup();
  }

  beginRunup() {
    if (this.phase !== 'pre') return;
    this.phase = 'runup'; this.tPhase = 0;
    if (!this.d.userBowls) {
      const set = this.d.script, told = this.d.order, pick = set ? { varIdx: set.varIdx || 0, aim: this.lay(set) } : told ? { varIdx: told.v, aim: AI.aimFor(this.d.bowler, told, this.armS, this.side) } : AI.chooseDelivery(this.d.bowler, { death: this.d.death, aggr: this.d.aggr }, this.rng, this.armS, this.side);
      this.varIdx = pick.varIdx; this.aim = pick.aim;
      const m = this.meter;
      m.locked = true;
      m.q = set ? 1 : told ? told.q : AI.release(this.d.bowler, this.rng);
      m.overstep = set ? !!set.overstep : told ? !!told.nb : this.rng.chance(AI.NO_BALL);
      this.prepare();
    }
    const bw = this.bowlerF;
    bw.act = 'run'; bw.actT = 0;
    this.emit('runup');
  }

  // where to land a ball that is to pass the stumps at x, coming from whichever side of them he bowls
  lay(set) { const bx = (this.around ? 0.98 : 0.66) * this.side, from = this.hipRel + this.action.palm[2]; return { x: set.x + (bx - set.x) * (F.STUMP_Z - set.z) / (F.STUMP_Z - from), z: set.z }; }

  // Work out the actual delivery: aim plus human error, then the launch that gets it there.
  prepare() {
    const d = this.d, m = this.meter, diff = this.cfg.diff;
    const spec = this.spec = AI.makeSpec(d.bowler, this.varIdx, this.aim, m.q, this.rng,
                                         d.userBowls ? 1 : d.script ? 0.3 : diff.aiScatter, d.userBowls ? 1 : d.script && d.script.pace || diff.aiPace, this.armS, m.effort);
    if (d.script) { spec.swing *= 0.3; spec.seamKick *= 0.3; }
    if (m.effort) { this.stamina = Math.max(0, this.stamina - AI.EFFORT.cost); spec.effort = true; }
    const cd = d.cond, sw = this.isSpin ? { cs: spec.swing * (cd ? cd.swing : 1), reverse: 0 } : PH.swingOf(spec.swing, d.ball || PH.NEW, spec.speed, cd, 0.1 * d.bowler.swing);
    spec.swing = sw.cs; this.reversing = sw.reverse > 0.3;
    if (cd) { spec.seamKick *= cd.seam; if (this.isSpin) { spec.wx *= cd.turn; spec.wy *= cd.turn; spec.wz *= cd.turn; } }
    const b = PH.newBall();
    b.wx = spec.wx; b.wy = spec.wy; b.wz = spec.wz; b.swing = spec.swing; b.seamKick = spec.seamKick; b.air = cd && cd.air || 1; b.grip = PH.airGrip(d.ball, spec.scr); b.scr = this.isSpin ? 0.22 : spec.scr || 0.05;      // (scr: how far the seam wobbles, for whoever draws it)
    const vr = this.env.pitch.vary * (1 + (cd && cd.turn > 1 ? (cd.turn - 1) * 1.5 : 0)); b.lift = clamp(this.rng.gauss() * vr, -2.6 * vr, 2.6 * vr);      // no pitch is perfectly true
    // from the hand, wherever this action has it (the palm is measured on the figure that is drawn)
    const pm = this.action.palm, bx = (this.around ? 0.98 : 0.66) * this.side;
    const p0 = { x: bx - pm[0] * -this.armS, y: pm[1], z: this.hipRel + pm[2] + (m.overstep ? 0.35 : 0) };
    this.bx = bx;
    const L = PH.solveLaunch(p0, spec.tx, spec.tz, spec.speed, b, this.env);
    b.x = p0.x; b.y = p0.y; b.z = p0.z; b.vx = L.vx; b.vy = L.vy; b.vz = L.vz; b.t = 0; b.bounces = 0; b.rolling = false;
    this.launch = b;
    const fly = () => PH.simulate(b, this.env, { maxT: 3.5, every: 1, stopZ: this.keeper.z + 3 });
    this.dTraj = fly(); let fb = this.dTraj.firstBounce;
    // a spinner on a patch that has been hit before: more turn, and less to trust in the bounce. It comes down in the same place.
    this.landsOn = fb && d.patches ? PATCH.count(d.patches, ...PATCH.ground(fb.x, fb.z, d.end, this.mir)) : 0;
    if (this.isSpin && (this.worn = PATCH.help(this.landsOn))) { b.worn = this.worn; b.lift *= 1 + this.worn; this.dTraj = fly(); fb = this.dTraj.firstBounce; }
    this.marker = fb && fb.z < 10.6 ? { x: fb.x, z: fb.z, full: false } : { x: PH.atZ(this.dTraj, 9.6).x, z: 9.6, full: true };
  }

  tickRunup() {
    this.tPhase += H;
    const left = this.Trun - this.tPhase, u = clamp(1 - left / this.Tm, 0, 9), all = this.tPhase / this.Trun;
    const m = this.meter, bw = this.bowlerF, d = this.d;
    m.u = d.userBowls ? u * M_URGE : u;                 // his finger can still be late: the needle passes the line a moment before the arm comes over
    this.runAt(bw, this.bx === undefined ? (this.around ? 0.98 : 0.66) * this.side : this.bx, BWL.clock(this.action, left), m.overstep ? 0.35 * smooth(u) : 0);
    const ua = (this.tPhase - (this.Trun - ACT)) / ACT;
    if (ua >= 0) { bw.act = 'bowl'; bw.u = Math.min(ua, 1); } else { bw.act = 'run'; bw.u = all; }
    bw.actT += H;
    for (const f of this.fielders) if (f !== bw) f.actT += H;
    for (const bt of this.bats) bt.actT += H;
    if (d.userBats && !this.markerShown && this.marker && u >= this.cfg.diff.markerAt) {
      this.markerShown = true; this.emit('marker', { x: this.marker.x, z: this.marker.z });
    }
    if (d.userBowls) {
      if (!m.locked && u >= 1) { m.locked = true; m.at = m.u; m.q = 0.35; m.auto = true; this.emit('meter', { q: m.q, auto: true, effort: m.effort }); }
      if (u >= 1) { this.prepare(); this.release(); }
    } else if (u >= 1) this.release();
  }

  release() {
    const d = this.d;
    this.ball = Object.assign(PH.newBall(), this.launch);
    this.phase = 'flight'; this.t = 0; this.tPhase = 0;
    const bw = this.bowlerF;
    bw.act = 'follow'; bw.actT = 0; bw.u = 0;
    if (this.meter.overstep) { this.noBall = true; this.emit('noball', { why: 'overstep' }); }
    this.emit('release', { kmh: this.spec.speed * 3.6, name: this.spec.name, effort: !!this.spec.effort });
    if (!this.markerShown) { this.markerShown = true; this.emit('marker', { x: this.marker.x, z: this.marker.z }); }
    if (!d.userBats) {
      const st = this.striker;
      if (this.isSpin && this.rng() < 0.05 * (0.5 + st.conf)) this.stepOut();     // a set batsman uses his feet to the spinners
      this.plan = BAT.aiPlan(this.dTraj, { skill: st.skill, power: st.power, xs: this.xs, conf: st.conf },
                             { aggr: d.aggr, freeHit: d.freeHit || this.noBall, surprise: this.surprise() }, this.fielders, this.rng,
                             { aiBat: this.cfg.diff.aiBat * (1.16 - 0.3 * st.conf) });
      if (!this.plan) { const ci = BAT.contactInfo(this.dTraj, this.xs); this.leave = ci.c.y > 1.45 && Math.abs(ci.dx) < 0.7 ? 'duck' : ci.c.y < 1.5 ? 'leave' : null; }      // what he does instead
    }
    // the keeper reads the line and starts across
    const k = this.keeper;
    const at = PH.atZ(this.dTraj, k.z - 0.4);
    k.tx = clamp(at.x, -3.2, 3.2); k.tz = k.z; k.state = 'chase'; k.react = 0.22; k.icpt = null; k.take = null;
    if (Math.abs(at.x) < 4 && at.z > k.z - 0.6) {              // where he will take it if nobody gets a touch
      const y = clamp(at.y, 0.12, 2.3), far = Math.abs(at.x - k.x) - 5 * Math.max(0, at.t - 0.3) - 0.5;
      const kind = far > 0.35 ? 'dive' : y > 1.55 ? 'high' : y > 0.8 ? 'mid' : 'low';
      this.keepTake = { t0: at.t - LEAD[kind], tm: at.t, x: at.x, y, z: at.z, kind, air: false, need: Math.max(0, far), keep: true,
                        rx: at.x - (kind === 'dive' ? Math.sign(at.x - k.x) * 0.9 : 0.02), rz: at.z + (kind === 'dive' ? 0 : HANDS[kind]), side: at.x > k.x ? 1 : -1 };
    } else this.keepTake = null;
  }

  // What an effort ball does to the man facing it. He has set himself by this bowler's usual pace, so a quicker one is on him before he
  // is ready; and one with more on it dips and turns more than he has allowed for.
  surprise() {
    const s = this.spec; if (!s.effort) return null;
    return AI.effortIs(this.d.bowler, this.varIdx) === 'pace' ? { late: LATE * BAT.contactInfo(this.dTraj, this.xs).c.t * AI.EFFORT.kmh / 3.6 / s.speed, loose: 1.15 } : { late: 0, loose: LOOSE };
  }

  // ---------------------------------------------------------------- flight
  padPlanes() {
    const xs = this.xs, sh = this.shot;
    if (sh && sh.res.foot === 'front') {
      return [{ z: 8.2, xc: clamp(sh.res.P.x - (sh.res.d || 0) - 0.20, xs - 0.40, xs + 0.30), hw: 0.13, top: 0.78 },
              { z: ZB, xc: xs - 0.24, hw: 0.17, top: 1.5 }];
    }
    if (sh) return [{ z: 9.42, xc: clamp(sh.res.P.x - (sh.res.d || 0) - 0.18, xs - 0.35, xs + 0.25), hw: 0.18, top: 1.55 }];
    return [{ z: ZB, xc: xs - 0.24, hw: 0.2, top: 1.6 }];
  }

  tickFlight() {
    const b = this.ball;
    if (this.adv && this.advT < 0.34) { this.advT += H; this.striker.z = ZB - this.adv * Math.min(1, this.advT / 0.34); this.pads = this.padPlanes(); }
    if (this.plan && !this.shotUsed && this.t >= this.plan.t0) this.batInput(this.plan.type, this.plan.dir, 0, this.plan.foot);
    const pz = b.z, px = b.x, py = b.y;
    const ev = PH.stepBall(b, this.env, H);
    this.t += H;
    if (ev === 1) { if (b.bounces === 1 && this.d.patches) PATCH.land(this.d.patches, ...PATCH.ground(b.cx, b.cz, this.d.end, this.mir)); this.emit('bounce', { x: b.cx, z: b.cz, pitch: true, sp: Math.hypot(b.vx, b.vz), worn: b.bounces === 1 ? this.worn : 0 }); }
    this.moveFielders();
    for (const bt of this.bats) bt.actT += H;
    const ns = this.bats[1];                           // the non-striker backs up as the ball is bowled
    if (ns.z < REST_NS + 1.3) ns.z += 2.6 * H;
    const dz = b.z - pz;
    if (dz <= 0) { if (this.t > 4) this.toPlay('through'); return; }
    const cross = (zp) => pz < zp && b.z >= zp;
    const at = (zp) => { const f = (zp - pz) / dz; return { x: px + (b.x - px) * f, y: py + (b.y - py) * f }; };

    const sh = this.shot;
    if (sh && !sh.done && cross(sh.zc)) {
      sh.done = true;
      if (sh.res.kind !== 'miss') {
        const c = at(sh.zc);
        b.x = c.x; b.y = Math.max(R, c.y); b.z = sh.zc;
        this.applyContact(sh.res);
        return;
      }
      this.emit('bat', { kind: 'miss', res: sh.res });
    }
    const pads = this.pads;
    for (let i = 0; i < pads.length; i++) {
      const pl = pads[i];
      if (cross(pl.z)) {
        const c = at(pl.z);
        if (Math.abs(c.x - pl.xc) <= pl.hw + R * 0.4 && c.y <= pl.top) {
          b.x = c.x; b.y = Math.max(R, c.y); b.z = pl.z;
          this.onPad(c.x, c.y, pl.z);
          return;
        }
      }
    }
    if (cross(ZB)) {
      const c = at(ZB);
      if (b.bounces === 0 && c.y > 1.12 && !this.noBall) { this.noBall = true; this.emit('noball', { why: 'height' }); }
      const xr = c.x - this.xs * 0.8;
      if (xr > F.WIDE_OFF || xr < -F.WIDE_LEG || c.y > 2.05) this.wideCand = true;
    }
    if (cross(F.STUMP_Z)) {
      const c = at(F.STUMP_Z);
      if (Math.abs(c.x) <= F.STUMP_HALF_W + R * 0.75 && c.y <= F.STUMP_H + R * 0.5) {
        b.x = c.x; b.y = Math.max(R, c.y); b.z = F.STUMP_Z;
        this.onStumps(c);
        return;
      }
    }
    if (b.z > F.STUMP_Z + 0.25) {
      if (this.wideCand && !this.noBall) { this.wide = true; this.emit('wide'); }
      this.toPlay('through');
    }
  }

  applyContact(res) {
    const b = this.ball;
    b.vx = res.vOut.x; b.vy = res.vOut.y; b.vz = res.vOut.z;
    b.wx = res.vOut.wx || 0; b.wy = res.vOut.wy || 0; b.wz = res.vOut.wz || 0; b.swing = 0; b.seamKick = 0; b.lift = 0; b.worn = 0; b.bounces = 0; b.rolling = false;
    this.keepTake = null; this.keeper.take = null;
    this.touchedBat = true; this.liveCatch = true; this.wideCand = false; this.hitT = this.t;
    const sp = Math.hypot(b.vx, b.vy, b.vz); this.toPlay(res.kind);
    // The contact, for whoever shows it or lets it be heard. quality: 0 (a thick edge, the toe of the bat) to 1 (the very middle);
    // isProjectedSix: left alone it clears the rope on the full; isProjectedFour: it reaches the rope along the ground before any fielder can
    const end = this.traj.end, ic = this.primary && this.primary.icpt, over = !F.inField(end.x, end.z), six = over && !this.traj.firstBounce;
    this.emit('bat', { kind: res.kind, res, sp, quality: clamp(res.quality || 0, 0, 1), isEdge: res.kind === 'edge', exitSpeed: sp, isProjectedSix: six, isProjectedFour: over && !six && !!(ic && ic.gone) });
  }

  onPad(x, y, z) {
    const d = this.d, b = this.ball, r = this.rng;
    this.padHit = true; this.keepTake = null; this.keeper.take = null;
    const fb = this.dTraj.firstBounce;
    const pitchedOutsideLeg = fb && fb.z < z && fb.x < -(F.STUMP_HALF_W + 0.03);
    const inLine = Math.abs(x) <= F.STUMP_HALF_W + 0.03;
    const sS = PH.atZ(this.dTraj, F.STUMP_Z);
    this.emit('pad', { x, y, z });
    // What ball tracking would show. 'call' means too close to overturn whatever the umpire said.
    const R = F.BALL_R, W = F.STUMP_HALF_W;
    const offNoShot = x > 0 && !this.shot;                         // outside off is no defence without a stroke
    const pitch = pitchedOutsideLeg ? 'leg' : fb && fb.z < z && fb.x > W ? 'off' : 'line';
    const impact = Math.abs(x) <= W || offNoShot ? 'in' : Math.abs(x) <= W + R ? 'call' : 'out';
    const dx = Math.abs(sS.x) - W, dy = sS.y - F.STUMP_H;
    const wickets = sS.y <= 0.02 ? 'miss' : dx <= 0 && dy <= 0 ? 'hit' : dx <= R && dy <= R ? 'call' : 'miss';
    const verdict = pitch === 'leg' || impact === 'out' || wickets === 'miss' ? 'notout' : impact === 'call' || wickets === 'call' ? 'call' : 'out';
    const legal = !this.noBall && !d.freeHit;
    const close = legal && pitch !== 'leg' && Math.abs(sS.x) < W + 0.16 && sS.y < F.STUMP_H + 0.2 && Math.abs(x) < W + 0.14;
    // the man in the white coat gets the plain ones right and guesses at the tight ones
    const pOut = !legal ? 0 : verdict === 'out' ? 0.93 : verdict === 'call' ? 0.5 : close ? 0.07 : 0;
    const given = r.chance(pOut);
    this.lbw = { pitch, impact, wickets, verdict, given, close, batId: this.striker.id, batName: this.striker.name, shot: !!this.shot,
                 fb: fb ? { x: fb.x, z: fb.z } : null, imp: { x, y, z }, at: { x: sS.x, y: sS.y } };
    if (close || given) this.emit('appeal', { given });
    const pace = Math.hypot(b.vx, b.vz) / 32;
    b.vx = -1.2 * pace + b.vx * 0.12 + r.gauss() * 1.6; b.vy = 0.8 + r() * 0.8; b.vz = -2.0 * pace + r.gauss() * 1.4;
    b.wx = b.wy = b.wz = 0; b.swing = 0; b.seamKick = 0;
    if (given) {
      this.setWicket('lbw', this.striker, null);
      return;
    }
    this.wideCand = false;
    this.toPlay('pad');
  }

  onStumps(c) {
    const b = this.ball, r = this.rng;
    this.emit('stumps', { end: 1, x: c.x, y: c.y, sp: Math.hypot(b.vx, b.vz) });
    // three pieces of ash take the sting out of it: it goes on past, up and off line
    b.vx = (c.x >= 0 ? 1 : -1) * (0.6 + 2 * Math.abs(c.x) / F.STUMP_HALF_W) + r.gauss() * 1.2; b.vy = 1.6 + r() * 1.6 + c.y; b.vz *= 0.34;
    b.wx = b.wy = b.wz = 0; b.swing = 0; this.keepTake = null; this.keeper.take = null;
    if (!this.noBall && !this.d.freeHit) { this.setWicket('bowled', this.striker, null); return; }
    this.toPlay('stumps');
  }

  toPlay(reason) {
    this.phase = 'play'; this.tPlay = 0; this.lastImpulseT = this.t;
    this.newTrajectory(reason);
  }

  setWicket(how, bat, fielder) {
    this.wicket = { how, id: bat.id, name: bat.name, fielder: fielder ? fielder.name : null,
                    keeper: !!(fielder && fielder.role === 'keeper'), cb: !!(fielder && fielder.role === 'bowler'), end: this.hitAt || 1 };
    this.emit('wicket', { how, id: bat.id, end: bat.dest });
    this.finish();
  }

  // ---------------------------------------------------------------- ball in play
  tickPlay() {
    const b = this.ball;
    this.t += H; this.tPlay += H;
    if (!this.holder) {
      const pz = b.z;
      const ev = PH.stepBall(b, this.env, H);
      if (ev === 1) { this.liveCatch = false; this.emit('bounce', { x: b.cx, z: b.cz, sp: Math.hypot(b.vx, b.vz) }); }
      if (b.rolling) this.liveCatch = false;
      // an edge can still drag on to the stumps
      if (this.touchedBat && this.t - this.hitT < 0.6 && pz < F.STUMP_Z && b.z >= F.STUMP_Z &&
          Math.abs(b.x) <= F.STUMP_HALF_W + R * 0.75 && b.y <= F.STUMP_H + R * 0.5) {
        this.emit('stumps', { end: 1, x: b.x, y: b.y, sp: Math.hypot(b.vx, b.vz) });
        if (!this.noBall && !this.d.freeHit) { this.setWicket('bowled', this.striker, null); return; }
        b.vx *= 0.3; b.vz *= -0.2; this.newTrajectory('deflect');
      }
      if (this.thrown && this.tickThrow()) return;
      if (!F.inField(b.x, b.z)) {
        this.boundary = this.touchedBat && this.liveCatch ? 6 : 4;
        if (!this.hitEnd) this.hitEnd = { x: this.ball.x, z: this.ball.z };
        this.emit('boundary', { runs: this.boundary, x: b.x, z: b.z });
        this.finish();
        return;
      }
      this.replanT -= H;
      if (this.replanT <= 0 && !this.thrown) this.newTrajectory('replan');
    } else this.carry();
    this.moveFielders(); this.apart();
    if (!this.holder) this.fieldBall();
    if (this.phase !== 'play') return;
    this.holderBrain();
    if (this.phase !== 'play') return;
    this.moveBatsmen();
    this.runBrain();
    this.checkDead();
  }

  // the ball goes where the man holding it goes
  carry() { const h = this.holder, b = this.ball; b.x = h.x; b.z = h.z; b.y = 1.05; b.vx = b.vy = b.vz = 0; }

  // The ball is dead but the world is not: it runs on into the boards or the crowd, stumps settle, people pull up.
  tickDead() {
    this.t += H; this.tDead += H;
    if (this.tDead > 9) return;
    const b = this.ball;
    if (this.holder) this.carry();
    else if (!b.lost) {
      PH.stepBall(b, this.env, H);
      if (!F.inField(b.x, b.z)) { const hit = PH.beyond(b, H); if (hit === 'board') this.emit('board', { sp: Math.hypot(b.vx, b.vz) }); }
      else if (this.boundary && b.rolling) { b.vx *= 0.995; b.vz *= 0.995; }
    }
    if (this.wicket && !this.party && this.tDead > 0.32) this.startParty();
    if (this.party) this.tickParty();
    for (const f of this.fielders) {
      f.actT += H; if (f.stun > 0) f.stun -= H;
      if (f.party) continue;
      if (f.role === 'bowler' && this.t < this.Tfollow && !f.take && f.act === 'follow') { this.followThrough(f); continue; }
      if (f.take && this.t < f.take.tm) { this.rootToTake(f); continue; }
      const k = Math.exp(-(f.state === 'hold' ? 6 : 2.2) * H); f.vx *= k; f.vz *= k; f.v = Math.hypot(f.vx, f.vz);
      f.x += f.vx * H; f.z += f.vz * H;
      if (f.v < 0.5 && f.act === 'run') { f.act = 'idle'; f.actT = 0; }
    }
    for (const bt of this.bats) {
      bt.actT += H;
      if (this.wicket && bt.id === this.wicket.id && this.tDead > 1.7) {                 // the long walk
        if (bt.act !== 'off') { bt.act = 'off'; bt.actT = 0; bt.dive = null; bt.face = -Math.PI / 2 - 0.25 * Math.sign(bt.z || 1); }
        bt.v = Math.min(1.35, bt.v + 1.5 * H); bt.x += Math.sin(bt.face) * bt.v * H; bt.z += Math.cos(bt.face) * bt.v * H; continue;
      }
      if (bt.v > 0) { bt.v = Math.max(0, bt.v - 4.2 * H); bt.z += (bt.state === 'run' ? bt.dest : bt.end) * bt.v * H; if (bt.v < 0.4 && bt.act === 'run') { bt.v = 0; bt.act = 'idle'; bt.actT = 0; } }
    }
  }

  // A wicket: the man who did it goes off on a run and everyone near enough comes to him.
  startParty() {
    const w = this.wicket, bw = this.bowlerF, h = this.holder, how = w.how;
    if (this.t < Math.min(this.Tfollow, 1.0) && how !== 'run out') return;
    let hero = bw; const far = h ? Math.hypot(h.x, h.z) : 0;
    if (how === 'run out') hero = this.lastThrower || h || this.keeper; else if (how === 'stumped' || how === 'caught' && h && h !== this.keeper && far > 14) hero = how === 'stumped' ? this.keeper : h;
    const away = hero.x > 0 ? 1 : -1, deep = Math.hypot(hero.x, hero.z) > 26, d = Math.hypot(hero.x, hero.z) || 1;
    // off to whichever side has nobody standing in it
    let gx = 9; for (const o of this.bats.map((b) => ({ x: b.x, z: b.z })).concat([{ x: 0, z: -12 }])) if (Math.abs(o.z - hero.z) < 5 && Math.abs(o.x - hero.x) < Math.abs(gx)) gx = o.x - hero.x;
    const clear = gx === 9 ? -this.side : gx > 0 ? -1 : 1;
    const P = this.party = { hero, x: deep ? hero.x * (1 - 9 / d) : hero.x + (Math.abs(hero.x) < 4 ? clear * 6.5 : -away * 3), z: deep ? hero.z * (1 - 9 / d) : hero.z + (hero.z < 0 ? 2.5 : -4.0), list: [] };
    const near = this.fielders.filter((f) => f !== hero && !(f.stun > 0.4)).map((f) => ({ f, d: Math.hypot(f.x - P.x, f.z - P.z) })).sort((a, b) => a.d - b.d).slice(0, 7);
    near.forEach((q, i) => P.list.push({ f: q.f, a: Math.atan2(q.f.x - P.x, q.f.z - P.z), w: 0.12 + 0.08 * i + (q.f === bw ? 0.2 : 0) }));
    // spread them round him so nobody stands inside anybody
    P.list.sort((a, b) => a.a - b.a); const gap = 0.78; for (let k = 0; k < 4; k++) for (let i = 0; i < P.list.length; i++) { const A = P.list[i], B = P.list[(i + 1) % P.list.length]; let da = B.a - A.a; if (i === P.list.length - 1) da += 6.283; if (da < gap) { const m = (gap - da) / 2; A.a -= m; B.a += m; } }
    hero.party = true; for (const q of P.list) q.f.party = true;
  }
  tickParty() {
    const P = this.party, g = (f, tx, tz, spd) => {
      const s0 = f.spd; f.spd = spd; const d = this.runTo(f, tx, tz, true); f.spd = s0;
      // round the batsmen, the umpire and the stumps, not through them
      for (const o of [this.bats[0], this.bats[1], UMP, STUMPS_S, STUMPS_N]) { const ox = f.x - o.x, oz = f.z - o.z, q = Math.hypot(ox, oz); if (q < 0.85 && q > 1e-3) { const k = Math.min(0.85 - q, 5 * H) / q; f.x += ox * k - oz * k * 0.6; f.z += oz * k + ox * k * 0.6; } }
      if (f.v > 0.8 && d > 0.25) { f.face = Math.atan2(f.vx, f.vz); if (f.act !== 'run') { f.act = 'run'; f.actT = 0; } return false; }
      return true;
    };
    const h = P.hero; h.hero = 1;
    if (g(h, P.x, P.z, 4.6) && h.act !== 'cele') { h.act = 'cele'; h.actT = 0; h.face = Math.atan2(-h.x, F.STUMP_Z - h.z); }
    for (const q of P.list) { q.w -= H; if (q.w > 0) continue; const f = q.f, R = 0.92;
      if (g(f, h.x + Math.sin(q.a) * R, h.z + Math.cos(q.a) * R, f.spd * 0.9)) { f.face = Math.atan2(h.x - f.x, h.z - f.z); if (f.act !== 'cele') { f.act = 'cele'; f.actT = 0; } } }
  }

  // A throw in flight: direct hits, and giving up on it once it is past everyone.
  tickThrow() {
    const b = this.ball, th = this.thrown;
    const sz = th.end * F.STUMP_Z;
    if (!th.hitChecked && Math.hypot(b.x, b.z - sz) < 0.15 && b.y < F.STUMP_H + 0.03) {
      th.hitChecked = true;
      this.thrown = null;
      b.vx *= 0.35; b.vz *= 0.35; b.vy = Math.abs(b.vy) * 0.3 + 0.8;
      if (this.breakWicket(th.end, th.from, true)) return true;
      this.newTrajectory('deflect');
      return false;
    }
    if (this.t > th.eta + 0.4) { this.thrown = null; this.newTrajectory('overthrow'); }
    return false;
  }

  // Decide who goes for the ball and who covers the stumps.
  newTrajectory(reason) {
    const b = this.ball;
    if (reason === 'replan' && this.fielders.some((f) => f.take)) { this.replanT = 0.4; return; }     // he has committed himself: let him finish
    this.traj = PH.simulate(b, this.env, { maxT: 14, every: 8, stopBoundary: true });
    this.trajT0 = this.t; this.replanT = 0.4;
    for (const f of this.fielders) if (f.take && !(f.take.keep && reason === 'through')) { f.take = null; if (f.act === 'take') { f.act = 'idle'; f.actT = 0; } }
    const S = this.traj.s, t0 = S[0].t;
    const fresh = reason !== 'replan' && reason !== 'drop' && reason !== 'misfield' && reason !== 'overthrow' && reason !== 'deflect';
    let best = null, second = null;
    for (const f of this.fielders) {
      f.icpt = null;
      if (f === this.holder || f.take) { if (f.take) best = f, f.icpt = { t: f.take.tm - this.t, x: f.take.rx, z: f.take.rz, y: f.take.y, air: false, react: 0 }; continue; }
      let react = fresh ? f.react0 + (f.role === 'bowler' ? 0.5 : 0)
        : reason === 'replan' ? Math.max(0, f.react) : Math.max(0.12, f.react);
      if (f.role === 'keeper' && reason === 'through') react = 0.05;
      if (f.stun > react) react = f.stun;              // still picking himself up
      if (fresh) f.react = react;                       // nobody moves before he has seen it off the bat
      const ic = intercept(f, S, t0, react, b.bounces);
      if (!ic) continue;
      ic.react = react; f.icpt = ic; ic.near = Math.hypot(ic.x - f.x, ic.z - f.z);
      // two of them could take it at the same moment (one coming down from a height): it belongs to the nearer man
      if (!best || ic.t < best.icpt.t - 0.05 || (ic.t < best.icpt.t + 0.05 && ic.near < best.icpt.near)) { second = best; best = f; }
      else if (!second || ic.t < second.icpt.t) second = f;
    }
    const kt = this.keeper.take; if (kt && best !== this.keeper && best && best.icpt.t > kt.tm - this.t) best = this.keeper;
    if (!best) {
      const e = S[S.length - 1];
      let bd = 1e9;
      for (const f of this.fielders) {
        if (f === this.holder) continue;
        const dd = Math.hypot(f.x - e.x, f.z - e.z) + f.stun * f.spd;
        if (dd < bd) { bd = dd; best = f; }
      }
      if (!best) return;
      const rc = Math.max(fresh ? best.react0 : Math.max(0, best.react), best.stun);
      const gone = !F.inField(e.x, e.z);
      best.icpt = { t: gone ? 99 : rc + 0.5 + Math.max(0, bd - best.reach) / best.spd, x: e.x, z: e.z, y: 0,
                    air: false, chase: true, gone, react: rc };
    }
    this.primary = best;
    if (this.userCtl && (fresh || !this.ctrl || this.ctrl === this.holder)) this.ctrl = best;
    for (const f of this.fielders) if (f !== this.holder && (f.state === 'chase' || f.state === 'cover')) f.state = 'idle';
    const send = (f) => { if (f.take) return; f.state = 'chase'; f.tx = f.icpt.x; f.tz = f.icpt.z; f.react = Math.max(0, f.icpt.react - f.stun); };
    send(best);
    if (second && second.icpt.t < best.icpt.t + 2.5) send(second);
    for (const E of [1, -1]) {
      let r = E === 1 ? this.keeper : this.bowlerF;
      // he will be at the stumps when he gets it: nobody need come and stand on his toes
      const got = r.take ? { x: r.take.rx, z: r.take.rz } : r === best && !best.icpt.chase ? best.icpt : null;
      if (got && r.stun <= 0 && Math.hypot(got.x, got.z - E * F.STUMP_Z) < 2.2) { this.recv[E] = r; continue; }
      if (r.state === 'chase' || r.state === 'take' || r.stun > 0.3) {
        let bd = 1e9; r = null;
        for (const f of this.fielders) {
          if (f.state === 'chase' || f.state === 'take' || f.stun > 0.3 || f === this.holder || f === this.recv[-E]) continue;
          const dd = Math.hypot(f.x, f.z - E * F.STUMP_Z);
          if (dd < bd) { bd = dd; r = f; }
        }
      }
      if (!r) continue;
      this.recv[E] = r;
      r.state = 'cover'; r.tx = 0.3; r.tz = E * (F.STUMP_Z + 0.85);
      if (fresh) r.react = Math.max(r.react, 0.3);
    }
  }

  followThrough(f) {
    const z = this.hipRel + ACTS.travel(this.btype, this.t) + (this.meter.overstep ? 0.35 : 0), sp = Math.max(0, (z - f.z) / H);
    f.z = z; f.x += (0.10 * Math.min(sp, 6) * H + BWL.drift(this.action, this.t) - BWL.drift(this.action, this.t - H)) * this.side * -1; f.face = 0; f.v = Math.min(sp, 9); f.vx = 0; f.vz = Math.min(sp, 7);
    f.act = 'follow'; f.u = Math.min(1, this.t / 0.45);
  }

  // Steer a man towards (tx, tz): he builds up speed, carries it through his turns and has to pull up to stop.
  // A bowler's run does not end where his action does. He has five or six metres a second to lose, and takes four or five strides over it,
  // drawing off the pitch as he goes (they are not allowed to run down the middle of it).
  pullUp(f) {
    const v = Math.max(0, f.v - PULL_UP * H), a = Math.atan2(f.vx, f.vz), to = -0.38 * this.side, d = Math.atan2(Math.sin(to - a), Math.cos(to - a)), b = a + Math.max(-1.1 * H, Math.min(1.1 * H, d));
    f.vx = v * Math.sin(b); f.vz = v * Math.cos(b); f.v = v; f.x += f.vx * H; f.z += f.vz * H; f.face = b;
    if (f.act !== 'run') { f.act = 'run'; f.actT = 0; } if (v < 0.5) { f.act = 'idle'; f.actT = 0; }
  }
  runTo(f, tx, tz, stop) {
    const dx = tx - f.x, dz = tz - f.z, d = Math.hypot(dx, dz);
    const want = d < 0.04 ? 0 : stop ? Math.min(f.spd, Math.sqrt(2 * 7.5 * d) + 0.15) : f.spd;
    const ux = d > 1e-6 ? dx / d * want : 0, uz = d > 1e-6 ? dz / d * want : 0;
    const ex = ux - f.vx, ez = uz - f.vz, e = Math.hypot(ex, ez);
    if (e > 1e-9) { const k = Math.min(1, (ux * f.vx + uz * f.vz < 0 || want < f.v ? (f.role === 'bowler' && this.t < this.Tfollow + 1.2 ? PULL_UP * 1.35 : F_BRAKE) : F_ACCEL) * H / e); f.vx += ex * k; f.vz += ez * k; }
    f.v = Math.hypot(f.vx, f.vz);
    f.x += f.vx * H; f.z += f.vz * H;
    return d;
  }

  moveFielders() {
    const flight = this.phase === 'flight', b = this.ball;
    for (const f of this.fielders) {
      f.actT += H;
      const reacting = f.react > 0;
      if (reacting) f.react -= H;                      // everyone's reaction clock runs, chasing or not
      if (f.take) { this.rootToTake(f); continue; }
      if (f.stun > 0 || f === this.holder) {           // on the floor, or gathering it: whatever pace he had runs out
        if (f.stun > 0) f.stun -= H;
        const k = Math.exp(-(f === this.holder ? 5 : 7) * H); f.vx *= k; f.vz *= k; f.v = Math.hypot(f.vx, f.vz);
        f.x += f.vx * H; f.z += f.vz * H;
        continue;
      }
      if (flight && f === this.keeper && this.keepTake && this.t >= this.keepTake.t0) {
        f.take = this.keepTake; f.take.fx = f.x; f.take.fz = f.z; f.state = 'take'; f.act = 'take'; f.actT = 0; this.keepTake = null; continue;
      }
      if (f.role === 'bowler' && this.t < this.Tfollow && (flight || reacting || this.t < 0.4 || (f.state !== 'chase' && f.state !== 'cover'))) { this.followThrough(f); continue; }
      if (f.state !== 'chase' && f.state !== 'cover') {
        if (f.role === 'bowler' && this.t < this.Tfollow + 2 && f.v > 0.5 && (f.act === 'follow' || f.act === 'run')) { this.pullUp(f); continue; }
        if (f.v > 0.05) this.runTo(f, f.x, f.z, true); else f.v = f.vx = f.vz = 0;
        if ((f.act === 'run' || f.act === 'thrown' || f.act === 'follow') && f.v < 0.6 && f.actT > 0.5) { f.act = 'idle'; f.actT = 0; }
        continue;
      }
      if (f === this.ctrl && this.phase === 'play' && !this.holder && (this.steer.x || this.steer.z)) {
        // the player is running him
        const sx = this.steer.x, sz = this.steer.z, m = Math.hypot(sx, sz);
        if (f.react > 0) f.react = 0;
        this.runTo(f, f.x + sx / m * 5, f.z + sz / m * 5, false);
        f.face = Math.atan2(f.vx, f.vz); f.state = 'chase';
        if (f.act !== 'run') { f.act = 'run'; f.actT = 0; }
        continue;
      }
      if (reacting) { if (f.role === 'bowler' && f.v > 0.5 && this.t < this.Tfollow + 2) this.pullUp(f); continue; }                 // (making up his mind does not stop his legs)
      let tx = f.tx, tz = f.tz, stop = true;
      if (f.state === 'chase' && this.phase === 'play') {
        const ic = f.icpt, sp = Math.hypot(b.vx, b.vz);
        if (ic && ic.chase) { if (sp < 6) { tx = b.x; tz = b.z; } else stop = false; }        // a lost cause, or a loose ball
      }
      const d = this.runTo(f, tx, tz, stop);
      // small adjustments are made facing the ball; for anything longer he turns and runs
      const bx = b.x - f.x, bz = b.z - f.z;
      if (d < 1.6 && f.v < 3.2) f.face = Math.atan2(bx, bz); else if (f.v > 0.4) f.face = Math.atan2(f.vx, f.vz);
      if (f.v > 0.35) { if (f.act !== 'run') { f.act = 'run'; f.actT = 0; } }
      else if (f.act === 'run' && d < 0.3) { f.act = 'idle'; f.actT = 0; }
    }
  }

  // Two men cannot stand in one place. Whoever has less business there steps aside; the man on the ball never does.
  apart() {
    const L = this.fielders, n = L.length, rank = (f) => (f.take || f === this.holder || f.stun > 0 ? 4 : f === this.primary || f === this.ctrl ? 3 : f.role === 'bowler' && f.act === 'follow' ? 3 : f.state === 'chase' ? 2 : f.state === 'cover' ? 1 : 0);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const a = L[i], b = L[j]; let dx = b.x - a.x, dz = b.z - a.z; if (dx > ELBOW || dx < -ELBOW || dz > ELBOW || dz < -ELBOW) continue;
      let d = Math.hypot(dx, dz); if (d >= ELBOW) continue; if (d < 0.02) { dx = 0.02; dz = 0; d = 0.02; }
      const ra = rank(a), rb = rank(b); if (ra === 4 && rb === 4) continue; const m = Math.min(ELBOW - d, 4.5 * H * Math.min(1, (ELBOW - d) / 0.12)), ka = ra > rb ? 0 : ra < rb ? 1 : 0.5;
      a.x -= dx / d * m * ka; a.z -= dz / d * m * ka; b.x += dx / d * m * (1 - ka); b.z += dz / d * m * (1 - ka);
    }
  }
  // Once he has committed, his feet are timed to put his hands on the ball as it arrives.
  rootToTake(f) {
    const k = f.take, left = k.tm - this.t;
    if (left > H) {
      const vx = (k.rx - f.x) / left, vz = (k.rz - f.z) / left, sp = Math.hypot(vx, vz), top = k.kind === 'dive' ? 9.5 : f.spd * 1.12, c = sp > top ? top / sp : 1;
      const e = Math.min(1, 26 * H);                       // ease into it from the pace he had
      f.vx += (vx * c - f.vx) * e; f.vz += (vz * c - f.vz) * e;
    }
    f.x += f.vx * H; f.z += f.vz * H; f.v = Math.hypot(f.vx, f.vz);
    f.face = Math.atan2(k.x - k.rx, k.z - k.rz);
  }

  // Look ahead along the ball's path for the best place this man can get his hands to it in the next half second.
  planTake(f) {
    const T = this.traj; if (!T) return null;
    const S = T.s, tn = this.t - this.trajT0 + S[0].t, thrown = !!this.thrown, live = this.liveCatch, b0 = this.ball.bounces;
    let i = 1; while (i < S.length && S[i].t <= tn) i++;
    if (i >= S.length) {                               // it has stopped: it will still be there when he arrives
      const e = S[S.length - 1], d = Math.hypot(e.x - f.x, e.z - f.z);
      if (d > 1.7 || Math.hypot(e.x - this.ball.x, e.z - this.ball.z) > 0.3) return null;
      return { t: this.t + 0.32, tr: 0.32, x: this.ball.x, y: this.ball.y, z: this.ball.z, need: -0.1, air: false, vx: 0, vz: 0, sp: 0, d };
    }
    const reach = 0.5, most = (f.reach + 0.9 * f.dive - 0.5) * (thrown ? 0.7 : 1);
    let best = null, bc = 1e9;
    const late = f.react > 0 ? f.react : 0;
    for (; i < S.length && S[i - 1].t - tn < 0.52; i++) {
      const a = S[i - 1], c = S[i];
      for (let u = 0.25; u <= 1; u += 0.25) {
        const t = a.t + (c.t - a.t) * u, tr = t - tn;
        if (tr < 0.02) continue;
        const x = a.x + (c.x - a.x) * u, y = a.y + (c.y - a.y) * u, z = a.z + (c.z - a.z) * u;
        if (y > f.maxH - 0.1 || !F.inField(x, z)) continue;
        const air = live && c.b === b0 && !c.r;
        if (!air && y > 1.75) continue;
        const dx = x - f.x, dz = z - f.z, d = Math.hypot(dx, dz) || 1e-6, go = Math.max(0, tr - late);
        const along = Math.max(0, (f.vx * dx + f.vz * dz) / d), run = Math.min(f.spd * go, along * go + 0.5 * F_ACCEL * go * go);
        const need = d - run - reach;
        if (need > (go > 0 ? Math.min(most, 0.30 + 5.0 * go) : -0.02)) continue;   // not seen it yet: only one hit straight at him sticks; and it takes time to throw himself at one
        const sp = Math.hypot(c.vx, c.vz);
        if (need > 0.30 && !air && sp < 7 && !thrown) continue;                    // nobody dives for one that is stopping
        let cost = Math.max(0, need) * 9 + tr * 0.9;
        cost += air ? 0.30 * Math.abs(y - 1.35) : thrown ? 0.5 * Math.abs(y - 0.95) : 1.1 * Math.max(0, y - 0.35);
        if (cost < bc) { bc = cost; best = { t: this.t + tr, tr, x, y, z, need, air, vx: c.vx, vz: c.vz, sp, d }; }
      }
    }
    return best;
  }

  // "Mine!" Another man is already going for it, just there; or it is a full stretch for this one and coming straight to the next.
  leaveIt(f, p) {
    for (const g of this.fielders) {
      if (g === f || g.stun > 0) continue; const near = Math.hypot(g.x - f.x, g.z - f.z);
      if (g.take) { if (Math.hypot(g.take.x - p.x, g.take.z - p.z) < 1.5 && Math.abs(g.take.tm - p.t) < 0.35) return true; continue; }
      if (p.need < 0.32 || near > 3.6 || g.react > 0.05) continue;
      const q = this.planTake(g); if (q && q.need < p.need - 0.3 && q.need < 0.3 && q.t < p.t + 0.30) return true;
    }
    return false;
  }

  // Everyone near the ball: commit to a take when the time comes, and see it through when the ball gets there.
  fieldBall() {
    for (const f of this.fielders) {
      const k = f.take;
      if (k) {
        if (this.t >= k.tm - H * 0.5) { this.resolveTake(f, k); if (this.holder || this.phase !== 'play') return; }
        continue;
      }
      if (f.stun > 0) continue;
      if (this.thrown ? f !== this.thrown.to : f.state !== 'chase' && f.state !== 'cover' && Math.hypot(this.ball.x - f.x, this.ball.z - f.z) > 6) continue;
      { const B = this.ball; if (Math.hypot(B.x - f.x, B.z - f.z) > 0.54 * (Math.hypot(B.vx, B.vz) + f.spd) + 1.8) continue; }      // nowhere near it yet
      if ((f.wait = ((f.wait || 0) + 1) % 3)) continue;             // he looks eighty times a second
      const p = this.planTake(f);
      if (!p) continue;
      const kind = p.need > 0.32 ? 'dive' : p.need > 0.02 ? 'stretch' : p.y > 1.55 ? 'high' : p.y > 0.80 ? 'mid' : p.air || this.thrown ? 'low' : 'gather';
      if (p.tr > LEAD[kind]) continue;
      if (!this.thrown && this.leaveIt(f, p)) continue;
      // where his feet go: behind the ball's line when there is time, beside it when there is not
      const sp = p.sp || 1, back = p.need > 0 || p.sp < 1.5 ? 0 : clamp(p.tr * 2.5, 0.2, 0.8);
      let ex = (f.x - p.x) / (p.d || 1) * (1 - back) + p.vx / sp * back, ez = (f.z - p.z) / (p.d || 1) * (1 - back) + p.vz / sp * back;
      const m = Math.hypot(ex, ez);
      if (m < 0.15) { if (p.sp > 0.5) { ex = p.vx / sp; ez = p.vz / sp; } else { ex = -Math.sin(f.face); ez = -Math.cos(f.face); } } else { ex /= m; ez /= m; }
      const off = HANDS[kind];
      const cr = (p.x - f.x) * Math.cos(f.face) - (p.z - f.z) * Math.sin(f.face);
      f.take = { t0: this.t, tm: p.t, x: p.x, y: p.y, z: p.z, kind, air: p.air, need: Math.max(0, p.need), rx: p.x + ex * off, rz: p.z + ez * off,
                 fx: f.x, fz: f.z, side: cr >= 0 ? 1 : -1, sp: p.sp };
      f.state = 'take'; f.act = 'take'; f.actT = 0;
    }
  }

  resolveTake(f, k) {
    const b = this.ball, sp = Math.hypot(b.vx, b.vy, b.vz);
    f.take = null; f.done = k;                                          // `done`: the view plays the rest of the move from it
    const off = Math.hypot(b.x - k.x, b.z - k.z);
    if (off > 0.9) { f.state = 'idle'; f.act = 'idle'; f.actT = 0; this.replanT = 0; return; }       // it has gone somewhere else
    const dh = k.kind === 'dive' ? clamp(0.98 + k.need * 0.75, 1, 1.72) : k.kind === 'stretch' ? 0.72 : 0.35;
    if (this.liveCatch) this.attemptCatch(f, dh, sp, k); else this.attemptStop(f, dh, sp, k);
  }

  attemptCatch(f, dh, sp, k) {
    const b = this.ball, r = this.rng;
    const dive = k.kind === 'dive', seen = this.t - this.lastImpulseT;
    const p = FLD.catchChance({ need: k.need, dive, speed: sp, seen, close: f.react0 < 0.2, keeper: f.role === 'keeper', rating: (this.d.fieldSkill || 1) - 0.8 * (1 - this.club), level: this.cfg.diff.catching });
    f.catchY = b.y; f.diveDir = Math.atan2(k.x - k.rx, k.z - k.rz);
    if (r.chance(p)) {
      if (this.noBall || this.d.freeHit) { this.hold(f, dh, sp, true, k); return; }
      this.holder = f; f.state = 'hold'; this.liveCatch = false; f.act = k.kind === 'dive' ? 'dive' : 'catch'; f.actT = 0;
      this.emit('catch', { f: f.i, name: f.name, hard: p < 0.7, p, dive, sp, seen });
      this.setWicket('caught', this.striker, f);
    } else {
      this.emit('drop', { f: f.i, name: f.name, p, dive, sp, seen });
      // it bursts through the hands: most of the pace gone, up and on
      const g = sp > 1 ? 0.16 : 0;
      b.vx = b.vx * g + r.gauss() * 1.2; b.vz = b.vz * g + r.gauss() * 1.2; b.vy = 1.2 + r() * 1.7; b.wx = b.wy = b.wz = 0;
      this.liveCatch = false; f.act = k.kind === 'dive' ? 'dive' : 'fumble'; f.actT = 0; f.state = 'idle';
      f.stun = k.kind === 'dive' ? 1.0 : 0.6; this.thrown = null; this.lastImpulseT = this.t;
      this.newTrajectory('drop');
    }
  }

  attemptStop(f, dh, sp, k) {
    const b = this.ball, r = this.rng;
    let p = dh <= f.reach ? 0.994 : 0.86;             // clean pick-up, or a full-length dive
    if (sp > 22) p -= (sp - 22) * 0.008;
    if (this.thrown) p = dh > 0.9 ? 0.9 : 0.992;
    if (f.role === 'keeper' && !this.touchedBat && !this.padHit) p = dh > 1.2 ? 0.93 : 0.998;
    f.diveDir = Math.atan2(k.x - k.rx, k.z - k.rz); f.catchY = b.y;
    p = 1 - (1 - p) * (1 + (1 - (this.d.fieldSkill || 1)) * 4);        // a poorer fielding side lets more through
    if (r.chance(clamp(p, 0.3, 0.999))) { this.hold(f, dh, sp, false, k); return; }
    this.emit('misfield', { f: f.i, name: f.name, role: f.role, thrown: !!this.thrown, dh, sp });
    const a = r.gauss() * 0.4, c = Math.cos(a), s = Math.sin(a);
    const vx = b.vx * c - b.vz * s, vz = b.vx * s + b.vz * c;
    b.vx = vx * 0.55; b.vz = vz * 0.55; b.vy = Math.abs(b.vy) * 0.3 + 0.8; b.rolling = false; b.wx = b.wy = b.wz = 0;
    f.stun = k.kind === 'dive' ? 1.0 : 0.6; f.act = k.kind === 'dive' ? 'dive' : 'fumble'; f.actT = 0; f.state = 'idle'; this.thrown = null; this.lastImpulseT = this.t;
    this.newTrajectory('misfield');
  }

  hold(f, dh, sp, caught, k) {
    const wasThrow = this.thrown, kind = k ? k.kind : 'gather';
    this.holder = f; f.state = 'hold'; this.waitT = 0; f.wind = null; this.keepTake = null;
    if (this.touchedBat && !this.hitEnd && !this.thrown) this.hitEnd = { x: this.ball.x, z: this.ball.z };
    f.act = kind === 'dive' ? 'dive' : kind === 'gather' ? 'pick' : 'catch'; f.actT = 0;
    f.holdT = wasThrow ? 0.12 : kind === 'dive' ? 0.80 : kind === 'gather' ? 0.20 : kind === 'stretch' ? 0.34 : 0.24;   // before he can do anything with it
    f.turnT = wasThrow || f.role === 'keeper' ? 0 : FLD.PICKUP_TURN;      // off the bat he has to look up, turn and set himself before he can throw it
    this.thrown = null; this.liveCatch = false;
    const b = this.ball;
    b.rolling = false; b.vx = b.vy = b.vz = 0; b.wx = b.wy = b.wz = 0;
    this.emit('field', { f: f.i, name: f.name, thrown: !!wasThrow, keeper: f.role === 'keeper' });
    // out of his ground with the ball in the keeper's gloves: stumped (not off a no-ball; a clean take nearly always does it)
    if (f.role === 'keeper' && this.adv && !this.touchedBat && !wasThrow && !this.wicket && !this.noBall && this.striker.z < F.STUMP_Z - 1.22 && this.striker.state !== 'run') {
      if (dh < 1.0 && this.rng() < 0.9) { this.emit('stumps', { end: 1, runout: true, direct: false }); this.setWicket('stumped', this.striker, f); return; }
    }
    for (const g of this.fielders) if (g !== f && (g.state === 'chase' || g.state === 'take')) { g.state = 'idle'; g.take = null; if (g.act === 'take') { g.act = 'run'; g.actT = 0; } }
  }

  batNearest(E) {
    const a = this.bats[0], c = this.bats[1];
    return Math.abs(E * F.CREASE_Z - a.z) <= Math.abs(E * F.CREASE_Z - c.z) ? a : c;
  }
  shortBat(E) { const bt = this.batNearest(E); return E * bt.z >= GROUND_Z ? null : bt; }

  breakWicket(E, f, direct) {
    this.hitAt = E;
    this.emit('stumps', { end: E, runout: true, direct: !!direct });
    const vic = this.shortBat(E);
    // how far from home the nearest man was: a close one goes to the third umpire
    const near = this.batNearest(E), margin = E * near.z - GROUND_Z;
    // (not a man who has already set off again: his bat is behind him, and there is nothing to measure)
    if (Math.abs(margin) < 0.5 && (near.dest === E || near.v === 0 || near.state !== 'run') && (!this.tv || Math.abs(margin) < Math.abs(this.tv.margin))) this.tv = { end: E, margin, out: !!vic, name: near.name, t: this.t, i: this.bats.indexOf(near), z: near.z, act: near.act, state: near.state, v: near.v };
    if (vic) {
      if (this.cfg.debug) this.cfg.debug.push({ runs: this.runs, E, direct: !!direct, t: this.tPlay, short: (GROUND_Z - E * vic.z).toFixed(2), called: this.lastCall });
      this.setWicket('run out', vic, f || this.lastThrower); return true;
    }
    return false;
  }

  // The man with the ball: take the bails off, throw, or hold on to it.
  holderBrain() {
    const f = this.holder;
    if (!f) return;
    if (f.wind) { if (f.actT >= f.wind.T) this.letGo(f); return; }
    f.holdT -= H;
    if (f.holdT > 0) return;
    const E = f.z > 0 ? 1 : -1;
    const atStumps = Math.hypot(f.x, f.z - E * F.STUMP_Z) < 2.3;
    if (atStumps && this.shortBat(E)) { if (this.breakWicket(E, f, false)) return; }
    else if (atStumps && !this.whipped[E]) {
      // he only just made it: the bails come off anyway, and it is left to the third umpire
      const nb = this.batNearest(E), m = E * nb.z - GROUND_Z;
      if (nb.state === 'run' || (m >= 0 && m < 0.45 && nb.dest === E)) { this.whipped[E] = true; this.breakWicket(E, f, false); }
    }
    if (f.turnT > 0) {
      f.turnT -= H;
      const e = this.userThrow || (this.bats.some((bt) => bt.state === 'run') ? this.throwAt(f, E, atStumps).end : 0) || E, d = Math.atan2(-f.x, e * F.STUMP_Z - f.z) - f.face;
      f.face += Math.atan2(Math.sin(d), Math.cos(d)) * Math.min(1, 9 * H);       // round he comes
      return;
    }
    if (this.userCtl) {
      // the player picks the end; if he says nothing the fielder makes up his own mind
      if (this.userThrow) { const e = this.userThrow; this.userThrow = 0; this.throwTo(e, f); return; }
      this.waitT += H;
      if (this.waitT < 1.6 && this.bats.some((bt) => bt.state === 'run')) return;
    }
    if (!this.bats.some((bt) => bt.state === 'run')) return;
    const at = this.throwAt(f, E, atStumps);
    if (at.end && at.by > -0.55) this.throwTo(at.end, f);
    else f.holdT = 0.25;
  }
  // which end is the better chance of a run-out, and how much time there is in it
  throwAt(f, E, atStumps) {
    let best = 0, bestM = -1e9;
    for (const e of [1, -1]) {
      if (atStumps && e === E) continue;
      const vic = this.shortBat(e);
      if (!vic) continue;
      const left = Math.max(0, GROUND_Z - e * vic.z);
      const tB = vic.dest === e ? vic.turnT + left / Math.max(vic.v, 5) : 9;
      const dist = Math.hypot(f.x, f.z - e * F.STUMP_Z);
      const m = tB - (0.15 + windup(dist) + dist / 26);
      if (m > bestM) { bestM = m; best = e; }
    }
    return { end: best, by: bestM };
  }

  setSteer(x, z) { this.steer.x = x; this.steer.z = z; }
  // E: 1 the keeper's end, -1 the bowler's end
  callThrow(E) { if (this.userCtl && this.holder) { this.userThrow = E; return true; } return false; }

  // He turns to the target and winds up; the ball goes when his arm comes through.
  throwTo(E, f) {
    this.waitT = 0; this.ctrl = null;
    const tz = E * F.STUMP_Z, dist = Math.hypot(f.x, f.z - tz);
    const under = dist < UNDER;
    f.wind = { E, T: windup(dist), under, far: dist > 34 };
    f.act = 'throw'; f.actT = 0; f.face = Math.atan2(-f.x, tz - f.z); f.take = null;
    this.emit('windup', { f: f.i, end: E });
  }
  letGo(f) {
    const w = f.wind, E = w.E, r = this.rng, b = this.ball;
    f.wind = null;
    const dist = Math.hypot(f.x, f.z - E * F.STUMP_Z);
    const sp = w.under ? clamp(9 + dist * 0.75, 9, 17) : clamp(19 + dist * 0.3, 19, 33);
    const sc = 0.12 + dist * 0.011;
    const tx = r.gauss() * sc, tz = E * (F.STUMP_Z - 0.25) + r.gauss() * sc * 0.5, ty = 0.5 + Math.abs(r.gauss()) * 0.25;
    const c = Math.cos(f.face), s = Math.sin(f.face), rx = w.under ? -0.12 : -0.24, rz = w.under ? 0.55 : 0.48;   // out of his right hand, in front of him
    const p0 = { x: f.x + rx * c + rz * s, y: w.under ? 0.80 : 1.88, z: f.z - rx * s + rz * c };
    const v = PH.solveThrow(p0, tx, ty, tz, sp);
    b.x = p0.x; b.y = p0.y; b.z = p0.z; b.vx = v.vx; b.vy = v.vy; b.vz = v.vz;
    b.wx = b.wy = b.wz = 0; b.bounces = 0; b.rolling = false; b.lost = false;
    this.holder = null; f.state = 'idle'; f.stun = 0.35; f.act = 'thrown'; f.actT = 0;
    const to = this.recv[E];
    this.thrown = { end: E, to, from: f, eta: this.t + v.t, hitChecked: false };
    this.lastThrower = f; this.primary = to;
    this.traj = PH.simulate(b, this.env, { maxT: Math.min(6, v.t + 0.8), every: 4 }); this.trajT0 = this.t;
    this.emit('throw', { f: f.i, end: E, under: w.under });
  }

  moveBatsmen() {
    for (const bt of this.bats) {
      bt.actT += H;
      if (bt.state !== 'run') {
        // ease through the crease after making the ground
        const rest = bt.end * RUN_TO;
        if (bt.v > 0 && bt.end * bt.z < RUN_TO) {
          bt.v = Math.max(0, bt.v - (bt.dive ? 9 : 14) * H);
          bt.z += bt.end * bt.v * H;
          if (bt.end * bt.z >= RUN_TO) { bt.z = rest; bt.v = 0; }
        } else bt.v = 0;
        if (bt.v === 0 && bt.act === 'run') { bt.act = 'idle'; bt.actT = 0; }
        if (bt.dive && this.t - bt.dive.t > 3.2) bt.dive = null;
        continue;
      }
      if (bt.turnT > 0) { bt.turnT -= H; bt.v = 0; continue; }
      // it is going to be close: full length, bat out in front of him
      const rem = GROUND_Z - bt.dest * bt.z;
      if (!bt.dive && rem < 2.7 && rem > 1.1 && bt.v > 5 && this.thrown && this.thrown.end === bt.dest && this.thrown.eta < this.t + rem / bt.v + 0.30) { bt.dive = { t: this.t, T: rem / bt.v }; this.emit('batdive', {}); }
      bt.v = Math.min(bt.vmax, bt.v + 6.5 * H);
      bt.z += bt.dest * bt.v * H;
      bt.x += (bt.lane - bt.x) * Math.min(1, 3 * H);
      bt.face = bt.dest > 0 ? 0 : Math.PI;
      if (bt.act !== 'run') { bt.act = 'run'; bt.actT = 0; }
      if (bt.dest * bt.z >= GROUND_Z) { bt.end = bt.dest; bt.state = 'ground'; }
    }
    if (this.runActive && this.bats[0].state !== 'run' && this.bats[1].state !== 'run') {
      this.runActive = false;
      if (this.bats[0].end !== this.bats[0].from) { this.runs++; this.emit('run', { n: this.runs }); }
      if (this.runQueued) this.callRun();
    }
  }

  // When could the ball be back at each end? [striker's end, bowler's end], in sim time.
  // how much sooner they would be home than the ball, if they went now (seconds; less than nothing: run out)
  runMargin() { return Math.min(...this.fieldEta()) - this.t - RUN_TIME; }
  fieldEta() {
    const res = [1e9, 1e9], ends = [1, -1];
    const leg = (x, z, k) => { const d = Math.hypot(x, z - ends[k] * F.STUMP_Z); return d < 2.3 ? 0 : d / 26 + 0.12; };
    if (this.holder) {
      const h = this.holder, base = this.t + (h.wind ? Math.max(0, h.wind.T - h.actT) : Math.max(0, h.holdT) + Math.max(0, h.turnT || 0) + 0.32);
      for (let k = 0; k < 2; k++) res[k] = base + leg(h.x, h.z, k);
    } else if (this.thrown) {
      const th = this.thrown;
      for (let k = 0; k < 2; k++) res[k] = ends[k] === th.end ? th.eta + 0.1 : th.eta + 0.55 + 20.12 / 26;
    } else if (this.primary && this.primary.icpt && !this.primary.icpt.gone) {
      const ic = this.primary.icpt;
      const base = this.trajT0 + ic.t + (ic.air && this.liveCatch ? 1.0 : 0.50) + (this.primary.role === 'keeper' ? 0 : FLD.PICKUP_TURN);
      for (let k = 0; k < 2; k++) res[k] = base + leg(ic.x, ic.z, k);
    }
    return res;
  }

  // Computer-run batsmen (and the player's, with auto-running on) judge each run.
  runBrain() {
    const d = this.d;
    if (d.userBats && !d.autoRun) return;
    if (this.wicket || this.runActive || this.tPlay < 0.22) return;
    this.aiRunT -= H;
    if (this.aiRunT > 0) return;
    this.aiRunT = 0.08;
    if (!this.touchedBat && !this.padHit && this.holder === this.keeper) return;
    const eta = this.fieldEta();
    const tRun = this.t + RUN_TIME;
    const slow = 1 - d.aggr, margin = (this.runs === 0 ? 0.24 + 0.36 * slow : this.runs === 1 ? 0.08 + 0.14 * slow : 0.42 + 0.40 * slow) + this.nerve * 0.7;      // the second is the easiest to judge: he can see who has it, and where. A third has to be there      // now and then a batsman misjudges one
    if (tRun + margin < Math.min(eta[0], eta[1])) {
      if (this.cfg.debug) this.lastCall = { at: this.tPlay.toFixed(2), eta: (Math.min(eta[0], eta[1]) - this.t).toFixed(2), held: !!this.holder, thrown: !!this.thrown, chase: !!(this.primary && this.primary.icpt && this.primary.icpt.chase), air: !!(this.primary && this.primary.icpt && this.primary.icpt.air), live: this.liveCatch };
      this.callRun();
    }
  }

  checkDead() {
    if (this.holder) {
      const allIn = !this.runActive && !this.runQueued;
      if (allIn) {
        this.deadT += H;
        const h = this.holder;
        const quick = h.role === 'keeper' || h === this.recv[1] || h === this.recv[-1] || Math.hypot(h.x, h.z) < 30;
        if (this.deadT > (quick ? 0.4 : 0.85)) this.finish();
      } else this.deadT = 0;
    } else this.deadT = 0;
    if (this.tPlay > 45) this.finish();
  }

  finish() {
    if (this.phase === 'dead') return;
    this.phase = 'dead';
    const w = this.wicket;
    let total = this.boundary ? this.boundary : this.runs;
    if (w && w.how === 'caught') total = 0;
    const o = {
      wide: this.wide, noBall: this.noBall, legal: !(this.wide || this.noBall), boundary: this.boundary,
      bat: 0, wd: 0, nb: 0, b: 0, lb: 0, wicket: w, touchedBat: this.touchedBat,
      effort: !!(this.spec && this.spec.effort), stamina: this.stamina, worn: this.worn,
      kmh: this.spec ? this.spec.speed * 3.6 : 0, delivery: this.spec ? this.spec.name : '',
      shot: this.shot ? this.shot.res : null, ends: {}, starts: {}, lbw: this.lbw,
      // for the graphics: where it pitched and where it went, turned the right way round for a left-hander
      tv: this.tv, mir: this.mir || 1, pitchAt: this.dTraj && this.dTraj.firstBounce ? { x: this.dTraj.firstBounce.x * (this.mir || 1), z: this.dTraj.firstBounce.z } : null,
      hitTo: this.touchedBat ? (this.hitEnd ? { x: this.hitEnd.x * (this.mir || 1), z: this.hitEnd.z } : { x: this.ball.x * (this.mir || 1), z: this.ball.z }) : null,
    };
    for (const bt of this.bats) o.starts[bt.id] = bt.start;
    if (this.wide) o.wd = 1 + total;
    else {
      if (this.noBall) o.nb = 1;
      if (this.touchedBat) o.bat = total; else if (this.padHit) o.lb = total; else o.b = total;
    }
    o.total = o.bat + o.wd + o.nb + o.b + o.lb;
    for (const bt of this.bats) {
      let end;
      if (this.boundary || (w && w.how !== 'run out')) end = bt.start;
      else if (bt.state === 'run') end = bt.z * bt.dest > 0 ? bt.dest : bt.from;
      else end = bt.end;
      o.ends[bt.id] = end;
    }
    this.outcome = o;
    this.emit('dead', { o });
  }
}

export { Sim };
export const SimK = { LEAD, HANDS, GROUND_Z, REL_X, REL_Z, ACT, LANE_S, LANE_NS };
