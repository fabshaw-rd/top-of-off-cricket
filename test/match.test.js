['util','physics','batting','batsmen','fielding','ai','actions','bowlers','sim','teams','match'].forEach(f => require('../src/core/' + f + '.js'));
const CK = globalThis.CK;
const args = process.argv.slice(2);
const N = +(args[0] || 40), OVERS = +(args[1] || 20), DIFFK = args[2] || 'medium', PITCH = args[3] || 'flat', VERBOSE = args[4] === 'v';
const S = { balls: 0, legal: 0, runs: 0, dots: 0, r1: 0, r2: 0, r3: 0, r4: 0, r6: 0, wd: 0, nb: 0, byes: 0, lb: 0, wk: 0, how: {}, simT: 0,
            shots: { hit: 0, edge: 0, miss: 0, leave: 0 }, caughtBy: {}, firstInn: [], secondInn: [], allOut: 0, chaseWon: 0, maxT: 0, edgesCaught: 0, drops: 0, catches: 0, misfields: 0, throws: 0, labels: {} };
function playMatch(seed) {
  const rng = CK.util.makeRng(seed);
  const m = new CK.Match({ overs: OVERS, user: 'PAK', opp: 'AUS', userBatsFirst: seed % 2 === 0, difficulty: DIFFK, pitch: PITCH, auto: true });
  const sim = new CK.Sim({ seed: seed * 7 + 1, pitch: PITCH, diff: m.simDiff(), preDelay: 0, debug: (S.dbg = S.dbg || []) });
  let log = [];
  while (!m.done) {
    if (m.needBowler) m.setBowler(m.suggestBowler(rng));
    sim.cfg.diff = m.simDiff();
    sim.newBall(m.ballCtx());
    let guard = 0; const evs = [];
    while (sim.phase !== 'dead' && guard++ < 200000) { sim.update(1 / 60); for (const e of sim.events) evs.push(e); sim.events.length = 0; }
    if (sim.phase !== 'dead') throw new Error('stuck in ' + sim.phase);
    for (const e of sim.events) evs.push(e); sim.events.length = 0;
    const o = sim.outcome;
    S.balls++; if (o.legal) S.legal++; S.runs += o.total; S.simT += sim.t; if (sim.t > S.maxT) S.maxT = sim.t;
    if (o.wide) S.wd++; if (o.noBall) S.nb++; S.byes += o.b; S.lb += o.lb;
    if (o.wicket) { S.wk++; S.how[o.wicket.how] = (S.how[o.wicket.how] || 0) + 1; if (o.wicket.how === 'caught') { const f = sim.holder; const k = f ? f.label : '?'; S.caughtBy[k] = (S.caughtBy[k] || 0) + 1; if (o.shot && o.shot.kind === 'edge') S.edgesCaught++; } }
    else if (o.legal && !o.b && !o.lb) { const r = o.bat; if (r === 0) S.dots++; else if (r === 1) S.r1++; else if (r === 2) S.r2++; else if (r === 3) S.r3++; else if (o.boundary === 4) S.r4++; else if (o.boundary === 6) S.r6++; else S['r' + r] = (S['r' + r] || 0) + 1; }
    if (!o.shot) S.shots.leave++; else { S.shots[o.shot.kind]++; S.labels[o.shot.label] = (S.labels[o.shot.label] || 0) + 1; }
    for (const e of evs) { if (e.type === 'drop') S.drops++; if (e.type === 'catch') S.catches++; if (e.type === 'misfield') { S.misfields++; const k = e.role + (e.thrown ? '/throw' : '') + (e.dh > 0.8 ? '/stretch' : ''); S.mf = S.mf || {}; S.mf[k] = (S.mf[k] || 0) + 1; } if (e.type === 'throw') S.throws++; }
    if (VERBOSE) log.push(`${m.oversText(m.inn.balls)} ${sim.spec.name} ${sim.spec.speed*3.6|0}kmh -> ${o.shot ? o.shot.shot + ' [' + o.shot.label + ',' + o.shot.kind + ']' : 'left'} => ${o.wicket ? 'OUT ' + o.wicket.how : o.total + (o.wide ? 'wd' : o.noBall ? 'nb' : '')} (${sim.t.toFixed(1)}s)`);
    const r = m.apply(o);
    if (r.inningsEnd && !r.matchEnd) m.startSecondInnings();
  }
  const a = m.innings[0], b = m.innings[1];
  S.firstInn.push(a.runs); S.secondInn.push(b.runs);
  if (a.wkts >= 10) S.allOut++; if (b.wkts >= 10) S.allOut++;
  if (b.runs >= m.target) S.chaseWon++;
  if (VERBOSE) { console.log(log.join('\n')); }
  return m;
}
const t0 = Date.now(); let last;
for (let i = 1; i <= N; i++) last = playMatch(i);
const pct = (x) => (100 * x / S.legal).toFixed(1) + '%';
const avg = (a) => (a.reduce((x, y) => x + y, 0) / a.length).toFixed(1);
console.log(`${N} matches of ${OVERS} overs, ${DIFFK}, ${PITCH} pitch — ${(Date.now() - t0)} ms`);
console.log(`first innings avg ${avg(S.firstInn)} (min ${Math.min(...S.firstInn)}, max ${Math.max(...S.firstInn)}), second avg ${avg(S.secondInn)}, chases won ${S.chaseWon}/${N}, all-out innings ${S.allOut}/${2 * N}`);
console.log(`run rate ${(S.runs / S.legal * 6).toFixed(2)}  balls/wicket ${(S.legal / S.wk).toFixed(1)}  avg ball ${(S.simT / S.balls).toFixed(1)} s (max ${S.maxT.toFixed(1)})`);
console.log(`dots ${pct(S.dots)} 1s ${pct(S.r1)} 2s ${pct(S.r2)} 3s ${pct(S.r3)} 4s ${pct(S.r4)} 6s ${pct(S.r6)} | wides ${pct(S.wd)} no-balls ${pct(S.nb)} byes ${S.byes} legbyes ${S.lb}`);
console.log('dismissals', JSON.stringify(S.how), ' edges caught', S.edgesCaught, ' catches', S.catches, 'drops', S.drops, 'misfields', S.misfields, 'throws', S.throws);
console.log('caught by', JSON.stringify(S.caughtBy)); console.log('misfields', JSON.stringify(S.mf));
console.log('shots', JSON.stringify(S.shots), 'timing', JSON.stringify(S.labels));
console.log('run-outs:'); for (const d of (S.dbg || []).slice(0, 14)) console.log('  ', JSON.stringify(d));
const a = last.innings[0];
console.log('sample card:', last.teams[a.side].name, a.runs + '/' + a.wkts, 'in', last.oversText(a.balls), '|', a.bat.filter(b => b.came).map(b => `${b.name} ${b.runs}(${b.balls})${b.out ? '' : '*'}`).join(', '));
console.log('bowling:', Object.values(a.bowl).map(b => `${b.name} ${last.oversText(b.balls)}-${b.runs}-${b.wkts}`).join(', '), '| result:', last.result.text, last.result.sub);
