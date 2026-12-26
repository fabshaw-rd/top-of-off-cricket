// The game as it is played, picture after picture: does anything flicker, jump or go through anything? Plays some balls with the cameras of a
// match and keeps a run of frames, and measures how much one frame differs from the next where nothing should be moving.
//   node tools/strip.js folder [balls] [every nth frame] [w] [h]       CAM=tv|behind|side...  NIGHT=1  GROUND=key  BOWL=1: the user bowls
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
(async () => {
  const out = process.argv[2], balls = +(process.argv[3] || 2), nth = +(process.argv[4] || 6), w = +(process.argv[5] || 640), h = +(process.argv[6] || 360); fs.mkdirSync(out, { recursive: true }); for (const f of fs.readdirSync(out)) fs.unlinkSync(path.join(out, f));
  const { browser, page, log } = await open(w, h, { crowd: 'full', raw: true, init: () => { let s = 4242; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; } }); await page.waitForTimeout(2500);
  const n = await page.evaluate(async ({ cam, night, ground, bowl }) => {
    window.requestAnimationFrame = () => 0; const G = CK.G, W = G.world; Object.assign(G.set, { tv: 'full', replays: true, autoRun: true, difficulty: 'easy', overs: 5 }); if (cam) G.set.cam = G.cam = cam; W.setQuality('high', true);
    document.getElementById(bowl ? 'm-bowl' : 'm-bat').click(); await new Promise((q) => setTimeout(q, 1500)); if (ground) { W.setGround(CK.GROUNDS.find((g) => g.key === ground)); await new Promise((q) => setTimeout(q, 2500)); } if (night !== undefined) W.setConditions(night ? 'sunny' : 'sunny', !!night);
    window.__draw = W.draw; window.__k = 0; window.__balls = 0; window.__d = null; const DIR = ['UO', 'O', 'UL', 'L', 'U', 'DO'];
    // frames: how many to go on; the last one is drawn
    window.__go = (frames) => { const s0 = G.sim; W.draw = () => {}; for (let i = 0; i < frames; i++) { const s = G.sim; if (i === frames - 1) W.draw = window.__draw; if (!document.getElementById('panel').classList.contains('hidden')) { const b = [...document.querySelectorAll('#panel button')].filter((x) => !x.disabled), g = b.find((x) => x.dataset.p === 'go') || b[0]; if (g) g.click(); }
      if (G.userBats !== false && s.phase === 'flight' && !s.shotUsed && s.dTraj) { if (s.d !== window.__d) { window.__d = s.d; window.__balls++; const ci = CK.batting.contactInfo(s.dTraj, s.xs); window.__at = ci && ci.c ? ci.c.t - 0.15 : 9; } if (s.t >= window.__at) s.batInput('stroke', DIR[window.__balls % DIR.length], 0); }
      G.step(1 / 60); } void s0; const c = W.camera; return [G.sim.phase, window.__balls, +G.sim.t.toFixed(2), c.position.toArray().map((x) => +x.toFixed(2)).join(), +c.fov.toFixed(1)]; };
    return 1; }, { cam: process.env.CAM, night: process.env.NIGHT === undefined ? undefined : +process.env.NIGHT, ground: process.env.GROUND, bowl: !!process.env.BOWL });
  void n; const rows = []; let i = 0, last = null; const t0 = Date.now();
  while (i < 900 && Date.now() - t0 < +(process.env.MAX || 240) * 1000) { const r = await page.evaluate((k) => window.__go(k), nth); if (r[1] > balls) break; await page.screenshot({ path: path.join(out, String(i).padStart(4, '0') + '.jpg'), type: 'jpeg', quality: 86 }); rows.push(r); if (last && last[0] !== r[0]) console.log(i, r.join(' ')); last = r; i++; }
  fs.writeFileSync(path.join(out, 'rows.json'), JSON.stringify(rows)); console.log(i, 'pictures', log.slice(0, 4)); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
