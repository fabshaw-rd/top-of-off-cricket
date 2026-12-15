// Plays whole matches at high speed with random inputs, with rendering stubbed out, to shake out runtime errors.
const { open, shot, state } = require('./play.js');
(async () => {
  const matches = +(process.argv[2] || 3);
  const { browser, page, log } = await open(1100, 640);
  const res = await page.evaluate(async (matches) => {
    const G = CK.G, out = [], rnd = Math.random;
    const realRender = G.world.renderer.render.bind(G.world.renderer);
    G.world.renderer.render = () => {};
    // every posed skeleton must stay finite and sensible: watch for broken rotations and limbs flung far from the body
    let bad = 0, posed = 0, far = 0, firstBad = '';
    if (CK.HumanRig) {
      const orig = CK.HumanRig.prototype.apply;
      CK.HumanRig.prototype.apply = function (p) {
        orig.call(this, p); posed++;
        for (const b of this.bones) { const q = b.quaternion; if (!(q.x * 0 === 0 && q.y * 0 === 0 && q.z * 0 === 0 && q.w * 0 === 0) || !(b.position.x * 0 === 0)) { bad++; if (!firstBad) firstBad = b.name + ' ' + JSON.stringify(p); break; } }
        if (!(this.eL.length() < 3.5 && this.eR.length() < 3.5)) far++;
      };
    }
    const $ = (id) => document.getElementById(id);
    const dirs = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL', null];
    // demo first
    for (let i = 0; i < 9000; i++) G.step(1 / 30);
    out.push('demo ok: ' + G.match.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')').join(' | '));
    for (let k = 0; k < matches; k++) {
      $('m-overs').querySelectorAll('button')[k % 3].click();
      $('m-diff').querySelectorAll('button')[k % 3].click();
      $('m-pitch').querySelectorAll('button')[(k + 1) % 3].click();
      if (k % 2) $('m-autorun').click();
      $(k % 2 ? 'm-bowl' : 'm-bat').click();
      let guard = 0, shotAt = -1, pressAt = 0;
      while (guard++ < 400000) {
        const s = G.sim, m = G.match;
        const ptxt = $('panel').classList.contains('hidden') ? '' : $('panel-in').textContent;
        if (ptxt) {
          if (/Who bowls/.test(ptxt)) { const bs = [...$('panel-in').querySelectorAll('button[data-id]')].filter((b) => !b.disabled); bs[Math.floor(rnd() * bs.length)].click(); }
          else if (/Innings/.test(ptxt)) $('panel-in').querySelector('[data-p="go"]').click();
          else if (/won|lost|tied/i.test(ptxt)) { out.push('match ' + k + ': ' + m.result.text + ' :: ' + m.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')').join(' | ')); $('panel-in').querySelector('[data-p="again"]').click(); break; }
          else if (/Paused/.test(ptxt)) $('panel-in').querySelector('[data-p="resume"]').click();
          else if (/How to/.test(ptxt)) $('panel-in').querySelector('[data-p="back"]').click();
          continue;
        }
        if (m.userBats) {
          if (s.phase === 'flight' && !s.shotUsed) {
            if (shotAt < 0) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); shotAt = rnd() < 0.12 ? 99 : ci.c.t - 0.15 + (rnd() - 0.5) * 0.16; }
            if (s.t >= shotAt) { const d = dirs[Math.floor(rnd() * dirs.length)]; const a = ['main', 'loft', 'defend'][Math.floor(rnd() * 3)]; s.batInput(a === 'main' ? 'stroke' : a === 'loft' ? 'loft' : d ? 'push' : 'defend', d, 0); }
          } else if (s.phase === 'play') { if (rnd() < 0.02) G.act('main'); if (rnd() < 0.003) G.act('defend'); }
          else if (s.phase === 'pre') { shotAt = -1; if (rnd() < 0.2) s.moveStance(rnd() < 0.5 ? -1 : 1, 0.03); }
        } else if (m.userBowls) {
          if (s.phase === 'pre') {
            if (rnd() < 0.3) s.aimMove(rnd() - 0.5, rnd() - 0.5, 0.2);
            if (rnd() < 0.1) G.act('n' + (1 + Math.floor(rnd() * 5)));
            if (rnd() < 0.05) G.act('field');
            if (rnd() < 0.1) { G.act('main'); pressAt = 0.86 + rnd() * 0.24; }
          } else if (s.phase === 'runup' && s.meter.u >= pressAt) G.act('main');
        }
        if (rnd() < 0.0004) G.act('pause');
        if (rnd() < 0.0004) G.act('camera');
        G.step(1 / 30);
      }
      if (guard >= 400000) { out.push('match ' + k + ' did not finish: ' + G.sim.phase + ' ' + JSON.stringify(m.innings.map((x) => x.runs + '-' + x.wkts + '(' + x.balls + ')'))); break; }
      // back at the menu
      for (let i = 0; i < 200; i++) G.step(1 / 30);
    }
    G.world.renderer.render = realRender;
    out.push('errors caught by the frame loop: ' + G.errors);
    out.push('skeleton poses checked: ' + posed + ', broken: ' + bad + ', hands out of range: ' + far + (firstBad ? ' first: ' + firstBad.slice(0, 300) : ''));
    return out;
  }, matches);
  console.log(res.join('\n'));
  await page.waitForTimeout(500); await shot(page, 'after_fuzz');
  await browser.close();
  console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.length : 'clean console');
})();
