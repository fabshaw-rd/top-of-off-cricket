// Plays whole matches at high speed with random inputs, with rendering stubbed out, to shake out runtime errors. Then puts a
// batsman through every stroke and a fielder through every change from one captured movement to another, looking for a broken pose.
// node tools/fuzz.js [matches=3]
const { open, shot, state } = require('./play.js');
(async () => {
  const matches = +(process.argv[2] || 3);
  const { browser, page, log } = await open(1100, 640);
  const res = await page.evaluate(async (matches) => {
    const G = CK.G, out = [], rnd = Math.random;
    const realRender = G.world.renderer.render.bind(G.world.renderer);
    G.world.renderer.render = () => {};
    // every posed skeleton must stay finite and sensible: watch for broken rotations and limbs flung far from the body
    let bad = 0, posed = 0, far = 0, firstBad = '';
    if (CK.HumanRig) {
      const orig = CK.HumanRig.prototype.apply;
      CK.HumanRig.prototype.apply = function (p) {
        orig.call(this, p); posed++;
        for (const b of this.bones) { const q = b.quaternion; if (!(q.x * 0 === 0 && q.y * 0 === 0 && q.z * 0 === 0 && q.w * 0 === 0) || !(b.position.x * 0 === 0)) { bad++; if (!firstBad) firstBad = b.name + ' ' + JSON.stringify(p); break; } }
        if (!(this.eL.length() < 3.5 && this.eR.length() < 3.5)) far++;
      };
    }
    // and the same again for what is finally shown, after the captures, the cross-fades, the eyes and the hands have had their say:
    // every bone's turn a real, whole rotation, every joint within reach of the body, the bat too
    const end = { n: 0, bad: 0, first: '', kinds: {}, strokes: {} }, vv = new THREE.Vector3();
    const whole = (r, what) => {
      end.n++; let why = ''; const fin = (x) => x * 0 === 0; r.refresh();
      for (let i = 0; i < r.proto.list.length && !why; i++) { const q = r.bones[i].quaternion, l = Math.hypot(q.x, q.y, q.z, q.w); if (!fin(l) || Math.abs(l - 1) > 0.02) why = r.bones[i].name + ' turn ' + l; else { r.ensure(i); if (!fin(r.Pw[i].x + r.Pw[i].y + r.Pw[i].z) || r.Pw[i].length() > 3.2) why = r.bones[i].name + ' at ' + r.Pw[i].toArray().map((x) => x.toFixed(2)); } }
      if (!why && r.bat && r.bat.visible) { const q = r.bat.quaternion, l = Math.hypot(q.x, q.y, q.z, q.w); if (!fin(l) || Math.abs(l - 1) > 0.02 || !(r.bat.position.length() < 3.5)) why = 'bat'; }
      if (!why && !fin(r.g.rotation.y + r.g.position.x + r.g.position.y + r.g.position.z + r.body.rotation.x + r.body.rotation.z)) why = 'where he stands';
      if (why) { end.bad++; if (!end.first) end.first = what + ': ' + why; }
    };
    const shown = () => {
      const S = G.sim, V = G.view.V; if (!S || !S.fielders || !V.field) return;
      S.fielders.forEach((f, i) => { const r = V.field[i]; if (!r || !r.proto || !r.body.visible) return; const c = r.CL && r.CL.cur, k = (f.take ? 'take ' + f.take.kind : r.clipW > 0 ? 'bowling' : f.act || '-') + ' / ' + (c ? c.name : 'own'); end.kinds[k] = (end.kinds[k] || 0) + 1; whole(r, k); });
      (S.bats || []).forEach((b, i) => { const r = V.bats[i]; if (!r || !r.proto || !r.body.visible) return; if (r.stroke && b.act === 'shot') end.strokes[r.stroke.name] = 1; whole(r, 'bat ' + b.act + (r.stroke ? ' ' + r.stroke.name : '')); });
    };
    const $ = (id) => document.getElementById(id);
    const dirs = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL', null];
    // demo first
    for (let i = 0; i < 9000; i++) G.step(1 / 30);
    out.push('demo ok: ' + G.match.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')').join(' | '));
    for (let k = 0; k < matches; k++) {
      $('m-overs').querySelectorAll('button')[k % 3].click();
      $('m-diff').querySelectorAll('button')[k % 3].click();
      $('m-pitch').querySelectorAll('button')[(k + 1) % 3].click();
      if (k % 2) $('m-autorun').click();
      $(k % 2 ? 'm-bowl' : 'm-bat').click();
      let guard = 0, shotAt = -1, pressAt = 0;
      while (guard++ < 200000) {
        const s = G.sim, m = G.match;
        const ptxt = $('panel').classList.contains('hidden') ? '' : $('panel-in').textContent;
        if (ptxt) {
          if (/stops play/.test(ptxt)) { out.push('rain in match ' + k); $('panel-in').querySelector('[data-p="go"]').click(); }
          else if (/Who bowls/.test(ptxt)) { const bs = [...$('panel-in').querySelectorAll('button[data-id]')].filter((b) => !b.disabled); bs[Math.floor(rnd() * bs.length)].click(); }
          else if (/Innings/.test(ptxt)) $('panel-in').querySelector('[data-p="go"]').click();
          else if (/won|lost|tied/i.test(ptxt)) { out.push('match ' + k + ': ' + m.result.text + ' :: ' + m.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')').join(' | ')); $('panel-in').querySelector('[data-p="again"]').click(); break; }
          else if (/Paused/.test(ptxt)) $('panel-in').querySelector('[data-p="resume"]').click();
          else if (/How to/.test(ptxt)) $('panel-in').querySelector('[data-p="back"]').click();
          continue;
        }
        if (m.userBats) {
          if (s.phase === 'flight' && !s.shotUsed) {
            if (shotAt < 0) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); shotAt = rnd() < 0.12 ? 99 : ci.c.t - 0.15 + (rnd() - 0.5) * 0.16; }
            if (s.t >= shotAt) { const d = dirs[Math.floor(rnd() * dirs.length)]; const a = ['main', 'loft', 'defend'][Math.floor(rnd() * 3)]; s.batInput(a === 'main' ? 'stroke' : a === 'loft' ? 'loft' : d ? 'push' : 'defend', d, 0); }
          } else if (s.phase === 'play') { if (rnd() < 0.02) G.act('main'); if (rnd() < 0.003) G.act('defend'); }
          else if (s.phase === 'pre') { shotAt = -1; if (rnd() < 0.2) s.moveStance(rnd() < 0.5 ? -1 : 1, 0.03); }
        } else if (m.userBowls) {
          if (s.phase === 'pre') {
            if (rnd() < 0.3) s.aimMove(rnd() - 0.5, rnd() - 0.5, 0.2);
            if (rnd() < 0.1) G.act('n' + (1 + Math.floor(rnd() * 5)));
            if (rnd() < 0.05) G.act('field');
            if (rnd() < 0.1) { G.act('main'); pressAt = 0.86 + rnd() * 0.24; }
          } else if (s.phase === 'runup' && s.meter.u >= pressAt) G.act('main');
        }
        if (rnd() < 0.0004) G.act('pause');
        if (rnd() < 0.0004) G.act('camera');
        G.step(1 / 30); shown();
      }
      if (guard >= 200000) { out.push('match ' + k + ' did not finish: ' + G.sim.phase + ' ' + JSON.stringify({ paused: G.paused, ask: !!G.ask, replay: !!G.replay, show: !!G.show, state: G.state, panel: $('panel').classList.contains('hidden') ? '' : $('panel-in').textContent.slice(0, 80) }) + JSON.stringify(G.match.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')'))); break; }
      // back at the menu
      for (let i = 0; i < 200; i++) G.step(1 / 30);
    }
    out.push('what was shown in the matches: ' + end.n + ' poses, broken ' + end.bad + '; ' + Object.keys(end.strokes).length + ' strokes, ' + Object.keys(end.kinds).length + ' fielding actions and captures' + (end.first ? ' first: ' + end.first : ''));
    // then everything a man can be asked for, one thing at a time: every stroke, for balls all over the pitch, by every kind of
    // batsman, hurried and unhurried, at 30, 60 and 120 pictures a second ...
    const PH = CK.physics, F = CK.F, P = CK.Poses, S = CK.Strokes, C = CK.Clips, rng = Object.assign(() => 0.5, { gauss: () => 0, chance: () => false }), r = G.view.V.bats[0], env = G.sim.env || (G.sim.env = {}), plans = {}, n0 = end.n, b0 = end.bad; r.body.visible = r.g.visible = true;
    for (const L of [2.6, 4.4, 6, 7.6, 9.4, 12]) for (const x of [-0.18, 0.05, 0.3, 0.6]) for (const spd of [24, 38]) { const b = PH.newBall(); b.wx = -60; const p0 = { x: 0.55, y: 2.03, z: -8.85 }, v = PH.solveLaunch(p0, x, F.STUMP_Z - L, spd, b, env); if (!v) continue; Object.assign(b, p0, { vx: v.vx, vy: v.vy, vz: v.vz }); const tr = PH.simulate(b, env, { maxT: 3, every: 1, stopZ: 14 }), ci = CK.batting.contactInfo(tr, 0); if (!ci) continue;
      for (const dir of ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL', null]) for (const type of dir ? ['stroke', 'loft', 'push', 'sweep'] : ['defend']) for (const foot of [null, 'front', 'back']) for (const late of [0, 0.06]) { let res; try { res = CK.batting.planShot(tr, { t0: ci.c.t - 0.15 + late, dir, type, foot }, { skill: 0.9, power: 1, xs: 0 }, { W: 0.078, field: null }, rng); } catch (e) { continue; } if (res && res.n) { const k = S.nameOf(res); (plans[k] || (plans[k] = [])).push(res); } } }
    let sw = 0; const techs = Object.keys(CK.batsmen.T), at = new THREE.Vector3();
    for (const k in plans) for (let i = 0; i < 24; i++) { const list = plans[k], res = list[Math.floor(i * list.length / 24) % list.length], fps = [30, 60, 120][i % 3]; P.tech = CK.batsmen.T[techs[(i + sw) % techs.length]]; P.trig = 1; r.g.scale.x = 1; r.yawV = Math.PI / 2; r.place(-0.24, 9, r.yawV); r.fresh = true; r.hold = null; r.want = null; r.mode = undefined; r.CL = null; r.capture = null; const K = S.build(res, -0.24, 9, r.yawV, false, r.body.scale), sh = { foot: res.foot, Px: res.P.x, Py: res.P.y, Pz: res.P.z }; sw++;
      for (let u = -0.7; u < 0.75; u += 1 / fps) { r.sure = u > -K.D; if (u < -K.D) { P.batReady(r.tgt, sh, Math.min(1, (u + 0.7) / 0.5), -0.24, 9, r.yawV, u + 5, Math.min(1, (u + 0.7) / 0.5), Math.max(0, (u + 0.18) / 0.18)); r.step(1 / fps, 24); } else { S.pose(r.tgt, K, u, 1); r.atBall = Math.abs(u) < 0.03 ? 1 : 0; r.step(1 / fps, { key: K, T: Math.min(0.1, K.D * 0.6) }); } C.layer(r, 1 / fps, null); C.finish(r, 1 / fps); at.set(9 - u * 30, 1, 0.3); r.gaze(at, 1, 1 / fps, 16); whole(r, k + ' ' + fps); } }
    out.push('every stroke: ' + Object.keys(plans).length + ' kinds, ' + sw + ' swings, ' + (end.n - n0) + ' poses, broken ' + (end.bad - b0) + (end.bad > b0 ? ' first: ' + end.first : ''));
    // ... and every captured movement into every other, cut into wherever it happens to be
    const f = G.view.V.field[4], names = Object.keys(C.list).filter((n) => !/Bowler$|^bat_/.test(n)), n1 = end.n, b1 = end.bad; f.body.visible = f.g.visible = true; f.fresh = true; f.CL = null; f.clipW = 0; f.fix = null; f.want = null; let pairs = 0;
    for (const a of names) for (const b of names) { if (a === b) continue; pairs++; const fps = [30, 60, 120][pairs % 3], go = (n, k, t0) => { for (let i = 0; i < k; i++) { P.idle(f.tgt, i / fps, 0.4); f.want = { name: n, rate: 1, t0 }; f.mode = n; f.step(1 / fps, 12); C.layer(f, 1 / fps, f.want); C.finish(f, 1 / fps); if (i % 7 === 3) f.palmsTo(0.1, 1.2, 0.5, 0.6); whole(f, a + ' > ' + b); } }; go(a, 5, rnd() * C.list[a].dur * 0.8); go(b, 7, rnd() * C.list[b].dur * 0.8); }
    out.push('every capture into every other: ' + names.length + ' captures, ' + pairs + ' changes, ' + (end.n - n1) + ' poses, broken ' + (end.bad - b1) + (end.bad > b1 ? ' first: ' + end.first : ''));
    G.world.renderer.render = realRender;
    out.push('errors caught by the frame loop: ' + G.errors);
    out.push('skeleton poses checked: ' + posed + ', broken: ' + bad + ', hands out of range: ' + far + (firstBad ? ' first: ' + firstBad.slice(0, 300) : ''));
    return out;
  }, matches);
  console.log(res.join('\n'));
  await page.waitForTimeout(500); await shot(page, 'after_fuzz');
  await browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console');
})();
