['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match','tour'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK, TR = CK.tour;
const champs = {}; let scores = { t20: [], odi: [] }, wk = { t20: [], odi: [] }, chase = { t20: 0, odi: 0 }, n = { t20: 0, odi: 0 };
for (let s = 1; s <= 300; s++) {
  const kind = s % 2 ? 't20' : 'odi', T = TR.create({ kind, user: 'ZIM', overs: kind === 't20' ? 20 : 50, seed: s });
  let guard = 0;
  while (!T.champion && guard++ < 30) { TR.advance(T); if (!T.champion) TR.simUser(T); }
  if (!T.champion) throw new Error('no champion');
  if (T.fixtures.length !== 15) throw new Error('fixtures ' + T.fixtures.length);
  champs[T.champion] = (champs[T.champion] || 0) + 1;
  for (const f of T.fixtures) { n[kind]++; scores[kind].push(f.res.inns[0].runs); wk[kind].push(f.res.inns[0].wkts); if (f.res.winner === f.res.inns[1].side) chase[kind]++; }
}
const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
console.log('champions', JSON.stringify(champs));
for (const k of ['t20', 'odi']) console.log(k, 'first-innings avg', avg(scores[k]), 'wkts', avg(wk[k]), 'chases won', (100 * chase[k] / n[k]).toFixed(0) + '%');
const T = TR.create({ kind: 't20', user: 'PAK', overs: 10, seed: 9 }); TR.advance(T);
console.log('next for PAK:', JSON.stringify(TR.pending(T)), TR.status(T));
console.log(TR.table(T, 'A').map((r) => r.key + ' ' + r.pts + ' ' + r.nrr.toFixed(2)).join(' | '));
