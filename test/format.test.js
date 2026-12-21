// Plays whole matches in each format, computer against computer, and checks the book adds up.
// node test/format.test.js [n]
['util', 'physics', 'batting', 'batsmen', 'fielding', 'ai', 'actions', 'bowlers', 'sim', 'teams', 'match', 'talk'].forEach((f) => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
const N = +(process.argv[2] || 6);
let fail = 0; const bad = (m) => { fail++; if (fail < 20) console.log('FAIL', m); };
function play(opts, seed, talk) {
  const rng = CK.util.makeRng(seed);
  const m = new CK.Match(Object.assign({ user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: 'flat', auto: true }, opts));
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 });
  const t = talk ? new CK.Commentator(CK.util.makeRng(seed + 99)) : null;
  let guardB = 0, lines = 0, first = true;
  const take = (ls) => { for (const l of ls) { lines++; if (/\{|\}|undefined|NaN|null/.test(l.text)) bad('line: ' + l.text); } };
  while (!m.done && guardB++ < 40000) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
    if (t && first) { take(t.intro(m)); first = false; }
    let g = 0;
    while (sim.phase !== 'dead' && g++ < 200000) { sim.update(1 / 60); if (t) for (const e of sim.events) take(t.onEvent(e, sim, m)); sim.events.length = 0; }
    const o = sim.outcome, r = m.apply(o);
    if (t) take(t.onBall(o, r, m, sim));
    if (r.inningsEnd && !r.matchEnd) { m.startNextInnings(m.aiFollowOn()); first = true; }
  }
  if (!m.done) bad('match never finished ' + JSON.stringify(opts));
  // the book must add up
  for (const inn of m.innings) {
    const bat = inn.bat.reduce((a, b) => a + b.runs, 0), ex = inn.extras.wd + inn.extras.nb + inn.extras.b + inn.extras.lb;
    if (bat + ex !== inn.runs) bad('innings total ' + inn.runs + ' != ' + bat + '+' + ex);
    const bb = Object.values(inn.bowl).reduce((a, b) => a + b.balls, 0);
    if (bb !== inn.balls) bad('balls bowled ' + bb + ' != ' + inn.balls);
    if (!m.isTest) for (const b of Object.values(inn.bowl)) if (b.balls > m.maxPerBowler * 6) bad('bowler over quota');
  }
  const j = CK.Match.fromJSON(JSON.parse(JSON.stringify(m)));
  if (JSON.stringify(j.result) !== JSON.stringify(m.result) || j.innings.length !== m.innings.length) bad('save and restore differ');
  return { m, lines };
}
const sum = (label, opts, n) => {
  const R = { win: 0, draw: 0, tie: 0, inns: 0, runs: 0, balls: 0, wk: 0, innN: 0, decl: 0, fo: 0, text: {}, lines: 0, maxBalls: 0 };
  for (let s = 1; s <= n; s++) {
    const { m, lines } = play(opts, s * 3 + 1, true);
    R.lines += lines;
    if (m.result.draw) R.draw++; else if (m.result.winner === null) R.tie++; else R.win++;
    if (/innings/.test(m.result.text)) R.inns++;
    let tb = 0;
    for (const i of m.innings) { R.runs += i.runs; R.balls += i.balls; R.wk += i.wkts; R.innN++; if (i.declared) R.decl++; tb += i.balls; }
    if (m.innings.length >= 3 && m.innings[1].side === m.innings[2].side) R.fo++;
    if (tb > R.maxBalls) R.maxBalls = tb;
    if (m.isTest && tb > m.matchOvers * 6) bad('more play than the match allows');
    if (s === 1) R.sample = m.innings.map((i, k) => m.inningsName(k).replace(/,.*/, '').slice(0, 3) + ' ' + i.runs + '-' + i.wkts + (i.declared ? 'd' : '') + ' (' + m.oversText(i.balls) + ')').join(' | ') + ' => ' + m.result.text;
  }
  console.log(`${label}: results ${R.win} (by an innings ${R.inns}), draws ${R.draw}, ties ${R.tie}; run rate ${(R.runs / R.balls * 6).toFixed(2)}, ${(R.balls / Math.max(1, R.wk)).toFixed(0)} balls a wicket, innings avg ${(R.runs / R.innN).toFixed(0)}, declared ${R.decl}, follow-ons ${R.fo}, lines a ball ${(R.lines / R.balls).toFixed(2)}`);
  console.log('   e.g. ' + R.sample);
};
const t0 = Date.now();
sum('Short 5 overs', { format: 'short', overs: 5 }, N);
sum('T20I', { format: 't20' }, N);
sum('ODI', { format: 'odi' }, Math.max(2, N >> 1));
sum('Test 3 days x 20', { format: 'test', days: 3, dayOvers: 20 }, N);
sum('Test 5 days x 30', { format: 'test', days: 5, dayOvers: 30 }, N);
sum('Test 5 days x 90', { format: 'test', days: 5, dayOvers: 90 }, Math.max(2, N >> 1));
sum('Uneven: IND v SCO T20', { format: 't20', user: 'IND', opp: 'SCO' }, N);
console.log((Date.now() - t0) + ' ms', fail ? fail + ' FAILED' : 'all good');
process.exit(fail ? 1 : 0);
