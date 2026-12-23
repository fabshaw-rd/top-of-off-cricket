// How the figures move, measured: node tools/motion.js [strokes] [page.html]
//   eyes      how far off the ball a man is looking, from release to contact (striker) or to the hands (the fielder on it)
//   order     when hips, shoulders, hands and bat are each turning fastest, in seconds before contact
//   jumps     frames in which a joint moved far further than in the frames either side of it: a switch that shows
// (Whether the bat is on the ball as they meet: tools/contact.js. The worst jumps one by one: tools/jumps.js)
const { open } = require('./play.js');
(async () => {
  const { browser, page, log } = await open(320, 240, Object.assign({ crowd: 'off' }, process.argv[3] ? { url: 'file://' + require('path').resolve(process.argv[3]) } : {}));
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 20261223; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; });
  await page.click('#m-bat'); await page.waitForTimeout(200);
  const R = await page.evaluate((N) => {
    const G = CK.G, V3 = THREE.Vector3, Quat = THREE.Quaternion, H = 1 / 60, D = 180 / Math.PI; G.world.draw = () => {}; const V = () => G.view.V, $ = (i) => document.getElementById(i);
    const out = { eyes: { striker: [], fielder: [] }, headStep: { striker: [], fielder: [] }, order: [], jumps: {}, frames: 0, gap: [], turn: { n: [], h: [] }, wait: [], over: 0, nan: 0 }, q = new Quat(), q2 = new Quat(), v = new V3(), w = new V3(), hp = new V3();
    const st = new Map();                                    // each figure, frame by frame
    const seeAll = (r) => { if (r.__all) return; r.__all = true; Object.defineProperty(r.body, 'visible', { get: () => true, set: () => {} }); const s0 = r.step.bind(r); r.step = (dt, k) => { r.__cut = !!r.fresh; s0(dt, k); }; };
    const root = () => V().bats[0].g.parent, turnOf = (r, i, o) => { r.ensure(i); return o.copy(r.Rw[i]).multiply(q2.copy(r.proto.R0[i]).invert()); };
    const headOff = (r, b) => { const I = r.proto.idx, h = I.head; turnOf(r, h, q); w.set(0, 0, 1).applyQuaternion(q); hp.copy(r.Pw[h]); hp.y += 0.09; r.g.updateMatrixWorld(true); r.body.localToWorld(hp); root().updateMatrixWorld(true); root().worldToLocal(hp); v.set(b.x - hp.x, b.y - hp.y, b.z - hp.z); const c = Math.cos(r.g.rotation.y), s = Math.sin(r.g.rotation.y), m = Math.sign(r.g.scale.x || 1), x = w.x * m; w.set(x * c + w.z * s, w.y, -x * s + w.z * c); return [w.angleTo(v) * D, w.clone(), v.length()]; };
    const KEYS = (I) => ({ hips: I.hips, chest: I.chest, head: I.head, thighL: I.L.thigh, thighR: I.R.thigh, shinL: I.L.shin, shinR: I.R.shin, armL: I.L.uarm, armR: I.R.uarm, foreL: I.L.farm, foreR: I.R.farm });
    const label = (r, f, sim) => (r.clipW > 0.02 ? 'bowling' : r.want ? r.want.name : f.act || 'pose');
    function record(r, f, sim, who) {
      const I = r.proto.idx, K = KEYS(I); let o = st.get(r); if (!o) st.set(r, o = { t: {}, d: {}, d1: {}, lab: '', was: '', since: 9 });
      const lab = label(r, f, sim); if (lab !== o.lab) { o.was = o.lab; o.lab = lab; o.since = 0; } else o.since++;
      const y = r.g.rotation.y, cut = r.__cut; q2.setFromAxisAngle(w.set(0, 1, 0), y); const Y = q2.clone();
      for (const k in K) { const a = turnOf(r, K[k], new Quat()).premultiply(Y); if (!(a.x * 0 === 0 && a.w * 0 === 0)) out.nan++; const p = o.t[k], d = cut || !p ? 0 : p.angleTo(a) * D, d0 = o.d[k] || 0, d00 = o.d1[k] || 0;
        const jump = d0 - Math.max(d, d00); if (!cut && !o.cut && jump > 28 && o.n > 3) { const L = who + ' ' + (o.prevSince < 4 ? o.prevWas + ' > ' + o.prevLab : 'during ' + o.prevLab), e = out.jumps[L] || (out.jumps[L] = { n: 0, worst: 0, k: '' }); if (o.jf !== out.frames) { e.n++; o.jf = out.frames; } if (jump > e.worst) { e.worst = jump; e.k = k; } }
        o.d1[k] = d0; o.d[k] = d; o.t[k] = a; }
      o.prevLab = o.lab; o.prevWas = o.was; o.prevSince = o.since; o.n = cut ? 0 : (o.n || 0) + 1; o.cut = cut;
    }
    let cur = null, n = 0, guard = 0; const T = ['stroke', 'stroke', 'loft', 'push', 'sweep', 'defend'], Dn = ['U', 'UO', 'O', 'DO', 'UL', 'L', 'DL'], last = {};
    while (n < N && guard++ < 90000) {
      const s = G.sim, m = G.match; if (!m) break; const pn = $('panel'); if (!pn.classList.contains('hidden')) { const b = [...pn.querySelectorAll('button')].filter((x) => !x.disabled), g = b.find((x) => x.dataset.p === 'go' || x.dataset.p === 'resume') || b[0]; if (g) g.click(); }
      if (m.userBowls && s.phase === 'pre' && !G.pick) s.bowlStart(); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress();
      if (m.userBats && s.phase === 'flight' && !s.shotUsed && s.dTraj) { const ci = CK.batting.contactInfo(s.dTraj, s.xs), err = ((n * 37) % 11 - 5) * 0.010; if (s.t >= ci.c.t - CK.batting.T_SWING + err) { s.batInput(T[n % 6], Dn[n % 7], 0); n++; cur = { res: s.shot.res, f: [] }; } }
      // stop once exactly at contact, so the bat can be measured there
      const sh = s.shot && s.shot.res; let dt = H; if (sh && sh.n && sh.kind !== 'miss' && s.phase === 'flight' && s.t < sh.tc && s.t + H >= sh.tc && !cur?.met) { let z = 0; while (G.sim.t < sh.tc - 1e-4 && G.sim.phase === 'flight' && z++ < 40) G.step(Math.max(5e-4, sh.tc - G.sim.t)); if (cur) cur.met = true; const r = V().bats[s.bats.indexOf(s.striker)], K = r.stroke; if (K && K.res === sh) { r.g.updateMatrixWorld(true); root().updateMatrixWorld(true); v.set(0, K.Q.distanceTo(K.G), 0); r.bat.localToWorld(v); root().worldToLocal(v); w.copy(K.Q); w.x += r.g.position.x; w.z += r.g.position.z; out.gap.push(v.distanceTo(w) * 100); } dt = 0.004; }
      for (const r of V().bats.concat(V().field)) seeAll(r);
      G.step(dt); if (dt !== H) continue; const S = G.sim; if (G.replay || G.show || S.phase === 'pre') { for (const o of st.values()) o.n = 0; continue; } out.frames++;
      const bi = S.bats.indexOf(S.striker), rb = V().bats[bi]; if (!rb || !rb.proto) continue;
      S.fielders.forEach((f, i) => V().field[i] && V().field[i].proto && record(V().field[i], f, S, f.role)); S.bats.forEach((b, i) => record(V().bats[i], b, S, i === bi ? 'striker' : 'partner'));
      const live = S.phase === 'flight' || S.phase === 'play', b = S.ball;
      const eye = (who, r, on) => { const o = last[who]; if (!on) { last[who] = null; return; } const [a, dir, dist] = headOff(r, b); if (dist > 0.6) out.eyes[who].push(a); if (o && o.r === r && !r.__cut) out.headStep[who].push(o.dir.angleTo(dir) * D); last[who] = { r, dir };
        const I = r.proto.idx, nk = I.neck.length ? I.neck[I.neck.length - 1] : -1; if (nk >= 0 && nk !== I.chest) { const c = turnOf(r, I.chest, new Quat()).invert(), nq = c.clone().multiply(turnOf(r, nk, new Quat())), hq = c.clone().multiply(turnOf(r, I.head, new Quat())), A = 2 * Math.acos(Math.min(1, Math.abs(hq.w))) * D, B = 2 * Math.acos(Math.min(1, Math.abs(nq.w))) * D; if (A > 12) out.turn.n.push(B / A); const e = new THREE.Euler().setFromQuaternion(hq, 'YXZ'); (out['yaw' + who] = out['yaw' + who] || []).push(Math.abs(e.y) * D); (out['pit' + who] = out['pit' + who] || []).push(Math.abs(e.x) * D); } };
      eye('striker', rb, S.phase === 'flight' && !(S.shot && S.shot.res && S.t > S.shot.res.tc));
      const act = S.phase === 'play' && !S.holder ? S.fielders.find((f) => f.take) || S.primary : null; eye('fielder', act ? V().field[act.i] : null, !!act);
      if (cur && cur.res.n && S.shot && S.shot.res === cur.res) { const u = S.t - cur.res.tc, I = rb.proto.idx; if (u < 0.55 && S.striker.state !== 'run') { const yawOf = (i) => { const a = turnOf(rb, i, new Quat()); w.set(0, 0, 1).applyQuaternion(a); return Math.atan2(w.x, w.z); }; rb.ensure(I.L.hand); const bq = rb.bat.quaternion.clone(); cur.f.push({ u, hip: yawOf(I.hips), sho: yawOf(I.chest), hand: rb.Pw[I.L.hand].clone().sub(rb.Pw[I.hips]), bat: bq }); }
        else if (!cur.done) { cur.done = true; const F = cur.f, pk = (g, lo, hi) => { let best = 0, at = 0; for (let i = 1; i < F.length; i++) { const um = (F[i].u + F[i - 1].u) / 2; if (um < lo || um > hi) continue; const x = g(F[i], F[i - 1]) / Math.max(1e-3, F[i].u - F[i - 1].u); if (x > best) { best = x; at = um; } } return [at, best]; };
          if (F.length > 12) out.order.push({ k: CK.Strokes.nameOf(cur.res), hip: pk((a, b) => Math.abs(a.hip - b.hip), -0.3, 0.12), sho: pk((a, b) => Math.abs(a.sho - b.sho), -0.3, 0.12), hand: pk((a, b) => a.hand.distanceTo(b.hand), -0.3, 0.12), bat: pk((a, b) => a.bat.angleTo(b.bat), -0.3, 0.12), end: pk((a, b) => a.bat.angleTo(b.bat), 0.38, 0.5)[1] }); } }
    }
    out.strokes = n; return out; }, +(process.argv[2] || 120));
  const S = (a) => { const b = a.slice().sort((x, y) => x - y), g = (k) => (b.length ? b[Math.min(b.length - 1, Math.floor(b.length * k))] : NaN); return `half ${g(0.5).toFixed(1)}, nine in ten ${g(0.9).toFixed(1)}, worst ${g(0.9999).toFixed(1)}`; };
  for (const w of ['striker', 'fielder']) { console.log(`eyes      ${w.padEnd(8)} degrees off the ball: ${S(R.eyes[w])}  (${R.eyes[w].length} frames)`); console.log(`                   degrees the head turns in a frame: ${S(R.headStep[w])}`); console.log(`                   head against chest: yaw ${S(R['yaw' + w] || [])} | pitch ${S(R['pit' + w] || [])}`); }
  console.log(`          neck's share of the turn: ${S(R.turn.n)}`);
  const O = R.order, av = (k, i) => O.reduce((a, o) => a + o[k][i], 0) / O.length; console.log(`order     fastest at (s from contact): hips ${av('hip', 0).toFixed(3)}  shoulders ${av('sho', 0).toFixed(3)}  hands ${av('hand', 0).toFixed(3)}  bat ${av('bat', 0).toFixed(3)}  (${O.length} strokes)`);
  console.log(`          hips no later than shoulders ${Math.round(100 * O.filter((o) => o.hip[0] <= o.sho[0] + 0.004).length / O.length)}%, shoulders before hands ${Math.round(100 * O.filter((o) => o.sho[0] <= o.hand[0] + 0.004).length / O.length)}%, hands no later than bat ${Math.round(100 * O.filter((o) => o.hand[0] <= o.bat[0] + 0.004).length / O.length)}%; bat at contact +0.4 s still turning ${(av('end', 0) ? O.reduce((a, o) => a + o.end, 0) / O.length : 0).toFixed(1)} rad/s`);
  const J = Object.entries(R.jumps).sort((a, b) => b[1].n * b[1].worst - a[1].n * a[1].worst); console.log(`jumps     ${J.reduce((a, j) => a + j[1].n, 0)} in ${R.frames} frames`); for (const [k, e] of J.slice(0, 26)) console.log('          ' + k.padEnd(52), String(e.n).padStart(4), ' worst', e.worst.toFixed(0) + '°', e.k);
  console.log(`broken numbers ${R.nan}`); console.log(log.slice(0, 3).join(' | ').slice(0, 500) || 'clean'); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
