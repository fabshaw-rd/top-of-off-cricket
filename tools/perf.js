// What a match costs to draw: plays a few balls from every camera, television coverage and all, and counts draw calls and triangles as it goes.
//   node tools/perf.js [balls per camera]       GPU=webgpu, GROUND=fort, GFX=high|mid|low, CROWD=full|light|off; TALL=1080: how high a picture the levels of detail should reckon with
// (The picture itself is drawn small: there is no graphics chip here, so how fast it goes says nothing. For that, press G in the game.)
const { open } = require('./play.js'), GFX = process.env.GFX || 'high', TALL = +(process.env.TALL || 1080), LIMIT = 120;
(async () => {
  const init = () => { let s = 4242; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const { browser, page, log } = await open(400, 225, { crowd: process.env.CROWD || 'full', init }), balls = +(process.argv[2] || 2);
  await page.waitForFunction(() => CK.G.world.props.ready, null, { timeout: 60000 }); await page.waitForTimeout(1500);
  if (process.env.GROUND) { await page.evaluate((k) => { CK.G.set.ground = k; CK.G.world.setGround(CK.GROUNDS.find((g) => g.key === k)); }, process.env.GROUND); await page.waitForFunction(() => CK.G.world.bowl.made, null, { timeout: 60000 }); await page.waitForTimeout(500); }
  const all = {}; let cost = null;
  for (const side of ['bat', 'bowl']) {
    await page.evaluate(([side, GFX, TALL]) => { window.requestAnimationFrame = () => 0; const G = CK.G; if (G.state === 'match') { G.act('pause'); document.querySelector('#panel-in [data-p="quit"]').click(); document.getElementById('hm-quick').click(); } G.set.tv = 'full'; G.set.replays = true; document.getElementById('m-' + side).click(); G.world.setQuality(GFX, true); G.view.V.pxH = TALL; }, [side, GFX, TALL]); await page.waitForTimeout(500);
    const cams = side === 'bat' ? ['tv', 'behind', 'side', 'keeper', 'high'] : ['tv', 'behind', 'side', 'high'];
    for (const cam of cams) {
      const r = await page.evaluate(async ([side, cam, balls]) => {
        const G = CK.G, W = G.world, R = W.renderer, real = W.draw, out = { cam: [], cut: [] }, key = side === 'bat' ? 'camBat' : 'camBowl', m = G.match, from = m.inn.balls; let last = null, n = 0, press = -1; G.set[key] = cam;
        W.draw = (c, o) => { last = [c, o]; };
        while (m.inn.balls - from < balls && n++ < 9000) {
          const s = G.sim, p = document.querySelector('#panel:not(.hidden) #panel-in button[data-id]:not([disabled]), #panel:not(.hidden) #panel-in [data-p="done"], #panel:not(.hidden) #panel-in [data-p="go"]'); if (p) p.click(); if (G.ask) G.act('defend');
          if (side === 'bat') { if (s.phase === 'flight' && !s.shotUsed && s.dTraj) { if (press < 0) press = CK.batting.contactInfo(s.dTraj, s.xs).c.t - 0.17; if (s.t > press) { s.batInput(Math.random() < 0.6 ? 'loft' : 'stroke', ['U', 'UO', 'O', 'L', 'UL', 'D'][Math.floor(Math.random() * 6)], 0); press = 99; } } else if (s.phase === 'pre') press = -1; }
          else if ((s.phase === 'pre' && Math.random() < 0.05) || (s.phase === 'runup' && s.meter && s.meter.u > 0.86)) G.act('main');
          G.step(1 / 30); if (n % 15 || !last) continue;
          if (n % 150 === 0) await new Promise((q) => setTimeout(q)); real(last[0], last[1]); const i = R.info.render; out[G.replay || G.show ? 'cut' : 'cam'].push([i.drawCalls, i.triangles, G.show ? (G.view.V.q || {}).scene || 'cutaway' : G.replay ? 'replay' : s.phase]);
        }
        W.draw = real; out.level = W.quality; return out;
      }, [side, cam, balls]);
      const say = (l) => { if (!l.length) return 'none seen'; const c = l.map((x) => x[0]).sort((a, b) => a - b), t = l.map((x) => x[1]).sort((a, b) => a - b), top = l.find((x) => x[0] === c[c.length - 1]); return `${String(c[c.length >> 1]).padStart(3)} calls, at most ${String(c[c.length - 1]).padStart(3)} (${top[2]});  ${Math.round(t[t.length >> 1] / 1000)}k triangles, at most ${Math.round(t[t.length - 1] / 1000)}k   [${l.length} pictures]`; };
      console.log((side + ' ' + cam).padEnd(12), say(r.cam), '\n  cutaways  ', say(r.cut)); for (const k of ['cam', 'cut']) (all[k] || (all[k] = [])).push(...r[k]);
    }
  }
  cost = await page.evaluate(() => { const V = CK.G.view.V, rigs = V.field.concat(V.bats, [V.umpire]), t0 = performance.now(); for (let k = 0; k < 200; k++) for (const r of rigs) r.apply(r.cur); return { men: rigs.length, ms: (performance.now() - t0) / 200, memory: CK.G.world.renderer.info.memory, gpu: CK.G.world.renderer.backend.isWebGPUBackend ? 'WebGPU' : 'WebGL 2' }; });
  const over = (l) => l.filter((x) => x[0] >= LIMIT).length; console.log(`${cost.gpu}, ${GFX}: ${over(all.cam)} of ${all.cam.length} pictures from the match cameras took ${LIMIT} draw calls or more, ${over(all.cut)} of ${all.cut.length} cutaways and replays`);
  console.log(`posing ${cost.men} men takes ${cost.ms.toFixed(2)} ms; ${JSON.stringify(cost.memory)}`); console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.slice(0, 5).join('\n') : 'clean console'); await browser.close(); process.exit(over(all.cam) ? 1 : 0);
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1500)); process.exit(1); });
