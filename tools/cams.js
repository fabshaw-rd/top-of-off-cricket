// Screenshots of every camera angle at the same frozen moment. Usage: node tools/cams.js <bat|bowl|spin> [w] [h]
const { open, shot, until } = require('./play.js');
(async () => {
  const [mode = 'bat', w = 1280, h = 720] = process.argv.slice(2);
  const { browser, page, log } = await open(+w, +h);
  await page.click(mode === 'bowl' ? '#m-bowl' : '#m-bat'); await page.waitForTimeout(500);
  if (mode === 'bowl') {
    await page.keyboard.press('Digit3'); await page.waitForTimeout(400);
    await page.keyboard.press('KeyS');
    await until(page, () => CK.G.sim.phase === 'runup' && CK.G.sim.meter.u > 0.82);
  } else {
    if (mode === 'spin') await page.evaluate(() => { const G = CK.G, m = G.match; m.inn.bowler = null; m.setBowler(m.bowlTeam.players[9].id); G.sim.newBall(m.ballCtx()); G.view.newBall(); });
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.t > (CK.G.sim.dTraj ? 0.22 : 9));
  }
  await page.evaluate(() => { CK.G.paused = true; });
  const keys = await page.evaluate((bat) => CK.G.view.cams[bat ? 'bat' : 'bowl'].map((c) => c.key), mode !== 'bowl');
  for (const k of keys) {
    await page.evaluate(([k, bat]) => { CK.G.set[bat ? 'camBat' : 'camBowl'] = k; CK.G.view.cam.cut = true; }, [k, mode !== 'bowl']);
    await page.waitForTimeout(700);
    await shot(page, 'cam_' + mode + '_' + k);
  }
  await browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console');
})();
