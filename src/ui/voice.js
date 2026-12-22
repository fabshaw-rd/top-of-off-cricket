// The commentator's voice: a short queue of lines, the recorded commentary box (box.js) or else the browser's own speech, and
// the caption strip. Speech is a bonus. Wherever the browser has no voice, or will not let it speak, the captions carry on alone.
(function (CK) {
  'use strict';
  const synth = window.speechSynthesis || null;
  const Utter = window.SpeechSynthesisUtterance || null;
  const now = () => performance.now() / 1000;
  const MODES = ['voice', 'text', 'off'];

  let mode = 'voice', muted = false;
  let voices = [], voice = null, wantName = '';
  let cur = null, queue = [], holdUntil = 0;
  let fails = 0, broken = false, retries = 0, everSpoke = false;
  let capEl = null, capUntil = 0, onChange = null;

  // ---- choosing a voice
  const NOVELTY = /^(albert|bad news|bahh|bells|boing|bubbles|cellos|deranged|good news|hysterical|jester|organ|pipe organ|superstar|trinoids|whisper|wobble|zarvox|junior|ralph|fred|kathy|princess)\b/i;
  function score(v) {
    const lang = String(v.lang || '').replace('_', '-').toLowerCase(), name = String(v.name || '');
    if (lang.slice(0, 2) !== 'en') return -100;
    let s = /^en-(gb|au|nz|in|za|ie)/.test(lang) ? 6 : lang === 'en-us' ? 3 : 2;       // cricket countries first
    if (/natural|neural|online|enhanced|premium/i.test(name)) s += 5;
    if (/google/i.test(name)) s += 2;
    if (/compact|espeak/i.test(name)) s -= 3;
    if (NOVELTY.test(name)) s -= 30;
    return s;
  }
  function loadVoices() {
    if (!synth) { if (onChange) onChange(); return; }
    let list = [];
    try { list = synth.getVoices() || []; } catch (e) { list = []; }
    voices = list.filter((v) => score(v) > -50).sort((a, b) => score(b) - score(a));
    voice = voices.find((v) => 'sys:' + v.name === wantName) || voices[0] || null;
    if (onChange) onChange();
  }

  // ---- the caption strip
  function caption(text) {
    if (!capEl) return;
    capEl.textContent = text;
    capEl.classList.add('show');
    capUntil = 0;
  }
  function hideCaption() { if (capEl) capEl.classList.remove('show'); capUntil = 0; }

  // ---- speaking
  const rateFor = (q) => 1.04 + 0.16 * (q.mood || 0);
  // how the line should be read out, where that differs from how it is written
  const forSpeech = (t) => t.replace(/…/g, '').replace(/\bLBW\b/g, 'L B W').replace(/\s+/g, ' ').trim();
  function canSpeak() { return mode === 'voice' && !muted && !!synth && !!Utter && !!voice && !broken; }
  const studio = () => !!CK.Box && !/^sys:/.test(wantName) && CK.Box.state !== 'failed';
  function cancelSynth() { if (CK.Box) CK.Box.stop(); if (synth) { try { synth.cancel(); } catch (e) { /* nothing to stop */ } } holdUntil = now() + 0.09; }

  function failed() {
    fails++;
    if (fails >= 2 && !broken) { broken = true; if (onChange) onChange(); }
  }
  function speak(q) {
    cur = q; q.start = now(); q.started = 0; q.voiced = false;
    q.est = 0.45 + q.text.split(/\s+/).length / (2.75 * rateFor(q));
    caption(q.text);
    CK.Audio.duck(true);
    if (mode === 'voice' && !muted && studio()) {               // the recorded box, or nothing: never two different voices in one match
      if (CK.Box.state !== 'ready') return;
      const len = CK.Box.speak({ k: q.kind, i: q.i, vals: q.vals, mood: q.mood }, (ok) => { if (cur !== q) return; if (ok) done(); else q.voiced = false; });
      if (len) { q.est = len; q.voiced = true; q.started = now(); q.box = true; everSpoke = true; }
      return;
    }
    if (!canSpeak()) return;
    try {
      const u = new Utter(forSpeech(q.text));
      u.voice = voice; u.lang = voice.lang; u.rate = rateFor(q); u.pitch = 1 + 0.18 * (q.mood || 0); u.volume = 1;
      u.onstart = () => { q.started = now(); fails = 0; everSpoke = true; };
      u.onend = () => { if (cur === q) done(); };
      u.onerror = (ev) => {
        if (cur !== q) return;
        if (ev && ev.error !== 'interrupted' && ev.error !== 'canceled') failed();
        q.voiced = false;                          // leave the caption up for as long as the line would have taken
      };
      q.u = u; q.voiced = true;                    // keep a reference: some browsers drop the events otherwise
      if (synth.paused) synth.resume();
      synth.speak(u);
    } catch (e) { q.voiced = false; failed(); }
  }
  function done() {
    cur = null;
    capUntil = now() + 0.8;
    pump();
  }
  function pump() {
    const t = now();
    if (cur) {
      // big news cuts in on small talk, unless the small talk is nearly finished anyway
      const big = queue.some((q) => q.pri >= 3);
      if (!big || cur.pri >= 3 || cur.start + cur.est - t < 0.7) return;
      cur = null; cancelSynth();
    }
    if (t < holdUntil) return;
    while (queue.length) {
      const q = queue.shift();
      if (t - q.at > q.ttl) continue;              // the moment has passed
      speak(q);
      return;
    }
    CK.Audio.duck(false);
  }

  // lines: one or more of { text, pri, mood, ttl } from the commentary box
  function say(lines) {
    if (!lines || mode === 'off') return;
    if (!Array.isArray(lines)) lines = [lines];
    const t = now();
    for (const l of lines) {
      if (!l || !l.text) continue;
      if (l.pri >= 3) queue = queue.filter((q) => q.pri >= 3);      // anything still waiting is old news now
      queue.push({ text: l.text, pri: l.pri || 0, mood: l.mood || 0, ttl: l.ttl || 3, at: t, kind: l.kind, i: l.i, vals: l.vals });
    }
    while (queue.length > 5) {                      // never build up a backlog: lose the least important
      let k = 0;
      for (let i = 1; i < queue.length; i++) if (queue[i].pri < queue[k].pri) k = i;
      queue.splice(k, 1);
    }
    pump();
  }

  // once a frame
  function update() {
    const t = now();
    if (cur) {
      const el = t - cur.start;
      if (!cur.voiced) { if (el > cur.est) done(); }
      else if (!cur.started) {
        if (el > 2.5) { failed(); cur.voiced = false; cancelSynth(); }        // it never began: carry on in captions
      } else if (t - cur.started > cur.est * 2 + 2.5) { cancelSynth(); done(); }  // it never said it had finished
    } else if (queue.length) pump();
    else if (capUntil && t > capUntil) hideCaption();
  }

  function hush() {
    queue.length = 0;
    if (cur) { cur = null; cancelSynth(); }
    hideCaption();
    CK.Audio.duck(false);
  }

  // ---- settings
  function setMode(m) {
    mode = MODES.indexOf(m) >= 0 ? m : 'voice';
    if (mode === 'voice' && CK.Box && CK.Box.state === 'none' && capEl) CK.Box.load(() => { loadVoices(); });
    if (mode === 'off') hush();
    else if (mode === 'text' && cur && cur.voiced) { cur.voiced = false; cancelSynth(); }
  }
  function setMuted(m) { muted = !!m; if (muted && cur && cur.voiced) { cur.voiced = false; cancelSynth(); } }
  function setVoice(name) { wantName = name || ''; loadVoices(); }
  // round the voices on offer: the commentary box first, then whatever the browser has
  function nextVoice() {
    const all = (CK.Box && CK.Box.state !== 'failed' ? [''] : []).concat(voices.map((v) => 'sys:' + v.name)); if (!all.length) return null;
    const i = studio() ? 0 : Math.max(0, all.indexOf(voice ? 'sys:' + voice.name : '')); hushVoice(); wantName = all[(i + 1) % all.length]; loadVoices();
    return wantName;
  }
  function hushVoice() { if (cur && cur.voiced) { cur.voiced = false; cancelSynth(); } }
  // what the player is actually getting, for labels: 'voice', 'text' or 'off'
  function effective() { return mode === 'off' ? 'off' : mode === 'voice' && studio() ? 'voice' : mode === 'voice' && !!synth && !!Utter && !!voice && !broken ? 'voice' : 'text'; }
  function status() {
    return { mode, effective: effective(), studio: studio(), voice: studio() ? 'commentary box' : voice ? voice.name : '', voices: voices.length + (CK.Box && CK.Box.state !== 'failed' ? 1 : 0),
             why: studio() ? '' : !synth || !Utter ? 'none' : !voices.length ? 'novoices' : broken ? 'blocked' : '' };
  }

  function init(el, changed) {
    capEl = el; onChange = changed || null;
    if (CK.Box) setTimeout(() => { if (mode === 'voice' && studio()) CK.Box.load(() => { loadVoices(); }); }, 1500);        // the recordings come in quietly behind the title screen
    if (!synth) return;
    loadVoices();
    try { synth.addEventListener('voiceschanged', loadVoices); } catch (e) { synth.onvoiceschanged = loadVoices; }
    // a browser that refused to speak before anything was pressed gets another go once the player is playing
    const again = () => { if (broken && !everSpoke && retries < 3) { retries++; broken = false; fails = 1; if (onChange) onChange(); } };
    window.addEventListener('pointerdown', again, true);
    window.addEventListener('keydown', again, true);
    window.addEventListener('pagehide', () => { try { synth.cancel(); } catch (e) { /* closing anyway */ } });
  }

  // The stump microphone: a short call from the middle, only when the commentators are quiet
  function stumpMic(text) {
    try {
      if (mode !== 'voice' || muted) return; if (studio()) { if (!cur) CK.Box.mic(text); return; }
      if (!window.speechSynthesis || speechSynthesis.speaking || speechSynthesis.pending) return;
      const u = new SpeechSynthesisUtterance(text);
      u.rate = 1.35; u.pitch = 0.9 + Math.random() * 0.5; u.volume = 0.45;
      const vs = speechSynthesis.getVoices().filter((v) => /^en/i.test(v.lang));
      if (vs.length) u.voice = vs[(Math.random() * vs.length) | 0];
      speechSynthesis.speak(u);
    } catch (e) { /* optional */ }
  }

  CK.Voice = { stumpMic, init, say, update, hush, setMode, setMuted, setVoice, nextVoice, status, MODES,
               get mode() { return mode; }, get busy() { return !!cur; } };
})(window.CK = window.CK || {});
