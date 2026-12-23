// Plays a few overs on a stepped clock with a stand-in speech engine, and prints what the commentator
// said against what was happening. node tools/talktest.js [bat|bowl] [balls] [seed] [mode]
const { open } = require('./play.js');
const INIT = `(() => {
  let T = 0, manual = false;
  const real = performance.now.bind(performance);
  performance.now = () => (manual ? T : real());
  const log = [], pending = []; let current = null;
  class U { constructor(t) { this.text = t; this.rate = 1; this.pitch = 1; this.volume = 1; } }
  const synth = {
    paused: false,
    getVoices: () => [{ name: 'Zarvox', lang: 'en-US' }, { name: 'Test US', lang: 'en-US' }, { name: 'Deutsch', lang: 'de-DE' }, { name: 'Test UK', lang: 'en-GB' }],
    addEventListener() {}, resume() {},
    speak(u) { pending.push(u); },
    cancel() { if (current) { log.push({ t: T, ev: 'cut', text: current.u.text }); current = null; } pending.length = 0; },
  };
  window.__speech = { log, get T() { return T; }, advance(ms) {
    T += ms;
    if (current && T >= current.end) { const c = current; current = null; log.push({ t: T, ev: 'end', text: c.u.text }); if (c.u.onend) c.u.onend({}); }
    if (!current && pending.length) { const u = pending.shift(); const dur = 250 + u.text.split(/\\s+/).length / (2.9 * u.rate) * 1000; current = { u, end: T + 150 + dur }; log.push({ t: T + 150, ev: 'start', text: u.text, voice: u.voice && u.voice.name, rate: u.rate }); if (u.onstart) u.onstart({}); }
  }, takeOver() { T = real(); manual = true; } };
  Object.defineProperty(window, 'speechSynthesis', { value: synth, configurable: true });
  window.SpeechSynthesisUtterance = U;
})();`;
(async () => {
  const [mode = 'bat', balls = '12', seed = '5', talk = 'voice'] = process.argv.slice(2);
  const { browser, page, log } = await open(1280, 720, { init: INIT });
  await page.evaluate((seed) => { window.requestAnimationFrame = () => 0; let s = seed >>> 0; Math.random = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }, +seed);
  await page.evaluate((talk) => { CK.G.set.talk = talk; CK.Voice.setMode(talk); CK.G.set.overs = 2; }, talk);
  await page.evaluate(() => { CK.G.world.draw = () => {}; window.__speech.takeOver(); });            // (nobody is watching)
  await page.click(mode === 'bowl' ? '#m-bowl' : '#m-bat');
  const out = await page.evaluate(async ({ mode, balls }) => {
    const G = CK.G, H = 1 / 60, S = window.__speech, tl = [], asked = [];
    const T0 = S.T;
    document.getElementById('hud').style.display = 'none';
    const say0 = CK.Voice.say;
    CK.Voice.say = (l) => { const a = Array.isArray(l) ? l : l ? [l] : []; for (const x of a) asked.push({ t: S.T, text: x.text, pri: x.pri, kind: x.kind }); return say0(l); };
    const mark = (what) => tl.push({ t: S.T, what });
    const step = () => { S.advance(1000 / 60); G.step(H); };
    const cap = document.getElementById('cap'); let capLog = [], capWas = '';
    let done = 0, k = 0, t0 = null, hit = false, ph = '', pressed = false, pick = 0;
    const types = ['stroke', 'stroke', 'loft', 'stroke', 'defend', 'none', 'stroke', 'loft'], dirs = ['UO', 'U', 'UL', 'O', null, 'L', 'UO', 'U'];
    while (done < +balls && k++ < 60 * 60 * 6) {
      const s = G.sim, m = G.match;
      if (G.pick) { const b = G.pick.find((x) => x.ok); G.act('n' + (G.pick.indexOf(b) + 1)); }
      const pan = document.querySelector('#panel:not(.hidden) [data-p="go"], #panel:not(.hidden) [data-p="again"]');
      if (pan) { mark('PANEL ' + pan.textContent); if (pan.dataset.p === 'again') break; pan.click(); }
      step();
      const c = cap.classList.contains('show') ? cap.textContent : '';
      if (c !== capWas) { capWas = c; capLog.push({ t: S.T, c }); }
      if (s.phase !== ph) {
        if (s.phase === 'runup') mark('--- ball ' + m.oversText(m.inn.balls) + ' runs in');
        if (s.phase === 'flight') mark('released');
        if (s.phase === 'dead' && s.outcome) { const o = s.outcome; mark('dead: ' + (o.wicket ? 'OUT ' + o.wicket.how : o.boundary ? o.boundary : o.total + ' run(s)') + (o.shot ? ' [' + o.shot.shot + ', ' + o.shot.kind + ']' : ' [left]')); done++; t0 = null; hit = false; pressed = false; pick++; }
        ph = s.phase;
      }
      if (m.userBats) {
        if (s.phase === 'flight' && s.dTraj && t0 === null) { const ci = CK.batting.contactInfo(s.dTraj, s.xs); t0 = ci.c.t - CK.batting.T_SWING; }
        if (s.phase === 'flight' && t0 !== null && !hit && s.t >= t0) { hit = true; const ty = types[pick % 8]; if (ty !== 'none') s.batInput(ty, dirs[pick % 8], 0); }
        if (s.phase === 'play' && s.touchedBat && s.t - s.hitT > 0.3 && !s.runActive && s.runs < 1 && !s.holder && !s.boundary) s.callRun();
      } else if (m.userBowls) {
        if (s.phase === 'pre' && !pressed && s.tPhase > 1.2) { G.act('main'); }
        if (s.phase === 'runup' && !pressed && s.meter.u > 0.95) { s.bowlPress(); pressed = true; }
      }
    }
    for (let i = 0; i < 240; i++) step();
    return { tl, asked, speech: S.log, capLog, st: CK.Voice.status() };
  }, { mode, balls });
  const rows = [];
  for (const e of out.tl) rows.push([e.t, '   ' + e.what]);
  for (const e of out.speech) if (e.ev !== 'end') rows.push([e.t, (e.ev === 'cut' ? '      ✂ cut: ' : '      🔊 ') + e.text]);
  rows.sort((a, b) => a[0] - b[0]);
  const t00 = rows.length ? rows[0][0] : 0;
  for (const r of rows) console.log(((r[0] - t00) / 1000).toFixed(1).padStart(6), r[1]);
  const started = out.speech.filter((e) => e.ev === 'start'), cuts = out.speech.filter((e) => e.ev === 'cut');
  const spokenSet = new Set(started.map((e) => e.text.replace(/L B W/g, 'LBW')));
  const dropped = out.asked.filter((a) => !spokenSet.has(a.text.replace(/…/g, '').trim()));
  const total = out.tl.length ? (out.tl[out.tl.length - 1].t - out.tl[0].t) / 1000 : 1;
  let talkT = 0; for (const e of out.speech) { if (e.ev === 'end' || e.ev === 'cut') { const s = [...started].reverse().find((x) => x.text === e.text && x.t <= e.t); if (s) talkT += e.t - s.t; } }
  console.log(`\nasked ${out.asked.length}, spoken ${started.length}, cut ${cuts.length}, never said ${dropped.length} (${dropped.filter((d) => d.pri >= 3).length} of them big news)`);
  console.log('never said:', dropped.map((d) => d.kind).join(', '));
  console.log(`talking ${(100 * talkT / 1000 / total).toFixed(0)}% of ${total.toFixed(0)} s; voice ${started[0] && started[0].voice}; captions shown ${out.capLog.filter((c) => c.c).length}; status ${JSON.stringify(out.st)}`);
  console.log(log.length ? 'PROBLEMS ' + log.length + ': ' + log.join(' | ').slice(0, 300) : 'clean console');
  await browser.close();
})();
