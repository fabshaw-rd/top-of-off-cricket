// The commentary box: two recorded voices. Every line was spoken once with something in each gap, and cut there; names, sides
// and numbers were recorded on their own, as they sound at the start, in the middle and at the end of a sentence. This puts a
// line back together and plays it. The recordings (voice-1.mp3, voice-2.mp3) lie beside the page; the list of what is where
// comes from tools/voice/pack.py. With no recordings the browser's own speech carries on as before (voice.js).
(function (CK) {
  'use strict';
  const NUM = 'zero one two three four five six seven eight nine ten'.split(' '), WK = ['none'].concat(NUM.slice(1));
  const TYPE = { bat: 'name', bat2: 'name', bowl: 'name', f: 'name', team: 'team', opp: 'team', winner: 'team', who: 'team', pos: 'pos', shot: 'shot', Shot: 'Shot', Verb: 'verb', to: 'to', where: 'where', choice: 'choice', byes: 'byes', Byes: 'byes', mark: 'mark', n: 'int', kmh: 'int', need: 'int', target: 'int', runs: 'int', runsTotal: 'int', day: 'int', overs: 'int', runsw: 'runsw', score: 'score', ballsb: 'balls', leftb: 'balls', ov: 'overs', rr: 'dec', rrr: 'dec', figs: 'figs', gap: 'gap', result: 'result' };
  let D = null, at = null, state = 'none', files = [null, null], onChange = null, live = null;
  const parsed = {}, cache = new Map();

  function index() {
    if (D) return D;
    const el = document.getElementById('asset-voice'); if (!el) return null;
    try { D = JSON.parse(el.textContent); } catch (e) { return null; }
    at = {}; for (const t in D.vals) at[t] = new Map(D.vals[t].map((x, i) => [String(x).toLowerCase(), i])); at.ph = new Map(D.ph.map((x, i) => [x, i])); D.hers = new Set(D.second);
    return D;
  }
  function load(changed) {
    if (changed) onChange = changed;
    if (state !== 'none') return; if (!index() || !window.fetch || location.protocol === 'file:') { state = 'failed'; return; }
    state = 'loading';
    Promise.all(D.files.map((f, i) => fetch(f).then((r) => { if (!r.ok) throw new Error(f + ' ' + r.status); return r.arrayBuffer(); }).then((b) => { if (b.byteLength < D.bytes[i] * 0.98) throw new Error('short'); files[i] = b; })))
      .then(() => { state = 'ready'; if (onChange) onChange(); }).catch(() => { state = 'failed'; if (onChange) onChange(); });
  }

  // ---- which pieces make up a line
  const partsOf = (k, i) => { const key = k + '.' + i; if (parsed[key]) return parsed[key]; const out = []; CK.talk.BANK[k][i].split(/\{(\w+)\}/).forEach((x, j) => { if (j % 2) out.push({ s: x }); else if (x) out.push({ x }); }); const h = [...CK.talk.BANK[k][i]].reduce((q, c) => (q * 31 + c.charCodeAt(0)) % 65521, 7); if (!D.H || !D.H[k] || D.H[k][i] !== h) out.length = 0; return (parsed[key] = out); };
  function clip(v, t, c, i) { if (i === undefined || i < 0) return null; const S = D.S[v][t]; if (!S) return null; for (const q of [c, 'm', 's', 'f']) { const a = S[q]; if (a && a[i * 2 + 1]) return { v, a: a[i * 2], ms: a[i * 2 + 1] }; } return null; }
  const ph = (v, c, w) => clip(v, 'ph', c, at.ph.get(w));
  function int(v, n, a, z) {
    n = +n; if (!(n >= 0) || n !== Math.floor(n)) return [null]; const h = Math.floor(n / 100), r = n % 100, one = z === 'f' ? 'f' : a;
    if (!h) return [clip(v, 'int', one, r)]; if (h > 6) return [null]; if (!r) return [clip(v, 'whole', one, h)]; return [clip(v, 'hund', a, h), clip(v, 'int', z, r)];
  }
  function fill(v, t, x, start, end) {
    const a = start ? 's' : 'm', z = end ? 'f' : 'm', one = end ? 'f' : a, s = String(x); let m;
    switch (t) {
      case 'int': return int(v, s, a, z);
      case 'score': if (!(m = /^(\d+) (for (\d+)|without loss|all out)$/.exec(s))) return [null]; return int(v, m[1], a, 'm').concat(ph(v, z, m[3] ? 'for ' + WK[+m[3]] : m[2]));
      case 'balls': case 'overs': if (!(m = /^(\d+) (\w+)$/.exec(s))) return [null]; return int(v, m[1], a, 'm').concat(ph(v, z, m[2]));
      case 'dec': if (!(m = /^(\d+)\.(\d)$/.exec(s))) return [null]; return int(v, m[1], a, 'm').concat(ph(v, z, 'point ' + NUM[+m[2]]));
      case 'figs': if (!(m = /^(none|\d+) for (\d+)$/.exec(s))) return [null]; return [ph(v, a, (m[1] === 'none' ? 'none' : WK[+m[1]]) + ' for')].concat(int(v, m[2], 'm', z));
      case 'gap': if (s === 'level on runs') return [ph(v, z, s)]; if (!(m = /^(leading by|trailing by) (\d+)$/.exec(s))) return [null]; return [ph(v, 'm', m[1])].concat(int(v, m[2], 'm', z));
      case 'result': if (!(m = /^(.+) won by (an innings and )?(\d+) (runs?|wickets?)$/.exec(s))) return [null]; return [clip(v, 'team', a, at.team.get(m[1].toLowerCase())), ph(v, 'm', m[2] ? 'won by an innings and' : 'won by')].concat(int(v, m[3], 'm', 'm'), ph(v, z, m[4]));
      default: return [clip(v, t, one, at[t] && at[t].get(s.toLowerCase()))];
    }
  }
  // the pieces of a line, each with the silence before it; null if any of it was never recorded
  function plan(k, i, vals) {
    if (!index() || !D.L[k] || !D.L[k][i] || !CK.talk) return null;
    const P = partsOf(k, i), L = D.L[k][i], v = D.hers.has(k) ? 1 : 0, out = []; let gap = 0;
    for (let j = 0; j < P.length; j++) {
      if (P[j].x !== undefined) { const c = L[j]; if (!c) { gap = Math.max(gap, 40); continue; } out.push({ v, a: c[0], ms: c[1], gap: Math.max(gap, out.length ? c[2] : 0) }); gap = c[3]; continue; }
      const prev = j ? P[j - 1].x || '' : '', next = j + 1 < P.length ? P[j + 1].x || '' : '.', start = !j || /[.!?]\s*$/.test(prev), end = /^\s*[.!?,]/.test(next);
      const f = fill(v, TYPE[P[j].s], vals[P[j].s], start, end); for (const c of f) { if (!c) return null; out.push({ v: c.v, a: c.a, ms: c.ms, gap }); gap = 0; }
      if (end) gap = 90;
    }
    return out.length ? out : null;
  }
  const can = (k, i, vals) => { try { return state === 'ready' && !!plan(k, i, vals); } catch (e) { return false; } };

  // ---- playing it
  // decoders differ in how much silence they put first: there is a click at the front of the file to measure it by
  let late = null;
  function lag(ctx) {
    if (late !== null) return Promise.resolve(late);
    return new Promise((ok, no) => { const r = ctx.decodeAudioData(files[0].slice(0, D.frame * 6), ok, no); if (r && r.catch) r.catch(no); }).then((b) => { const x = b.getChannelData(0); let s = 0; while (s < x.length && Math.abs(x[s]) < 0.08) s++; const t = s / b.sampleRate - D.frameMs / 1000; return (late = s < x.length && t > -0.01 && t < 0.12 ? t : 0.046); }).catch(() => 0.046);
  }
  function sound(ctx, c, fresh) {
    const key = c.v + ':' + c.a; let p = fresh ? null : cache.get(key); if (p) { cache.delete(key); cache.set(key, p); return p; }
    const B = D.frame, n = Math.ceil((c.ms + 120) / D.frameMs) + 1, buf = files[c.v].slice(c.a * B, Math.min(files[c.v].byteLength, (c.a + n) * B));
    p = new Promise((ok, no) => { const r = ctx.decodeAudioData(buf, ok, no); if (r && r.catch) r.catch(no); }).then((b) => lag(ctx).then((late) => ({ b, from: D.frameMs / 1000 + late })));
    if (!fresh) cache.set(key, p); if (cache.size > 260) cache.delete(cache.keys().next().value); return p;
  }
  function lay(ctx, out, P, S, rate, t) { return S.map((s, i) => { t += P[i].gap / 1000 / rate; const n = ctx.createBufferSource(), d = P[i].ms / 1000 + 0.004; n.buffer = s.b; n.playbackRate.value = rate; n.connect(out); n.start(t, s.from, d); t += P[i].ms / 1000 / rate; return n; }); }
  // the same into a buffer, for listening back to (tools/voice/listen.js)
  function render(k, i, vals, mood) { const P = plan(k, i, vals); if (!P) return Promise.resolve(null); const rate = 1 + 0.07 * Math.max(0, (mood || 0) - 0.35), len = P.reduce((q, c) => q + (c.gap + c.ms) / 1000 / rate, 0.2), ctx = new OfflineAudioContext(1, Math.ceil(len * 24000), 24000); return Promise.all(P.map((c) => sound(ctx, c, true))).then((S) => { lay(ctx, ctx.destination, P, S, rate, 0.05); return ctx.startRendering(); }).then((b) => b.getChannelData(0)); }
  // q: a line from the box with k, i, vals. done(ok) is called when it has been said, or could not be. Returns how long it will take, or 0.
  function speak(q, done) {
    const A = CK.Audio, ctx = A && A.ctx, P = state === 'ready' && ctx && ctx.state === 'running' && q.k ? plan(q.k, q.i, q.vals) : null; if (!P) return 0;
    const rate = 1 + 0.07 * Math.max(0, (q.mood || 0) - 0.35), me = live = { src: [], out: null, off: false }; let len = 0; for (const c of P) len += (c.gap + c.ms) / 1000 / rate;
    Promise.all(P.map((c) => sound(ctx, c))).then((S) => {
      if (me.off) return; const g = me.out = ctx.createGain(); g.gain.value = 1.15 + 0.35 * (q.mood || 0); const pan = ctx.createStereoPanner ? ctx.createStereoPanner() : null; if (pan) { pan.pan.value = P[0].v ? 0.16 : -0.08; g.connect(pan); pan.connect(A.out); } else g.connect(A.out);
      me.src = lay(ctx, g, P, S, rate, ctx.currentTime + 0.03);
      const last = me.src[me.src.length - 1]; last.onended = () => { if (!me.off) { me.off = true; if (live === me) live = null; done(true); } };
    }).catch(() => { if (!me.off) { me.off = true; if (live === me) live = null; done(false); } });
    return len + 0.1;
  }
  // one of the players, through the stump microphone (n: which call). false if the recordings are not to hand
  const CALLS = ['Yes!', 'Yep, one!', 'Come on!', 'Run!', 'No! Get back!', 'Wait!', 'No!'];
  function mic(text) {
    const A = CK.Audio, ctx = A && A.ctx, i = CALLS.indexOf(text); if (state !== 'ready' || !ctx || ctx.state !== 'running' || i < 0 || live) return false; const S = D.S[0].mic, a = S && S[Math.random() < 0.5 ? 'f' : 'm']; if (!a || !a[i * 2 + 1]) return false;
    const c = { v: 0, a: a[i * 2], ms: a[i * 2 + 1], gap: 0 }; sound(ctx, c).then((s) => { const g = ctx.createGain(); g.gain.value = 0.5; g.connect(A.out); lay(ctx, g, [c], [s], 0.95 + Math.random() * 0.12, ctx.currentTime + 0.02); }).catch(() => {}); return true;
  }
  function stop() { const m = live; live = null; if (!m) return; m.off = true; if (!m.out) return; try { const c = CK.Audio.ctx, t = c.currentTime; m.out.gain.setValueAtTime(m.out.gain.value, t); m.out.gain.linearRampToValueAtTime(0, t + 0.05); m.src.forEach((s) => s.stop(t + 0.06)); } catch (e) { /* already over */ } }
  CK.Box = { load, can, plan, speak, stop, render, mic, get late() { return late; }, get state() { return state; } };
})(window.CK = window.CK || {});
