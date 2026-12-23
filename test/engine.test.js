// The promises the engine makes to the eye: the meter, the release, the estimate of who gets to the ball, and the bat being there.
['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match','tour','league','talk'].forEach((f) => require('../src/core/' + f + '.js'));
const CK = globalThis.CK, ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const mk = (o) => new CK.Match(Object.assign({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'medium', pitch: 'flat', auto: true }, o));
// the bowling meter: early, perfect, over the line, never pressed
for (const [press, want] of [[0.6, 'q<1'], [0.95, 'q=1'], [1.03, 'overstep'], [9, 'auto']]) {
  const m = mk({ auto: false, userBatsFirst: false }), sim = new CK.Sim({ seed: 5, pitch: 'flat', diff: m.simDiff(), preDelay: 0 }); m.setBowler(m.suggestBowler(CK.util.makeRng(1)));
  sim.newBall(m.ballCtx()); sim.d.userBowls = true; sim.bowlStart(); let g = 0; while (sim.phase === 'runup' && g++ < 5000) { if (sim.meter.u >= press) sim.bowlPress(); sim.update(1 / 240); }
  const M = sim.meter, b = sim.launch, p = sim.action.palm;
  ok(want === 'q=1' ? M.q === 1 : want === 'q<1' ? M.q < 1 && !M.auto : want === 'overstep' ? M.overstep : M.auto, `meter pressed at ${press}: ${want}`);
  if (press === 0.95) ok(Math.abs(sim.tPhase) < 0.02 && Math.abs(b.z - (sim.hipRel + p[2])) < 0.001 && Math.abs(b.y - p[1]) < 0.001, 'the ball starts from the hand');
}
// a few hundred balls: contact on time, and fielders arriving when they said they would
let hits = 0, late = 0, wait = null; const errs = []; const m = mk({}), sim = new CK.Sim({ seed: 9, pitch: 'flat', diff: m.simDiff(), preDelay: 0 }), rng = CK.util.makeRng(2);
while (!m.done) { if (m.needBowler) m.setBowler(m.suggestBowler(rng)); sim.newBall(m.ballCtx()); let g = 0; wait = null;
  while (sim.phase !== 'dead' && g++ < 100000) { sim.update(1 / 240); for (const e of sim.events) {
    if (e.type === 'bat' && e.kind !== 'miss') { hits++; if (Math.abs(sim.t - e.res.tc) > 0.009) late++; const p = sim.primary; if (p && p.icpt && !p.icpt.chase && !p.icpt.gone) wait = { i: p.i, at: sim.t + p.icpt.t }; }
    if ((e.type === 'field' || e.type === 'catch') && wait) { if (e.f === wait.i) { errs.push(Math.abs(sim.t - wait.at)); } wait = null; } } sim.events.length = 0; }
  const r = m.apply(sim.outcome); if (r.inningsEnd && !r.matchEnd) m.startSecondInnings(); }
ok(late === 0, `bat and ball meet at the planned instant (${hits} hits, ${late} off)`); errs.sort((a, b) => a - b); const n = errs.length, q = (k) => Math.round(errs[Math.floor(n * k)] * 1000); ok(n > 20 && q(0.5) < 60 && q(0.9) < 250, `fielders arrive when expected: usually ${q(0.5)} ms out, nine in ten within ${q(0.9)} ms (${n} balls; the rest were fumbled and chased again)`);

// ---- the same seed and the same presses give the same match, to the last byte of the book
{
  // nothing in the engine may ask for chance or the time from anywhere but the match's own generator
  const fs = require('fs'), dir = __dirname + '/../src/core/', asks = [];
  for (const f of fs.readdirSync(dir)) fs.readFileSync(dir + f, 'utf8').split('\n').forEach((l, i) => { if (/Math\.random|\bDate\b|performance\.|crypto\./.test(l.replace(/\/\/.*$/, ''))) asks.push(f + ':' + (i + 1)); });
  ok(!asks.length, 'src/core asks nobody else for chance or the time' + (asks.length ? ': ' + asks.join(', ') : ''));

  // A match as the page plays it: one generator for all of it. The person in it (user: true) bats and bowls by a script of his
  // own; `hz` is how often the screen is drawn; `reload` saves the match after every over and picks it up again from the text.
  const BASE = { format: 't20', user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'medium', pitch: 'green', weather: 'overcast', ground: 'mound' };
  function* playing(o, by = {}) {
    let m = new CK.Match(Object.assign({}, BASE, o)), hand = CK.util.makeRng(77), sim; const talk = by.talk ? new CK.Commentator(m.rng.fork('talk')) : null;
    const fresh = () => { sim = new CK.Sim({ rng: m.rng, ground: m.o.ground, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 }); }; fresh(); let k = 0;
    while (!m.done) {
      if (m.needBowler) m.setBowler(m.suggestBowler(m.rng));
      sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx()); if (by.fuss) { sim.newBall(m.ballCtx()); sim.newBall(m.ballCtx()); }       // (he has changed the field twice)
      let g = 0, want = null, at = 0; const press = 0.9 + hand() * 0.12;
      while (sim.phase !== 'dead' && g++ < 400000) {
        if (m.userBowls && sim.phase === 'pre') { sim.aim.x = hand.gauss() * 0.3; sim.bowlStart(); }
        if (m.userBowls && sim.phase === 'runup' && sim.meter.u >= press) sim.bowlPress();
        if (m.userBats && sim.phase === 'flight' && !sim.shotUsed) { if (!want) { const ci = CK.batting.contactInfo(sim.dTraj, sim.xs); want = { type: hand.chance(0.3) ? 'loft' : 'stroke', dir: hand.pick(['U', 'UO', 'O', 'L', 'UL']) }; at = ci.c.t - CK.batting.T_SWING + hand.gauss() * 0.03; } if (sim.t >= at) sim.batInput(want.type, want.dir, 0); }
        sim.update(by.hz ? 1 / (Array.isArray(by.hz) ? by.hz[g % by.hz.length] : by.hz) : 1 / 60); if (talk) for (const e of sim.events) talk.onEvent(e, sim, m); sim.events.length = 0; if (by.step) yield;
      }
      for (let i = 0; i < (by.linger || 0); i++) sim.update(1 / 60);                 // (he watches the celebrations)
      const out = sim.outcome, r = m.apply(out); if (talk) talk.onBall(out, r, m, sim); if (out.lbw && !out.wicket && out.lbw.close) m.aiReviews(out.lbw);
      if (r.inningsEnd && !r.matchEnd) m.startNextInnings(m.aiFollowOn && m.aiFollowOn());
      if (by.reload && ++k % 6 === 0) { m = CK.Match.fromJSON(JSON.parse(JSON.stringify(m))); fresh(); }
      yield;
    }
    return JSON.stringify(m);
  }
  const run = (g) => { let x; while (!(x = g.next()).done); return x.value; }, book = (o, by) => run(playing(o, by));
  const same = (a, b, what) => { let i = 0; if (a !== b) while (a[i] === b[i]) i++; ok(a === b, what + (a === b ? '' : `. They part at character ${i}: ${a.slice(i - 40, i + 30)} / ${b.slice(i - 40, i + 30)}`)); };
  const A = { seed: 20261223 }, first = book(A), score = JSON.parse(first).innings.map((i) => i.runs + '-' + i.wkts).join(' and ');
  same(first, book(A), `the same seed twice: the same book, byte for byte (${(first.length / 1024).toFixed(0)} KB, ${score})`);
  ok(first !== book({ seed: 20261224 }), 'another seed: another match');
  for (const [nm, o] of [['a Test', { format: 'test', days: 2, dayOvers: 30 }], ['fifty overs under lights, Club', { format: 'odi', night: true, difficulty: 'easy', weather: 'hazy' }], ['two computers', { auto: true }]]) same(book(Object.assign({ seed: 5 }, o)), book(Object.assign({ seed: 5 }, o)), nm + ': the same twice');
  // what must not matter
  same(first, book(A, { fuss: true }), 'setting the field again does not change the luck of the ball');
  same(first, book(A, { linger: 100 }), 'nor does watching the celebrations');
  same(first, book(A, { talk: true }), 'nor does the commentary');
  same(first, book(A, { reload: true }), 'saved and picked up again after every over: the same match');
  const auto = { seed: 11, auto: true }, at60 = book(auto, { hz: 60 });
  same(at60, book(auto, { hz: 144 }), '60 or 144 frames a second'); same(at60, book(auto, { hz: [60, 24, 17, 144, 50, 90] }), 'or an uneven frame rate');
  // two matches side by side, step for step, on grounds of different sizes, as a server would run them
  { const B = { seed: 8, ground: 'harbour', pitch: 'dusty', user: 'IND', opp: 'ENG' }, alone = book(B), g = [playing(A, { step: true }), playing(B, { step: true })], end = [null, null];
    while (end.includes(null)) g.forEach((x, i) => { if (end[i] === null) { const r = x.next(); if (r.done) end[i] = r.value; } });
    same(first, end[0], 'two matches at once: the first is what it was alone'); same(alone, end[1], 'and so is the second'); CK.setGround('standard'); }
  // the toss, a tournament, a league with its draft
  const toss = (seed) => { const t = new CK.Toss({ seed, pitch: 'flat', format: 't20' }); return t.flip() + t.aiBats() + CK.pickWeather(seed); }, many = Array.from({ length: 400 }, (_, i) => toss(i + 1));
  ok(many.every((x, i) => x === toss(i + 1)) && Math.abs(many.filter((x) => x[0] === 'H').length - 200) < 40, 'the toss follows from the seed, and is still a fair coin (' + many.filter((x) => x[0] === 'H').length + ' heads in 400)');
  const cup = (s) => { const T = CK.tour.create({ kind: 't20', user: 'PAK', overs: 20, seed: s }); let k = 0; while (!T.champion && k++ < 30) { CK.tour.advance(T); if (!T.champion) CK.tour.simUser(T); } return JSON.stringify(T); };
  const lg = (s) => { const L = CK.league.create({ user: 'KCM', overs: 10, seed: s }); let k = 0; while (!L.drafted) { CK.league.draftAI(L); if (!L.drafted) CK.league.draftPick(L, L.user, CK.league.pool(L, L.round)[0]); } while (!L.champion && k++ < 40) { CK.league.advance(L); if (!L.champion) CK.league.simUser(L); } return JSON.stringify(L); };
  let cups = 0, lgs = 0; for (let i = 1; i <= 25; i++) { if (cup(i) === cup(i)) cups++; if (lg(i) === lg(i)) lgs++; } ok(cups === 25 && lgs === 25 && cup(1) !== cup(2) && lg(1) !== lg(2), 'tournaments and leagues (draft, fixtures, results) follow from theirs');
}
