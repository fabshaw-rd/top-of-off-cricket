// The stands of each ground come in a file of their own (src/view/stands.js). Are they there for the first picture, do they take the place of the plain ones when
// they are late, does the game do without if they never come, and does going from ground to ground leave nothing behind?   SITE=1|claude node tools/stands.js
if (!process.env.SITE) process.env.SITE = '1'; const { open } = require('./play.js'); let bad = 0; const check = (ok, t) => { console.log((ok ? 'ok    ' : 'WRONG ') + t); if (!ok) bad++; };
const made = (page) => page.evaluate(() => CK.G.world.bowl.made), wait = (page, want, ms) => page.waitForFunction((w) => CK.G.world.bowl.made === w, want, { polling: 50, timeout: ms }).then(() => true, () => false);
(async () => {
  // as it should be
  { const { browser, page, log } = await open(640, 360, { raw: true }); check(await made(page), 'the stands are there when the game starts, ' + JSON.stringify(await page.evaluate(() => CK.times)));
    const keys = await page.evaluate(() => Object.keys(CK.asset.list).filter((k) => /^asset-ground-/.test(k)).map((k) => k.slice(13))), got = () => page.evaluate(() => performance.getEntriesByType('resource').filter((r) => /ground_/.test(r.name)).length); check(await got() === 1, 'and no other ground was sent for: ' + await got() + ' of ' + keys.length);
    const go = (k) => page.evaluate((k) => { CK.G.world.setGround(CK.GROUNDS.find((g) => g.key === k)); }, k), size = () => page.evaluate(() => { const m = CK.G.world.renderer.info.memory; return [m.geometries, m.textures]; });
    for (const k of keys) { await go(k); check(await wait(page, true, 60000), k + ': there'); }
    await page.waitForTimeout(800); await go('standard'); await wait(page, true, 5000); await page.waitForTimeout(500); const a = await size(); for (let i = 0; i < 3; i++) for (const k of keys) { await go(k); await page.waitForTimeout(120); } await go('standard'); await wait(page, true, 20000); let b = await size(); for (let i = 0; i < 40 && (b[0] - a[0] > 3 || b[1] - a[1] > 3); i++) { await page.waitForTimeout(500); b = await size(); } check(await made(page) && Math.abs(b[0] - a[0]) < 4 && b[1] - a[1] < 4, 'round all the grounds three times and nothing is left behind: ' + a + ' -> ' + b);
    check(!log.length, 'nothing in the console'); await browser.close(); }
  // the file is slow: the game does not wait for it, and changes over at a quiet moment
  { const { browser, page, log } = await open(640, 360, { raw: true, routes: [['**/data/ground_*', async (r) => { await new Promise((q) => setTimeout(q, 25000)); await r.continue().catch(() => {}); }]] }); check(!(await made(page)), 'a slow file does not hold up the start: the plain stands stand in');
    await page.evaluate(() => { CK.G.world.quiet = () => !!window.__calm; }); await page.waitForTimeout(30000); check(!(await made(page)), 'it is here, but waits for a quiet moment'); await page.evaluate(() => { window.__calm = 1; }); check(await wait(page, true, 20000), 'and then takes their place'); check(!log.length, 'nothing in the console'); await browser.close(); }
  // it never comes
  { const { browser, page, log } = await open(640, 360, { raw: true, routes: [['**/data/ground_*', (r) => r.fulfill({ status: 404 })]] }); await page.waitForTimeout(6000); check(!(await made(page)) && await page.evaluate(() => !document.querySelector('#app.booting') && CK.G.sim.t >= 0), 'without the file the game plays on among the plain stands'); check(!log.filter((l) => !/404/.test(l)).length, 'and says nothing but that it was not found'); await browser.close(); }
  console.log(bad ? 'stands: ' + bad + ' wrong' : 'stands: all ok'); process.exit(bad ? 1 : 0);
})();
