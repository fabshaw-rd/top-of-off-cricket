['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
let shown = 0;
for (let seed = 1; seed <= 30 && shown < 6; seed++) {
  const rng = CK.util.makeRng(seed * 13 + 5);
  const m = new CK.Match({ overs: 5, user: 'PAK', opp: 'AUS', userBatsFirst: true, difficulty: 'medium', pitch: 'flat', autoRun: true });
  const dbg = [];
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: 'flat', diff: m.simDiff(), preDelay: 0, debug: dbg });
  while (m.cur === 0 && !m.done && shown < 6) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
    let t0 = null, g = 0, choice = null; const tl = []; let lastLog = -1;
    while (sim.phase !== 'dead' && g++ < 300000) {
      if (sim.phase === 'flight' && !sim.shotUsed) {
        if (t0 === null) { const ci = CK.batting.contactInfo(sim.dTraj, sim.xs);
          const dir = ci.foot === 'front' ? (ci.dx > 0.45 ? 'UO' : ci.dx < -0.14 ? 'UL' : 'U') : (ci.dx > 0.3 ? 'O' : 'UL');
          choice = { dir, type: (ci.foot === 'front' ? ci.c.y < 0.5 : true) && rng.chance(0.3) ? 'loft' : 'stroke' };
          t0 = ci.c.t - CK.batting.T_SWING + rng.gauss() * 0.02; }
        if (sim.t >= t0) sim.batInput(choice.type, choice.dir, 0);
      }
      sim.update(1 / 240);
      for (const e of sim.events) tl.push(`  ${e.at.toFixed(2)} ${e.type} ${e.type === 'bat' ? e.kind + ' ' + (e.res.shot || '') + ' sp=' + (e.sp || 0).toFixed(1) : ''}${e.name ? ' ' + e.name : ''}${e.f !== undefined ? ' [' + sim.fielders[e.f].label + ' at ' + sim.fielders[e.f].x.toFixed(1) + ',' + sim.fielders[e.f].z.toFixed(1) + ']' : ''}${e.end ? ' end=' + e.end : ''}${e.n ? ' n=' + e.n : ''}`);
      sim.events.length = 0;
      if (sim.phase === 'play' && Math.floor(sim.tPlay / 0.5) !== lastLog) { lastLog = Math.floor(sim.tPlay / 0.5); const b = sim.ball, p = sim.primary; const eta = sim.fieldEta();
        tl.push(`     t=${sim.t.toFixed(2)} ball(${b.x.toFixed(1)},${b.y.toFixed(1)},${b.z.toFixed(1)}) v=${Math.hypot(b.vx,b.vz).toFixed(1)} live=${sim.liveCatch} holder=${sim.holder ? sim.holder.label : '-'} primary=${p ? p.label + (p.icpt ? ' t=' + p.icpt.t.toFixed(2) + (p.icpt.chase ? ' chase' : '') + (p.icpt.gone ? ' gone' : '') + (p.icpt.air ? ' air' : '') : '') : '-'} eta=${(Math.min(eta[0], eta[1]) - sim.t).toFixed(2)} bats z=${sim.bats.map(x => x.z.toFixed(1) + x.state[0]).join('/')}`); }
    }
    const o = sim.outcome;
    if (o.wicket && o.wicket.how === 'run out') { shown++; console.log(`--- seed ${seed}: run out, ${JSON.stringify(dbg[dbg.length - 1])}`); console.log(tl.join('\n')); }
    const r = m.apply(o); if (r.inningsEnd) break;
  }
}
