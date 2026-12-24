// Hands and wrists as they are finally shown, on everybody, whatever posed them: the game's own arms, a captured clip, or two hands brought
// to a ball. First in a match, both ways round and with all the coverage on, every man in every frame, measured from his bones: is any wrist
// past what a wrist can do, does any hand turn over all at once, are the fingers doing what they should? Then the umpire, an appeal and the
// celebrations one by one, with pictures if a folder is given.
//   node tools/hands.js [folder for the pictures] [scene,scene]      PAGE=file.html: another build
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
let bad = 0; const ck = (t, v, x) => { console.log((v ? 'ok   ' : 'BAD  ') + t + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); if (!v) bad++; };
// (a hand counts as on the bat until a fifth of a second after it has let go: it has further to come back than it may go in a frame)
// ---- inside the page
const helpers = () => {
  const G = CK.G, V = G.view.V, W = G.world, V3 = W.camera.position.constructor, real = W.draw, R = 180 / Math.PI; let last = null; W.draw = (c, o) => { last = [c, o]; };
  const turn = (q, u) => { let a = 2 * Math.atan2(q.x * u.x + q.y * u.y + q.z * u.z, q.w); if (a > Math.PI) a -= 2 * Math.PI; else if (a < -Math.PI) a += 2 * Math.PI; return a; }, Q = () => W.camera.quaternion.clone();
  const q1 = Q(), q2 = Q(), q3 = Q(), v1 = new V3();
  const S = window.S = { V, G,
    // one hand, from the bones: how it lies on the forearm as that is, in degrees; how far the forearm itself is turned; and how far each finger is bent
    hand(r, s) {
      const P = r.proto, A = s ? P.idx.R : P.idx.L; r.refresh(); r.ensure(A.hand);
      q1.copy(r.Rw[A.farm]).multiply(q3.copy(P.R0[A.farm]).invert()).invert(); q2.copy(r.Rw[A.hand]).multiply(q3.copy(P.R0[A.hand]).invert()); const palm = v1.copy(A.pn0).applyQuaternion(q2).toArray(); q1.multiply(q2);
      const u = v1.subVectors(P.P0[A.hand], P.P0[A.farm]).normalize().clone(), a = A.a0.clone().addScaledVector(u, -A.a0.dot(u)).normalize(), n = new V3().crossVectors(u, a).multiplyScalar(s ? -1 : 1), d = u.clone().applyQuaternion(q1), f = q3.copy(A.rF).multiply(r.bones[A.farm].quaternion);
      return { flex: Math.atan2(d.dot(n), d.dot(u)) * R, dev: Math.asin(Math.max(-1, Math.min(1, d.dot(a)))) * R, roll: turn(q1, u) * R, fore: turn(f, A.axF) * R, palm, bat: r.onBat[s], turn: r.Rw[A.hand].clone(), arm: v1.copy(A.uF).applyQuaternion(q3.copy(r.Rw[A.farm]).multiply(P.R0[A.farm].clone().invert())).clone(),
        curl: A.fingers.map((c) => c.map((b) => 2 * Math.acos(Math.min(1, Math.abs(q3.copy(P.localQ[b]).invert().multiply(r.bones[b].quaternion).w))) * R)) };
    },
    step(sec) { for (let i = 0; i < Math.round(sec * 60); i++) { for (const r of V.field.concat(V.bats, [V.umpire])) if (r.body) r.body.visible = true; G.view.update(G.sim, 1 / 60, { mode: 'match', userBats: true, cam: 'tv', real: 1 / 60, held: 0 }); } },
    // one man close to. at, to: metres in his own terms, x to his left and z ahead of him
    shoot(r, at, to, fov) {
      const c = Math.cos(r.g.rotation.y), s = Math.sin(r.g.rotation.y), P = r.g.parent, w = (v) => P.localToWorld(new V3(r.g.position.x + v[0] * c + v[2] * s, r.g.position.y + v[1], r.g.position.z - v[0] * s + v[2] * c)), a = w(at), b = w(to), cam = last[0], all = V.field.concat(V.bats, [V.umpire]);
      cam.position.copy(a); cam.up.set(0, 1, 0); cam.lookAt(b); cam.fov = fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); W.focusShadow(b.x, b.z, 5); for (const q of all) q.g.visible = q === r; r.body.visible = true; r.setDetail(0); W.scene.updateMatrixWorld(true);
      for (let i = 0; i < 3; i++) real.call(W, cam, {}); const cv = document.createElement('canvas'), gl = W.renderer.domElement; cv.width = gl.width; cv.height = gl.height; cv.getContext('2d').drawImage(gl, 0, 0); for (const q of all) q.g.visible = true; return cv.toDataURL('image/jpeg', 0.93);
    },
    calm() { const s = G.sim; s.phase = 'pre'; s.wicket = null; s.holder = null; V.sig = null; V.sigT = 0; V.appealT = 0; s.fielders.forEach((f, i) => { f.act = i ? 'idle' : 'mark'; f.hero = 0; }); for (const r of V.field.concat(V.umpire)) r.fresh = true; S.step(0.6); },
    man(k) { const F = G.sim.fielders, i = { slip: F.findIndex((f, j) => /slip|gully|short|silly/i.test(f.pos || '') || j === 1), keeper: 1, bowler: 0, other: 5 }[k]; S.f = i === undefined ? null : F[i < 0 ? 3 : i]; return S.r = k === 'umpire' ? V.umpire : V.field[i < 0 ? 3 : i]; },
    out() { const s = G.sim; S.calm(); s.phase = 'dead'; s.tDead = 2; s.wicket = { how: 'bowled', id: 'x' }; },
  };
};
// ---- who, how he gets there, and the pictures: { name: [from, to, lens] }
const SCENES = {
  umpire_idle: ['umpire', () => { S.calm(); S.step(1.5); }, { behind: [[0.35, 1.3, -1.55], [0, 1.04, 0], 26], side: [[-1.4, 1.25, -0.6], [0, 1.04, -0.05], 26] }],
  umpire_out: ['umpire', () => { S.calm(); S.G.view.signal('out'); S.step(1.9); }, { front: [[-0.5, 1.75, 2.1], [-0.1, 1.76, 0], 36], hand: [[-0.75, 2.1, 1.1], [-0.24, 2.08, 0.1], 24] }],
  umpire_six: ['umpire', () => { S.calm(); S.G.view.signal('six'); S.step(1.4); }, { front: [[0.3, 1.7, 2.6], [0, 1.65, 0], 36] }],
  umpire_four: ['umpire', () => { S.calm(); S.G.view.signal('four'); S.step(1.1); }, { front: [[0.3, 1.5, 2.2], [0, 1.3, 0], 34] }],
  appeal: ['slip', () => { S.calm(); S.G.sim.phase = 'play'; S.V.appealT = 1.7; S.step(0.7); }, { front: [[0.4, 1.8, 2.3], [0, 1.75, 0], 34], behind: [[0.6, 2.0, -1.9], [0, 1.85, 0], 32], hand: [[0.75, 2.1, 1.1], [0.28, 2.0, 0.1], 24] }],
  victory: ['other', () => { S.out(); S.f.act = 'cele'; S.f.hero = 1; S.r.seed = 0.1; S.step(1.35); }, { front: [[0.4, 1.6, 2.7], [0, 1.45, 0], 38] }],
  cheer: ['other', () => { S.out(); S.f.act = 'cele'; S.f.hero = 1; S.r.seed = 0.3; S.step(1.35); }, { front: [[0.4, 1.6, 2.7], [0, 1.45, 0], 38] }],
  clap: ['other', () => { S.out(); S.r.seed = 1.5 / 7; S.step(1.35); }, { front: [[0.4, 1.5, 2.2], [0, 1.3, 0], 32] }],
  keeper: ['keeper', () => { S.calm(); S.G.sim.phase = 'flight'; S.step(0.8); }, { front: [[0.4, 0.9, 1.9], [0, 0.6, 0.1], 34] }],
  bowler: ['bowler', () => { S.calm(); }, { front: [[0.7, 1.4, 1.7], [0.05, 1.15, 0.1], 30] }],
};
(async () => {
  const out = process.argv[2], only = process.argv[3] ? process.argv[3].split(',') : null; if (out) fs.mkdirSync(out, { recursive: true });
  const init = () => { let s = 4242; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const { browser, page, log } = await open(640, 640, Object.assign({ crowd: 'off', init }, process.env.PAGE ? { url: 'file://' + path.resolve(process.env.PAGE) } : {}));
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; Object.assign(CK.G.set, { tv: 'full', autoRun: true, difficulty: 'easy', overs: 5 }); document.getElementById('m-bat').click(); }); await page.waitForTimeout(400); await page.evaluate(helpers);
  if (!only) {
    const r = await page.evaluate(() => {
      const G = CK.G, V = S.V, D = { n: 0, over: {}, most: { flex: [0, ''], dev: [0, ''], roll: [0, ''], fore: [0, ''] }, bat: { flex: [0, ''], dev: [0, ''], roll: [0, ''] }, jumps: {}, worst: [0, ''], flat: {}, snap: [0, ''], snaps: {}, kinds: {}, notes: [], grip: {} }, was = new Map(); let r = 11, d = null, at = 0, dir = 'U', type = 'stroke'; const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) / 16777216; };
      const pick = () => { const b = [...document.querySelectorAll('#panel-in button[data-id]')].find((x) => !x.disabled); if (b) b.click(); }, top = (o, k, v, w) => { if (Math.abs(v) > Math.abs(o[k][0])) o[k] = [+v.toFixed(1), w]; };
      const see = () => {
        const s = G.sim, now = V.time, men = V.field.map((x, i) => [x, s.fielders[i], 'f']).concat(V.bats.map((x, i) => [x, s.bats[i], 'b']), [[V.umpire, null, 'u']]);
        for (const [rig, f, kind] of men) {
          if (rig && rig.proto && !rig.wrists) rig.wrists = [{}, {}]; if (!rig || !rig.proto || !rig.g.visible) { was.delete(rig); continue; } if (!rig.body.visible) { rig.body.visible = true; was.delete(rig); continue; } if (rig.cut) was.delete(rig);
          const c = rig.CL && rig.CL.cur, what = kind === 'u' ? 'umpire ' + (V.sig || 'idle') : (kind === 'b' ? 'bat ' : (f.role === 'keeper' ? 'keeper ' : f.role === 'bowler' ? 'bowler ' : 'field ')) + (V.appealT > 0 && kind === 'f' ? 'appeal' : f.act) + ' / ' + (c && c.w > 0.5 ? c.name : rig.clipW > 0 ? 'bowling' : rig.CL && rig.CL.prev && rig.CL.prev.w > 0.5 ? rig.CL.prev.name : 'own'); D.kinds[what] = 1;
          for (let k = 0; k < 2; k++) {
            const h = S.hand(rig, k), was_ = was.get(rig) || {}; if (h.bat > 0.02) was_['b' + k] = now; const held = now - (was_['b' + k] || -9) < 0.2, o = held ? D.bat : D.most; D.n++; top(o, 'flex', h.flex, what); top(o, 'dev', h.dev, what); top(o, 'roll', h.roll, what); if (!held) top(o, 'fore', h.fore, what);
            if (!held && (Math.abs(h.flex) > 65.5 || Math.abs(h.dev) > 25.5 || Math.abs(h.roll) > 20.5)) D.over[what] = (D.over[what] || 0) + 1;
            // straight fingers, all four of them: a paddle
            if (h.bat > 0.98) { const b = D.grip[what.split(' /')[0]] || (D.grip[what.split(' /')[0]] = []); b.push([h.flex, h.dev, h.roll, h.fore].map((x) => Math.round(Math.abs(x)))); }
            if (!held && / own$/.test(what) && h.curl.slice(1).every((q) => q[0] + q[1] + q[2] < 40)) D.flat[what] = (D.flat[what] || 0) + 1;                       // (in the game's own poses: a captured hand is as open as it was)
            // opened or shut at once: the three joints of a finger together, seen from near enough for his fingers to be worked out
            const sum = h.curl.map((q) => q[0] + q[1] + q[2]), pc = was_['c' + k], near = (rig.lod || 0) < 2; if (pc && near && was_['n' + k] && now - was_.t < 0.02) { const x = Math.max(...sum.map((v, i) => Math.abs(v - pc[i]))); if (x > D.snap[0]) D.snap = [Math.round(x), what]; if (x > 50) D.snaps[what] = (D.snaps[what] || 0) + 1; } was_['c' + k] = sum; was_['n' + k] = near;
            // turned over at once, by more than the arm swung (but for a man bowling: his hand does turn 40 degrees in a sixtieth of a second)
            const key = k ? 'R' : 'L', w = was_, p = w[key]; if (p && now - w.t < 0.02 && !held && !p.held) { const g = p.turn.angleTo(h.turn) * 57.3, a = p.arm.angleTo(h.arm) * 57.3, x = g - a; if (x > 25 && rig.clipW <= 0) { if (D.notes.length < 60) D.notes.push([Math.round(x), what, key, 'fore', p.fore, h.fore, 'roll', p.roll, h.roll, 'flex', p.flex, h.flex, 'dev', p.dev, h.dev, 'arm', a, rig.wrists && rig.wrists[k].T * 57.3, 'was', w.T && w.T[k]].map((q) => (typeof q === 'number' ? Math.round(q) : q)).join(' ')); D.jumps[what] = (D.jumps[what] || 0) + 1; if (x > D.worst[0]) D.worst = [Math.round(x), what + ' ' + key]; } } w[key] = { turn: h.turn, arm: h.arm, held, fore: h.fore, roll: h.roll, flex: h.flex, dev: h.dev }; if (rig.wrists) (w.T = w.T || [])[k] = rig.wrists[k].T * 57.3; if (k) w.t = now; was.set(rig, w);
          }
        }
      };
      let n = 0, seen = 0, innings = 0; const go = () => {
        const s = G.sim, m = G.match, P = document.getElementById('panel'); if (G.pick) pick(); if (!P.classList.contains('hidden') && !G.pick) { const b = P.querySelector('[data-p="go"]'); if (b) { b.click(); innings++; } else return false; }
        if (m.userBowls && s.phase === 'pre' && !G.pick) G.act('main'); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) G.act('main'); if (G.ask) G.act('main');
        if (m.userBats && s.phase === 'flight' && !s.shotUsed) { if (d !== s.d) { d = s.d; const c = CK.batting.contactInfo(s.dTraj, s.xs); at = c.c.t - CK.batting.T_SWING + (rnd() - 0.5) * 0.09; dir = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL'][Math.floor(rnd() * 8)]; type = ['stroke', 'loft', 'sweep', 'defend'][Math.floor(rnd() * 4)]; } if (s.t >= at) s.batInput(type, dir, 0, null); }
        G.step(1 / 60); return true;
      };
      const upd = G.view.update; G.view.update = function (...a) { upd.apply(this, a); if (n % 2 === 0 || G.sim.phase !== 'pre') { see(); seen++; } }; while (n++ < 26000 && go()); G.view.update = upd; for (const k in D.grip) { const b = D.grip[k]; D.grip[k] = b.length + ': ' + ['flex', 'dev', 'roll', 'fore'].map((nm, i) => { const l = b.map((q) => q[i]).sort((x, y) => x - y); return nm + ' ' + [0.5, 0.9, 0.99, 1].map((q) => l[Math.min(l.length - 1, Math.floor(q * l.length))]).join('/'); }).join('  '); } return Object.assign(D, { seen, innings, kinds: Object.keys(D.kinds).length, all: Object.keys(D.kinds).sort() });
    });
    const some = (o) => Object.entries(o).sort((a, b) => b[1] - a[1]).slice(0, 6).map((x) => x.join(' x')).join(', ') || 'none';
    ck(`${r.n} hands in ${r.seen} frames of a match, doing ${r.kinds} different things: no wrist past 65 degrees folded, 25 leaned, 20 rolled`, r.n > 150000 && !Object.keys(r.over).length, 'over: ' + some(r.over)); ck('nor on a bat past 72, 45 and 20', Math.abs(r.bat.flex[0]) < 72.5 && Math.abs(r.bat.dev[0]) < 45.5 && Math.abs(r.bat.roll[0]) < 20.5); console.log('       the most: ' + ['flex', 'dev', 'roll', 'fore'].map((k) => k + ' ' + r.most[k].join(' ')).join('; ')); console.log('       with a bat in them: ' + ['flex', 'dev', 'roll'].map((k) => k + ' ' + r.bat[k].join(' ')).join('; '));
    ck('no hand turns over all at once: never 60 degrees in a frame, and seldom 25', r.worst[0] < 60 && Object.values(r.jumps).reduce((a, b) => a + b, 0) <= 20, some(r.jumps) + '; the worst ' + r.worst.join(' ')); ck('nobody’s fingers stand straight out together', !Object.keys(r.flat).length, some(r.flat));
    ck('and no hand opens or shuts in one frame: a finger never goes more than 50 degrees', !Object.keys(r.snaps).length, some(r.snaps) + '; the most ' + r.snap.join(' '));
    if (process.env.LOG) console.log(r.all.join('\n') + '\n' + r.notes.join('\n') + '\n' + JSON.stringify(r.grip, null, 1)); await page.evaluate(() => { document.getElementById('hud').classList.remove('hidden'); });
  }
  // ---- one by one
  const seen = {}; for (const k in SCENES) { if (only && !only.includes(k)) continue; const [who, go, pics] = SCENES[k];
    seen[k] = await page.evaluate(`(() => { S.man(${JSON.stringify(who)}); (${go})(); return [S.hand(S.r, 0), S.hand(S.r, 1)].map((h) => ({ flex: Math.round(h.flex), dev: Math.round(h.dev), roll: Math.round(h.roll), fore: Math.round(h.fore), palm: h.palm.map((x) => +x.toFixed(2)), sum: h.curl.map((c) => Math.round(c[0] + c[1] + c[2])) })); })()`);
    if (out) for (const p in pics) { const u = await page.evaluate(([a, b, f]) => S.shoot(S.r, a, b, f), pics[p]); fs.writeFileSync(path.join(out, k + '_' + p + '.jpg'), Buffer.from(u.split(',')[1], 'base64')); } }
  const lies = (h) => `folded ${h.flex}, leaned ${h.dev}, rolled ${h.roll} on a forearm turned ${h.fore}`, fist = (h) => [2, 3, 4].every((i) => h.sum[i] > 200), clenched = (h) => [2, 3, 4].every((i) => h.sum[i] > 130), loose = (h) => [1, 2, 3, 4].every((i) => h.sum[i] > 50 && h.sum[i] < 100), easy = (h) => Math.abs(h.flex) < 25 && Math.abs(h.dev) < 20 && Math.abs(h.roll) <= 20.5;
  const S2 = seen; if (S2.umpire_idle) ck('the umpire at rest: both palms look back, fingers loose, wrists all but straight', S2.umpire_idle.every((h) => h.palm[2] < -0.85 && loose(h) && easy(h)), S2.umpire_idle.map(lies).join('; '));
  if (S2.umpire_out) ck('out: the first finger straight up, the rest a fist, his palm forward', S2.umpire_out[1].sum[1] < 20 && fist(S2.umpire_out[1]) && easy(S2.umpire_out[1]) && S2.umpire_out[1].palm[2] > 0.5 && loose(S2.umpire_out[0]), lies(S2.umpire_out[1]));
  if (S2.appeal) ck('an appeal: two fists on straight wrists', S2.appeal.every((h) => fist(h) && h.sum[1] > 200 && easy(h)), S2.appeal.map(lies).join('; ')); for (const k of ['victory', 'cheer']) if (S2[k]) ck(k + ': fists, on wrists a fist can have', S2[k].every((h) => clenched(h) && h.flex <= 18.5 && h.flex >= -42.5), S2[k].map(lies).join('; '));
  if (S2.clap) ck('clapping: open hands, palm to palm', S2.clap.every((h) => [1, 2, 3, 4].every((i) => h.sum[i] < 100)) && S2.clap[0].palm.reduce((a, x, i) => a + x * S2.clap[1].palm[i], 0) < -0.6, S2.clap.map(lies).join('; ')); if (S2.keeper) ck('the keeper: palms to the ball, fingers rounded', S2.keeper.every((h) => h.palm[2] > 0.6 && h.sum[2] > 55 && h.sum[2] < 110), S2.keeper.map(lies).join('; '));
  ck('no errors', !log.filter((l) => !/AudioContext|willReadFrequently/.test(l)).length, log.slice(0, 3)); await browser.close(); console.log(bad ? bad + ' BAD' : 'hands: all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1200)); process.exit(1); });
