// Checks that the arrow keys mean what they look like on screen from every camera angle.
const { open } = require('./play.js');
(async () => {
  const { browser, page, log } = await open(1100, 640);
  await page.click('#m-bat'); await page.waitForTimeout(500);
  const bat = await page.evaluate(() => {
    const G = CK.G, out = {};
    for (const c of G.view.cams.bat) { G.set.camBat = c.key; out[c.key] = [[0, 1], [1, 0], [0, -1], [-1, 0], [1, 1]].map(([x, y]) => G.shotDirFor({ x, y })).join(' '); }
    G.set.camBat = 'tv';
    // cycling with the key and the on-screen button
    const names = [];
    for (let i = 0; i < 6; i++) { G.act('camera'); names.push(G.set.camBat); }
    document.getElementById('h-cam').click(); names.push('button:' + G.set.camBat);
    return { map: out, cycle: names.join(','), toast: document.getElementById('h-toast').textContent };
  });
  console.log('batting  up right down left up+right ->', JSON.stringify(bat.map));
  console.log('cycle', bat.cycle, '| toast:', bat.toast);
  await page.waitForTimeout(400);
  console.log('button label:', await page.evaluate(() => document.getElementById('h-cam-name').textContent));
  const expect = { tv: 'D L U O DL', behind: 'U O D L UO', side: 'L U O D UL', keeper: 'U O D L UO', high: 'U O D L UO' };
  let bad = 0; for (const k in expect) if (bat.map[k] !== expect[k]) { bad++; console.log('MISMATCH', k, bat.map[k], 'expected', expect[k]); }
  // bowling: the target moves the way the arrows point on screen
  await page.evaluate(() => { CK.G.act('pause'); document.querySelector('[data-p="quit"]') && document.querySelector('[data-p="quit"]').click(); });
  await page.waitForTimeout(300);
  const state = await page.evaluate(() => CK.G.state);
  if (state !== 'menu') await page.evaluate(() => { for (const b of document.querySelectorAll('#panel button')) if (/menu|quit|leave/i.test(b.textContent)) b.click(); });
  await page.waitForTimeout(300);
  await page.evaluate(() => document.getElementById('hm-quick').click()); await page.waitForTimeout(200);
  await page.click('#m-bowl'); await page.waitForTimeout(500); await page.keyboard.press('Digit3'); await page.waitForTimeout(400);
  const bowl = await page.evaluate(() => {
    const G = CK.G, out = {};
    for (const c of G.view.cams.bowl) { G.set.camBowl = c.key; out[c.key] = [[0, 1], [1, 0]].map(([x, y]) => { const g = G.groundDir({ x, y }); return (g.x || 0) + ',' + (g.z || 0); }).join(' | '); }
    G.set.camBowl = 'tv';
    return out;
  });
  console.log('bowling  up | right -> ground (x,z)', JSON.stringify(bowl));
  const expB = { tv: '0,1 | -1,0', behind: '0,1 | -1,0', batend: '0,-1 | 1,0', side: '1,0 | 0,1', high: '0,1 | -1,0' };
  // a left-handed striker mirrors the picture, so right on the screen is the other way on the ground
  const mir = await page.evaluate(() => CK.G.sim.mir || 1);
  const flipR = (e) => { const [u, r] = e.split(' | '); const [x, z] = r.split(',').map(Number); return u + ' | ' + ((x * mir) || 0) + ',' + ((z * mir) || 0); };
  if (mir < 0) console.log('(left-handed striker: right-hand mapping mirrored)');
  for (const k in expB) if (bowl[k] !== flipR(expB[k])) { bad++; console.log('MISMATCH', k, bowl[k], 'expected', flipR(expB[k])); }
  await browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console'); console.log(bad || log.length ? 'camtest: ' + (bad + log.length) + ' wrong' : 'camtest: all ok'); process.exit(bad || log.length ? 1 : 0);
})();
