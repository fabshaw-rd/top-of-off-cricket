// Every close-up of a batsman after a ball, as it is on the air: two pictures of each.      node tools/closeups.js folder [balls]
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
(async () => {
  const out = process.argv[2], most = +(process.argv[3] || 40); fs.mkdirSync(out, { recursive: true });
  const { browser, page, log } = await open(800, 675, { crowd: 'full', raw: true, init: () => { let s = 4177; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; } }); await page.waitForTimeout(1500);
  await page.evaluate(() => { document.getElementById('s-play').click(); document.getElementById('hm-quick').click(); document.getElementById('m-bat').click(); }); await page.waitForTimeout(1200);
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; const G = CK.G, W = G.world, D = W.draw; Object.assign(G.set, { tv: 'full', replays: false, autoRun: true, overs: 20, difficulty: 'easy' }); W.setQuality('high', true); window.__n = 0; let d = null, was = null, k = 0, at = 9;
    window.__next = (most) => { for (let g = 0; g < 60000; g++) { const s = G.sim, V = G.view.V, pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const q = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (q.find((x) => x.dataset.p === 'go') || q[0]).click(); }
        if (s.d !== d && s.phase === 'flight') { d = s.d; window.__n++; const ci = CK.batting.contactInfo(s.dTraj, s.xs); at = ci && ci.c ? ci.c.t - [0.15, 0.15, 0.02, 0.15, 0.30, 0.15][window.__n % 6] : 9; if (window.__n > most) return null; }
        if (s.phase === 'flight' && !s.shotUsed && s.t >= at) s.batInput(window.__n % 3 === 1 ? 'loft' : 'stroke', ['O', 'UO', 'UL', 'L', 'U'][window.__n % 5], 0);
        W.draw = () => {}; const q = V.q; if (q !== was) { was = q; k = 0; } let shoot = 0; if (q && q.kind === 'bat') { k++; if (k === 12 || k === 60) shoot = 1; } if (shoot) W.draw = D; if (s.phase === 'pre') G.lastCut = 'back'; G.step(1 / 60);
        if (shoot) { const r = V.bats[q.i], b = s.bats[q.i]; return [window.__n, k, q.scene || 'none', b.act, (r.CL && r.CL.cur || {}).name || '-', s.outcome && s.outcome.wicket ? s.outcome.wicket.how : (s.outcome || {}).total].join('_'); } } return null; }; });
  let i = 0; for (;;) { const r = await page.evaluate((m) => window.__next(m), most); if (!r) break; console.log(r); await page.screenshot({ path: path.join(out, String(i++).padStart(2, '0') + '_' + r + '.jpg'), type: 'jpeg', quality: 88 }); if (i > 70) break; }
  console.log(log.slice(0, 4)); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
