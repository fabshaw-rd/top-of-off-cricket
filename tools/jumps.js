// The worst single-frame jumps of any joint, one line each with what the man was doing on either side of it.
// node tools/jumps.js [bat|bowl] [degrees] [page.html]
const { open } = require('./play.js');
(async () => {
  const [side = 'bowl', deg = 30, file] = process.argv.slice(2);
  const { browser, page } = await open(320, 240, Object.assign({ crowd: 'off' }, file ? { url: 'file://' + require('path').resolve(file) } : {}));
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; });
  if (process.env.LEVEL) await page.evaluate((k) => document.getElementById('m-diff').querySelectorAll('button')[k].click(), +process.env.LEVEL);       // 0 Club, 1 First class, 2 International
  await page.click(side === 'bat' ? '#m-bat' : '#m-bowl'); await page.waitForTimeout(200);
  console.log(await page.evaluate((lim) => {
    const G = CK.G, D = 180 / Math.PI, H = new Map(), Q = THREE.Quaternion, seen = {}; G.world.draw = () => {}; let fr = 0, n = 0; const T = ['stroke', 'loft', 'push', 'sweep', 'defend'], Dn = ['U', 'UO', 'O', 'DO', 'UL', 'L', 'DL'];
    while (fr++ < 26000) {
      const s = G.sim, m = G.match; if (!m) break; const pn = document.getElementById('panel'); if (!pn.classList.contains('hidden')) { const b = [...pn.querySelectorAll('button')].filter((x) => !x.disabled); (b.find((x) => x.dataset.p === 'go') || b[0]).click(); }
      if (m.userBowls && s.phase === 'pre' && !G.pick) s.bowlStart(); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) s.bowlPress();
      if (m.userBats && s.phase === 'flight' && !s.shotUsed && s.dTraj) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); if (s.t >= ci.c.t - CK.batting.T_SWING + ((n * 37) % 11 - 5) * 0.010) { s.batInput(T[n % 5], Dn[n % 7], 0); n++; } }
      const V = G.view.V, all = V.field.map((r, i) => [r, 'f' + i]).concat(V.bats.map((r, i) => [r, 'b' + i]));
      for (const [r] of all) if (!r.__a) { r.__a = 1; Object.defineProperty(r.body, 'visible', { get: () => true, set: () => {} }); const s0 = r.step.bind(r); r.step = (dt, k) => { if (r.fresh) H.delete(r); s0(dt, k); }; }
      G.step(1 / 60); if (G.replay || G.show || G.sim.phase === 'pre') { H.clear(); continue; }
      const S = G.sim, look = (r, f, who) => {
        if (!r || !r.proto) return; const I = r.proto.idx, a = {}, y = new Q().setFromAxisAngle(new THREE.Vector3(0, 1, 0), r.g.rotation.y);
        for (const [k, b] of [['hips', I.hips], ['chest', I.chest], ['head', I.head], ['uarmL', I.L.uarm], ['foreL', I.L.farm], ['uarmR', I.R.uarm], ['foreR', I.R.farm], ['thighL', I.L.thigh], ['thighR', I.R.thigh], ['shinL', I.L.shin], ['shinR', I.R.shin]]) { r.ensure(b); a[k] = y.clone().multiply(r.Rw[b]); }
        const L = r.CL, e = { a, act: f.act + (f.state && f.state !== f.act ? '/' + f.state : ''), clip: r.clipW > 0.02 ? 'bowl ' + r.clipW.toFixed(2) : L && L.cur ? L.cur.name + '@' + L.cur.t.toFixed(2) + ' w' + L.cur.w.toFixed(2) : '-', at: S.phase + ' t' + S.t.toFixed(2), more: (f.take ? ' take' : '') + (r.dv ? ' dv' : '') + ' v' + (r.spd || 0).toFixed(1) + (S.shot && S.shot.res ? ' u' + (S.t - S.shot.res.tc).toFixed(2) : '') };
        const h = H.get(r) || []; h.push(e); if (h.length > 5) h.shift(); H.set(r, h); if (h.length < 5) return;
        for (const k in a) { const d = (i) => h[i].a[k].angleTo(h[i - 1].a[k]) * D, j = d(3) - Math.max(d(2), d(4)); if (j > lim) { const key = who + (who === 'striker' && S.shot && S.shot.res && f.act === 'shot' && r.stroke ? ' [' + r.stroke.name + ' ' + r.stroke.D.toFixed(3) + ' u' + (S.t - S.shot.res.tc).toFixed(2) + ']' : '') + ' ' + h[2].act + '>' + h[3].act + ' ' + h[2].clip.replace(/@.*/, '') + '>' + h[3].clip.replace(/@.*/, ''), o = seen[key] || (seen[key] = { n: 0, j: 0 }); o.n++; if (j > o.j) { o.j = j; o.txt = k + ' ' + [1, 2, 3, 4].map((i) => d(i).toFixed(0)).join(' ') + '   ' + h[3].at + h[3].more + '   ' + h[2].clip + ' -> ' + h[3].clip; } } }
      };
      S.fielders.forEach((f, i) => look(V.field[i], f, f.role === 'field' ? 'field' : f.role)); S.bats.forEach((b, i) => look(V.bats[i], b, b === S.striker ? 'striker' : 'partner'));
    }
    const L = Object.entries(seen).sort((a, b) => b[1].j - a[1].j); return L.reduce((a, l) => a + l[1].n, 0) + ' jumps over ' + lim + ' degrees in ' + fr + ' frames, ' + n + ' strokes\n' + L.slice(0, 40).map(([k, o]) => o.j.toFixed(0).padStart(4) + '°  x' + String(o.n).padEnd(4) + k.padEnd(58) + o.txt).join('\n');
  }, +deg)); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 600)); process.exit(1); });
