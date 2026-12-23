// How hurried does he look when the button comes late? For each kind of stroke and each moment of pressing (seconds late), the
// fastest his hips and his hands go through the air (m/s), and the most his body turns and drops.   node tools/rush.js [page.html]
const { open } = require('./play.js');
(async () => {
  const file = process.argv[2], { browser, page, log } = await open(320, 240, Object.assign({ crowd: 'off' }, file ? { url: 'file://' + require('path').resolve(file) } : {}));
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }); await page.click('#m-bat'); await page.waitForTimeout(200);
  const out = await page.evaluate(() => {
    const G = CK.G, V3 = THREE.Vector3, D = 57.2958, rows = {}; G.world.draw = () => {}; const V = G.view.V, H = 1 / 120; let n = 0, k = 0; const LATE = [-0.05, 0, 0.04, 0.07, 0.10], KIND = [['stroke', 'UO'], ['stroke', 'L'], ['stroke', 'O'], ['loft', 'U'], ['defend', null], ['sweep', 'L']], N = LATE.length * KIND.length * 4;
    let hint = null; const hold = (s) => { if (s.__h) return; s.__h = 1; Object.defineProperty(s, 'hint', { get: () => hint, set: () => {} }); };
    while (n < N && k++ < 200000) {
      const s = G.sim, m = G.match; if (!m) break; hold(s); const pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const b = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (b.find((x) => x.dataset.p === 'go') || b[0]).click(); }
      if (m.userBowls && s.phase === 'pre' && !G.pick) s.bowlStart(); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress();
      const [type, dir] = KIND[Math.floor(n / LATE.length) % KIND.length], late = LATE[n % LATE.length]; hint = { dir, foot: null };
      if (m.userBats && s.phase === 'flight' && !s.shotUsed && s.dTraj) {
        const ci = CK.batting.contactInfo(s.dTraj, s.xs), r = V.bats[s.bats.indexOf(s.striker)], I = r.proto.idx; let pr = null, res = null, z = 0; const top = { hip: 0, hand: 0, fall: 0, chest: 0, at: 0 }; const P = new V3(), Q = new V3();
        while (z++ < 240 && (G.sim.phase === 'flight' || G.sim.phase === 'play')) {
          if (!res && G.sim.t >= ci.c.t - CK.batting.T_SWING + late) { res = G.sim.batInput(type, dir, 0); if (!res) break; }
          G.step(H); const u = G.sim.t - (res ? res.tc : ci.c.t); if (u > 0.45) break; if (u < -0.30) continue;
          r.g.updateMatrixWorld(true); r.ensure(I.hips); r.ensure(I.chest); P.copy(r.Pw[I.hips]); Q.copy(r.bat.position); const q = r.Rw[I.chest].clone(), c = { u, P: P.clone(), Q: Q.clone(), q };
          if (pr && u - pr.u > 0.004) { const dt = u - pr.u, h = c.P.distanceTo(pr.P) / dt, a = c.Q.distanceTo(pr.Q) / dt; if (h > top.hip) { top.hip = h; } if (a > top.hand) { top.hand = a; top.at = u; } top.fall = Math.max(top.fall, (pr.P.y - c.P.y) / dt); top.chest = Math.max(top.chest, c.q.angleTo(pr.q) * D / dt); } pr = c;
        }
        n++; if (res && res.n) { const e = rows[type + ' ' + (dir || '-')] || (rows[type + ' ' + (dir || '-')] = LATE.map(() => [])); e[LATE.indexOf(late)].push(Object.assign(top, { D: res.swing, shot: res.shot })); }
      }
      G.step(1 / 60);
    }
    return { LATE, rows }; });
  const av = (l, k) => l.reduce((a, o) => a + o[k], 0) / Math.max(1, l.length);
  console.log('press            ' + out.LATE.map((x) => (x > 0 ? '+' : '') + (x * 1000).toFixed(0) + ' ms').map((x) => x.padStart(23)).join('')); console.log('                 ' + out.LATE.map(() => '   swing hips fall hands').join(''));
  for (const k in out.rows) console.log(k.padEnd(17) + out.rows[k].map((l) => av(l, 'D').toFixed(2).padStart(8) + av(l, 'hip').toFixed(1).padStart(5) + av(l, 'fall').toFixed(1).padStart(5) + av(l, 'hand').toFixed(0).padStart(6)).join(''));
  console.log(log.slice(0, 2).join('|') || 'clean'); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900), (e.stack || '').slice(0, 1200)); process.exit(1); });
