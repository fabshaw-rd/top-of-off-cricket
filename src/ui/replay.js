// The recording of the ball just played, showing it again from other angles, and the director who cuts between the cameras
// from the end of one ball to the start of the next.
import { clamp } from '../core/util.js';
import { Sound } from './audio.js';
import { Gfx } from './graphics.js';
import { Hud } from './hud.js';
import { Voice } from './voice.js';
import { $, G, Talk, page } from './state.js';
import { Input } from './input.js';

// ---- recording: every ball is kept as it is played, so it can be shown again
const REC = { snaps: [], events: [], T: 0, tail: 0 };
const REC_EVENTS = { stumps: 1, bounce: 1, bat: 1, pad: 1, wicket: 1, boundary: 1, release: 1, catch: 1 };
function snap(s, T) {
  const F = s.fielders.map((f) => ({ i: f.i, role: f.role, pos: f.pos, deep: f.deep, name: f.name, label: f.label, x: f.x, z: f.z, face: f.face, act: f.act, actT: f.actT, u: f.u, v: f.v, state: f.state, diveDir: f.diveDir, take: f.take, done: f.done, wind: f.wind, hero: f.hero, catchY: f.catchY }));
  const B = s.bats.map((b) => ({ id: b.id, name: b.name, hand: b.hand, tech: b.tech, dive: b.dive, x: b.x, z: b.z, face: b.face, act: b.act, actT: b.actT, state: b.state, v: b.v }));
  const b = s.ball;
  return { T, mir: s.mir, armS: s.armS, phase: s.phase, t: s.t, ball: { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz, wx: b.wx, wy: b.wy, wz: b.wz, rolling: b.rolling, scr: b.scr }, fielders: F, bats: B,
           holderI: s.holder ? s.fielders.indexOf(s.holder) : -1, strikerI: s.bats.indexOf(s.striker), shot: s.shot ? { res: s.shot.res, t0: s.shot.t0 } : null,
           wicket: s.wicket, thrown: s.thrown, dTraj: s.dTraj, xs: s.xs, u: s.meter.u, isSpin: s.isSpin, touchedBat: s.touchedBat, boundary: s.boundary, Tfollow: s.Tfollow, leave: s.leave, lost: s.ball.lost,
           Trun: s.Trun, tPhase: s.tPhase, hint: s.hint, plan: s.plan ? { foot: s.plan.foot, dir: s.plan.dir, type: s.plan.type } : null, d: s.d && s.d.bowler ? { bowler: { type: s.d.bowler.type, name: s.d.bowler.name, id: s.d.bowler.id, act: s.d.bowler.act } } : null };
}
// one moment of the recording, eased between two snapshots, in the shape the view expects of a simulation
const MIX = { fielders: [], bats: [], ball: {}, meter: { u: 0 } };
function mixSnap(a, b, w) {
  const m = MIX, L = (p, q) => p + (q - p) * w;
  m.mir = a.mir; m.armS = a.armS; m.phase = a.phase; m.t = L(a.t, b.t >= a.t ? b.t : a.t); m.shot = a.shot; m.wicket = a.wicket; m.thrown = a.thrown; m.dTraj = a.dTraj; m.xs = a.xs;
  m.meter.u = L(a.u, b.u); m.isSpin = a.isSpin; m.touchedBat = a.touchedBat; m.boundary = a.boundary; m.Tfollow = a.Tfollow; m.leave = a.leave; m.Trun = a.Trun; m.tPhase = L(a.tPhase, b.tPhase >= a.tPhase ? b.tPhase : a.tPhase); m.d = a.d; m.hint = a.hint; m.plan = a.plan; m.ball.lost = a.lost;
  for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) m.ball[k] = L(a.ball[k], b.ball[k]); for (const k of ['wx', 'wy', 'wz', 'rolling', 'scr']) m.ball[k] = a.ball[k];
  for (let i = 0; i < a.fielders.length; i++) { const f = m.fielders[i] || (m.fielders[i] = {}); Object.assign(f, a.fielders[i]); f.x = L(f.x, b.fielders[i].x); f.z = L(f.z, b.fielders[i].z); if (b.fielders[i].actT > f.actT) f.actT = L(f.actT, b.fielders[i].actT); }
  for (let i = 0; i < a.bats.length; i++) { const f = m.bats[i] || (m.bats[i] = {}); Object.assign(f, a.bats[i]); f.x = L(f.x, b.bats[i].x); f.z = L(f.z, b.bats[i].z); }
  m.holder = a.holderI >= 0 ? m.fielders[a.holderI] : null; m.striker = m.bats[Math.max(0, a.strikerI)];
  return m;
}
// one more moment of the ball in play: what happened in it, and how everything stood at the end (`part`: how far into its next step the engine is)
function record(sim, dt, part) { REC.T += dt; if (sim.phase === 'dead') REC.tail += dt; if (REC.snaps.length < 5000) { sim.lend(part); REC.snaps.push(snap(sim, REC.T)); sim.giveBack(); } }
function recordEvent(e) { if (REC_EVENTS[e.type]) REC.events.push({ T: REC.T, e }); }
function clearRecording() { REC.snaps.length = 0; REC.events.length = 0; REC.T = 0; REC.tail = 0; }
const recT = (type) => { const x = REC.events.find((v) => v.e.type === type); return x ? x.T : null; };

// o: { cam, from, to, keys: moments to slow down for, freeze: stop here and hold, title, onFreeze(R), onPost(R, t) } - done() when it is over
function startReplay(o, done) {
  soon.length = 0;
  $('hud').classList.remove('cine', 'cutaway');
  const S = REC.snaps;
  if (S.length < 12) { done(); return; }
  const R = G.replay = Object.assign({ keys: [], freeze: null, title: 'Replay', post: 0, frozen: false, skip: false, k: 0, ev: 0 }, o, { done, src: o });
  R.from = Math.max(S[0].T, R.from); R.to = Math.min(S[S.length - 1].T, R.to); R.t = R.from;
  while (R.ev < REC.events.length && REC.events[R.ev].T < R.from) R.ev++;
  G.view.closeUps([]); G.view.newBall(); G.view.hideMarker();
  Gfx.hideLowerThird(); Hud.clearFx();
  $('hud').classList.add('replaying'); $('h-replay').classList.remove('hidden'); $('h-replay-t').textContent = R.title; $('h-replay-k').textContent = Input.touch ? 'tap to skip' : 'any key to skip';
  Hud.hint('');
}
function endReplay() {
  const R = G.replay;
  if (!R) return;
  G.replay = null;
  $('hud').classList.remove('replaying'); $('h-replay').classList.add('hidden'); $('h-drs').classList.add('hidden');
  G.view.hideTrack(); G.view.cam.cut = true;
  if (R.onEnd) R.onEnd(R);
  R.done(!!(R.src && R.src.skipped));
}
function replayFrame(dt) {
  const R = G.replay, S = REC.snaps;
  if (R.skip) { if (R.src) R.src.skipped = true; endReplay(); return; }
  let sp = R.slow || 1;
  if (R.frozen) { sp = 0; R.post += dt; if (R.onPost && R.onPost(R, R.post) === false) { endReplay(); return; } }
  else {
    for (const k of R.keys) if (k !== null && k !== undefined) { const d = Math.abs(R.t - k) / 0.42; if (d < 1) sp = Math.min(sp, 0.22 + 0.78 * d * d); }
    R.t += dt * sp;
    if (R.freeze !== null && R.t >= R.freeze) { R.t = R.freeze; R.frozen = true; if (R.onFreeze) R.onFreeze(R); }
    else if (R.t >= R.to) { endReplay(); return; }
  }
  while (R.k < S.length - 2 && S[R.k + 1].T <= R.t) R.k++;
  const a = S[R.k], b = S[Math.min(S.length - 1, R.k + 1)], w = clamp((R.t - a.T) / Math.max(1e-4, b.T - a.T), 0, 1);
  const m = mixSnap(a, b, w);
  if (R.frozen && R.pin) { const q = m.bats[R.pin.i], p = R.pin; q.z = p.z; if (p.v > 0.5) { q.act = p.act; q.state = p.state; q.v = p.v; } }      // where he was when it counted, and running if he was
  const upTo = R.frozen && R.fire ? Math.max(R.t, R.fire) : R.t;
  if (R.frozen && R.fire) for (const q of G.world.wickets) if (q.broken && q.t < 0.09) G.world.updateWicket(q, Math.min(0.01, dt * 0.4));       // (the bails lift clear while everything else is held)
  while (R.ev < REC.events.length && REC.events[R.ev].T <= upTo) { const e = REC.events[R.ev++].e; G.view.onEvent(e, m); if (e.type === 'wicket') G.view.signal('out'); }
  G.view.update(m, dt * sp, { mode: 'match', userBats: !!G.match.userInnings, cam: G.match.userInnings ? G.set.camBat : G.set.camBowl, replay: R.cam, star: R.star, way: R.way, hitAt: R.hitAt });
}
// ---- the director: what the viewer sees between one ball and the next, as a list of steps. `cu` is a run of shots, `replay` a
// run of angles, `wipe` covers the cut to whatever comes next. One press of the stroke button cuts the lot and gets on with it.
function direct(steps, done) {
  const S = G.show = { steps, i: -1, done };
  const next = () => {
    if (G.show !== S) return;
    const st = steps[++S.i];
    if (!st) { G.show = null; done(); return; }
    if (st.cu) { G.after = st.cu.reduce((a, c) => a + c.dur - Math.min(0, c.t || 0), 0); G.view.closeUps(st.cu.map((c, i) => (i === st.cu.length - 1 ? Object.assign({}, c, { dur: c.dur + 0.8 }) : c))); G.afterFn = next; }          // (the last one holds until it is wiped or cut away)
    else if (st.wipe) { Hud.wipe(st.wipe); Sound.play('whoosh'); G.after = 0.44; G.afterFn = next; }
    else if (st.track) trackReplay(G.sim.outcome.lbw, null, (R) => { if (R === true) cutShow(); else next(); });
    else if (st.replay) angles(st.replay.filter(Boolean), st.out, (skipped) => { if (skipped) cutShow(); else next(); });
    else { G.after = st.wait || 0.05; G.afterFn = next; }
  };
  next();
}
// several angles of the same thing, one after another; the last is wiped away
function angles(list, out, done) {
  const a = list.shift();
  if (!a) { done(false); return; }
  if (!list.length && out) { const f = a.onFreeze; a.freeze = a.freeze || a.to; a.onFreeze = (R) => { if (f) f(R); Hud.wipe(out); Sound.play('whoosh'); }; a.onPost = (R, t) => t < 0.44; }
  startReplay(a, () => { if (a.skipped) done(true); else if (list.length) angles(list, out, done); else done(false); });
}
function cutShow() {
  const S = G.show; G.show = null; if (!S) return;
  soon.length = 0; G.view.closeUps([]); G.view.cam.cut = true; Hud.clearWipe(); Hud.strip(null); Hud.clearFx(); Gfx.hideLowerThird();
  G.after = 0.02; G.afterFn = S.done;
}
const LOGO = () => ({ word: 'Top of Off', kit: '#123c2e', trim: '#e9c46a' });
const crestOf = (t, word, sub) => ({ word, sub, crest: t.key || t.name.slice(0, 3).toUpperCase(), kit: t.shirt, trim: t.trim });
// Something to look at while the ball goes back to the bowler: who did it, what they made of it, or the ground. Never the
// same kind of shot twice running, and now and then nothing at all.
function breather(o, m, sim) {
  const list = [], bowler = { kind: 'field', i: 0, scene: 'back', dur: 1.9 }, add = (w, k, cu) => { if (k !== G.lastCut) list.push([w, k, cu]); };
  const beaten = o.shot && o.shot.kind === 'miss' || o.shot && o.shot.kind === 'edge', si = sim.bats[1] && sim.bats[1].z > sim.bats[0].z ? 1 : 0,      // (who is at the striker's end now: after a single that is the other man)
     hands = sim.holder || sim.lastThrower, hi = hands ? sim.fielders.indexOf(hands) : -1;
  if (beaten) { add(3, 'rue', [{ kind: 'field', i: 0, scene: 'clip', clip: 'disappointed', dur: 1.9 }]); add(1.5, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
  else if (o.total === 0) { add(1.2, 'keep', [{ kind: 'field', i: 1, scene: 'clip', clip: 'clap', dur: 1.6 }]); add(1.4, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
  else { if (hi > 1 && hands.role !== 'bowler') add(1.6, 'field', [{ kind: 'field', i: hi, scene: 'clip', clip: Math.random() < 0.5 ? 'clap' : 'idle_shift', dur: 1.7 }]); add(1.0, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
  add(2.2, 'back', [bowler]); add(0.5, 'ground', [{ kind: 'ground', a: Math.random() * 6.28, dur: 1.8 }]);
  if (!m.isTest && Math.random() < 0.12) list.length = 0;
  let t = Math.random() * list.reduce((a, c) => a + c[0], 0);
  for (const c of list) { t -= c[0]; if (t <= 0) { G.lastCut = c[1]; return c[2]; } }
  G.lastCut = ''; return null;
}

// the usual replay of a wicket or a six: television's angles on it
function replayOf(o, done) { const a = replayAngles(o); if (a.track) { trackReplay(o.lbw, null, done); return; } angles(a, null, () => done()); }
function replayAngles(o) {
  const rel = recT('release') || 0, hit = recT('bat'), pad = recT('pad'), wk = recT('wicket'), bd = recT('boundary');
  const last = REC.snaps.length ? REC.snaps[REC.snaps.length - 1].T : 0;
  if (o.wicket && o.wicket.how === 'lbw' && o.lbw && pad !== null) return { track: true };
  const H = hit !== null ? hit : rel;
  if (o.wicket) {
    const how = o.wicket.how, W = wk !== null ? wk : last;
    if (how === 'bowled') return [{ cam: 'stumps', from: rel - 0.35, to: W + 0.8, keys: [W], title: 'Replay: from behind the arm' }, { cam: 'stroke', from: rel + 0.05, to: W + 0.35, keys: [W] }, { cam: 'ballcam', from: rel - 0.12, to: W + 0.22, keys: [W], slow: 0.34, title: 'Replay: ball cam' }];
    if (how === 'run out') return [{ cam: o.wicket.end === -1 ? 'tvN' : 'tvS', from: W - 1.3, to: W + 0.8, keys: [W] }];
    if (how === 'stumped' || o.wicket.keeper) return [{ cam: 'stumps', from: rel - 0.1, to: W + 0.9, keys: [hit, W] }, { cam: 'stroke', from: rel + 0.05, to: (hit !== null ? hit : W) + 0.30, keys: [hit] }, hit !== null && how !== 'stumped' ? { cam: 'ballcam', from: rel - 0.12, to: hit + 0.16, keys: [hit], slow: 0.34, title: 'Replay: ball cam' } : null].filter(Boolean);
    return [{ cam: 'stroke', from: H - 0.45, to: (hit !== null ? hit : W) + 0.42, keys: [hit] }, { cam: 'catcher', star: REC.snaps.length ? REC.snaps[REC.snaps.length - 1].holderI : -1, from: Math.max(rel, W - 1.7), to: W + 1.1, keys: [W], title: 'Replay: the catch' }];
  }
  const met = REC.snaps.find((q) => q.T >= H - 1e-6), gone = REC.snaps.find((q) => q.T >= H + 0.06), sp = gone ? Math.hypot(gone.ball.vx, gone.ball.vz) : 0;
  return [{ cam: 'stroke', from: H - 0.45, to: H + 0.45, keys: [hit] }, Object.assign({ cam: 'ball', from: H - 0.22, to: (bd !== null ? bd : last) + 0.30, keys: [hit] }, met && sp > 3 ? { way: [gone.ball.vx / sp, gone.ball.vz / sp], hitAt: [met.ball.x, met.ball.y, met.ball.z] } : {})];
}

// ---- ball tracking, for an LBW: the replay stops at the pad and the three questions are answered one by one
// As on television: red is bad news for the batsman, green gets him off. Three reds and he has to go.
const DRS_TEXT = { pitch: { line: ['In line', 'x'], off: ['Outside off', 'x'], leg: ['Outside leg', 'g'] }, impact: { in: ['In line', 'x'], call: ['Umpire’s call', 'a'], out: ['Outside', 'g'] },
                   wickets: { hit: ['Hitting', 'x'], call: ['Umpire’s call', 'a'], miss: ['Missing', 'g'] } };
function trackReplay(L, review, done) {
  const rel = recT('release') || 0, pad = recT('pad');
  const rows = [['Pitching', DRS_TEXT.pitch[L.pitch]], ['Impact', DRS_TEXT.impact[L.impact]], ['Wickets', DRS_TEXT.wickets[L.wickets]]];
  const draw = (n, dec) => {
    let h = '<h4>' + (review ? 'Decision review' : 'Ball tracking') + '</h4>';
    for (let i = 0; i < n; i++) h += '<div class="r"><span>' + rows[i][0] + '</span><b class="' + rows[i][1][1] + '">' + rows[i][1][0] + '</b></div>';
    if (dec && review) h += '<div class="dec ' + (review.final ? 'out' : 'not') + '">' + (review.final ? 'Out' : 'Not out') + '</div><small>' + (review.overturned ? 'Decision overturned' : L.verdict === 'call' ? 'Umpire’s call: review kept' : 'Decision stands') + '</small>';
    $('h-drs').innerHTML = h; $('h-drs').classList.remove('hidden');
  };
  let shown = -1, told = false;
  startReplay({ cam: 'stumps', title: review ? 'Review' : 'Replay', from: rel - 0.5, to: pad + 5, keys: [pad], freeze: pad,
    onFreeze: () => { G.view.showTrack(G.sim.dTraj, L.imp.z); draw(0, false); },
    onPost: (R, t) => {
      const n = t < 0.7 ? 0 : t < 1.4 ? 1 : t < 2.1 ? 2 : 3, dec = t > 2.9;
      if (n + (dec ? 1 : 0) !== shown) { shown = n + (dec ? 1 : 0); draw(n, dec); if (n > 0) Sound.play('click'); }
      if (dec && review && !told) { told = true; Voice.say(Talk.say(L.verdict === 'call' ? 'reviewCall' : review.final ? 'reviewOut' : 'reviewNotOut')); G.world.crowd.react(0.6, 2); }
      return t < (review ? 5.2 : 3.4);
    } }, done);
}

// ---- highlights: the big moments of the match kept as they happened, played back at the end
function keepMoment(o, m, sIdx) {
  if (!G.moments || G.nets || REC.snaps.length < 20) return;
  const kind = o.wicket ? 'wicket' : o.boundary === 6 ? 'six' : 'four';
  const who = o.wicket ? o.wicket.name : m.inn.bat[sIdx] ? m.inn.bat[sIdx].name : '';
  G.moments.push({ snaps: REC.snaps.slice(), events: REC.events.slice(), o: { wicket: o.wicket, boundary: o.boundary, lbw: o.lbw }, kind,
    label: m.oversText(Math.max(0, m.inn.balls - (o.legal ? 1 : 0))) + ' &middot; ' + who + ' &middot; ' + (o.wicket ? 'Wicket' : kind === 'six' ? 'Six' : 'Four'),
    flip: G.view.V.flip, cur: m.cur, bat: m.inn.side, dTraj: G.sim.dTraj, ball: G.sim.d.ball });
  // keep the best of them: wickets and sixes before fours
  if (G.moments.length > 18) { const i = G.moments.findIndex((x) => x.kind === 'four'); G.moments.splice(i >= 0 ? i : 0, 1); }
}
function playHighlights(done) {
  const list = (G.moments || []).slice(), m = G.match;
  const keep = { snaps: REC.snaps, events: REC.events };
  Hud.closePanel(); page.layout();
  let i = 0;
  const one = () => {
    if (i >= list.length || G.state !== 'match') {
      REC.snaps = keep.snaps; REC.events = keep.events;
      G.view.setup(m.bowlTeam, m.batTeam); G.view.setBall(m.ballCondition); Gfx.hideLowerThird(); done(); return;
    }
    const h = list[i++];
    REC.snaps = h.snaps; REC.events = h.events;
    G.view.setup(m.teams[h.bat === 'user' ? 'ai' : 'user'], m.teams[h.bat]); G.view.setFlip(h.flip); if (h.ball) G.view.setBall(h.ball);
    G.sim.dTraj = h.dTraj || G.sim.dTraj;
    Gfx.lowerThird('<div class="lt-card" style="--kit:' + m.teams[h.bat].shirt + ';--trim:' + m.teams[h.bat].trim + '"><div class="lt-t">Highlights &middot; ' + i + ' of ' + list.length + '</div><div class="lt-n">' + h.label + '</div></div>', 3.5);
    replayOf(h.o, one);
    if (G.replay) G.replay.title = 'Highlights';
    $('h-replay-t').textContent = 'Highlights';
  };
  one();
}

// something to be done in a little while, by the game's own clock
const soon = [];
function later(t, fn) { if (t <= 0) fn(); else soon.push({ t, fn }); }
function tickSoon(dt) { for (let i = soon.length - 1; i >= 0; i--) { soon[i].t -= dt; if (soon[i].t <= 0) soon.splice(i, 1)[0].fn(); } }

export { REC, record, recordEvent, clearRecording, recT, startReplay, replayFrame, direct, cutShow, LOGO, crestOf, breather, replayOf, replayAngles, trackReplay, keepMoment, playHighlights, later, tickSoon };
