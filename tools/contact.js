// Measures the drawn figures against the engine: hand to ball at release, bat to ball at contact, hands to ball in the field. node tools/contact.js [strokes] [page.html]
const { open } = require('./play.js');
(async () => {
  const { browser, page, log } = await open(640, 360, Object.assign({ crowd: 'off' }, process.argv[3] ? { url: 'file://' + require('path').resolve(process.argv[3]) } : {}));
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; });
  if (process.env.LEVEL) await page.evaluate((k) => document.getElementById('m-diff').querySelectorAll('button')[k].click(), +process.env.LEVEL);       // 0 Club, 1 First class, 2 International
  await page.click('#m-bat'); await page.waitForTimeout(200);
  const out = await page.evaluate((N) => {
    const G = CK.G, V3 = THREE.Vector3; G.world.draw = () => {};
    const V = G.view.V, res = { rel: [], bat: [], fld: [] }, v = new V3(), w = new V3(), a = new V3(); let n = 0, k = 0, last = null;
    const root = V.bats[0].g.parent, loc = (o) => { root.updateMatrixWorld(true); return root.worldToLocal(o); };
    const step = (dt) => { const s = G.sim, h0 = s.holder, th0 = s.thrown, ph = s.phase; G.step(dt); const q = G.sim;
      if (ph === 'runup' && q.phase === 'flight') { const r = V.field[0]; r.palmWorld(true, v); loc(v); res.rel.push({ type: q.d.bowler.type, t: q.t, arm: q.armS, hand: v.toArray(), start: [q.launch.x, q.launch.y, q.launch.z] }); }
      if (q.holder && q.holder !== h0) { const f = q.holder, r = V.field[f.i]; r.palmWorld(true, v); r.palmWorld(false, w); v.lerp(w, 0.5); loc(v); const d = f.done; if (d) res.fld.push({ ev: 'take ' + d.kind, gap: v.distanceTo(a.set(d.x, d.y, d.z)), late: q.t - d.tm, y: d.y }); }
      if (q.thrown && q.thrown !== th0) { const f = q.thrown.from, r = V.field[f.i]; r.palmWorld(true, v); loc(v); const S = q.traj && q.traj.s[0]; res.fld.push({ ev: 'throw ' + (r.wind && r.wind.under ? 'under' : r.wind && r.wind.far ? 'far' : 'over'), gap: S ? v.distanceTo(a.set(S.x, S.y, S.z)) : 9 }); } };
    while (res.bat.length < N && k++ < 300000) {
      const s = G.sim, m = G.match; if (G.state !== 'match' || !m) break;
      const pn = document.getElementById('panel'); if (pn && !pn.classList.contains('hidden')) { const bt = pn.querySelector('button'); if (bt) bt.click(); }
      if (m.userBats && s.phase === 'flight' && !s.shotUsed && s.dTraj) {
        const ci = CK.batting.contactInfo(s.dTraj, s.xs), err = ((n * 37) % 11 - 5) * 0.012;
        if (s.t >= ci.c.t - CK.batting.T_SWING + err) { const dirs = ['U', 'UO', 'O', 'DO', 'UL', 'L', 'DL']; const q = s.batInput(n % 9 === 8 ? 'defend' : n % 9 === 7 ? 'sweep' : n % 3 === 2 ? 'loft' : 'stroke', dirs[n % 7], 0); n++;
          // walk up to the instant of contact in ordinary frames, then stop exactly on it
          let g = 0; while (q.tc - G.sim.t > 1 / 60 && g++ < 60 && G.sim.phase === 'flight') step(1 / 60);
          for (let h = 0; h < 40 && q.tc - G.sim.t > 0.0045 && G.sim.phase === 'flight'; h++) step(Math.max(0.0042, q.tc - G.sim.t - 0.004));                    // (in little steps: the game slows its own clock at the big moments)
          const now = G.sim.t; if (now < q.tc && q.tc - now < 0.0051) { const pv = G.sim.prev; G.sim.prev = null; G.sim.t = q.tc; G.step(0); G.sim.prev = pv; }                    // the figures are drawn on whole ticks: put them on the very instant
          const r = V.bats[G.sim.bats.indexOf(G.sim.striker)], K = r.stroke; if (K) { r.g.updateMatrixWorld(true); const B = K.size || { x: 1, y: 1, z: 1 }, Q = K.Q.clone(); Q.x = Q.x * B.x + r.g.position.x; Q.y *= B.y; Q.z = Q.z * B.z + r.g.position.z; root.updateMatrixWorld(true); root.localToWorld(v.copy(Q)); r.bat.worldToLocal(v);
            const hands = [true, false].map((right) => { r.palmWorld(right, w); r.bat.worldToLocal(w); return Math.hypot(w.x, w.z); });
            res.bat.push({ shot: q.shot, kind: q.kind, label: q.label, style: q.style, off: G.sim.t - q.tc, gap: Math.hypot(Math.max(0, Math.abs(v.x) - 0.03), Math.max(0, 0.30 - v.y, v.y - 0.80), v.z), up: v.y, grip: Math.max(...hands), D: K.D, left: q.tc - q.t0, aim: Math.round(q.az), out: q.vOut ? Math.round(Math.atan2(q.vOut.x, -q.vOut.z) * 57.3) : null }); } }
      }
      step(1 / 60);
    }
    return res; }, +(process.argv[2] || 40));
  const L = {}; for (const r of out.rel) (L[r.type] = L[r.type] || []).push(r);
  for (const k in L) console.log('release', k.padEnd(8), 'hand to ball', L[k].slice(0, 3).map((r) => Math.hypot(r.hand[0] - r.start[0], r.hand[1] - r.start[1], r.hand[2] - r.start[2]).toFixed(2) + ' m at t=' + r.t.toFixed(3)).join(', '), 'hand', L[k][0].hand.map((x) => x.toFixed(2)).join(','), 'start', L[k][0].start.map((x) => x.toFixed(2)).join(','));
  let wrong = false; console.log('\nstroke                       result label      swing s | bat-to-ball at contact | loosest hand on the bat | aim out');
  for (const b of out.bat) if (Math.abs(b.off) < 0.006) console.log(b.shot.padEnd(28), b.kind.padEnd(5), b.label.padEnd(10), (b.left === undefined ? b.D : b.left).toFixed(3), '|', (b.gap * 100).toFixed(1).padStart(5) + ' cm', '|', (b.grip * 100).toFixed(1).padStart(5) + ' cm', '|', b.aim, b.out);
  { const on = out.bat.filter((b) => Math.abs(b.off) < 0.006), g = on.map((b) => b.gap * 100).sort((a, b) => a - b), h = on.map((b) => b.grip * 100).sort((a, b) => a - b); console.log('bat to ball: median', g[g.length >> 1].toFixed(1), 'cm, 90th', g[Math.floor(g.length * 0.9)].toFixed(1), 'worst', g[g.length - 1].toFixed(1), `(${on.length} that got to the ball)  hands on the bat: median`, h[h.length >> 1].toFixed(1), '90th', h[Math.floor(h.length * 0.9)].toFixed(1));
    // a ball he misses is meant to go past the bat; one he hits has to be on it, to two centimetres
    const hit = on.filter((b) => b.kind !== 'miss').map((b) => b.gap * 100), worst = Math.max(...hit); wrong = !hit.length || worst >= 2; console.log(`${wrong ? 'BAD ' : 'ok  '} of the ${hit.length} he hit, bat and ball are at most ${worst.toFixed(1)} cm apart at the moment they meet (${on.length - hit.length} went past the bat)`); }
  const c = {}; for (const f of out.fld) (c[f.ev] = c[f.ev] || []).push(f.gap); console.log(); for (const k in c) console.log(k.padEnd(16), 'x' + c[k].length, 'hands to ball: avg', (100 * c[k].reduce((a, b) => a + b, 0) / c[k].length).toFixed(0) + ' cm, worst', (100 * Math.max(...c[k])).toFixed(0) + ' cm');
  console.log(log.slice(0, 4).join('|').slice(0, 900) || 'clean'); await browser.close(); process.exit(wrong || log.length ? 1 : 0);
})();
