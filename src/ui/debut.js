// The live debut: three overs that teach the game by playing it. Somebody with nothing saved yet comes straight here from the
// loading screen; everybody else finds it at the top of the academy.
//
//   over 1   the start of a chase, 24 to win from 18 balls: strokes and timing, with a ring where the ball will land
//   over 2   he calls his own runs, and is given a free hit to put over the top
//   over 3   the other side of the same chase: they want 10 from the last over, he has the ball, and one field to move
//
// The third over belongs to the bowling, so a chase that is still alive after two waits: he can finish it once he has bowled. The balls that carry a lesson are laid down beforehand (`script` in core/sim.js); what he does with them is his own.
// flow.js runs these two matches as it runs any other, and asks here (page.debut) for whatever is different about them.
import * as AI from '../core/ai.js';
import * as BAT from '../core/batting.js';
import * as FLD from '../core/fielding.js';
import { Match } from '../core/match.js';
import { F } from '../core/util.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { ls } from './store.js';
import { Voice } from './voice.js';
import { page, G, newSeed, $, Talk } from './state.js';
import { at, PRE_BALL, RUN_UP, IN_FLIGHT, BALL_IN_PLAY, launch, nextBall, toMenu } from './flow.js';

const TARGET = 24, LEFT = 10;                              // to win from 18 balls; what they still want from the last over
const len = (x, L, more) => Object.assign({ x, z: F.STUMP_Z - L, varIdx: 2, pace: 0.80 }, more);                      // so far outside off stump as it goes by, landing so far from the stumps
// the first over, and the two balls of the second that have something to say. Outside off stump, so that a miss is only a miss
const FIRST = [len(0.32, 6.0), len(0.36, 6.4), len(0.46, 7.0), len(0.30, 5.6), len(0.42, 6.2), len(0.32, 5.4)];
const TO_RUN = len(0.38, 6.3), OVERSTEP = len(0.32, 6.0, { pace: 0.82, overstep: true }), SLOT = len(0.05, 4.2);

const press = (key, button) => (Input.touch ? 'Tap <strong>' + button + '</strong>' : 'Press <kbd>' + key + '</kbd>');
const wanted = () => ls.empty() || /\bdebut\b/.test(location.hash);
function keep(o) { try { ls.setItem('topofoff.debut', JSON.stringify(Object.assign({ v: 1 }, o))); } catch (e) { /* no storage */ } }
const sides = (more) => Object.assign({ seed: newSeed(), format: 'short', overs: 3, ppOvers: 0, user: G.set.team, opp: G.set.opp, difficulty: 'easy', pitch: 'flat', noRain: true, debut: true }, more);

// ------------------------------------------------------------------ from one part to the next
// D.part: 'chase' (overs 1 and 2), 'defend' (over 3), 'last' (what was left of the chase, if he wants to finish it)
function start() {
  G.challenge = G.nets = G.academy = null; G.careerInfo = null; Voice.hush();
  const D = { part: 'chase', waiting: true, clock: 0, ball: 0, learnt: {}, timed: 0, chase: null, defend: null, say: null, ideal: null, wait: 0 };
  launch(Match.scenario(sides({ userBatsFirst: false, autoRun: true }), { first: TARGET - 1, firstWkts: 6 }), D);
  G.frozen = true;                                         // the bowler waits at the end of his run until he is told to come in
  const b = window.matchMedia && matchMedia('(pointer: coarse)').matches;
  $('db-how').innerHTML = b ? 'Tap anywhere' : 'Click, or press <kbd>S</kbd>';
  $('debut').classList.remove('hidden'); $('hud').classList.add('debut');
  const go = $('db-go'); setTimeout(() => { try { go.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }, 30);
}
function begin() {
  const D = G.debut; if (!D || !D.waiting) return;
  D.waiting = false; G.frozen = false; $('debut').classList.add('hidden'); if (document.activeElement) document.activeElement.blur();
  Sound.init(); Sound.play('click'); Voice.say(Talk.intro(G.match)); chapter();
}
// "over 1 of 3", what it is about, and the way out
function chapter() {
  const D = G.debut, el = $('h-note'), n = D.part === 'chase' ? G.match.overNo + 1 : 3;
  el.innerHTML = 'Over <b>' + n + '</b> of 3 &middot; ' + (D.part === 'last' ? 'The chase' : ['Timing', 'Running and lofting', 'You bowl'][n - 1]) + ' <button type="button" id="db-out">Skip</button>';
  el.classList.remove('hidden'); $('db-out').onclick = () => { Sound.play('click'); leaveIt(); };
}
function leaveIt() { keep({ skipped: true }); toMenu(); }
// toMenu and any other match end it
function close() { G.debut = null; $('debut').classList.add('hidden'); $('hud').classList.remove('debut'); Hud.tip(null); }

const balls = (n) => n + (n === 1 ? ' ball' : ' balls');
const chaseLine = (m) => (m.result.winner === 'user' ? 'You chased it with ' + balls(m.totalBalls - m.inn.balls) + ' to spare' : 'You fell ' + Math.max(1, m.target - 1 - m.inn.runs) + ' short') + ': <b>' + m.inn.runs + '-' + m.inn.wkts + '</b>.';
function stop(html, on) {
  G.afterFn = null; G.frozen = true; Hud.tip(null); Hud.hideMeter(); Hud.hideDeliveries();
  Hud.panel(html); page.layout();
  $('panel-in').onclick = (e) => { const b = e.target.closest('[data-p]'); if (!b) return; Sound.play('click'); Hud.closePanel(); page.layout(); on[b.dataset.p](); };
}
const theirs = 'They are after the same ' + TARGET + ', and want <b>' + LEFT + ' from the last over</b>. The ball is yours.';
// two overs gone, or the chase over before that
function change() {
  const D = G.debut, m = G.match, won = m.done && m.result.winner === 'user';
  D.kept = m; D.chase = m.done ? { won, line: chaseLine(m) } : null; if (won) { Sound.play('cheer', true); G.world.crowd.react(1, 6); }
  stop('<h2>' + (won ? 'Chased <span>down</span>' : m.done ? 'All <span>out</span>' : (m.target - m.inn.runs) + ' to <span>get</span>') + '</h2><p class="lede">' + (m.done ? D.chase.line : 'You are <b>' + m.inn.runs + '-' + m.inn.wkts + '</b> with an over left. That over will keep until you have bowled one.') + '</p><p class="lede">Now the other side of it. ' + theirs + '</p><div class="btns"><button class="plate leather" data-auto="1" data-p="bowl">Take the ball</button></div>', { bowl: defend });
}
function defend() {
  const D = G.debut; Object.assign(D, { part: 'defend', ball: 0, say: null, ideal: null, wait: 0 });
  const m = Match.scenario(sides({ userBatsFirst: true, autoRun: true }), { first: TARGET - 1, firstWkts: 6, runs: TARGET - LEFT, wkts: 5, balls: 12, in: [4, 6], inRuns: [6, 2] });
  m.userField = 'attack';                                  // too many men close in for somebody with ten to defend
  launch(m, D); $('hud').classList.add('debut'); chapter(); Hud.callout('You bowl', LEFT + ' to defend, six balls', 'gold'); Voice.hush(); Talk.rejoin(m); Voice.say(Talk.say('finalOver', Talk.vars(m, { need: LEFT })));
}
// the over is bowled, or the chase finished after it
function finish() {
  const D = G.debut, m = G.match, won = m.result.winner === 'user';
  if (D.part === 'last') D.chase = { won, line: chaseLine(m) };
  else D.defend = { won, word: m.result.winner ? '' : 'Tied', line: won ? 'You gave away <b>' + (m.inn.runs - (TARGET - LEFT)) + '</b> of the ' + LEFT + ' they wanted' + (m.inn.wkts > 5 ? ' and took <b>' + (m.inn.wkts - 5) + '</b>' + (m.inn.wkts === 6 ? ' wicket' : ' wickets') : '') + '.' : m.result.winner ? 'They got the ' + LEFT + ' with ' + balls(m.totalBalls - m.inn.balls) + ' to spare.' : 'Level after the last ball.' };
  const k = D.kept, open = !D.chase, both = !open && D.chase.won && D.defend.won;
  keep({ chase: open ? null : D.chase.won, defend: D.defend.won }); G.coach = { bat: true, bowl: true };                // (what the first full match would have told him)
  if (won) { Sound.play('cheer', true); G.world.crowd.react(1, 8); }
  const row = (n, r) => '<div class="db-row' + (r.won ? ' won' : '') + '"><small>' + n + '</small><b>' + (r.word || (r.won ? 'Won' : 'Lost')) + '</b><span>' + r.line + '</span></div>', need = k.target - k.inn.runs;
  stop('<h2>' + (both ? 'What a <span>debut</span>' : 'Debut <span>made</span>') + '</h2>' + row('The chase', D.chase || { word: need + ' to get', line: 'You are ' + k.inn.runs + '-' + k.inn.wkts + ' with six balls left.' }) + row('The last over', D.defend) +
    '<p class="lede">You have batted, called your own runs, bowled and moved a field. The rest of the game is made of those.</p>' +
    '<div class="btns">' + (open ? '<button class="plate leather" data-auto="1" data-p="last">Finish the chase</button><button class="plate" data-p="play">Play a match</button>' : '<button class="plate leather" data-auto="1" data-p="play">Play a match</button><button class="plate" data-p="again">Play the debut again</button>') + '<button class="plate" data-p="menu">Main menu</button></div>',
  { play: () => { toMenu(); page.show('quick'); }, again: start, menu: toMenu, last: () => { Object.assign(D, { part: 'last', say: null }); launch(k, D); $('hud').classList.add('debut'); chapter(); } });
}

// ------------------------------------------------------------------ what flow.js asks
// who bowls: the gentlest seamer first, then the next, whoever the captain likes after that. For the player, the best quick he has
function bowler(m) {
  const quick = m.bowlTeam.players.filter((p) => p.bowl && !p.noBowl && !AI.isSpin(p.bowl)), can = m.bowlerOptions().filter((b) => b.ok).map((b) => b.id);
  const by = (f) => quick.filter((p) => can.includes(p.id)).sort((a, b) => f(a.bowl) - f(b.bowl))[0], p = m.userBowls ? by((b) => -b.skill) : m.overNo < 2 ? by((b) => b.pace) : null;
  return p ? p.id : m.suggestBowler(m.rng);
}
// the ball about to be bowled: anything laid down for it
function ball(m, ctx) {
  const D = G.debut, n = m.inn.balls; D.ideal = null; D.wait = 0; D.aim0 = null;
  if (D.part === 'defend') return;
  ctx.field = n < 6 ? 'attack' : 'balanced';               // men up close to begin with, and gaps for anybody who looks for them
  if (n >= 6) m.o.autoRun = ctx.autoRun = false;           // from the second over he calls them himself
  if (D.part !== 'chase') return;
  if (!D.waiting) chapter();
  if (n < 6) ctx.script = FIRST[n];
  else if (m.inn.freeHit) ctx.script = SLOT;
  else if (!D.learnt.noBall && (n > 6 || m.target - m.inn.runs <= 9)) ctx.script = OVERSTEP;               // (sooner, if there are not many left to get)
  else if (n === 6) ctx.script = TO_RUN;
}
// it is in the book
function done(o) {
  const D = G.debut, L = D.learnt; D.ball++;
  if (D.part === 'defend') return;
  if (o.shot && o.shot.kind === 'hit') { L.timed = (L.timed || 0) + 1; if (D.held) L.aimed = true; }
  if (o.bat && !o.boundary && !G.match.o.autoRun) L.ran = true;
}
// what follows it, if that is for this file to say
function next() {
  const D = G.debut, m = G.match;
  if (D.part === 'chase' && (m.done || m.inn.balls >= 12)) { change(); return true; }
  if (m.done) { finish(); return true; }
  return false;
}

// ------------------------------------------------------------------ time, and the word in his ear
// when to go at this ball, by the engine's clock
function ideal(sim) { const D = G.debut; if (D.ideal === null && sim.dTraj) D.ideal = BAT.contactInfo(sim.dTraj, sim.xs).c.t - BAT.T_SWING; return D.ideal === null ? 1e9 : D.ideal; }
const struck = (sim) => sim.touchedBat && !sim.wicket && !sim.boundary && !sim.liveCatch;
// how slowly this ball comes down over the last third of a second
const slow = (sim, m) => (sim.d.freeHit ? 0.5 : m.overNo === 0 ? [0.28, 0.45, 0.7][G.debut.learnt.timed || 0] || 1 : 1);
// How fast time runs. It all but stops while the first balls come down, less so each time, for as long as he has not pressed
function pace(sim, dt) {
  const D = G.debut, m = G.match, L = D.learnt; D.clock += dt;
  if (D.part === 'defend') return at(RUN_UP) ? [0.7, 0.8, 0.9][D.ball] || 1 : 1;                 // the needle has more patience to begin with
  if (at(RUN_UP) && D.part === 'chase' && D.ball === 0) return 0.7;
  if (at(IN_FLIGHT) && !sim.shotUsed && D.part === 'chase') {
    const t = ideal(sim); return sim.t > t - 0.34 && sim.t < t + 0.14 ? slow(sim, m) : 1;
  }
  if (at(BALL_IN_PLAY) && !sim.d.autoRun && !L.ran && !sim.runActive && struck(sim) && sim.runMargin() > 0.25 && D.wait < 2.6) { D.wait += dt; return 0.3; }
  return 1;
}
function say(o, secs) { const D = G.debut; D.say = o; D.until = D.clock + secs; }
function event(e, sim) {
  const D = G.debut; if (!D || D.part === 'defend') return;
  if (e.type === 'bat' || e.type === 'swing') D.held = !!(sim.hint && sim.hint.dir);                    // did he choose where it went?
  if (e.type === 'noball') { D.learnt.noBall = true; say({ key: 'nb', side: 'c', title: 'No ball', text: 'He overstepped. That is a run to you, and the next one is a <strong>free hit</strong>.' }, 3); }
  if ((e.type === 'bat' || e.type === 'swing') && D.part === 'chase' && G.match.overNo === 0 && e.res && (D.said !== sim.d)) {
    D.said = sim.d; const r = e.res, by = Math.abs(r.dt || 0).toFixed(2) + ' s';
    say({ key: 'time', el: 'h-fb', side: 't', title: r.label === 'Perfect' ? 'Right on time' : (r.dt < 0 ? 'Early by ' : 'Late by ') + by, text: r.label === 'Perfect' ? '' : r.dt < 0 ? 'Wait until it lands.' : 'Go as it lands, not after.' }, 2.2);
  }
}
// One thing at a time, next to what it is about, and only until he has done it
function live(sim, m) {
  const D = G.debut; if (!D || D.waiting) return;
  if (D.say && D.clock > D.until) D.say = null;
  if (at(RUN_UP, IN_FLIGHT)) D.ring = G.view.markerAt() || D.ring; else D.ring = null;                 // (it is gone from the pitch once the ball has landed, which is just when he has to press)
  const run = D.part !== 'defend' && at(BALL_IN_PLAY) && running(D, sim);
  Hud.tip(run || D.say || (D.part === 'defend' ? bowling(D, sim, m) : batting(D, sim, m)));
}
const RING = () => G.debut.ring || G.view.markerAt();
// the ball has been hit and the runs are his to call
function running(D, sim) {
  if (sim.d.autoRun || D.learnt.ran || !sim.touchedBat || sim.wicket || sim.boundary) return null;
  if (sim.runActive) {
    const red = /red/.test($('h-run').className);          // the strip over the score says how it stands
    return red ? { key: 'back', el: 'h-run', side: 't', title: 'Red: you may not make it', text: press('A', 'Back') + ' to turn round, or run for it.' }
      : { key: 'back', el: 'h-run', side: 't', title: 'Green: you are in', text: press('S', 'Run') + ' again for another.' };
  }
  if (sim.liveCatch || sim.runs || sim.tPlay > 2.4) return null;
  return sim.runMargin() > 0.25 ? { key: 'run', el: 'h-score', side: 't', now: true, title: 'Run', text: press('S', 'Run') + '. You call them now.' } : { key: 'stay', el: 'h-score', side: 't', title: 'No run in that', text: 'It has gone to a man. Look for the gaps.' };
}
function batting(D, sim, m) {
  const L = D.learnt, coming = at(PRE_BALL, RUN_UP) || at(IN_FLIGHT) && !sim.shotUsed, now = at(IN_FLIGHT) && sim.t > ideal(sim) - 0.2 * slow(sim, m) && sim.t < ideal(sim) + 0.10;             // a fifth of a second to see it and press
  if (D.part !== 'chase' || !coming) return null;
  if (sim.d.freeHit) return now ? { key: 'free', xy: RING(), side: 'r', now: true, title: 'Now', text: press('D', 'Loft') } : { key: 'free', xy: RING(), side: 'r', title: 'Free hit: you cannot be caught', text: press('D', 'Loft') + ' as it lands, and put it in the crowd.' };
  if (m.overNo > 0) return at(PRE_BALL) && !L.ran && D.ball < 8 ? { key: 'yours', el: 'h-score', side: 't', title: 'You call the runs now', text: 'Hit it, then ' + (Input.touch ? 'tap <strong>Run</strong>.' : 'press <kbd>S</kbd> to run.') } : null;
  if ((L.timed || 0) < 2) {
    if (now) return { key: 'ring', xy: RING(), side: 'r', now: true, title: 'Now', text: press('S', 'Stroke') };
    return RING() ? { key: 'ring', xy: RING(), side: 'r', title: 'It will land here', text: press('S', 'Stroke') + ' as the ball reaches the ring.' }
      : D.ball ? null : { key: 'chase', el: 'h-score', side: 't', title: TARGET + ' from 18 balls', text: 'Watch the pitch: a ring shows where each one will land.' };
  }
  if (!L.aimed && at(PRE_BALL, RUN_UP)) return { key: 'gap', el: 'h-radar', side: 'l', title: 'Hit it where they are not', text: (Input.touch ? 'Push the stick' : 'Hold an arrow') + ' as you play. The line on the map is where it goes.' };
  return null;
}
function bowling(D, sim, m) {
  const L = D.learnt, n = D.ball, pre = at(PRE_BALL);
  if (pre && D.aim0 === null) D.aim0 = sim.aim.x + sim.aim.z;
  if (pre && n === 0) return sim.tPhase < 2 ? null : { key: 'aim', xy: RING(), side: 'r', title: 'Aim here', text: (Input.touch ? 'The stick moves' : 'The arrows move') + ' the target. Near the crease is hard to hit. ' + (Input.touch ? '<strong>Bowl</strong>' : '<kbd>S</kbd>') + ' to run in.' };
  if (at(RUN_UP) && n < 2 && !sim.meter.locked) return { key: 'green', el: 'h-meter', side: 't', now: sim.meter.u > sim.meter.lo - 0.02 && sim.meter.u < 1, title: 'Let go in the green', text: (Input.touch ? press('', 'Release') : press('S') + ' again') + '. Into the red is a no-ball.' };
  const moved = m.userField !== 'attack', f = Input.touch ? 't-d' : 'h-radar';
  if (moved && !L.field) { L.field = true; say({ key: 'field', el: f, side: Input.touch ? 't' : 'l', title: FLD.fieldName(sim.d.field) + ' field', text: 'More men back to save the four. Bowl when you are ready.' }, 3); }
  if (pre && n >= 1 && n <= 2 && !moved) return { key: 'field', el: f, side: Input.touch ? 't' : 'l', title: 'Send some men back', text: 'Too many of them are close in to save a four. ' + press('F', 'Field') + '.' };
  if (at(PRE_BALL, RUN_UP) && n === 3 && sim.canEffort() && !sim.meter.effort && !L.effort) return { key: 'effort', el: Input.touch ? 't-a' : 'h-stam', side: 't', title: 'Something extra', text: (Input.touch ? 'Tap <strong>Effort</strong>' : 'Hold <kbd>Shift</kbd> as he runs in') + ': ' + AI.EFFORT.kmh + ' km/h quicker, less green to hit.' };
  if (sim.meter.effort) L.effort = true;
  return null;
}
$('debut').addEventListener('click', (e) => { if (e.target.closest('#db-skip')) { Sound.init(); Sound.play('click'); leaveIt(); } else begin(); });

page.debut = { bowler, ball, done, next, event, live, pace, begin, close, leave: leaveIt };
export { start as startDebut, wanted as debutWanted };
