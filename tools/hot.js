// Checks that a match in progress survives a republish (the viewer's snapshot/restore hooks).
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const path = require('path'), fs = require('fs');
const root = path.join(__dirname, '..');
(async () => {
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const three = fs.readFileSync(path.join(root, 'node_modules/three/build/three.min.js'));
  async function load(data) {
    const page = await browser.newPage({ viewport: { width: 1000, height: 600 } });
    await page.route('**/three.min.js', (r) => r.fulfill({ body: three, contentType: 'application/javascript' }));
    await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
    page.on('pageerror', (e) => console.log('[pageerror]', e.message));
    await page.addInitScript(require('./play.js').inside);
    await page.addInitScript((d) => { window.claude = { hot: { data: d, snapshot(fn) { window.__snap = fn; }, ready(fn) { fn(d || {}); } } }; }, data);
    await page.goto('file://' + path.join(root, 'dist/index.html'));
    await page.waitForTimeout(1500);
    return page;
  }
  let page = await load(null);
  await page.evaluate(() => { document.getElementById('s-play').click(); document.getElementById('hm-quick').click(); }); await page.waitForTimeout(200);
  await page.click('#m-overs button[data-v="2"]'); await page.click('#m-bat'); await page.waitForTimeout(300);
  // play four balls quickly
  for (let i = 0; i < 4; i++) { await page.evaluate(() => { const s = CK.G.sim; let n = 0; while (s.phase !== 'dead' && n++ < 6000) s.update(1 / 60); }); await page.waitForTimeout(250); await page.evaluate(() => { CK.G.after = 0.01; }); await page.waitForTimeout(350); }
  const snap = await page.evaluate(() => window.__snap());
  console.log('snapshot:', JSON.stringify({ settings: snap.settings.overs, balls: snap.match.innings[0].balls, score: snap.match.innings[0].runs + '-' + snap.match.innings[0].wkts, bytes: JSON.stringify(snap).length }));
  await page.close();
  page = await load(snap);
  const st = await page.evaluate(() => { const G = CK.G, m = G.match; return { state: G.state, phase: G.sim.phase, balls: m.inn.balls, score: m.inn.runs + '-' + m.inn.wkts, menuHidden: document.getElementById('menu').classList.contains('hidden'), striker: m.inn.bat[m.inn.striker].name }; });
  console.log('restored:', JSON.stringify(st));
  await page.screenshot({ path: path.join(root, 'shots/hot.png') });
  await browser.close();
})();
