// Films the game by stepping its clock and saving frames.
//   node tools/film.js <name> [key=value ...]
//   mode=bat|bowl       who the user is (default bat)
//   cam=<name>          one of the game's cameras, or dbg:striker | dbg:bowler | dbg:fielder | dbg:wide
//   hit=0|1             let the game's own ball-following camera take over after contact (default 0 for dbg cams, 1 otherwise)
//   win=shot|all|play|runup|throw   which part of the ball to film
//   every=N             a frame every N steps of 1/60 s (default 2)
//   max=N               at most N frames (default 32)
//   dir=UO type=stroke  the stroke played (bat mode); type=none leaves the ball
//   bw=7                bowler index in the bowling side; seed=N for a different ball
const { open } = require('./play.js');
const fs = require('fs'), path = require('path');
(async () => {
  const name = process.argv[2] || 'film';
  const o = { mode: 'bat', cam: 'side', win: 'shot', every: '2', max: '32', dir: 'UO', type: 'stroke', bw: '7', skip: '0', w: '960', h: '540' };
  for (const a of process.argv.slice(3)) { const i = a.indexOf('='); if (i > 0) o[a.slice(0, i)] = a.slice(i + 1); }
  if (o.hit === undefined) o.hit = o.cam.startsWith('dbg:') ? '0' : '1';
  const { browser, page, log } = await open(+o.w, +o.h);
  await page.evaluate((seed) => { window.requestAnimationFrame = () => 0; let s = seed >>> 0; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }, +(o.seed || 1));
  await page.click(o.mode === 'bowl' ? '#m-bowl' : '#m-bat'); await page.waitForTimeout(300);
  const frames = await page.evaluate(async (o) => {
    const G = CK.G, H = 1 / 60, out = [], every = +o.every, max = +o.max;
    const dbg = o.cam.startsWith('dbg:') ? o.cam.slice(4) : null;
    document.getElementById('hud').style.display = 'none';
    G.view.V.noHitCam = o.hit !== '1';
    let pinned = null;
    const draw = () => {
      const c = G.world.camera, s = G.sim, sg = G.view.V.flip ? -1 : 1, b = s.ball;
      if (dbg) {
        for (const r of G.view.V.field) if (r.body) r.body.visible = true;
        for (const r of G.view.V.bats) if (r.body) r.body.visible = true;
        let px, py, pz, tx, ty, tz, fov = 30;
        if (dbg === 'striker') { const a = s.striker; px = a.x + 6.5; py = 1.5; pz = a.z - 1.2; tx = a.x; ty = 0.95; tz = a.z - 0.5; fov = 28; }
        else if (dbg === 'strikerfront') { const a = s.striker; px = a.x + 0.8; py = 1.6; pz = a.z - 8; tx = a.x; ty = 0.95; tz = a.z; fov = 26; }
        else if (dbg === 'bowler') { const a = s.fielders.find((f) => f.role === 'bowler'); px = a.x + 8; py = 1.6; pz = a.z + 1.0; tx = a.x; ty = 1.0; tz = a.z + 0.6; fov = 30; }
        else if (dbg === 'keeper') { const a = s.fielders.find((f) => f.role === 'keeper'); px = a.x + 7; py = 1.6; pz = a.z - 2.5; tx = a.x; ty = 0.9; tz = a.z - 0.5; fov = 30; }
        else if (dbg === 'wide') { px = 30; py = 22; pz = 38; tx = 0; ty = 0; tz = -4; fov = 50; }
        else {
          if (!pinned) { let best = null; for (const f of s.fielders) if (f.role !== 'bowler' && f.role !== 'keeper' && (f.state === 'chase' || f === s.holder) && (!best || f.v > best.v)) best = f; if (best && (best.v > 2 || best === s.holder)) pinned = best; }
          const f = s.holder && s.holder.role !== 'keeper' ? s.holder : pinned || s.fielders[5];
          const L = Math.hypot(f.x, f.z) || 1; const nx = -f.z / L, nz = f.x / L;
          px = f.x - f.x / L * 5.5 + nx * 5.5; py = 1.9; pz = f.z - f.z / L * 5.5 + nz * 5.5; tx = f.x; ty = 0.95; tz = f.z; fov = 30;
        }
        c.position.set(sg * px, py, sg * pz); c.lookAt(sg * tx, ty, sg * tz); c.fov = fov; c.updateProjectionMatrix();
      }
      G.world.renderer.render(G.world.scene, c);
    };
    const grab = (tag) => { draw(); out.push([tag, document.getElementById('gl').toDataURL('image/jpeg', 0.8)]); };
    const step = (n) => { for (let i = 0; i < n; i++) G.step(H); };
    const tag = () => G.sim.phase[0] + G.sim.t.toFixed(2);
    if (o.mode === 'bowl') {
      G.act('n1'); step(5);
      if (!dbg) { G.set.camBowl = o.cam; G.view.cam.cut = true; }
      for (let i = 0; i < +o.skip; i++) { G.sim.bowlStart(); let k = 0; while (G.sim.phase !== 'dead' && k++ < 900) { step(1); if (G.sim.phase === 'runup' && G.sim.meter.u > 0.95 && !G.sim.meter.locked) G.sim.bowlPress(); } step(200); G.act('n1'); step(5); }
      if (o.win === 'all') for (let i = 0; i < 40; i++) { step(1); if (i % every === 0) grab(tag()); }
      G.sim.bowlStart(); let k = 0, pressed = false;
      while (k < 1500 && out.length < max) {
        step(1); k++;
        const s = G.sim;
        if (!pressed && s.phase === 'runup' && s.meter.u > 0.95) { s.bowlPress(); pressed = true; }
        if (s.phase === 'dead' && (o.win !== 'play' || k % every)) { if (!o.deadT) o.deadT = 0; if (++o.deadT > 40) break; }
        if (k % every) continue;
        if (o.win === 'runup' && (s.phase !== 'runup' || s.meter.u < +(o.u0 || 0.3))) { if (s.phase !== 'runup' && s.phase !== 'pre') { if (s.t > +(o.until || 1.6)) break; grab(tag()); } continue; }
        if (o.win === 'play' && s.phase !== 'play' && s.phase !== 'dead') continue;
        grab(tag());
      }
      out.push(['info ' + JSON.stringify(G.sim.outcome || {}).slice(0, 240), null]);
      return out;
    }
    const m = G.match; m.inn.bowler = null; m.setBowler(m.bowlTeam.players[+o.bw].id); G.sim.newBall(m.ballCtx()); G.view.newBall();
    if (!dbg) { G.set.camBat = o.cam; }
    G.view.cam.cut = true;
    let t0 = null, done = false, k = 0, info = '', dead = 0, thrown = false;
    while (k < 2400 && out.length < max) {
      step(1); k++;
      const s = G.sim;
      if (s.phase === 'flight' && s.dTraj && t0 === null) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); t0 = ci.c.t - CK.batting.T_SWING; }
      if (s.phase === 'flight' && t0 !== null && !done && s.t >= t0 && o.type !== 'none') { s.batInput(o.type, o.dir, 0); done = true; }
      if (o.run && s.phase === 'play' && s.touchedBat && s.t - s.hitT > +(o.runAt || 0.25) && !s.runActive && s.runs < +o.run && !s.holder) s.callRun();
      if (s.shot && !info) info = JSON.stringify({ shot: s.shot.res.shot, label: s.shot.res.label, kind: s.shot.res.kind, foot: s.shot.res.foot });
      if (s.phase === 'dead' && ++dead > 50) break;
      if (s.thrown) thrown = true;
      if (k % every) continue;
      if (o.win === 'shot' && !(s.phase === 'flight' && t0 !== null && s.t > t0 - 0.5) && s.phase !== 'play' && s.phase !== 'dead') continue;
      if (o.win === 'play' && s.phase !== 'play' && s.phase !== 'dead') continue;
      if (o.win === 'throw' && !(s.holder || thrown)) continue;
      if (o.win === 'runup' && s.phase !== 'runup' && s.phase !== 'pre') { if (s.phase !== 'flight') break; }
      if (o.from && s.t < +o.from && s.phase !== 'dead') continue;
      grab(tag());
    }
    out.push(['info ' + info + ' ' + JSON.stringify(G.sim.outcome || {}).slice(0, 240), null]);
    return out;
  }, o);
  const dirp = path.join(__dirname, '..', 'shots', 'film_' + name); fs.rmSync(dirp, { recursive: true, force: true }); fs.mkdirSync(dirp, { recursive: true });
  let i = 0; for (const [tag, d] of frames) { if (!d) { console.log(tag); continue; } fs.writeFileSync(path.join(dirp, String(i++).padStart(2, '0') + '_' + tag + '.jpg'), Buffer.from(d.split(',')[1], 'base64')); }
  console.log('frames', i, log.length ? 'PROBLEMS ' + log.join(' | ').slice(0, 300) : 'clean');
  await browser.close();
})();
