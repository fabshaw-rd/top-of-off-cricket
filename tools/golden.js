// Has a change that should change nothing changed something? Plays through the whole game on a stepped clock with seeded luck,
// every screen and every kind of match, and takes the fingerprint of all there is to see: ball, camera, every bone of every
// figure, score bar, panels, captions. Record before the change, compare after it:
//   node tools/golden.js write /tmp/before.txt      ... change ...      node tools/golden.js check /tmp/before.txt [parts]
// A third argument plays only some of the parts (screens,bat,bowl,toss,...). TRACE=/tmp/x.txt also writes down what was seen, line by line.
const { open } = require('./play.js'), fs = require('fs');
(async () => {
  const [mode = 'write', file = '/tmp/golden.txt', only = ''] = process.argv.slice(2);
  // nothing moves by itself: no frames, and luck that is the same every time
  const init = () => { let s = 12345; window.__seed = (n) => { s = n >>> 0; }; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; window.requestAnimationFrame = () => 0; };
  const { browser, page, log } = await open(1100, 640, Object.assign({ crowd: 'off', init, raw: true }, process.env.PAGE ? { url: 'file://' + require('path').resolve(process.env.PAGE) } : {}));       // PAGE: another build than dist/index.html
  const [out, trace, soft] = await page.evaluate(([only, tracing]) => {
    const trace = [];
    const G = CK.G, $ = (id) => document.getElementById(id), lines = []; G.world.draw = () => {}; G.world.renderer.render = () => {};
    // our own clock, for everything that asks the time or wants to be called later
    let now = 1e6, timers = [], id = 1; performance.now = () => now; Date.now = () => 1.7e12 + now; window.setTimeout = (fn, ms) => { timers.push({ id, at: now + (ms || 0), fn }); return id++; }; window.clearTimeout = (k) => { timers = timers.filter((t) => t.id !== k); };
    const pass = (ms) => { now += ms; for (;;) { const t = timers.filter((x) => x.at <= now).sort((a, b) => a.at - b.at || a.id - b.id)[0]; if (!t) break; timers.splice(timers.indexOf(t), 1); t.fn(); } };
    // fingerprints
    const F64 = new Float64Array(1), U8 = new Uint8Array(F64.buffer); let h = 2166136261;
    const num = (x) => { F64[0] = x === undefined || x === null ? -7 : +x; for (let i = 0; i < 8; i++) h = Math.imul(h ^ U8[i], 16777619); };
    const txt = (t) => { for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); };
    // How everybody stands and where the camera is go down as one sum a frame, each part with a weight of its own, and are compared with a
    // little room to spare: another version of three.js rounds a turn differently in the seventh place. (q and -q are the same turn)
    let sum = 0, wt = 1; const soft = [], part = (x) => { wt = (Math.imul(wt, 48271) >>> 0) % 2147483647 || 1; sum += x * (0.5 + (wt & 1023) / 1024) * (wt & 1024 ? 1 : -1); };
    const bones = (r) => { if (!r || !r.g) return; part(r.g.position.x); part(r.g.position.z); part(Math.sin(r.g.rotation.y)); part(Math.cos(r.g.rotation.y)); if (r.bones) for (const b of r.bones) { const q = b.quaternion; part(q.x * q.w); part(q.y * q.w); part(q.z * q.w); part(q.x * q.y); } };
    let fr = 0, was = ''; const seen = new Set(), ways = {};
    const look = () => {
      const s = G.sim, c = G.world.camera, V = G.view.V, b = s && s.ball; fr++; txt(G.state); if (!s) return; txt(s.phase); num(s.t); num(s.tPhase); num(b.x); num(b.y); num(b.z); sum = 0; wt = 1; part(c.position.x); part(c.position.y); part(c.position.z); part(c.quaternion.x * c.quaternion.w); part(c.quaternion.y * c.quaternion.w); part(c.fov);
      if (V.bats) V.bats.forEach(bones); if (fr % 6 === 0 && V.field) V.field.forEach(bones); soft.push(+sum.toFixed(5));
      if (fr % 5 === 0) { txt($('hud').className); txt($('hud').textContent); txt($('panel').className); txt($('cap') ? $('cap').textContent : ''); if (!$('panel').classList.contains('hidden')) txt($('panel-in').innerHTML); }
      if (tracing) trace.push([fr, G.state, s.phase, s.t.toFixed(4), b.x.toFixed(4), c.position.x.toFixed(5), c.fov.toFixed(3), $('hud').className, $('panel').className, $('cap') ? $('cap').textContent : '', (h >>> 0).toString(16)].join(' | '));
      if (G.flow && G.flow.state !== was) { const k = was + '>' + G.flow.state; ways[k] = (ways[k] || 0) + 1; was = G.flow.state; }
      seen.add(G.state + ':' + s.phase + (G.replay ? ':replay' : '') + (G.ask ? ':ask' : '') + (G.show ? ':show' : '') + (G.paused ? ':paused' : ''));
    };
    const mark = (what) => { const m = G.match; if (tracing) trace.push('== ' + what, JSON.stringify(m), $('hud').textContent, ...[...document.querySelectorAll('.sheet, #toss, #splash, #panel')].filter((e) => !e.classList.contains('hidden')).map((e) => e.id + ' ' + e.innerHTML)); txt(JSON.stringify(m)); for (const e of document.querySelectorAll('.sheet, #toss, #splash, #panel')) if (!e.classList.contains('hidden')) txt(e.id + e.innerHTML); lines.push(what + ' | ' + G.state + ' ' + (m ? m.innings.map((i) => i.runs + '-' + i.wkts + '(' + i.balls + ')').join(' ') : '') + ' f' + fr + ' ' + (h >>> 0).toString(16)); };
    const step = (dt = 1 / 30) => { pass(dt * 1000); G.step(dt); look(); }, run = (n) => { for (let i = 0; i < n; i++) step(); };
    let sd = 1; const rnd = () => { sd = (Math.imul(sd, 1103515245) + 12345) >>> 0; return (sd >>> 8) / 16777216; }, click = (q) => { const e = typeof q === 'string' ? document.querySelector(q) : q; if (!e) throw new Error('no ' + q); e.click(); }, panel = () => ($('panel').classList.contains('hidden') ? '' : $('panel-in').textContent), press = (a) => { pass(7); G.act(a); };
    const fresh = (n) => { __seed(n); sd = n; timers = []; };
    const dirs = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL', null];
    // plays whatever is on until `until()` says stop, or a match is over; answers every panel
    function play(until, most) {
      let shotAt = -1, pressAt = 0.95, k = 0, over = false;
      while (k++ < most) {
        const s = G.sim, m = G.match, t = panel();
        if (t) {
          if (/stops play|Innings/.test(t)) click('#panel-in [data-p="go"]');
          else if (/Who bowls/.test(t)) { const bs = [...document.querySelectorAll('#panel-in button[data-id]')].filter((b) => !b.disabled); click(bs[Math.floor(rnd() * bs.length)]); }
          else if (/Set the field/.test(t)) click('#panel-in [data-p="done"]');
          else if (/Paused/.test(t)) click('#panel-in [data-p="resume"]');
          else { over = true; break; }
          continue;
        }
        if (until && until()) break;
        if (G.ask) { if (rnd() < 0.05) press(rnd() < 0.6 ? 'review' : 'main'); }
        else if (G.replay || G.show) { if (rnd() < 0.004) press('main'); }
        else if (m.userBats) {
          if (s.phase === 'flight' && !s.shotUsed) {
            if (shotAt < 0) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); shotAt = rnd() < 0.12 ? 99 : ci.c.t - 0.15 + (rnd() - 0.5) * 0.14; }
            if (s.t >= shotAt) { const d = dirs[Math.floor(rnd() * dirs.length)], a = rnd(); if (a < 0.2) press('main'); else if (a < 0.3) press('sweep'); else s.batInput(a < 0.7 ? 'stroke' : a < 0.9 ? 'loft' : d ? 'push' : 'defend', d, 0); }
          } else if (s.phase === 'play') { if (rnd() < 0.03) press('main'); if (rnd() < 0.004) press('defend'); }
          else if (s.phase === 'pre') { shotAt = -1; if (rnd() < 0.2) s.moveStance(rnd() < 0.5 ? -1 : 1, 0.03); } else if (s.phase === 'runup' && rnd() < 0.002) press('step');
        } else if (m.userBowls) {
          if (s.phase === 'pre') { if (rnd() < 0.3) s.aimMove(rnd() - 0.5, rnd() - 0.5, 0.2); if (rnd() < 0.1) press('n' + (1 + Math.floor(rnd() * 5))); if (rnd() < 0.04) press('field'); if (rnd() < 0.02) press('sweep'); if (rnd() < 0.01) press('edit'); else if (rnd() < 0.1) { press('main'); pressAt = 0.86 + rnd() * 0.2; } }
          else if (s.phase === 'runup' && s.meter.u >= pressAt) press('main');
        }
        if (rnd() < 0.0006) press('pause'); if (rnd() < 0.0006) press('camera');
        step();
      }
      if (k >= most) lines.push('   (still going after ' + most + ' frames)'); return over;
    }
    const home = () => { for (let i = 0; i < 4 && G.state !== 'menu'; i++) { if (!panel()) press('pause'); const q = ['quit', 'list', 'menu', 'again'].map((x) => document.querySelector('#panel-in [data-p="' + x + '"]')).find(Boolean); if (q && panel()) q.click(); run(3); } run(5); };
    const top = () => { if (G.state !== 'menu') home(); for (const q of ['m-back', 'u-back', 'g-back', 'tr-back', 'rec-back', 'lg-back', 'cr-back', 'c-back', 'ed-back']) if (G.screen !== 'home' && !$(q).closest('.sheet').classList.contains('hidden')) click('#' + q); };
    const done = () => /won|lost|drawn|tied|complete/i.test(panel()) && !/Innings|Paused/.test(panel()), between = () => play(() => G.sim.phase === 'pre' && !G.pick && !G.show && !G.replay && !G.ask, 9000);
    const skip = (what) => { if (!done()) between(); if (done()) return; press('pause'); const q = document.querySelector('#panel-in [data-m="' + what + '"]'); if (q) q.click(); else click('#panel-in [data-p="resume"]'); run(30); };
    const toss = (call, first) => { run(5); click('#t-btns [data-call="' + call + '"]'); run(120); document.querySelector('#t-btns [data-bat="' + first + '"], #t-btns [data-go]').click(); };
    const parts = {
      screens() {
        click('#s-play'); mark('home'); for (const [a, b] of [['hm-quick', 'm-back'], ['hm-match', 'u-back'], ['hm-settings', 'g-back'], ['hm-tour', 'tr-back'], ['hm-rec', 'rec-back'], ['hm-league', 'lg-back'], ['hm-career', 'cr-back'], ['hm-chal', 'c-back'], ['hm-editor', 'ed-back']]) { click('#' + a); run(8); mark(a); click('#' + b); run(2); }
        click('#hm-help'); mark('help'); click('#panel-in [data-p="back"]'); click('#hm-match'); for (const f of ['odi', 'test', 'short', 't20']) { click('#u-format [data-v="' + f + '"]'); mark('format ' + f); } for (const g of ['harbour', 'fort', 'standard']) { click('#u-ground [data-v="' + g + '"]'); run(4); mark('ground ' + g); } click('#u-weather [data-v="random"]'); click('#u-back');
        click('#hm-settings'); for (const q of ['#g-close [data-v="big"]', '#g-close [data-v="full"]', '#g-mic [data-v="0"]', '#g-mic [data-v="1"]', '#g-voice']) click(q); mark('settings'); click('#g-back'); click('#hm-rec'); for (const t of ['bat', 'bowl', 'records', 'ach']) { click('#rec-body [data-t="' + t + '"]'); mark('records ' + t); } click('#rec-back');
        click('#hm-editor'); click('#ed-body [data-k="NED"]'); $('ed-name').value = 'Lowlands'; click('#ed-save'); mark('editor'); click('#ed-body [data-k="NED"]'); click('#ed-reset'); click('#ed-back'); run(400); mark('demo');
      },
      bat() { click('#hm-quick'); click('#m-overs [data-v="2"]'); click('#m-diff [data-v="medium"]'); click('#m-bat'); play(null, 60000); mark('bat first'); const q = document.querySelector('[data-p="hl"]'); if (q) { q.click(); run(400); while (G.replay && fr < 1e6) { press('main'); step(); } mark('highlights'); } home(); mark('home again'); },
      bowl() { click('#hm-quick'); click('#m-overs [data-v="2"]'); click('#m-diff [data-v="hard"]'); click('#m-pitch [data-v="dusty"]'); click('#m-bowl'); play(null, 60000); mark('bowl first'); home(); mark('home'); },
      toss() { click('#hm-match'); click('#u-format [data-v="odi"]'); click('#u-weather [data-v="overcast"]'); click('#u-time [data-v="1"]'); click('#u-start'); run(30); mark('walk out'); toss('H', 1); mark('toss'); play(() => G.match.inn.balls >= 7, 20000); mark('odi'); between(); press('pause'); mark('paused'); for (const p of ['gfx', 'back', 'help', 'back', 'talk', 'talk', 'talk', 'cam']) click('#panel-in [data-p="' + p + '"]'); mark('pause menu'); click('#panel-in [data-p="sim"][data-m="five"]'); run(20); mark('five overs simulated'); skip('innings'); mark('innings simulated'); play(() => G.match.cur === 1 && G.match.inn.balls >= 5, 20000); mark('chase'); home(); },
      resume() { click('#hm-quick'); click('#m-diff [data-v="easy"]'); click('#m-overs [data-v="5"]'); click('#m-bat'); play(() => G.match.inn.balls >= 8, 20000); mark('Club'); home(); click('#hm-continue'); mark('picked up'); play(() => G.match.inn.balls >= 13, 20000); mark('and on'); home(); },
      test() { click('#hm-match'); click('#u-format [data-v="test"]'); click('#u-sub1-opts [data-v="1"]'); click('#u-sub2-opts [data-v="15"]'); click('#u-start'); toss('T', 1); play(() => G.match.inn.balls >= 4, 20000); for (let i = 0; i < 9 && !done(); i++) { between(); if (i === 1 && G.match.userBats && !done()) { press('pause'); const d = document.querySelector('[data-p="declare"]'); if (d) { d.click(); document.querySelector('[data-p="declare2"]').click(); mark('declared'); } else click('#panel-in [data-p="resume"]'); } skip(i % 3 ? 'innings' : 'wicket'); mark('test ' + i); } home(); },
      nets() { click('#hm-chal'); click('#c-nets-go'); play(() => G.nets && G.nets.balls >= 8, 20000); mark('nets'); home(); click('#hm-chal'); click('#c-list button:nth-child(1)'); play(null, 30000); mark('challenge'); home(); if (G.screen !== 'chal') { top(); click('#hm-chal'); } mark('lessons'); click('#c-acad button'); play(null, 9000); mark('lesson'); home(); top(); },
      tour() { click('#hm-tour'); click('#tr-start'); mark('draw'); click('#tr-play'); toss('H', 0); play(() => G.match.inn.balls >= 3, 20000); mark('tour match'); for (let i = 0; i < 8 && !done(); i++) skip('innings'); mark('tour result'); home(); if (G.screen !== 'tour') { top(); click('#hm-tour'); } for (let i = 0; i < 5 && $('tr-sim'); i++) { click('#tr-sim'); } mark('tour table'); top(); },
      league() { click('#hm-league'); click('#lg-start'); mark('draft'); click('#dr-pool button'); mark('first pick'); click('#dr-auto'); mark('drafted'); click('#lg-squad'); mark('squad'); click('#lg-sqback'); for (let i = 0; i < 9 && $('lg-sim'); i++) click('#lg-sim'); mark('league done'); top(); },
      career() { click('#hm-career'); click('#cr-role [data-v="all"]'); click('#cr-ov [data-v="5"]'); click('#cr-start'); mark('player'); click('#cr-play'); run(5); mark('fixture'); toss('H', 1); play(null, 60000); mark('career match'); home(); if (G.screen !== 'career') { top(); click('#hm-career'); } mark('after'); top(); },
      rain() { click('#hm-match'); click('#u-format [data-v="t20"]'); click('#u-weather [data-v="overcast"]'); click('#u-start'); toss('H', 1); between(); G._t.rainBreak({ overs: 12, lost: 8, target: 0 }, () => {}); run(120); mark('rain'); if (panel()) click('#panel-in [data-p="go"]'); run(60); mark('sun'); home(); },
    };
    let n = 1; for (const k in parts) { n++; if (only && !only.split(',').includes(k) && k !== 'screens') continue; fresh(n * 1000); try { parts[k](); } catch (e) { lines.push(k + ' FAILED ' + (e.stack || e).split('\n').slice(0, 4).join(' / ')); try { top(); } catch (e2) { /* whatever */ } } }
    lines.push('errors in the frame loop: ' + G.errors); lines.push('seen: ' + [...seen].sort().join(' ')); lines.push('from state to state: ' + Object.keys(ways).filter((k) => k[0] !== '>').sort().map((k) => k + ' ' + ways[k]).join(', ')); return [lines, trace, soft];
  }, [only, !!process.env.TRACE]); if (process.env.TRACE) fs.writeFileSync(process.env.TRACE, trace.join('\n'));
  await browser.close(); out.push(log.length ? 'CONSOLE PROBLEMS: ' + log.join(' / ').slice(0, 900) : 'clean console');
  if (mode === 'write') { fs.writeFileSync(file, out.join('\n')); fs.writeFileSync(file + '.soft', soft.join('\n')); console.log(out.join('\n')); return; }
  const was = fs.readFileSync(file, 'utf8').split('\n'); let at = 0; while (at < was.length && was[at] === out[at]) at++;
  fs.writeFileSync(file + '.now', soft.join('\n')); const old = fs.existsSync(file + '.soft') ? fs.readFileSync(file + '.soft', 'utf8').split('\n').map(Number) : [], gaps = soft.map((v, i) => Math.abs(v - old[i])), off = gaps.findIndex((g) => !(g < 0.01)), worst = Math.max(0, ...gaps.filter((g) => g === g));
  console.log(`bodies and cameras: ${soft.length} frames against ${old.length}, the furthest apart ${worst.toFixed(5)}` + (off < 0 ? '' : `, first more than a hair apart in frame ${off + 1} (${old[off]} and ${soft[off]}), ${gaps.filter((g) => !(g < 0.01)).length} such frames`)); if (off >= 0) process.exitCode = 1;
  if (at === was.length && at === out.length) console.log(`the same in all ${was.length} places: ${/f(\d+) \w+$/.exec(was.filter((l) => / f\d+ \w+$/.test(l)).pop())[1]} frames`);
  else { console.log(`the same in ${at} places, then:\n  was  ${was[at]}\n  now  ${out[at]}\n${out.slice(at + 1, at + 4).join('\n')}\n${out.slice(-3).join('\n')}`); process.exit(1); }
})().catch((e) => { console.log('FAILED', e.message.slice(0, 900)); process.exit(1); });
