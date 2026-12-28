// Pictures of the game as it is drawn.
//   node tools/shot.js <html file> <out png> [width] [height] [js to run in the page before the picture] [wait ms]     one picture of the page as it stands
//   node tools/shot.js shots <folder> [name,name]          the ones below, 1280 x 720 (SIZE=960x540; PAGE=another build; GROUND=, SKY= to change where and when)
//   node tools/shot.js strokes <folder> [punch,square,pull,cut]   each stroke played to the right ball (tools/swing.js) and laid out in a strip, from the off side and from the bowler's end
// In the second form the clock is stopped and stepped by hand, so that the same name always gives the same picture.
const { open } = require('./play.js'), path = require('path'), fs = require('fs');
// where: [ground, weather, by floodlight]. at: how far into which part of a ball. cam: a camera of our own (c: camera, S: the ground's scale); without it, the game's. lens: what is in focus
const WIDE = (x, y, z, tx, ty, tz, fov) => `(c)=>{c.position.set(${x},${y},${z});c.lookAt(${tx},${ty},${tz});c.fov=${fov};}`;
const SHOTS = {
  night: { where: ['standard', 'sunny', true], cam: WIDE(-10, 24, -92, -2, 11, 10, 52) },               // the whole ground by floodlight
  nightlow: { where: ['standard', 'sunny', true], cam: WIDE(26, 2.2, -34, -14, 13, 30, 58) },          // the same from the grass, looking up at the towers
  nightbat: { where: ['standard', 'sunny', true], at: ['flight', 0.28] },                               // what the batsman's camera shows with the ball in the air
  nightbowl: { where: ['bowl', 'sunny', true], cam: WIDE(-10, 20, -84, 0, 12, 10, 56) },              // lamps round the roof instead of towers
  evening: { where: ['standard', 'golden', false], cam: WIDE(-10, 24, -92, -2, 11, 10, 52) },
  eveninglow: { where: ['standard', 'golden', false], cam: WIDE(26, 2.2, -34, -14, 13, 30, 58) },
  eveningbat: { where: ['standard', 'golden', false], at: ['flight', 0.28] },
  nightrain: { where: ['standard', 'rain', true], cam: WIDE(-10, 24, -92, -2, 11, 10, 52) },
  daybat: { where: ['standard', 'sunny', false], at: ['flight', 0.28] },
  behind: { where: ['standard', 'sunny', false], at: ['flight', 0.20], view: 'behind' },              // the same from the batsman's other cameras
  side: { where: ['standard', 'sunny', false], at: ['flight', 0.20], view: 'side' },
  keeper: { where: ['standard', 'sunny', false], at: ['flight', 0.20], view: 'keeper' },
};
// Replays, cutaways and the menu, as they come up by themselves in a match: `until` is asked after every step whether this is the moment, `play` is how the batsman bats meanwhile
const NEAR = (cam, key, off) => `() => { const R = CK.G.replay; if (!R || R.cam !== '${cam}') return false; const k = ${key}; return k !== null && k !== undefined && R.t >= k + ${off || 0} && R.t < k + ${off || 0} + 0.05; }`;
// from where the game's camera is, so far (k) of the way to the ball, looking just above it
const CLOSE = (k, fov) => `(c, G) => { let b = null; G.world.scene.traverse((o) => { if (o.isMesh && o.material && o.material.name === 'ball') b = o; }); const p = b.getWorldPosition(c.position.clone()), q = p.clone(); c.position.lerp(p, ${k}); q.y += 0.22; c.lookAt(q); c.fov = ${fov}; return c.position.distanceTo(p); }`;
Object.assign(SHOTS, {
  impact: { where: ['standard', 'sunny', true], tv: 1, play: 'six', until: NEAR('stroke', 'R.keys[0]', 0) },          // the replay from low beside him, as bat meets ball
  impactday: { where: ['standard', 'sunny', false], tv: 1, play: 'six', until: NEAR('stroke', 'R.keys[0]', 0) },
  // the same moments from much nearer than television gets, for the bat, the gloves and the ball
  impactclose: { where: ['standard', 'sunny', true], tv: 1, play: 'six', until: NEAR('stroke', 'R.keys[0]', 0), cam: CLOSE(0.52, 17), lens: 0.55 },
  impactcloseday: { where: ['standard', 'golden', false], tv: 1, play: 'six', until: NEAR('stroke', 'R.keys[0]', 0), cam: CLOSE(0.52, 17), lens: 0.55 },
  flight: { where: ['standard', 'sunny', false], tv: 1, play: 'six', until: NEAR('ball', 'R.keys[0]', 0.55) },
  release: { where: ['standard', 'sunny', false], tv: 1, play: 'leave', until: NEAR('ballcam', 'R.from', 0.10) },          // over the bowler's shoulder as he lets go
  review: { where: ['standard', 'sunny', false], tv: 1, play: 'late', until: `() => { const R = CK.G.replay; return !!(R && R.frozen && R.post > 2.2); }` },      // the third umpire's picture, with the path of the ball
  bowled: { where: ['standard', 'sunny', false], tv: 1, play: 'leave', until: NEAR('stumps', 'R.keys[0]', 0.03) },         // from behind the arm, the lens on the stumps
  catcher: { where: ['standard', 'golden', false], tv: 1, play: 'sky', until: NEAR('catcher', 'R.keys[0]', -0.02) },
  closeup: { where: ['standard', 'sunny', true], tv: 1, play: 'six', until: `() => { const q = CK.G.view.V.q; return !!(q && q.kind === 'bat' && q.t > 0.8 && !CK.G.replay); }` },
});
exports.SHOTS = SHOTS;
async function one([file, out, w = 1280, h = 720, js = '', wait = 800]) {
  const { browser, page, log } = await open(+w, +h, { raw: true, url: 'file://' + path.resolve(file) }); await page.waitForTimeout(600);
  if (js) { const res = await page.evaluate(js); if (res !== undefined) console.log('eval ->', JSON.stringify(res)); }
  await page.waitForTimeout(+wait); await page.screenshot({ path: out }); await browser.close(); console.log('saved', out, log.length ? 'ERRORS: ' + log.length : 'no page errors');
}
// a page with the game begun and its clock in our hands: __go(shot) plays up to the moment, __snap() draws it
async function studio(W, H, opts) {
  const { browser, page, log } = await open(W, H, Object.assign({ crowd: 'full', raw: true, init: '(() => { let s = 77; window.__seed = (n) => { s = n >>> 0; }; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; })()' }, process.env.PAGE ? { url: 'file://' + path.resolve(process.env.PAGE) } : {}, opts || {}));
  await page.waitForFunction(() => window.CK && CK.G.world && CK.G.world.props.ready, null, { timeout: 90000 }).catch(() => {}); await page.waitForTimeout(1500);
  await page.evaluate(() => { for (const id of ['s-play', 'hm-quick', 'm-bat']) document.getElementById(id).click(); window.requestAnimationFrame = () => 0; const G = CK.G, V = G.world; Object.assign(G.set, { tv: 'min', replays: false, autoRun: true, difficulty: 'easy' }); V.setQuality('high', true); window.__D = V.draw; window.__last = null;
    const blind = (c, o) => { window.__last = [c, o]; }; V.draw = blind;
    window.__skip = (n, until) => { for (let i = 0; i < n; i++) { const pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const q = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (q.find((x) => x.dataset.p === 'go') || q[0]).click(); } G.step(1 / 60); if (until && until()) return true; } return !until; };
    // how he bats while we wait: tries to hit everything for six, leaves everything, skies it, or is late on it
    window.__bat = (how) => { window.__how = how; window.__d = null; }; const step = G.step.bind(G); G.step = (dt) => { const s = G.sim; if (window.__how && s && s.phase === 'flight' && !G.replay) { if (s.d !== window.__d) { window.__d = s.d; const i = CK.batting.contactInfo(s.dTraj, s.xs); window.__at = i && i.c ? i.c.t - (window.__how === 'sky' ? 0.30 : 0.14) : 9; } if (window.__how !== 'leave' && !s.shotUsed && s.t >= window.__at + (window.__how === 'late' ? 0.13 : 0)) s.batInput(window.__how === 'late' ? 'defend' : 'loft', window.__how === 'sky' ? 'UL' : 'U', 0); } return step(dt); };
    window.__snap = (cam, lens, clean) => { let [c, o] = window.__last; if (cam) { const far = cam(c, G); if (lens && far) lens.focus = far; c.up.set(0, 1, 0); c.updateProjectionMatrix(); c.updateMatrixWorld(true); o = Object.assign({}, o, lens || { blur: 0 }, { speed: null }); if (V.crowd.look) V.crowd.look(c, V.renderer.domElement.height, false, 2); } __D.call(V, c, o); return [V.renderer.info.render.drawCalls, document.getElementById('gl').toDataURL('image/jpeg', 0.93)]; }; });
  return { browser, page, log };
}
exports.studio = studio;
exports.place = (page, [ground, weather, night]) => page.evaluate(async ([ground, weather, night]) => { const G = CK.G, V = G.world, g = CK.GROUNDS.find((q) => q.key === ground); if (g && (G.set.ground !== ground)) { G.set.ground = ground; if (CK.setGround) CK.setGround(g); V.setGround(g); await new Promise((q) => setTimeout(q, 4500)); } G.set.weather = weather; G.set.night = night; __seed(77); document.getElementById('m-bat').click(); V.setConditions(weather, night); __skip(200, () => G.sim.phase === 'pre'); __skip(30); }, [ground, weather, night]);
async function shots(folder, names) {
  fs.mkdirSync(folder, { recursive: true }); const [W, H] = (process.env.SIZE || '1280x720').split('x').map(Number), { browser, page, log } = await studio(W, H);
  for (const n of names) { const S = SHOTS[n]; await page.evaluate((v) => { CK.G.set.camBat = v; }, S.view || 'tv'); const where = S.where.slice(); if (process.env.GROUND) where[0] = process.env.GROUND; if (process.env.SKY) where[1] = process.env.SKY; await exports.place(page, where);
    if (S.until) { const ok = await page.evaluate(([play, until]) => { const G = CK.G; Object.assign(G.set, { tv: 'full', replays: true }); __bat(play); const f = (0, eval)(until), r = __skip(60000, f); __bat(null); return r; }, [S.play, S.until]); if (!ok) { console.log(n, 'never came'); continue; } }
    if (S.at) await page.evaluate(([phase, t]) => { const G = CK.G; __skip(1500, () => G.sim.phase === phase && G.sim.t >= t); }, S.at);
    const [calls, d] = await page.evaluate(([cam, near]) => __snap(cam ? (0, eval)(cam) : null, near ? { range: near, blur: 1 } : null), [S.cam || null, S.lens || 0]); fs.writeFileSync(path.join(folder, n + '.jpg'), Buffer.from(d.split(',')[1], 'base64')); console.log(n, 'draw calls', calls); }
  console.log(log.length ? 'ERRORS: ' + log.slice(0, 3).join(' | ') : 'no page errors'); await browser.close();
}
// moments of a stroke in one picture: two rows, milliseconds from bat on ball
async function strokes(folder, names) {
  fs.mkdirSync(folder, { recursive: true }); const cp = require('child_process'), T = [-300, -200, -120, -60, 0, 60, 120, 220, 400], { chromium } = require('/opt/npm-tools/node_modules/playwright');
  for (const view of ['off', 'front']) cp.execFileSync('node', [path.join(__dirname, 'swing.js'), path.join(folder, view), names.join(',')], { env: Object.assign({}, process.env, { VIEW: view, EVERY: '1', FROM: '-0.36', TO: '0.45', SIZE: String(parseInt(process.env.SIZE) || 440) }), stdio: ['ignore', 'pipe', 'inherit'] });
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--no-sandbox'] }), page = await browser.newPage();
  for (const n of names) { const cells = []; for (const view of ['off', 'front']) { const dir = path.join(folder, view), all = fs.readdirSync(dir).map((f) => ({ f, m: new RegExp('^' + n + '_\\d+_(-?\\d+)\\.jpg$').exec(f) })).filter((x) => x.m).map((x) => ({ f: x.f, t: +x.m[1] })); for (const t of T) { const b = all.reduce((a, c) => (Math.abs(c.t - t) < Math.abs(a.t - t) ? c : a)); cells.push([b.t, 'data:image/jpeg;base64,' + fs.readFileSync(path.join(dir, b.f)).toString('base64')]); } }
    const d = await page.evaluate(async ([cells, W]) => { const im = await Promise.all(cells.map(([, u]) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = u; }))), c = document.createElement('canvas'), k = 300; c.width = W * k; c.height = cells.length / W * k; const g = c.getContext('2d'); im.forEach((i, q) => { const x = (q % W) * k, y = Math.floor(q / W) * k; g.drawImage(i, x, y, k, k); g.font = '600 17px sans-serif'; g.fillStyle = '#000a'; g.fillRect(x, y, 74, 24); g.fillStyle = '#fff'; g.fillText(cells[q][0] + ' ms', x + 6, y + 18); }); return c.toDataURL('image/jpeg', 0.9); }, [cells, T.length]);
    fs.writeFileSync(path.join(folder, n + '.jpg'), Buffer.from(d.split(',')[1], 'base64')); console.log(n + '.jpg'); }
  await browser.close();
}
if (require.main === module) { const a = process.argv.slice(2); (a[0] === 'shots' ? shots(a[1], a[2] ? a[2].split(',') : Object.keys(SHOTS)) : a[0] === 'strokes' ? strokes(a[1], (a[2] || 'punch,square,pull,cut').split(',')) : one(a)).catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); }); }
