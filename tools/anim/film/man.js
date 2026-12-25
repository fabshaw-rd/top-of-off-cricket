// Our man's joints as he was made (metres, standing): what to_clip.py fits a filmed movement to.      node tools/anim/film/man.js   -> man.json
const { open } = require('../../play.js'), fs = require('fs'), path = require('path');
(async () => {
  const { browser, page } = await open(320, 200, { crowd: 'off' }); await page.evaluate(() => { window.requestAnimationFrame = () => 0; }); await page.click('#m-bat'); await page.waitForTimeout(300);
  const o = await page.evaluate(() => { const P = CK.G.view.V.bats[0].proto, out = {}; P.list.forEach((b, i) => { const n = b.name.replace('mixamorig', ''); if (!/Thumb|Index|Middle|Ring|Pinky/.test(n)) out[n] = P.P0[i].toArray().map((x) => +x.toFixed(5)); }); return out; });
  fs.writeFileSync(path.join(__dirname, 'man.json'), JSON.stringify(o, null, 0)); console.log(Object.keys(o).length, 'joints'); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
