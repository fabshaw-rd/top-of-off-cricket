// Usage: node tools/shot.js <html file> <out png> [width] [height] [js to evaluate before the screenshot] [wait ms]
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const path = require('path'), fs = require('fs');
(async () => {
  const [file, out, w = 1280, h = 720, js = '', wait = 800] = process.argv.slice(2);
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'] });
  const page = await browser.newPage({ viewport: { width: +w, height: +h } });
  const three = fs.readFileSync(path.join(__dirname, '../node_modules/three/build/three.min.js'));
  await page.route('**/three.min.js', (r) => r.fulfill({ body: three, contentType: 'application/javascript' }));
  await page.route(/fonts\.(googleapis|gstatic)\.com/, (r) => r.abort());
  const errs = [];
  page.on('console', (m) => { const t = m.text(); if (m.type() === 'error' || m.type() === 'warning' || process.env.LOG) console.log('[' + m.type() + ']', t.slice(0, 400)); });
  page.on('pageerror', (e) => { errs.push(e.message); console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 4).join(' | ')); });
  await page.goto('file://' + path.resolve(file));
  await page.waitForTimeout(600);
  if (js) { const res = await page.evaluate(js); if (res !== undefined) console.log('eval ->', JSON.stringify(res)); }
  await page.waitForTimeout(+wait);
  await page.screenshot({ path: out });
  await browser.close();
  console.log('saved', out, errs.length ? 'ERRORS: ' + errs.length : 'no page errors');
})();
