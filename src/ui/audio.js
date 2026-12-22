// Sound, synthesised with Web Audio so the page needs no audio files.
(function (CK) {
  'use strict';
  let ctx = null, master = null, crowdGain = null, crowdFilter = null, duckGain = null, noiseBuf = null, muted = false, ducked = false;

  function init() {
    try {
      if (ctx) { if (ctx.state === 'suspended') ctx.resume().catch(() => {}); return; }
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      ctx = new AC();
      master = ctx.createGain(); master.gain.value = muted ? 0 : 0.9; master.connect(ctx.destination);
      noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let last = 0;
      for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; last = (last + 0.035 * w) / 1.035; d[i] = last * 3 + w * 0.1; }
      const src = ctx.createBufferSource(); src.buffer = noiseBuf; src.loop = true;
      crowdFilter = ctx.createBiquadFilter(); crowdFilter.type = 'bandpass'; crowdFilter.frequency.value = 480; crowdFilter.Q.value = 0.45;
      crowdGain = ctx.createGain(); crowdGain.gain.value = 0.09;
      duckGain = ctx.createGain(); duckGain.gain.value = ducked ? 0.42 : 1;
      src.connect(crowdFilter); crowdFilter.connect(crowdGain); crowdGain.connect(duckGain); duckGain.connect(master);
      src.start();
    } catch (e) { ctx = null; }
  }

  function burst(freq, q, dur, gain, delay) {
    if (!ctx) return;
    try {
      const t = ctx.currentTime + (delay || 0);
      const src = ctx.createBufferSource(); src.buffer = noiseBuf;
      const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
      const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      src.connect(f); f.connect(g); g.connect(master);
      src.start(t, Math.random() * 1.5, dur + 0.05);
    } catch (e) { /* sound is optional */ }
  }
  function tone(f0, f1, dur, gain, type, delay) {
    if (!ctx) return;
    try {
      const t = ctx.currentTime + (delay || 0);
      const o = ctx.createOscillator(); o.type = type || 'sine';
      o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
      const g = ctx.createGain(); g.gain.setValueAtTime(gain, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.03);
    } catch (e) { /* sound is optional */ }
  }
  function swell(amount, hold) {
    if (!ctx) return;
    try {
      const t = ctx.currentTime, g = crowdGain.gain, f = crowdFilter.frequency;
      g.cancelScheduledValues(t); f.cancelScheduledValues(t);
      g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(0.09 + amount, t + 0.22);
      g.setValueAtTime(0.09 + amount, t + 0.22 + hold); g.linearRampToValueAtTime(0.09, t + 0.22 + hold + 2.2);
      f.setValueAtTime(f.value, t); f.linearRampToValueAtTime(480 + amount * 1100, t + 0.25);
      f.setValueAtTime(480 + amount * 1100, t + 0.25 + hold); f.linearRampToValueAtTime(480, t + 0.25 + hold + 2.2);
    } catch (e) { /* sound is optional */ }
  }

  // a struck piece of willow: a click of noise and a few wooden modes that die away fast; the middle rings, the edge rattles
  function wood(q, edge) {
    if (!ctx) return;
    try {
      const t = ctx.currentTime;
      const modes = edge ? [[2900, 0.03], [4100, 0.02]] : [[820, 0.11], [1460, 0.07], [2350, 0.045], [330, 0.09]];
      for (const [f, d] of modes) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.setValueAtTime(f * (0.97 + 0.06 * Math.random()), t);
        const g = ctx.createGain(); g.gain.setValueAtTime((0.12 + 0.5 * q) * (edge ? 0.5 : 1), t); g.gain.exponentialRampToValueAtTime(0.0005, t + d * (0.6 + q));
        o.connect(g); g.connect(master); o.start(t); o.stop(t + d * 2 + 0.05);
      }
    } catch (e) { /* sound is optional */ }
  }
  // the stands: claps, a drum, an air horn
  function clap(n, gap, gain, delay) { for (let i = 0; i < n; i++) burst(1700 + Math.random() * 600, 1.4, 0.03, gain * (0.7 + 0.3 * Math.random()), (delay || 0) + i * gap + Math.random() * 0.02); }
  function drum(t0, f, g) { tone(f, f * 0.55, 0.22, g, 'sine', t0); burst(180, 0.9, 0.05, g * 0.5, t0); }

  const fx = {
    bat(q) { burst(1500, 1.1, 0.04, 0.35 + 0.5 * q); wood(q, false); },
    edgeBat() { wood(0.4, true); burst(3400, 3, 0.03, 0.45); },
    // the dhol behind the bowler's arm after a boundary in the short game
    drums() { const p = [0, 0.18, 0.36, 0.5, 0.72, 0.9, 1.08, 1.22, 1.44, 1.62, 1.8, 1.94, 2.16, 2.34, 2.52, 2.66]; p.forEach((t, i) => drum(t, i % 4 === 3 ? 92 : 130, i % 2 ? 0.25 : 0.38)); clap(20, 0.18, 0.18, 0.1); },
    horn() { for (const f of [233, 294, 349]) tone(f, f * 0.99, 0.9, 0.06, 'sawtooth'); },
    applause() { clap(40, 0.07, 0.14, 0); clap(30, 0.09, 0.1, 0.4); },
    chant() { [0, 0.45, 0.9, 1.6, 2.05, 2.5].forEach((t) => clap(3, 0.11, 0.2, t)); },
    edge() { burst(3400, 3, 0.03, 0.5); },
    bounce() { tone(150, 70, 0.07, 0.22, 'sine'); burst(520, 0.9, 0.035, 0.14); },
    pad() { tone(120, 55, 0.09, 0.4, 'sine'); burst(700, 0.8, 0.04, 0.25); },
    stumps() { for (let i = 0; i < 4; i++) { burst(900 + i * 320, 7, 0.06, 0.8, i * 0.035); tone(520 - i * 60, 240, 0.05, 0.16, 'square', i * 0.035); } },
    take() { burst(850, 0.9, 0.045, 0.3); },
    click() { tone(620, 520, 0.045, 0.1, 'square'); },
    cheer(big) { swell(big ? 0.5 : 0.26, big ? 2.4 : 1.1); },
    ooh() { swell(0.13, 0.45); },
    // a wipe going by: air, rising and falling away, with a thump behind it
    whoosh() {
      if (!ctx) return;
      try {
        const t = ctx.currentTime, src = ctx.createBufferSource(); src.buffer = noiseBuf; const f = ctx.createBiquadFilter(), g = ctx.createGain(); f.type = 'bandpass'; f.Q.value = 1.1;
        f.frequency.setValueAtTime(320, t); f.frequency.exponentialRampToValueAtTime(2600, t + 0.34); f.frequency.exponentialRampToValueAtTime(380, t + 0.95);
        g.gain.setValueAtTime(0.001, t); g.gain.exponentialRampToValueAtTime(0.32, t + 0.30); g.gain.exponentialRampToValueAtTime(0.001, t + 0.95);
        src.connect(f); f.connect(g); g.connect(master); src.start(t, Math.random(), 1.0); tone(95, 42, 0.32, 0.28, 'sine', 0.34);
      } catch (e) { /* sound is optional */ }
    },
    release() { burst(260, 0.7, 0.09, 0.1); },
  };
  // The crowd drops back while the commentator is talking, and comes up again after.
  function duck(on) {
    if (on === ducked) return;
    ducked = on;
    if (!ctx || !duckGain) return;
    try {
      const t = ctx.currentTime, g = duckGain.gain;
      g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(on ? 0.42 : 1, t + (on ? 0.18 : 0.6));
    } catch (e) { /* sound is optional */ }
  }
  function play(name, a) { if (ctx && !muted && fx[name]) fx[name](a); }
  function setMuted(m) { muted = m; if (master) master.gain.value = m ? 0 : 0.9; }

  CK.Audio = { init, play, setMuted, duck, get ctx() { return ctx; }, get out() { return master; }, get muted() { return muted; } };
})(window.CK = window.CK || {});
