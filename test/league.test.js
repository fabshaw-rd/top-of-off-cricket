import * as Core from '../src/core/index.js';
const LG = Core.league;
const champs = {};
for (let s = 1; s <= 40; s++) {
  const L = LG.create({ user: 'KCM', overs: 20, seed: s }), rng = Core.util.makeRng(s);
  while (!L.drafted) { LG.draftAI(L, rng); if (!L.drafted) { const P = LG.pool(L, L.round); LG.draftPick(L, L.user, P[0]); } }
  let g = 0; while (!L.champion && g++ < 40) { LG.advance(L); if (!L.champion) LG.simUser(L); }
  if (L.fixtures.length !== 28 + 3) throw new Error('fixtures ' + L.fixtures.length);
  champs[L.champion] = (champs[L.champion] || 0) + 1;
  if (s === 1) { console.log(LG.table(L).map((r) => r.key + ' ' + r.pts + ' ' + r.nrr.toFixed(2)).join(' | ')); console.log(L.log.slice(0, 3).join('; ')); console.log(Core.teams.TEAMS.filter(t=>t.squad).map(t => t.key + ' ' + t.rate.overall).join(' ')); }
}
console.log('champions', JSON.stringify(champs));
