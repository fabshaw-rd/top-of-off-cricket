// The strokes that come from film (src/view/filmed.js), played at all sorts of balls: is the bat on the ball when it is there, are both hands on
// the bat all along, do his boots stay where he has put them, and does anything jump?      node tools/filmed.js [balls] [LIST=1: every ball]
const { open } = require('./play.js');
(async () => {
  const { browser, page, log } = await open(320, 240, { crowd: 'off' });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 11; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }); await page.click('#m-bat'); await page.waitForTimeout(200);
  const out = await page.evaluate((N) => {
    const G = CK.G, V3 = THREE.Vector3, Q = THREE.Quaternion, D = 180 / Math.PI, H = 1 / 60; G.world.draw = () => {}; G.set.tv = 'off'; const V = G.view.V, res = []; let n = 0, guard = 0, again = 0;
    const w1 = new V3(), w2 = new V3(), press = () => { const pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const b = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (b.find((x) => x.dataset.p === 'go') || b[0]).click(); } };
    let row = null, was = null, held = null, hooked = null;
    const look = (r) => {                                                       // one picture
      const P = r.proto, I = P.idx, o = { u: row.tc === null ? null : G.sim.t - row.tc, c: r.fs && r.fs.c, q: new Map(), on: !!r.film }; r.refresh(); for (let i = 0; i < P.list.length; i++) r.ensure(i); const f = I.L.fingers.concat(I.R.fingers).flat();
      for (let i = 0; i < P.list.length; i++) if (!f.includes(i)) { const q = r.bones[i].quaternion; if (!(q.x + q.w === q.x + q.w)) row.nan++; o.q.set(i, q.clone()); }
      if (r.film && r.film.kind === 'ready') row.was = r.film.name;                                  // (which way he was going before he played)
      o.toe = [I.L, I.R].map((A) => r.Pw[A.toe].clone()); o.ank = [I.L, I.R].map((A) => r.Pw[A.foot].clone()); o.hip = r.Pw[I.hips].clone();
      if (o.on) { row.film++; r.g.updateMatrixWorld(true); for (const R of [true, false]) { if (r.fs.hands[R ? 1 : 0] < 0.99) continue; r.palmWorld(R, w1); r.bat.worldToLocal(w1); row.grip = Math.max(row.grip, Math.hypot(w1.x, w1.z)); row.along = Math.max(row.along, Math.abs(w1.y - (R ? 0.06 : -0.07))); } for (const a of o.toe.concat(o.ank)) row.low = Math.min(row.low, a.y - (o.toe.includes(a) ? P.P0[I.L.toe].y : P.P0[I.L.foot].y)); }
      // the bat goes past his legs, not through them: how near its middle line comes to the line of each shin (the pad is some 9 cm round that)
      if (o.on && o.u !== null && Math.abs(o.u) < 0.25) for (const A of [I.L, I.R]) { const K = r.Pw[A.shin], F = r.Pw[A.foot], B = new V3(0, 1, 0).applyQuaternion(r.bat.quaternion); for (let i = 0; i <= 14; i++) { w1.copy(r.bat.position).addScaledVector(B, 0.16 + i * 0.04); w2.subVectors(F, K); const t = Math.min(1, Math.max(0, w1.clone().sub(K).dot(w2) / w2.lengthSq())), d = w1.distanceTo(w2.multiplyScalar(t).add(K)); if (d < row.near[0]) row.near = [d, A === I.L ? 'front' : 'back', +o.u.toFixed(3), i]; } }
      if (was && was.r === r) for (const [i, q] of o.q) { const a = q.angleTo(was.o.q.get(i)) * D, b = was.a ? was.a.get(i) : a; const j = a - b; if (o.on || was.o.on || r.fs.left > 0) { if (j > row.jump[0]) row.jump = [j, P.list[i].name.replace('mixamorig', ''), o.u === null ? -9 : +o.u.toFixed(3), r.fs.kind, +r.fs.left.toFixed(2)]; } (o.a || (o.a = new Map())).set(i, a); }
      was = { r, o, a: o.a }; row.pics.push(o);
    };
    while (res.length < N && guard++ < 300000) {
      if (!G.match || G.state !== 'match') { const b = document.getElementById('m-bat'); if (!b || again++ > 40) break; b.click(); row = null; was = null; }
      const s = G.sim, m = G.match; press(); if (!m || !s) { G.step(H); continue; }
      if (m.userBowls && s.phase === 'pre' && !G.pick) s.bowlStart(); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress();
      const bt = row && row.bt || s.striker, r = V.bats[s.bats.indexOf(bt)];
      if (m.userBats && s.phase === 'runup' && !row) { row = { film: 0, grip: 0, along: 0, low: 9, near: [9, ''], nan: 0, jump: [0, ''], tc: null, pics: [], held: n % 3, bt }; was = null; }
      if (row && m.userBats && s.phase === 'flight' && s.dTraj) {
        const dir = ['U', 'UO', 'O', 'L', 'UL', 'UO', 'O', 'L', 'U'][n % 9]; held = row.held ? { dir, foot: null } : null; if (s !== hooked) { hooked = s; Object.defineProperty(s, 'hint', { configurable: true, get: () => held, set() {} }); }                                                   // two in three: holding the stick that way as the ball comes
        const ci = CK.batting.contactInfo(s.dTraj, s.xs), off = [0, 0.03, -0.04, 0.01, 0.06, -0.08, 0, 0.11][n % 8];
        if (!s.shotUsed && s.t >= ci.c.t - CK.batting.T_SWING + off) { const o = s.batInput(['stroke', 'stroke', 'loft', 'defend', 'stroke', 'push', 'stroke', 'defend'][n % 8], dir, 0); n++; if (o && o.n) { row.o = o; row.tc = o.tc; row.name = CK.Strokes.nameOf(o); row.type = o.type; row.kind = o.kind; row.left = o.tc - s.t; row.ground = r.g.position.toArray(); } else row = null; }
      }
      if (row && row.o && s.phase === 'flight' && s.t < row.o.tc && row.o.tc - s.t <= H) {            // to the very instant
        const o = row.o; G.step(o.tc - s.t); { const pv = G.sim.prev; G.sim.prev = null; if (G.sim.t < o.tc && o.tc - G.sim.t < 0.006) G.sim.t = o.tc; G.step(0); G.step(0); G.sim.prev = pv; }                   // (the picture of that very moment, and time stands still for it, as it does in the game)
        const K = r.stroke; if (K && K.res === o && G.sim.shot && G.sim.shot.res === o) { const Z = K.size, v = new V3(K.P.x * Z.x + r.g.position.x, K.P.y * Z.y, K.P.z * Z.z + r.g.position.z), root = r.g.parent; root.updateMatrixWorld(true); root.localToWorld(v); r.bat.worldToLocal(v); row.at = [v.x, v.y, v.z]; row.d = K.res.d; row.met = [-K.P.z, K.P.y, K.P.x]; row.a = r.fs.a1; row.take = r.fs.take && r.fs.take.name; row.own = !!r.film && r.film.kind === 'play'; row.mind = !row.was || !r.film || row.was !== r.film.name; const a = r.fs.a; row.adj = [a.psi * D, Math.hypot(a.slide.x, a.slide.z), Math.hypot(a.lean.x, a.lean.z), a.lift, a.dG.length(), 2 * Math.acos(Math.min(1, a.dQ.w)) * D]; row.settled = r.fs.tA >= r.fs.TA; }
      } else G.step(H);
      if (row && G.sim.bats.includes(bt)) { if (r.body.visible && !G.replay) look(r); else was = null; }      // (once the camera has gone after the ball nobody poses him; and a replay cuts)
      if (row && (G.sim.phase === 'pre' || row.tc !== null && G.sim.t - row.tc > 1.6 || row.pics.length > 900)) {
        if (row.o && row.at) {
          const p = row.pics, fl = p.filter((o) => o.on && o.u !== null && o.u > 0.03 && o.u < 0.9), fr = p.filter((o) => o.on && o.c !== null && o.c > -0.42 && o.c < -0.06), run = (l, k) => { let m = 0; for (const a of l) for (const b of l) m = Math.max(m, Math.hypot(a.toe[k].x - b.toe[k].x, a.toe[k].z - b.toe[k].z)); return m; };
          // (off the back foot it is the back one that comes down and stays, and the front one that waits its turn)
          const B = /B$/.test(row.name), dn = B ? p.filter((o) => o.on && o.u !== null && o.c > -0.15 && o.u < 0.9) : fl, bf = B ? p.filter((o) => o.on && o.c !== null && o.c > -0.40 && o.c < -0.23) : fr; row.front = run(dn, B ? 1 : 0); row.back = run(bf, B ? 0 : 1); row.drag = run(p.filter((o) => o.on && o.u !== null && o.u > (B ? 0.15 : -0.06) && o.u < 0.9), B ? 0 : 1); row.n = fl.length; delete row.pics; delete row.o; delete row.a; delete row.bt; res.push(row); }
        row = null; was = null;
      }
    }
    return res; }, +(process.argv[2] || 40));
  const f = (x, n = 1) => (x === undefined ? '-' : x.toFixed(n)).padStart(6), FILM = [['drives', 'driveF'], ['forward defences', 'defendF'], ['square drives', 'squareF'], ['flicks', 'flickF'], ['back-foot punches', 'punchB'], ['back-foot defences', 'defendB']], all = out.filter((r) => FILM.some((x) => x[1] === r.name) && r.film && r.own);
  if (process.env.LIST) for (const r of out) console.log(r.name.padEnd(8), (r.type || '').padEnd(7), (r.kind || '').padEnd(6), (r.take || '-').padEnd(13), 'left', f(r.left, 2), '| met', r.met.map((x) => f(x, 2)).join(' '), r.mind ? 'changed his mind' : '', '| on the bat', r.at.map((x) => f(x * 100)).join(' '), 'cm | grip', f(r.grip * 100), f(r.along * 100), '| turned', r.adj.map((x, i) => f(i === 0 || i === 5 ? x : x * 100)).join(' '), '| boot he steps with slid', f(r.front * 100), 'the other', f(r.back * 100), f(r.drag * 100), 'cm | pad', f(r.near[0] * 100), r.near[1], r.near[2], '| jump', r.jump.map((x) => (typeof x === 'number' ? +x.toFixed(2) : x)).join(' '), r.settled ? '' : 'NOT SETTLED', r.nan ? 'BROKEN' : '');
  for (const [what, name] of FILM) { const D = all.filter((r) => r.name === name); if (!D.length) { console.log('no', what); continue; }
    const mx = (k, g) => Math.max(...D.map((r) => (g || ((q) => q[k]))(r))), gap = (r) => r.kind === 'miss' ? 0 : Math.max(Math.abs(r.at[2] - 0.055), Math.max(0, Math.abs(Math.abs(r.at[0]) - Math.abs(r.d)))), hist = (g, l) => l.map((q) => { const s = D.map(g).sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(q * s.length))]; });
    console.log(`\n${D.length} ${what} of ${out.length} strokes, on film for ${Math.round(D.reduce((a, r) => a + r.film, 0) / D.length)} pictures each`);
    console.log('bat off the ball at worst', f(100 * mx(0, gap), 2), 'cm | palms from the middle of the handle at most', f(100 * mx('grip'), 2), 'cm, and up or down it', f(100 * mx('along'), 2), 'cm');
    console.log('the boot he steps with slid once down: median, worst', hist((r) => r.front * 100, [0.5, 1]).map((x) => f(x, 2)).join(' '), 'cm | the other one before he hits it', hist((r) => r.back * 100, [0.5, 1]).map((x) => f(x, 2)).join(' '), 'and dragged after', hist((r) => r.drag * 100, [0.5, 1]).map((x) => f(x, 2)).join(' '), 'cm | lowest', f(100 * Math.min(...D.map((r) => r.low)), 2), 'cm');
    for (const [i, k, u] of [[0, 'turned (deg)', 1], [1, 'hips over (cm)', 100], [2, 'leaned (cm)', 100], [3, 'lifted (cm)', 100], [4, 'hands gave (cm)', 100], [5, 'bat turned (deg)', 1]]) console.log(k.padEnd(18), hist((r) => r.adj[i] * u, [0, 0.1, 0.5, 0.9, 1]).map((x) => f(x)).join(' '));
    { const q = D.map((r) => r.near).sort((a, b) => a[0] - b[0]); console.log('bat to the middle of a shin (cm): nearest', q.slice(0, 5).map((x) => f(x[0] * 100) + ' ' + x[1] + ' at ' + x[2]).join(' |'), '| under 8 cm in', q.filter((x) => x[0] < 0.08).length, 'of', q.length); }
    const j = D.map((r) => r.jump).sort((a, b) => b[0] - a[0]); console.log('sharpest changes of speed (degrees a picture):', j.slice(0, 6).map((x) => x.map((y) => (typeof y === 'number' ? +y.toFixed(2) : y)).join(' ')).join(' | ')); }
  // what must not happen again
  const all_ = (g) => Math.max(...all.map(g)), bad = [[all.length < 1, 'nothing was played from film'], [all_((r) => (r.kind === 'miss' ? 0 : Math.max(Math.abs(r.at[2] - 0.055), Math.abs(Math.abs(r.at[0]) - Math.abs(r.d))))) > 0.002, 'the bat is not on the ball'], [all.filter((r) => r.grip > 0.12).length > 0.03 * all.length, 'hands are off the handle'], [all_((r) => r.grip) > 0.2, 'a hand is off the handle'], [all_((r) => (r.mind && /B$/.test(r.name) ? 0 : r.front)) > 0.005, 'the boot he stands on slides'], [all_((r) => (r.left > 0.06 && !r.mind ? r.jump[0] - (/B$/.test(r.name) ? 20 : 0) : 0)) > 90, 'something jumps'], [all.some((r) => r.nan), 'a broken pose'], [log.length > 0, 'errors on the page']].filter((x) => x[0]).map((x) => x[1]);
  console.log(log.slice(0, 3).join(' | ') || 'clean'); console.log(bad.length ? 'NOT GOOD: ' + bad.join(', ') : 'all good'); process.exitCode = bad.length ? 1 : 0; await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1200)); process.exit(1); });
