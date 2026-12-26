// How a match goes from one ball to the next: the states a ball passes through, starting and leaving matches, the toss, reviews,
// rain, and what follows when a ball is over. It knows the rules of the evening but not the furniture: panels and menus are
// router.js's, which it reaches only through `page` (state.js) and by announcing its states.
import * as BATS from '../core/batsmen.js';
import { pickWeather, Match, Toss, FORMATS } from '../core/match.js';
import * as Teams from '../core/teams.js';
import { setGround } from '../core/teams.js';
import { makeRng, clamp, F } from '../core/util.js';
import { Sound } from './audio.js';
import { Gfx } from './graphics.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Records } from './records.js';
import { ls } from './store.js';
import { Voice } from './voice.js';
import { page, G, newSeed, newSim, $, Talk, cap, esc, loadCareer, viewCtx, loadTour, loadLeague, cutaways, noSim } from './state.js';
import { clearRecording, REC, recT, trackReplay, startReplay, later, keepMoment, replayOf, replayAngles, LOGO, crestOf, breather, direct } from './replay.js';

// ---- the states. One at a time, and only these ways from one to the next: anything else is a mistake, and says so in the console.
//   IDLE           no ball: between matches, at the toss, and once a match is over
//   PRE_BALL       the bowler at the end of his run: guard, aim, field, a change of bowler
//   RUN_UP         he is coming in
//   IN_FLIGHT      it has left his hand
//   BALL_IN_PLAY   it has been hit, or has gone past: running, fielding
//   DEAD_BALL      over: in the book, replays, pictures between balls. A ball that is given up on ends here too
//   OVER_TRANSITION  the over is up: a card over pictures of the crowd while the field changes round (2.5 s, or until somebody presses something)
//   REVIEW         a decision is being asked about or looked at again; the book waits for it
//   INNINGS_BREAK  one side is done and the other has yet to start
const IDLE = 'IDLE', PRE_BALL = 'PRE_BALL', RUN_UP = 'RUN_UP', IN_FLIGHT = 'IN_FLIGHT', BALL_IN_PLAY = 'BALL_IN_PLAY', DEAD_BALL = 'DEAD_BALL', OVER_TRANSITION = 'OVER_TRANSITION', REVIEW = 'REVIEW', INNINGS_BREAK = 'INNINGS_BREAK';
const NEXT = {
  [IDLE]: [PRE_BALL, DEAD_BALL],                                      // (dead at once when a match opens with overs that are only simulated)
  [PRE_BALL]: [RUN_UP, DEAD_BALL, PRE_BALL],                          // (again, once a bowler has been picked)
  [RUN_UP]: [IN_FLIGHT, DEAD_BALL],
  [IN_FLIGHT]: [BALL_IN_PLAY, DEAD_BALL],
  [BALL_IN_PLAY]: [DEAD_BALL],
  [DEAD_BALL]: [REVIEW, PRE_BALL, OVER_TRANSITION, INNINGS_BREAK, IDLE],
  [OVER_TRANSITION]: [PRE_BALL, DEAD_BALL],                           // (dead again: overs simulated, or an innings declared, from the pause menu)
  [REVIEW]: [DEAD_BALL],
  [INNINGS_BREAK]: [PRE_BALL, IDLE, DEAD_BALL],                       // (the same, in a career: the innings opens without him)
};
const flow = { state: IDLE }, heard = {};
const at = (...states) => states.includes(flow.state);
// fn is called each time that state is entered, with the one before it
function on(state, fn) { (heard[state] || (heard[state] = [])).push(fn); }
function to(state) {
  const was = flow.state;
  if (!NEXT[was].includes(state)) console.error('flow: ' + state + ' cannot follow ' + was);
  flow.state = state; if (was === OVER_TRANSITION) clearOver();
  for (const fn of heard[state] || []) fn(was);
}
// The engine moves the ball on by itself; this keeps up with it. True when the ball has just died.
const BALL = [PRE_BALL, RUN_UP, IN_FLIGHT, BALL_IN_PLAY, DEAD_BALL], PHASE = { pre: PRE_BALL, runup: RUN_UP, flight: IN_FLIGHT, play: BALL_IN_PLAY, dead: DEAD_BALL };
function follow(sim) {
  let i = BALL.indexOf(flow.state); const n = BALL.indexOf(PHASE[sim.phase]); if (i < 0 || n <= i) return false;
  if (n === BALL.length - 1) to(DEAD_BALL); else while (i < n) to(BALL[++i]);
  return at(DEAD_BALL);
}
// the ball in progress is given up: overs simulated, an innings declared
function giveUp() { if (!at(DEAD_BALL)) to(DEAD_BALL); }
// away from the match altogether, from wherever it was
function leave() { flow.state = IDLE; clearOver(); }
function matchOver() { giveUp(); to(IDLE); page.result(); }
function inningsOver() { giveUp(); to(INNINGS_BREAK); }
// what comes next once the ball is dead, by the game's own clock
function countDown(dt) { if (!G.afterFn) return; G.after -= dt; if (G.after <= 0) { const fn = G.afterFn; G.afterFn = null; fn(); } }

// ---- between overs. The cut to the crowd, the card and the new field all come in the same frame, so nobody is ever seen being moved:
// by the time the picture comes back they have been standing there for a while. The engine is not stepped until then.
// It runs on the game's clock, so a pause holds it. Any key, click or tap ends it, but not in the first moments: that would be
// the last ball's press, arriving late.
const OVER = { sec: 2.5, grace: 0.4, out: 0.22 };
const overs = { on: false, t: 0, ready: null };          // ready: what readyBall() said comes next
function overBreak() {
  const m = G.match; to(OVER_TRANSITION);
  overs.on = true; overs.t = 0;
  G.view.closeUps([]); Hud.strip(null); Hud.clearFx(); Hud.clearTiming(); Gfx.hideLowerThird(); Hud.hint(''); Hud.between(true);
  Hud.overCard(Gfx.overCard(m, Input.touch ? 'Tap to skip' : 'Any key to skip'));
  G.view.sweep(m.overNo + 40 * m.cur); G.world.crowd.react(0.35, 2.2);
  overs.ready = readyBall();
}
function overTick(dt) {
  if (!overs.on) return;
  overs.t += dt; if (overs.t >= OVER.sec - OVER.out) Hud.overCard(null);
  if (overs.t >= OVER.sec) endOver();
}
const endOver = () => startBall(overs.ready);
// Somebody has pressed something. True if that was the end of it
function skipOver() { if (!at(OVER_TRANSITION) || overs.t < OVER.grace) return false; endOver(); return true; }
// whichever way it ends, nothing of it stays behind
function clearOver() { if (!overs.on) return; overs.on = false; overs.ready = null; Hud.overCard(null); Hud.between(false); G.view.sweep(null); }

// ---- the saved match, so a long game can be picked up again
function saveMatch() {
  try {
    if (G.challenge || G.nets || G.academy || G.debut) return;    // practice is never the saved match
    if (G.match && G.match.o.daily) { if (G.state === 'match' && !G.match.done) Records.daily.keep(G.match); return; }          // the Daily Chase has a place of its own
    if (G.state === 'match' && G.match && !G.match.done && !G.match.o.auto) ls.setItem('topofoff.match', JSON.stringify(G.match));
    else ls.removeItem('topofoff.match');
  } catch (e) { /* no storage */ }
}
function savedMatch() {
  try { const j = JSON.parse(ls.getItem('topofoff.match') || 'null'); return j && j.o && j.innings && !j.done ? j : null; } catch (e) { return null; }
}

// ---- match setup
function matchCfg() {
  const f = G.set.format, seed = newSeed();
  return { seed, format: f, overs: G.set.shortOvers, days: G.set.days, dayOvers: G.set.dayOvers, user: G.set.team, opp: G.set.opp,
           difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: G.set.autoRun,
           ground: G.set.ground, versus: G.set.players === 2,
           weather: G.set.weather === 'random' ? pickWeather(seed) : G.set.weather, night: f !== 'test' && !!G.set.night };
}
function quickCfg() {
  return { format: 'short', overs: G.set.overs, user: G.set.team, opp: G.set.opp, difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: G.set.autoRun };
}
function crowdColors() { if (G.match) G.world.props.teams(G.match.teams.user, G.match.teams.ai); if (G.match) G.world.crowd.colors(G.match.teams.user.shirt, G.match.teams.ai.shirt, G.match.teams.user.trim, G.match.teams.ai.trim); }

// ------------------------------------------------------------------ match flow
function dress() { G.view.setFormat(G.match.isTest); G.view.setup(G.match.bowlTeam, G.match.batTeam); G.world.showPatches(G.match.patches, 0); }

function startDemo() {
  leave(); G.state = 'menu'; G.paused = false; G.pick = null; G.last = null;
  const seed = newSeed();
  G.match = new Match({ seed, overs: 20, user: G.set.team, opp: G.set.opp, userBatsFirst: new Toss({ seed }).flip() === 'H', difficulty: 'medium', pitch: G.set.pitch, ground: G.set.ground, auto: true });
  G.sim = newSim(G.match, { preDelay: 0.7 });
  G.world.setConditions('sunny', false); applyGround(G.set.ground); G.world.freshPitch();
  dress(); crowdColors();
  nextBall();
}

// the ground: its size for the physics, and the stadium stretched to match
function applyGround(key) {
  const g = setGround(key || 'standard');
  G.world.setGround(g);
  return g;
}
// Put a match on the ground and bowl the first ball. debut: the three overs of debut.js, as far as they have got
function launch(m, debut) {
  if (G.debut && !debut) page.debut.close();
  G.debut = debut || null; leave(); Input.versus = !!m.o.versus;
  const g = applyGround(m.o.ground);
  if (!m.o.venue && g.key !== 'standard') m.o.venue = g.name + (g.city ? ', ' + g.city : '');
  Sound.init(); Sound.setMuted(!G.set.sound);
  G.state = 'match'; G.paused = false; G.last = null; G.mem = null; G.toss = null; G.replay = null; G.ask = null; G.pick = null;
  $('hud').classList.remove('replaying'); $('h-replay').classList.add('hidden'); $('h-drs').classList.add('hidden'); $('h-ask').classList.add('hidden');
  $('h-note').classList.add('hidden'); G.view.hideTrack();
  page.show(null); Hud.show(true); Hud.closePanel();
  $('touch').classList.toggle('hidden', !Input.touch);
  $('h-sim').classList.toggle('hidden', !!(G.nets || G.challenge || G.debut || m.o.daily));
  G.match = m;
  G.sim = newSim(m);
  G.world.setPitch(m.pitch); G.view.dusty = m.pitch === 'dusty';
  G.world.setConditions(m.weather, m.night);
  dress(); page.layout(); crowdColors();
  Talk.reset(m.rng.fork('talk')); Hud.clearTiming();
  nextBall();
  condNote(m); G.dewSaid = false; G.revSaid = false; G.recorded = false; G.cupShown = false; G.cupNote = ''; G.world.props.cup(null, null, !!finalOf(m)); G.moments = []; G.hat = null;
  if (!G.nets && !G.challenge && !G.academy && !G.debut && m.cur === 0 && m.inn.balls === 0) { pitchReport(m); if (m.userBats && G.sim.phase === 'pre') G.sim.tPhase = -3.4; }         // (the bowler waits at the end of his run until it has been read)
}
// a word about the conditions at the start, and when the dew arrives
function condNote(m) {
  const w = m.weather;
  const t = w === 'overcast' ? 'Overcast: the ball should swing and seam' : w === 'showers' ? 'Light rain about: the ball should swing and seam' : w === 'hazy' ? 'Hot and hazy: little swing, a flat day for batting' : '';
  const n = m.night ? (t ? '. Under lights, the dew may come later' : m.cur ? 'Under lights: the dew comes down after three overs' : 'Day-night: expect dew in the second innings') : '';
  if (t || n) setTimeout(() => { if (G.match === m && G.state === 'match') Hud.toast(t + n, 4.5); }, 2600);
}
// cfg: what kind of match (see matchCfg). Quick play skips the toss and comes straight here.
function startMatch(userBatsFirst, cfg, fromToss) {
  if (!fromToss) { Sound.init(); Sound.play('click'); Voice.hush(); }
  G.academy = null; G.careerNote = null;
  if (!(cfg && cfg.career)) G.careerInfo = null;
  cfg = cfg || quickCfg(); if (!cfg.seed) cfg.seed = newSeed();
  G.challenge = null; G.nets = null;
  launch(new Match(Object.assign({}, cfg, { userBatsFirst })));
  const t = G.match.teams;
  Hud.callout(userBatsFirst ? 'You bat' : 'You bowl', t.user.name + ' v ' + t.ai.name + ', ' + (G.match.isTest ? 'Test match' : G.match.overs + ' overs a side'), 'gold');
  Voice.say(Talk.intro(G.match));                       // said from inside the click, which is what lets a browser speak at all
  saveMatch();
}

// ---- challenges: a match picked up at its sharpest point, with something to achieve
const T20 = { format: 'short', overs: 20 };
const CHALLENGES = [
  { key: 'lastover', name: 'Last over', blurb: 'Twelve to win off the final over, four wickets in hand.', goal: 'win',
    o: Object.assign({ userBatsFirst: false }, T20), sc: { first: 165, runs: 154, wkts: 6, balls: 114, in: [3, 7], inRuns: [48, 4] } },
  { key: 'twoovers', name: 'Two to get home', blurb: 'Twenty needed from the last two overs.', goal: 'win',
    o: Object.assign({ userBatsFirst: false }, T20), sc: { first: 172, runs: 153, wkts: 5, balls: 108, in: [2, 5], inRuns: [61, 12] } },
  { key: 'defend', name: 'Hold your nerve', blurb: 'Bowl the last over with eight to defend.', goal: 'win',
    o: Object.assign({ userBatsFirst: true }, T20), sc: { first: 158, runs: 151, wkts: 6, balls: 114, in: [4, 7], inRuns: [33, 6] } },
  { key: 'chase60', name: 'Forty-five off five', blurb: 'Chase 45 in five overs with all ten wickets.', goal: 'win',
    o: { format: 'short', overs: 5, userBatsFirst: false }, sc: { first: 44, firstWkts: 6 } },
  { key: 'powerplay', name: 'Powerplay blitz', blurb: 'Score 40 in five overs.', goal: 'score', n: 40,
    o: { format: 'short', overs: 5, userBatsFirst: true }, sc: {} },
  { key: 'strike', name: 'Strike bowler', blurb: 'Take three wickets in four overs.', goal: 'wickets', n: 3,
    o: { format: 'short', overs: 4, userBatsFirst: false }, sc: {} },
  { key: 'survive', name: 'Bat out the draw', blurb: 'Survive five overs with two wickets left and the field crowding the bat.', goal: 'survive',
    o: { format: 'short', overs: 5, userBatsFirst: false, fieldPlan: 'attack' }, sc: { first: 400, runs: 0, wkts: 8, balls: 0, in: [6, 9] } },
];
const NETS = [['fast', 'Fast', 7], ['swing', 'Swing', 8], ['off', 'Off spin', 6], ['leg', 'Leg spin', 9], ['mixed', 'Mixed', -1]];
function doneSet() { try { return JSON.parse(ls.getItem('topofoff.done') || '{}') || {}; } catch (e) { return {}; } }
function startChallenge(C) {
  if (!C) return;
  Sound.init(); Sound.play('click'); Voice.hush();
  G.challenge = C; G.nets = null; G.academy = null;
  const o = Object.assign({ seed: newSeed(), user: G.set.team, opp: G.set.opp, difficulty: G.set.difficulty, pitch: 'flat', autoRun: G.set.autoRun }, C.o);
  launch(Match.scenario(o, C.sc));
  Hud.callout(C.name, C.blurb, 'gold');
  $('h-note').textContent = C.blurb; $('h-note').classList.remove('hidden');
  Voice.say(Talk.rejoin(G.match));
}
// has the challenge been settled? returns true (won), false (lost) or null (still going)
function challengeState(res) {
  const C = G.challenge, m = G.match, inn = m.inn, over = res.inningsEnd || res.matchEnd;
  if (C.goal === 'win') return over ? !!(m.done && m.result.winner === 'user') : null;
  if (C.goal === 'survive') return over ? inn.wkts < 10 : null;
  if (C.goal === 'score') return inn.runs >= C.n ? true : over ? false : null;
  return inn.wkts >= C.n ? true : over ? false : null;
}
const ROLES = { bat: ['Batsman', 2], keep: ['Wicketkeeper', 4], all: ['All-rounder', 5], bowl: ['Bowler', 7] };
const BOWL_TYPES = { fast: ['Fast', 'fast', 38, 0.6, 0], swing: ['Swing', 'fast', 35.5, 1.0, 0], medium: ['Medium pace', 'medium', 32.5, 0.75, 0], off: ['Off spin', 'offspin', 23.5, 0, 0.86], leg: ['Leg spin', 'legspin', 22.8, 0, 1.0] };
function careerPlayer(C) {
  const r = C.ratings, bt = BOWL_TYPES[C.bowl];
  const doesBowl = C.role === 'bowl' || C.role === 'all';
  return {
    name: C.name, role: ROLES[C.role][0], hand: C.hand, style: C.role === 'bowl' ? 'Accumulator' : 'Stroke-maker', tempo: 1, vsSpin: 1,
    skill: r.bat, power: r.power,
    bowl: doesBowl ? { type: bt[1], label: (C.arm < 0 ? 'Left-arm ' : '') + bt[0].toLowerCase(), pace: r.pace, skill: r.bowl, swing: bt[3], spin: bt[4], arm: C.arm } : null, noBowl: !doesBowl,
  };
}
// the sides: the player's own (domestic A side or the full national side) and an opponent
function careerTeams(C, oppKey) {
  const nat = Teams.TEAMS.find((t) => t.key === C.country && !t.squad) || Teams.TEAMS[0];
  const slot = C.role === 'bowl' ? ({ fast: 7, swing: 8, medium: 10, off: 6, leg: 9 }[C.bowl]) : C.role === 'all' ? (C.bowl === 'off' || C.bowl === 'leg' ? 6 : 5) : ROLES[C.role][1];
  const shift = (n, k) => n.replace(/^([A-Z])\./, (m, c) => String.fromCharCode(65 + (c.charCodeAt(0) - 65 + k) % 26) + '.');
  const aSide = (t, key) => ({ key, name: t.name + ' A', shirt: t.trim, trim: t.shirt, skin: t.skin, career: true, names: t.names.map((n) => shift(n, 7)), rate: { bat: t.rate.bat - 8, bowl: t.rate.bowl - 8, field: t.rate.field - 6 } });
  const intl = C.level === 'international';
  const mine = Object.assign(intl ? JSON.parse(JSON.stringify(nat)) : aSide(nat, 'CRA'), { key: 'CRM', career: true, insert: { slot, player: careerPlayer(C) } });
  if (intl) mine.name = nat.name;
  Teams.register(mine);
  const ot = Teams.TEAMS.find((t) => t.key === oppKey);
  Teams.register(intl ? Object.assign(JSON.parse(JSON.stringify(ot)), { key: 'CRO', career: true }) : aSide(ot, 'CRO'));
  return { slot, id: 'CRM' + slot };
}
// is the next ball one the career player is in? if not, play moves on without him
function careerFocus(m) {
  const ci = G.careerInfo;
  if (!ci) return true;
  const inn = m.inn;
  if (inn.side === 'user') return !!inn.bat[inn.striker] && inn.bat[inn.striker].name === ci.name;
  return inn.bowler === ci.id;
}
// the captain gives the career bowler every other over while he has overs left
function careerBowler(m) {
  const ci = G.careerInfo, opts = m.bowlerOptions();
  const me = opts.find((b) => b.id === ci.id && b.ok);
  if (me && m.overNo % 2 === (m.inn.side === 'ai' ? 0 : 1)) return me.id;
  const others = opts.filter((b) => b.ok && b.id !== ci.id);
  return others.length ? m.suggestBowler(m.rng) === ci.id ? others[0].id : m.suggestBowler(m.rng) : opts.find((b) => b.ok).id;
}

// ---- the academy: short lessons, each with one thing to do
const LESSONS = [
  { key: 'timing', name: 'Timing', mode: 'nets', bowl: 'fast', need: 3, text: 'Play three shots with <b>Perfect</b> timing. Hold a direction and press S, or tap Stroke, as the ball arrives at you, not when it is bowled.',
    check: (o) => o.shot && o.shot.kind === 'hit' && o.shot.label === 'Perfect' },
  { key: 'place', name: 'Placement', mode: 'nets', bowl: 'swing', need: 4, text: 'Hold a direction as you play. Hit <b>two through the off side and two through the leg side</b>.',
    check: (o, L) => { if (!o.shot || o.shot.kind !== 'hit' || !o.hitTo) return false; const off = o.hitTo.x * (o.mir || 1) > 2, leg = o.hitTo.x * (o.mir || 1) < -2; if (off && (L.off || 0) < 2) { L.off = (L.off || 0) + 1; return true; } if (leg && (L.leg || 0) < 2) { L.leg = (L.leg || 0) + 1; return true; } return false; } },
  { key: 'loft', name: 'Going aerial', mode: 'nets', bowl: 'off', need: 2, text: 'Press D, or tap Loft, to hit over the top. <b>Clear the infield twice.</b> Get to the pitch of the ball first.',
    check: (o) => o.shot && o.shot.kind === 'hit' && o.shot.type === 'loft' && o.hitTo && Math.hypot(o.hitTo.x, o.hitTo.z - 9) > 33 },
  { key: 'sweep', name: 'The sweep', mode: 'nets', bowl: 'off', need: 2, text: 'Against the spinner, press W, or tap Sweep, as the ball lands. <b>Score off the sweep twice.</b> Hold left or right for the reverse.',
    check: (o) => o.shot && o.shot.sweep && o.bat > 0 },
  { key: 'run', name: 'Running', mode: 'run', bowl: 'mixed', need: 6, text: 'You call the runs now. After the shot, press S to run and A to send him back. <b>Take six runs.</b>',
    check: (o) => (!o.boundary && o.bat > 0 ? o.bat : 0) },
  { key: 'line', name: 'Line and length', mode: 'bowl', need: 4, text: 'Move the target with the arrows, then S to run in and S again in the green. <b>Bowl four dot balls.</b>',
    check: (o) => o.legal && o.total === 0 },
  { key: 'wicket', name: 'Take a wicket', mode: 'bowl', need: 1, text: 'Mix it up: the delivery wheel (1 to 5), yorkers and bouncers from the length list. <b>Get a batsman out.</b>',
    check: (o) => !!o.wicket },
];
function acadDone() { try { return JSON.parse(ls.getItem('topofoff.academy') || '{}') || {}; } catch (e) { return {}; } }
function startLesson(L) {
  if (!L) return;
  Sound.init(); Sound.play('click'); Voice.hush();
  G.academy = { L, n: 0 };
  if (L.mode === 'bowl') {
    G.nets = null; G.challenge = null;
    launch(new Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: false, difficulty: 'easy', pitch: 'flat', autoRun: true, noRain: true }));
  } else {
    G.challenge = null; G.nets = { type: L.bowl, balls: 0, middled: 0, early: 0, late: 0, missed: 0, edged: 0, left: 0 };
    launch(new Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: true, difficulty: 'easy', pitch: 'flat', autoRun: L.mode !== 'run', noRain: true }));
    $('h-note').classList.add('hidden');
  }
  Hud.callout('Academy', L.name, 'gold');
  lessonCard();
}
function lessonCard() {
  const A = G.academy, el = $('h-lesson');
  if (!A) { el.classList.add('hidden'); return; }
  el.innerHTML = '<b>' + A.L.name + '</b><span>' + A.L.text + '</span><div class="pg">' + Array.from({ length: A.L.need }, (_, i) => '<i class="' + (i < A.n ? 'on' : '') + '"></i>').join('') + '</div>';
  el.classList.remove('hidden');
}
// after each ball: did that count? returns true if the lesson is finished
function lessonBall(o) {
  const A = G.academy;
  if (!A) return false;
  const r = A.L.check(o, A);
  if (r) { A.n = Math.min(A.L.need, A.n + (r === true ? 1 : r)); Sound.play('click'); lessonCard(); }
  return A.n >= A.L.need;
}

// ---- the nets: nothing counts, and every ball tells you how the timing was
function startNets(type) {
  Sound.init(); Sound.play('click'); Voice.hush();
  G.challenge = null; G.academy = null; G.nets = { type, balls: 0, middled: 0, early: 0, late: 0, missed: 0, edged: 0, left: 0 };
  launch(new Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: true, difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: true }));
  Hud.callout('Nets', 'Batting practice. Nothing here counts', 'gold');
  netsNote();
}
function netsBowler() {
  const N = G.nets, m = G.match, row = NETS.find((n) => n[0] === N.type) || NETS[4];
  const idx = row[2] >= 0 ? row[2] : [7, 8, 6, 9, 10, 5][m.overNo % 6];
  return m.bowlTeam.players[idx].id;
}
function netsNote() {
  const N = G.nets, el = $('h-note');
  el.innerHTML = 'Nets &middot; <b>' + N.balls + '</b> balls &middot; middled <b>' + N.middled + '</b> &middot; early ' + N.early + ' &middot; late ' + N.late + ' &middot; missed ' + N.missed;
  el.classList.remove('hidden');
}
// what the stroke was like, in words and hundredths of a second
function netsBall(o) {
  const N = G.nets, sh = o.shot;
  N.balls++;
  let msg;
  if (!sh) { N.left++; msg = 'Left alone'; }
  else {
    const ms = Math.round(Math.abs(sh.dt || 0) * 100) / 100, when = sh.dt < 0 ? 'early' : 'late';
    const off = sh.label === 'Perfect' ? 'Timing spot on' : cap(when) + ' by ' + ms.toFixed(2) + ' s';
    if (sh.label !== 'Perfect') N[when]++;
    if (sh.kind === 'miss') { N.missed++; msg = 'Missed it. ' + (sh.why === 'reach' ? 'Wrong stroke for that ball' : sh.why === 'no direction' ? 'Hold a direction for one that wide, or at the body' : off); }
    else if (sh.kind === 'edge') { N.edged++; msg = sh.edge + '. ' + (sh.why === 'no direction' ? 'Hold a direction for one like that' : sh.skied ? 'Wrong ball to hit in the air' : off); }
    else { if (sh.label === 'Perfect') N.middled++; msg = sh.shot + '. ' + off; }
  }
  if (o.wicket) msg += '. That would have been out, ' + o.wicket.how;
  Hud.toast(msg, 3);
  netsNote();
}

// ---- simulating: the computer plays both sides until the point asked for
function simulate(mode) {
  const m = G.match, sim = G.sim;
  if (!m || m.done || noSim()) return;
  const inn = m.inn, name = m.batTeam.name, r0 = inn.runs, w0 = inn.wkts, b0 = inn.balls;
  let res = null, overs = 0, n = 0;
  m.autoPlay = true;
  try {
    while (n++ < 4000) {
      if (m.needBowler) m.setBowler(m.o.career && m.inn.side === 'ai' && G.careerInfo ? careerBowler(m) : m.suggestBowler(m.rng));
      if (mode === 'focus' && careerFocus(m)) break;
      sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
      let g = 0;
      while (sim.phase !== 'dead' && g++ < 200000) sim.update(1 / 60);
      sim.events.length = 0;
      const o = sim.outcome;
      res = m.apply(o);
      if (res.inningsEnd || res.matchEnd || res.rain) break;
      if (mode === 'wicket' && o.wicket) break;
      if (res.overEnd && (mode === 'over' || (mode === 'five' && ++overs >= 5))) break;
    }
  } finally { m.autoPlay = false; }
  G.paused = false; G.pick = null; G.last = null; G.mem = null;
  giveUp(); G.afterFn = null; G.show = null; Hud.strip(null); Hud.clearWipe();               // the ball just simulated is already in the book
  Hud.closePanel(); page.layout(); page.scoreboard(); Hud.update(m, null);
  const balls = inn.balls - b0;
  if (mode === 'focus') { if (balls) Hud.toast('Play moves on: ' + name + ' ' + inn.runs + '-' + inn.wkts, 2.6); }
  else Hud.toast('Simulated ' + (balls === 6 ? 'the over' : balls > 6 ? m.oversText(balls) + ' overs' : balls + (balls === 1 ? ' ball' : ' balls')) + ': ' + name + ' ' + (inn.runs - r0) + ' runs, ' + (inn.wkts - w0) + (inn.wkts - w0 === 1 ? ' wicket' : ' wickets'), 5);
  saveMatch();
  if (res && res.matchEnd) matchOver();
  else if (res && res.inningsEnd) inningsOver();
  else if (res && res.rain) rainBreak(res.rain, () => nextBall());
  else { nextBall(); if (mode !== 'focus') { Voice.hush(); Voice.say(Talk.rejoin(m)); } }
}

// ---- the toss
function startToss(cfgIn) {
  const cfg = cfgIn || matchCfg(); if (!cfg.seed) cfg.seed = newSeed();
  const a = Teams.build(cfg.user), b = Teams.build(cfg.opp);
  leave(); G.state = 'toss'; G.paused = false;
  G.toss = { cfg, a, b, luck: new Toss(cfg), stage: '', t: 0, call: '', side: '', userBats: true };
  Hud.show(false); Hud.closePanel();
  applyGround(cfg.ground);
  G.view.tossSetup(a, b); { const fin = finalOf(cfg); G.world.props.cup(fin ? { x: -5.9, z: 0, yaw: -Math.PI / 2 } : null, fin && [fin[0], 'Final']); }
  G.world.setConditions(cfg.weather || 'sunny', !!cfg.night && cfg.format !== 'test');
  G.world.props.teams(a, b); G.world.crowd.colors(a.shirt, b.shirt, a.trim, b.trim); G.world.crowd.react(0.6, 5);
  const f = FORMATS[cfg.format];
  $('t-kick').textContent = a.name + ' v ' + b.name + ' · ' + (cfg.format === 'short' ? cfg.overs + ' overs' : f.name);
  page.show('toss'); tossStage('call');
  Talk.reset(makeRng(cfg.seed).fork('walk')); Voice.hush(); Voice.say(Talk.walkOut());
}
function tossStage(stage) {
  const T = G.toss, text = $('t-text'), btns = $('t-btns'), coin = $('t-coin');
  T.stage = stage;
  if (stage === 'call') {
    coin.classList.remove('spin'); coin.style.setProperty('--rest', '0deg');
    text.textContent = 'The captains are in the middle and the coin is going up. Your call.';
    btns.innerHTML = '<button class="plate" data-call="H" data-auto="1">Heads</button><button class="plate" data-call="T">Tails</button>';
  } else if (stage === 'flip') {
    T.side = T.luck.flip();
    coin.style.setProperty('--rest', (T.side === 'H' ? 1800 : 1980) + 'deg');
    void coin.offsetWidth; coin.classList.add('spin');
    text.textContent = (T.call === 'H' ? 'Heads' : 'Tails') + ' is the call…';
    btns.innerHTML = ''; T.t = 2.45;
  } else if (stage === 'result') {
    const name = T.side === 'H' ? 'Heads' : 'Tails', won = T.side === T.call;
    G.world.crowd.react(0.45, 2.5);
    if (won) {
      text.innerHTML = name + ' it is. <b>You win the toss.</b> What will you do?';
      btns.innerHTML = '<button class="plate leather" data-bat="1" data-auto="1">Bat first</button><button class="plate leather" data-bat="0">Bowl first</button>';
    } else if (T.cfg.versus) {
      // two players: the other player has won it and chooses
      text.innerHTML = name + '. <b>' + esc(T.b.name) + ' (player 2) win the toss.</b> What will they do?';
      btns.innerHTML = '<button class="plate leather" data-bat="0" data-auto="1">' + esc(T.b.name) + ' bat first</button><button class="plate leather" data-bat="1">' + esc(T.b.name) + ' bowl first</button>';
    } else {
      const aiBats = T.luck.aiBats();
      T.userBats = !aiBats;
      text.innerHTML = name + '. <b>' + esc(T.b.name) + ' win the toss</b> and will ' + (aiBats ? 'bat' : 'bowl') + ' first.';
      btns.innerHTML = '<button class="plate leather" data-go="1" data-auto="1">' + (aiBats ? 'Take the field' : 'Pad up') + '</button>';
      Voice.say(Talk.toss(T.b.name, aiBats ? 'bat' : 'bowl'));
    }
  }
  const b = btns.querySelector('[data-auto]');
  if (b) setTimeout(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }, 30);
}
function tossPick(d) {
  const T = G.toss;
  if (!T) return;
  Sound.play('click');
  if (T.stage === 'call' && d.call) { T.call = d.call; tossStage('flip'); }
  else if (T.stage === 'result' && d.bat !== undefined) { T.userBats = d.bat === '1'; Voice.say(Talk.toss(T.a.name, T.userBats ? 'bat' : 'bowl')); startMatch(T.userBats, T.cfg, true); }
  else if (T.stage === 'result' && d.go) startMatch(T.userBats, T.cfg, true);
}
function tossTick(dt) {
  const T = G.toss;
  if (T.stage === 'flip') { T.t -= dt; if (T.t <= 0) tossStage('result'); }
}

function resumeMatch(j) {
  if (j.o && j.o.career) { const C = loadCareer(); if (C) { const info = careerTeams(C, j.o.careerOpp || 'AUS'); G.careerInfo = { id: info.id, name: C.name }; } }
  if (G.debut) page.debut.close();
  if (j.o && !j.o.seed) j.o.seed = newSeed();                    // saved by an older version of the game
  G.match = Match.fromJSON(j);
  const m = G.match;
  applyGround(m.o.ground); Input.versus = !!m.o.versus;
  if (m.next && !m.next.end) m.startNextInnings(!!m.next.followOn && m.next.followOn.by === 'ai' && m.aiFollowOn());   // saved at an innings break
  leave(); G.state = 'match'; G.paused = false; G.toss = null;
  page.show(null); Hud.show(true); Hud.closePanel();
  $('touch').classList.toggle('hidden', !Input.touch);
  Talk.reset(m.rng.fork('talk'));
  G.sim = newSim(m);
  G.world.setPitch(m.pitch); G.view.dusty = m.pitch === 'dusty';
  G.world.setConditions(m.weather, m.night);
  dress(); page.layout(); crowdColors(); $('h-sim').classList.toggle('hidden', noSim()); page.daily.note();
  nextBall();
}

function toMenu() {
  if (G.debut) page.debut.close();
  leave(); G.state = 'menu'; G.paused = false; G.pick = null; G.toss = null; G.replay = null; G.ask = null; G.challenge = null; G.nets = null; G.academy = null;
  $('h-lesson').classList.add('hidden');
  $('hud').classList.remove('replaying', 'cine', 'cutaway'); G.show = null; Hud.strip(null); Hud.clearWipe(); G.view.closeUps([]); G.view.hideTrack(); $('h-report').classList.add('hidden');
  Voice.hush(); Talk.reset();
  Hud.show(false); Hud.closePanel(); Hud.hideMeter(); Hud.hideDeliveries(); Gfx.hideLowerThird();
  $('touch').classList.add('hidden');
  G.world.props.cup(null); G.world.props.covers(false); $('rain').classList.add('hidden'); startDemo(); page.show('home');
}

// The next ball, in two parts: everybody to his place, and then on with it. Between overs there is a card in front of the first part.
function nextBall() { startBall(readyBall()); }
// Who bowls, where everybody stands, and what the pitch and the ball look like by now. Returns how it goes on: 'ball'; 'pick' when
// the player has a bowler to choose; 'away' when a career's next balls are other people's.
function readyBall() {
  const m = G.match, sim = G.sim; Input.setTouchEffort(false);
  m.manualField = G.set.fielding === 'manual' && !G.debut;
  if (m.o.career && G.careerInfo && G.state === 'match' && !m.done) {
    // the career player only plays his own balls: everything else goes by quickly
    if (m.needBowler) m.setBowler(m.inn.side === 'ai' ? careerBowler(m) : m.suggestBowler(m.rng));
    if (!careerFocus(m)) return 'away';
  }
  if (G.nets && m.needBowler) m.setBowler(netsBowler());
  if (G.debut && m.needBowler) m.setBowler(page.debut.bowler(m));
  if (m.needBowler) {
    if (m.userBowls) {
      // set the field with a likely bowler so the ground is not empty behind the panel
      const sug = m.suggestBowler(), had = !!m.inn.bowl[sug];
      m.setBowler(sug);
      sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
      m.inn.bowler = null; if (!had) delete m.inn.bowl[sug];
      G.view.setFlip(m.overNo % 2 === 1); G.view.newBall(); G.view.setBall(m.ballCondition); G.world.showPatches(m.patches, 0); G.world.wear.catchUp(null, m.footwork); G.view.hideMarker();
      page.scoreboard();
      return 'pick';
    }
    m.setBowler(m.suggestBowler(m.rng));
  }
  const ctx = m.ballCtx(); if (G.debut) page.debut.ball(m, ctx);
  sim.cfg.diff = m.simDiff();
  sim.newBall(ctx);
  if (m.userBowls && G.mem && G.mem.id === m.inn.bowler) { sim.aim.x = G.mem.x; sim.aim.z = G.mem.z; sim.setVar(G.mem.v); }
  G.view.setFlip(m.overNo % 2 === 1);
  G.view.newBall(); G.view.setBall(m.ballCondition);
  { const f = m.footwork, now = f[f.length - 1]; if (now && sim.around) now[1] = -now[1]; G.world.wear.catchUp(null, f); }              // his feet, once an over (round the wicket he comes down the other side)
  G.after = 0; G.afterFn = null; G.frozen = false; G.reviewed = false; G.show = null;
  clearRecording();
  page.scoreboard();
  if (G.state === 'match') Hud.update(m, G.last);
  return 'ball';
}
function startBall(what) {
  const m = G.match;
  if (what === 'away') { simulate('focus'); return; }
  to(PRE_BALL);
  if (what === 'pick') { Hud.update(m, null); Hud.hint(''); Hud.hideMeter(); Hud.hideDeliveries(); page.pickBowler(); return; }
  if (G.state !== 'match') return;
  if (!G.nets && !G.debut && m.inn.bowler && m.inn.over.length === 0 && G.lastCardBowler !== m.cur + ':' + m.overNo) {
    G.lastCardBowler = m.cur + ':' + m.overNo;
    const bp = m.bowlerPlayer(), fig = m.inn.bowl[bp.id];
    if (!fig.balls) setTimeout(() => { if (G.match === m && at(PRE_BALL, RUN_UP) && $('h-report').classList.contains('hidden')) Gfx.lowerThird(Gfx.bowlerCard(m.bowlTeam, bp, fig), 4); }, 300);
  }
  page.bowlUi();
  // a word of coaching the first time each discipline comes up
  const down = G.view.camAxes(viewCtx()).fz > 0;
  if (!G.debut && m.userBats && !G.coach.bat) { G.coach.bat = true; Hud.toast((G.newCam ? Input.touch ? 'New camera. ' : 'New camera, behind the bowler (C changes it). ' : Input.touch ? 'Tap Stroke as the ball pitches. ' : 'Press S as the ball pitches. ') + (Input.touch ? 'Push the stick' : 'Hold an arrow') + ' the way you want it to go' + (down ? ': down is straight, back past the bowler.' : ': up is straight.'), 7); G.newCam = false; }
  else if (!G.debut && m.userBowls && !G.coach.bowl) { G.coach.bowl = true; Hud.toast(Input.touch ? 'The stick moves the target. Tap Bowl to run in, and again to let it go.' : 'Arrows move the target. S to run in, S again to let it go.', 6); }
}

// is this match a final? What the plaque under the cup says
function finalOf(m) {
  const o = m && (m.o || m), T = o && o.tourFx !== undefined ? loadTour() : o && o.leagueFx !== undefined ? loadLeague() : null, f = T && T.fixtures[o.tourFx !== undefined ? o.tourFx : o.leagueFx];
  return f && f.stage === 'final' ? [(o.tourFx !== undefined ? T.name : 'Top of Off League').replace(/ \d{4}$/, ''), 'Champions'] : null;
}

// ---- a decision the player might want looked at again
function askReview(text, left, yes, no) {
  G.ask = { t: 7, yes, no };
  $('h-ask').innerHTML = '<p>' + text + '</p><div class="btns"><button class="plate leather" data-a="yes">Review <kbd>R</kbd></button><button class="plate" data-a="no">Play on</button></div>' +
    '<p class="lede fine">' + left + (left === 1 ? ' review' : ' reviews') + ' left this innings</p><div class="bar"><i id="h-ask-bar" style="width:100%"></i></div>';
  $('h-ask').classList.remove('hidden');
  Hud.hint('');
}
function askAnswer(yes) {
  const A = G.ask;
  if (!A) return;
  G.ask = null; $('h-ask').classList.add('hidden');
  Sound.play('click');
  (yes ? A.yes : A.no)();
}
function askTick(dt) {
  const A = G.ask;
  A.t -= dt;
  const bar = $('h-ask-bar'); if (bar) bar.style.width = clamp(A.t / 7 * 100, 0, 100) + '%';
  if (A.t <= 0) askAnswer(false);
}
// An LBW shout has been answered by the umpire. Either side may send it upstairs if it has a review left.
function reviewGate(o, next) {
  const m = G.match, L = o.lbw, inn = m.inn, given = L.given;
  const side = given ? inn.side : (inn.side === 'user' ? 'ai' : 'user');        // who the decision went against
  const key = given ? 'bat' : 'field';
  if (inn.reviews[key] <= 0 || REC.snaps.length < 12 || recT('pad') === null) { next(); return; }
  to(REVIEW);
  const go = () => {
    const final = L.verdict === 'call' ? given : L.verdict === 'out', overturned = final !== given;
    if (L.verdict !== 'call' && !overturned) inn.reviews[key]--;               // a failed review is lost
    G.reviewed = true;
    Voice.say(Talk.say('reviewAsk', { who: m.teams[side].name }));
    trackReplay(L, { final, overturned }, () => {
      if (overturned && final) {
        // out after all: the ball was dead the moment it hit the pad, so nothing run after it counts
        o.wicket = { how: 'lbw', id: L.batId, name: L.batName, fielder: null, keeper: false, cb: false };
        o.bat = o.b = o.lb = 0; o.boundary = 0; o.total = o.wd + o.nb;
        for (const id in o.starts) o.ends[id] = o.starts[id];
        G.view.signal('out'); Sound.play('cheer', true); G.world.crowd.react(0.9, 3);
      } else if (overturned) { o.wicket = null; Hud.callout('Not out', 'Decision overturned', 'gold'); }
      if (overturned && side === 'user') Records.unlock('drsWin');
      next();
    });
  };
  if (side === 'user') askReview(given ? 'Given <b>out</b>, leg before. Send it upstairs?' : 'Not out, says the umpire. Review it?', inn.reviews[key], go, next);
  else {
    if (m.aiReviews(L)) { Hud.toast(m.teams[side].name + ' review the decision', 2.6); go(); } else next();
  }
}

// ---- the third umpire: a close run-out goes upstairs, square on, frame by frame
function tvGate(o, next) {
  const tv = o.tv, m = G.match;
  let when = null;
  for (const x of REC.events) if (x.e.type === 'stumps' && x.e.runout) when = x.T;
  if (when === null) { next(); return; }
  // held at the very moment the bails went, to the centimetre he is judged by (the recording has only one picture in every few hundredths)
  let hold = when, best = 9; const S = REC.snaps;
  if (tv.i !== undefined) for (let k = 1; k < S.length; k++) { const a = S[k - 1], b = S[k]; if (Math.abs(b.T - when) > 0.07) continue; const p = a.bats[tv.i].z, q = b.bats[tv.i].z, u = Math.abs(q - p) < 1e-6 ? 1 : clamp((tv.z - p) / (q - p), 0, 1), d = Math.abs(p + (q - p) * u - tv.z) * 10 + Math.abs(a.T + (b.T - a.T) * u - when); if (d < best) { best = d; hold = a.T + (b.T - a.T) * u; } }
  to(REVIEW); G.reviewed = true;
  Voice.say(Talk.say('tvAsk'));
  let shown = 0;
  startReplay({ cam: tv.end > 0 ? 'tvS' : 'tvN', title: 'Third umpire', from: when - 1.5, to: when + 2, keys: [when], freeze: hold, fire: when, pin: tv.i === undefined ? null : tv,
    onFreeze: () => { $('h-drs').innerHTML = '<h4>Third umpire</h4><div class="r"><span>Run out</span><b class="a">Checking</b></div><small>' + tv.name + '</small>'; $('h-drs').classList.remove('hidden'); },
    onPost: (R, t) => {
      if (t > 1.8 && !shown) {
        shown = 1;
        $('h-drs').innerHTML = '<h4>Third umpire</h4><div class="dec ' + (tv.out ? 'out' : 'not') + '">' + (tv.out ? 'Out' : 'Not out') + '</div><small>' + (tv.out ? 'Short of his ground by ' : 'Home by ') + Math.max(1, Math.round(Math.abs(tv.margin) * 100)) + ' cm</small>';
        Sound.play(tv.out ? 'cheer' : 'click', tv.out); G.world.crowd.react(tv.out ? 0.9 : 0.4, 2);
        if (tv.out && m.userBowls === false && m.inn.side === 'ai') Records.unlock('tvOut');
      }
      return t < 4.2;
    } }, () => { o.tvShown = true; next(); });
}

// ---- presentation: the pitch report before the first ball, the player of the match after the last
function parScore(m) {
  const p = { flat: 0.6, green: -0.7, dusty: -0.3 }[m.pitch] || 0, w = { overcast: -0.5, showers: -0.5, hazy: 0.3 }[m.weather] || 0;
  if (m.isTest) return Math.round((m.dayOvers * Math.min(2, m.days) * 0.5 * (3.2 + p * 0.5 + w * 0.5)) / 10) * 10;
  const rate = (m.overs <= 20 ? 8.0 + (20 - m.overs) * 0.08 : 5.6) + p + w;
  return Math.round(rate * m.overs / 5) * 5;
}
function pitchReport(m) {
  const el = $('h-report');
  const pitch = { flat: 'Hard and flat. True bounce, runs on offer from ball one.', green: 'A green tinge. The seamers will get movement early on.', dusty: 'Dry and cracked already. It will grip and turn, more as the match goes on.' }[m.pitch] || '';
  const sky = { sunny: 'Clear and sunny', golden: 'Low evening sun, long shadows', overcast: 'Heavy cloud overhead: swing bowling weather', showers: 'Light rain about and the lights are on: the ball will swing', hazy: 'Hot and hazy, little in the air' }[m.weather] || 'Sunny';
  el.innerHTML = '<h3>Pitch <span>report</span></h3><div class="vn">' + (m.o.venue ? m.o.venue + ' &middot; ' : '') + m.teams.user.name + ' v ' + m.teams.ai.name + '</div>' +
    '<dl><dt>Surface</dt><dd>' + pitch + '</dd><dt>Conditions</dt><dd>' + sky + (m.night ? ', under lights. Dew later on.' : '.') + '</dd>' +
    (m.o.rainPlan ? '<dt>Forecast</dt><dd>Showers about. We may lose some overs.</dd>' : '') + '</dl>' +
    '<div class="par">' + (m.isTest ? 'A good first-innings score: ' : 'Par score: ') + parScore(m) + '</div>';
  el.classList.remove('hidden');
  clearTimeout(G.reportT);
  G.reportT = setTimeout(() => el.classList.add('hidden'), 6500);
}

// ---- achievements, checked ball by ball
function ballAchievements(o, res, m, sIdx, sBefore) {
  const A = Records, inn = res.inningsEnd ? m.innings[m.cur] : m.inn;
  const mine = (inn.side === 'user');
  if (mine) {
    const b = inn.bat[sIdx];
    if (b && sBefore < 50 && b.runs >= 50) A.unlock('fifty');
    if (b && sBefore < 100 && b.runs >= 100) A.unlock('hundred');
    if (o.boundary === 6 && res.inningsEnd && !m.isTest && inn.balls >= m.overs * 6) A.unlock('lastBallSix');
    if (o.boundary === 6 && o.shot && o.shot.reverse) A.unlock('reverseSix');
    if (o.boundary && o.bat && o.shot && o.shot.scoop) A.unlock('scoopFour');
    const chips = res.overEnd ? (inn.overs[inn.overs.length - 1] || {}).chips || [] : inn.over;
    if (chips.filter((c) => c.k === 'six').length >= 3) A.unlock('threeSixes');
  } else {
    const lastId = res.overEnd ? (inn.overs[inn.overs.length - 1] || {}).bowlerId : inn.bowler;
    const f = lastId && inn.bowl[lastId];
    if (f && f.wkts >= 5) A.unlock('fiveFor');
    if (o.wicket && o.wicket.how !== 'run out') { G.hat = G.hat && G.hat.id === lastId ? { id: lastId, n: G.hat.n + 1 } : { id: lastId, n: 1 }; if (G.hat.n >= 3) A.unlock('hattrick'); }
    else if (o.legal || o.wide || o.noBall) { if (!(o.wide || o.noBall) && G.hat && G.hat.id === lastId) G.hat = null; }
    if (res.overEnd) { const ov = inn.overs[inn.overs.length - 1]; if (ov && ov.runs === 0 && ov.chips.every((c) => c.k === 'dot' || c.k === 'wkt')) A.unlock('maiden'); }
    if (o.wicket && o.wicket.how === 'bowled' && o.pitchAt && o.pitchAt.z > F.STUMP_Z - 2.2) A.unlock('yorkerBowled');
    if (o.wicket && o.wicket.how === 'run out' && G.sim.userCtl) A.unlock('runOut');
  }
}

// The ball is dead. Before it goes in the book: does anybody want it looked at again?
function ballOver() {
  const o = G.sim.outcome, L = o.lbw;
  const book = () => { if (at(REVIEW)) to(DEAD_BALL); finishBall(o); };
  if (G.debut) book();
  else if (G.state === 'match' && !G.nets && L && (L.given || L.close) && !o.wide) reviewGate(o, book);
  else if (G.state === 'match' && !G.nets && o.tv && REC.snaps.length > 20) tvGate(o, book);
  else book();
}
// Rain: the covers come on, the overs go, and perhaps the target changes
function rainBreak(r, next) {
  const m = G.match;
  $('rain').classList.remove('hidden'); G.world.setConditions('rain', m.night); if (!m.night) G.world.wake(); G.world.crowd.react(0.2, 2);
  Hud.callout('Rain stops play', '', '');
  Voice.say(Talk.say('rain'));
  // the players are off and the covers on, seen from up in the corner of the ground
  // (by the game's own clock, not the wall's: a pause has to hold it, and going back to the menu has to call it off)
  G.after = 1.3; G.afterFn = () => { G.world.props.covers(true); G.view.closeUps([{ kind: 'ground', a: 0.62, low: true, dur: 1e6 }]); G.after = 4.2; G.afterFn = notice; };
  const notice = () => {
    const t = m.cur === 0 ? 'The innings is cut to <b>' + r.overs + ' overs</b> a side. The side batting second will have a target set by DLS.'
      : m.batTeam.name + ' now need <b>' + (r.target - m.inn.runs) + '</b> from ' + (r.overs * 6 - m.inn.balls) + ' balls. Revised target <b>' + r.target + '</b> in ' + r.overs + ' overs (DLS).';
    G.frozen = true;
    Hud.panel('<h2>Rain <span>stops play</span></h2><p class="lede">' + r.lost + (r.lost === 1 ? ' over' : ' overs') + ' lost. ' + t + '</p><div class="btns"><button class="plate leather" data-auto="1" data-p="go">Play resumes</button></div>');
    page.layout();
    $('panel-in').onclick = (e) => {
      if (!e.target.closest('[data-p="go"]')) return;
      Sound.play('click'); Hud.closePanel(); page.layout(); G.frozen = false; G.world.props.covers(false); G.view.closeUps([]); G.view.cam.cut = true;
      $('rain').classList.add('hidden'); G.world.setConditions(m.weather, m.night); saveMatch();
      Hud.update(m, null); next();
    };
  };
}

function finishBall(o) {
  const m = G.match, live = G.state === 'match';
  const sIdx = m.inn.striker, sBefore = m.inn.bat[sIdx].runs, innBefore = m.inn;
  if (live && !G.debut) G.ballsSeen = (G.ballsSeen || 0) + 1;
  if (G.nets) {
    // in the nets a wicket is only a lesson
    netsBall(o);
    if (o.wicket) { o.wicket = null; for (const id in o.starts) o.ends[id] = o.starts[id]; }
  }
  const res = m.apply(o);
  page.scoreboard(); if (G.debut) page.debut.done(o);
  if (live && !G.nets) { Voice.say(Talk.onBall(o, res, m, G.sim)); saveMatch(); }
  if (!live) {
    G.after = o.wicket ? 2.4 : 1.3;
    G.afterFn = () => {
      if (res.matchEnd) { startDemo(); return; }
      if (res.inningsEnd) { m.startNextInnings(m.aiFollowOn()); dress(); }
      nextBall();
    };
    return;
  }
  Hud.update(m, G.last); Hud.hint('watch'); Hud.hideMeter(); Hud.hideDeliveries(); G.view.hideMarker();
  const shot = o.shot && o.shot.kind !== 'miss' ? o.shot.shot : '';
  const kit = { kit: m.batTeam.shirt, trim: m.batTeam.trim };
  if (o.wicket) {
    const how = { caught: o.wicket.keeper ? 'Caught behind' : o.wicket.cb ? 'Caught and bowled' : 'Caught', bowled: 'Bowled', stumped: 'Stumped', lbw: 'LBW', 'run out': 'Run out', 'hit wicket': 'Hit wicket' }[o.wicket.how] || 'Out';
    const slow = cutaways() && !G.reviewed && /bowled|stumped|run out|hit wicket/.test(o.wicket.how);          // let the bails be seen to go before the banner covers them
    if (cutaways()) later(slow ? 0.6 : 0.1, () => Hud.strip('out', { word: 'Wicket', text: '<strong>' + res.wicket.name + '</strong> ' + res.wicket.text, right: res.wicket.runs + '<small>(' + res.wicket.balls + ')</small>' }, 4.2));
    else later(slow ? 1.0 : 0, () => Hud.fx(o.wicket.how === 'run out' ? 'runout' : 'out', { how, sub: '<b>' + res.wicket.name + '</b> &nbsp;' + res.wicket.text + ' &nbsp;<b>' + res.wicket.runs + '</b> (' + res.wicket.balls + ')' }));
  }
  else if (o.boundary && cutaways()) { const six = o.boundary === 6, b = innBefore.bat[sIdx]; Hud.strip(six ? 'six' : 'four', Object.assign({ word: six ? 'Six' : 'Four', text: o.wide ? 'Wides to the rope' : o.bat ? '<strong>' + b.name + '</strong> ' + (shot || '').toLowerCase() : o.lb ? 'Leg byes' : 'Byes', right: o.bat ? b.runs + '<small>(' + b.balls + ')</small>' : '' }, kit), 3.2); }
  else if (o.boundary === 6) Hud.fx('six', Object.assign({ sub: shot || '' }, kit));
  else if (o.boundary === 4) Hud.fx('four', Object.assign({ sub: o.wide ? 'Wides to the rope' : o.bat ? shot : o.lb ? 'Leg byes' : 'Byes' }, kit));
  else if (!o.wide && !o.noBall && !G.nets) {
    if (o.b) Hud.toast(o.b + (o.b === 1 ? ' bye' : ' byes'), 1.4);
    else if (o.lb) Hud.toast(o.lb + (o.lb === 1 ? ' leg bye' : ' leg byes'), 1.4);
    else if (!o.bat) Hud.toast(o.shot ? (o.shot.kind === 'miss' ? 'Beaten. No run' : 'No run') : 'Left alone', 1.2);
  }
  let wait = o.wicket ? 3.2 : o.boundary ? 2.5 : 1.25;
  if (res.overEnd || res.inningsEnd) wait += 0.5;
  if (res.stumps) { Hud.callout('Stumps', 'Day ' + res.stumps + ': ' + m.batTeam.name + ' ' + m.inn.runs + '-' + m.inn.wkts, ''); wait += 1.8; }
  if (res.declared) { Hud.callout('Declared', m.batTeam.name + ' ' + m.inn.runs + '-' + m.inn.wkts, 'gold'); wait += 1; }
  const won = G.challenge ? challengeState(res) : null;
  const lessonOver = G.academy ? lessonBall(o) : false;
  if (!G.nets && !G.challenge && !G.academy && !G.debut && !m.o.versus) ballAchievements(o, res, m, sIdx, sBefore);
  if (!G.nets && !G.debut && (o.wicket || o.boundary)) keepMoment(o, m, sIdx);
  // at the end of an over, unless it was the end of something bigger, there is a break for the cards
  const change = res.overEnd && !res.inningsEnd && !res.matchEnd && !res.stumps && !res.rain && cutaways();
  // the lower thirds: a milestone, then the new man in, then the equation at the end of an over (which is on the card, if there is one)
  const sNow = innBefore.bat[sIdx].runs;
  let card = '', card0 = false;
  if (!G.nets && !G.debut && innBefore === m.inn) {
    for (const n of [50, 100, 150, 200]) if (sBefore < n && sNow >= n) card = Gfx.milestoneCard(m.batTeam, m.inn, sIdx, n);
    if (!card && res.newBatsman && !res.inningsEnd) { const p = m.batTeam.players.find((q) => q.name === res.newBatsman); if (p) card = Gfx.playerCard(m.batTeam, p); }
    if (!card && res.overEnd && !change && !res.inningsEnd && m.chase() && !m.isTest) card = Gfx.equationCard(m);
  }
  if (m.dew && !G.dewSaid) { G.dewSaid = true; setTimeout(() => Hud.toast('The dew is down: the ball is wet and hard to grip', 4), 1500); }
  const cont = () => {
    if (G.debut && page.debut.next()) return;
    if (lessonOver) { page.lessonResult(); return; }
    if (G.academy && (res.inningsEnd || res.matchEnd)) { startLesson(G.academy.L); return; }
    if (res.rain && !res.matchEnd) { rainBreak(res.rain, () => { res.rain = null; cont(); }); return; }
    if (G.challenge && won !== null) { page.challengeResult(won); return; }
    if (G.nets && res.inningsEnd) { startNets(G.nets.type); return; }
    if (res.matchEnd) { matchOver(); return; }
    if (res.inningsEnd) { inningsOver(); return; }
    if (change) { overBreak(); return; }
    if (res.overEnd && !G.nets) {
      const ov = m.inn.overs[m.inn.overs.length - 1];
      Hud.toast('End of over ' + m.overNo + ': ' + ov.runs + (ov.runs === 1 ? ' run' : ' runs'), 2.4);
    } else if (res.newBatsman && !card) Hud.toast(res.newBatsman + ' comes to the crease', 2);
    if (card) Gfx.lowerThird(card, 4.5);
    nextBall();
  };
  // a wicket or a six is worth seeing again, unless the review has just shown it
  const again = G.set.replays && !G.debut && !G.nets && !G.reviewed && !o.tvShown && (o.wicket || o.boundary === 6) && REC.snaps.length > 20;
  if (!cutaways() || res.stumps || res.declared) {
    if (again) { G.after = o.wicket && o.wicket.how === 'caught' && G.sim.holder && G.sim.holder.deep ? 2.9 : 1.5; G.afterFn = () => replayOf(o, () => { G.after = 0.8; G.afterFn = cont; }); }
    else { G.after = wait; G.afterFn = cont; }
    return;
  }
  // the coverage. The card goes up over the pictures it belongs to rather than over the next ball.
  const sim = G.sim, T = m.batTeam, steps = [], ang = again ? replayAngles(o) : [], showAgain = (wipe) => {
    if (ang.track) steps.push({ wipe }, { track: true }); else if (ang.length) steps.push({ wipe }, { replay: ang, out: LOGO() });
  };
  if (o.wicket) {
    // it happens; the finger, when he had to give it; the celebration; the stand; again, from every side; the walk; the next man
    const how = o.wicket.how, deep = how === 'caught' && sim.holder && sim.holder !== sim.keeper && Math.hypot(sim.holder.x, sim.holder.z) > 14, vi = Math.max(0, sim.bats.findIndex((b) => b.id === o.wicket.id));
    const hero = sim.party ? sim.fielders.indexOf(sim.party.hero) : deep ? sim.fielders.indexOf(sim.holder) : how === 'run out' && sim.lastThrower ? sim.fielders.indexOf(sim.lastThrower) : how === 'stumped' ? 1 : 0;
    const cu = [], where = Math.random() * 6.28, card = Gfx.outCard(T, innBefore.bat.find((b) => b.id === o.wicket.id) || res.wicket, res.wicket.text);
    if (!G.reviewed && !o.tvShown && (how === 'lbw' || how === 'caught' && o.wicket.keeper || how === 'stumped' || how === 'run out')) cu.push({ kind: 'ump', sig: 'out', dur: 2.0 });
    if (!G.reviewed && !o.tvShown) cu.push({ kind: 'field', i: hero, dur: 2.9, party: true });
    cu.push({ kind: 'stand', a: where, dur: 1.5 });
    if (!G.reviewed && !o.tvShown) cu.push({ kind: 'bat', i: vi, dur: 1.5 });
    steps.push({ wait: G.reviewed || o.tvShown ? 0.9 : deep ? 1.9 : 1.8 }, { cu });
    showAgain({ word: 'Wicket', kit: '#8f1712', trim: '#ffffff', sub: m.bowlTeam.name });
    steps.push({ cu: [{ kind: 'bat', i: vi, scene: 'off', dur: 3.0, card, tall: 1.5 }] });
    if (res.newBatsman && !res.inningsEnd) {
      const p = T.players.find((q) => q.name === res.newBatsman);
      if (p) { steps.push({ cu: [{ kind: 'bat', i: vi, scene: 'in', who: { id: p.id, name: p.name, hand: p.hand || 1, tech: BATS.of(p) }, dur: 2.9, card: Gfx.playerCard(T, p), tall: 1.5 }] }); card0 = true; }
    }
  } else if (o.boundary === 6) {
    const a = Math.atan2(sim.ball.x, sim.ball.z);
    steps.push({ wait: 1.0 }, { cu: [{ kind: 'stand', a, here: true, dur: 1.4 }] });
    showAgain(crestOf(T, 'Six'));
    steps.push({ cu: [{ kind: 'ump', sig: 'six', dur: 1.9 }] });
    if (o.bat && sim.striker && Math.random() < 0.7) steps.push({ cu: [{ kind: 'bat', id: (Math.random() < 0.6 ? sim.striker : sim.bats.find((b) => b !== sim.striker) || sim.striker).id, scene: 'guard', dur: 1.9 }] });      // (one or the other, at the end he ran to: they are a pitch apart)
  } else if (o.boundary) {
    steps.push({ wait: 0.8 }, { cu: [{ kind: 'ump', sig: 'four', dur: 1.8 }].concat(Math.random() < 0.5 || !o.bat ? [{ kind: 'field', i: 0, scene: 'clip', clip: 'disappointed', dur: 1.5 }] : [{ kind: 'bat', id: sim.striker && sim.striker.id, scene: 'guard', dur: 1.7 }]) });
  } else {
    const b = G.set.tv === 'full' && !G.challenge && !res.overEnd ? breather(o, m, sim) : null;
    steps.push({ wait: b ? 0.45 : change ? 0.9 : wait }); if (b) steps.push({ cu: b });
  }
  // fifty, or a hundred: up goes the bat
  if (card && !card0 && /lt-ms/.test(card)) { const i = sim.striker ? sim.bats.findIndex((b) => b.id === innBefore.bat[sIdx].id) : -1; if (i >= 0) { steps.push({ cu: [{ kind: 'bat', i, scene: 'raise', dur: 3.4, card, tall: 1.75 }] }); card0 = true; } }
  if (card0) card = '';
  direct(steps, () => { if (card0) res.newBatsman = null; cont(); });
}

export { launch, OVER_TRANSITION, overTick, skipOver, PRE_BALL, RUN_UP, IN_FLIGHT, BALL_IN_PLAY, DEAD_BALL, INNINGS_BREAK, flow, at, on, follow, leave, matchOver, inningsOver, countDown, saveMatch, savedMatch, crowdColors, dress, startDemo, applyGround, startMatch, CHALLENGES, NETS, doneSet, startChallenge, ROLES, BOWL_TYPES, careerTeams, LESSONS, acadDone, startLesson, startNets, simulate, startToss, tossPick, tossTick, resumeMatch, toMenu, nextBall, finalOf, askAnswer, askTick, tvGate, pitchReport, ballOver, rainBreak };
