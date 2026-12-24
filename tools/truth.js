// Does the game's man do what the man who was captured did? Every capture, every joint that shows: played on a figure of the game and measured
// from the outside, against what the capture itself says (its turns, and how its bones lay to begin with: tools/anim/square.js).
//   wrists      folded and leaned as his were, the palm facing where his did
//   trunk       head, chest and feet turned as his were, shoulders no higher
//   boots       on the grass: neither above it nor in it
//   feet        go back under a man who walks or runs just as fast as the ground does (NATURAL, src/view/view.js); at any other speed he skates
//   sitting     nobody plays a capture of a man in a chair
// A capture can be perfectly good and look all wrong because it was fitted to the wrong place. Limits on what a wrist may do (tools/hands.js) do
// not notice: for a week every captured hand was folded 45 degrees too far, and inside them.        node tools/truth.js [page.html]
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
(async () => {
  let bad = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) bad++; }, src = fs.readFileSync(path.join(__dirname, '../src/view/view.js'), 'utf8'), NATURAL = eval('(' + /const NATURAL = (\{[^}]*\})/.exec(src)[1] + ')');
  const { browser, page, log } = await open(200, 200, Object.assign({ crowd: 'off' }, process.argv[2] ? { url: 'file://' + path.resolve(process.argv[2]) } : {}));
  const R = await page.evaluate((GAITS) => {
    window.requestAnimationFrame = () => 0; const { Clips } = CK, r = CK.G.view.V.field[3], P = r.proto, I = P.idx, V3 = r.g.position.constructor, Q = r.g.quaternion.constructor, D = 180 / Math.PI, out = {}, S = 1 / 32767; r.setBuild(1, 1); r.place(0, 0, 0); r.setDetail(0);
    const bend = (f, d, a, sg) => { const n = d.clone().cross(a).multiplyScalar(sg); return [-Math.asin(Math.max(-1, Math.min(1, f.dot(n)))) * D, -Math.atan2(f.dot(a), f.dot(d)) * D, n]; }, X = new V3(1, 0, 0), Y = new V3(0, 1, 0), Z = new V3(0, 0, 1);
    const ours = (i, v) => v.clone().applyQuaternion(r.Rw[i].clone().multiply(P.R0[i].clone().invert())), ang = (a, b) => a.angleTo(b) * D;
    const sole = (A) => { let m = 9; for (const z of [-0.07, 0.1, 0.17]) { const v = ours(A.foot, new V3(0, -P.P0[A.foot].y, z)); m = Math.min(m, r.Pw[A.foot].y + v.y); } return m * 100; };
    for (const name in Clips.list) { const c = Clips.list[name], bones = c.bones.map((b) => b.replace('mixamorig', '')), at = (b) => bones.indexOf(b), o = out[name] = { wrist: [], palm: [], head: [], chest: [], feet: [], sole: [], knee: [], arms: !/^bat_/.test(name) };
      const his = (b, f) => { const k = (f * bones.length + at(b)) * 4; return new Q(c.q[k] * S, c.q[k + 1] * S, c.q[k + 2] * S, c.q[k + 3] * S).normalize(); }, lay = (b, w) => { const k = at(b) * 3, a = w === 'side' ? c.side : c.restDir; return new V3(a[k], a[k + 1], a[k + 2]); };
      for (let f = 0; f < c.frames; f += Math.max(1, Math.floor(c.frames / 24))) {
        r.cut = true; r.onBat = [0, 0]; r.gripL = r.gripR = 0; r.clipW = 0; r.lay = null; r.posed = (r.posed || 0) + 1; Clips.pose(r, c, f / c.fps, 1, {}); r.tendons(); r.refresh(); for (let i = 0; i < P.list.length; i++) r.ensure(i);
        if (o.arms) for (const [k, s, sg] of [['L', 'Left', 1], ['R', 'Right', -1]]) {
          const A = I[k], fa = r.Pw[A.hand].clone().sub(r.Pw[A.farm]).normalize(), d = r.Pw[A.fingers[2][0]].clone().sub(r.Pw[A.hand]).normalize(), a = r.Pw[A.fingers[1][0]].clone().sub(r.Pw[A.fingers[4][0]]); a.addScaledVector(d, -a.dot(d)).normalize(); const w = bend(fa, d, a, sg);
          const h = his(s + 'Hand', f), w0 = bend(lay(s + 'ForeArm').applyQuaternion(his(s + 'ForeArm', f)), lay(s + 'Hand').applyQuaternion(h), lay(s + 'Hand', 'side').applyQuaternion(h), sg);
          if (Math.abs(w0[0]) < 50 && Math.abs(w0[1]) < 20) { o.wrist.push(Math.abs(w[0] - w0[0]), Math.abs(w[1] - w0[1])); o.palm.push(ang(w[2], w0[2])); } }                                    // (past that the game's wrists have their say, and should)
        o.head.push(ang(ours(I.head, Z), Z.clone().applyQuaternion(his('Head', f)))); o.chest.push(ang(ours(I.chest, Y), Y.clone().applyQuaternion(his('Spine2', f)))); for (const [k, s] of [['L', 'Left'], ['R', 'Right']]) o.feet.push(ang(ours(I[k].foot, Z), Z.clone().applyQuaternion(his(s + 'Foot', f))));
        o.sole.push(Math.min(sole(I.L), sole(I.R))); o.knee.push(Math.min(...['L', 'R'].map((k) => { const A = I[k], t = r.Pw[A.shin].clone().sub(r.Pw[A.thigh]).normalize(); return -t.y; }))); }
    }
    // how fast the ground would have to go by under the foot that is on it
    const pace = {}; for (const g of GAITS) { const c = Clips.list[g], F = [], H = 1 / 120; for (let t = 0; t < c.dur * 2; t += H) { r.cut = true; Clips.pose(r, c, t, 1, { hx: 0 }); r.refresh(); r.ensure(I.L.toe); r.ensure(I.R.toe); F.push([r.Pw[I.L.toe].clone(), r.Pw[I.R.toe].clone()]); }
      const low = [0, 1].map((k) => Math.min(...F.map((f) => f[k].y))), v = []; for (let i = 1; i < F.length; i++) for (const k of [0, 1]) if (F[i][k].y < low[k] + 0.012) v.push(Math.hypot(F[i][k].x - F[i - 1][k].x, F[i][k].z - F[i - 1][k].z) / H); v.sort((a, b) => a - b); pace[g] = v[v.length >> 1]; }
    return { out, pace };
  }, Object.keys(NATURAL));
  const mid = (l) => l.slice().sort((a, b) => a - b)[l.length >> 1], top = (l, p) => l.slice().sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))], names = Object.keys(R.out), all = (k, f = () => true) => names.filter(f).flatMap((n) => R.out[n][k]), n1 = (x) => x.toFixed(1);
  const W = all('wrist'), PA = all('palm'); ok(W.length > 1500 && mid(W) < 1 && top(W, 0.95) < 6 && mid(PA) < 1 && top(PA, 0.95) < 8, `${names.length} captures: wrists folded and leaned as the captured man's were, to ${n1(mid(W))} degrees (95 in 100 to ${n1(top(W, 0.95))}); palms face where his did to ${n1(mid(PA))} (${n1(top(PA, 0.95))})`);
  const T = ['head', 'chest', 'feet'].map((k) => [k, all(k)]); ok(T.every(([, l]) => top(l, 0.98) < 3), 'and ' + T.map(([k, l]) => `${k} to ${n1(top(l, 0.98))}`).join(', '));
  const stand = (n) => /^(idle|idle_shift|cheer|clap|victory|disappointed|defeated|walk|catch_mid|catch_low)$/.test(n), off = names.filter(stand).map((n) => [n, mid(R.out[n].sole)]).filter(([, m]) => Math.abs(m) > 2); ok(!off.length, 'boots on the grass, within 2 cm of it' + (off.length ? ': not in ' + off.map(([n, m]) => n + ' ' + n1(m) + ' cm').join(', ') : ''));
  const used = [...new Set((src.match(/name: ?'[a-z_]+'|'(?:cheer|clap|victory|fist_pump|idle|idle_shift|disappointed|defeated)'/g) || []).map((x) => /'([a-z_]+)'/.exec(x)[1]))].filter((n) => R.out[n]), seated = used.filter((n) => mid(R.out[n].knee) < 0.35 && !/dive|getup|crouch/.test(n)); ok(used.length > 12 && !seated.length, `none of the ${used.length} the game plays is of a man sitting down` + (seated.length ? ': ' + seated.join(', ') : ''));
  const skate = Object.keys(NATURAL).filter((g) => Math.abs(R.pace[g] - NATURAL[g]) > 0.05 * NATURAL[g]); ok(!skate.length, 'nobody skates: ' + Object.keys(NATURAL).map((g) => `${g} ${R.pace[g].toFixed(2)} m/s, taken for ${NATURAL[g]}`).join('; '));
  if (log.length) { console.log('PROBLEMS', log.slice(0, 3).join(' | ').slice(0, 400)); bad++; } await browser.close(); console.log(bad ? bad + ' BAD' : 'truth: all ok'); process.exitCode = bad ? 1 : 0;
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
