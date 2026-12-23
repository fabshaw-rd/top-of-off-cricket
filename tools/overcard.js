// The break between overs (src/ui/flow.js, OVER_TRANSITION): the cards, how long they stay, what sends them away, and that nothing
// of it is left behind. Played on a desktop, a phone on its side and a phone held upright.
// Usage: node tools/overcard.js [folder for pictures of the cards]
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
let bad = 0; const ck = (t, v, x) => { console.log((v ? 'ok   ' : 'BAD  ') + t + (x !== undefined ? '  ' + (typeof x === 'string' ? x : JSON.stringify(x)) : '')); if (!v) bad++; };
const near = (a, b, e) => Math.abs(a - b) <= e, F = 1 / 60;
// Inside the page: the game is stepped by hand, a sixtieth of a second at a time, and nothing is drawn unless it is asked for
const helpers = () => {
  const G = CK.G, W = G.world, $ = (i) => document.getElementById(i); let r = 11, d = null, at = 0, dir = 'U', loft = false; const rnd = () => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) / 16777216; };
  const raf = window.requestAnimationFrame.bind(window); window.requestAnimationFrame = () => 0;
  const T = window.T = { raf, real: W.draw, n: 0, between: () => G.flow.state === 'OVER_TRANSITION',
    pick() { const b = [...document.querySelectorAll('#panel-in button[data-id]')].find((x) => !x.disabled); if (b) b.click(); },
    step(n) { for (let i = 0; i < (n || 1); i++) { G.step(1 / 60); T.n++; } },
    // one step of a match with somebody at the controls, who does not watch the coverage
    play() {
      const s = G.sim, m = G.match; if (G.pick) T.pick();
      if (m.userBowls && s.phase === 'pre' && !G.pick) G.act('main'); if (m.userBowls && s.phase === 'runup' && s.meter.u > 0.95 && !s.meter.locked) G.act('main');
      if (m.userBats && s.phase === 'flight' && !s.shotUsed) { if (d !== s.d) { d = s.d; const c = CK.batting.contactInfo(s.dTraj, s.xs); at = c.c.t - CK.batting.T_SWING + (rnd() - 0.5) * 0.05; dir = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL'][Math.floor(rnd() * 8)]; loft = rnd() < 0.3; } if (s.t >= at) s.batInput(loft ? 'loft' : 'stroke', dir, 0, null); }
      if (G.show || G.replay) G.act('main'); if (G.ask) G.act('defend'); T.step();
    },
    toBreak(max) { let n = 0; while (T.between()) T.step(); while (!T.between() && !/IDLE|INNINGS/.test(G.flow.state) && n++ < (max || 60000)) T.play(); return T.between(); },
    look() { const e = $('h-over'); return { state: G.flow.state, card: (/oc-(\w+)/.exec(e.className) || [])[1], show: e.classList.contains('show'), hud: $('hud').classList.contains('between'), pan: !!G.view.V.pan, over: G.match.overNo, phase: G.sim.phase, tPhase: G.sim.tPhase, paused: !!G.paused }; },
    men: () => G.sim.fielders.concat(G.sim.bats).map((f) => [f.x, f.z].map((v) => +v.toFixed(3)).join()).join(' '),
    rigs: () => G.view.V.field.map((x) => [x.g.position.x, x.g.position.z].map((v) => +v.toFixed(2)).join()).join(' '),
    settle: () => { for (const a of $('h-over').getAnimations({ subtree: true })) a.finish(); } };
  W.draw = () => {};
};
const start = (page, how, set) => page.evaluate(({ how, set }) => { Object.assign(CK.G.set, { tv: 'full', replays: true, autoRun: true, difficulty: 'easy', overs: 5, crowd: 'light' }, set || {}); document.getElementById(how).click(); }, { how, set });
(async () => {
  const out = process.argv[2]; if (out) fs.mkdirSync(out, { recursive: true });
  // ---- on a desktop
  let { browser, page, log } = await open(1280, 720, { crowd: 'light' }); await page.evaluate(helpers); await start(page, 'm-bat');
  const seen = [];
  for (let k = 0; k < 4; k++) seen.push(await page.evaluate(() => {
    const G = CK.G; T.toBreak(); const o = { first: T.look(), men: T.men(), balls: document.querySelectorAll('#h-over li').length, chips: G.match.inn.overs.at(-1).chips.length, runs: G.match.inn.overs.at(-1).runs }; o.html = document.getElementById('h-over').innerHTML; let n = 1, gone = 0, moved = 0; T.step(); n++; const r0 = T.rigs();
    const was = G.world.camera.quaternion.clone(); let turn = 0, jump = 0; while (T.between() && n < 400) { T.step(); n++; if (!T.look().show && !gone) gone = n; if (T.between()) { if (T.rigs() !== r0) moved++; const a = was.angleTo(G.world.camera.quaternion); jump = Math.max(jump, a); turn += a; was.copy(G.world.camera.quaternion); } }
    return Object.assign(o, { secs: n / 60, gone: gone / 60, moved, turn: turn * 57.3, jump: jump * 57.3, after: T.look(), same: T.men() === o.men }); }));
  ck('the cards take turns: pitch map, partnership, wagon wheel, and round again', seen.map((x) => x.first.card).join() === 'map,stand,wheel,map', seen.map((x) => 'over ' + x.first.over + ' ' + x.first.card).join(', '));
  ck('each stays 2.5 s and is on its way down for the last 0.22', seen.every((x) => near(x.secs, 2.5, 2 * F) && near(x.secs - x.gone, 0.22, 2 * F)), seen.map((x) => x.secs.toFixed(2) + ' / ' + x.gone.toFixed(2)).join(', '));
  ck('the new field is out there from the first frame of it, and nobody moves until the picture is back', seen.every((x) => x.first.phase === 'pre' && x.first.tPhase === 0 && x.same && !x.moved && x.after.phase === 'pre' && x.after.tPhase === 0), seen.map((x) => x.moved));
  ck('the camera swings 10 to 25 degrees along the stands, without a jerk', seen.every((x) => x.turn > 10 && x.turn < 25 && x.jump < 0.35), seen.map((x) => x.turn.toFixed(1) + ', at most ' + x.jump.toFixed(2) + ' a frame'));
  ck('afterwards nothing of it is left', seen.every((x) => x.after.state === 'PRE_BALL' && !x.after.show && !x.after.hud && !x.after.pan));
  ck('the map has every ball of the over, with its pace, its name and what came of it', [seen[0], seen[3]].every((x) => x.balls === x.chips && x.balls >= 6 && (x.html.match(/<b>\d{2,3}<small>km\/h/g) || []).length === x.balls && (x.html.match(/<em>(No run|\d+ runs?|Four|Six|Wicket|Wide|\d+ wides|No ball[ +\d]*|\d+ (leg )?byes?)<\/em>/g) || []).length === x.balls), [seen[0], seen[3]].map((x) => x.balls));
  // the innings is over: no card
  const last = await page.evaluate(() => { const G = CK.G; let n = 0, cards = 0; while (G.flow.state !== 'INNINGS_BREAK' && n++ < 60000) { T.play(); if (T.between()) cards++; } return Object.assign(T.look(), { cards }); });
  ck('none when the over was the last of the innings', last.state === 'INNINGS_BREAK' && !last.cards && !last.show, last);
  // the other innings: he bowls now, so a bowler has to be picked when the card has gone
  await page.evaluate(() => document.querySelector('#panel-in [data-p="go"]').click()); await page.evaluate(() => T.toBreak());
  const chase = await page.evaluate(() => ({ foot: document.querySelector('#h-over footer').textContent, panel: !document.getElementById('panel').classList.contains('hidden'), lt: document.getElementById('h-lt').classList.contains('show') }));
  ck('in a chase the foot of the card has the required rate, and the old caption for it stays away', /Required rate \d/.test(chase.foot) && !chase.lt && !chase.panel, chase.foot);
  // ---- skipping it
  const press = async (key) => { await page.evaluate(() => { T.toBreak(); T.step(12); }); await page.keyboard.press(key); const a = await page.evaluate(() => T.look()); await page.evaluate(() => T.step(14)); await page.keyboard.press(key); const b = await page.evaluate(() => Object.assign(T.look(), { pick: !!CK.G.pick })); return [a.state, b.state, b.show || b.hud || b.pan, b.pick]; };
  const early = await press('KeyS'); ck('a press after 0.2 s does nothing, one after 0.45 s ends it', early[0] === 'OVER_TRANSITION' && early[1] === 'PRE_BALL' && !early[2], early);
  ck('and then he picks his bowler', early[3]);
  const quit = () => page.evaluate(() => { const G = CK.G; if (!G.paused) { if (G.pick) T.pick(); G.act('pause'); } document.querySelector('#panel-in [data-p="quit"]').click(); document.getElementById('hm-quick').click(); });
  await quit(); await start(page, 'm-bat', { overs: 20 });
  const keys = {}; for (const k of ['KeyK', 'ArrowLeft', 'Space', 'Digit7', 'Shift', 'Backspace']) { const r = await press(k); keys[k] = r[0] === 'OVER_TRANSITION' && r[1] === 'PRE_BALL'; } ck('any key will do, whatever it is for in the game', Object.values(keys).every(Boolean), keys);
  await page.evaluate(() => { T.toBreak(); T.step(40); }); await page.keyboard.press('F2'); await page.keyboard.press('Control'); const fk = await page.evaluate(() => T.look().state); ck('but not the browser’s own', fk === 'OVER_TRANSITION', fk);
  // a key that was down when it began, and is still being held
  await page.keyboard.down('KeyD'); await page.evaluate(() => { while (T.between()) T.step(); T.toBreak(); T.step(40); }); await page.keyboard.down('KeyD'); const rep = await page.evaluate(() => T.look().state); await page.keyboard.up('KeyD'); ck('a key still held down from before is not a press', rep === 'OVER_TRANSITION', rep);
  // paused in the middle
  await page.keyboard.press('Escape'); const p0 = await page.evaluate(() => { const a = T.look(); T.step(400); return [a, T.look(), +getComputedStyle(document.getElementById('h-over')).opacity]; });
  await page.keyboard.press('Escape'); const p1 = await page.evaluate(() => { const a = T.look(); let n = 0; while (T.between() && n < 400) { T.step(); n++; } return [a, n / 60, T.look()]; });
  ck('Escape pauses it, and it picks up where it was', p0[0].paused && p0[1].state === 'OVER_TRANSITION' && !p1[0].paused && p1[0].state === 'OVER_TRANSITION' && near(p1[1], 2.5 - 40 / 60, 3 * F) && p1[2].state === 'PRE_BALL', [p0[1].state, p1[1].toFixed(2)]);
  // out of it by the back door: overs simulated, the match left
  const sim = await page.evaluate(() => { const G = CK.G; T.toBreak(); T.step(20); G.act('pause'); const o0 = G.match.overNo; G.simulate('over'); const a = T.look(); T.step(5); return [a, G.match.overNo - o0]; }); ck('an over simulated from the menu in the middle of it', sim[0].state === 'PRE_BALL' && !sim[0].show && !sim[0].hud && !sim[0].pan && sim[1] === 1, sim);
  const home = await page.evaluate(() => { const G = CK.G; T.toBreak(); T.step(20); G.act('pause'); document.querySelector('#panel-in [data-p="quit"]').click(); T.step(5); return Object.assign(T.look(), { g: G.state }); }); ck('the match left in the middle of it', home.g === 'menu' && !home.show && !home.hud && !home.pan, home);
  await page.evaluate(() => document.getElementById('hm-quick').click()); await start(page, 'm-bat', { tv: 'off' });
  const off = await page.evaluate(() => { const G = CK.G; let n = 0, cards = 0; while (G.match.overNo < 1 && n++ < 60000) T.play(); while (G.match.inn.over.length < 1 && n++ < 60000) { T.play(); if (T.between()) cards++; } return cards; }); ck('none for somebody who has turned the coverage off', off === 0, off);
  // by the clock on the wall, with the game running itself: it ends by itself, and the loop never stops
  await quit(); await start(page, 'm-bat', { overs: 20 });
  const wall = await page.evaluate(async () => { const G = CK.G; T.toBreak(); const t0 = performance.now(); let last = t0, gap = 0, n = 0; const raf = T.raf;
    await new Promise((done) => { const f = () => { const now = performance.now(); gap = Math.max(gap, now - last); G.step(Math.min(0.05, (now - last) / 1000)); last = now; n++; if (T.between() && now - t0 < 6000) raf(f); else done(); }; raf(f); }); const r = { ms: Math.round(performance.now() - t0), n, gap: Math.round(gap), state: G.flow.state }; return r; });
  ck('in real time it is over in 2.5 s with the loop running all the while', wall.state === 'PRE_BALL' && near(wall.ms, 2500, 250) && wall.n > 60 && wall.gap < 250, wall);
  // how it moves
  await page.evaluate(() => { T.toBreak(); T.step(30); }); const css = await page.evaluate(() => { const s = getComputedStyle(document.getElementById('h-over')); return [s.transitionProperty, s.transitionDuration, s.transitionTimingFunction]; });
  ck('it slides and fades: transform and opacity only, 220 ms, easing out', css[0] === 'transform, opacity' && css[1] === '0.22s, 0.22s' && /ease-out/.test(css[2]), css);
  // ---- on every size of screen: clear of the score bar, on the screen, and nothing on it cut off
  const sizes = [[1920, 1080], [1280, 720], [1024, 768], [844, 390], [740, 360], [568, 320], [390, 844], [360, 640], [320, 568], [768, 1024]], fits = {};
  for (let k = 0; k < 3; k++) {
    await page.evaluate((k) => { do { while (T.between()) T.step(); T.toBreak(); } while (['map', 'stand', 'wheel'].indexOf(T.look().card) !== k); T.step(30); }, k);
    for (const [w, h] of sizes) {
      await page.setViewportSize({ width: w, height: h });
      const r = await page.evaluate(() => { T.settle(); const c = document.getElementById('h-over'), q = c.getBoundingClientRect(), s = document.querySelector('.sbar').getBoundingClientRect(), cut = []; for (const e of c.querySelectorAll('h3, li, span, b, em, svg, footer, p, ul, ol')) { const b = e.getBoundingClientRect(); if (!b.width) { cut.push('gone ' + (e.className.baseVal || e.className || e.tagName)); continue; } if (b.right > q.right + 0.5 || b.bottom > q.bottom + 0.5 || b.left < q.left - 0.5 || b.top < q.top - 0.5) cut.push(e.className || e.tagName); if (/H3|SPAN|EM/.test(e.tagName) && e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') cut.push('…' + (e.className || e.tagName) + ' ' + e.textContent.slice(0, 20)); }
        const body = c.querySelector('.oc-body').getBoundingClientRect(); for (const e of c.querySelectorAll('.oc-body > *')) { const b = e.getBoundingClientRect(); if (b.bottom > body.bottom + 0.5 || b.top < body.top - 0.5) cut.push('body ' + (e.className.baseVal || e.className || e.tagName)); }
        return { gap: s.top - q.bottom, top: q.top, side: Math.min(q.left, innerWidth - q.right), w: Math.round(q.width), h: Math.round(q.height), type: +parseFloat(getComputedStyle(c).fontSize).toFixed(1), cut }; });
      const key = w + 'x' + h; (fits[key] = fits[key] || []).push(r);
    }
    await page.setViewportSize({ width: 1280, height: 720 });
  }
  for (const k in fits) { const L = fits[k]; ck(k + ': clear of the score bar, whole, and on the screen', L.every((r) => r.gap >= 5 && r.top >= 34 && r.side >= 5 && !r.cut.length), L.map((r) => r.w + 'x' + r.h).join(' ') + ', type ' + L[0].type + 'px, ' + L[0].gap.toFixed(0) + 'px above the bar' + (L.some((r) => r.cut.length) ? ' CUT ' + JSON.stringify(L.map((r) => r.cut)) : '')); }
  ck('no errors on a desktop', !log.length, log.slice(0, 3)); await browser.close();
  // ---- on a phone, by touch, each way up
  for (const [w, h] of [[844, 390], [390, 844]]) {
    ({ browser, page, log } = await open(w, h, { touch: true, crowd: 'light' })); await page.touchscreen.tap(w / 2, 4); await page.evaluate(helpers); await start(page, 'm-bowl');
    const tap = async (x, y) => { await page.touchscreen.tap(x, y); await page.waitForTimeout(60); };
    // where the list of bowlers will be, so that a tap that went through would choose one
    const spot = await page.evaluate(() => { const b = [...document.querySelectorAll('#panel-in button[data-id]')].filter((x) => !x.disabled)[2].getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; });
    await page.evaluate(() => { T.toBreak(); T.step(12); }); await tap(...spot); const a = await page.evaluate(() => T.look()); await page.evaluate(() => { T.step(20); T.settle(); });
    const t = await page.evaluate(() => ({ touch: getComputedStyle(document.getElementById('touch')).opacity, hint: document.querySelector('.oc-skip').textContent, over: (() => { const q = document.getElementById('h-over').getBoundingClientRect(), s = document.querySelector('.sbar').getBoundingClientRect(); return s.top - q.bottom; })() }));
    if (out) { await page.evaluate(() => { CK.G.world.draw = T.real; T.step(); CK.G.world.draw = () => {}; }); await page.screenshot({ path: path.join(out, `phone ${w}x${h}.png`) }); }
    await tap(...spot); const b = await page.evaluate(() => Object.assign(T.look(), { pick: !!CK.G.pick, bowler: CK.G.match.inn.bowler, open: !document.getElementById('panel').classList.contains('hidden') }));
    ck(`${w}x${h}: a tap too soon does nothing, the next one ends it`, a.state === 'OVER_TRANSITION' && b.state === 'PRE_BALL' && !b.show && !b.hud, [a.state, b.state]); ck('and does not choose the bowler underneath it', b.pick && b.open && !b.bowler, [b.pick, b.bowler]); ck('it says so, the buttons are out of the way, and it is clear of the bar', t.hint === 'Tap to skip' && t.over >= 5, t);
    await tap(...spot); const c = await page.evaluate(() => ({ pick: !!CK.G.pick, bowler: CK.G.match.inn.bowler })); ck('the tap after that does', !c.pick && !!c.bowler, c);
    // the pause button is still the pause button
    const m = await page.evaluate(() => { T.toBreak(); T.step(30); const b = document.getElementById('h-menu').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; }); await tap(...m); const pz = await page.evaluate(() => T.look()); ck('the pause button pauses', pz.paused && pz.state === 'OVER_TRANSITION', pz.state);
    ck('no errors', !log.length, log.slice(0, 3)); await browser.close();
  }
  console.log(bad ? bad + ' BAD' : 'overcard: all ok'); process.exit(bad ? 1 : 0);
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1200)); process.exit(1); });
