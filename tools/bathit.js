// Listens to the bat (strike() in src/ui/audio.js) without a loudspeaker: every kind of contact is played into memory many times over,
// and measured. Where in the scale its energy lies, how long it lasts, how loud it is and whether it would clip.
// Usage: node tools/bathit.js [folder for .wav files]
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
let bad = 0; const ck = (t, v, x) => { console.log((v ? 'ok   ' : 'BAD  ') + t + (x !== undefined ? '  ' + x : '')); if (!v) bad++; };
const KINDS = { 'middled six': { quality: 0.97, isEdge: false, exitSpeed: 38 }, 'middled drive': { quality: 0.92, isEdge: false, exitSpeed: 27 }, 'defended': { quality: 0.95, isEdge: false, exitSpeed: 7 }, 'mistimed': { quality: 0.5, isEdge: false, exitSpeed: 22 },
  'toe end': { quality: 0.25, isEdge: false, exitSpeed: 18 }, 'thick edge': { quality: 0.1, isEdge: true, exitSpeed: 24 }, 'thin edge': { quality: 0.1, isEdge: true, exitSpeed: 34 }, 'hardest there is': { quality: 1, isEdge: false, exitSpeed: 45 } };
(async () => {
  const { browser, page, log } = await open(800, 500, { raw: true });
  const out = await page.evaluate(async (KINDS) => {
    window.requestAnimationFrame = () => 0; const SR = 48000, LEN = 0.35, AT = 0.02, res = {};
    async function render(hit, through) {
      const ac = new OfflineAudioContext(1, SR * LEN, SR), master = ac.createGain(); master.gain.value = through ? 0.9 : 1; master.connect(ac.destination); CK.strike(ac, through ? CK.limiter(ac, master) : master, hit, AT); return (await ac.startRendering()).getChannelData(0);
    }
    // energy between two frequencies, by a plain Fourier sum on a 10 Hz grid
    const N = Math.round(SR / 10), cos = new Float64Array(N), sin = new Float64Array(N); for (let i = 0; i < N; i++) { cos[i] = Math.cos(2 * Math.PI * i / N); sin[i] = Math.sin(2 * Math.PI * i / N); }
    const spectrum = (d) => { const P = []; for (let f = 40; f <= 9000; f += 20) { let a = 0, b = 0; const k = f / 10; for (let i = 0; i < d.length; i++) { const j = (i * k) % N; a += d[i] * cos[j]; b += d[i] * sin[j]; } P.push([f, a * a + b * b]); } return P; };
    const last = (d, db) => { let mx = 0; const W = 48, e = []; for (let i = 0; i + W < d.length; i += W) { let s = 0; for (let j = 0; j < W; j++) s += d[i + j] ** 2; e.push(s); mx = Math.max(mx, s); } const lim = mx * 10 ** (-db / 10); let l = 0; e.forEach((x, i) => { if (x > lim) l = i; }); const first = e.findIndex((x) => x > lim); return (l - first + 1) * W / SR * 1000; };
    for (const k in KINDS) {
      let sum = null, peak = 0, rms = 0, t20 = 0, dry = 0; const n = 60;
      for (let i = 0; i < n; i++) { const d = await render(KINDS[k], true), y = await render(KINDS[k], false); let p = 0, s = 0; for (const x of d) { p = Math.max(p, Math.abs(x)); s += x * x; } peak = Math.max(peak, p); rms += s / n; t20 += last(d, 25) / n; for (const x of y) dry = Math.max(dry, Math.abs(x)); if (i < 8) { const S = spectrum(d); sum = sum ? sum.map((v, q) => [v[0], v[1] + S[q][1]]) : S; } if (!i) res['wav:' + k] = Array.from(d, (x) => Math.round(x * 32767)); }
      const tot = sum.reduce((a, v) => a + v[1], 0), band = (a, b) => sum.filter((v) => v[0] >= a && v[0] < b).reduce((x, v) => x + v[1], 0) / tot, top = (a, b) => sum.filter((v) => v[0] >= a && v[0] < b).reduce((x, v) => v[1] > x[1] ? v : x, [0, 0])[0];
      res[k] = { peak, dry, db: 10 * Math.log10(rms), last: t20, centre: sum.reduce((a, v) => a + v[0] * v[1], 0) / tot, low: band(0, 250), wood: band(250, 700), mid: band(700, 1500), crack: band(1500, 2800), high: band(2800, 9001), under1500: band(0, 1500), top: top(250, 9001) };
    }
    res.loud = []; for (let v = 4; v <= 40; v += 6) { let s = 0; for (let i = 0; i < 24; i++) for (const x of await render({ quality: 0.95, isEdge: false, exitSpeed: v }, true)) s += x * x; res.loud.push(10 * Math.log10(s / 24)); }
    return res;
  }, KINDS);
  await browser.close();
  const pc = (x) => (100 * x).toFixed(0).padStart(3) + '%';
  console.log('                    peak  before  loudness  lasts   centre   strongest   <250   wood 250-700   700-1.5k   crack 1.5-2.8k   >2.8k');
  for (const k in KINDS) { const r = out[k]; console.log(k.padEnd(18), r.peak.toFixed(2).padStart(5), r.dry.toFixed(2).padStart(6), (r.db.toFixed(1) + ' dB').padStart(10), (r.last.toFixed(0) + ' ms').padStart(7), (r.centre.toFixed(0) + ' Hz').padStart(8), (r.top + ' Hz').padStart(9), pc(r.low).padStart(8), pc(r.wood).padStart(12), pc(r.mid).padStart(12), pc(r.crack).padStart(14), pc(r.high).padStart(11)); }
  console.log('  (* of what is above 250 Hz)');
  const six = out['middled six'], thin = out['thin edge'], thick = out['thick edge'];
  ck('a middled ball is wood first, with a crack on it and a little underneath', six.wood > 0.4 && six.crack > 0.05 && six.low > 0.02 && six.low < six.wood && six.top > 340 && six.top < 520);
  ck('an edge has nothing of the wood in it', thin.under1500 < 0.02 && thick.under1500 < 0.02 && thin.top > 2900 && thin.top < 3500, 'under 1.5 kHz: ' + pc(thin.under1500));
  ck('and is over in a third of the time', thin.last < 22 && thin.last < six.last / 2.4, thin.last.toFixed(0) + ' against ' + six.last.toFixed(0) + ' ms');
  ck('the worse it is hit the duller', out.mistimed.crack < six.crack && out['toe end'].crack < six.crack && out['toe end'].last < six.last);
  ck('the harder the louder', out.loud.every((x, i) => !i || x > out.loud[i - 1] - 0.3) && out.loud[out.loud.length - 1] - out.loud[0] > 6, out.loud.map((x) => x.toFixed(1)).join(' ') + ' dB from 4 to 40 m/s');
  ck('nothing clips', Object.keys(KINDS).every((k) => out[k].peak < 0.9), 'loudest ' + Math.max(...Object.keys(KINDS).map((k) => out[k].peak)).toFixed(2)); ck('no errors', !log.filter((l) => !/AudioContext/.test(l)).length, log.slice(0, 2).join());
  if (process.argv[2]) for (const k in KINDS) { const d = out['wav:' + k], b = Buffer.alloc(44 + d.length * 2); b.write('RIFF', 0); b.writeUInt32LE(36 + d.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(48000, 24); b.writeUInt32LE(96000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(d.length * 2, 40); d.forEach((x, i) => b.writeInt16LE(Math.max(-32768, Math.min(32767, x)), 44 + i * 2)); fs.writeFileSync(path.join(process.argv[2], k.replace(/ /g, '-') + '.wav'), b); }
  process.exit(bad ? 1 : 0);
})();
