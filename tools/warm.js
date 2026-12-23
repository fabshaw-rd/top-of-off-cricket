// Works out, slowly, how a batsman is best arranged for every kind of stroke, and writes src/view/warm.js: the places
// strokes.js starts looking from. Run it again after changing the arm model (arms.js) or how a stroke is meant to go.
//   node tools/warm.js [starts=40] [only,these,strokes]
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
(async () => {
  const starts = +(process.argv[2] || 40), only = process.argv[3] ? process.argv[3].split(',') : null, file = process.env.OUT || path.join(__dirname, '../src/view/warm.js');
  const { browser, page, log } = await open(300, 300, { crowd: 'off' }); await page.click('#m-bat'); await page.waitForTimeout(200);
  // every stroke a batsman might be asked for, and a few balls that between them cover how each is used
  const names = await page.evaluate(() => {
    window.requestAnimationFrame = () => 0; const G = CK.G, PH = CK.physics, F = CK.F, s = G.sim, env = s.env, P = CK.Poses; G.world.draw = () => {}; const rng = Object.assign(() => 0.5, { gauss: () => 0, chance: () => false }), groups = {};
    P.tech = CK.batsmen.T.classic; P.trig = 1;
    for (const L of [2.6, 3.6, 4.4, 5.4, 6.6, 7.6, 8.6, 9.6, 10.8, 12]) for (const x of [-0.18, 0, 0.15, 0.32, 0.5, 0.72]) for (const spd of [24, 36]) {
      const b = PH.newBall(); b.wx = -60; const p0 = { x: 0.55, y: 2.03, z: -8.85 }, v = PH.solveLaunch(p0, x, F.STUMP_Z - L, spd, b, env); if (!v) continue; Object.assign(b, p0, { vx: v.vx, vy: v.vy, vz: v.vz }); const tr = PH.simulate(b, env, { maxT: 3, every: 1, stopZ: 14 }), ci = CK.batting.contactInfo(tr, 0); if (!ci || !ci.c) continue;
      for (const dir of ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL', null]) for (const type of dir ? ['stroke', 'loft', 'push', 'sweep'] : ['defend']) for (const foot of [null, 'front', 'back']) {
        let res; try { res = CK.batting.planShot(tr, { t0: ci.c.t - 0.15, dir, type, foot }, { skill: 0.9, power: 1, xs: 0 }, { W: 0.078, field: null }, rng); } catch (e) { continue; } if (!res || !res.n || !res.vOut) continue;
        const k = CK.Strokes.nameOf(res), f = [res.P.x + 0.24, res.P.y, Math.atan2(res.n.x, -res.n.z), res.type === 'loft' ? 0.5 : 0]; (groups[k] || (groups[k] = [])).push({ res, f });
      }
    }
    const far = (a, b) => Math.hypot((a[0] - b[0]) / 0.25, (a[1] - b[1]) / 0.3, (a[2] - b[2]) / 0.5, a[3] - b[3]); window.GR = {};
    for (const k in groups) { const g = groups[k], m = [0, 1, 2, 3].map((i) => g.reduce((q, e) => q + e.f[i], 0) / g.length); let pick = [g.reduce((q, e) => (far(e.f, m) < far(q.f, m) ? e : q))]; while (pick.length < 5) { let bd = 0, be = null; for (const e of g) { const d = Math.min(...pick.map((q) => far(e.f, q.f))); if (d > bd) { bd = d; be = e; } } if (!be || bd < 0.9) break; pick.push(be); } window.GR[k] = pick; }
    return Object.entries(window.GR).map(([k, v]) => [k, v.length, groups[k].length]);
  });
  console.log(names.map((x) => x.join(':')).join('  '));
  const out = {}; if (only && fs.existsSync(file)) { const CK = {}; new Function('window', fs.readFileSync(file, 'utf8'))({ CK }); Object.assign(out, CK.STROKE_WARM); }
  for (const [k, n] of names) { if (only && !only.some((o) => k.startsWith(o))) continue; out[k] = []; const say = [];
    for (let i = 0; i < n; i++) { const r = await page.evaluate(([k, i, starts]) => { const e = window.GR[k][i], P = CK.Poses; P.tech = CK.batsmen.T.classic; P.trig = 1; const K = CK.Strokes.build(e.res, -0.24, 9, Math.PI / 2, true); CK.Strokes.fit(K, starts); return { p: K.key.map((x) => +x.toFixed(2)), X: K.keys.map((g) => Array.from(g.X, (x) => +x.toFixed(3))), h: K.keys.map((g) => g.hard.toFixed(1)) }; }, [k, i, starts]); say.push(r.h.join(' ')); delete r.h; out[k].push(r); }
    console.log(k.padEnd(14), say.join(' | ')); }
  fs.writeFileSync(file, '// Made by tools/warm.js: do not edit. Starting points for strokes.js.\n(window.CK = window.CK || {}).STROKE_WARM = ' + JSON.stringify(out).replace(/"(\w+)":/g, '$1:').replace(/([\[,:-])0\./g, '$1.') + ';\n');
  console.log((fs.statSync(file).size / 1024).toFixed(0) + ' KB', log.join('|').slice(0, 300) || 'clean'); await browser.close();
})();
