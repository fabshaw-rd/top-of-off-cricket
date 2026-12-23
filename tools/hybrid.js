// Is the game ready for captured batting? There is no such capture yet, so this makes one: it films our own man playing one stroke,
// bends him so that he could not be mistaken for the game's own pose, hands that back as if it came from a mocap file, and then
// plays the same stroke to other balls. Body and legs must be the capture's all the way through, the arms too until the last
// 100 ms, and the bat must still meet the ball.      node tools/hybrid.js [balls]
const { open } = require('./play.js');
(async () => {
  const { browser, page, log } = await open(320, 240, { crowd: 'off' });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 11; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }); await page.click('#m-bat'); await page.waitForTimeout(200);
  const out = await page.evaluate((N) => {
    const G = CK.G, V3 = THREE.Vector3, Q = THREE.Quaternion, D = 180 / Math.PI, S = CK.Strokes, C = CK.Clips; G.world.draw = () => {}; const V = G.view.V, res = [], made = {}; let n = 0, guard = 0;
    // film one stroke, 60 pictures a second, from half a second before the ball
    const film = (r, K) => {
      const P = r.proto, I = P.idx, fps = 60, from = -0.5, frames = 64, nb = P.list.length, q = new Int16Array(frames * nb * 4), hips = [], feet = Math.min(P.P0[I.L.foot].y, P.P0[I.R.foot].y), was = C.keep(r, null), cur = CK.newPose(); CK.copyPose(cur, r.cur); const p = CK.newPose();
      for (let f = 0; f < frames; f++) {
        S.pose(p, K, from + f / fps, 1); p.lean.z += 0.10; p.twist += 0.10; p.hip.y -= 0.03; r.hold = null; r.fresh = true; CK.copyPose(r.cur, p); r.apply(r.cur); for (let i = 0; i < nb; i++) r.ensure(i);
        for (let i = 0; i < nb; i++) { const a = r.Rw[i].clone().multiply(P.R0[i].clone().invert()); q.set([a.x, a.y, a.z, a.w].map((x) => Math.round(x * 32767)), (f * nb + i) * 4); }
        hips.push(r.Pw[I.hips].x, r.Pw[I.hips].y - feet, r.Pw[I.hips].z);
      }
      r.fresh = false; r.hold = null; CK.copyPose(r.cur, cur); C.ease(r, was, 1);
      return { name: 'bat_' + K.name, bones: P.list.map((b) => b.name), child: [], restDir: [], q, hips, hipsH: P.P0[I.hips].y - feet, fps, frames, dur: (frames - 1) / fps, rel: Math.round(-from * fps), drop: 0 };
    };
    while (res.length < N && guard++ < 200000) {
      const s = G.sim, m = G.match; if (!m) break; const pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const b = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (b.find((x) => x.dataset.p === 'go') || b[0]).click(); }
      if (m.userBowls && s.phase === 'pre' && !G.pick) s.bowlStart(); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress();
      if (m.userBats && s.phase === 'flight' && !s.shotUsed && s.dTraj) {
        const ci = CK.batting.contactInfo(s.dTraj, s.xs); if (s.t >= ci.c.t - CK.batting.T_SWING) {
          const o = s.batInput(['stroke', 'stroke', 'loft', 'sweep', 'defend'][n % 5], ['U', 'UO', 'O', 'L', 'UL'][n % 5], 0); n++; if (!o || !o.n) { G.step(1 / 60); continue; }
          const r = V.bats[s.bats.indexOf(s.striker)], K0 = S.build(o, r.g.position.x, r.g.position.z, r.yawV, false, r.body.scale), key = 'bat_' + K0.name, first = !C.list[key]; if (first) C.list[key] = film(r, K0);
          const I = r.proto.idx, body = [I.hips, ...I.spine, I.L.thigh, I.L.shin, I.R.thigh, I.R.shin], arms = [I.L.uarm, I.L.farm, I.L.hand, I.R.uarm, I.R.farm, I.R.hand], row = { k: K0.name, own: first, body: 0, armsEarly: 0, armsAt: 0, nan: 0, gap: null, grip: 0 };
          const g0 = r.gripBat.bind(r); let seen = null; r.gripBat = (b, w) => { const see = (l) => l.map((i) => { r.ensure(i); return r.Rw[i].clone(); }), b0 = see(body), a0 = see(arms); g0(b, w); const b1 = see(body), a1 = see(arms), worst = (x, y) => Math.max(...x.map((q, i) => q.angleTo(y[i]) * D)); seen = { w, body: worst(b0, b1), arms: worst(a0, a1) }; for (const q of b1.concat(a1)) if (!(q.x + q.w === q.x + q.w)) row.nan++; };
          const look = () => { if (!seen) return; const u = G.sim.t - o.tc; row.body = Math.max(row.body, seen.body); if (u < -0.101) row.armsEarly = Math.max(row.armsEarly, seen.arms); else row.armsAt = Math.max(row.armsAt, seen.arms); };
          let z = 0; while (o.tc - G.sim.t > 1 / 60 && z++ < 60 && G.sim.phase === 'flight') { G.step(1 / 60); look(); }
          if (o.tc - G.sim.t > 0 && G.sim.phase === 'flight') G.step(o.tc - G.sim.t); const now = G.sim.t; if (now < o.tc && o.tc - now < 0.0051) { const pv = G.sim.prev; G.sim.prev = null; G.sim.t = o.tc; G.step(0); G.sim.prev = pv; } look();
          const K = r.stroke; if (K && K.res === o) { const root = r.g.parent, B = K.size, v = new V3(K.Q.x * B.x + r.g.position.x, K.Q.y * B.y, K.Q.z * B.z + r.g.position.z); root.updateMatrixWorld(true); root.localToWorld(v); r.bat.worldToLocal(v); row.gap = Math.hypot(Math.max(0, Math.abs(v.x) - 0.03), Math.max(0, 0.30 - v.y, v.y - 0.80), v.z) * 100; row.slid = r.slide ? r.slide.length() * 100 : 0; const w = new V3(); row.grip = Math.max(...[true, false].map((R) => { r.palmWorld(R, w); r.bat.worldToLocal(w); return Math.hypot(w.x, w.z); })) * 100; }
          for (let i = 0; i < 40; i++) { G.step(1 / 60); if (G.sim.shot && G.sim.shot.res === o) for (const j of body.concat(arms)) { r.ensure(j); const q = r.Rw[j]; if (!(q.x + q.w === q.x + q.w)) row.nan++; } } delete r.gripBat; if (row.gap !== null) res.push(row);
        }
      }
      G.step(1 / 60);
    }
    return res; }, +(process.argv[2] || 30));
  const f = (x) => x.toFixed(1).padStart(5); console.log('stroke      ball    body and legs moved | arms before -100 ms | arms by contact | bat off the ball | hands off the handle | slid');
  for (const r of out) console.log(r.k.padEnd(11), r.own ? 'filmed' : 'other ', f(r.body) + '°             ', f(r.armsEarly) + '°               ', f(r.armsAt) + '°          ', f(r.gap) + ' cm         ', f(r.grip) + ' cm            ', f(r.slid) + ' cm', r.nan ? 'BROKEN ' + r.nan : '');
  const o = out.filter((r) => !r.own), mx = (k) => Math.max(...o.map((r) => r[k])).toFixed(2); console.log(`${o.length} other balls: body and legs ${mx('body')}°, arms before the last 100 ms ${mx('armsEarly')}°, bat to ball at worst ${mx('gap')} cm, broken ${out.reduce((a, r) => a + r.nan, 0)}`); console.log(log.slice(0, 3).join(' | ') || 'clean'); await browser.close();
  process.exit(+mx('body') > 0.01 || +mx('armsEarly') > 0.01 || out.some((r) => r.nan) ? 1 : 0);
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
