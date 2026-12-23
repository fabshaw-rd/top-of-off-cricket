// Bowling: what each type of bowler can deliver, and how the computer chooses.
import { clamp, F } from './util.js';

// sw: swing direction (+1 away from a right-hander, -1 into him)
// spin: for spinners a unit axis [topspin, drift, turn] scaled by the bowler's revs;
//       for seamers absolute rad/s.
const VARS = {
  pace: [
    { key: 'out',  name: 'Outswinger',  sw: 1,  pace: 1.00, hint: 'Swings away' },
    { key: 'in',   name: 'Inswinger',   sw: -1, pace: 1.00, hint: 'Swings in' },
    { key: 'seam', name: 'Seam up',     sw: 0,  pace: 1.01, seam: 1.6, hint: 'Moves off the pitch' },
    { key: 'cut',  name: 'Off cutter',  sw: 0,  pace: 0.88, abs: [25, 0, 95], hint: 'Slower, cuts in' },
    { key: 'slow', name: 'Slower ball', sw: 0,  pace: 0.79, abs: [70, 0, 0], hint: 'Much slower, dips' },
  ],
  offspin: [
    { key: 'off',    name: 'Off break',   pace: 1.00, spin: [0.36, 0.29, 0.89], hint: 'Turns in' },
    { key: 'arm',    name: 'Arm ball',    pace: 1.10, spin: [-0.45, 0.45, 0.08], hint: 'Goes straight on' },
    { key: 'top',    name: 'Top spinner', pace: 1.03, spin: [0.95, 0.10, 0.25], hint: 'Dips and bounces' },
    { key: 'doosra', name: 'Doosra',      pace: 1.02, spin: [0.38, -0.20, -0.55], hint: 'Turns away' },
  ],
  legspin: [
    { key: 'leg',    name: 'Leg break',   pace: 1.00, spin: [0.36, -0.29, -0.89], hint: 'Turns away' },
    { key: 'googly', name: 'Googly',      pace: 1.01, spin: [0.45, 0.25, 0.72], hint: 'Turns in' },
    { key: 'top',    name: 'Top spinner', pace: 1.04, spin: [0.95, -0.10, -0.22], hint: 'Dips and bounces' },
    { key: 'flip',   name: 'Flipper',     pace: 1.16, spin: [-0.80, 0, -0.12], hint: 'Quick, skids on' },
  ],
};
const isSpin = (b) => b.type === 'offspin' || b.type === 'legspin';
// armS: the bowler's arm as the batsman sees it (-1: a left-armer to a right-hander, or a right-armer to a left-hander).
// Finger and wrist spin, and the cutter, turn the other way when it is -1.
const FLIP = { 'Turns in': 'Turns away', 'Turns away': 'Turns in', 'Slower, cuts in': 'Slower, cuts away' };
const MIRRORED = {};
const varsFor = (b, armS) => {
  const v = isSpin(b) ? VARS[b.type] : VARS.pace;
  if (!(armS < 0)) return v;
  const k = isSpin(b) ? b.type : 'pace';
  return MIRRORED[k] || (MIRRORED[k] = v.map((x) => Object.assign({}, x, { hint: FLIP[x.hint] || x.hint, name: x.key === 'cut' ? 'Leg cutter' : x.name })));
};

// An effort ball: something extra from the bowler, twice an over at most (stamina: match.js; how it is asked for: sim.js).
// A quick bowler gets 7 km/h; a spinner 18% more on the ball. So does a cutter or a slower ball, which going faster would only spoil.
const EFFORT = { kmh: 7, revs: 1.18, cost: 0.35, green: 0.75 };
const effortIs = (bowler, varIdx) => { const v = varsFor(bowler), w = v[varIdx % v.length]; return w.spin || w.abs ? 'revs' : 'pace'; };

// Turn an intention (variation, aim, how well it was released) into a ball.
// q: release quality 0.3..1. scatter and paceMul come from the difficulty level.
function makeSpec(bowler, varIdx, aim, q, rng, scatter, paceMul, armS, effort) {
  const vars = varsFor(bowler);
  const v = vars[varIdx % vars.length];
  const spin = isSpin(bowler);
  const extra = effort ? effortIs(bowler, varIdx) : '', revs = extra === 'revs' ? EFFORT.revs : 1;
  const speed = bowler.pace * v.pace * (0.9 + 0.1 * q) * paceMul * (1 + rng.gauss() * 0.012) + (extra === 'pace' ? EFFORT.kmh / 3.6 : 0);
  const acc = (1.35 - bowler.skill) * (1 + 2.6 * (1 - q)) * scatter;
  const wild = rng.chance(0.09 * acc);                             // the odd one slips out
  const tx = aim.x + rng.gauss() * 0.085 * acc * (wild ? 6.5 : 1);
  const tz = aim.z + rng.gauss() * 0.42 * acc * (wild ? 2.5 : 1) * (spin ? 0.7 : 1);
  const swing = (v.sw || 0) * 0.27 * bowler.swing * (0.65 + 0.35 * q);                 // with a new ball: what is left of it, sim.js asks physics.js
  let wx = 0, wy = 0, wz = 0;
  if (v.spin) { const m = bowler.spin * 215 * (0.75 + 0.25 * q) * revs; wx = v.spin[0] * m; wy = v.spin[1] * m; wz = v.spin[2] * m; }
  else if (v.abs) { wx = v.abs[0] * revs; wy = v.abs[1] * revs; wz = v.abs[2] * revs; }
  else wx = -85;                                                    // seamers put backspin on it
  if (armS < 0) { wy = -wy; wz = -wz; }                             // the mirror image of the same action
  const seamKick = spin ? 0 : rng.gauss() * 0.55 * (v.seam || 1) * (0.6 + 0.4 * bowler.skill);
  return { name: armS < 0 && v.key === 'cut' ? 'Leg cutter' : v.name, key: v.key, speed, tx, tz: clamp(tz, -4.5, 10.6), swing, wx, wy, wz, seamKick, relH: spin ? 2.0 : 2.1 };
}

// sit: { death: bool, aggr } - the computer bowler's plan for this ball.
// side: which side of the stumps he lets go from, as the batsman sees it (-1: the far side for a right-hander)
function chooseDelivery(bowler, sit, rng, armS, side) {
  const p = planDelivery(bowler, sit, rng); return { varIdx: p.v, aim: aimFor(bowler, p, armS, side === undefined ? armS : side) };
}
// The part of that which has nothing to do with who is facing: the variation (v), how far from the stumps it lands (L) and how far off
// the usual line (dx). It can be settled long before the ball is bowled (daily.js).
function planDelivery(bowler, sit, rng) {
  let varIdx, dx, L;
  if (!isSpin(bowler)) {
    varIdx = rng.weighted([0, 1, 2, 3, 4], [3 * bowler.swing, 2 * bowler.swing, 3, 1, sit.death ? 2.5 : 1]);
    const r = rng();
    // yorkers at the death, a bouncer or two an over from the quick men, the rest on or just back of a length
    const quick = clamp((bowler.pace - 34) / 6, 0, 1), pY = sit.death ? 0.32 : 0.08, pB = 0.07 + 0.08 * quick, pS = 0.15;
    if (r < pY) L = 1.2 + rng.gauss() * 0.5;
    else if (r < pY + pB) L = 11.0 + rng.gauss() * 0.6 - (1 - quick) * 0.5;
    else if (r < pY + pB + pS) L = 9.1 + rng.gauss() * 0.6;
    else L = 6.5 + rng.gauss() * 0.85 - (bowler.pace < 35 ? 0.5 : 0);
    dx = rng.gauss() * 0.13;
  } else {
    varIdx = rng.weighted([0, 1, 2, 3], [6, 1.3, 1.3, 1.2]);
    L = 4.5 + rng.gauss() * 0.7 + (rng.chance(0.12) ? -1.6 : 0);
    dx = rng.gauss() * 0.12;
  }
  return { v: varIdx, L: clamp(L, 0.3, 13), dx };
}
// and where that has to be aimed at this batsman, from this side of the stumps
function aimFor(bowler, p, armS, side) {
  const v = p.v, turnsIn = isSpin(bowler) && (bowler.type === 'offspin' ? v !== 3 : v === 1) !== (armS < 0);
  const x = isSpin(bowler) ? (turnsIn ? 0.42 : 0.02) + p.dx + (side < 0 ? -0.12 : 0) : 0.24 + p.dx + (v === 1 ? 0.12 : v === 0 ? -0.05 : 0) + (side < 0 ? -0.2 : 0);
  return { x, z: F.STUMP_Z - p.L };
}
const NO_BALL = 0.006;                                             // how often the computer's bowlers overstep
// how well he lets it go, 0.35 to 1
const release = (bowler, rng) => clamp(0.8 + rng.gauss() * 0.13 * (1.5 - bowler.skill), 0.35, 1);

export { VARS, EFFORT, effortIs, isSpin, varsFor, makeSpec, chooseDelivery, planDelivery, aimFor, release, NO_BALL };
