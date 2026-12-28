// How the elbows and the wrists of a filmed stroke go, from beginning to end. The film says where his bat is and, roughly, where his elbows are; how
// the hands lie on the handle it does not say. Taken picture by picture there are several ways to hold a bat that are about as good, and the arms jump
// from one to another. So the whole stroke is gone through at once, for the ball it was played at and for others like it (the balls below), and the one
// smooth way through all of it is found that is comfortable throughout, keeps the elbows where the film has them and the hands near the grip he took guard with (LIE in
// src/view/arms.js) (dynamic programming, then smoothing).
// The film shows well where the blade points, and which way its face is turned only as it comes to the ball: up by his head it is a thin line. There his hands know better.
// They do not slide round the handle, so if both of them would have to, it is the bat that is turned wrong. It is gone through once to find out by how much, the bat is
// turned about its own length by that much (not within a tenth of a second of the ball), and then gone through again.
// It goes into the clip as two tracks, ElbowL and ElbowR: the way the elbow points, in the chest's own axes, and how far the hand is turned round the handle (radians, a quarter of it).
//      node tools/anim/film/arms.js [bat_punchB ...]      all takes, or those, in the built game (dist/index.html) -> tools/cooked/clips.json      LIST=1: what it found
const { open } = require('../../play.js'), fs = require('fs'), path = require('path');
const FOLLOW = 4.0, SLOW = 26, SLOWF = 30, GRIP = [1.5, 5];   // how much the film's elbow counts; what it costs to move an elbow and to turn a hand, and to have one turned away from his grip (first time through, second time)
(async () => {
  const file = path.join(__dirname, '../../cooked/clips.json'), { browser, page, log } = await open(320, 200, { crowd: 'off' });
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; let s = 7; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }); await page.click('#m-bat'); await page.waitForTimeout(300);
  const out = await page.evaluate(([FOLLOW, SLOW, SLOWF, GRIP, only]) => {
    const G = CK.G, r = G.view.V.bats[0], P = r.proto, I = P.idx, M = CK.Arms, Fm = CK.Filmed, V3 = THREE.Vector3, Q = THREE.Quaternion, res = {}; G.world.draw = () => {}; for (let i = 0; i < 40; i++) G.step(1 / 60);
    const NP = 60, NF = 20, F0 = -0.8, DF = 0.2, BIG = 1e9, az = (d) => new V3(Math.cos(d * Math.PI / 180) * 0.99, -0.06, Math.sin(d * Math.PI / 180) * 0.99).normalize();
    // [where the ball is met (up the pitch, high, off side), the way the face points]. Drives: straight, through the covers, on, up on the bounce, low and wide
    const OF = { punchB: [[[-0.14, 1.05, 0.15], 3], [[-0.12, 0.90, 0.36], 20], [[-0.18, 1.20, 0.05], -4], [[-0.12, 0.80, 0.52], 26], [[-0.20, 1.00, 0.25], 10]], squareF: [[[0.60, 0.36, 0.55], 50], [[0.62, 0.46, 0.42], 38], [[0.56, 0.22, 0.75], 58], [[0.60, 0.55, 0.62], 50], [[0.58, 0.12, 0.55], 55]],
      defendF: [[[0.86, 0.45, 0.35], 4], [[0.86, 0.30, 0.55], 14], [[0.86, 0.55, 0.20], -6], [[0.87, 0.20, 0.10], -12], [[0.86, 0.62, 0.45], 8]],
      cutB: [[[-0.22, 0.75, 0.75], 55], [[-0.22, 0.45, 0.60], 55], [[-0.22, 1.10, 0.75], 50], [[-0.22, 0.80, 1.10], 48], [[-0.22, 0.70, 0.40], 62]], pullB: [[[0.50, 0.95, 0.40], -37], [[0.50, 0.60, 0.25], -45], [[0.50, 1.15, 0.60], -28], [[0.50, 0.80, 0.02], -55], [[0.44, 1.50, 0.25], -50]],
      glanceF: [[[1.05, 0.42, 0], -73], [[1.05, 0.25, -0.15], -73], [[1.05, 0.58, 0.10], -73], [[1.05, 0.40, -0.35], -73], [[1.05, 0.12, 0], -73]],
      glanceB: [[[-0.05, 0.80, -0.20], -72], [[-0.05, 0.60, -0.05], -72], [[-0.05, 1.05, -0.35], -72], [[-0.05, 0.75, -0.50], -72], [[-0.05, 1.00, 0], -72]], slogF: [[[1.15, 0.38, 0.35], -30], [[1.15, 0.45, 0.10], -45], [[1.15, 0.30, 0.50], -28], [[1.15, 0.80, 0.30], -40], [[1.15, 0.55, -0.10], -52]],
      sweepF: [[[1.25, 0.45, 0.20], -49], [[1.25, 0.25, 0.05], -49], [[1.25, 0.65, 0.35], -45], [[1.25, 0.40, -0.20], -58], [[1.25, 0.50, 0.05], -64]], slogsweepF: [[[1.25, 0.45, 0.25], -31], [[1.25, 0.25, 0.10], -31], [[1.25, 0.65, 0.40], -25], [[1.25, 0.45, -0.15], -38], [[1.25, 0.70, 0.05], -31]],
      reverseF: [[[1.25, 0.45, 0.30], 53], [[1.25, 0.25, 0.20], 53], [[1.25, 0.65, 0.45], 45], [[1.25, 0.40, 0.05], 60], [[1.25, 0.50, 0.55], 40]], scoopF: [[[0.80, 0.55, 0.05], 0], [[0.80, 0.35, 0.10], 0], [[0.80, 0.80, -0.05], 0], [[0.80, 0.55, 0.30], 0], [[0.80, 0.60, -0.20], 0]],
      flickF: [[[0.85, 0.46, 0.24], -43], [[0.85, 0.30, 0.05], -30], [[0.85, 0.55, 0.42], -50], [[0.85, 0.12, 0.15], -40], [[0.87, 0.40, -0.10], -45]] }, DRIVE = [[[1.05, 0.42, 0.36], 4], [[1.02, 0.42, 0.55], 26], [[1.0, 0.40, 0.22], -16], [[1.05, 0.58, 0.50], 24], [[1.05, 0.15, 0.62], 28]];
    for (const clip of Object.values(CK.Clips.list).filter((c) => c.bat >= 0 && (!only.length || only.includes(c.name)))) {
      const BALLS = OF[clip.name.replace(/^bat_|_\d+$/g, '')] || DRIVE;
      const loose = /glance/.test(clip.name), plans = [Fm.none()].concat(BALLS.map(([p, a]) => Fm.fitTo(r, clip, new V3(...p), az(a), 0, Fm.none()))), n = clip.frames;
      const through = (grip) => { const got = []; for (let s = 0; s < 2; s++) {
        const A = s ? I.R : I.L, S = [], hints = [], C = new Float64Array(n * NP * NF).fill(0), hw = new V3(), chest = new Q(), e = new V3();
        for (let f = 0; f < n; f++) {
          const all = plans.map((a) => {
            const b = Fm.pose(r, clip, (f - clip.rel) / clip.fps, a), B = new V3(0, 1, 0).applyQuaternion(b.Q), N = new V3(0, 0, 1).applyQuaternion(b.Q); r.refresh(); for (const i of [A.uarm, A.farm, A.hand, I.chest, I.head]) r.ensure(i);
            const q = r.Rw[I.chest].clone().multiply(P.R0[I.chest].clone().invert()), Sh = r.Pw[A.uarm].clone(), J = r.Pw[A.farm].clone().sub(Sh), W = r.Pw[A.hand].clone().sub(Sh).normalize(); J.addScaledVector(W, -J.dot(W)); const off = J.length(); J.normalize();
            return { q, Sh, G: b.G.clone(), B, N, e: J, off, chest: r.Pw[I.chest].clone(), head: r.Pw[I.head].clone() };
          });
          // the elbow as the film has it: in the chest's axes, and less to be trusted the straighter the arm
          const film = all[0].e.clone().applyQuaternion(all[0].q.clone().invert()); hints.push({ film, off: all[0].off }); S.push(all);
          const set = (v, lead) => { M.bodyOf(v.q, v.chest, v.head); hw.copy(v.G).addScaledVector(v.B, s ? 0.06 : -0.07); M.aim(s, hw, v.B, v.N, v.Sh, M.C, e.copy(film).applyQuaternion(v.q), lead, 0, 0, 'film'); };
          const dirs = []; set(all[0], 0); for (let i = 0; i < NP; i++) { M.cost(i * 2 * Math.PI / NP, 0, true); dirs.push(M.out.e.clone().applyQuaternion(all[0].q.clone().invert())); }
          all.forEach((v, k) => { set(v, FOLLOW * Math.min(1, all[0].off / 0.10)); for (let i = 0; i < NP; i++) { const psi = k ? M.psiOf(e.copy(dirs[i]).applyQuaternion(v.q)) : i * 2 * Math.PI / NP; for (let j = 0; j < NF; j++) C[(f * NP + i) * NF + j] += Math.min(60, M.cost(psi, F0 + j * DF)) / all.length; } });
          // some way round from where the film has it is one thing; round the other side of the arm is another
          for (let i = 0; i < NP; i++) { const a = Math.max(0, Math.acos(Math.min(1, Math.max(-1, dirs[i].dot(film)))) - 0.96) * Math.min(1, all[0].off / 0.10); for (let j = 0; j < NF; j++) C[(f * NP + i) * NF + j] += 40 * a * a + (s && loose ? 0.25 : 1) * grip * (F0 + j * DF - M.LIE[s]) ** 2; }
          hints[f].dirs = dirs;
        }
        // the cheapest way through. Moving from one direction to another is paid for by the angle between them
        const best = new Float64Array(n * NP * NF).fill(BIG), from = new Int32Array(n * NP * NF).fill(-1); for (let i = 0; i < NP * NF; i++) best[i] = C[i];
        for (let f = 1; f < n; f++) { const a = hints[f - 1].dirs, b = hints[f].dirs; for (let i = 0; i < NP; i++) for (let h = -5; h <= 5; h++) { const i0 = (i + h + NP) % NP, ang = Math.acos(Math.min(1, Math.max(-1, a[i0].dot(b[i])))), m = SLOW * ang * ang * 4; for (let j = 0; j < NF; j++) for (let g = -1; g <= 1; g++) { const j0 = j + g; if (j0 < 0 || j0 >= NF) continue; const q = best[((f - 1) * NP + i0) * NF + j0] + m + SLOWF * (g * DF) ** 2 + C[(f * NP + i) * NF + j], at = (f * NP + i) * NF + j; if (q < best[at]) { best[at] = q; from[at] = i0 * NF + j0; } } } }
        let k = 0, m = BIG; for (let i = 0; i < NP * NF; i++) if (best[(n - 1) * NP * NF + i] < m) { m = best[(n - 1) * NP * NF + i]; k = i; }
        const way = new Array(n); for (let f = n - 1; f >= 0; f--) { way[f] = k; k = from[f * NP * NF + k]; }
        // off the grid and smooth
        const E = way.map((k, f) => hints[f].dirs[Math.floor(k / NF)].clone()), H = way.map((k) => F0 + (k % NF) * DF), ker = [], R = 4; for (let i = -R; i <= R; i++) ker.push(Math.exp(-i * i / (2 * 1.5 * 1.5)));
        const E2 = E.map((_, f) => { const v = new V3(); ker.forEach((w, i) => v.addScaledVector(E[Math.min(n - 1, Math.max(0, f + i - R))], w)); return v.normalize(); }), H2 = H.map((_, f) => { let v = 0, t = 0; ker.forEach((w, i) => { v += H[Math.min(n - 1, Math.max(0, f + i - R))] * w; t += w; }); return v / t; });
        got.push({ track: E2.map((v, f) => [v.x, v.y, v.z, H2[f]]), off: E2.map((v, f) => Math.acos(Math.min(1, v.dot(hints[f].film))) * 180 / Math.PI * Math.min(1, hints[f].off / 0.06)), cost: m / n });
        // how it feels to his wrists, at the ball it was played at
        const feel = E2.map((v, f) => { const w = S[f][0]; M.bodyOf(w.q, w.chest, w.head); hw.copy(w.G).addScaledVector(w.B, s ? 0.06 : -0.07); M.aim(s, hw, w.B, w.N, w.Sh, M.C, e.copy(v).applyQuaternion(w.q), 5, 0, 0, 'film'); M.cost(M.psiOf(e), H2[f], true); return [M.out.flex, M.out.dev, M.out.pro].map((x) => x * 180 / Math.PI).concat(M.out.slip * 100); }); got[s].feel = feel;
      } return got; };
      const [L, R] = through(GRIP[0]), nb = clip.bones.length, q = new Q(), turn = new Q(), Y = new V3(0, 1, 0), ease = (x) => { x = Math.min(1, Math.max(0, x)); return x * x * (3 - 2 * x); }; let most = 0;
      for (let f = 0; f < n; f++) {
        const by = (L.track[f][3] - M.LIE[0] + R.track[f][3] - M.LIE[1]) / 2 * ease((Math.abs(f - clip.rel) / clip.fps - 0.07) / 0.10), o = (f * nb + clip.bat) * 4; most = Math.max(most, Math.abs(by));
        q.set(clip.q[o], clip.q[o + 1], clip.q[o + 2], clip.q[o + 3]).normalize().multiply(turn.setFromAxisAngle(Y, by)); clip.q[o] = Math.round(q.x * 32767); clip.q[o + 1] = Math.round(q.y * 32767); clip.q[o + 2] = Math.round(q.z * 32767); clip.q[o + 3] = Math.round(q.w * 32767);
      }
      res[clip.name] = through(GRIP[1]); res[clip.name].bat = Array.from({ length: n }, (_, f) => Array.from(clip.q.subarray((f * nb + clip.bat) * 4, (f * nb + clip.bat) * 4 + 4))); res[clip.name].most = most * 180 / Math.PI;
    } return Object.fromEntries(Object.entries(res).map(([k, v]) => [k, { L: v[0], R: v[1], bat: v.bat, most: v.most }])); }, [FOLLOW, SLOW, SLOWF, GRIP, process.argv.slice(2)]);
  const j = JSON.parse(fs.readFileSync(file)), un = (s, T) => new T(Uint8Array.from(Buffer.from(s, 'base64')).buffer);
  for (const [name, { L, R, bat, most }] of Object.entries(out)) {
    const c = j.clips[name], nb = c.bones.length, q = un(c.q, Int16Array), slot = { ElbowL: 'mixamorigLeftHandThumb1', ElbowR: 'mixamorigLeftHandThumb2' };
    for (const [b, g] of [['ElbowL', L], ['ElbowR', R]]) { const k = c.bones.indexOf(b) >= 0 ? c.bones.indexOf(b) : c.bones.indexOf(slot[b]); c.bones[k] = b; g.track.forEach((v, f) => v.forEach((x, i) => { q[(f * nb + k) * 4 + i] = Math.round(Math.max(-1, Math.min(1, i === 3 ? x / 4 : x)) * 32767); })); }
    { const k = c.bones.indexOf('Bat'); bat.forEach((v, f) => v.forEach((x, i) => { q[(f * nb + k) * 4 + i] = x; })); }
    c.q = Buffer.from(q.buffer).toString('base64'); const mx = (g, i) => Math.max(...g.feel.map((x) => Math.abs(x[i]))).toFixed(0);
    console.log(name, [['left', L], ['right', R]].map(([k, g]) => `${k}: elbow ${(g.off.reduce((a, b) => a + b, 0) / g.off.length).toFixed(0)} deg from the film's (${Math.max(...g.off).toFixed(0)} at most), wrist folded ${mx(g, 0)}, leaned ${mx(g, 1)}, forearm over ${mx(g, 2)}, short by ${mx(g, 3)} cm`).join(' | '), `| the bat turned by ${most.toFixed(0)} at most`);
    if (process.env.LIST) for (let f = 0; f < c.frames; f += 4) console.log(String(f - c.rel).padStart(4), [L, R].map((g) => g.track[f].map((x) => x.toFixed(2).padStart(6)).join('') + ' |' + g.feel[f].map((x) => x.toFixed(0).padStart(5)).join('') + '  off ' + g.off[f].toFixed(0).padStart(3)).join('  ||  '));
  }
  fs.writeFileSync(file, JSON.stringify(j)); console.log(log.slice(0, 2).join(' | ') || 'written'); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1500)); process.exit(1); });
