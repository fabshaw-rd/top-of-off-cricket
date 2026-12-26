// Single points that burn: looks through the frames of a match, as they are before the lens, for any point far brighter than what is round it, or that is no
// number at all, on the grass or the men (the lamps and screens are above them).      node tools/sparks.js [frames] [skip] [how many steps between looks]    BOWL=1 NIGHT=1 GROUND=key
const { open } = require('./play.js');
(async () => {
  const N = +(process.argv[2] || 300), skip = +(process.argv[3] || 0), every = +(process.argv[4] || 3);
  const { browser, page, log } = await open(640, 360, { crowd: 'off', raw: true, init: () => { let s = 4242; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; } }); await page.waitForTimeout(2500);
  const r = await page.evaluate(async ({ N, skip, every, night, bowl, ground }) => {
    let open_ = false; const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => (open_ ? raf(f) : 0); const G = CK.G, W = G.world, R = W.renderer; Object.assign(G.set, { tv: 'full', replays: false, autoRun: true, difficulty: 'easy', overs: 5 }); W.setQuality('high', true); document.getElementById(bowl ? 'm-bowl' : 'm-bat').click(); await new Promise((q) => setTimeout(q, 1200)); if (ground) W.setGround(CK.GROUNDS.find((g) => g.key === ground)); W.setConditions('sunny', night);
    const draw = W.draw, out = []; let last = null, seen = 0; const half = (h) => { const s = h >> 15 ? -1 : 1, e = (h >> 10) & 31, f = h & 1023; return e === 31 ? (f ? NaN : s * Infinity) : e ? s * Math.pow(2, e - 15) * (1 + f / 1024) : s * Math.pow(2, -14) * f / 1024; };
    const t0 = performance.now(); let D = null; const DIR = ['UO', 'O', 'UL', 'L', 'U', 'DO']; let b = 0, at = 9; W.draw = () => {}; for (let i = 0; i < skip; i++) G.step(1 / 60);
    for (let k = 0; k < N; k++) {
      for (let i = 0; i < every; i++) { const s = G.sim; W.draw = i === every - 1 ? (c, o) => { last = [c, o]; draw(c, o); } : () => {}; if (!document.getElementById('panel').classList.contains('hidden')) { const g = [...document.querySelectorAll('#panel button')].filter((x) => !x.disabled); (g.find((x) => x.dataset.p === 'go') || g[0]).click(); }
        if (!bowl && s.phase === 'flight' && !s.shotUsed && s.dTraj) { if (s.d !== D) { D = s.d; b++; const ci = CK.batting.contactInfo(s.dTraj, s.xs); at = ci && ci.c ? ci.c.t - 0.15 : 9; } if (s.t >= at) s.batInput('stroke', DIR[b % 6], 0); } G.step(1 / 60); }
      const T = W.lens.targets.main, w = T.width, h = T.height, px = await (open_ = true, R.readRenderTargetPixelsAsync(T, 0, 0, w, h)), f = px instanceof Uint16Array ? half : (x) => x; seen++; open_ = false;
      const hot = []; for (let i = 0; i < w * h; i++) for (let c = 0; c < 3; c++) { const v = px[i * 4 + c]; if (px instanceof Uint16Array ? (v & 0x7fff) > 0x4B00 : !(v < 14)) { hot.push([i % w, i / w | 0, [0, 1, 2].map((q) => +f(px[i * 4 + q]).toFixed(2))]); break; } }
      if (hot.length && hot.length < 60) { out.push({ k, at: skip + k * every, n: hot.length, hot: hot.slice(0, 4), w, h, phase: G.sim.phase }); }
      if (out.length > 14 || performance.now() - t0 > 200000) break;
    } return { out, seen }; }, { N, skip, every, night: !!+(process.env.NIGHT || 0), bowl: !!process.env.BOWL, ground: process.env.GROUND }).catch((e) => ({ err: e.message.slice(0, 500) }));
  if (r.err) console.log('FAILED', r.err); else { for (const o of r.out) console.log(JSON.stringify(o)); console.log(r.seen, 'frames looked at,', r.out.length, 'with sparks', log.slice(0, 3)); } await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 600)); process.exit(1); });
