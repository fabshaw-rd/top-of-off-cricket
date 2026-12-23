// Everything that lasts beyond one match: the history, career figures, records, and achievements.
import { dailyResult } from '../core/daily.js';
import { ls, submitDailyScore } from './store.js';

const KEY = 'topofoff.records', AKEY = 'topofoff.achieve';
const load = (k, d) => { try { const j = JSON.parse(ls.getItem(k) || 'null'); return j || d; } catch (e) { return d; } };
const save = (k, v) => { try { ls.setItem(k, JSON.stringify(v)); } catch (e) { /* no storage */ } };
const blank = () => ({ v: 1, history: [], players: {}, rec: {} });
let DB = load(KEY, blank());
if (!DB.v) DB = blank();

const ov = (b) => Math.floor(b / 6) + (b % 6 ? '.' + (b % 6) : '');

// Put a finished match in the book. kind: 'match' | 'tournament' | 'league' | 'career' | 'challenge'
function addMatch(m, info) {
  info = info || {};
  const keyOf = (side) => (side === 'user' ? m.o.user : m.o.opp);
  const fmt = m.isTest ? 'Test' : m.fmt.key === 'odi' ? 'ODI' : m.fmt.key === 't20' ? 'T20I' : m.overs + ' overs';
  const entry = {
    at: Date.now(), fmt, kind: info.kind || 'match', venue: info.venue || '',
    user: m.o.user, opp: m.o.opp, userName: m.teams.user.name, oppName: m.teams.ai.name,
    result: m.result.text + (m.result.sub ? ' (' + m.result.sub + ')' : ''), won: m.result.winner === 'user' ? 1 : m.result.winner === 'ai' ? -1 : 0,
    inns: m.innings.filter((i) => i.balls || i.runs).map((i) => ({ t: keyOf(i.side), r: i.runs, w: i.wkts, b: i.balls, d: !!i.declared })),
    potm: info.potm || '',
  };
  DB.history.unshift(entry);
  if (DB.history.length > 60) DB.history.length = 60;
  // every player's figures, both sides
  const seen = {};
  for (const inn of m.innings) {
    if (!inn.balls && !inn.runs) continue;
    const bt = m.teams[inn.side], ft = m.teams[inn.side === 'user' ? 'ai' : 'user'];
    inn.bat.forEach((b) => {
      if (!b.came) return;
      const p = player(bt.key, b.name);
      if (!seen[p.k]) { seen[p.k] = 1; p.m++; }
      p.inns++; p.runs += b.runs; p.balls += b.balls; p.f4 += b.fours || 0; p.s6 += b.sixes || 0;
      if (!b.out) p.no++;
      if (b.runs >= 100) p.h100++; else if (b.runs >= 50) p.h50++;
      if (b.runs > p.hs || (b.runs === p.hs && !b.out)) { p.hs = b.runs; p.hsNo = !b.out; }
      record('bestBat', b.runs * 2 + (b.out ? 0 : 1), { who: b.name, team: bt.name, v: b.runs + (b.out ? '' : '*') + ' (' + b.balls + ')', vs: ft.name, fmt });
    });
    for (const id in inn.bowl) {
      const f = inn.bowl[id];
      if (!f.balls) continue;
      const p = player(ft.key, f.name);
      if (!seen[p.k]) { seen[p.k] = 1; p.m++; }
      p.wk += f.wkts; p.bb += f.balls; p.rc += f.runs;
      if (f.wkts >= 5) p.five++;
      if (f.wkts > p.bestW || (f.wkts === p.bestW && f.runs < p.bestR)) { p.bestW = f.wkts; p.bestR = f.runs; }
      record('bestBowl', f.wkts * 1000 - f.runs, { who: f.name, team: ft.name, v: f.wkts + '-' + f.runs + ' (' + ov(f.balls) + ')', vs: bt.name, fmt });
    }
    record('highTotal', inn.runs, { who: bt.name, v: inn.runs + '-' + inn.wkts + ' (' + ov(inn.balls) + ')', vs: ft.name, fmt });
    if (inn.wkts >= 10) record('lowTotal', -inn.runs, { who: bt.name, v: inn.runs + ' all out', vs: ft.name, fmt });
  }
  save(KEY, DB);
  return entry;
}
function player(team, name) {
  const k = team + '|' + name;
  return DB.players[k] || (DB.players[k] = { k, team, name, m: 0, inns: 0, runs: 0, balls: 0, no: 0, f4: 0, s6: 0, h50: 0, h100: 0, hs: 0, hsNo: false, wk: 0, bb: 0, rc: 0, five: 0, bestW: 0, bestR: 999 });
}
function record(key, score, what) {
  const r = DB.rec[key];
  if (!r || score > r.score) DB.rec[key] = Object.assign({ score, at: Date.now() }, what);
}
function clear() { DB = blank(); save(KEY, DB); }

// ---- achievements
const ACH = [
  ['firstWin', 'Off the mark', 'Win your first match'],
  ['win5', 'Winning habit', 'Win five matches'],
  ['testWin', 'The longest game', 'Win a Test match'],
  ['inningsWin', 'Crushed', 'Win a Test by an innings'],
  ['fifty', 'Raise the bat', 'Score a fifty'],
  ['hundred', 'Three figures', 'Score a hundred'],
  ['fiveFor', 'Five-for', 'Take five wickets in an innings'],
  ['hattrick', 'Hat-trick', 'Take three wickets in three balls'],
  ['maiden', 'Dot, dot, dot', 'Bowl a maiden over'],
  ['yorkerBowled', 'Toe crusher', 'Bowl a batsman with a yorker'],
  ['lastBallSix', 'Last-ball hero', 'Hit a six off the last ball of an innings'],
  ['threeSixes', 'Out of the ground', 'Hit three sixes in an over'],
  ['reverseSix', 'Switch hitter', 'Hit a six with a reverse sweep'],
  ['scoopFour', 'Over the keeper', 'Score a boundary with a scoop'],
  ['lastOverWin', 'Nerves of steel', 'Win a chase in the final over'],
  ['oneRun', 'By a whisker', 'Win a match by one run'],
  ['drsWin', 'Upstairs', 'Win a review'],
  ['runOut', 'Direct hit', 'Run a batsman out while running the fielder yourself'],
  ['tvOut', 'Inches', 'Get a run-out given by the third umpire'],
  ['dlsWin', 'Rain man', 'Win a match decided by DLS'],
  ['tournament', 'World champions', 'Win a tournament'],
  ['league', 'Franchise glory', 'Win the league'],
  ['allChallenges', 'Clutch', 'Complete every challenge'],
  ['academy', 'Graduate', 'Finish the academy'],
  ['careerCap', 'Capped', 'Earn an international call-up in your career'],
  ['careerTon', 'Career best', 'Score a hundred in your career'],
];
let GOT = load(AKEY, {});
let onUnlock = null;
function unlock(key) {
  if (GOT[key]) return false;
  const a = ACH.find((x) => x[0] === key);
  if (!a) return false;
  GOT[key] = Date.now(); save(AKEY, GOT);
  if (onUnlock) onUnlock(a);
  return true;
}
const has = (k) => !!GOT[k];
const winsSoFar = () => DB.history.filter((h) => h.won > 0).length;

// ---- the Daily Chase. One record a day, under daily_YYYY-MM-DD: { at: when the official attempt began, state: 'open' or 'done', match: how
// far it has got, ball: the one that has been bowled and is not in the book yet, result, practice: { n, best } }. It is written as the
// first ball is about to be bowled, not at the end, so starting again is not a way round a bad start: an attempt that was left is taken up
// where it was, and a ball that was walked away from is a dot (forfeit in core/daily.js).
const dayKey = (date) => 'daily_' + date, putDay = (date, r) => save('topofoff.' + dayKey(date), r);
const Daily = {
  get(date) { ls.also(dayKey(date)); const r = load('topofoff.' + dayKey(date), null); return r && r.at ? r : null; },
  // the first attempt of the day begins. False if there has been one already
  open(m) { const D = m.o.daily; if (Daily.get(D.date)) return false; D.at = Date.now(); putDay(D.date, { at: D.at, state: 'open', match: m }); return true; },
  // is this match the attempt that counts? (another tab, or another of his devices, may have been first)
  mine(m) { const D = m.o.daily, r = D && D.official ? Daily.get(D.date) : null; return r && r.at === D.at && r.state === 'open' ? r : null; },
  bowled(m) { const r = Daily.mine(m); if (r) { r.ball = m.ballNo; putDay(m.o.daily.date, r); } },
  keep(m) { const r = Daily.mine(m); if (r) { r.match = m; delete r.ball; putDay(m.o.daily.date, r); } },
  // The end of one, official or not. Returns the result, and for the official one a promise of how it compares
  finish(m) {
    const date = m.o.daily.date, r = Daily.mine(m), R = dailyResult(m); R.official = !!r;
    if (r) { R.at = r.at; putDay(date, Object.assign(r, { state: 'done', result: R, match: undefined, ball: undefined })); return { R, table: submitDailyScore(R) }; }
    const old = Daily.get(date); if (old) { const p = old.practice || (old.practice = { n: 0, best: null }); p.n++; if (p.best === null || R.score > p.best) p.best = R.score; putDay(date, old); }
    return { R, day: old };
  },
};

export const Records = {
  daily: Daily,
  addMatch, clear, unlock, has, winsSoFar, ACH,
  get db() { return DB; }, get got() { return GOT; },
  set onUnlock(f) { onUnlock = f; },
  ov,
};
