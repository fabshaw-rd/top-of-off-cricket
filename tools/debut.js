// The first three overs anybody plays (src/ui/debut.js): who is sent into them and who is not, every prompt in its place, both halves
// played through by key and by touch, and nothing left behind afterwards. Usage: node tools/debut.js
const { open } = require('./play.js');
let bad = 0; const ck = (t, v, x) => { console.log((v ? 'ok   ' : 'BAD  ') + t + (x !== undefined ? '  ' + JSON.stringify(x) : '')); if (!v) bad++; };
const still = () => { window.requestAnimationFrame = () => 0; const G = CK.G; G.world.draw = () => {}; const $ = (i) => document.getElementById(i);
  const T = window.T = { $, up: () => !$('panel').classList.contains('hidden'), seen: [], where: () => [G.state, G.screen, !!G.debut].join(),
    step(n, dt) { for (let i = 0; i < n; i++) { G.step(dt || 1 / 60); const e = $('h-tip'); if (!e.classList.contains('hidden')) { const t = e.querySelector('b').textContent.replace(/by [\d.]+ s/, 'by'), r = e.getBoundingClientRect(); if (!T.seen.includes(t)) T.seen.push(t); if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) T.off = t; } } },
    to(fn, max, dt) { for (let i = 0; i < (max || 4000); i++) { if (fn()) return i; T.step(1, dt); } return -1; },
    press: () => { const s = G.sim; return CK.batting.contactInfo(s.dTraj, s.xs).c.t - CK.batting.T_SWING; } }; };
const errs = (log) => log.filter((l) => !/AudioContext/.test(l));

(async () => {
  // ---- somebody new
  { const { browser, page, log } = await open(1000, 600, { raw: true, fresh: true });
    await page.evaluate(still); ck('a browser that has never seen the game goes straight in', await page.evaluate(() => T.where() === 'match,splash,true' || /^match,.*true$/.test(T.where())), await page.evaluate(() => T.where()));
    const a = await page.evaluate(() => { const G = CK.G, m = G.match, t0 = G.sim.tPhase; T.step(60); return { waits: G.sim.phase === 'pre' && G.sim.tPhase === t0, need: m.target - m.inn.runs, balls: m.totalBalls - m.inn.balls, splash: T.$('splash').classList.contains('hidden'), card: !T.$('debut').classList.contains('hidden') }; });
    ck('24 to win from 18 balls, and nobody moves until he is ready', a.waits && a.need === 24 && a.balls === 18 && a.splash && a.card, a);
    await page.evaluate(() => window.dispatchEvent(new Event('blur'))); ck('looking away before the start does not put the pause menu over it', await page.evaluate(() => !T.up() && !CK.G.paused));
    await page.keyboard.press('KeyS'); ck('S starts it', await page.evaluate(() => { T.step(20); return !CK.G.debut.waiting && CK.G.sim.tPhase > 0 && T.$('debut').classList.contains('hidden'); }));
    await page.evaluate(() => { CK.G.act('pause'); }); const p = await page.evaluate(() => T.$('panel-in').innerText); ck('the pause menu offers a way out, and no simulating', /skip the debut/i.test(p) && !/simulate/i.test(p));
    await page.evaluate(() => T.$('panel-in').querySelector('[data-p="quit"]').click()); ck('skipping goes to the menu', await page.evaluate(() => T.where() === 'menu,home,false' && !T.$('hud').classList.contains('debut')), await page.evaluate(() => T.where()));
    ck('and is remembered', /skipped/.test(await page.evaluate(() => localStorage.getItem('topofoff.debut'))));
    await page.reload(); await page.waitForFunction(() => !document.querySelector('#app.booting'), null, { polling: 100, timeout: 180000 }); await page.evaluate(still); ck('so the next visit starts at the title', await page.evaluate(() => T.where() === 'menu,splash,false'), await page.evaluate(() => T.where()));
    ck('no errors', !errs(log).length, errs(log).slice(0, 3)); await browser.close(); }

  // ---- somebody who has played before, who finds it in the menu; then the whole of it, by key and by touch
  for (const touch of [false, true]) { const { browser, page, log } = await open(touch ? 844 : 1280, touch ? 390 : 720, { raw: true, touch }), n = touch ? 'touch: ' : 'keys: ';
    if (touch) await page.evaluate(() => document.getElementById('app').dispatchEvent(new PointerEvent('pointerdown', { pointerType: 'touch', bubbles: true })));
    await page.evaluate(still); ck(n + 'saved settings: the title, not the debut', await page.evaluate(() => T.where() === 'menu,splash,false'));
    await page.evaluate(() => { document.getElementById('s-play').click(); CK.G.goTo('chal'); document.getElementById('c-debut').click(); }); ck(n + 'there it is in the academy', await page.evaluate(() => !!CK.G.debut && CK.G.debut.waiting));
    const r = await page.evaluate((touch) => { const G = CK.G, out = { balls: [], slow: [] };
      T.$('debut').click(); let guard = 0; const m0 = G.match;
      while (!T.up() && guard++ < 24) {
        T.to(() => G.sim.phase === 'flight', 3000, 1 / 60); const free = !!G.sim.d.freeHit, first = m0.inn.balls, dir = first >= 3 && !touch ? ['ArrowRight', 'ArrowLeft', 'ArrowDown'][first % 3] : '';
        if (dir) window.dispatchEvent(new KeyboardEvent('keydown', { code: dir, key: dir }));
        const f = T.to(() => G.sim.t > T.press() - 0.005, 2000, 1 / 60); out.slow.push(f); if (free) out.free = document.getElementById('h-tip').innerText; G.act(free ? 'loft' : 'main'); T.step(2); if (dir) window.dispatchEvent(new KeyboardEvent('keyup', { code: dir, key: dir }));
        T.to(() => G.sim.phase === 'play' || G.sim.phase === 'dead', 200); for (let i = 0; i < 900 && G.sim.phase === 'play'; i++) { if (i === 30 && !G.sim.d.autoRun && !G.sim.runActive && G.sim.runMargin() > 0.3) G.act('main'); T.step(1, 1 / 60); }
        T.to(() => G.sim.phase === 'pre' || T.up(), 900, 1 / 30); out.balls.push(m0.inn.runs + (m0.inn.freeHit ? '*' : '')); }
      out.after = [m0.inn.balls, m0.inn.runs, m0.done]; out.autoRun = m0.o.autoRun; out.panel1 = T.$('panel-in').innerText; out.seen1 = T.seen.slice(); T.seen.length = 0;
      T.$('panel-in').querySelector('[data-p="bowl"]').click(); const m = G.match; out.defend = [m.target - m.inn.runs, m.totalBalls - m.inn.balls, m.userBowls, G.sim.d.field, T.up()]; T.step(200); guard = 0;
      while (!T.up() && guard++ < 14) { if (guard === 2) { G.act('field'); T.step(5); out.field = G.sim.d.field; } if (guard === 4) { if (touch) G.act('effort'); else window.dispatchEvent(new KeyboardEvent('keydown', { code: 'ShiftLeft', key: 'Shift' })); T.step(20); }
        G.act('main'); T.to(() => G.sim.meter.u > 0.955, 3000, 1 / 240); G.act('main'); T.step(1); if (guard === 4) { out.effort = G.sim.meter.effort; if (!touch) window.dispatchEvent(new KeyboardEvent('keyup', { code: 'ShiftLeft', key: 'Shift' })); } T.to(() => G.sim.phase === 'dead', 6000); T.to(() => G.sim.phase === 'pre' || T.up(), 900, 1 / 30); T.step(3); }
      out.seen2 = T.seen.slice(); out.panel2 = T.$('panel-in').innerText; out.off = T.off; const last = T.$('panel-in').querySelector('[data-p="last"]');
      if (last) { last.click(); out.last = [G.match === m0, G.match.totalBalls - G.match.inn.balls, G.sim.d.autoRun]; guard = 0; while (!T.up() && guard++ < 14) { T.to(() => G.sim.phase === 'flight' && G.sim.t > T.press() - 0.005, 6000); G.act('main'); T.to(() => G.sim.phase === 'dead', 6000); T.to(() => G.sim.phase === 'pre' || T.up(), 900, 1 / 30); } out.panel3 = T.$('panel-in').innerText; }
      out.saved = ['debut', 'match', 'records', 'achieve', 'academy'].map((k) => localStorage.getItem('topofoff.' + k)); T.$('panel-in').querySelector('[data-p="play"]').click(); T.step(5); out.end = T.where(); out.cls = T.$('hud').className;
      T.$('m-bat').click(); T.step(10); out.next = [G.match.o.overs, !!G.debut, T.$('hud').classList.contains('debut'), T.$('h-tip').classList.contains('hidden')]; return out; }, touch);
    const has = (l, ...w) => w.every((x) => l.some((t) => t.startsWith(x)));
    ck(n + 'over 1: the ring, when to go, how it was' + (touch ? ', and where to put it' : ''), has(r.seen1, '24 from 18', 'It will land here', 'Now', 'Right on time') && (!touch || has(r.seen1, 'Hit it where')), r.seen1);
    ck(n + 'the first ball comes slowest', r.slow[0] > r.slow[1] && r.slow[1] > r.slow[5], r.slow); ck(n + 'over 2: his own calls, a no-ball, a free hit to loft', !r.autoRun && has(r.seen1, 'You call the runs', 'No ball', 'Free hit') && /D|Loft/.test(r.free || ''), r.free);
    ck(n + 'the change comes after two overs, or sooner if he is home', r.after[0] === 12 || r.after[2], [r.after, r.balls.join(' ')]); ck(n + 'over 3: ten to defend from six balls, field up', r.defend.join() === '10,6,true,attack,false', r.defend);
    ck(n + 'aim, release, one field change, the effort ball', has(r.seen2, 'Aim here', 'Let go in the green', 'Send some men back', 'Balanced field', 'Something extra') && r.field === 'balanced' && r.effort, r.seen2);
    ck(n + 'every prompt on the screen', !r.off, r.off); if (r.last) ck(n + 'the chase waited for him, and can be finished', r.last.join() === 'true,6,false' && /Won|Lost/i.test(r.panel3), [r.last, r.panel3.replace(/\s+/g, ' ').slice(0, 90)]);
    ck(n + 'kept: that he has played it, and nothing else', /"defend":/.test(r.saved[0]) && !r.saved[1] && !r.saved[2] && !r.saved[3] && !r.saved[4], r.saved); ck(n + 'then a match of his own, with none of it left over', r.end === 'menu,quick,false' && r.next.slice(1).join() === 'false,false,true', [r.end, r.next]); ck(n + 'no errors', !errs(log).length, errs(log).slice(0, 3)); await browser.close(); }
  console.log(bad ? bad + ' BAD' : 'all ok'); process.exit(bad ? 1 : 0);
})();
