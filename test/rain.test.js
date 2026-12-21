['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
function play(plan, seed) {
  const m = new CK.Match({ format: 't20', user: 'PAK', opp: 'AUS', userBatsFirst: true, weather: 'overcast', rainPlan: plan });
  m.autoPlay = true;
  const rng = CK.util.makeRng(seed), sim = new CK.Sim({ seed, pitch: 'flat', diff: m.simDiff(), preDelay: 0 });
  const notes = [];
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
    let g = 0; while (sim.phase !== 'dead' && g++ < 200000) sim.update(1 / 60); sim.events.length = 0;
    const r = m.apply(sim.outcome);
    if (r.rain) notes.push('rain in inns ' + (m.cur + 1) + ' at ' + m.oversText(m.inn.balls) + ': ' + JSON.stringify(r.rain));
    if (r.inningsEnd && !r.matchEnd) { m.startNextInnings(false); notes.push('target ' + m.target + ' in ' + m.overs + ' overs'); }
  }
  return notes.join(' | ') + ' => ' + m.innings.map((i) => i.runs + '-' + i.wkts + ' (' + m.oversText(i.balls) + ')').join(', ') + ' ' + m.result.text + ' ' + (m.result.sub || '');
}
console.log(play({ inn: 0, atOver: 8, lost: 6, done: false }, 3));
console.log(play({ inn: 1, atOver: 10, lost: 5, done: false }, 4));
// fatigue: the same bowler eight overs on the trot
const m = new CK.Match({ format: 'test', days: 5, dayOvers: 90, user: 'PAK', opp: 'AUS', userBatsFirst: true, auto: true });
const fast = m.bowlTeam.players[7];
for (let o = 0; o < 16; o++) { const id = o % 2 ? m.bowlTeam.players[9].id : fast.id; m.setBowler(id); m.inn.bowl[id].balls += 6; m.inn.balls += 6; m.inn.overs.push({ chips: [], runs: 0, bowler: '', bowlerId: id }); m.inn.bowler = null; if (o % 2 === 0) console.log('after', o / 2 + 1, 'overs: fatigue', m.fatigue(fast.id).toFixed(2), 'pace', (m.tiredBowler(fast).pace * 3.6).toFixed(1)); }
console.log('resources 50/0', m.resources(50, 0).toFixed(1), '20/0', m.resources(20, 0).toFixed(1), '10/5', m.resources(10, 5).toFixed(1));
