// Does he move like a man? Measured in play, against what real ones do (the captures in tools/anim, and how fast a body can stop):
//   waiting     a batsman bent over 20 to 45 degrees from the hips, his weight over his feet and not behind his heels
//   after       he does not freeze when the swing is over: hips and chest are still settling between 0.4 and 0.7 s after contact
//               (whether the bat was on the ball: tools/contact.js)
//   bowler      nobody stops dead from a run: how hard he brakes after letting go
//   catches     hands that give 14 to 25 cm in the first tenth of a second and a half
// node tools/moves.js [balls] [page.html]
const { open } = require('./play.js');
(async () => {
  const N = +(process.argv[2] || 45), file = process.argv[3], { browser, page, log } = await open(320, 240, Object.assign({ crowd: 'off' }, file ? { url: 'file://' + require('path').resolve(file) } : {})); let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; };
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 20261224; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }); await page.click('#m-bat'); await page.waitForTimeout(200);
  const R = await page.evaluate((N) => {
    const G = CK.G, V = G.view.V, V3 = THREE.Vector3, Q = THREE.Quaternion, H = 1 / 60, D = 180 / Math.PI, a = new V3(), b = new V3(), c = new V3(), q = new Q(); G.world.draw = () => {}; const out = { lean: [], over: [], hip: [], chest: [], heel: [], brake: [], give: [] };
    const bone = (r, i, o) => o.setFromMatrixPosition(r.bones[i].matrixWorld), turn = (r, i, o) => { r.ensure(i); return o.copy(r.Rw[i]).multiply(r.proto.R0[i].clone().invert()); };
    const palms = (r) => { r.palmWorld(false, a); r.palmWorld(true, b); return a.add(b).multiplyScalar(0.5); }, click = () => { const p = document.getElementById('panel'); if (!p.classList.contains('hidden')) { const x = [...p.querySelectorAll('button')].find((e) => !e.disabled && e.offsetParent); if (x) x.click(); } };
    let n = 0, guard = 0, was = null, shot = null, run = null, take = null, balls = 0;
    while (balls < N && guard++ < 400000) {
      click(); const s = G.sim; if (!s) { G.step(H); continue; }
      if (s.phase === 'flight' && s.dTraj && s !== null && was !== s.dTraj) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); if (s.t >= ci.c.t - CK.batting.T_SWING + (balls % 7 === 4 || balls % 7 === 2 ? 0.045 : 0)) { was = s.dTraj; balls++; const k = balls % 7; s.batInput(k === 5 || k === 3 ? 'loft' : k === 6 ? 'defend' : 'stroke', ['U', 'UO', 'O', 'L', 'UL', 'U', null][k], 0); } }
      { const on = new Set([s.striker && V.bats[s.bats.indexOf(s.striker)], s.phase === 'play' && s.holder && V.field[s.fielders.indexOf(s.holder)]]); for (const f of s.fielders) if (f.take || f.done) on.add(V.field[s.fielders.indexOf(f)]); for (const r of V.field.concat(V.bats, [V.umpire])) if (r && r.body) r.body.visible = on.has(r); } G.step(H); if (!s.striker) continue;
      const r = V.bats.find((x, i) => s.bats[i] === s.striker), I = r.proto.idx;
      if (s.phase === 'runup' && s.meter.u > 0.3 && s.meter.u < 0.32) { r.g.updateMatrixWorld(true); turn(r, I.chest, q); a.set(0, 1, 0).applyQuaternion(q); out.lean.push(Math.acos(Math.min(1, a.y)) * D);
        // where his weight is, front to back: trunk and head, thighs, shins, against his ankles; his own +z is the way he faces
        r.toBody(bone(r, I.chest, a)); r.toBody(bone(r, I.head, b)); r.toBody(bone(r, I.hips, c)); let m = 0.50 * (a.z * 0.6 + c.z * 0.4) + 0.08 * (b.z + 0.05), foot = 0; for (const A of [I.L, I.R]) { r.toBody(bone(r, A.shin, a)); r.toBody(bone(r, A.foot, b)); r.toBody(bone(r, A.hand, c)); foot += b.z / 2; m += 0.10 * a.z * 0.5 + 0.10 * a.z * 0.5 + 0.06 * b.z + 0.05 * c.z; } out.over.push((m - foot) * 100); }
      const res = s.shot && s.shot.res; if (res && res.n && res.kind !== 'miss' && s.striker.act === 'shot' && s.striker.state !== 'run') {
        const u = s.t - res.tc; r.g.updateMatrixWorld(true); if (!shot || shot.res !== res) shot = { res };
        const get = () => ({ h: r.bones[I.hips].position.clone(), c: turn(r, I.chest, new Q()).clone(), f: r.Pw[I.R.foot].y }); if (u >= 0.40 && !shot.a) shot.a = get(); if (u >= 0.70 && !shot.b && res.type !== 'defend' && res.type !== 'push') { shot.b = get(); out.hip.push(shot.a.h.distanceTo(shot.b.h) * 100); out.chest.push(shot.a.c.angleTo(shot.b.c) * D); if (res.foot === 'front') out.heel.push((shot.b.f - r.proto.P0[I.R.foot].y) * 100); } }
      // the bowler, from letting go until he has stopped or gone after the ball
      const bw = s.fielders[0]; if (s.phase === 'flight' && (!run || run.s !== s.dTraj)) run = { s: s.dTraj, x: bw.x, z: bw.z, v: null, w: [] }; if (run && run.s === s.dTraj && s.t < 2.2 && (s.phase === 'flight' || s.phase === 'play') && !bw.take && !bw.done && s.holder !== bw && G.sim.t > (run.t || 0)) { const dt = s.t - (run.t || s.t - H), v = Math.hypot(bw.x - run.x, bw.z - run.z) / dt; run.t = s.t; run.x = bw.x; run.z = bw.z; run.w.push([s.t, v]); const w = run.w, o = w.find((e) => s.t - e[0] <= 0.2); if (s.t > s.Tfollow && o[1] > 2 && s.t - o[0] > 0.15) out.brake.push((o[1] - v) / (s.t - o[0])); }
      const f = s.fielders.find((f) => f.done && f.done.air && f.act === 'catch' && f.role !== 'keeper' && s.t - f.done.tm < 0.03), rr = f && V.field[s.fielders.indexOf(f)]; if (f && (!take || take.k !== f.done) && f.done.kind !== 'dive') { bone(rr, rr.proto.idx.chest, c); take = { k: f.done, r: rr, d: palms(rr).distanceTo(c), t: s.t }; }
      if (take && !take.off && s.t - take.t >= 0.13) { take.off = true; take.r.g.updateMatrixWorld(true); bone(take.r, take.r.proto.idx.chest, c); out.give.push((take.d - palms(take.r).distanceTo(c)) * 100); }
    }
    return out;
  }, N);
  const mid = (l) => (l.length ? l.slice().sort((x, y) => x - y)[l.length >> 1] : NaN), top = (l, p) => (l.length ? l.slice().sort((x, y) => x - y)[Math.min(l.length - 1, Math.floor(l.length * p))] : NaN), f = (x, n = 1) => x.toFixed(n);
  ok(R.lean.length > 5 && top(R.lean, 0.05) > 20 && top(R.lean, 0.95) < 45, `waiting, ${R.lean.length} times: bent over ${f(mid(R.lean), 0)} degrees (${f(top(R.lean, 0), 0)} to ${f(top(R.lean, 1), 0)})`);
  ok(top(R.over, 0.05) > 0 && top(R.over, 0.95) < 16, `his weight ${f(mid(R.over))} cm in front of his ankles (${f(top(R.over, 0))} to ${f(top(R.over, 1))}): over his feet`);
  ok(R.chest.length > 6 && mid(R.chest) > 4 && mid(R.hip) > 0.8, `${R.chest.length} strokes, from 0.4 to 0.7 s after contact: his chest still turns ${f(mid(R.chest))} degrees and his hips go ${f(mid(R.hip))} cm`);
  ok(R.heel.length > 3 && mid(R.heel) > 5, `off the front foot his back heel is ${f(mid(R.heel))} cm up`);
  ok(R.brake.length > 100 && top(R.brake, 0.99) < 11, `the bowler loses at most ${f(top(R.brake, 0.99))} m/s each second after his action (half the time ${f(mid(R.brake))})`);
  if (R.give.length) ok(mid(R.give) > 13 && mid(R.give) < 26, `${R.give.length} catches: the hands had given ${f(mid(R.give))} cm in 0.13 s`); else console.log('-    no catch on his feet in this lot');
  if (log.length) { console.log('PROBLEMS', log.slice(0, 4).join(' | ').slice(0, 400)); bad++; } else console.log('clean'); await browser.close(); process.exitCode = bad ? 1 : 0;
})().catch((e) => { console.log(e.message.slice(0, 700)); process.exit(1); });
