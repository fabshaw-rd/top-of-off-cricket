['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
let shown = 0;
for (let seed = 1; seed <= 30 && shown < 5; seed++) {
  const rng = CK.util.makeRng(seed);
  const m = new CK.Match({ overs: 20, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: 'medium', pitch: 'flat', auto: true });
  const dbg = [];
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0, debug: dbg });
  while (!m.done && shown < 5) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff();
    sim.newBall(m.ballCtx());
    const tl = []; let guard = 0, lastLog = -1;
    while (sim.phase !== 'dead' && guard++ < 200000) {
      sim.update(1 / 240);
      for (const e of sim.events) tl.push(`  ${e.at.toFixed(2)} ${e.type} ${e.type === 'bat' ? e.kind + ' ' + (e.res.shot || '') + ' sp=' + (e.sp || 0).toFixed(1) : ''}${e.name ? ' ' + e.name : ''}${e.f !== undefined ? ' [' + sim.fielders[e.f].label + ' at ' + sim.fielders[e.f].x.toFixed(1) + ',' + sim.fielders[e.f].z.toFixed(1) + ']' : ''}${e.end ? ' end=' + e.end : ''}`);
      sim.events.length = 0;
      if (sim.phase === 'play' && Math.floor(sim.tPlay / 0.5) !== lastLog) { lastLog = Math.floor(sim.tPlay / 0.5); const b = sim.ball; const p = sim.primary;
        tl.push(`     t=${sim.t.toFixed(2)} ball(${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)}) v=${Math.hypot(b.vx,b.vz).toFixed(1)} live=${sim.liveCatch} holder=${sim.holder ? sim.holder.label : '-'} primary=${p ? p.label + (p.icpt ? ' icpt t=' + p.icpt.t.toFixed(2) + (p.icpt.chase ? ' chase' : '') + (p.icpt.gone ? ' gone' : '') + (p.icpt.air ? ' air' : '') : '') : '-'} bats z=${sim.bats.map(x => x.z.toFixed(1) + x.state[0]).join('/')}`); }
    }
    const o = sim.outcome;
    if (o.wicket && o.wicket.how === 'run out') { shown++; console.log(`--- seed ${seed} over ${m.oversText(m.inn.balls)}: run out, debug ${JSON.stringify(dbg[dbg.length - 1])}`); console.log(tl.join('\n')); }
    const r = m.apply(o);
    if (r.inningsEnd && !r.matchEnd) m.startSecondInnings();
  }
}
