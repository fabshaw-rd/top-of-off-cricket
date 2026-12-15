// Plays a short Test match through the real page (setup screen, toss, innings breaks, declaration, result),
// then checks that a saved match can be continued. node tools/testmatch.js [days] [dayOvers] [seed]
const { open } = require('./play.js');
(async () => {
  const [days = '1', dayOvers = '15', seed = '3'] = process.argv.slice(2);
  const { browser, page, log } = await open(960, 540, { raw: true });
  await page.evaluate((seed) => { let s = seed >>> 0; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }, +seed);
  await page.click('#s-play'); await page.click('#hm-match');
  await page.click('#u-format [data-v="test"]');
  await page.click('#u-sub1-opts [data-v="' + days + '"]'); await page.click('#u-sub2-opts [data-v="' + dayOvers + '"]');
  await page.click('#u-start'); await page.waitForTimeout(300);
  await page.click('#t-btns [data-call="T"]');
  await page.waitForFunction(() => CK.G.toss && CK.G.toss.stage === 'result', null, { timeout: 15000 });
  await page.click('#t-btns button');
  await page.waitForFunction(() => CK.G.state === 'match', null, { timeout: 5000 });
  const out = await page.evaluate(async () => {
    const G = CK.G, H = 1 / 30, notes = [];
    window.requestAnimationFrame = () => 0;
    G.world.renderer.render = () => {};
    let k = 0, t0 = null, hit = false, pressed = false, ph = '', balls = 0, declared = false, saved = null, panels = [];
    while (k++ < 400000) {
      const s = G.sim, m = G.match;
      if (m.done && document.querySelector('#panel:not(.hidden) [data-p="again"]')) break;
      if (G.pick) { const b = G.pick.find((x) => x.ok); G.act('n' + (G.pick.indexOf(b) + 1)); }
      const go = document.querySelector('#panel:not(.hidden) [data-p="go"]');
      if (go) { panels.push(document.querySelector('#panel .lede').textContent.slice(0, 150)); go.click(); }
      // once, as the batting side, declare from the pause menu
      if (!declared && m.userBats && m.canDeclare() && m.inn.balls >= 18 && s.phase === 'pre') {
        declared = true; G.act('pause');
        const d = document.querySelector('[data-p="declare"]');
        if (!d) notes.push('no declare button'); else { d.click(); document.querySelector('[data-p="declare2"]').click(); notes.push('declared at ' + m.inn.runs + '-' + m.inn.wkts); }
        continue;
      }
      G.step(H);
      if (s.phase !== ph) { if (s.phase === 'dead') { balls++; t0 = null; hit = false; pressed = false; if (balls === 20) saved = localStorage.getItem('topofoff.match'); } ph = s.phase; }
      if (m.userBats) {
        if (s.phase === 'flight' && s.dTraj && t0 === null) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); t0 = ci.c.t - CK.batting.T_SWING; }
        if (s.phase === 'flight' && t0 !== null && !hit && s.t >= t0) { hit = true; s.batInput(balls % 3 ? 'stroke' : 'loft', ['UO', 'U', 'UL', 'O', 'L'][balls % 5], 0); }
        if (s.phase === 'play' && s.touchedBat && s.t - s.hitT > 0.3 && !s.runActive && s.runs < 1 && !s.holder && !s.boundary) s.callRun();
      } else if (m.userBowls) {
        if (s.phase === 'pre' && !pressed && s.tPhase > 0.3) G.act('main');
        if (s.phase === 'runup' && !pressed && s.meter.u > 0.95) { s.bowlPress(); pressed = true; }
      }
    }
    const m = G.match;
    return { steps: k, balls, notes, panels, done: m.done, result: m.result, innings: m.innings.map((i, n) => m.inningsName(n) + ' ' + i.runs + '-' + i.wkts + (i.declared ? 'd' : '') + ' (' + m.oversText(i.balls) + ')'),
             head: (document.querySelector('#panel h2') || {}).textContent, cards: document.querySelectorAll('#panel table.card2 caption').length, saved: !!saved, savedLen: saved ? saved.length : 0, savedJson: saved,
             leftover: localStorage.getItem('topofoff.match') };
  });
  console.log(JSON.stringify({ steps: out.steps, balls: out.balls, notes: out.notes, done: out.done, result: out.result && out.result.text, head: out.head, cards: out.cards, saved: out.saved, savedLen: out.savedLen, savedClearedAtEnd: out.leftover === null }));
  console.log(out.innings.join(' | '));
  for (const p of out.panels) console.log('  panel:', p);
  // continue a saved match after a reload
  await page.evaluate((j) => { localStorage.setItem('topofoff.match', j); }, out.savedJson);
  await page.evaluate(() => sessionStorage.setItem('topofoff.keep', '1'));
  await page.reload(); await page.waitForTimeout(1500);
  await page.click('#s-play'); await page.waitForTimeout(200);
  const cont = await page.evaluate(() => { const b = document.getElementById('hm-continue'); return { shown: !b.hidden, sub: document.getElementById('hm-continue-sub').textContent }; });
  await page.click('#hm-continue'); await page.waitForTimeout(600);
  const res = await page.evaluate(() => { const G = CK.G, m = G.match; return { state: G.state, test: m.isTest, score: m.inn.runs + '-' + m.inn.wkts, balls: m.bowled, phase: G.sim.phase }; });
  console.log('continue:', JSON.stringify(cont), JSON.stringify(res));
  console.log(log.filter((l) => !/WebGL/.test(l)).length ? 'PROBLEMS ' + log.join(' | ').slice(0, 600) : 'clean console');
  await browser.close();
})();
