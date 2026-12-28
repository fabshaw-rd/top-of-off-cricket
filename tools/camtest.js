// Checks that the arrow keys mean what they look like on screen from every camera angle, and that nothing comes between the camera and
// the crowd in the pictures shown between overs.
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
  // ---- between overs the camera looks along the stands (sweep in src/view/view.js). On every ground, whichever way round the pitch
  // is for the new over, left-hander or right, on a wide screen and on a phone held upright: nothing solid near the lens, the stands
  // and not the sky or the grass across the top of the picture, and nobody who can get in the way wherever he is sent to field.
  const pan = await page.evaluate(() => {
    window.requestAnimationFrame = () => 0; const G = CK.G, W = G.world, V = G.view.V, cam = W.camera, V3 = cam.position.constructor, draw = W.draw; W.draw = () => {}; G.frozen = true;
    const out = { shots: 0, rays: 0, near: 1e9, nearest: '', bare: { wide: [0, 0], upright: [0, 0] }, tall: [0, ''], high: -9, close: 1e9, men: 0, grounds: [], turned: 0, inside: 1 };
    // everything that stands there; not the people in the seats, the grass, the sky, or the men (they are looked at one by one below)
    const solid = []; let men = null; for (const r of V.field.concat(V.bats, [V.umpire])) men = (men || new Set()).add(r.g).add(r.blob).add(r.body);
    // each as its triangles where they are in the world: nine numbers a triangle, and a box round the lot
    const gather = () => {
      solid.length = 0; W.scene.updateMatrixWorld(true); const v = new V3(), M = cam.matrixWorld.clone();
      const add = (o, mat) => { const at = o.geometry.attributes.position, ix = o.geometry.index, n = ix ? ix.count : at.count, t = new Float32Array(n * 3), lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9]; for (let i = 0; i < n; i++) { v.fromBufferAttribute(at, ix ? ix.getX(i) : i).applyMatrix4(mat); v.toArray(t, i * 3); for (let k = 0; k < 3; k++) { const x = t[i * 3 + k]; if (x < lo[k]) lo[k] = x; if (x > hi[k]) hi[k] = x; } }
        if (hi[1] > 0.5 && !/sky/.test(o.name + o.material.name)) solid.push({ t, lo, hi, name: o.name || o.material.name || o.type }); };          // (not the sky, and nothing that lies flat on the grass)
      const walk = (o) => { if (!o.visible || men.has(o)) return; if (o.isMesh && !o.isSkinnedMesh && o.geometry.attributes.position && !o.geometry.isInstancedBufferGeometry) { if (o.isInstancedMesh) { if (o.count <= 400) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, M); add(o, M.premultiply(o.matrixWorld)); } } else add(o, o.matrixWorld); } for (const c of o.children) walk(c); };
      walk(W.scene); out.solid = solid.reduce((a, x) => a + x.t.length / 9, 0);
    };
    // how far it is to the first of them along a line, and which one
    const hits = (o, d) => { let best = 1e9, name = ''; for (const S of solid) {
      let a = 0, b = best; for (let k = 0; k < 3 && a <= b; k++) { const O = k ? k > 1 ? o.z : o.y : o.x, D = (k ? k > 1 ? d.z : d.y : d.x) || 1e-12; let p0 = (S.lo[k] - O) / D, p1 = (S.hi[k] - O) / D; if (p0 > p1) [p0, p1] = [p1, p0]; a = Math.max(a, p0); b = Math.min(b, p1); } if (a > b) continue;
      const t = S.t; for (let i = 0; i < t.length; i += 9) {
        const ax = t[i], ay = t[i + 1], az = t[i + 2], ex = t[i + 3] - ax, ey = t[i + 4] - ay, ez = t[i + 5] - az, fx = t[i + 6] - ax, fy = t[i + 7] - ay, fz = t[i + 8] - az, px = d.y * fz - d.z * fy, py = d.z * fx - d.x * fz, pz = d.x * fy - d.y * fx, det = ex * px + ey * py + ez * pz;
        if (det > -1e-12 && det < 1e-12) continue; const inv = 1 / det, sx = o.x - ax, sy = o.y - ay, sz = o.z - az, u = (sx * px + sy * py + sz * pz) * inv; if (u < 0 || u > 1) continue; const qx = sy * ez - sz * ey, qy = sz * ex - sx * ez, qz = sx * ey - sy * ex, w = (d.x * qx + d.y * qy + d.z * qz) * inv; if (w < 0 || u + w > 1) continue;
        const h = (fx * qx + fy * qy + fz * qz) * inv; if (h > 0.05 && h < best) { best = h; name = S.name; } } }
      return best < 1e9 ? { distance: best, name } : null; };
    const p = new V3(), q = new V3();
    for (const g of CK.GROUNDS) {
      W.setGround(CK.setGround(g.key)); gather(); const A = CK.F.BOUND_A, B = CK.F.BOUND_B; let far = 0;
      for (const [asp, tag] of [[16 / 9, 'wide'], [390 / 844, 'upright']]) for (let n = 1; n <= 8; n++) {
        cam.aspect = asp; G.view.setFlip(n % 4 > 1); V.mir = n % 3 ? 1 : -1; const ctx = { mode: 'match', userBats: true, cam: 'tv', real: 0, held: 0 }; G.view.sweep(n); const d0 = [];
        for (let k = 0; k <= 5; k++) {
          for (let i = 0; i < (k ? 30 : 1); i++) G.view.update(G.sim, k ? 1 / 60 : 0, Object.assign(ctx, { real: 1 / 60 }));
          cam.updateMatrixWorld(true); cam.updateProjectionMatrix(); out.shots++; const dir = new V3(); cam.getWorldDirection(dir); d0.push(dir.clone());
          if (Math.hypot(cam.position.x / A, cam.position.z / B) > 0.6 || cam.position.y < 6 || cam.position.y > 14) out.inside = 0;
          // five across and three up, from the middle of the picture to the top
          if (k % 5 === 0 || k === 2) for (const x of [-0.95, -0.5, 0, 0.5, 0.95]) for (const y of [0.05, 0.3, 0.55]) {
            out.rays++; const hit = hits(cam.position, p.set(x, y, 0.5).unproject(cam).sub(cam.position).normalize());
            const B0 = out.bare[tag]; B0[1]++; if (!hit) { B0[0]++; continue; } if (hit.distance < out.near) { out.near = hit.distance; out.nearest = g.key + ' ' + hit.name; } far = Math.max(far, hit.distance);
          }
          // a man of 1.9 m standing anywhere inside the rope
          if (k % 5 === 0) for (let x = -A; x <= A; x += 2) for (let z = -B; z <= B; z += 2) {
            if ((x / A) ** 2 + (z / B) ** 2 > 1) continue; p.set(x, 0, z).project(cam); q.set(x, 1.9, z).project(cam); if (q.z > 1 || p.z > 1 || Math.abs(q.x) > 1.05 || q.y < -1) continue;
            const h = (q.y - p.y) / 2, d = Math.hypot(x - cam.position.x, z - cam.position.z); out.men++; if (h > out.tall[0]) out.tall = [h, g.key + ' ' + tag]; out.high = Math.max(out.high, q.y); out.close = Math.min(out.close, d);
          }
        }
        out.turned = Math.max(out.turned, d0[0].angleTo(d0[5]) * 57.3);
      }
      out.grounds.push(g.key + ' ' + Math.round(far));
    }
    G.view.sweep(null); W.draw = draw; return out;
  });
  const say = (ok, t) => { if (!ok) bad++; console.log((ok ? 'pan ok   ' : 'pan BAD  ') + t); };
  say(pan.inside && pan.shots === 7 * 2 * 8 * 6, `${pan.shots} pictures on ${pan.grounds.length} grounds, the camera well inside the rope in all of them`);
  say(pan.solid > 20000 && pan.near > 60, `nothing solid nearer than ${pan.near.toFixed(0)} m (${pan.nearest}) along ${pan.rays} lines of sight; the furthest, by ground: ${pan.grounds.join(', ')}`);
  const sky = (k) => pan.bare[k][0] / pan.bare[k][1]; say(sky('wide') < 0.12, `${(100 * sky('wide')).toFixed(1)}% of them meet nothing but sky on a wide screen, ${(100 * sky('upright')).toFixed(1)}% on an upright one`);
  say(pan.tall[0] < 0.14 && pan.high < 0 && pan.close > 15, `a man anywhere on the ground is at most ${(100 * pan.tall[0]).toFixed(1)}% of the picture tall (${pan.tall[1]}), no nearer than ${pan.close.toFixed(0)} m, and never above the middle of it (${pan.high.toFixed(2)})`);
  await browser.close();
  // ---- the lens: with a ball to be hit, bowled or caught everything is sharp; replays, the umpire's review and the pictures between balls are shallow, and whoever they are about is in focus
  const film = await require('./shot.js').studio(480, 270, { crowd: 'off' });
  const lens = await film.page.evaluate(() => {
    const G = CK.G, V = G.view.V, o = { live: 0, blurred: 0, where: '', shallow: 0, flat: 0, missed: 0, off: 0, by: {}, men: {} }; Object.assign(G.set, { tv: 'full', replays: true });
    const look = () => { const s = G.sim, R = G.replay, L = V.lens; if (!s) return false;
      if (R) { o.shallow++; if (!L) { o.flat++; return false; } o.by[R.cam] = (o.by[R.cam] || 0) + 1; const c = G.view.cam, f = [c.tgt.x - c.pos.x, c.tgt.y - c.pos.y, c.tgt.z - c.pos.z], l = Math.hypot(...f), far = (x, y, z) => ((x - c.pos.x) * f[0] + (y - c.pos.y) * f[1] + (z - c.pos.z) * f[2]) / l;
        const d = Math.abs(L.focus - far(...L.on)); o.off = Math.max(o.off, d - L.range); if (R.t > R.from + 0.4 && d > Math.max(1, L.range)) o.missed++;
        if (R.cam === 'stroke') { const b = V.bats.map((r) => r.g.position).sort((a, b) => Math.hypot(a.x - L.on[0], a.z - L.on[2]) - Math.hypot(b.x - L.on[0], b.z - L.on[2]))[0]; o.men.striker = Math.max(o.men.striker || 0, Math.abs(L.focus - far(b.x, 1, b.z))); } if (R.cam === 'catcher') { const b = V.field.map((r) => r.g.position).sort((a, b) => Math.hypot(a.x - L.on[0], a.z - L.on[2]) - Math.hypot(b.x - L.on[0], b.z - L.on[2]))[0]; o.men.catcher = Math.max(o.men.catcher || 0, Math.abs(L.focus - far(b.x, 1.2, b.z))); } }
      else if (V.q) { if (V.q.kind !== 'ground') { o.shallow++; if (!L) o.flat++; o.by.cutaway = (o.by.cutaway || 0) + 1; } } else if (!V.pan && /pre|runup|flight|play/.test(s.phase)) { o.live++; if (L) { o.blurred++; o.where = s.phase; } } return false; };
    for (const [how, want] of [['six', 'ball'], ['sky', 'catcher'], ['leave', 'stumps'], ['late', 'ballcam']]) { __seed(77); document.getElementById('m-bat').click(); __bat(how); __skip(60000, () => { look(); return (o.by[want] || 0) > 40 && !G.replay; }); } __bat(null); document.getElementById('m-bowl').click(); __skip(5000, look); return o;
  });
  const say2 = (ok, t) => { if (!ok) bad++; console.log((ok ? 'lens ok  ' : 'lens BAD ') + t); };
  say2(lens.live > 2000 && !lens.blurred, `${lens.live} frames of play, the focus shallow in ${lens.blurred} of them ${lens.where}`);
  say2(lens.shallow > 1500 && !lens.flat, `${lens.shallow} frames of replays and cutaways, ${lens.flat} of them without a focus: ${JSON.stringify(lens.by)}`);
  say2(!lens.missed && lens.men.striker < 0.9 && lens.men.catcher < 1.6, `out of focus on whoever the replay is about: ${lens.missed} frames; the striker at most ${(lens.men.striker || 9).toFixed(2)} m, a catcher at most ${(lens.men.catcher || 9).toFixed(2)} m from the plane that is sharp`);
  log.push(...film.log); await film.browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console'); console.log(bad || log.length ? 'camtest: ' + (bad + log.length) + ' wrong' : 'camtest: all ok'); process.exit(bad || log.length ? 1 : 0);
})();
