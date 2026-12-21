// Runs whole simulated matches through the commentary box and checks every line it produces.
// node test/talk.test.js [matches] [overs] [v]
['util', 'physics', 'batting', 'batsmen', 'fielding', 'ai', 'actions', 'bowlers', 'sim', 'teams', 'match', 'talk'].forEach((f) => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
const N = +(process.argv[2] || 12), OVERS = +(process.argv[3] || 5), VERBOSE = process.argv[4] === 'v';
const { BANK, TONE } = CK.talk;
let fail = 0;
const bad = (msg) => { fail++; if (fail < 30) console.log('FAIL', msg); };

// the bank itself
let total = 0;
for (const k in BANK) {
  if (!TONE[k]) bad('no tone for ' + k);
  const seen = new Set();
  for (const t of BANK[k]) {
    total++;
    if (seen.has(t)) bad('duplicate line in ' + k + ': ' + t);
    seen.add(t);
    const words = t.split(/\s+/).length;
    if (words > 16) bad('too long (' + words + ' words): ' + t);
    if (/[<>&]|\bundefined\b|NaN/.test(t)) bad('odd text: ' + t);
  }
}
for (const k in TONE) if (!BANK[k]) bad('tone without lines: ' + k);

const stats = { balls: 0, lines: 0, silent: 0, kinds: {}, words: 0, repeatsClose: 0, maxPerBall: 0 };
const pairs = ['PAK', 'AUS', 'IND', 'ENG', 'RSA', 'NZL', 'SRL', 'WIN'];
let sample = [];
for (let seed = 1; seed <= N; seed++) {
  const rng = CK.util.makeRng(seed * 13 + 5);
  const talk = new CK.Commentator(CK.util.makeRng(seed * 31 + 7));
  const m = new CK.Match({ overs: OVERS, user: pairs[seed % 8], opp: pairs[(seed + 3) % 8], userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: ['flat', 'green', 'dusty'][seed % 3], auto: true });
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 });
  const recent = [];
  const take = (lines, tag) => {
    for (const l of lines) {
      stats.lines++; stats.kinds[l.kind] = (stats.kinds[l.kind] || 0) + 1; stats.words += l.text.split(/\s+/).length;
      if (/\{|\}|undefined|NaN|null|\s\s|\.\.|^\s|\s$/.test(l.text)) bad('unfilled or untidy line [' + l.kind + ']: ' + l.text);
      if (!/[.!?…]$/.test(l.text)) bad('no full stop [' + l.kind + ']: ' + l.text);
      if (typeof l.pri !== 'number' || typeof l.ttl !== 'number' || typeof l.mood !== 'number') bad('bad tone on ' + l.kind);
      if (BANK[l.kind].length > 3 && recent.slice(-2).indexOf(l.text) >= 0 && !/^\d/.test(l.text)) stats.repeatsClose++;
      recent.push(l.text); if (recent.length > 40) recent.shift();
      if (seed === 1) sample.push(tag + '  ' + l.text);
    }
    return lines.length;
  };
  let first = true;
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff();
    sim.newBall(m.ballCtx());
    if (first) { take(talk.intro(m), 'intro'); first = false; }
    let guard = 0, n = 0;
    const tag = m.oversText(m.inn.balls);
    while (sim.phase !== 'dead' && guard++ < 200000) {
      sim.update(1 / 60);
      for (const e of sim.events) n += take(talk.onEvent(e, sim, m), tag);
      sim.events.length = 0;
    }
    for (const e of sim.events) n += take(talk.onEvent(e, sim, m), tag);
    sim.events.length = 0;
    const o = sim.outcome, r = m.apply(o);
    n += take(talk.onBall(o, r, m, sim), tag + (o.wicket ? ' W' : o.boundary ? ' ' + o.boundary : ''));
    stats.balls++; if (!n) stats.silent++; if (n > stats.maxPerBall) stats.maxPerBall = n;
    if (r.inningsEnd && !r.matchEnd) { m.startSecondInnings(); first = true; }
  }
}
if (VERBOSE) console.log(sample.join('\n'));
const used = Object.keys(stats.kinds).length, all = Object.keys(BANK).length;
console.log(`${total} lines in ${all} kinds; ${N} matches of ${OVERS} overs: ${stats.balls} balls, ${stats.lines} lines (${(stats.lines / stats.balls).toFixed(2)} a ball, ${(stats.words / stats.lines).toFixed(1)} words each), silent balls ${(100 * stats.silent / stats.balls).toFixed(0)}%, most on one ball ${stats.maxPerBall}`);
console.log('kinds heard', used + '/' + all, 'never heard:', Object.keys(BANK).filter((k) => !stats.kinds[k]).join(', ') || 'none');
console.log('same line again within two lines:', stats.repeatsClose);
if (process.argv[4] === 'k') console.log(Object.entries(stats.kinds).sort((a, b) => b[1] - a[1]).map((x) => x[0] + ' ' + x[1]).join(', '));
console.log(fail ? fail + ' FAILED' : 'all good');
process.exit(fail ? 1 : 0);
