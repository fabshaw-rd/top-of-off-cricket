// The cards between overs (overCard in src/ui/graphics.js): what they say against the book. Whole matches are played by the engine and
// the card is taken at the end of every over; how it looks and behaves is tools/overcard.js's business.
import * as Core from '../src/core/index.js';
import { Gfx } from '../src/ui/graphics.js';
const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) process.exitCode = 1; };
const text = (h) => h.replace(/<[^>]+>/g, ' ').replace(/&middot;/g, '·').replace(/\s+/g, ' ').trim(), sum = (l) => l.reduce((a, b) => a + b, 0), F = Core.F;
const match = (o) => new Core.Match(Object.assign({ seed: 5, format: 'short', overs: 12, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'hard', pitch: 'flat', noRain: true, auto: true }, o));
// every over of a match. at(m, last over, its rows in the log)
function play(m, at, most) {
  const sim = new Core.Sim({ rng: m.rng, pitch: m.pitch, diff: m.simDiff(), preDelay: 0 });
  for (let n = 0; n < (most || 4000) && !m.done; n++) {
    if (m.needBowler) m.setBowler(m.suggestBowler(m.rng)); sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx()); let g = 0; while (sim.phase !== 'dead' && g++ < 9000) sim.update(1 / 60); sim.events.length = 0;
    const res = m.apply(sim.outcome); if (res.inningsEnd && !res.matchEnd) m.startNextInnings(); else if (res.overEnd && !res.matchEnd) at(m, m.inn.overs.at(-1));
  }
}
const seen = { map: 0, stand: 0, wheel: 0 }, turns = [], wrong = { over: [], stand: [], wheel: [], turn: [], html: [] }; let left = 0, offLeft = 0, extras = 0, many = 0, lines = 0;
const WANT = ['map', 'stand', 'wheel'], RUNS = { 'No run': 0, Four: 4, Six: 6, Wide: 1 };
const worth = (t, chip) => (t in RUNS ? RUNS[t] : t === 'Wicket' ? null : t === 'No ball' ? 1 : /^No ball/.test(t) ? 1 + +/\d+/.exec(t)[0] : +/\d+/.exec(t)[0]);
for (let s = 1; s <= 10; s++) play(match({ seed: s, user: s % 2 ? 'PAK' : 'SL', opp: s % 3 ? 'AUS' : 'ENG' }), (m, ov) => {
  const inn = m.inn, n = m.overNo, c = Gfx.overCard(m, 'Any key'), key = WANT[(n - 1) % 3], h = c.html; seen[c.key]++;
  if (/undefined|NaN|null|Infinity/.test(h) || (h.match(/<svg/g) || []).length !== (h.match(/<\/svg>/g) || []).length || (h.match(/<div/g) || []).length !== (h.match(/<\/div>/g) || []).length) wrong.html.push([s, m.cur, n]);
  // its turn; or the one whose turn it was had nothing to show: a stand that has not begun, two men who have not scored
  const scored = (i) => inn.log.some((r) => r[0] === i && r[2]), stand = inn.balls - (inn.fow.length ? inn.fow.at(-1).balls : 0);
  if (c.key !== key && !(key === 'stand' && !stand) && !(key === 'wheel' && !scored(inn.striker) && !scored(inn.nonStriker))) wrong.turn.push([s, m.cur, n, c.key]); turns.push(c.key === key);
  if (c.key === 'map') {
    const t = [...h.matchAll(/<li class="t-(\w+)"><i>(.)<\/i><b>(\d+|&ndash;)<small>km\/h<\/small><\/b><span>([^<]*)<\/span><em>([^<]*)<\/em>/g)], runs = t.map((x) => worth(x[5])), wk = t.filter((x) => x[1] === 'wkt').length, dots = (h.match(/<circle/g) || []).length, rows = inn.log.slice(-ov.chips.length);
    const good = t.length === ov.chips.length && t.filter((x) => x[2] !== '+').length === 6 && t.every((x) => +x[3] > 50 && +x[3] < 165 && x[4]) && wk === ov.chips.filter((x) => x.k === 'wkt').length && (wk || sum(runs) === ov.runs) && dots === rows.filter((r) => r[5] !== null).length
      && t.every((x, i) => x[1] === (rows[i][4] ? 'wkt' : rows[i][3] ? 'bnd' : ov.chips[i].k === 'dot' ? 'dot' : 'run')) && text(h).includes(ov.runs + (ov.runs === 1 ? ' run' : ' runs'));
    if (!good) wrong.over.push([s, m.cur, n, ov.runs, runs, ov.chips.map((x) => x.t).join()]); if (t.length > 6) many++;
  } else if (c.key === 'stand') {
    // the stand from the book: what has been added since the last wicket, and since when these two have been in
    const last = inn.fow.length ? inn.fow.at(-1) : { runs: 0, balls: 0 }, t = [...h.matchAll(/<div class="([abx])"><b>(\d+)(?:<small>(\d+)<\/small>)?<\/b><span>([^<]*)/g)], by = (k) => t.find((x) => x[1] === k), tot = [...h.matchAll(/<div><b>([\d.]+)<\/b><span>([^<]*)/g)].map((x) => x[1]);
    const x = by('x') ? +by('x')[2] : 0, a = by('a'), b = by('b'), w = [...h.matchAll(/<i class="([abx])" style="flex-grow:(\d+)"/g)]; extras += x;
    const alone = !inn.fow.length && [[a, inn.striker], [b, inn.nonStriker]].every(([q, i]) => +q[2] === inn.bat[i].runs && +q[3] === inn.bat[i].balls);
    if (!(+tot[0] === inn.runs - last.runs && +tot[1] === inn.balls - last.balls && tot[2] === (6 * tot[0] / tot[1]).toFixed(2) && +a[2] + +b[2] + x === +tot[0] && (inn.fow.length || alone) && +a[3] <= inn.bat[inn.striker].balls && a[4] === inn.bat[inn.striker].name && b[4] === inn.bat[inn.nonStriker].name && (!+tot[0] || sum(w.map((q) => +q[2])) === +tot[0]))) wrong.stand.push([s, m.cur, n, tot, t.map((q) => q.slice(1, 4).join(' '))]);
  } else {
    const i = scored(inn.striker) ? inn.striker : inn.nonStriker, b = inn.bat[i], p = m.batTeam.players[i], mine = inn.log.filter((r) => r[0] === i && r[2] && r[7] !== null), nums = [...h.matchAll(/<text[^>]*>(\d+)<\/text>/g)].map((x) => +x[1]), k = [...h.matchAll(/class="w([146])"\/>/g)].map((x) => +x[1]);
    // off is off: a left-hander's is on the other side of the ground
    const off = sum(mine.filter((r) => (p.hand < 0 ? -r[7] : r[7]) > 0).map((r) => r[2])), pct = +/(\d+)% on the off side/.exec(h)[1]; if (p.hand < 0) { left++; offLeft += off; } lines += mine.length;
    if (!(text(h).includes(b.name) && sum(nums) === sum(mine.map((r) => r[2])) && sum(nums) <= b.runs && k.length === mine.length && k.filter((x) => x === 6).length === b.sixes && k.filter((x) => x === 4).length === b.fours && Math.abs(pct - 100 * off / sum(nums)) < 1)) wrong.wheel.push([s, m.cur, n, b.name, b.runs, nums, pct]);
  }
});
const show = (l) => (l.length ? ' ' + JSON.stringify(l.slice(0, 3)) : '');
ok(turns.length > 150 && !wrong.html.length, `${turns.length} cards from ten matches, all of them whole` + show(wrong.html));
ok(!wrong.turn.length && turns.filter(Boolean).length > 0.85 * turns.length, `pitch map, partnership, wagon wheel, in turn: ${JSON.stringify(seen)}; one gave way to the next ${turns.filter((x) => !x).length} times` + show(wrong.turn));
ok(!wrong.over.length && many > 5, `the map: a ball for every ball (${many} overs of more than six), its pace and its name, its colour, and the runs add up` + show(wrong.over));
ok(!wrong.stand.length && extras > 0, 'the stand: runs, balls and rate since the last wicket, shared out between the two of them and the extras' + show(wrong.stand));
ok(!wrong.wheel.length && left > 3 && offLeft > 0, `the wheel: ${lines} scoring strokes, every run in one of the eight, off and leg the right way round for ${left} left-handers` + show(wrong.wheel));
// a match picked up half way through, and one saved before the pace of a ball was kept
{ let first = null, stands = 0, off = [];
  for (let seed = 1; seed <= 16; seed++) { const m = Core.Match.scenario({ seed, format: 'short', overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: false, difficulty: 'hard', pitch: 'flat', noRain: true }, { first: 160, runs: 90, wkts: 4, balls: 72, in: [4, 5], inRuns: [22, 9] }); m.o.auto = true;
    play(m, () => { const c = Gfx.overCard(m, ''); first = first || [m.overNo, c]; if (c.key === 'stand' && !m.inn.fow.length) { stands++; if (+/<b>(\d+)<\/b><span>runs?/.exec(c.html)[1] !== m.inn.runs - 90 || !/Together in this chase/.test(c.html)) off.push([seed, m.overNo]); } }, 30); }
  ok(first[0] === 13 && first[1].key === 'map' && /Required rate <b>\d/.test(first[1].html), 'taken up at 90-4 after twelve: the over that has just been bowled, and the rate they need'); ok(stands > 1 && !off.length, `and the stand counts from there (${stands} of them)` + show(off)); }
{ const m = match({ seed: 2 }); let c = null; play(m, () => { if (!c) { delete m.inn.sentDown; const j = Core.Match.fromJSON(JSON.parse(JSON.stringify(m))); c = Gfx.overCard(j, ''); } }, 9); ok(c.key === 'map' && !/undefined|NaN/.test(c.html) && (c.html.match(/&ndash;/g) || []).length >= 6, 'a match saved by an older version: a dash where the pace would be'); }
{ const m = match({ seed: 4, format: 'test', days: 3, dayOvers: 30 }); let c = null; play(m, () => { c = c || Gfx.overCard(m, ''); }, 9); ok(/wickets? in hand/.test(c.html) && !/Heading|Required/.test(c.html), 'a Test: neither a rate to keep up with nor a total to head for'); }
