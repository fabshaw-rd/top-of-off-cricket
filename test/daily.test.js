// The Daily Chase (src/core/daily.js): the date and nothing else decides the day, it is a fair five overs, two people who play the same
// day are bowled the same balls, and a score is worth what it says.
import assert from 'assert';
import * as Core from '../src/core/index.js';
const D = Core.daily, T = Core.teams, B = Core.batting, ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const PINS = [['2026-12-24', 3149707643], ['2027-02-28', 3493260720], ['2028-02-29', 4119042848]];
const same = (a, b) => { try { assert.deepStrictEqual(a, b); return true; } catch (e) { return false; } }, day = (i) => new Date(Date.UTC(2026, 0, 1) + i * 864e5).toISOString().slice(0, 10);

// ---- the hash
const H = Core.util.fnv1a; ok(H('') === 0x811c9dc5 && H('a') === 0xe40c292c && H('foobar') === 0xbf9cf968, 'FNV-1a gives the published answers');

// ---- the same day twice
{ const a = D.generateDailyScenario('2026-12-23'), b = D.generateDailyScenario('2026-12-23');
  ok(a.user === b.user && a.opp === b.opp, `2026-12-23 twice: the same sides (${a.userName} v ${a.oppName})`); ok(a.target === b.target && a.wkts === b.wkts, `the same target (${a.target}, ${a.wkts} down)`); ok(a.ground === b.ground && a.pitch === b.pitch && a.weather === b.weather && a.night === b.night, `the same ground and sky (${a.venue}, ${a.pitch}, ${a.weather})`);
  ok(same(a.bowlers, b.bowlers) && same(a.balls[0], b.balls[0]), `the same man to open (${a.bowlers[0].name}) and the same first over from him`); ok(same(a, b) && JSON.stringify(a) === JSON.stringify(b), 'and the same to the last figure');
  // Pinned: somebody may be halfway through the day. If one of these has to change, put RULES.v up by one.
  ok(a.seed === H('2026-12-23') && a.user === 'AUS' && a.opp === 'RSA' && a.ground === 'standard' && a.target === 52 && same(a.bowlers.map((x) => x.id), ['RSA8', 'RSA7', 'RSA5', 'RSA6', 'RSA10']), 'it is the day it has always been');
  ok(D.RULES.v === 2 && PINS.every(([d, h]) => H(JSON.stringify(D.generateDailyScenario(d))) === h), 'and so are three others: ' + PINS.map(([d]) => d).join(', ') + ' ' + PINS.map(([d]) => H(JSON.stringify(D.generateDailyScenario(d)))).join(' '));
  const R = Math.random, N = Date.now, before = JSON.stringify(a); Math.random = Date.now = () => { throw new Error('asked'); }; let clean = true; try { clean = JSON.stringify(D.generateDailyScenario('2026-12-23')) === before; } catch (e) { clean = false; } Math.random = R; Date.now = N; ok(clean, 'without asking the clock or Math.random');
  T.register(Object.assign(JSON.parse(JSON.stringify(T.DEFAULTS.find((t) => t.key === 'AUS'))), { rate: { bat: 99, bowl: 99, field: 99 }, names: Array(11).fill('X. Edited') })); const m = D.dailyMatch(D.generateDailyScenario('2026-12-23')); ok(JSON.stringify(D.generateDailyScenario('2026-12-23')) === before && m.teams.user.rate.bat === 91 && m.teams.user.players[0].name === 'J. Whitlock', 'whatever he has made of the side in the team editor'); T.register(JSON.parse(JSON.stringify(T.DEFAULTS.find((t) => t.key === 'AUS')))); }
for (const bad of ['', '2026-1-1', 'today', '2026-12-23T10:00']) { let threw = false; try { D.generateDailyScenario(bad); } catch (e) { threw = true; } if (!threw) ok(false, 'took "' + bad + '" for a day'); }

// ---- four years of days
{ const all = Array.from({ length: 1461 }, (_, i) => D.generateDailyScenario(day(i))), n = (f) => new Set(all.map(f)).size, side = (S, k) => T.DEFAULTS.find((t) => t.key === S[k]);
  ok(all.every((S) => S.user !== S.opp && side(S, 'user') && side(S, 'opp') && Math.abs(side(S, 'user').rate.overall - side(S, 'opp').rate.overall) <= 12), 'four years: always two of the international sides, never far apart');
  ok(all.every((S) => S.target >= 42 && S.target <= 68 && S.target / 5 >= 8.5 && S.target / 5 <= 13.5 && (S.wkts === 1 || S.wkts === 2)), `${Math.min(...all.map((S) => S.target))} to ${Math.max(...all.map((S) => S.target))} to win, 8.5 to 13.5 an over, one or two down`);
  ok(all.every((S) => { const team = T.build(S.opp, true).players, men = S.bowlers.map((b) => team.find((p) => p.id === b.id)), spin = (p) => Core.ai.isSpin(p.bowl); return S.bowlers.length === 5 && new Set(S.bowlers.map((b) => b.id)).size === 5 && men.every((p) => p && p.bowl) && !spin(men[0]) && !spin(men[4]); }), 'five men with an over each, quick ones first and last'); ok(all.every((S) => S.balls.length === 5 && S.balls.every((o) => o.length === 10)), 'and every ball of it laid down');
  ok(n((S) => S.user) === 14 && n((S) => S.ground) === T.GROUNDS.length && n((S) => S.pitch) === 3 && n((S) => S.weather) === 4 && n((S) => S.night) === 2 && n((S) => S.seed) === 1461, 'every side, ground, pitch and sky has its turn'); }

// ---- playing it. sd: how far out his timing is, in ms; who: his own luck; saves: put away and taken up again after every ball
function play(S, sd, who, saves) {
  let m = D.dailyMatch(S, { official: true, autoRun: true }), sim = null; const rng = Core.util.makeRng(who), faced = {}, fresh = () => { sim = new Core.Sim({ rng: m.rng, ground: S.ground, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 }); }; fresh();
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(m.rng)); sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx()); const no = m.ballNo; let at = null, dir = 'U', g = 0;
    while (sim.phase !== 'dead' && g++ < 200000) {
      if (sim.phase === 'flight' && !sim.shotUsed) { if (at === null) { const ci = B.contactInfo(sim.dTraj, sim.xs); at = ci.c.t - B.T_SWING + rng.gauss() * sd / 1000; dir = ci.foot === 'front' ? (ci.dx > 0.45 ? 'UO' : ci.dx < -0.14 ? 'UL' : 'U') : ci.dx > 0.3 ? 'O' : 'UL'; const p = sim.spec; faced[no] = { by: m.inn.bowler, name: p.key, speed: p.speed, length: p.tz, swing: p.swing, seam: p.seamKick, lift: sim.launch.lift, noBall: sim.noBall, field: m.currentField(), sky: JSON.stringify([m.conditions().swing, m.conditions().seam, m.pitch]) }; } if (sim.t >= at) sim.batInput(rng.chance(0.4) ? 'loft' : 'stroke', dir, 0); }
      sim.step(); sim.events.length = 0;
    }
    m.apply(sim.outcome); if (saves && !m.done) { m = D.matchFrom(JSON.parse(JSON.stringify(m))); fresh(); }
  }
  return { m, faced, R: D.dailyResult(m) };
}
{ let balls = 0, diff = 0, bowlers = true; const scores = [];
  for (let i = 350; i < 358; i++) { const S = D.generateDailyScenario(day(i)), a = play(S, 25, 1), b = play(S, 70, 99); scores.push(a.R.score + '/' + b.R.score);
    for (const k in a.faced) { bowlers = bowlers && a.faced[k].by === S.bowlers[+k.split('.')[1]].id; if (b.faced[k]) { balls++; if (!same(a.faced[k], b.faced[k])) diff++; } } }
  ok(balls > 120 && diff === 0, `eight days, two players each who bat nothing alike (${scores.slice(0, 4).join(', ')}, ...): of the ${balls} balls they both got, every one had the same bowler, pace, length, swing, bounce and field`); ok(bowlers, 'and each over was bowled by the man down for it');
  const S = D.generateDailyScenario('2026-12-23'), x = play(S, 35, 7), y = play(S, 35, 7), z = play(S, 35, 7, true); ok(JSON.stringify(x.m) === JSON.stringify(y.m), 'the same presses: the same chase, byte for byte'); ok(same(x.R, z.R), 'and put away and taken up again after every ball: the same score (' + x.R.score + ')');
  ok(x.m.o.seed === S.seed && x.m.rng.seed === S.seed, 'the match runs on the seed of the day'); }

// ---- what it is worth
ok(D.dailyScore({ won: true, runs: 52, ballsLeft: 4, lost: 4 }) === 1460 && D.dailyScore({ won: false, runs: 40, ballsLeft: 0, lost: 7 }) === 120, 'the sum: 1,000 for winning, 10 a run, 25 a ball left, 40 off a wicket');
{ const S = D.generateDailyScenario('2026-12-23'), m = D.dailyMatch(S, { official: true }), id = (i) => m.batTeam.players[i].id;
  const ball = (o) => { if (m.needBowler) m.setBowler(m.suggestBowler(m.rng)); const st = id(m.inn.striker), ns = id(m.inn.nonStriker); return m.apply(Object.assign({ total: 0, bat: 0, wd: 0, nb: 0, b: 0, lb: 0, boundary: 0, legal: true, wicket: null, ends: { [st]: 1, [ns]: -1 } }, o)); }, runs = (n) => ball({ total: n, bat: n, boundary: n === 4 || n === 6 ? n : 0 }), out = () => ball({ wicket: { how: 'bowled', id: id(m.inn.striker) } });
  [6, 4, 0, 1, 4].forEach(runs); ball({ total: 1, wd: 1, wide: true, legal: false }); out(); [6, 6, 0, 4, 1].forEach(runs); out(); [4, 6, 6].forEach(runs); const n = m.inn.balls; D.forfeit(m); ok(m.inn.balls === n + 1 && m.inn.over[m.inn.over.length - 1].k === 'dot', 'a ball that was walked away from is a dot'); while (!m.done) runs(1);
  const R = D.dailyResult(m), text = D.shareText(R); ok(R.won && R.runs === 52 && R.wkts === 3 && R.lost === 2 && R.score === 1000 + 520 + 25 * R.ballsLeft - 80, `a wicket that had gone before the start is not held against him (${R.wkts} down, ${R.lost} of them his)`);
  ok(text === 'Top of Off \u2014 Daily Chase 2026-12-23\nWON by 7 wkts (' + R.ballsLeft + ' balls left) | Score: ' + R.score + '\n🟣🟢⚪🟡🟢🔵🔴\n🟣🟣⚪🟢🟡🔴\n🟢🟣🟣⚪🟡🟡\n' + '🟡'.repeat(R.overs[3].length), 'the text to share:\n' + text.replace(/^/gm, '       '));
  const L = (o) => D.verdict(Object.assign({ won: false, tied: false, target: 52, runs: 44, wkts: 6, ballsLeft: 0 }, o)); ok(L({}) === 'LOST by 7 runs' && L({ runs: 50, wkts: 10 }) === 'LOST by 1 run (all out)' && L({ tied: true, runs: 51 }) === 'TIED (scores level)' && L({ won: true, runs: 52, wkts: 9 }) === 'WON by 1 wkt (last ball)' && L({ won: true, wkts: 2, ballsLeft: 1 }) === 'WON by 8 wkts (1 ball left)', 'won, lost, tied and off the last ball all read right');
  ok(/practice, not official/.test(D.shareText(Object.assign({}, R, { official: false }))) && !/practice/.test(text), 'practice says that it is practice'); }
