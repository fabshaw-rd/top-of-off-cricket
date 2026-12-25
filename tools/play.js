// Drives the built page in headless Chrome. Usage: node tools/play.js <scenario> [width] [height]
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const path = require('path'), fs = require('fs');
const root = path.join(__dirname, '..');
const FONTS = [
  ['Big Shoulders Display', 'big-shoulders-display', [700, 800, 900]],
  ['Barlow Semi Condensed', 'barlow-semi-condensed', [400, 500, 600, 700]],
];
// SITE=1: test the split version (dist/site) as a browser gets it from the web, from a small server of our own; SITE=claude: the one for claude.ai
let served = null;
const serve = (dir) => new Promise((ok) => { const T = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.jpg': 'image/jpeg', '.mp3': 'audio/mpeg', '.bin': 'application/octet-stream' }, s = require('http').createServer((q, r) => { const f = path.join(dir, q.url.split('?')[0].replace(/\/$/, '/index.html')); fs.readFile(f, (e, b) => { s.hits.push(q.url); if (e) { r.writeHead(404); r.end(); return; } r.writeHead(200, { 'content-type': T[path.extname(f)] || 'text/plain' }); r.end(b); }); }); s.hits = []; s.unref(); s.listen(0, '127.0.0.1', () => { s.url = 'http://127.0.0.1:' + s.address().port + '/'; ok(s); }); });
// the game hands its insides to a page that asks for them beforehand (src/ui/harness.js): in the scripts here they go by CK
const inside = () => { window.__harness = (game) => { window.CK = game; }; };
async function open(w, h, opts) {
  opts = opts || {};
  if (process.env.SITE && !opts.url) { served = served || await serve(path.join(root, 'dist', process.env.SITE === '1' ? 'site' : process.env.SITE)); opts = Object.assign({}, opts, { url: served.url }); }
  // Without help a headless Chrome has no WebGPU, and the game falls back to WebGL 2 by itself, as it does for a player whose browser is
  // older. GPU=webgpu asks for WebGPU, in software (Dawn on SwiftShader).
  const wgpu = (opts.gpu || process.env.GPU) === 'webgpu';
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox', '--autoplay-policy=no-user-gesture-required'].concat(wgpu ? ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'] : []) });
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: !!opts.touch, isMobile: !!opts.touch, deviceScaleFactor: opts.dpr || 1 });
  const page = await ctx.newPage();
  if (opts.url && fs.existsSync('/tmp/three159.min.js')) await page.route('**/three.min.js', (r) => r.fulfill({ body: fs.readFileSync('/tmp/three159.min.js'), contentType: 'application/javascript' }));          // (builds from before r188 fetched it from the web)
  let css = '';
  for (const [fam, pkg, ws] of FONTS) for (const wt of ws) css += `@font-face{font-family:"${fam}";font-weight:${wt};font-style:normal;src:url(https://fonts.gstatic.com/local/${pkg}-${wt}.woff2) format("woff2")}\n`;
  await page.route(/fonts\.googleapis\.com/, (r) => r.fulfill({ body: css, contentType: 'text/css' }));
  await page.route(/fonts\.gstatic\.com\/local\//, (r) => {
    const m = /local\/(.+)-(\d+)\.woff2/.exec(r.request().url());
    r.fulfill({ body: fs.readFileSync(path.join(root, 'node_modules/@fontsource', m[1], 'files', `${m[1]}-latin-${m[2]}-normal.woff2`)), contentType: 'font/woff2' });
  });
  const log = [];
  page.on('console', (m) => { const t = m.text(); if (/GL Driver|deprecated with r150|No available adapters|WebGPU is not available, running under WebGL2|powerPreference option is currently ignored/.test(t)) return;                 // (the last two: the fall back to WebGL 2, as it should be)
    if (m.type() === 'error' || m.type() === 'warning') { log.push('[' + m.type() + '] ' + t.slice(0, 500)); console.log('[' + m.type() + ']', t.slice(0, 500)); } });
  page.on('pageerror', (e) => { log.push('[pageerror] ' + e.message); console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 5).join(' | ')); });
  await page.addInitScript(inside);
  for (const [what, how] of opts.routes || []) await page.route(what, how);
  if (opts.init) await page.addInitScript(opts.init);
  if (opts.before) await page.addInitScript(opts.before);
  // software rendering cannot cope with a full crowd; tests that are about the crowd ask for it
  // (fresh: a browser that has never seen the game, with nothing kept in it)
  if (!opts.fresh) await page.addInitScript((crowd) => { try { const j = JSON.parse(localStorage.getItem('topofoff.settings') || '{}'); j.crowd = crowd; localStorage.setItem('topofoff.settings', JSON.stringify(j)); if (!sessionStorage.getItem('topofoff.keep')) localStorage.removeItem('topofoff.match'); } catch (e) { /* no storage */ } }, opts.crowd || 'off');
  await page.goto((opts.url || 'file://' + path.join(root, 'dist/index.html')) + (opts.hash || ''));
  await page.waitForFunction(() => !document.querySelector('#app.booting'), null, { polling: 50, timeout: 180000 }).catch(() => {}); await page.waitForTimeout(600);
  if (!opts.raw) { await page.evaluate(() => { document.getElementById('s-play').click(); document.getElementById('hm-quick').click(); }); await page.waitForTimeout(200); }
  return { browser, page, log };
}
const shot = (page, name) => page.screenshot({ path: path.join(root, 'shots', name + '.png') }).then(() => console.log('shot', name));
const state = (page) => page.evaluate(() => { const G = CK.G, s = G.sim, m = G.match; return { state: G.state, phase: s.phase, t: +s.t.toFixed(2), score: m.inn.runs + '-' + m.inn.wkts, balls: m.inn.balls, cur: m.cur, userBats: m.userBats, panel: !document.getElementById('panel').classList.contains('hidden'), paused: G.paused }; });
// wait until the simulation reaches a phase
async function until(page, fn, ms) { const t0 = Date.now(); while (Date.now() - t0 < (ms || 20000)) { if (await page.evaluate(fn)) return true; await page.waitForTimeout(30); } return false; }
module.exports = { serve, inside, open, shot, state, until };

if (require.main === module) (async () => {
  const [sc = 'menu', w = 1280, h = 720] = process.argv.slice(2);
  const { browser, page, log } = await open(+w, +h, { touch: sc === 'touch' });
  if (sc === 'menu') { await shot(page, 'menu_' + w + 'x' + h); }
  if (sc === 'bat') {
    await page.click('#m-bat'); await page.waitForTimeout(400); await shot(page, 'bat_pre');
    await until(page, () => CK.G.sim.phase === 'runup' && CK.G.sim.meter.u > 0.8); await shot(page, 'bat_runup');
    // time the stroke properly inside the simulation (headless frames are too coarse for real key timing)
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.dTraj);
    await page.evaluate((arg) => { const s = CK.G.sim; const ci = CK.batting.contactInfo(s.dTraj, s.xs); const t0 = ci.c.t - CK.batting.T_SWING + arg.off; const orig = s.tickFlight.bind(s); s.tickFlight = function () { if (!this.shotUsed && this.t >= t0) this.batInput(arg.type, arg.dir); orig(); }; }, { type: process.env.SHOT || 'stroke', dir: process.env.DIR || 'UO', off: +(process.env.OFF || 0) });
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.t > 0.12); await shot(page, 'bat_flight');
    await until(page, () => CK.G.sim.shot, 5000);
    console.log('shot', JSON.stringify(await page.evaluate(() => { const r = CK.G.sim.shot && CK.G.sim.shot.res; return r && { shot: r.shot, label: r.label, kind: r.kind, tau: +r.tau.toFixed(2) }; })));
    await until(page, () => CK.G.sim.phase !== 'flight', 4000); await shot(page, 'bat_contact');
    await page.waitForTimeout(700); await shot(page, 'bat_hit1'); await page.keyboard.press('KeyS');
    await page.waitForTimeout(1500); await shot(page, 'bat_hit2');
    await until(page, () => CK.G.sim.phase === 'dead', 20000); await page.waitForTimeout(500); await shot(page, 'bat_dead');
    console.log(JSON.stringify(await state(page)));
  }
  if (sc === 'bowl') {
    await page.click('#m-bowl'); await page.waitForTimeout(500); await shot(page, 'bowl_pick');
    await page.keyboard.press('Digit3'); await page.waitForTimeout(500); await shot(page, 'bowl_pre');
    await page.keyboard.down('ArrowUp'); await page.waitForTimeout(300); await page.keyboard.up('ArrowUp');
    await page.keyboard.press('Digit2'); await page.waitForTimeout(100);
    await page.keyboard.press('KeyS');
    await until(page, () => CK.G.sim.phase === 'runup' && CK.G.sim.meter.u > 0.6); await shot(page, 'bowl_runup');
    await until(page, () => CK.G.sim.meter.u > 0.95); await page.keyboard.press('KeyS');
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.t > 0.2); await shot(page, 'bowl_flight');
    await until(page, () => CK.G.sim.phase === 'play' && CK.G.sim.tPlay > 0.8, 5000); await shot(page, 'bowl_play');
    await until(page, () => CK.G.sim.phase === 'dead', 20000); await page.waitForTimeout(600); await shot(page, 'bowl_dead');
    console.log(JSON.stringify(await state(page)), JSON.stringify(await page.evaluate(() => CK.G.sim.outcome && { total: CK.G.sim.outcome.total, w: CK.G.sim.outcome.wicket, d: CK.G.sim.outcome.delivery, kmh: CK.G.sim.outcome.kmh })));
  }

  if (sc === 'flow') {
    const ff = () => page.evaluate(() => { const G = CK.G, s = G.sim, m = G.match; if (G.pick || G.paused || !document.getElementById('panel').classList.contains('hidden')) return 'panel'; if (s.phase === 'dead') { G.after = 0.01; return 'dead'; } if (m.userBowls && s.phase === 'pre') s.bowlStart(); let n = 0; while (s.phase !== 'dead' && n++ < 6000) { if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress(); s.update(1 / 60); } return 'ran'; });
    await page.click('#m-overs button[data-v="2"]'); await page.click('#m-bat'); await page.waitForTimeout(300);
    // pause and help
    await page.keyboard.press('KeyP'); await page.waitForTimeout(200); await shot(page, 'flow_pause');
    await page.click('[data-p="help"]'); await page.waitForTimeout(200); await shot(page, 'flow_help');
    await page.click('[data-p="back"]'); await page.waitForTimeout(100); await page.click('[data-p="resume"]'); await page.waitForTimeout(100);
    let guard = 0, shots = { innings: false, pick: false, result: false };
    while (guard++ < 400) {
      const st = await state(page);
      const txt = await page.evaluate(() => document.getElementById('panel-in').textContent.slice(0, 60));
      if (st.panel) {
        if (/Innings/.test(txt)) { if (!shots.innings) { shots.innings = true; await page.waitForTimeout(300); await shot(page, 'flow_innings'); } await page.click('[data-p="go"]'); }
        else if (/Who bowls/.test(txt)) { if (!shots.pick) { shots.pick = true; await page.waitForTimeout(300); await shot(page, 'flow_pick'); } await page.keyboard.press('Enter'); }
        else if (/won|lost|tied/i.test(txt)) { await page.waitForTimeout(600); await shot(page, 'flow_result'); console.log('result:', txt); break; }
        else { console.log('unknown panel', txt); break; }
        await page.waitForTimeout(120); continue;
      }
      await ff(); await page.waitForTimeout(140);
    }
    console.log('guard', guard, JSON.stringify(await state(page)), JSON.stringify(await page.evaluate(() => CK.G.match.innings.map((i) => i.runs + '-' + i.wkts + ' (' + i.balls + ')'))));
  }

  if (sc === 'spin' || sc === 'touch' || sc === 'narrow') {
    if (sc === 'touch') { await shot(page, 'touch_menu'); await page.tap('#m-bat'); } else await page.click('#m-bat');
    await page.waitForTimeout(300);
    await page.evaluate(() => { const G = CK.G, m = G.match; m.inn.bowler = null; m.setBowler(m.bowlTeam.players[9].id); G.sim.newBall(m.ballCtx()); G.view.newBall(); });
    await until(page, () => CK.G.sim.phase === 'runup' && CK.G.sim.meter.u > 0.7); await shot(page, sc + '_runup');
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.t > 0.45); await shot(page, sc + '_flight');
    await until(page, () => CK.G.sim.phase === 'dead', 20000); await page.waitForTimeout(300); await shot(page, sc + '_dead');
  }
  if (sc === 'bowl2') {
    await page.click('#m-bowl'); await page.waitForTimeout(400); await page.keyboard.press('Digit5'); await page.waitForTimeout(500); await shot(page, 'bowl2_pre');
    await page.keyboard.press('KeyS');
    await until(page, () => CK.G.sim.phase === 'runup' && CK.G.sim.meter.u > 0.35); await shot(page, 'bowl2_runup');
    await until(page, () => CK.G.sim.meter.u > 0.95); await page.keyboard.press('KeyS');
    await until(page, () => CK.G.sim.phase === 'flight' && CK.G.sim.t > 0.35); await shot(page, 'bowl2_flight');
    await until(page, () => CK.G.sim.phase === 'dead', 20000); await page.waitForTimeout(300); await shot(page, 'bowl2_dead');
  }
  await browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console');
})();
