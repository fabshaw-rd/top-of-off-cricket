// Exercises simulate, challenges, nets, replays and reviews through the real page. node tools/features.js
const { open } = require('./play.js');
const fs = require('fs'), path = require('path');
(async () => {
  const { browser, page, log } = await open(1100, 620, { raw: true });
  await page.evaluate(() => { let s = 12345; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; });
  const out = await page.evaluate(async () => {
    const G = CK.G, H = 1 / 30, R = {}, pics = {};
    window.requestAnimationFrame = () => 0;
    const real = G.world.renderer.render.bind(G.world.renderer);
    G.world.renderer.render = () => {};
    const grab = (name) => { G.world.renderer.render = real; G.step(0.0001); pics[name] = document.getElementById('gl').toDataURL('image/jpeg', 0.8); G.world.renderer.render = () => {}; };
    const click = (sel) => { const e = document.querySelector(sel); if (!e) throw new Error('no ' + sel); e.click(); };
    const text = (sel) => (document.querySelector(sel) || {}).textContent || '';
    // play balls: how = 'none' | 'hit'. stop(s, m) ends the loop.
    const play = (how, stop, max) => {
      let k = 0, t0 = null, hit = false, pressed = false, ph = '', balls = 0;
      while (k++ < (max || 200000)) {
        const s = G.sim, m = G.match;
        if (stop(s, m, balls)) return balls;
        if (G.pick) { const b = G.pick.find((x) => x.ok); G.act('n' + (G.pick.indexOf(b) + 1)); }
        G.step(H);
        if (s.phase !== ph) { if (s.phase === 'dead') { balls++; t0 = null; hit = false; pressed = false; } ph = s.phase; }
        if (G.replay || G.ask) continue;
        if (m.userBats) {
          if (s.phase === 'flight' && s.dTraj && t0 === null) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); t0 = ci.c.t - CK.batting.T_SWING; }
          if (how === 'hit' && s.phase === 'flight' && t0 !== null && !hit && s.t >= t0) { hit = true; s.batInput(balls % 2 ? 'loft' : 'stroke', ['UO', 'U', 'UL'][balls % 3], 0); }
          if (s.phase === 'play' && s.touchedBat && s.t - s.hitT > 0.3 && !s.runActive && s.runs < 1 && !s.holder && !s.boundary) s.callRun();
        } else if (m.userBowls) {
          if (s.phase === 'pre' && !pressed && s.tPhase > 0.3) G.act('main');
          if (s.phase === 'runup' && !pressed && s.meter.u > 0.95) { s.bowlPress(); pressed = true; }
        }
      }
      return balls;
    };
    try {
      // ---- challenges sheet and a challenge
      click('#s-play'); click('#hm-chal');
      R.challenges = document.querySelectorAll('#c-list button').length;
      click('#c-list [data-k="lastover"]');
      R.ch = { need: G.match.chase(), striker: G.match.inn.bat[G.match.inn.striker].name, wkts: G.match.inn.wkts, note: text('#h-note') };
      play('hit', () => !!document.querySelector('#panel:not(.hidden) [data-p="again"]'), 60000);
      R.ch.head = text('#panel h2'); R.ch.score = G.match.inn.runs + '-' + G.match.inn.wkts; R.ch.done = localStorage.getItem('topofoff.done');
      click('#panel [data-p="list"]');
      R.ch.back = G.screen;
      // ---- nets
      click('#c-nets [data-v="fast"]'); click('#c-nets-go');
      play('hit', (s, m, b) => b >= 8, 60000);
      for (let i = 0; i < 60; i++) G.step(H);
      R.nets = { note: text('#h-note'), wkts: G.match.inn.wkts, balls: G.match.inn.balls, bowler: G.match.bowlerPlayer() && G.match.bowlerPlayer().bowl.type };
      G.act('pause'); R.nets.simOffered = !!document.querySelector('[data-p="sim"]'); click('#panel [data-p="quit"]');
      // ---- a quick match: simulate
      click('#hm-quick'); click('#m-overs [data-v="5"]'); click('#m-bat');
      for (let i = 0; i < 10; i++) G.step(H);
      G.act('sim'); R.sim = { offered: document.querySelectorAll('[data-p="sim"]').length };
      click('[data-p="sim"][data-m="over"]');
      R.sim.afterOver = G.match.inn.balls; R.sim.phase = G.sim.phase; R.sim.toast = text('#h-toast');
      for (let i = 0; i < 10; i++) G.step(H);
      G.act('sim'); click('[data-p="sim"][data-m="wicket"]'); R.sim.afterWicket = G.match.inn.wkts + ' wkts, ' + G.match.inn.balls + ' balls';
      for (let i = 0; i < 10; i++) G.step(H);
      if (G.match.cur === 0 && !document.querySelector('#panel:not(.hidden) [data-p="go"]')) { G.act('sim'); click('[data-p="sim"][data-m="innings"]'); }       // (nobody may have got out: then the innings is over already)
      R.sim.inningsPanel = text('#panel h2'); R.sim.first = G.match.innings[0].runs + '-' + G.match.innings[0].wkts + ' (' + G.match.innings[0].balls + ')';
      click('#panel [data-p="go"]');
      // ---- second innings: the user bowls. Play until a replay and a review prompt have both been seen.
      let sawReplay = 0, sawAsk = 0, sawTrack = 0, asked = '';
      play('none', (s, m) => {
        if (G.replay && !sawReplay && G.replay.t > G.replay.from + 0.5) { sawReplay = 1; R.replay = { cam: G.replay.cam, title: G.replay.title, len: +(G.replay.to - G.replay.from).toFixed(1), snaps: G.rec.snaps.length, badge: !document.getElementById('h-replay').classList.contains('hidden') }; grab('replay'); }
        if (G.ask && !sawAsk) { sawAsk = 1; asked = text('#h-ask p'); grab('ask'); G.act('review'); }
        if (G.replay && G.replay.frozen && G.replay.post > 3.1 && !sawTrack) { sawTrack = 1; R.track = { drs: text('#h-drs'), title: G.replay.title }; grab('track'); }
        return m.done || (sawReplay && sawTrack);
      }, 400000);
      R.review = { asked, sawAsk, reviews: G.match.inn.reviews, done: G.match.done, score: G.match.inn.runs + '-' + G.match.inn.wkts };
    } catch (e) { R.error = String(e && e.stack || e).slice(0, 400); }
    R.state = G.state; R.screen = G.screen;
    return { R, pics };
  });
  const dir = path.join(__dirname, '..', 'shots');
  for (const k in out.pics) fs.writeFileSync(path.join(dir, 'feat_' + k + '.jpg'), Buffer.from(out.pics[k].split(',')[1], 'base64'));
  console.log(JSON.stringify(out.R, null, 1));
  console.log(log.filter((l) => !/WebGL/.test(l)).length ? 'PROBLEMS ' + log.join(' | ').slice(0, 700) : 'clean console');
  await browser.close();
})();
