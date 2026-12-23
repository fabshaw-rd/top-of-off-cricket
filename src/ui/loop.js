// The heartbeat: a frame of the browser's, some steps of 1/240 s for the engine, a picture. The clock slows for the big moments.
import { H } from '../core/physics.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Perf } from './perf.js';
import { Voice } from './voice.js';
import { cutaways, G, page, clock, batPlayer, bowlPlayer, groundDir, shotDirFor, viewCtx, $ } from './state.js';
import { REC, record, recordEvent, tickSoon, replayFrame } from './replay.js';
import { at, PRE_BALL, RUN_UP, BALL_IN_PLAY, follow, ballOver, countDown, tossTick, askTick, startMatch, leave, nextBall } from './flow.js';
import { handleEvent, liveUi, coverage } from './router.js';

// ---- the engine's time. It moves in steps of STEP seconds and no others, however long the frame was, so that the same presses
// make the same match on any screen. What is left over waits for the next frame, and the picture is drawn that far into a step.
const STEP = H;                                          // 1/240 s (core/physics.js)
const left = { time: 0, ball: null };
// a new ball starts on a whole step, or where simulated overs left off
function sameBall(sim) { if (left.ball !== sim.d) { left.ball = sim.d; left.time = sim.acc; } }
function advance(sim, dt) {
  sameBall(sim); left.time += Math.min(dt, 0.1);
  while (left.time >= STEP) {
    left.time -= STEP;
    if (left.time < STEP) sim.keepLast();
    if (!sim.step()) { left.time = 0; return; }
  }
}
const part = (sim) => { sameBall(sim); return left.time / STEP; };

// ---- slow motion
// Time slows, briefly, for the moments that decide things: a catch dropping into someone's hands, the bails going, a dive
// for the line, a six on its way over the rope. Never while the player still has something to press.
function drama(sim, dt) {
  if (G.debut) return page.debut.pace(sim, dt);
  if (!cutaways() || G.state !== 'match' || G.set.slow === false) return 1;
  const ph = sim.phase, b = sim.ball;
  if (ph === 'dead' && sim.wicket) { const h = sim.wicket.how, T = sim.tDead; if (h === 'bowled' || h === 'stumped' || h === 'hit wicket') return T < 0.55 ? 0.30 : T < 0.8 ? 0.6 : 1; if (h === 'run out') return T < 0.7 ? 0.35 : 1; if (h === 'caught') return T < 0.35 ? 0.45 : 1; return 1; }
  if (ph === 'dead' && sim.boundary === 6) return sim.tDead < 0.8 ? 0.5 : 1;
  if (ph !== 'play') return 1;
  if (sim.liveCatch && b.y > 0.3) for (const f of sim.fielders) { const k = f.take; if (k && k.air && sim.t > k.tm - 0.42 && sim.t < k.tm + 0.1 && Math.hypot(f.x, f.z - 9) > 9) return 0.42; }
  for (const bt of sim.bats) if (bt.dive && sim.t - bt.dive.t < 0.7) return 0.45;
  return 1;
}
// how fast time runs: it eases down and up again, rather than switching
function pace(sim, dt) { const c = clock; c.rate += (drama(sim, dt) - c.rate) * Math.min(1, dt * 11); if (c.rate > 0.985) c.rate = 1; return c.rate; }

// ---- the controls that are held down rather than pressed
function steer(sim, m, dt) {
  if (sim.phase === 'dead' || Hud.panelOpen()) return;
  const db = Input.dir(batPlayer()), dw = Input.dir(bowlPlayer()), g = groundDir(db), gw = groundDir(dw);
  if (m.userBats && !sim.shotUsed) sim.hint = { dir: shotDirFor(db), foot: Input.foot(batPlayer()) };           // what he is shaping to do, so his feet can start
  // taking guard happens early; once the bowler is close the arrows are for aiming the shot
  if (m.userBats && g.x && (at(PRE_BALL) || (at(RUN_UP) && sim.meter.u < 0.6))) sim.moveStance(g.x, dt);
  if (m.userBowls && at(PRE_BALL) && (gw.x || gw.z)) sim.aimMove(gw.x, gw.z, dt);
  if (m.userBowls && at(PRE_BALL, RUN_UP)) sim.setEffort(Input.effort(bowlPlayer()));
  if (!sim.userCtl) return;
  // steering a fielder: arrows are read against the camera as it is pointing now
  if (at(BALL_IN_PLAY) && (dw.x || dw.y)) { const a = G.view.liveAxes(); sim.setSteer(dw.x * a.rx + dw.y * a.fx, dw.x * a.rz + dw.y * a.fz); }
  else sim.setSteer(0, 0);
}

// ---- one frame of the match
function tick(dt) {
  const sim = G.sim, m = G.match;
  if (!sim || !m || sim.phase === 'none' || G.frozen) return;
  const live = G.state === 'match';
  if (live) steer(sim, m, dt);
  if (G.pick) return;                                    // waiting for a bowling change
  const rec = live && !G.nets && sim.phase !== 'pre' && (sim.phase !== 'dead' || REC.tail < 0.8), slow = dt * pace(sim, dt);
  advance(sim, slow);
  const died = follow(sim);
  if (rec) record(sim, slow, part(sim));
  for (let i = 0; i < sim.events.length; i++) { const e = sim.events[i]; if (rec) recordEvent(e); handleEvent(e); }
  sim.events.length = 0;
  if (live && !Hud.panelOpen()) liveUi();
  tickSoon(dt);
  coverage(sim);
  if (died) ballOver(); else if (sim.phase === 'dead') countDown(dt);
}
// the picture is of this very moment, between the engine's steps
function draw(dt) {
  if (G.replay) { replayFrame(0); return; }                    // one has just been called for: the old picture would steal its cut
  const s = G.sim, running = s && s.phase !== 'pre' && s.phase !== 'runup' && s.phase !== 'none'; if (s) s.lend(part(s));
  try { G.view.update(s, running ? dt * clock.rate : dt, viewCtx()); } finally { if (s) s.giveBack(); }
}
// whatever is on: the toss, a replay or the game
function turn(dt) {
  if (G.state === 'toss') { tossTick(dt); G.view.tossFrame(dt, G.toss.stage === 'flip'); }
  else if (G.replay) replayFrame(dt);
  else {
    if (G.ask) askTick(dt);
    if (!G.paused) tick(dt);
    draw(G.paused ? 0 : dt);
  }
  Voice.update();
}
function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - clock.last) / 1000));
  clock.last = now;
  try { Input.poll(); turn(dt); } catch (err) {
    // never leave the player with a frozen screen: log it and replay the ball
    if (window.console) console.error(err);
    if (++G.errors < 6) try { recover(); } catch (e2) { /* give up quietly */ }
  }
  Perf.frame(now, performance.now());
  requestAnimationFrame(frame);
}
function recover() {
  if (G.state === 'toss') { startMatch(true, G.toss.cfg, true); return; }
  G.pick = null; G.replay = null; G.ask = null; $('hud').classList.remove('replaying'); $('h-ask').classList.add('hidden'); leave(); nextBall();
}
function run() { clock.last = performance.now(); requestAnimationFrame(frame); }

export { turn, run };
