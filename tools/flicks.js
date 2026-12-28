// Does an elbow, a hand, a leg or a whole man leap from one picture to the next? The game plays itself, all strokes and all sorts of presses (one in seven of them far too
// late), and everybody is looked at in every picture: anything that goes much further than it did in the picture before and in the one after is a flick.
//      node tools/flicks.js [seed] [balls] [page.html]      ALL=1: every one of them; WHO=field: only those of one sort
const { open } = require('./play.js'), LIMIT = 30;      // batsmen's flicks in a hundred balls that are still all right: nearly all are swings hurried into the last hundredth of a second
(async () => {
  const [seed = 5, N = 100, file] = process.argv.slice(2);
  const init = `(() => { let s = ${+seed}; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })()`;
  const { browser, page, log } = await open(320, 200, Object.assign({ crowd: 'off', init }, file ? { url: 'file://' + require('path').resolve(file) } : {})); await page.waitForTimeout(900);
  const o = await page.evaluate(([N, seed]) => {
    window.requestAnimationFrame = () => 0; let mine = (seed * 7919 + 13) >>> 0; const rnd = () => { mine = (Math.imul(mine, 1664525) + 1013904223) >>> 0; return mine / 4294967296; };
    const G = CK.G, V = G.view.V, D = 180 / Math.PI, Q = V.bats[0].g.quaternion.constructor, H = new Map(), out = []; G.world.draw = () => {}; Object.assign(G.set, { tv: 'off', replays: false, autoRun: true, overs: 20 }); document.getElementById('m-bat').click();
    const KEYS = [['ArrowUp'], ['ArrowUp', 'ArrowRight'], ['ArrowRight'], ['ArrowDown', 'ArrowRight'], ['ArrowDown'], ['ArrowDown', 'ArrowLeft'], ['ArrowLeft'], ['ArrowUp', 'ArrowLeft'], []], HOW = ['stroke', 'stroke', 'loft', 'defend', 'sweep', 'push'];
    let held = [], d = null, at = 9, guard = 0, balls = 0, frames = 0, lost = 0; const key = (type, L) => L.forEach((c) => window.dispatchEvent(new KeyboardEvent(type, { code: c, key: c, bubbles: true })));
    const look = (r, b, who, S) => {
      if (!r || !r.proto) return; const I = r.proto.idx, turn = {}, place = {}, L = r.CL, w = new Q(); r.body.updateWorldMatrix(true, false); r.body.getWorldQuaternion(w);
      for (const [k, i] of [['hips', I.hips], ['head', I.head], ['left elbow', I.L.farm], ['right elbow', I.R.farm], ['left hand', I.L.hand], ['right hand', I.R.hand], ['left ankle', I.L.foot], ['right ankle', I.R.foot]]) { r.ensure(i); place[k] = r.body.localToWorld(r.Pw[i].clone()); if (!Number.isFinite(place[k].x + place[k].y + place[k].z)) lost++; }
      for (const [k, i] of [['left upper arm', I.L.uarm], ['right upper arm', I.R.uarm], ['left forearm', I.L.farm], ['right forearm', I.R.farm], ['left thigh', I.L.thigh], ['right thigh', I.R.thigh], ['left shin', I.L.shin], ['right shin', I.R.shin]]) { r.ensure(i); turn[k] = w.clone().multiply(r.Rw[i]); }
      const h = H.get(r) || []; h.push({ turn, place, act: b.act, clip: L && L.cur ? L.cur.name + ' ' + L.cur.t.toFixed(2) : r.stroke && b.act === 'shot' ? r.stroke.name : '-', u: S.shot && S.shot.res ? (S.t - S.shot.res.tc).toFixed(2) : '-', left: S.shot && S.shot.res ? S.shot.res.tc - S.shot.res.t0 : 9 }); if (h.length > 5) h.shift(); H.set(r, h); if (h.length < 5) return;
      if (r.quiet > 0) { r.quiet--; return; } let worst = null; const add = (k, j, lim, unit, f) => { if (j > lim && (!worst || j / lim > worst.x)) worst = { x: j / lim, txt: k + ' ' + [1, 2, 3, 4].map((i) => f(i).toFixed(0)).join(' ') + unit }; };
      for (const k in turn) { const f = (i) => h[i].turn[k].angleTo(h[i - 1].turn[k]) * D; add(k, f(3) - Math.max(f(2), f(4)), 28, ' degrees', f); } for (const k in place) { const f = (i) => h[i].place[k].distanceTo(h[i - 1].place[k]) * 100; add(k, f(3) - Math.max(f(2), f(4)), 7, ' cm', f); }
      if (worst) { r.quiet = 3; const g = h[3]; out.push(Object.assign(worst, { who, act: g.act, clip: h[2].clip + ' > ' + g.clip, u: g.u, late: who === 'striker' && g.act === 'shot' && g.left < 0.09 })); }
    };
    while (balls < N && guard++ < 600000) {
      const s = G.sim, pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const q = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (q.find((x) => x.dataset.p === 'go') || q[0]).click(); } if (!G.match.userBats) { document.getElementById('m-bat').click(); continue; }
      if (s && s.phase === 'flight' && s.dTraj) {
        if (s.d !== d) { d = s.d; balls++; const ci = CK.batting.contactInfo(s.dTraj, s.xs), a = rnd(); at = ci && ci.c ? ci.c.t - 0.15 + (a < 0.85 ? (rnd() + rnd() - 1) * 0.06 : rnd() * 0.12) : 9; key('keyup', held); held = KEYS[Math.floor(rnd() * 9)]; key('keydown', held); }
        if (!s.shotUsed && s.t >= at) s.batInput(HOW[Math.floor(rnd() * 6)], s.hint && s.hint.dir || null, 0);
      }
      for (const r of V.bats.concat(V.field)) if (r && !r.watched) { r.watched = 1; Object.defineProperty(r.body, 'visible', { get: () => true, set: () => {} }); const s0 = r.step.bind(r); r.step = (dt, k) => { if (r.fresh) H.delete(r); s0(dt, k); }; }
      G.step(1 / 60); frames++; const S = G.sim; if (G.replay || G.show || !S || S.phase === 'pre') { H.clear(); continue; }
      S.bats.forEach((b, i) => look(V.bats[i], b, b === S.striker ? 'striker' : 'partner', S)); S.fielders.forEach((f, i) => look(V.field[i], f, f.role === 'field' ? 'fielder' : f.role, S));
    }
    return { out, balls, frames, lost };
  }, [+N, +seed]);
  const L = o.out.sort((a, b) => b.x - a.x), men = L.filter((x) => /striker|partner/.test(x.who)), per = men.length * 100 / o.balls, by = {}; for (const x of L) { const k = x.who + ' ' + (x.late ? 'pressed too late' : x.act); (by[k] = by[k] || []).push(x); }
  console.log(`${o.balls} balls, ${o.frames} pictures: batsmen flick ${per.toFixed(0)} times in a hundred balls, ${(men.filter((x) => x.late).length * 100 / o.balls).toFixed(0)} of them when he plays far too late`);
  for (const k of Object.keys(by).sort((a, b) => by[b].length - by[a].length)) console.log(String(by[k].length).padStart(5) + '  ' + k.padEnd(28) + by[k][0].txt + '   ' + by[k][0].clip + '   u ' + by[k][0].u);
  if (process.env.ALL) for (const x of L.filter((x) => !process.env.WHO || x.who === process.env.WHO)) console.log([x.x.toFixed(1), x.who, x.late ? 'late' : x.act, x.txt, x.clip, 'u ' + x.u].join(' | '));
  if (o.lost) console.log('NOWHERE: a place that is not a number, ' + o.lost + ' times'); console.log(log.slice(0, 4).join('\n') || 'no errors'); await browser.close(); process.exit(o.lost || log.length || per > LIMIT ? 1 : 0);
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
