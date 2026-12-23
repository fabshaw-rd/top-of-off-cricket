// The Daily Chase: one five-over chase a day, the same for everybody. All of it follows from the date (UTC, 'YYYY-MM-DD') and nothing
// else: the sides, the ground, the sky, what has to be made, who bowls which over, the field he bowls to and every ball he means to
// bowl. The date is hashed (FNV-1a) into the seed of a generator of the day's own (mulberry32, util.js), and that same seed is the
// match's, so the luck of each ball is the day's as well. What the player does with it is the only thing that differs.
// The score and the text to share are worked out here too: a server that keeps the table can check them with the same code.
import * as AI from './ai.js';
import * as Teams from './teams.js';
import { Match } from './match.js';
import { clamp, fnv1a, makeRng } from './util.js';

// v goes up whenever the same date would give another scenario, or the same presses another score
// (2: the ball loses its shine by the state it is in, not only by its age)
const RULES = { v: 2, overs: 5, level: 'daily', least: 43, most: 67, points: { win: 1000, run: 10, ball: 25, wicket: 40 } };
const SEAM = [7, 8, 10], REST = [5, 6, 9];                 // who bowls, by his place in the side (teams.js): the quicks; the all-rounders and the leg-spinner
const SPARE = 10;                                          // balls laid down for each over: enough for four extras, and round again after that
const QUICK_FIELDS = ['attack', 'attack'], LATE_FIELD = 'defend';

const isDate = (d) => /^\d{4}-\d\d-\d\d$/.test(d);
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const alike = (a, b) => { const p = rgb(a.shirt), q = rgb(b.shirt); return Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) < 90; };          // shirts too close in colour to tell the sides apart

function generateDailyScenario(date) {
  if (!isDate(date)) throw new Error('a day is YYYY-MM-DD: ' + date);
  const seed = fnv1a(date), r = makeRng(seed), all = Teams.DEFAULTS.filter((t) => !t.squad && !t.career);
  // two sides that belong on the same field, in shirts that can be told apart
  const user = r.pick(all), opp = r.pick(all.filter((t) => t !== user && Math.abs(t.rate.overall - user.rate.overall) <= 12 && !alike(t, user)));
  const g = r.pick(Teams.GROUNDS), pitch = r.chance(0.6) ? g.pitch : r.pick(['flat', 'green', 'dusty']);
  const night = r.chance(0.45), weather = night ? r.pick(['sunny', 'sunny', 'overcast', 'hazy']) : r.pick(['sunny', 'golden', 'overcast', 'hazy']);
  const wkts = r.chance(0.5) ? 1 : 2;
  // the bowling: a quick man to open and one to finish, three of the other four in between, an over each
  const quick = r.shuffle(SEAM), order = [quick[0], ...r.shuffle([quick[2], ...REST]).slice(0, 3), quick[1]], side = Teams.build(opp.key, true);
  const men = order.map((i) => side.players[i]), plan = r.fork('plan');
  const balls = men.map((p, o) => Array.from({ length: SPARE }, () => {
    const d = AI.planDelivery(p.bowl, { death: o === RULES.overs - 1, aggr: 0.6 }, plan), round = (x) => Math.round(x * 1e4) / 1e4;
    return { v: d.v, L: round(d.L), dx: round(d.dx), q: round(AI.release(p.bowl, plan)), nb: plan.chance(AI.NO_BALL) };
  }));
  const S = { v: RULES.v, date, seed, overs: RULES.overs, level: RULES.level, user: user.key, opp: opp.key, userName: user.name, oppName: opp.name,
    ground: g.key, venue: g.name + (g.city ? ', ' + g.city : ''), pitch, weather, night, wkts, in: wkts === 1 ? [0, 2] : [2, 3],
    bowlers: men.map((p) => ({ id: p.id, name: p.name, label: p.bowl.label })),
    fields: [...QUICK_FIELDS, r.pick(['balanced', 'spread', LATE_FIELD]), LATE_FIELD, LATE_FIELD], balls, target: 0 };
  S.target = target(S, user, opp, g, r); S.rate = Math.round(S.target / RULES.overs * 100) / 100;
  return S;
}
// What a decent player makes in those five overs, fitted to some 800 innings of simulated batsmen (30 to 50 ms out in their timing) over
// 130 days, and then a little either way. Nothing but sums in it, so that no two browsers can round it differently.
function target(S, user, opp, g, r) {
  const par = 52.4 - 0.34 * ((g.a + g.b) / 2 - 64) + (S.pitch === 'green' ? 1 : S.pitch === 'dusty' ? -3 : 0) + (S.weather === 'overcast' ? -1.4 : S.weather === 'hazy' ? -2.8 : 0) + (S.night ? 2.4 : 0)
    + 0.28 * (user.rate.bat - 85) - 0.05 * (opp.rate.bowl - 85) - 0.1 * (opp.rate.field - 85);
  return clamp(Math.round(par + r.range(-7, 8)), RULES.least, RULES.most);
}

// The match itself. more: what is the player's own business (autoRun), and whether this is the one that counts (official)
function dailyMatch(S, more) {
  const { official, autoRun } = more || {};
  return Match.scenario({ seed: S.seed, format: 'short', overs: S.overs, user: S.user, opp: S.opp, userBatsFirst: false, difficulty: S.level, pitch: S.pitch, ground: S.ground, weather: S.weather, night: S.night, autoRun: !!autoRun, noRain: true, stock: true,
    orders: { inn: 1, bowlers: S.bowlers.map((b) => b.id), fields: S.fields, balls: S.balls }, daily: { v: S.v, date: S.date, official: !!official, wkts: S.wkts } },
  { first: S.target - 1, firstWkts: 6, wkts: S.wkts, in: S.in });
}

const matchFrom = (json) => Match.fromJSON(json);
// Walking away from a ball that has been bowled does not make it unbowled: it goes in the book as a dot. Returns what apply() does
function forfeit(m) {
  const at = {}, st = m.batTeam.players[m.inn.striker].id, ns = m.batTeam.players[m.inn.nonStriker].id; at[st] = 1; at[ns] = -1;
  return m.apply({ total: 0, bat: 0, wd: 0, nb: 0, b: 0, lb: 0, boundary: 0, legal: true, wide: false, noBall: false, wicket: null, shot: null, touchedBat: false, starts: at, ends: Object.assign({}, at) });
}

// ---- what it was worth
// won: 1,000; ten a run; 25 for every ball not needed; 40 off for every wicket lost since the start (not the ones that had gone already)
const dailyScore = (o) => { const P = RULES.points; return (o.won ? P.win : 0) + o.runs * P.run + o.ballsLeft * P.ball - o.lost * P.wicket; };
// a letter a ball: 6, 4, r (one, two or three run), . (nothing), W, x (a wide, a no-ball, byes)
const MARK = { six: '6', four: '4', run: 'r', dot: '.', wkt: 'W', extra: 'x' };
// a finished chase in short: what is kept, sent and shared
function dailyResult(m) {
  const D = m.o.daily, inn = m.innings[1], won = !!m.result && m.result.winner === 'user', tied = !!m.result && !m.result.winner;
  const R = { v: D.v, date: D.date, seed: m.o.seed, official: !!D.official, won, tied, target: m.target, runs: inn.runs, wkts: inn.wkts, lost: inn.wkts - D.wkts, balls: inn.balls, ballsLeft: m.totalBalls - inn.balls,
    overs: inn.overs.map((o) => o.chips.map((c) => MARK[c.k]).join('')) };
  R.score = dailyScore(R); return R;
}
const s = (n, one, many) => n + ' ' + (n === 1 ? one : many || one + 's');
function verdict(R) {
  if (R.won) return 'WON by ' + s(10 - R.wkts, 'wkt') + ' (' + (R.ballsLeft ? s(R.ballsLeft, 'ball') + ' left' : 'last ball') + ')';
  return R.tied ? 'TIED (scores level)' : 'LOST by ' + s(R.target - 1 - R.runs, 'run') + (R.wkts >= 10 ? ' (all out)' : '');
}
// The text for a friend: no more of the day in it than the date, so it gives nothing away
const BALL = { 6: '\u{1F7E3}', 4: '\u{1F7E2}', r: '\u{1F7E1}', '.': '\u26AA', W: '\u{1F534}', x: '\u{1F535}' };          // six purple, four green, runs yellow, dot white, wicket red, extra blue
function shareText(R) {
  return 'Top of Off \u2014 Daily Chase ' + R.date + (R.official ? '' : ' (practice, not official)') + '\n' + verdict(R) + ' | Score: ' + R.score + '\n' + R.overs.map((o) => [...o].map((c) => BALL[c]).join('')).join('\n');
}

export { RULES, isDate, generateDailyScenario, dailyMatch, matchFrom, forfeit, dailyScore, dailyResult, verdict, shareText };
