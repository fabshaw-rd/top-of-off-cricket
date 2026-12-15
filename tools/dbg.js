const { open, shot, state, until } = require('./play.js');
(async () => {
  const { browser, page } = await open(1280, 720);
  await page.click('#m-bat'); await page.waitForTimeout(300);
  console.log('after click', JSON.stringify(await state(page)));
  const fps = await page.evaluate(() => new Promise((res) => { let n = 0; const t0 = performance.now(); (function f() { n++; if (performance.now() - t0 > 1000) res(n); else requestAnimationFrame(f); })(); }));
  console.log('fps', fps);
  await until(page, () => CK.G.sim.phase === 'flight');
  console.log('flight', JSON.stringify(await state(page)));
  const ok = await until(page, () => { const s = CK.G.sim; if (s.phase !== 'flight') return false; const ci = CK.batting.contactInfo(s.dTraj, s.xs); return s.t >= ci.c.t - CK.batting.T_SWING - 0.012; }, 4000);
  console.log('ready', ok, JSON.stringify(await state(page)), await page.evaluate(() => { const s = CK.G.sim; const ci = CK.batting.contactInfo(s.dTraj, s.xs); return 'contact at ' + ci.c.t.toFixed(3) + ' active=' + document.activeElement.tagName + ' focus=' + document.hasFocus(); }));
  await page.keyboard.down('ArrowUp'); await page.keyboard.press('KeyS'); await page.keyboard.up('ArrowUp');
  console.log('pressed', JSON.stringify(await state(page)), JSON.stringify(await page.evaluate(() => { const r = CK.G.sim.shot && CK.G.sim.shot.res; return r && { shot: r.shot, label: r.label, kind: r.kind, tau: +r.tau.toFixed(2) }; })));
  await browser.close();
})();
