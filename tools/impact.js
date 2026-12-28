// Bat on ball as a player gets it (src/ui/loop.js, src/view/view.js): the game stops for 35 ms when one is middled, whatever the frame
// rate, with the ball on the bat, while the camera and the stands carry on; the picture shakes for a quarter of a second for a six and
// less for a four, by no more than 3 pixels; the sound comes in the frame of the contact. And what must not notice any of it: the
// ball's path, the camera's aim, the replay, slow motion, the pause. Usage: node tools/impact.js [frame rates, 0 for none]
const { open } = require('./play.js');
let bad = 0; const ck = (t, v, x) => { console.log((v ? 'ok   ' : 'BAD  ') + t + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); if (!v) bad++; };
// bats by itself at `hz` frames a second until it has seen enough, and writes down every frame round every contact
const watch = async ({ hz, balls, slow, tv, late, seed }) => {
  window.requestAnimationFrame = () => 0; const G = CK.G, V = G.view.V, c = G.world.camera, dt = 1 / hz; G.world.draw = () => {}; Object.assign(G.set, { tv: tv || 'off', slow: true }); let r = seed || 5; const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) / 16777216; };
  if (!G.match || G.state !== 'match') { G.set.difficulty = 'easy'; G.set.overs = 20; document.getElementById('m-bat').click(); await new Promise((k) => setTimeout(k, 300)); }
  const rows = [], hits = []; let fr = 0, sound = null, seen = null, rolls = 0, now = null; const play = CK.Sound.play; CK.Sound.play = (n, a) => { if (n === 'bat') sound = { fr, a }; };
  const wrap = (o, k, f) => { const was = o[k]; o[k] = function () { f.apply(null, arguments); return was.apply(o, arguments); }; return () => { o[k] = was; }; };
  const undo = [wrap(G.view, 'update', (s, d, x) => { now.real = x.real; now.held = x.held || 0; now.d = d; now.replay = !!x.replay; }), wrap(G.view, 'onEvent', (e) => { if (e.type === 'bat' && e.kind !== 'miss' && !G.replay) seen = e; }), wrap(G.world.crowd, 'update', (d) => { now.crowd = d; })];
  const q0 = c.quaternion.clone(), bones = (g) => { let s = 0; for (const b of g.bones) s += b.quaternion.x * 3 + b.quaternion.y * 5 + b.quaternion.z * 7 + b.position.y; return s; };
  const frame = () => { fr++; now = { fr, t: G.sim.t }; G.step(dt); const s = G.sim, b = s.ball, me = V.bats[s.bats.indexOf(s.striker)], cam = G.view.cam, H = G.world.renderer.domElement.clientHeight;
    now.t1 = s.t; now.phase = s.phase; now.ball = [b.x, b.y, b.z]; now.bones = me && me.bones ? bones(me) + me.g.position.x + me.g.position.z : 0; now.pos = cam.pos.toArray(); now.tgt = cam.tgt.toArray(); now.trauma = V.shakeTrauma;
    // how far the picture is from where the camera was aimed, in pixels of the screen
    q0.copy(c.quaternion); c.lookAt((cam.tgt.x + (cam.sx || 0)) * (V.flip ? -1 : 1) * V.mir, cam.tgt.y + (cam.sy || 0), cam.tgt.z * (V.flip ? -1 : 1)); now.px = 2 * Math.acos(Math.min(1, Math.abs(q0.dot(c.quaternion)))) / (c.fov * Math.PI / 180) * H; c.quaternion.copy(q0);
    rows.push(now); };
  const enough = () => hits.filter((h) => !h.isEdge && h.quality >= 0.85 && h.exitSpeed >= 30).length > 5;        // (hard ones, to go by)
  for (let n = 0; n < balls || balls > 9 && n < 2.5 * balls && !enough(); n++) {
    let g = 0; while (G.sim.phase !== 'flight' && g++ < 4000) { const p = document.querySelector('#panel:not(.hidden) [data-p="go"], #panel:not(.hidden) [data-p="done"], #panel:not(.hidden) [data-p="resume"]'); if (p) p.click(); else if (document.querySelector('#panel:not(.hidden)')) return { rows: [], hits, over: true }; frame(); }
    const s = G.sim, ci = CK.batting.contactInfo(s.dTraj, s.xs), at = ci.c.t - CK.batting.T_SWING + (rnd() < 0.75 ? (rnd() - 0.5) * 0.02 : (rnd() - 0.5) * 0.2); rows.length = 0; sound = seen = null; let sent = false;
    while (s.phase === 'flight' && g++ < 9000) { if (!sent && s.t + dt >= at) { while (s.t < at - 1e-6 && s.phase === 'flight') { s.step(); s.events.length = 0; } s.batInput(rnd() < 0.75 ? 'loft' : 'stroke', ['U', 'UO', 'O', 'L', 'UL'][Math.floor(rnd() * 5)], 0); sent = true; } frame(); }
    if (seen) { const e = seen, at = rows.length - 1; for (let i = 0; i < hz * 0.5 && s.phase !== 'pre'; i++) frame(); hits.push({ kind: e.kind, quality: e.quality, exitSpeed: e.exitSpeed, isEdge: e.isEdge, six: e.isProjectedSix, four: e.isProjectedFour, sound: sound && [sound.fr - rows[at].fr, sound.a && sound.a.quality === e.quality], rows: rows.slice(at - 2, at + Math.ceil(hz * 0.5)) }); }
  }
  undo.forEach((f) => f()); CK.Sound.play = play; return { hits };
};
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]), mm = (l) => [Math.min(...l), Math.max(...l)].map((x) => +x.toFixed(2)).join(' to ');
// how long the game's clock stood still from the contact on: the time that went by on the wall, less what the game got of it
const stood = (h) => h.rows.slice(2, 14).reduce((a, r) => a + r.held / (r.d / r.real), 0) * 1000;
(async () => {
  for (const hz of process.argv[2] ? process.argv[2].split(',').filter(Number).map(Number) : [60, 144, 24]) {
    const { browser, page, log } = await open(1280, 720, { raw: true }), n = hz + ' Hz: ', { hits } = await page.evaluate(watch, { hz, balls: hz > 100 ? 45 : 60 }), dt = 1000 / hz;
    const hard = hits.filter((h) => !h.isEdge && h.quality >= 0.85 && h.exitSpeed >= 30), rest = hits.filter((h) => !hard.includes(h)), six = hits.filter((h) => h.six), four = hits.filter((h) => h.four && h.quality > 0.75), quiet = hits.filter((h) => !h.six && !(h.four && h.quality > 0.75));
    ck(n + `${hits.length} contacts, ${hard.length} hard out of the middle, ${six.length} sixes, ${four.length} middled fours`, hard.length > 5 && six.length > 5 && rest.length > 5);
    ck(n + 'the game stands still for 35 ms', hard.every((h) => Math.abs(stood(h) - Math.max(35, h.rows[2].held * 1000)) < 0.01), mm(hard.map(stood)) + ' ms'); ck(n + 'and for no other ball', rest.every((h) => stood(h) === 0));
    const still = (h) => { let k = 2; while (k + 1 < h.rows.length && h.rows[k + 1].t1 === h.rows[2].t1) k++; return h.rows.slice(2, k + 1); }, F = hard.map(still);
    ck(n + 'the ball stays on the bat and the batsman in his stroke', F.every((f) => f.every((r) => dist(r.ball, f[0].ball) === 0 && (r.held < r.d - 1e-9 || Math.abs(r.bones - f[0].bones) < 1e-9))), mm(F.map((f) => f.length)) + ' pictures the same'); if (hz > 30) ck(n + 'long enough to be seen', F.every((f) => f.length * dt >= 33));
    ck(n + 'the camera and the stands carry on', F.every((f) => f.slice(1).every((r, i) => dist(r.pos, f[i].pos) + dist(r.tgt, f[i].tgt) > 1e-7 && r.crowd > 0)));
    ck(n + 'no jump when it lets go', hard.every((h) => h.rows.slice(3).every((r) => r.t1 - r.t <= r.real * 1.001 + 1 / 240)), 'most the ball moves on in a frame: ' + Math.max(...hard.flatMap((h) => h.rows.slice(3).map((r) => (r.t1 - r.t) * 1000))).toFixed(1) + ' ms');
    ck(n + 'the sound is in the frame of the contact and knows how it was hit', hits.every((h) => h.sound && h.sound[0] === 0 && h.sound[1]));
    const most = (h) => Math.max(...h.rows.map((r) => r.px)), len = (h) => h.rows.slice(2).filter((r) => r.px > 0.02).length * dt;
    ck(n + 'a six shakes the picture by up to 3 pixels', six.every((h) => most(h) > 1.2 && most(h) <= 3.01), mm(six.map(most)) + ' px'); if (four.length) ck(n + 'a middled four by half of that', four.every((h) => most(h) > 0.4 && most(h) <= 1.41), mm(four.map(most)) + ' px');
    ck(n + 'over in a quarter of a second', six.every((h) => len(h) <= 250 + dt && len(h) > 250 - 3 * dt - 20), mm(six.map(len)) + ' ms'); ck(n + 'nothing else shakes it', quiet.every((h) => most(h) < 0.02)); ck(n + 'no errors', !log.filter((l) => !/AudioContext/.test(l)).length, log.slice(0, 2)); await browser.close();
  }
  // somebody who has asked his computer for less movement; the same balls: the camera's own path has to be the same to the last digit, with the shake or without
  { const run = async (reduce) => { const { browser, page } = await open(1280, 720, { raw: true }); if (reduce) await page.emulateMedia({ reducedMotion: 'reduce' }); const o = await page.evaluate(async ([src]) => { let s = 7; Math.random = () => { s = (Math.imul(s, 1103515245) + 12345) >>> 0; return (s >>> 8) / 16777216; }; Date.now = () => 1.7e12; CK.G.world.reseed && CK.G.world.reseed(1); return (0, eval)('(' + src + ')')({ hz: 60, balls: 30 }); }, [watch.toString()]); await browser.close(); return o.hits; };
    const a = await run(false), b = await run(true); ck('asked for less movement: no shake at all', b.some((h) => h.six) && b.every((h) => h.rows.every((r) => r.px < 0.02))); ck('the camera follows the ball exactly as without it', a.length === b.length && a.every((h, i) => h.rows.every((r, k) => dist(r.pos, b[i].rows[k].pos) + dist(r.tgt, b[i].rows[k].tgt) < 1e-9)), `${a.length} balls, ${a.filter((h) => h.six).length} sixes`); }
  // a replay of a ball that had the stop in it, the pause, slow motion
  { const { browser, page, log } = await open(1280, 720, { raw: true }); const o = await page.evaluate(async ([src]) => { const watch = (0, eval)('(' + src + ')'), G = CK.G, V = G.view.V, out = {}, find = async () => { for (let i = 0; i < 60; i++) { const r = await watch({ hz: 60, balls: 1, seed: 11 + i * 7, tv: 'full' }); const h = r.hits.find((x) => x.six && x.quality >= 0.85 && x.exitSpeed >= 30); if (h) return h; } };
      if (!await find()) return null; const S = G.rec.snaps, k = G.rec.events.find((e) => e.e.type === 'bat').T, near = S.filter((x) => x.T > k - 0.04 && x.T < k + 0.4), gaps = S.slice(1).map((x, i) => x.T - S[i].T);
      out.rec = { least: Math.min(...gaps), most: Math.max(...gaps), off: Math.max(...near.slice(1).map((x, i) => Math.abs(x.T - near[i].T - (x.t - near[i].t)))) * 240 };
      // the replays the director shows of it: time goes on in every frame, past the contact too
      let g = 0, held = 0, shaken = 0, at = null, past = 0; const u = G.view.update; G.view.update = (a, d, x) => { if (G.replay) held += x.held || 0; u(a, d, x); if (G.replay && V.shakeTrauma > 0) shaken++; }; out.replay = { frames: 0, stuck: 0 };
      while (g++ < 2400 && G.sim.phase !== 'pre') { const R = G.replay, t = R && R.t; G.step(1 / 60); if (R && G.replay === R && !R.frozen) { out.replay.frames++; if (!(R.t > t)) out.replay.stuck++; if (t <= k && R.t > k) past++; } } G.view.update = u; Object.assign(out.replay, { held, shaken, past });
      return out; }, [watch.toString()]);
    ck('the recording has no hole and no pause in it', o && o.rec.least > 0 && o.rec.most < 0.03 && o.rec.off < 1.01, o && o.rec); ck('its replays run through the contact without stopping or shaking', o && o.replay.frames > 60 && o.replay.past > 0 && !o.replay.stuck && !o.replay.held && !o.replay.shaken, o && o.replay);
    // paused with the ball on the bat for a second, and let go again; or sent off to the menu
    const p = await page.evaluate(async () => { const G = CK.G, B = CK.batting; let n = 0, g = 0; G.set.tv = 'off'; const u = G.view.update; let h = 0, got = null; G.view.update = (a, d, x) => { h = x.held || 0; u(a, d, x); };
      const go = () => { while (n++ < 60) { while (G.sim.phase !== 'flight' && g++ < 1e5) { const q = document.querySelector('#panel:not(.hidden) [data-p="go"], #panel:not(.hidden) [data-p="done"]'); if (q) q.click(); if (G.replay || G.show) G.act('main'); G.step(1 / 60); } const s = G.sim, at = B.contactInfo(s.dTraj, s.xs).c.t - B.T_SWING; let sent = false; while (s.phase === 'flight') { if (!sent && s.t >= at - 0.002) { s.batInput('loft', 'U', 0); sent = true; } G.step(1 / 240); if (h) return true; } } return false; };
      if (!go()) return null; const t = G.sim.t; let left = 0.035 - h; G.act('pause'); for (let i = 0; i < 60; i++) G.step(1 / 60); const same = G.sim.t === t && G.paused; document.querySelector('#panel-in [data-p="resume"]').click(); let w = 0; while (G.sim.t === t && w < 100) { G.step(1 / 240); w++; } G.view.update = u; return { same, after: +((w - 1) / 240 * 1000).toFixed(1), left: +(left * 1000).toFixed(1) }; });
    ck('paused in the middle of it: the rest comes afterwards, and no more', p && p.same && Math.abs(p.after - p.left) < 5, p);
    const d = await page.evaluate(async ([src]) => { const watch = (0, eval)('(' + src + ')'), G = CK.G, out = []; G.goTo('chal'); document.getElementById('c-debut').click(); document.getElementById('debut').click(); for (let i = 0; i < 17; i++) { const r = await watch({ hz: 60, balls: 1, seed: 3 + i, tv: 'off' }); if (r.over) break; for (const h of r.hits) if (h.rows[2].held > 0 || h.quality >= 0.85 && h.exitSpeed >= 30) out.push({ rate: h.rows[2].d / h.rows[2].real, rows: h.rows.slice(0, 16) }); } return { out, debut: !!G.debut }; }, [watch.toString()]);
    ck('in the slow motion of the debut it is still 35 ms by the clock on the wall', d.out.length > 0 && d.out.some((h) => h.rate < 0.99) && d.out.every((h) => Math.abs(stood(h) - 35) < 0.6), d.out.map((h) => 'time at ' + h.rate.toFixed(2) + ': ' + stood(h).toFixed(1) + ' ms').join(', '));
    ck('no errors', !log.filter((l) => !/AudioContext/.test(l)).length, log.slice(0, 2)); await browser.close(); }
  console.log(bad ? bad + ' BAD' : 'all ok'); process.exit(bad ? 1 : 0);
})();
