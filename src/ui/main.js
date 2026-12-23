// Ties everything together: menu, match flow, input, and the frame loop.
(function (CK) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const TEAMS = CK.teams.TEAMS, Hud = CK.Hud, Sound = CK.Audio, Input = CK.Input, FLD = CK.fielding, Voice = CK.Voice;
  const Talk = new CK.Commentator(null, CK.Box);
  const { clamp } = CK.util;
  const OVERS = [2, 5, 10, 20];
  const PITCHES = [['green', 'Green top'], ['flat', 'Flat deck'], ['dusty', 'Dust bowl']];
  const LEVELS = [['easy', 'Club'], ['medium', 'First class'], ['hard', 'International']];
  const DAY_OVERS = [15, 30, 45, 90];
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  const G = {
    state: 'menu',             // 'menu' (a demo match plays behind it) or 'match'
    paused: false, match: null, sim: null, world: null, view: null,
    after: 0, afterFn: null, deadHandled: false, frozen: false,
    screen: 'splash', toss: null, replay: null, ask: null, challenge: null, nets: null, reviewed: false,
    set: { team: 'PAK', opp: 'AUS', overs: 5, difficulty: 'medium', pitch: 'flat', autoRun: false, sound: true, camBat: 'tv', camBowl: 'tv', camV: 0, talk: 'voice', voiceName: '',
           format: 't20', shortOvers: 5, days: 3, dayOvers: 30, crowd: '', replays: true, netsType: 'mixed', fielding: 'auto', weather: 'sunny', night: false, ground: 'standard', players: 1, tv: 'full' },
    last: null, pick: null, mem: null, errors: 0, coach: { bat: false, bowl: false },
  };
  let lastT = 0;
  // The one place where chance comes in from outside: a new seed for a new match, tournament or league. Everything that happens in
  // it follows from that and from what the player does. (Which close-up is shown between balls is nobody's business but the view's.)
  const newSeed = () => ((Math.random() * 4294967295) >>> 0) || 1;
  const newSim = (m, more) => new CK.Sim(Object.assign({ rng: m.rng, ground: m.o.ground || 'standard', pitch: m.pitch, diff: m.simDiff() }, more));

  function loadSettings() {
    let j0 = null; try { const j = j0 = JSON.parse(CK.ls.getItem('topofoff.settings') || 'null'); if (j && typeof j === 'object') Object.assign(G.set, j); } catch (e) { /* no storage */ }
    delete G.set.broadcast;                                   // the old two-way camera switch
    // the broadcast camera took over as the one you start with: anyone on the old starting angle moves to it, once
    if (!(G.set.camV >= 2)) { G.newCam = !!j0; if (G.set.camBat === 'behind' || G.set.camBat === 'front') G.set.camBat = 'tv'; if (G.set.camBowl === 'behind') G.set.camBowl = 'tv'; G.set.camV = 2; }
    if (!TEAMS.find((t) => t.key === G.set.team)) G.set.team = 'PAK';
    if (!TEAMS.find((t) => t.key === G.set.opp) || G.set.opp === G.set.team) G.set.opp = G.set.team === 'AUS' ? 'IND' : 'AUS';
    if (G.set.closeUps === false) G.set.tv = 'off'; delete G.set.closeUps;                    // (it used to be on or off)
    if (['full', 'big', 'off'].indexOf(G.set.tv) < 0) G.set.tv = 'full';
    if (OVERS.indexOf(G.set.overs) < 0) G.set.overs = 5;
    if (Voice.MODES.indexOf(G.set.talk) < 0) G.set.talk = 'voice';
    if (!CK.FORMATS[G.set.format]) G.set.format = 't20';
    if ([2, 5, 10].indexOf(G.set.shortOvers) < 0) G.set.shortOvers = 5;
    if (!(G.set.days >= 1 && G.set.days <= 5)) G.set.days = 3;
    if (DAY_OVERS.indexOf(G.set.dayOvers) < 0) G.set.dayOvers = 30;
    // a phone gets the lighter crowd unless the player has chosen otherwise
    if (['full', 'light', 'off'].indexOf(G.set.crowd) < 0) G.set.crowd = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 'light' : 'full';
  }
  function saveSettings() { try { CK.ls.setItem('topofoff.settings', JSON.stringify(G.set)); } catch (e) { /* no storage */ } }

  // ------------------------------------------------------------------ menu
  function plates(el, items, cur, onPick) {
    el.innerHTML = items.map((it) => '<button class="plate" data-v="' + it[0] + '" aria-pressed="' + (String(it[0]) === String(cur)) + '">' + it[1] + '</button>').join('');
    el.onclick = (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      for (const x of el.querySelectorAll('button')) x.setAttribute('aria-pressed', x === b);
      Sound.play('click');
      onPick(b.dataset.v);
    };
  }
  // ---- which screen is up: the title, the main menu, quick play, match setup, settings, or the toss
  const SHEETS = { splash: 'splash', home: 'home', quick: 'menu', setup: 'setup', settings: 'settings', chal: 'chal', tour: 'tour', rec: 'rec', league: 'league', editor: 'editor', career: 'career', toss: 'toss' };
  function show(screen) {
    G.screen = screen;
    for (const k in SHEETS) $(SHEETS[k]).classList.toggle('hidden', k !== screen);
    $('app').classList.toggle('front', G.state === 'menu');
    if (screen === 'home') refreshHome();
    if (screen === 'setup') refreshSetup();
    if (screen === 'settings') refreshSettings();
    if (screen === 'chal') refreshChal();
    if (screen === 'tour') refreshTour();
    if (screen === 'rec') refreshRec('history');
    if (screen === 'league') refreshLeague();
    if (screen === 'editor') { edKey = null; refreshEditor(); }
    if (screen === 'career') refreshCareer();
    if (G.view) G.view.cam.cut = true;
    layout();
    const el = screen && $(SHEETS[screen]), first = el && (el.querySelector('[data-auto]') || el.querySelector('button.leather') || el.querySelector('button:not([hidden])'));
    if (first) setTimeout(() => { try { first.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }, 30);
  }
  const sheetOpen = () => G.screen === 'home' || G.screen === 'quick' || G.screen === 'setup' || G.screen === 'settings' || G.screen === 'chal' || G.screen === 'tour' || G.screen === 'rec' || G.screen === 'league' || G.screen === 'editor' || G.screen === 'career';

  function rateHtml(t) {
    const r = t.rate;
    const bar = (k, v) => '<div><div class="k"><span>' + k + '</span><b>' + v + '</b></div><div class="bar"><i style="width:' + clamp((v - 55) / 40 * 100, 4, 100).toFixed(0) + '%"></i></div></div>';
    return '<div class="ovr">' + r.overall + '<small>Overall</small></div>' + bar('Bat', r.bat) + bar('Bowl', r.bowl) + bar('Field', r.field);
  }
  function teamRow() {
    const real = (k, not) => { const t = TEAMS.find((x) => x.key === k); return t && !t.career ? k : TEAMS.find((x) => !x.career && !x.squad && x.key !== not).key; };
    G.set.team = real(G.set.team, G.set.opp); G.set.opp = real(G.set.opp, G.set.team);
    const a = TEAMS.find((t) => t.key === G.set.team), b = TEAMS.find((t) => t.key === G.set.opp);
    for (const p of ['m', 'u']) {
      $(p + '-team').textContent = a.name; $(p + '-team-sw').style.background = a.shirt;
      $(p + '-opp').textContent = b.name; $(p + '-opp-sw').style.background = b.shirt;
    }
    $('u-team-rate').innerHTML = rateHtml(a); $('u-opp-rate').innerHTML = rateHtml(b);
  }
  function cycleTeam(which, step) {
    const other = which === 'team' ? 'opp' : 'team';
    let i = TEAMS.findIndex((t) => t.key === G.set[which]);
    // career sides are copies made for a career (one is even called by its country's name): they are not for picking here
    do { i = (i + step + TEAMS.length) % TEAMS.length; } while (TEAMS[i].key === G.set[other] || TEAMS[i].career);
    G.set[which] = TEAMS[i].key;
    teamRow(); saveSettings(); Sound.play('click');
    startDemo();
  }

  // ---- the saved match, so a long game can be picked up again
  function saveMatch() {
    try {
      if (G.challenge || G.nets || G.academy) return;    // practice is never the saved match
      if (G.state === 'match' && G.match && !G.match.done && !G.match.o.auto) CK.ls.setItem('topofoff.match', JSON.stringify(G.match));
      else CK.ls.removeItem('topofoff.match');
    } catch (e) { /* no storage */ }
  }
  function savedMatch() {
    try { const j = JSON.parse(CK.ls.getItem('topofoff.match') || 'null'); return j && j.o && j.innings && !j.done ? j : null; } catch (e) { return null; }
  }
  function refreshHome() {
    const T = loadTour();
    $('hm-tour-sub').textContent = T ? T.name + ': ' + TEAMS.find((t) => t.key === T.user).name + '. ' + (CK.tour.status(T) || 'Under way') : 'Eight sides, two groups, semi-finals and a final';
    const j = savedMatch(), b = $('hm-continue');
    b.hidden = !j;
    if (!j) return;
    const inn = j.innings[j.cur], name = (k) => (TEAMS.find((t) => t.key === k) || {}).name || k, f = CK.FORMATS[j.o.format] || CK.FORMATS.short;
    $('hm-continue-sub').textContent = name(j.o.user) + ' v ' + name(j.o.opp) + ', ' + (f.key === 'short' ? (j.o.overs || 5) + ' overs' : f.name) + '. ' +
      name(inn.side === 'user' ? j.o.user : j.o.opp) + ' ' + inn.runs + '-' + inn.wkts + ' (' + Math.floor(inn.balls / 6) + '.' + (inn.balls % 6) + ')';
  }

  // ---- match setup
  function matchCfg() {
    const f = G.set.format, seed = newSeed();
    return { seed, format: f, overs: G.set.shortOvers, days: G.set.days, dayOvers: G.set.dayOvers, user: G.set.team, opp: G.set.opp,
             difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: G.set.autoRun,
             ground: G.set.ground, versus: G.set.players === 2,
             weather: G.set.weather === 'random' ? CK.pickWeather(seed) : G.set.weather, night: f !== 'test' && !!G.set.night };
  }
  function quickCfg() {
    return { format: 'short', overs: G.set.overs, user: G.set.team, opp: G.set.opp, difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: G.set.autoRun };
  }
  function refreshSetup() {
    const f = G.set.format;
    plates($('u-format'), ['t20', 'odi', 'test', 'short'].map((k) => [k, CK.FORMATS[k].name]), f, (v) => { G.set.format = v; saveSettings(); refreshSetup(); });
    $('u-sub1').classList.toggle('hidden', f !== 'short' && f !== 'test');
    $('u-sub2').classList.toggle('hidden', f !== 'test');
    if (f === 'short') {
      $('u-sub1-lab').textContent = 'Overs';
      plates($('u-sub1-opts'), [2, 5, 10].map((o) => [o, String(o)]), G.set.shortOvers, (v) => { G.set.shortOvers = +v; saveSettings(); refreshSetup(); });
    } else if (f === 'test') {
      $('u-sub1-lab').textContent = 'Days';
      plates($('u-sub1-opts'), [1, 2, 3, 4, 5].map((o) => [o, String(o)]), G.set.days, (v) => { G.set.days = +v; saveSettings(); refreshSetup(); });
      plates($('u-sub2-opts'), DAY_OVERS.map((o) => [o, String(o)]), G.set.dayOvers, (v) => { G.set.dayOvers = +v; saveSettings(); refreshSetup(); });
    }
    const total = G.set.days * G.set.dayOvers;
    $('u-blurb').textContent = f === 't20' ? '20 overs a side. Four overs a bowler, and a six-over powerplay.'
      : f === 'odi' ? '50 overs a side. Ten overs a bowler, and a ten-over powerplay.'
      : f === 'short' ? G.set.shortOvers + ' overs a side, for a few minutes of play.'
      : 'Two innings each, ' + total + ' overs in all' + (total === 450 ? ', the real thing' : '') + '. Bowl them out twice to win; run out of time and it is a draw. You can declare from the pause menu.';
    plates($('u-pitch'), PITCHES, G.set.pitch, (v) => { G.set.pitch = v; saveSettings(); G.world.setPitch(v); startDemo(); });
    plates($('u-diff'), LEVELS, G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
    plates($('u-ground'), CK.GROUNDS.map((g) => [g.key, g.name]), G.set.ground, (v) => { G.set.ground = v; const g = CK.GROUNDS.find((x) => x.key === v); G.set.pitch = g.pitch; saveSettings(); applyGround(v); refreshSetup(); });
    { const g = CK.GROUNDS.find((x) => x.key === G.set.ground) || CK.GROUNDS[0]; $('u-ground-blurb').textContent = (g.city ? g.city + '. ' : '') + g.blurb + ' Boundaries ' + g.a + ' m square, ' + g.b + ' m straight.'; }
    plates($('u-players'), [['1', 'One player'], ['2', 'Two players']], String(G.set.players || 1), (v) => { G.set.players = +v; saveSettings(); refreshSetup(); });
    $('u-players-blurb').classList.toggle('hidden', G.set.players !== 2);
    plates($('u-weather'), [['sunny', 'Sunny'], ['overcast', 'Overcast'], ['hazy', 'Hot and hazy'], ['golden', 'Evening sun'], ['random', 'Surprise me']], G.set.weather, (v) => { G.set.weather = v; saveSettings(); if (v !== 'random') G.world.setConditions(v, f !== 'test' && G.set.night); });
    $('u-time-row').classList.toggle('hidden', f === 'test');
    plates($('u-time'), [['0', 'Day'], ['1', 'Day-night']], G.set.night ? '1' : '0', (v) => { G.set.night = v === '1'; saveSettings(); G.world.setConditions(G.set.weather === 'random' ? 'sunny' : G.set.weather, G.set.night); });
    teamRow();
  }
  // High: everything. Medium: film, glare and shadows (the usual on a phone). Fast: none of it. Auto steps down by itself if frames are slow.
  const smallTouch = () => ('ontouchstart' in window || navigator.maxTouchPoints > 0) && Math.min(screen.width, screen.height) < 820;
  function gfxLevel() { return { high: 'high', mid: 'mid', low: 'low' }[G.set.gfx2] || (smallTouch() ? 'mid' : 'high'); }
  function applyGfx() { if (G.world && G.world.setQuality) G.world.setQuality(gfxLevel(), !!G.set.gfx2 && G.set.gfx2 !== 'auto'); }

  function refreshSettings() {
    plates($('g-crowd'), [['full', 'Full'], ['light', 'Light'], ['off', 'Painted']], G.set.crowd, (v) => { G.set.crowd = v; saveSettings(); G.world.crowd.build(v); crowdColors(); });
    plates($('g-close'), [['full', 'Every ball'], ['big', 'Big moments'], ['off', 'Off']], G.set.tv, (v) => { G.set.tv = v; saveSettings(); });
    plates($('g-gfx'), [['auto', 'Auto'], ['high', 'High'], ['mid', 'Medium'], ['low', 'Fast']], G.set.gfx2 || 'auto', (v) => { G.set.gfx2 = v; saveSettings(); applyGfx(); });
    plates($('g-mic'), [['1', 'On'], ['0', 'Off']], G.set.stumpMic === false ? '0' : '1', (v) => { G.set.stumpMic = v === '1'; saveSettings(); });
    plates($('g-field'), [['auto', 'Computer fields'], ['manual', 'I run the fielder']], G.set.fielding, (v) => { G.set.fielding = v; saveSettings(); });
    plates($('g-run'), [['0', 'I call the runs'], ['1', 'Run for me']], G.set.autoRun ? '1' : '0', (v) => { G.set.autoRun = v === '1'; saveSettings(); $('m-autorun').checked = G.set.autoRun; });
    plates($('g-replay'), [['1', 'On'], ['0', 'Off']], G.set.replays ? '1' : '0', (v) => { G.set.replays = v === '1'; saveSettings(); });
    const st = Voice.status(), vb = $('g-voice');
    vb.hidden = !(st.voices > 1 && st.effective === 'voice');
    vb.textContent = 'Voice: ' + st.voice;
  }
  function crowdColors() { if (G.match) G.world.props.teams(G.match.teams.user, G.match.teams.ai); if (G.match) G.world.crowd.colors(G.match.teams.user.shirt, G.match.teams.ai.shirt, G.match.teams.user.trim, G.match.teams.ai.trim); }
  function tryVoice() {
    G.set.voiceName = Voice.nextVoice() || ''; saveSettings();
    Voice.hush(); Voice.say(Voice.status().studio ? Talk.say('walkOut') : { text: 'This is how I sound. Back to the cricket.', pri: 3, mood: 0.3, ttl: 6 });
  }

  function buildMenu() {
    teamRow();
    plates($('m-overs'), OVERS.map((o) => [o, String(o)]), G.set.overs, (v) => { G.set.overs = +v; saveSettings(); });
    plates($('m-diff'), LEVELS, G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
    plates($('m-pitch'), PITCHES, G.set.pitch, (v) => { G.set.pitch = v; saveSettings(); G.world.setPitch(v); startDemo(); });
    for (const p of ['m', 'u']) {
      $(p + '-team-prev').onclick = () => cycleTeam('team', -1); $(p + '-team-next').onclick = () => cycleTeam('team', 1);
      $(p + '-opp-prev').onclick = () => cycleTeam('opp', -1); $(p + '-opp-next').onclick = () => cycleTeam('opp', 1);
    }
    const ar = $('m-autorun');
    ar.checked = !!G.set.autoRun;
    ar.onchange = () => { G.set.autoRun = ar.checked; saveSettings(); };
    const go = (id, fn) => { $(id).onclick = () => { Sound.init(); Sound.setMuted(!G.set.sound); Sound.play('click'); fn(); }; };
    go('s-play', () => show('home'));
    go('hm-quick', () => show('quick')); go('hm-match', () => show('setup')); go('hm-settings', () => show('settings'));
    go('hm-help', () => showHelp()); go('hm-continue', () => { const j = savedMatch(); if (j) resumeMatch(j); });
    go('hm-tour', () => show('tour')); go('hm-rec', () => show('rec')); go('rec-back', () => show('home'));
    go('hm-league', () => show('league')); go('lg-back', () => show('home')); go('hm-editor', () => show('editor')); go('ed-back', () => show('home'));
    go('hm-career', () => show('career')); go('cr-back', () => show('home')); go('tr-back', () => show('home'));
    go('hm-chal', () => show('chal')); go('c-back', () => show('home')); go('c-nets-go', () => startNets(G.set.netsType));
    $('c-list').onclick = (e) => { const b = e.target.closest('button[data-k]'); if (b) startChallenge(CHALLENGES.find((c) => c.key === b.dataset.k)); };
    $('h-sim').addEventListener('click', (e) => { e.currentTarget.blur(); onAction('sim'); });
    $('h-ask').onclick = (e) => { const b = e.target.closest('button'); if (b && G.ask) askAnswer(b.dataset.a === 'yes'); };
    go('m-back', () => show('home')); go('u-back', () => show('home')); go('g-back', () => show('home'));
    go('u-start', () => startToss());
    go('g-voice', () => { tryVoice(); refreshSettings(); });
    $('m-bat').onclick = () => startMatch(true);
    $('m-bowl').onclick = () => startMatch(false);
    $('m-help').onclick = () => showHelp();
    $('m-sound').onclick = () => { Sound.init(); toggleSound(); };
    $('m-talk').onclick = () => { Sound.play('click'); cycleTalk(); };
    $('t-btns').onclick = (e) => { const b = e.target.closest('button'); if (b) tossPick(b.dataset); };
    soundLabel(); talkLabel();
  }
  function soundLabel() { const b = $('m-sound'); b.textContent = G.set.sound ? 'Sound on' : 'Sound off'; b.setAttribute('aria-pressed', G.set.sound); }
  function toggleSound() { G.set.sound = !G.set.sound; Sound.setMuted(!G.set.sound); Voice.setMuted(!G.set.sound); soundLabel(); saveSettings(); if (G.state === 'match') Hud.toast(G.set.sound ? 'Sound on' : 'Sound off', 1.2); }

  // Commentary: spoken with captions, captions alone, or off. A browser with no voice gets captions.
  const TALK_NAMES = { voice: 'Voice', text: 'Captions', off: 'Off' };
  function talkWord() {
    const st = Voice.status();
    return G.set.talk === 'voice' && st.effective !== 'voice' ? 'captions (no voice in this browser)' : TALK_NAMES[G.set.talk].toLowerCase();
  }
  function talkLabel() {
    const st = Voice.status();
    Hud.talk(TALK_NAMES[st.effective]);
    $('m-talk').textContent = 'Commentary: ' + TALK_NAMES[st.effective].toLowerCase();
    if (G.screen === 'settings') refreshSettings();
  }
  function cycleTalk() {
    G.set.talk = Voice.MODES[(Voice.MODES.indexOf(G.set.talk) + 1) % Voice.MODES.length];
    Voice.setMode(G.set.talk); saveSettings(); talkLabel();
    if (G.state === 'match' && !Hud.panelOpen()) Hud.toast('Commentary: ' + talkWord(), 2);
  }

  function layout() {
    const w = G.world;
    w.resize();
    const cv = $('gl'), W = cv.clientWidth, H = cv.clientHeight;
    let shift = 0;
    if (W > 620) shift = Math.min(235, W * 0.3) * (sheetOpen() || Hud.panelOpen() ? 1 : 0);
    if (shift) w.camera.setViewOffset(W, H, -shift, 0, W, H); else w.camera.clearViewOffset();
    w.camera.updateProjectionMatrix();
  }

  // ------------------------------------------------------------------ match flow
  function dress() { G.view.setFormat(G.match.isTest); G.view.setup(G.match.bowlTeam, G.match.batTeam); }

  function startDemo() {
    G.state = 'menu'; G.paused = false; G.pick = null; G.last = null;
    const seed = newSeed();
    G.match = new CK.Match({ seed, overs: 20, user: G.set.team, opp: G.set.opp, userBatsFirst: new CK.Toss({ seed }).flip() === 'H', difficulty: 'medium', pitch: G.set.pitch, ground: G.set.ground, auto: true });
    G.sim = newSim(G.match, { preDelay: 0.7 });
    G.world.setConditions('sunny', false); applyGround(G.set.ground);
    dress(); crowdColors();
    nextBall();
  }

  // the ground: its size for the physics, and the stadium stretched to match
  function applyGround(key) {
    const g = CK.setGround(key || 'standard');
    G.world.setGround(g);
    return g;
  }
  // Put a match on the ground and bowl the first ball.
  function launch(m) {
    Input.versus = !!m.o.versus;
    const g = applyGround(m.o.ground);
    if (!m.o.venue && g.key !== 'standard') m.o.venue = g.name + (g.city ? ', ' + g.city : '');
    Sound.init(); Sound.setMuted(!G.set.sound);
    G.state = 'match'; G.paused = false; G.last = null; G.mem = null; G.toss = null; G.replay = null; G.ask = null; G.pick = null;
    $('hud').classList.remove('replaying'); $('h-replay').classList.add('hidden'); $('h-drs').classList.add('hidden'); $('h-ask').classList.add('hidden');
    $('h-note').classList.add('hidden'); G.view.hideTrack();
    show(null); Hud.show(true); Hud.closePanel();
    $('touch').classList.toggle('hidden', !Input.touch);
    $('h-sim').classList.toggle('hidden', !!(G.nets || G.challenge));
    G.match = m;
    G.sim = newSim(m);
    G.world.setPitch(m.pitch); G.view.dusty = m.pitch === 'dusty';
    G.world.setConditions(m.weather, m.night);
    dress(); layout(); crowdColors();
    Talk.reset(m.rng.fork('talk')); Hud.clearTiming();
    nextBall();
    condNote(m); G.dewSaid = false; G.revSaid = false; G.recorded = false; G.cupShown = false; G.cupNote = ''; G.world.props.cup(null, null, !!finalOf(m)); G.moments = []; G.hat = null;
    if (!G.nets && !G.challenge && !G.academy && m.cur === 0 && m.inn.balls === 0) pitchReport(m);
  }
  // a word about the conditions at the start, and when the dew arrives
  function condNote(m) {
    const w = m.weather;
    const t = w === 'overcast' ? 'Overcast: the ball should swing and seam' : w === 'hazy' ? 'Hot and hazy: little swing, a flat day for batting' : '';
    const n = m.night ? (t ? '. Under lights, the dew may come later' : 'Day-night: expect dew in the second innings') : '';
    if (t || n) setTimeout(() => { if (G.match === m && G.state === 'match') Hud.toast(t + n, 4.5); }, 2600);
  }
  // cfg: what kind of match (see matchCfg). Quick play skips the toss and comes straight here.
  function startMatch(userBatsFirst, cfg, fromToss) {
    if (!fromToss) { Sound.init(); Sound.play('click'); Voice.hush(); }
    G.academy = null; G.careerNote = null;
    if (!(cfg && cfg.career)) G.careerInfo = null;
    cfg = cfg || quickCfg(); if (!cfg.seed) cfg.seed = newSeed();
    G.challenge = null; G.nets = null;
    launch(new CK.Match(Object.assign({}, cfg, { userBatsFirst })));
    const t = G.match.teams;
    Hud.callout(userBatsFirst ? 'You bat' : 'You bowl', t.user.name + ' v ' + t.ai.name + ', ' + (G.match.isTest ? 'Test match' : G.match.overs + ' overs a side'), 'gold');
    Voice.say(Talk.intro(G.match));                       // said from inside the click, which is what lets a browser speak at all
    saveMatch();
  }

  // ---- tournaments
  const TR = CK.tour;
  function loadTour() { try { const j = JSON.parse(CK.ls.getItem('topofoff.tour') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
  function saveTour(T) { try { if (T) CK.ls.setItem('topofoff.tour', JSON.stringify(T)); else CK.ls.removeItem('topofoff.tour'); } catch (e) { /* no storage */ } }
  const tName = (k) => (TEAMS.find((t) => t.key === k) || {}).name || k;
  const innText = (i) => tName(i.side) + ' ' + i.runs + (i.wkts < 10 ? '-' + i.wkts : '') + ' (' + Math.floor(i.balls / 6) + (i.balls % 6 ? '.' + (i.balls % 6) : '') + ')';
  const TSET = { kind: 't20', overs: 10 };
  function refreshTour() {
    const T = loadTour(), body = $('tr-body');
    if (!T) {
      const K = TR.KINDS[TSET.kind];
      if (K.overs.indexOf(TSET.overs) < 0) TSET.overs = K.def;
      $('tr-title').innerHTML = 'New <span>tournament</span>';
      body.innerHTML = '<div class="rows"><div class="row"><span class="lab">Event</span><div class="opts" id="tr-kind"></div></div>' +
        '<div class="row"><span class="lab">Overs</span><div class="opts" id="tr-overs"></div></div>' +
        '<div class="row"><span class="lab">Level</span><div class="opts" id="tr-diff"></div></div>' +
        '<div class="row"><span class="lab">Your side</span><div class="opts teams" id="tr-team"></div></div></div>' +
        '<p class="blurb">The best seven sides join you. Two groups of four play each other once; the top two in each group go through to the semi-finals. Every other match is played out while you play yours.</p>' +
        '<div class="toss"><div class="go one"><button class="plate leather" id="tr-start">Start the tournament</button></div></div>';
      plates($('tr-kind'), Object.keys(TR.KINDS).map((k) => [k, TR.KINDS[k].name]), TSET.kind, (v) => { TSET.kind = v; refreshTour(); });
      plates($('tr-overs'), K.overs.map((n) => [n, n + ' overs']), TSET.overs, (v) => { TSET.overs = +v; });
      plates($('tr-diff'), Object.keys(CK.DIFF).map((k) => [k, CK.DIFF[k].name]), G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
      plates($('tr-team'), TEAMS.filter((t) => !t.career).map((t) => [t.key, t.name]), G.set.team, (v) => { G.set.team = v; if (G.set.opp === v) G.set.opp = v === 'AUS' ? 'IND' : 'AUS'; saveSettings(); });
      $('tr-start').onclick = () => { Sound.play('click'); saveTour(TR.create({ seed: newSeed(), kind: TSET.kind, overs: TSET.overs, user: G.set.team, difficulty: G.set.difficulty })); refreshTour(); };
      return;
    }
    const sims = TR.advance(T);
    saveTour(T);
    const f = TR.pending(T), u = T.user, st = TR.status(T);
    $('tr-title').innerHTML = esc(T.name.replace(/ \S+$/, '')) + ' <span>' + esc(T.name.split(' ').pop()) + '</span>';
    let h = '';
    if (T.champion) {
      h += '<div class="tr-next"><h3>' + (T.champion === u ? 'You are the <span>champions</span>' : esc(tName(T.champion)) + ' <span>win it</span>') + '</h3><p>' + esc(T.fixtures[T.fixtures.length - 1].res.text) + ' in the final.</p>' +
        '<div class="btns"><button class="plate leather" id="tr-new">New tournament</button></div></div>';
    } else if (f) {
      const opp = f.a === u ? f.b : f.a, R = TEAMS.find((t) => t.key === opp).rate;
      h += '<div class="tr-next"><p>' + esc(st) + ' &middot; ' + T.overs + ' overs &middot; ' + ({ flat: 'flat', green: 'green, seaming', dusty: 'dry, turning' }[f.pitch] || f.pitch) + ' pitch' + (f.night ? ' &middot; under lights' : '') + (f.weather && f.weather !== 'sunny' ? ' &middot; ' + f.weather : '') + '</p><h3>' + esc(tName(u)) + ' <span>v</span> ' + esc(tName(opp)) + '</h3>' +
        '<p>' + esc(tName(opp)) + ' are rated ' + R.overall + ': batting ' + R.bat + ', bowling ' + R.bowl + ', fielding ' + R.field + '.</p>' +
        '<div class="btns"><button class="plate leather" id="tr-play">Play the match</button><button class="plate" id="tr-sim">Simulate it</button></div></div>';
    } else h += '<div class="tr-next"><h3>' + esc(st) + '</h3></div>';
    h += '<div class="tr-grid">' + ['A', 'B'].map((g) => {
      const rows = TR.table(T, g);
      return '<table class="tr-tab"><caption>Group ' + g + '</caption><tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th><th>NRR</th></tr>' +
        rows.map((r, i) => '<tr class="' + (r.key === u ? 'me ' : '') + (i < 2 ? 'q' : '') + '"><td>' + esc(r.name) + '</td><td>' + r.p + '</td><td>' + r.w + '</td><td>' + r.l + '</td><td>' + r.pts + '</td><td>' + (r.nrr >= 0 ? '+' : '') + r.nrr.toFixed(2) + '</td></tr>').join('') + '</table>';
    }).join('') + '</div>';
    const ko = T.fixtures.filter((x) => x.stage !== 'group');
    const recent = T.fixtures.filter((x) => x.res && !TR.isUser(T, x) && x.stage === 'group').slice(-4).reverse();
    h += '<div class="tr-res">';
    if (recent.length) h += '<h4>Around the groups</h4>' + recent.map((x) => '<span><b>' + esc(x.res.text) + '</b>. ' + x.res.inns.map(innText).map(esc).join(', ') + '</span>').join('');
    if (ko.length) h += '<h4>Knockouts</h4>' + ko.map((x) => '<span>' + TR.stageName(x) + ': ' + (x.res ? '<b>' + esc(x.res.text) + '</b>' : esc(tName(x.a)) + ' v ' + esc(tName(x.b))) + '</span>').join('');
    const mine = T.fixtures.filter((x) => x.res && TR.isUser(T, x));
    if (mine.length) h += '<h4>Your results</h4>' + mine.map((x) => '<span>' + TR.stageName(x) + ': <b>' + esc(x.res.text) + '</b>. ' + x.res.inns.map(innText).map(esc).join(', ') + '</span>').join('');
    h += '</div><div class="btns small"><button class="plate" id="tr-quit">' + (T.champion ? 'Clear the tournament' : 'Abandon the tournament') + '</button></div>';
    body.innerHTML = h;
    const on = (id, fn) => { const e = $(id); if (e) e.onclick = () => { Sound.play('click'); fn(); }; };
    on('tr-play', () => { const opp = f.a === u ? f.b : f.a; startToss(Object.assign(TR.fmt(T), { user: u, opp, difficulty: T.difficulty, pitch: f.pitch, weather: f.weather || 'sunny', night: !!f.night, ground: f.ground || 'standard', autoRun: G.set.autoRun, tourFx: f.id, tourName: T.name })); });
    on('tr-sim', () => { const x = TR.simUser(T); saveTour(T); refreshTour(); Hud.toast(x.res.text, 4); });
    on('tr-new', () => { saveTour(null); refreshTour(); });
    on('tr-quit', () => { if ($('tr-quit').dataset.sure) { saveTour(null); refreshTour(); } else { $('tr-quit').dataset.sure = '1'; $('tr-quit').textContent = 'Press again to confirm'; } });
  }
  // a tournament match has finished: put it in the book. Returns a line for the result panel.
  function tourRecord(m) {
    if (m.o.tourFx === undefined || !m.done) return '';
    const T = loadTour();
    if (!T || !T.fixtures[m.o.tourFx] || T.fixtures[m.o.tourFx].res) return T ? 'Back to the ' + T.name + '.' : '';
    const f = T.fixtures[m.o.tourFx];
    if (!((f.a === m.o.user && f.b === m.o.opp) || (f.b === m.o.user && f.a === m.o.opp))) return '';
    const key = (side) => side === 'user' ? m.o.user : m.o.opp;
    const inns = m.innings.slice(0, 2).map((i) => ({ side: key(i.side), runs: i.runs, wkts: i.wkts, balls: i.balls }));
    const res = TR.result(T, inns, m.result.winner ? key(m.result.winner) : null, m.rng);
    TR.record(T, f.id, res);
    saveTour(T);
    const won = res.winner === T.user;
    if (f.stage === 'final' && won) CK.Records.unlock('tournament');
    return f.stage === 'final' ? (won ? 'You have won the ' + T.name + '!' : 'Runners-up in the ' + T.name + '.')
      : f.stage === 'semi' ? (won ? 'Through to the final.' : 'Out in the semi-final.')
      : (won ? 'Two points' : 'No points') + ' in Group ' + f.group + (m.result.winner ? '' : ' (' + res.text.toLowerCase() + ')') + '.';
  }

  // ---- challenges: a match picked up at its sharpest point, with something to achieve
  const T20 = { format: 'short', overs: 20 };
  const CHALLENGES = [
    { key: 'lastover', name: 'Last over', blurb: 'Twelve to win off the final over, four wickets in hand.', goal: 'win',
      o: Object.assign({ userBatsFirst: false }, T20), sc: { first: 165, runs: 154, wkts: 6, balls: 114, in: [3, 7], inRuns: [48, 4] } },
    { key: 'twoovers', name: 'Two to get home', blurb: 'Twenty needed from the last two overs.', goal: 'win',
      o: Object.assign({ userBatsFirst: false }, T20), sc: { first: 172, runs: 153, wkts: 5, balls: 108, in: [2, 5], inRuns: [61, 12] } },
    { key: 'defend', name: 'Hold your nerve', blurb: 'Bowl the last over with eight to defend.', goal: 'win',
      o: Object.assign({ userBatsFirst: true }, T20), sc: { first: 158, runs: 151, wkts: 6, balls: 114, in: [4, 7], inRuns: [33, 6] } },
    { key: 'chase60', name: 'Forty-five off five', blurb: 'Chase 45 in five overs with all ten wickets.', goal: 'win',
      o: { format: 'short', overs: 5, userBatsFirst: false }, sc: { first: 44, firstWkts: 6 } },
    { key: 'powerplay', name: 'Powerplay blitz', blurb: 'Score 40 in five overs.', goal: 'score', n: 40,
      o: { format: 'short', overs: 5, userBatsFirst: true }, sc: {} },
    { key: 'strike', name: 'Strike bowler', blurb: 'Take three wickets in four overs.', goal: 'wickets', n: 3,
      o: { format: 'short', overs: 4, userBatsFirst: false }, sc: {} },
    { key: 'survive', name: 'Bat out the draw', blurb: 'Survive five overs with two wickets left and the field crowding the bat.', goal: 'survive',
      o: { format: 'short', overs: 5, userBatsFirst: false, fieldPlan: 'attack' }, sc: { first: 400, runs: 0, wkts: 8, balls: 0, in: [6, 9] } },
  ];
  const NETS = [['fast', 'Fast', 7], ['swing', 'Swing', 8], ['off', 'Off spin', 6], ['leg', 'Leg spin', 9], ['mixed', 'Mixed', -1]];
  function doneSet() { try { return JSON.parse(CK.ls.getItem('topofoff.done') || '{}') || {}; } catch (e) { return {}; } }
  function refreshChal() {
    const ad = acadDone();
    $('c-acad').innerHTML = LESSONS.map((L, i) => '<button class="plate' + (ad[L.key] ? ' done' : '') + '" data-l="' + i + '"' + (i && !ad[LESSONS[i - 1].key] && !ad[L.key] ? ' disabled' : '') + '><b><i>' + (i + 1) + '</i>' + L.name + '</b><small>' + L.text.replace(/<[^>]+>/g, '') + '</small></button>').join('');
    $('c-acad').onclick = (e) => { const b = e.target.closest('button[data-l]'); if (b && !b.disabled) startLesson(LESSONS[+b.dataset.l]); };
    plates($('c-nets'), NETS.map((n) => [n[0], n[1]]), G.set.netsType, (v) => { G.set.netsType = v; saveSettings(); });
    const a = TEAMS.find((t) => t.key === G.set.team), b = TEAMS.find((t) => t.key === G.set.opp), done = doneSet();
    $('c-blurb').textContent = 'Challenges: you are ' + a.name + ' against ' + b.name + ', at ' + CK.DIFF[G.set.difficulty].name + ' level. Change sides on the match screen.';
    $('c-list').innerHTML = CHALLENGES.map((c) => '<button class="plate' + (done[c.key] ? ' done' : '') + '" data-k="' + c.key + '"><b>' + c.name + '</b><small>' + c.blurb + '</small></button>').join('');
  }
  function startChallenge(C) {
    if (!C) return;
    Sound.init(); Sound.play('click'); Voice.hush();
    G.challenge = C; G.nets = null; G.academy = null;
    const o = Object.assign({ seed: newSeed(), user: G.set.team, opp: G.set.opp, difficulty: G.set.difficulty, pitch: 'flat', autoRun: G.set.autoRun }, C.o);
    launch(CK.Match.scenario(o, C.sc));
    Hud.callout(C.name, C.blurb, 'gold');
    $('h-note').textContent = C.blurb; $('h-note').classList.remove('hidden');
    Voice.say(Talk.rejoin(G.match));
  }
  // has the challenge been settled? returns true (won), false (lost) or null (still going)
  function challengeState(res) {
    const C = G.challenge, m = G.match, inn = m.inn, over = res.inningsEnd || res.matchEnd;
    if (C.goal === 'win') return over ? !!(m.done && m.result.winner === 'user') : null;
    if (C.goal === 'survive') return over ? inn.wkts < 10 : null;
    if (C.goal === 'score') return inn.runs >= C.n ? true : over ? false : null;
    return inn.wkts >= C.n ? true : over ? false : null;
  }
  function showChallengeResult(won) {
    const C = G.challenge, m = G.match, inn = m.inn;
    if (won) { try { const d = doneSet(); d[C.key] = true; CK.ls.setItem('topofoff.done', JSON.stringify(d)); if (CHALLENGES.every((c) => d[c.key])) CK.Records.unlock('allChallenges'); } catch (e) { /* no storage */ } Sound.play('cheer', true); G.world.crowd.react(1, 8); }
    G.deadHandled = true; G.afterFn = null; G.frozen = true;
    Hud.panel('<h2>' + (won ? 'Challenge <span>won</span>' : 'Not <span>this time</span>') + '</h2><p class="lede"><b>' + C.name + '.</b> ' + C.blurb + ' ' +
      m.teams[inn.side].name + ' finished on <b>' + inn.runs + '-' + inn.wkts + '</b> from ' + m.oversText(inn.balls) + ' overs' + (m.done && C.goal === 'win' ? '. ' + m.result.text : '') + '.</p>' +
      '<div class="btns"><button class="plate leather" data-auto="1" data-p="again">' + (won ? 'Play it again' : 'Try again') + '</button><button class="plate" data-p="list">More challenges</button></div>');
    layout();
    $('panel-in').onclick = (e) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      if (b.dataset.p === 'again') startChallenge(C); else { Sound.play('click'); toMenu(); show('chal'); }
    };
  }

  // ======================================================================== franchise league
  const LG = CK.league;
  function loadLeague() { try { const j = JSON.parse(CK.ls.getItem('topofoff.league') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
  function saveLeague(L) { try { if (L) CK.ls.setItem('topofoff.league', JSON.stringify(L)); else CK.ls.removeItem('topofoff.league'); } catch (e) { /* no storage */ } }
  const frName = (k) => (LG.FRANCHISES.find((f) => f.key === k) || {}).name || k;
  const LSET = { user: 'KCM', overs: 10 };
  function refreshLeague() {
    const L = loadLeague(), body = $('lg-body');
    if (L && !L.drafted) { draftScreen(L); return; }
    if (!L) {
      body.innerHTML = '<p class="blurb">Eight franchises draft their squads from every international side, one slot at a time: openers first, the strike bowlers last. Then everyone plays everyone, and the top four go into the playoffs.</p>' +
        '<div class="rows"><div class="row"><span class="lab">Your franchise</span></div><div class="fr-pick" id="lg-fr">' +
        LG.FRANCHISES.map((f) => '<button class="plate" data-v="' + f.key + '" aria-pressed="' + (f.key === LSET.user) + '" style="--c:' + f.shirt + ';--t:' + f.trim + '"><i></i>' + f.name + '</button>').join('') + '</div>' +
        '<div class="row"><span class="lab">Overs</span><div class="opts" id="lg-ov"></div></div><div class="row"><span class="lab">Level</span><div class="opts" id="lg-diff"></div></div></div>' +
        '<div class="toss"><div class="go one"><button class="plate leather" id="lg-start">Go to the draft</button></div></div>';
      plates($('lg-fr'), LG.FRANCHISES.map((f) => [f.key, '<i style="--c:' + f.shirt + ';--t:' + f.trim + '"></i>' + f.name]), LSET.user, (v) => { LSET.user = v; });
      plates($('lg-ov'), [[5, '5 overs'], [10, '10 overs'], [20, '20 overs']], LSET.overs, (v) => { LSET.overs = +v; });
      plates($('lg-diff'), Object.keys(CK.DIFF).map((k) => [k, CK.DIFF[k].name]), G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
      $('lg-start').onclick = () => { Sound.play('click'); const N = LG.create({ seed: newSeed(), user: LSET.user, overs: LSET.overs, difficulty: G.set.difficulty }); LG.draftAI(N); saveLeague(N); refreshLeague(); };
      return;
    }
    LG.register(L);
    const sims = LG.advance(L); saveLeague(L);
    const f = LG.pending(L), u = L.user, st = LG.status(L);
    let h = '';
    if (L.champion) h += '<div class="tr-next"><h3>' + (L.champion === u ? 'League <span>champions</span>' : esc(frName(L.champion)) + ' <span>win it</span>') + '</h3><div class="btns"><button class="plate leather" id="lg-new">New league</button></div></div>';
    else if (f) {
      const opp = f.a === u ? f.b : f.a, R = CK.teams.TEAMS.find((t) => t.key === opp).rate;
      h += '<div class="tr-next"><p>' + esc(st) + ' &middot; ' + L.overs + ' overs' + (f.night ? ' &middot; under lights' : '') + '</p><h3>' + esc(frName(u)) + ' <span>v</span> ' + esc(frName(opp)) + '</h3><p>' + esc(frName(opp)) + ' are rated ' + R.overall + ': batting ' + R.bat + ', bowling ' + R.bowl + '.</p>' +
        '<div class="btns"><button class="plate leather" id="lg-play">Play the match</button><button class="plate" id="lg-sim">Simulate it</button><button class="plate" id="lg-squad">Your squad</button></div></div>';
    } else h += '<div class="tr-next"><h3>' + esc(st) + '</h3></div>';
    const rows = LG.table(L);
    h += '<table class="tr-tab"><caption>Table</caption><tr><th>Team</th><th>P</th><th>W</th><th>L</th><th>Pts</th><th>NRR</th></tr>' + rows.map((r, i) => '<tr class="' + (r.key === u ? 'me ' : '') + (i < 4 ? 'q' : '') + '"><td>' + esc(frName(r.key)) + '</td><td>' + r.p + '</td><td>' + r.w + '</td><td>' + r.l + '</td><td>' + r.pts + '</td><td>' + (r.nrr >= 0 ? '+' : '') + r.nrr.toFixed(2) + '</td></tr>').join('') + '</table>';
    const recent = L.fixtures.filter((x) => x.res && !LG.isUser(L, x)).slice(-4).reverse(), mine = L.fixtures.filter((x) => x.res && LG.isUser(L, x));
    h += '<div class="tr-res">' + (recent.length ? '<h4>Around the league</h4>' + recent.map((x) => '<span><b>' + esc(x.res.text.replace(/^(\S+ \S+)/, (n) => n)) + '</b></span>').join('') : '') +
      (mine.length ? '<h4>Your results</h4>' + mine.map((x) => '<span><b>' + esc(x.res.text) + '</b>. ' + x.res.inns.map((i) => esc(frName(i.side)) + ' ' + i.runs + '-' + i.wkts).join(', ') + '</span>').join('') : '') + '</div>';
    h += '<div class="btns small"><button class="plate" id="lg-quit">Abandon the league</button></div>';
    body.innerHTML = h;
    const on = (id, fn) => { const e = $(id); if (e) e.onclick = () => { Sound.play('click'); fn(); }; };
    on('lg-play', () => { const opp = f.a === u ? f.b : f.a; startToss({ format: L.overs === 20 ? 't20' : 'short', overs: L.overs, user: u, opp, difficulty: L.difficulty, pitch: f.pitch, weather: f.weather || 'sunny', night: !!f.night, ground: f.ground || 'standard', autoRun: G.set.autoRun, leagueFx: f.id }); });
    on('lg-sim', () => { const x = LG.simUser(L); saveLeague(L); refreshLeague(); Hud.toast(x.res.text, 4); });
    on('lg-squad', () => squadPanel(L));
    on('lg-new', () => { saveLeague(null); refreshLeague(); });
    on('lg-quit', () => { const b = $('lg-quit'); if (b.dataset.sure) { saveLeague(null); refreshLeague(); } else { b.dataset.sure = 1; b.textContent = 'Press again to confirm'; } });
  }
  function squadPanel(L) {
    const t = CK.teams.build(L.user);
    $('lg-body').innerHTML = '<div class="dr-sq">' + t.players.map((p, i) => '<div><b>' + (i + 1) + '. ' + esc(p.name) + '</b><span>' + esc(CK.teams.TEAMS.find((x) => x.key === p.from).name) + ' &middot; ' + LG.SLOT[i] + (p.bowl ? ' &middot; ' + p.bowl.label : '') + ' &middot; bat ' + CK.teams.batRating(p) + (p.bowl ? ', bowl ' + CK.teams.bowlRating(p) : '') + '</span></div>').join('') + '</div><div class="btns"><button class="plate" id="lg-sqback">Back</button></div>';
    $('lg-sqback').onclick = () => { Sound.play('click'); refreshLeague(); };
  }
  function draftScreen(L) {
    const body = $('lg-body'), slot = L.round, P = LG.pool(L, slot), me = L.squads[L.user];
    const card = (c) => '<button data-c="' + c.from + '"><b>' + esc(c.name) + '</b><small>' + esc(c.country) + ' &middot; ' + (c.p.hand < 0 ? 'left-hand' : 'right-hand') + ' bat &middot; ' + esc(c.p.style || '') + (c.p.bowl ? ' &middot; ' + esc(c.p.bowl.label) + ' ' + Math.round(c.p.bowl.pace * 3.6) + ' km/h' : '') + '</small>' +
      '<span class="rt">' + (slot >= 7 ? c.bowl : c.bat) + '<small>' + (slot >= 7 ? 'bowling' : slot >= 5 ? 'bat ' + c.bat + ' / bowl ' + c.bowl : 'batting') + '</small></span></button>';
    body.innerHTML = '<div class="dr-head"><b>Round ' + (slot + 1) + ' of 11: ' + LG.SLOT[slot] + '</b><span>Your pick for ' + esc(frName(L.user)) + '</span></div>' +
      '<div class="dr-grid"><div class="dr-pool" id="dr-pool">' + P.map(card).join('') + '</div><div><div class="dr-sq">' + me.map((s, i) => '<div class="' + (i === slot ? 'now' : '') + '"><b>' + (i + 1) + '</b><span>' + (s ? esc(CK.teams.build(s.from).players[s.i].name) : LG.SLOT[i]) + '</span></div>').join('') + '</div>' +
      '<div class="dr-log">' + L.log.slice(0, 7).map(esc).join('<br>') + '</div><div class="btns small"><button class="plate" id="dr-auto">Pick the rest for me</button></div></div></div>';
    $('dr-pool').onclick = (e) => {
      const b = e.target.closest('button[data-c]');
      if (!b) return;
      Sound.play('click');
      LG.draftPick(L, L.user, P.find((c) => c.from === b.dataset.c));
      if (!L.drafted) LG.draftAI(L);
      saveLeague(L); refreshLeague();
    };
    $('dr-auto').onclick = () => { Sound.play('click'); while (!L.drafted) { LG.draftPick(L, L.user, LG.pool(L, L.round)[0]); if (!L.drafted) LG.draftAI(L); } saveLeague(L); refreshLeague(); };
  }
  function leagueRecord(m) {
    if (m.o.leagueFx === undefined || !m.done) return '';
    const L = loadLeague();
    if (!L || !L.fixtures[m.o.leagueFx]) return '';
    const f = L.fixtures[m.o.leagueFx];
    if (f.res) return 'Back to the league.';
    const key = (side) => side === 'user' ? m.o.user : m.o.opp;
    const res = CK.tour.result({}, m.innings.slice(0, 2).map((i) => ({ side: key(i.side), runs: i.runs, wkts: i.wkts, balls: i.balls })), m.result.winner ? key(m.result.winner) : null, m.rng);
    LG.record(L, f.id, res); saveLeague(L);
    const won = res.winner === L.user;
    if (f.stage === 'final' && won) CK.Records.unlock('league');
    return f.stage === 'final' ? (won ? 'League champions!' : 'Beaten in the final.') : f.stage === 'semi' ? (won ? 'Through to the final.' : 'Out in the playoffs.') : (won ? 'Two points.' : 'No points this time.');
  }

  // ======================================================================== team editor
  function loadEdits() { try { return JSON.parse(CK.ls.getItem('topofoff.teams') || '{}') || {}; } catch (e) { return {}; } }
  function saveEdits(E) { try { CK.ls.setItem('topofoff.teams', JSON.stringify(E)); } catch (e) { /* no storage */ } }
  function applyEdits() { const E = loadEdits(); for (const k in E) CK.teams.register(JSON.parse(JSON.stringify(E[k]))); }
  let edKey = null;
  function refreshEditor() {
    const body = $('ed-body'), list = CK.teams.TEAMS.filter((t) => !t.squad && !t.career);
    if (!edKey) {
      const E = loadEdits();
      body.innerHTML = '<p class="blurb">Pick a side to change it, or make a new one. Changes are kept on this device.</p><div class="fr-pick">' +
        list.map((t) => '<button class="plate" data-k="' + t.key + '" style="--c:' + t.shirt + ';--t:' + t.trim + '"><i></i>' + esc(t.name) + (E[t.key] ? ' *' : '') + '</button>').join('') +
        '</div><div class="btns"><button class="plate leather" id="ed-new">Make a new side</button></div>';
      body.querySelector('.fr-pick').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { Sound.play('click'); edKey = b.dataset.k; refreshEditor(); } };
      $('ed-new').onclick = () => {
        Sound.play('click');
        let n = 1; while (CK.teams.TEAMS.find((t) => t.key === 'X' + String(n).padStart(2, '0'))) n++;
        const base = JSON.parse(JSON.stringify(CK.teams.TEAMS.find((t) => t.key === 'NED')));
        const def = Object.assign(base, { key: 'X' + String(n).padStart(2, '0'), name: 'New Side ' + n, custom: true, shirt: '#7a3fbf', trim: '#ffd23f' });
        CK.teams.register(def); const E2 = loadEdits(); E2[def.key] = def; saveEdits(E2); edKey = def.key; refreshEditor();
      };
      return;
    }
    const t = CK.teams.TEAMS.find((x) => x.key === edKey);
    const slider = (k, lab) => '<label><span>' + lab + '</span><input type="range" min="55" max="99" value="' + t.rate[k] + '" data-r="' + k + '"><b class="v" id="ed-v-' + k + '">' + t.rate[k] + '</b></label>';
    body.innerHTML = '<div class="ed-form"><label><span>Name</span><input type="text" id="ed-name" maxlength="24" value="' + esc(t.name) + '"></label>' +
      '<label><span>Shirt</span><input type="color" id="ed-shirt" value="' + t.shirt + '"><span>Trim</span><input type="color" id="ed-trim" value="' + t.trim + '"></label>' +
      slider('bat', 'Batting') + slider('bowl', 'Bowling') + slider('field', 'Fielding') +
      '<div class="ed-names">' + t.names.map((n, i) => '<label><span>' + (i + 1) + '</span><input type="text" maxlength="22" data-n="' + i + '" value="' + esc(n) + '" title="' + CK.teams.ROLE[i] + '"></label>').join('') + '</div>' +
      '<div class="btns"><button class="plate leather" id="ed-save">Save</button><button class="plate" id="ed-cancel">Back to the list</button>' + (t.custom ? '<button class="plate" id="ed-del">Delete this side</button>' : '<button class="plate" id="ed-reset">Reset to the original</button>') + '</div></div>';
    body.querySelectorAll('[data-r]').forEach((r) => { r.oninput = () => { $('ed-v-' + r.dataset.r).textContent = r.value; }; });
    $('ed-save').onclick = () => {
      Sound.play('click');
      const def = JSON.parse(JSON.stringify(t));
      def.name = $('ed-name').value.trim() || t.name; def.shirt = $('ed-shirt').value; def.trim = $('ed-trim').value;
      body.querySelectorAll('[data-r]').forEach((r) => { def.rate[r.dataset.r] = +r.value; });
      body.querySelectorAll('[data-n]').forEach((x) => { const v = x.value.trim(); if (v) def.names[+x.dataset.n] = v; });
      CK.teams.register(def); const E = loadEdits(); E[def.key] = def; saveEdits(E);
      Hud.toast(def.name + ' saved', 2); edKey = null; refreshEditor();
    };
    $('ed-cancel').onclick = () => { Sound.play('click'); edKey = null; refreshEditor(); };
    const del = $('ed-del'), reset = $('ed-reset');
    if (del) del.onclick = () => { const E = loadEdits(); delete E[t.key]; saveEdits(E); CK.teams.unregister(t.key); edKey = null; refreshEditor(); };
    if (reset) reset.onclick = () => { const E = loadEdits(); delete E[t.key]; saveEdits(E); CK.teams.register(JSON.parse(JSON.stringify(CK.teams.DEFAULTS.find((d) => d.key === t.key)))); edKey = null; refreshEditor(); };
  }

  // ======================================================================== career
  function loadCareer() { try { const j = JSON.parse(CK.ls.getItem('topofoff.career') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
  function saveCareer(C) { try { if (C) CK.ls.setItem('topofoff.career', JSON.stringify(C)); else CK.ls.removeItem('topofoff.career'); } catch (e) { /* no storage */ } }
  const ROLES = { bat: ['Batsman', 2], keep: ['Wicketkeeper', 4], all: ['All-rounder', 5], bowl: ['Bowler', 7] };
  const BOWL_TYPES = { fast: ['Fast', 'fast', 38, 0.6, 0], swing: ['Swing', 'fast', 35.5, 1.0, 0], medium: ['Medium pace', 'medium', 32.5, 0.75, 0], off: ['Off spin', 'offspin', 23.5, 0, 0.86], leg: ['Leg spin', 'legspin', 22.8, 0, 1.0] };
  const CNEW = { name: '', country: 'PAK', role: 'bat', hand: 1, bowl: 'fast', arm: 1, overs: 10 };
  function careerPlayer(C) {
    const r = C.ratings, bt = BOWL_TYPES[C.bowl];
    const doesBowl = C.role === 'bowl' || C.role === 'all';
    return {
      name: C.name, role: ROLES[C.role][0], hand: C.hand, style: C.role === 'bowl' ? 'Accumulator' : 'Stroke-maker', tempo: 1, vsSpin: 1,
      skill: r.bat, power: r.power,
      bowl: doesBowl ? { type: bt[1], label: (C.arm < 0 ? 'Left-arm ' : '') + bt[0].toLowerCase(), pace: r.pace, skill: r.bowl, swing: bt[3], spin: bt[4], arm: C.arm } : null, noBowl: !doesBowl,
    };
  }
  // the sides: the player's own (domestic A side or the full national side) and an opponent
  function careerTeams(C, oppKey) {
    const nat = CK.teams.TEAMS.find((t) => t.key === C.country && !t.squad) || CK.teams.TEAMS[0];
    const slot = C.role === 'bowl' ? ({ fast: 7, swing: 8, medium: 10, off: 6, leg: 9 }[C.bowl]) : C.role === 'all' ? (C.bowl === 'off' || C.bowl === 'leg' ? 6 : 5) : ROLES[C.role][1];
    const shift = (n, k) => n.replace(/^([A-Z])\./, (m, c) => String.fromCharCode(65 + (c.charCodeAt(0) - 65 + k) % 26) + '.');
    const aSide = (t, key) => ({ key, name: t.name + ' A', shirt: t.trim, trim: t.shirt, skin: t.skin, career: true, names: t.names.map((n) => shift(n, 7)), rate: { bat: t.rate.bat - 8, bowl: t.rate.bowl - 8, field: t.rate.field - 6 } });
    const intl = C.level === 'international';
    const mine = Object.assign(intl ? JSON.parse(JSON.stringify(nat)) : aSide(nat, 'CRA'), { key: 'CRM', career: true, insert: { slot, player: careerPlayer(C) } });
    if (intl) mine.name = nat.name;
    CK.teams.register(mine);
    const ot = CK.teams.TEAMS.find((t) => t.key === oppKey);
    CK.teams.register(intl ? Object.assign(JSON.parse(JSON.stringify(ot)), { key: 'CRO', career: true }) : aSide(ot, 'CRO'));
    return { slot, id: 'CRM' + slot };
  }
  function refreshCareer() {
    const C = loadCareer(), body = $('cr-body');
    if (!C) {
      body.innerHTML = '<p class="blurb">Make a player. You start in your country’s A side. Score runs and take wickets, and the selectors will call you up to the national team. You only play the balls you are involved in; the rest of the match goes by around you.</p>' +
        '<div class="ed-form"><label><span>Name</span><input type="text" id="cr-name" maxlength="20" placeholder="A. Player" value="' + esc(CNEW.name) + '"></label></div>' +
        '<div class="rows"><div class="row"><span class="lab">Country</span></div><div class="fr-pick" id="cr-country"></div>' +
        '<div class="row"><span class="lab">Role</span><div class="opts" id="cr-role"></div></div><div class="row"><span class="lab">Bats</span><div class="opts" id="cr-hand"></div></div>' +
        '<div class="row"><span class="lab">Bowls</span><div class="opts" id="cr-bowl"></div></div><div class="row"><span class="lab">Arm</span><div class="opts" id="cr-arm"></div></div>' +
        '<div class="row"><span class="lab">Matches of</span><div class="opts" id="cr-ov"></div></div></div>' +
        '<div class="toss"><div class="go one"><button class="plate leather" id="cr-start">Start the career</button></div></div>';
      plates($('cr-country'), CK.teams.TEAMS.filter((t) => !t.squad && !t.career).map((t) => [t.key, '<i style="--c:' + t.shirt + ';--t:' + t.trim + ';width:14px;height:14px;border-radius:50%;display:inline-block;background:var(--c);border:2px solid var(--t);margin-right:6px"></i>' + t.name]), CNEW.country, (v) => { CNEW.country = v; });
      plates($('cr-role'), Object.keys(ROLES).map((k) => [k, ROLES[k][0]]), CNEW.role, (v) => { CNEW.role = v; });
      plates($('cr-hand'), [['1', 'Right-handed'], ['-1', 'Left-handed']], String(CNEW.hand), (v) => { CNEW.hand = +v; });
      plates($('cr-bowl'), Object.keys(BOWL_TYPES).map((k) => [k, BOWL_TYPES[k][0]]), CNEW.bowl, (v) => { CNEW.bowl = v; });
      plates($('cr-arm'), [['1', 'Right arm'], ['-1', 'Left arm']], String(CNEW.arm), (v) => { CNEW.arm = +v; });
      plates($('cr-ov'), [[5, '5 overs'], [10, '10 overs'], [20, '20 overs']], CNEW.overs, (v) => { CNEW.overs = +v; });
      $('cr-name').oninput = (e) => { CNEW.name = e.target.value; };
      $('cr-start').onclick = () => {
        Sound.play('click');
        const nm = (CNEW.name || '').trim() || 'A. Player', bt = BOWL_TYPES[CNEW.bowl], R = CNEW.role;
        const C2 = { v: 1, name: nm, country: CNEW.country, role: R, hand: CNEW.hand, bowl: CNEW.bowl, arm: CNEW.arm, overs: CNEW.overs, level: 'domestic', xp: 0, games: 0,
          ratings: { bat: R === 'bowl' ? 0.42 : R === 'all' ? 0.66 : 0.72, power: R === 'bowl' ? 0.86 : 0.97, bowl: R === 'bowl' ? 0.72 : R === 'all' ? 0.62 : 0.3, pace: bt[2] - 2 },
          stats: { m: 0, inns: 0, runs: 0, balls: 0, no: 0, hs: 0, f50: 0, h100: 0, wk: 0, bb: 0, rc: 0, bw: 0, br: 0 }, log: [] };
        saveCareer(C2); refreshCareer();
      };
      return;
    }
    const nat = CK.teams.TEAMS.find((t) => t.key === C.country) || CK.teams.TEAMS[0], S = C.stats, r = C.ratings;
    const ave = S.inns - S.no ? (S.runs / (S.inns - S.no)).toFixed(1) : '-', bav = S.wk ? (S.rc / S.wk).toFixed(1) : '-';
    const bar = (lab, v, txt) => '<span>' + lab + '</span><div class="b"><i style="width:' + Math.round(v * 100) + '%"></i></div><b>' + txt + '</b>';
    body.innerHTML = '<div class="cr-card" style="--kit:' + nat.shirt + ';--trim:' + nat.trim + '"><div class="cr-badge">' + esc(C.name.split(' ').map((w) => w[0]).join('').slice(0, 2)) + '</div><div><h3>' + esc(C.name) + '</h3><p>' + esc(ROLES[C.role][0]) + ' &middot; ' + (C.hand < 0 ? 'left-hand bat' : 'right-hand bat') + ((C.role === 'bowl' || C.role === 'all') ? ' &middot; ' + (C.arm < 0 ? 'left-arm ' : '') + BOWL_TYPES[C.bowl][0].toLowerCase() : '') + '</p><p><b>' + (C.level === 'international' ? esc(nat.name) + ', international' : esc(nat.name) + ' A, domestic') + '</b></p></div></div>' +
      '<div class="cr-bars">' + bar('Batting', r.bat, Math.round(r.bat * 100)) + bar('Power', (r.power - 0.8) / 0.4, Math.round(r.power * 100)) + bar('Bowling', r.bowl, Math.round(r.bowl * 100)) + bar('Pace', (r.pace - 20) / 22, Math.round(r.pace * 3.6) + ' km/h') + '</div>' +
      '<div class="cr-stats"><div><b>' + S.m + '</b><small>Matches</small></div><div><b>' + S.runs + '</b><small>Runs</small></div><div><b>' + ave + '</b><small>Average</small></div><div><b>' + S.hs + '</b><small>Best</small></div><div><b>' + S.f50 + '/' + S.h100 + '</b><small>50s/100s</small></div><div><b>' + S.wk + '</b><small>Wickets</small></div><div><b>' + bav + '</b><small>Bowl ave</small></div><div><b>' + S.bw + '-' + S.br + '</b><small>Best bowling</small></div></div>' +
      (C.level === 'domestic' ? '<p class="lede fine">The selectors are watching: ' + Math.min(100, Math.round(selectionScore(C))) + '% of the way to a call-up.</p>' : '') +
      '<div class="btns"><button class="plate leather" id="cr-play">Next match</button><button class="plate" id="cr-del">Retire</button></div>' +
      (C.log.length ? '<div class="tr-res"><h4>Recent matches</h4>' + C.log.slice(0, 6).map((x) => '<span>' + esc(x) + '</span>').join('') + '</div>' : '');
    $('cr-play').onclick = () => { Sound.play('click'); careerMatch(C); };
    $('cr-del').onclick = () => { const b = $('cr-del'); if (b.dataset.sure) { saveCareer(null); refreshCareer(); } else { b.dataset.sure = 1; b.textContent = 'Press again to retire for good'; } };
  }
  function selectionScore(C) {
    const S = C.stats, ave = S.inns - S.no ? S.runs / (S.inns - S.no) : 0;
    return Math.max(ave / 40 * (Math.min(S.inns, 5) / 5), S.wk / 14, (C.xp || 0) / 900) * 100;
  }
  function careerMatch(C) {
    const opps = CK.teams.TEAMS.filter((t) => !t.squad && !t.career && !t.custom && t.key !== C.country);
    const seed = newSeed(), r = CK.util.makeRng(seed).fork('fixture'), opp = r.pick(opps);
    const info = careerTeams(C, opp.key);
    G.careerInfo = { id: info.id, name: C.name };
    const g = r.pick(CK.GROUNDS);
    startToss({ seed, format: C.overs === 20 ? 't20' : 'short', overs: C.overs, user: 'CRM', opp: 'CRO', difficulty: C.level === 'international' ? 'hard' : 'medium', pitch: g.pitch, weather: r.chance(0.25) ? 'overcast' : 'sunny', night: r.chance(0.4), ground: g.key, autoRun: G.set.autoRun, career: true, careerOpp: opp.key });
  }
  // is the next ball one the career player is in? if not, play moves on without him
  function careerFocus(m) {
    const ci = G.careerInfo;
    if (!ci) return true;
    const inn = m.inn;
    if (inn.side === 'user') return !!inn.bat[inn.striker] && inn.bat[inn.striker].name === ci.name;
    return inn.bowler === ci.id;
  }
  // the captain gives the career bowler every other over while he has overs left
  function careerBowler(m) {
    const ci = G.careerInfo, opts = m.bowlerOptions();
    const me = opts.find((b) => b.id === ci.id && b.ok);
    if (me && m.overNo % 2 === (m.inn.side === 'ai' ? 0 : 1)) return me.id;
    const others = opts.filter((b) => b.ok && b.id !== ci.id);
    return others.length ? m.suggestBowler(m.rng) === ci.id ? others[0].id : m.suggestBowler(m.rng) : opts.find((b) => b.ok).id;
  }
  function careerAfter(m) {
    const C = loadCareer();
    if (!C || !m.o.career) return '';
    const S = C.stats, nm = C.name;
    let bat = null, bowl = null;
    for (const inn of m.innings) {
      if (inn.side === 'user') { const b = inn.bat.find((x) => x.name === nm); if (b && b.came) bat = b; }
      else { const f = Object.values(inn.bowl).find((x) => x.name === nm); if (f && f.balls) bowl = f; }
    }
    S.m++;
    let xp = 10 + (m.result.winner === 'user' ? 15 : 0);
    if (bat) {
      S.inns++; S.runs += bat.runs; S.balls += bat.balls; if (!bat.out) S.no++; if (bat.runs > S.hs) S.hs = bat.runs;
      if (bat.runs >= 100) { S.h100++; CK.Records.unlock('careerTon'); } else if (bat.runs >= 50) S.f50++;
      xp += bat.runs * 1.2 + Math.max(0, bat.runs - bat.balls) * 0.5;
    }
    if (bowl) {
      S.wk += bowl.wkts; S.bb += bowl.balls; S.rc += bowl.runs;
      if (bowl.wkts > S.bw || (bowl.wkts === S.bw && bowl.runs < S.br)) { S.bw = bowl.wkts; S.br = bowl.runs; }
      xp += bowl.wkts * 22 + Math.max(0, bowl.balls * 1.3 - bowl.runs) * 0.8;
    }
    C.xp = (C.xp || 0) + xp;
    // practice makes better: a little after every game, more after a good one
    const r = C.ratings;
    if (bat) { r.bat = Math.min(0.96, r.bat + 0.002 + bat.runs * 0.00028); r.power = Math.min(1.2, r.power + bat.sixes * 0.003 + 0.001); }
    if (bowl) { r.bowl = Math.min(0.95, r.bowl + 0.002 + bowl.wkts * 0.006); r.pace = Math.min(BOWL_TYPES[C.bowl][2] + 3, r.pace + 0.05 + bowl.wkts * 0.06); }
    const line = (C.level === 'international' ? '' : 'A side: ') + m.result.text + '. ' + (bat ? bat.runs + (bat.out ? '' : '*') + ' (' + bat.balls + ')' : 'did not bat') + (bowl ? ', ' + bowl.wkts + '-' + bowl.runs : '');
    C.log.unshift(line); if (C.log.length > 20) C.log.length = 20;
    let note = 'Career: ' + (bat ? bat.runs + (bat.out ? '' : '*') + ' with the bat' : 'did not bat') + (bowl ? ', ' + bowl.wkts + '-' + bowl.runs + ' with the ball' : '') + '. +' + Math.round(xp) + ' XP.';
    if (C.level === 'domestic' && S.m >= 3 && selectionScore(C) >= 100) {
      C.level = 'international';
      note += ' <b>You have been called up to the national side!</b>';
      CK.Records.unlock('careerCap');
    }
    saveCareer(C);
    return note;
  }

  // ---- the academy: short lessons, each with one thing to do
  const LESSONS = [
    { key: 'timing', name: 'Timing', mode: 'nets', bowl: 'fast', need: 3, text: 'Play three shots with <b>Perfect</b> timing. Hold a direction and press S, or tap Stroke, as the ball arrives at you, not when it is bowled.',
      check: (o) => o.shot && o.shot.kind === 'hit' && o.shot.label === 'Perfect' },
    { key: 'place', name: 'Placement', mode: 'nets', bowl: 'swing', need: 4, text: 'Hold a direction as you play. Hit <b>two through the off side and two through the leg side</b>.',
      check: (o, L) => { if (!o.shot || o.shot.kind !== 'hit' || !o.hitTo) return false; const off = o.hitTo.x * (o.mir || 1) > 2, leg = o.hitTo.x * (o.mir || 1) < -2; if (off && (L.off || 0) < 2) { L.off = (L.off || 0) + 1; return true; } if (leg && (L.leg || 0) < 2) { L.leg = (L.leg || 0) + 1; return true; } return false; } },
    { key: 'loft', name: 'Going aerial', mode: 'nets', bowl: 'off', need: 2, text: 'Press D, or tap Loft, to hit over the top. <b>Clear the infield twice.</b> Get to the pitch of the ball first.',
      check: (o) => o.shot && o.shot.kind === 'hit' && o.shot.type === 'loft' && o.hitTo && Math.hypot(o.hitTo.x, o.hitTo.z - 9) > 33 },
    { key: 'sweep', name: 'The sweep', mode: 'nets', bowl: 'off', need: 2, text: 'Against the spinner, press W, or tap Sweep, as the ball lands. <b>Score off the sweep twice.</b> Hold left or right for the reverse.',
      check: (o) => o.shot && o.shot.sweep && o.bat > 0 },
    { key: 'run', name: 'Running', mode: 'run', bowl: 'mixed', need: 6, text: 'You call the runs now. After the shot, press S to run and A to send him back. <b>Take six runs.</b>',
      check: (o) => (!o.boundary && o.bat > 0 ? o.bat : 0) },
    { key: 'line', name: 'Line and length', mode: 'bowl', need: 4, text: 'Move the target with the arrows, then S to run in and S again in the green. <b>Bowl four dot balls.</b>',
      check: (o) => o.legal && o.total === 0 },
    { key: 'wicket', name: 'Take a wicket', mode: 'bowl', need: 1, text: 'Mix it up: the delivery wheel (1 to 5), yorkers and bouncers from the length list. <b>Get a batsman out.</b>',
      check: (o) => !!o.wicket },
  ];
  function acadDone() { try { return JSON.parse(CK.ls.getItem('topofoff.academy') || '{}') || {}; } catch (e) { return {}; } }
  function startLesson(L) {
    if (!L) return;
    Sound.init(); Sound.play('click'); Voice.hush();
    G.academy = { L, n: 0 };
    if (L.mode === 'bowl') {
      G.nets = null; G.challenge = null;
      launch(new CK.Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: false, difficulty: 'easy', pitch: 'flat', autoRun: true, noRain: true }));
    } else {
      G.challenge = null; G.nets = { type: L.bowl, balls: 0, middled: 0, early: 0, late: 0, missed: 0, edged: 0, left: 0 };
      launch(new CK.Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: true, difficulty: 'easy', pitch: 'flat', autoRun: L.mode !== 'run', noRain: true }));
      $('h-note').classList.add('hidden');
    }
    Hud.callout('Academy', L.name, 'gold');
    lessonCard();
  }
  function lessonCard() {
    const A = G.academy, el = $('h-lesson');
    if (!A) { el.classList.add('hidden'); return; }
    el.innerHTML = '<b>' + A.L.name + '</b><span>' + A.L.text + '</span><div class="pg">' + Array.from({ length: A.L.need }, (_, i) => '<i class="' + (i < A.n ? 'on' : '') + '"></i>').join('') + '</div>';
    el.classList.remove('hidden');
  }
  // after each ball: did that count? returns true if the lesson is finished
  function lessonBall(o) {
    const A = G.academy;
    if (!A) return false;
    const r = A.L.check(o, A);
    if (r) { A.n = Math.min(A.L.need, A.n + (r === true ? 1 : r)); Sound.play('click'); lessonCard(); }
    return A.n >= A.L.need;
  }
  function lessonDone() {
    const A = G.academy, i = LESSONS.indexOf(A.L), next = LESSONS[i + 1];
    const d = acadDone(); d[A.L.key] = true;
    try { CK.ls.setItem('topofoff.academy', JSON.stringify(d)); } catch (e) { /* no storage */ }
    if (LESSONS.every((l) => d[l.key])) CK.Records.unlock('academy');
    G.deadHandled = true; G.afterFn = null; G.frozen = true;
    Sound.play('cheer', true);
    Hud.panel('<h2>Lesson <span>complete</span></h2><p class="lede"><b>' + A.L.name + '.</b> ' + (next ? 'Next: ' + next.name + '.' : 'That is the whole academy done. You are ready for the middle.') + '</p>' +
      '<div class="btns">' + (next ? '<button class="plate leather" data-auto="1" data-p="next">Next lesson</button>' : '') + '<button class="plate"' + (next ? '' : ' data-auto="1"') + ' data-p="menu">Back to the academy</button></div>');
    layout();
    $('panel-in').onclick = (e) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      if (b.dataset.p === 'next') startLesson(next); else { Sound.play('click'); toMenu(); show('chal'); }
    };
  }

  // ---- the nets: nothing counts, and every ball tells you how the timing was
  function startNets(type) {
    Sound.init(); Sound.play('click'); Voice.hush();
    G.challenge = null; G.academy = null; G.nets = { type, balls: 0, middled: 0, early: 0, late: 0, missed: 0, edged: 0, left: 0 };
    launch(new CK.Match({ seed: newSeed(), format: 'short', overs: 50, user: G.set.team, opp: G.set.opp, userBatsFirst: true, difficulty: G.set.difficulty, pitch: G.set.pitch, autoRun: true }));
    Hud.callout('Nets', 'Batting practice. Nothing here counts', 'gold');
    netsNote();
  }
  function netsBowler() {
    const N = G.nets, m = G.match, row = NETS.find((n) => n[0] === N.type) || NETS[4];
    const idx = row[2] >= 0 ? row[2] : [7, 8, 6, 9, 10, 5][m.overNo % 6];
    return m.bowlTeam.players[idx].id;
  }
  function netsNote() {
    const N = G.nets, el = $('h-note');
    el.innerHTML = 'Nets &middot; <b>' + N.balls + '</b> balls &middot; middled <b>' + N.middled + '</b> &middot; early ' + N.early + ' &middot; late ' + N.late + ' &middot; missed ' + N.missed;
    el.classList.remove('hidden');
  }
  // what the stroke was like, in words and hundredths of a second
  function netsBall(o) {
    const N = G.nets, sh = o.shot;
    N.balls++;
    let msg;
    if (!sh) { N.left++; msg = 'Left alone'; }
    else {
      const ms = Math.round(Math.abs(sh.dt || 0) * 100) / 100, when = sh.dt < 0 ? 'early' : 'late';
      const off = sh.label === 'Perfect' ? 'Timing spot on' : cap(when) + ' by ' + ms.toFixed(2) + ' s';
      if (sh.label !== 'Perfect') N[when]++;
      if (sh.kind === 'miss') { N.missed++; msg = 'Missed it. ' + (sh.why === 'reach' ? 'Wrong stroke for that ball' : sh.why === 'no direction' ? 'Hold a direction for one that wide, or at the body' : off); }
      else if (sh.kind === 'edge') { N.edged++; msg = sh.edge + '. ' + (sh.why === 'no direction' ? 'Hold a direction for one like that' : sh.skied ? 'Wrong ball to hit in the air' : off); }
      else { if (sh.label === 'Perfect') N.middled++; msg = sh.shot + '. ' + off; }
    }
    if (o.wicket) msg += '. That would have been out, ' + o.wicket.how;
    Hud.toast(msg, 3);
    netsNote();
  }
  const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);

  // ---- simulating: the computer plays both sides until the point asked for
  function simulate(mode) {
    const m = G.match, sim = G.sim;
    if (!m || m.done || G.nets || G.challenge) return;
    const inn = m.inn, name = m.batTeam.name, r0 = inn.runs, w0 = inn.wkts, b0 = inn.balls;
    let res = null, overs = 0, n = 0;
    m.autoPlay = true;
    try {
      while (n++ < 4000) {
        if (m.needBowler) m.setBowler(m.o.career && m.inn.side === 'ai' && G.careerInfo ? careerBowler(m) : m.suggestBowler(m.rng));
        if (mode === 'focus' && careerFocus(m)) break;
        sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
        let g = 0;
        while (sim.phase !== 'dead' && g++ < 200000) sim.update(1 / 60);
        sim.events.length = 0;
        const o = sim.outcome;
        res = m.apply(o);
        if (res.inningsEnd || res.matchEnd || res.rain) break;
        if (mode === 'wicket' && o.wicket) break;
        if (res.overEnd && (mode === 'over' || (mode === 'five' && ++overs >= 5))) break;
      }
    } finally { m.autoPlay = false; }
    G.paused = false; G.pick = null; G.last = null; G.mem = null;
    G.deadHandled = true; G.afterFn = null; G.show = null; Hud.strip(null); Hud.clearWipe();               // the ball just simulated is already in the book
    Hud.closePanel(); layout(); scoreboard3d(); Hud.update(m, null);
    const balls = inn.balls - b0;
    if (mode === 'focus') { if (balls) Hud.toast('Play moves on: ' + name + ' ' + inn.runs + '-' + inn.wkts, 2.6); }
    else Hud.toast('Simulated ' + (balls === 6 ? 'the over' : balls > 6 ? m.oversText(balls) + ' overs' : balls + (balls === 1 ? ' ball' : ' balls')) + ': ' + name + ' ' + (inn.runs - r0) + ' runs, ' + (inn.wkts - w0) + (inn.wkts - w0 === 1 ? ' wicket' : ' wickets'), 5);
    saveMatch();
    if (res && res.matchEnd) showResult();
    else if (res && res.inningsEnd) showInnings();
    else if (res && res.rain) rainBreak(res.rain, () => nextBall());
    else { nextBall(); if (mode !== 'focus') { Voice.hush(); Voice.say(Talk.rejoin(m)); } }
  }

  // ---- the toss
  function startToss(cfgIn) {
    const cfg = cfgIn || matchCfg(); if (!cfg.seed) cfg.seed = newSeed();
    const a = CK.teams.build(cfg.user), b = CK.teams.build(cfg.opp);
    G.state = 'toss'; G.paused = false;
    G.toss = { cfg, a, b, luck: new CK.Toss(cfg), stage: '', t: 0, call: '', side: '', userBats: true };
    Hud.show(false); Hud.closePanel();
    applyGround(cfg.ground);
    G.view.tossSetup(a, b); { const fin = finalOf(cfg); G.world.props.cup(fin ? { x: -5.9, z: 0, yaw: -Math.PI / 2 } : null, fin && [fin[0], 'Final']); }
    G.world.setConditions(cfg.weather || 'sunny', !!cfg.night && cfg.format !== 'test');
    G.world.props.teams(a, b); G.world.crowd.colors(a.shirt, b.shirt, a.trim, b.trim); G.world.crowd.react(0.6, 5);
    const f = CK.FORMATS[cfg.format];
    $('t-kick').textContent = a.name + ' v ' + b.name + ' · ' + (cfg.format === 'short' ? cfg.overs + ' overs' : f.name);
    show('toss'); tossStage('call');
    Talk.reset(CK.util.makeRng(cfg.seed).fork('walk')); Voice.hush(); Voice.say(Talk.walkOut());
  }
  function tossStage(stage) {
    const T = G.toss, text = $('t-text'), btns = $('t-btns'), coin = $('t-coin');
    T.stage = stage;
    if (stage === 'call') {
      coin.classList.remove('spin'); coin.style.setProperty('--rest', '0deg');
      text.textContent = 'The captains are in the middle and the coin is going up. Your call.';
      btns.innerHTML = '<button class="plate" data-call="H" data-auto="1">Heads</button><button class="plate" data-call="T">Tails</button>';
    } else if (stage === 'flip') {
      T.side = T.luck.flip();
      coin.style.setProperty('--rest', (T.side === 'H' ? 1800 : 1980) + 'deg');
      void coin.offsetWidth; coin.classList.add('spin');
      text.textContent = (T.call === 'H' ? 'Heads' : 'Tails') + ' is the call…';
      btns.innerHTML = ''; T.t = 2.45;
    } else if (stage === 'result') {
      const name = T.side === 'H' ? 'Heads' : 'Tails', won = T.side === T.call;
      G.world.crowd.react(0.45, 2.5);
      if (won) {
        text.innerHTML = name + ' it is. <b>You win the toss.</b> What will you do?';
        btns.innerHTML = '<button class="plate leather" data-bat="1" data-auto="1">Bat first</button><button class="plate leather" data-bat="0">Bowl first</button>';
      } else if (T.cfg.versus) {
        // two players: the other player has won it and chooses
        text.innerHTML = name + '. <b>' + esc(T.b.name) + ' (player 2) win the toss.</b> What will they do?';
        btns.innerHTML = '<button class="plate leather" data-bat="0" data-auto="1">' + esc(T.b.name) + ' bat first</button><button class="plate leather" data-bat="1">' + esc(T.b.name) + ' bowl first</button>';
      } else {
        const aiBats = T.luck.aiBats();
        T.userBats = !aiBats;
        text.innerHTML = name + '. <b>' + esc(T.b.name) + ' win the toss</b> and will ' + (aiBats ? 'bat' : 'bowl') + ' first.';
        btns.innerHTML = '<button class="plate leather" data-go="1" data-auto="1">' + (aiBats ? 'Take the field' : 'Pad up') + '</button>';
        Voice.say(Talk.toss(T.b.name, aiBats ? 'bat' : 'bowl'));
      }
    }
    const b = btns.querySelector('[data-auto]');
    if (b) setTimeout(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }, 30);
  }
  function tossPick(d) {
    const T = G.toss;
    if (!T) return;
    Sound.play('click');
    if (T.stage === 'call' && d.call) { T.call = d.call; tossStage('flip'); }
    else if (T.stage === 'result' && d.bat !== undefined) { T.userBats = d.bat === '1'; Voice.say(Talk.toss(T.a.name, T.userBats ? 'bat' : 'bowl')); startMatch(T.userBats, T.cfg, true); }
    else if (T.stage === 'result' && d.go) startMatch(T.userBats, T.cfg, true);
  }
  function tossTick(dt) {
    const T = G.toss;
    if (T.stage === 'flip') { T.t -= dt; if (T.t <= 0) tossStage('result'); }
  }

  function resumeMatch(j) {
    if (j.o && j.o.career) { const C = loadCareer(); if (C) { const info = careerTeams(C, j.o.careerOpp || 'AUS'); G.careerInfo = { id: info.id, name: C.name }; } }
    if (j.o && !j.o.seed) j.o.seed = newSeed();                    // saved by an older version of the game
    G.match = CK.Match.fromJSON(j);
    const m = G.match;
    applyGround(m.o.ground); Input.versus = !!m.o.versus;
    if (m.next && !m.next.end) m.startNextInnings(!!m.next.followOn && m.next.followOn.by === 'ai' && m.aiFollowOn());   // saved at an innings break
    G.state = 'match'; G.paused = false; G.toss = null;
    show(null); Hud.show(true); Hud.closePanel();
    $('touch').classList.toggle('hidden', !Input.touch);
    Talk.reset(m.rng.fork('talk'));
    G.sim = newSim(m);
    G.world.setPitch(m.pitch); G.view.dusty = m.pitch === 'dusty';
    G.world.setConditions(m.weather, m.night);
    dress(); layout(); crowdColors();
    nextBall();
  }

  function toMenu() {
    G.state = 'menu'; G.paused = false; G.pick = null; G.toss = null; G.replay = null; G.ask = null; G.challenge = null; G.nets = null; G.academy = null;
    $('h-lesson').classList.add('hidden');
    $('hud').classList.remove('replaying', 'cine', 'cutaway'); G.show = null; Hud.strip(null); Hud.clearWipe(); G.view.closeUps([]); G.view.hideTrack(); $('h-report').classList.add('hidden');
    Voice.hush(); Talk.reset();
    Hud.show(false); Hud.closePanel(); Hud.hideMeter(); Hud.hideDeliveries(); CK.Gfx.hideLowerThird();
    $('touch').classList.add('hidden');
    G.world.props.cup(null); G.world.props.covers(false); $('rain').classList.add('hidden'); startDemo(); show('home');
  }

  function scoreboard3d() {
    const m = G.match, inn = m.inn, ch = m.chase();
    const ld = m.isTest ? m.lead() : 0;
    const t = m.batTeam, last = (n) => n.replace(/^\S+\s/, '').toUpperCase(), bp = inn.bowler ? m.bowlerPlayer() : null, fig = bp ? inn.bowl[bp.id] : null, a = inn.bat[inn.striker], b = inn.bat[inn.nonStriker];
    G.world.setScoreboard({ name: t.name.toUpperCase(), key: t.key, shirt: t.shirt, trim: t.trim, bshirt: m.bowlTeam.shirt, score: inn.runs + '-' + inn.wkts, overs: m.oversText(inn.balls),
      line: ch && ch.need > 0 ? (ch.left > 300 ? 'NEED ' + ch.need + ' TO WIN' : 'NEED ' + ch.need + ' FROM ' + ch.left)
        : m.isTest && m.cur > 0 ? (ld >= 0 ? 'LEAD BY ' + ld : 'TRAIL BY ' + (-ld)) : (m.isTest ? 'DAY ' + m.day + '   ' : '') + 'RUN RATE ' + m.runRate().toFixed(2),
      bats: [a, b].filter(Boolean).map((x, i) => ({ name: last(x.name), r: x.runs, b: x.balls, on: i === 0 })), bowler: bp ? { name: last(bp.name), fig: fig.wkts + '-' + fig.runs } : null });
  }

  function nextBall() {
    const m = G.match, sim = G.sim;
    m.manualField = G.set.fielding === 'manual';
    if (m.o.career && G.careerInfo && G.state === 'match' && !m.done) {
      // the career player only plays his own balls: everything else goes by quickly
      if (m.needBowler) m.setBowler(m.inn.side === 'ai' ? careerBowler(m) : m.suggestBowler(m.rng));
      if (!careerFocus(m)) { simulate('focus'); return; }
    }
    if (G.nets && m.needBowler) m.setBowler(netsBowler());
    if (m.needBowler) {
      if (m.userBowls) {
        // set the field with a likely bowler so the ground is not empty behind the panel
        const sug = m.suggestBowler(), had = !!m.inn.bowl[sug];
        m.setBowler(sug);
        sim.cfg.diff = m.simDiff(); sim.newBall(m.ballCtx());
        m.inn.bowler = null; if (!had) delete m.inn.bowl[sug];
        G.view.setFlip(m.overNo % 2 === 1); G.view.newBall(); G.view.hideMarker();
        scoreboard3d(); Hud.update(m, null); Hud.hint(''); Hud.hideMeter(); Hud.hideDeliveries();
        openBowlerPick();
        return;
      }
      m.setBowler(m.suggestBowler(m.rng));
    }
    sim.cfg.diff = m.simDiff();
    sim.newBall(m.ballCtx());
    if (G.state === 'match' && !G.nets && m.inn.bowler && m.inn.over.length === 0 && G.lastCardBowler !== m.cur + ':' + m.overNo) {
      G.lastCardBowler = m.cur + ':' + m.overNo;
      const bp = m.bowlerPlayer(), fig = m.inn.bowl[bp.id];
      if (!fig.balls) setTimeout(() => { if (G.match === m) CK.Gfx.lowerThird(CK.Gfx.bowlerCard(m.bowlTeam, bp, fig), 4); }, 300);
    }
    if (m.userBowls && G.mem && G.mem.id === m.inn.bowler) { sim.aim.x = G.mem.x; sim.aim.z = G.mem.z; sim.setVar(G.mem.v); }
    G.view.setFlip(m.overNo % 2 === 1);
    G.view.newBall();
    G.after = 0; G.afterFn = null; G.deadHandled = false; G.frozen = false; G.reviewed = false; G.show = null;
    REC.snaps.length = 0; REC.events.length = 0; REC.T = 0; REC.tail = 0;
    scoreboard3d();
    if (G.state === 'match') {
      Hud.update(m, G.last); refreshBowlUi();
      // a word of coaching the first time each discipline comes up
      const down = G.view.camAxes(viewCtx()).fz > 0;
      if (m.userBats && !G.coach.bat) { G.coach.bat = true; Hud.toast((G.newCam ? Input.touch ? 'New camera. ' : 'New camera, behind the bowler (C changes it). ' : Input.touch ? 'Tap Stroke as the ball pitches. ' : 'Press S as the ball pitches. ') + (Input.touch ? 'Push the stick' : 'Hold an arrow') + ' the way you want it to go' + (down ? ': down is straight, back past the bowler.' : ': up is straight.'), 7); G.newCam = false; }
      else if (m.userBowls && !G.coach.bowl) { G.coach.bowl = true; Hud.toast(Input.touch ? 'The stick moves the target. Tap Bowl to run in, and again to let it go.' : 'Arrows move the target. S to run in, S again to let it go.', 6); }
    }
  }

  function refreshBowlUi() {
    const m = G.match, sim = G.sim;
    if (G.state === 'match' && m.userBowls && sim.phase === 'pre') {
      Hud.deliveries(CK.ai.varsFor(sim.d.bowler, sim.armS), sim.varIdx, FLD.fieldName(sim.d.field), m.powerplay && !m.customField,
        (i) => { sim.setVar(i); Sound.play('click'); refreshBowlUi(); }, cycleField, sim.around, toggleAround, openFieldEditor, sim.isSpin,
        (z) => { if (sim.phase === 'pre') { sim.aim.z = z; Sound.play('click'); } });
    } else Hud.hideDeliveries();
  }
  // a change to the field or the angle: set the ball up again, keeping the aim
  function rebowl(fn) {
    const m = G.match, sim = G.sim;
    if (!m.userBowls || sim.phase !== 'pre') return;
    const keep = { x: sim.aim.x, z: sim.aim.z, v: sim.varIdx };
    fn(m);
    sim.newBall(m.ballCtx());
    sim.aim.x = keep.x; sim.aim.z = keep.z; sim.setVar(keep.v);
    G.view.newBall();
    Sound.play('click');
    refreshBowlUi();
  }
  function toggleAround() { rebowl((m) => { m.userAround = !m.userAround; }); }

  // ---- setting the field by hand: a map of the ground, pick a man, then pick his new place
  const FIELD_SPOTS = Object.keys(FLD.POS).concat(FLD.CLOSE);
  function openFieldEditor() {
    const m = G.match, sim = G.sim;
    if (!m.userBowls || sim.phase !== 'pre') return;
    G.paused = true;
    const list = sim.fielders.slice(2).map((f) => f.pos);
    let sel = -1;
    const kx = sim.keeper.hx !== undefined ? sim.keeper.hx : sim.keeper.x, kz = sim.keeper.hz !== undefined ? sim.keeper.hz : sim.keeper.z;
    const at = (p) => FLD.CLOSE.indexOf(p) >= 0 ? FLD.closeSpot(p, kx, kz, sim.isSpin) : FLD.POS[p];
    const S = 2.05, cx = 150, cy = 140, X = (x) => cx - x * S, Y = (z) => cy - z * S * 0.95;     // seen from behind the bowler: the striker at the top, off side on the left
    const draw = () => {
      const deep = list.filter(FLD.isDeep).length, ok = deep <= m.maxDeep;
      let svg = '<svg viewBox="0 0 300 290" class="fe-map"><ellipse cx="150" cy="' + Y(0) + '" rx="' + (CK.F.BOUND_A * S) + '" ry="' + (CK.F.BOUND_B * S * 0.95) + '" fill="#2c7a41" stroke="#f3efe2" stroke-width="2"/>' +
        '<rect x="' + (cx - 27.4 * S) + '" y="' + (Y(10) - 27.4 * S * 0.95) + '" width="' + (54.8 * S) + '" height="' + (20 * S * 0.95 + 54.8 * S * 0.95) + '" rx="' + (27.4 * S) + '" fill="none" stroke="rgba(243,239,226,.45)" stroke-dasharray="4 4"/>' +
        '<rect x="' + (cx - 3) + '" y="' + Y(10.5) + '" width="6" height="' + (21 * S * 0.95) + '" fill="#dcc68c"/>' +
        '<text x="' + (cx - 95) + '" y="280" class="fe-side">OFF</text><text x="' + (cx + 70) + '" y="280" class="fe-side">LEG</text>';
      for (const p of FIELD_SPOTS) {
        if (list.indexOf(p) >= 0) continue;
        const [x, z] = at(p);
        svg += '<g class="fe-spot" data-p="' + p + '"><circle cx="' + X(x) + '" cy="' + Y(z) + '" r="7"/><title>' + FLD.LABEL[p] + '</title></g>';
      }
      const kxz = [kx, kz];
      svg += '<circle cx="' + X(kxz[0]) + '" cy="' + Y(kxz[1]) + '" r="5" fill="' + m.bowlTeam.shirt + '" stroke="#0f211b"/>';
      svg += '<circle cx="' + X(0.7) + '" cy="' + Y(-12) + '" r="5" fill="' + m.bowlTeam.shirt + '" stroke="#0f211b"/>';
      list.forEach((p, i) => {
        const [x, z] = at(p);
        svg += '<g class="fe-man' + (i === sel ? ' on' : '') + '" data-i="' + i + '"><circle cx="' + X(x) + '" cy="' + Y(z) + '" r="8" fill="' + m.bowlTeam.shirt + '"/><text x="' + X(x) + '" y="' + (Y(z) - 11) + '">' + FLD.LABEL[p] + '</text></g>';
      });
      svg += '</svg>';
      // the same thing as lists, which are easier to hit than men standing shoulder to shoulder in the slips
      const chips = '<div class="fe-list">' + list.map((p, i) => '<button class="plate' + (i === sel ? ' on' : '') + '" data-m="' + i + '">' + FLD.LABEL[p] + (FLD.isDeep(p) ? ' <small>deep</small>' : '') + '</button>').join('') + '</div>';
      const free = FIELD_SPOTS.filter((p) => list.indexOf(p) < 0);
      const group = (name, f) => { const g = free.filter(f); return g.length ? '<div class="fe-grp"><span>' + name + '</span>' + g.map((p) => '<button class="plate" data-q="' + p + '">' + FLD.LABEL[p] + '</button>').join('') + '</div>' : ''; };
      const places = sel < 0 ? '' : '<div class="fe-places">' + group('Close', (p) => FLD.CLOSE.indexOf(p) >= 0 || p === 'gully') +
        group('Off side', (p) => FLD.POS[p] && !FLD.isDeep(p) && p !== 'gully' && FLD.POS[p][0] > 0) + group('Leg side', (p) => FLD.POS[p] && !FLD.isDeep(p) && FLD.POS[p][0] < 0) +
        group('Deep', (p) => FLD.isDeep(p)) + '</div>';
      Hud.panel('<h2>Set the <span>field</span></h2><p class="lede fine">' + (sel < 0 ? 'Pick a fielder, then the place you want him.' : 'Now pick a new place for ' + FLD.LABEL[list[sel]].toLowerCase() + '.') +
        ' <b class="' + (ok ? '' : 'bad') + '">' + deep + ' of ' + m.maxDeep + '</b> outside the circle' + (m.powerplay ? ' in the powerplay' : '') + '.' + (sim.mir < 0 ? ' Shown as for a right-hander: it is mirrored for the left-hander.' : '') + '</p><div class="fe-wrap">' + svg + '<div>' + chips + places + '</div></div>' +
        '<div class="btns"><button class="plate leather" data-p="done"' + (ok ? '' : ' disabled') + '>Use this field</button><button class="plate" data-p="from">Start from: ' + FLD.fieldName(sim.d.field) + '</button><button class="plate" data-p="cancel">Cancel</button></div>');
      layout();
    };
    draw();
    $('panel-in').onclick = (e) => {
      const man = e.target.closest('.fe-man') || e.target.closest('[data-m]'), spot = e.target.closest('.fe-spot') || e.target.closest('[data-q]'), b = e.target.closest('[data-p]:not(.fe-spot)');
      if (man) { const i = +(man.dataset.i !== undefined ? man.dataset.i : man.dataset.m); sel = sel === i ? -1 : i; Sound.play('click'); draw(); return; }
      if (spot && sel >= 0) { list[sel] = spot.dataset.p || spot.dataset.q; sel = -1; Sound.play('click'); draw(); return; }
      if (spot) return;
      if (!b) return;
      if (b.dataset.p === 'cancel' || b.dataset.p === 'from') {
        if (b.dataset.p === 'from') { const k = sim.d.field; const src = Array.isArray(k) ? k : FLD.PRESETS[k].list; list.splice(0, 9, ...src); sel = -1; draw(); return; }
        G.paused = false; Hud.closePanel(); layout(); return;
      }
      if (b.dataset.p === 'done') {
        G.paused = false; Hud.closePanel(); layout();
        rebowl((mm) => { mm.customField = list.slice(); mm.userField = 'custom'; });
        Hud.toast('Your field is set', 1.6);
      }
    };
  }
  function cycleField() {
    const m = G.match, sim = G.sim;
    if (!m.userBowls || sim.phase !== 'pre' || (m.powerplay && !m.customField)) return;
    const keep = { x: sim.aim.x, z: sim.aim.z, v: sim.varIdx };
    m.cycleField();
    sim.newBall(m.ballCtx());
    sim.aim.x = keep.x; sim.aim.z = keep.z; sim.setVar(keep.v);
    G.view.newBall();
    Sound.play('click');
    refreshBowlUi();
  }

  function openBowlerPick() {
    const m = G.match, inn = m.inn, opts = m.bowlerOptions(), sug = m.suggestBowler(m.rng);
    G.pick = opts;
    const actionOf = (id) => { const p = m.bowlTeam.players.find((q) => q.id === id); return p && p.bowl ? ', ' + CK.bowlers.of(p.bowl).name.replace(/^\w/, (c) => c.toLowerCase()) : ''; };
    const lastOver = inn.overs[inn.overs.length - 1];
    let h = '<h2>Over <span>' + (m.overNo + 1) + '</span>' + (m.isTest ? '' : ' of ' + m.overs) + '</h2><p class="lede">' +
      (lastOver ? 'The last over went for <b>' + lastOver.runs + '</b>. ' : '') + m.batTeam.name + ' are <b>' + inn.runs + '-' + inn.wkts + '</b>. Who bowls?</p><div class="list">';
    opts.forEach((b, i) => {
      h += '<button class="plate" data-id="' + b.id + '"' + (b.ok ? '' : ' disabled') + (b.id === sug ? ' data-auto="1"' : '') + '><i>' + (i + 1) + '</i><span>' + b.name +
        '<small> ' + b.label + ', ' + b.kmh + ' km/h' + actionOf(b.id) + (b.why ? '. ' + b.why : '') + '</small></span><span class="fig">' +
        (b.fig ? m.oversText(b.fig.balls) + '-' + b.fig.runs + '-' + b.fig.wkts : 'yet to bowl') + '</span></button>';
    });
    Hud.panel(h + '</div>');
    layout();
    $('panel-in').onclick = (e) => { const b = e.target.closest('button[data-id]'); if (b && !b.disabled) chooseBowler(b.dataset.id); };
  }
  function chooseBowler(id) {
    G.match.setBowler(id); G.pick = null;
    Hud.closePanel(); layout(); Sound.play('click');
    nextBall();
  }

  function showInnings() {
    const m = G.match, k = m.cur, inn = m.inn, nx = m.next, tn = (side) => m.teams[side].name;
    const closed = '<b>' + tn(inn.side) + ' ' + inn.runs + '-' + inn.wkts + (inn.declared ? ' declared' : '') + '</b> from ' + m.oversText(inn.balls) + ' overs. ';
    const left = Math.floor(m.matchBallsLeft / 6);
    let side = nx.side, msg, btns;
    const one = (label, fo) => '<button class="plate leather" data-auto="1" data-p="go" data-fo="' + (fo ? 1 : 0) + '">' + label + '</button>';
    if (!m.isTest) {
      msg = tn(side) + ' need <b>' + m.target + '</b> to win, ' + (m.target / m.overs).toFixed(2) + ' an over. ' + (side === 'user' ? 'You bat now.' : 'You bowl now.');
      btns = one(side === 'user' ? 'Start the chase' : 'Defend it');
    } else if (nx.target) {
      msg = tn(side) + ' need <b>' + nx.target + '</b> to win, with ' + left + ' overs left in the match. ' + (side === 'user' ? 'You bat.' : 'You bowl.');
      btns = one(side === 'user' ? 'Start the chase' : 'Bowl them out');
    } else if (nx.followOn && nx.followOn.by === 'user') {
      msg = 'You lead by <b>' + nx.followOn.lead + '</b>, enough to make them bat again straight away. ' + left + ' overs are left in the match.';
      btns = '<button class="plate leather" data-auto="1" data-p="go" data-fo="1">Enforce the follow-on</button><button class="plate" data-p="go" data-fo="0">Bat again</button>';
    } else if (nx.followOn && m.aiFollowOn()) {
      msg = tn(nx.followOn.by) + ' lead by <b>' + nx.followOn.lead + '</b> and enforce the follow-on. You bat again.';
      btns = one('Bat again', true);
    } else {
      const t = m.totals(), d = t[side] - t[side === 'user' ? 'ai' : 'user'];
      msg = tn(side) + (k === 0 ? ' begin their reply' : ' bat again') + (d > 0 ? ', <b>' + d + '</b> ahead' : d < 0 ? ', <b>' + (-d) + '</b> behind' : '') + '. ' + left + ' overs are left. ' + (side === 'user' ? 'You bat.' : 'You bowl.');
      btns = one('Carry on');
    }
    Hud.panel('<h2>Innings <span>break</span></h2><p class="lede">' + closed + msg + '</p><div class="cards">' + Hud.scorecard(m, k) + '</div><div class="btns">' + btns + '</div>');
    layout();
    $('panel-in').onclick = (e) => {
      const b = e.target.closest('[data-p="go"]');
      if (!b) return;
      m.startNextInnings(b.dataset.fo === '1'); G.last = null; G.mem = null;
      Hud.closePanel(); dress(); layout(); Sound.play('click');
      nextBall();
      Voice.say(Talk.intro(m));
      saveMatch();
    };
  }

  // is this match a final? What the plaque under the cup says
  function finalOf(m) {
    const o = m && (m.o || m), T = o && o.tourFx !== undefined ? loadTour() : o && o.leagueFx !== undefined ? loadLeague() : null, f = T && T.fixtures[o.tourFx !== undefined ? o.tourFx : o.leagueFx];
    return f && f.stage === 'final' ? [(o.tourFx !== undefined ? T.name : 'Top of Off League').replace(/ \d{4}$/, ''), 'Champions'] : null;
  }
  // a final has been won: the cup first, with the winners round it, then the card
  function handOver(m, lines) {
    const side = m.teams[m.result.winner], fielding = side === m.bowlTeam; let gone = false;
    const on = () => { if (gone) return; gone = true; clearTimeout(t); removeEventListener('keydown', key, true); removeEventListener('pointerdown', on, true); $('hud').classList.remove('cine'); if (G.match === m) showResult(); }, key = (e) => { if (!e.repeat) on(); };
    const t = setTimeout(on, window.__cupHold || 8200); setTimeout(() => { if (!gone) { addEventListener('keydown', key, true); addEventListener('pointerdown', on, true); } }, 1200);
    $('hud').classList.add('cine'); G.view.cupScene(fielding, lines); Hud.callout('Champions', side.name, 'six'); G.world.boardsFlash('CHAMPIONS', side.shirt, side.trim, 9); G.world.flames(3); G.world.crowd.react(1, 9); Sound.play('cheer', true);
  }
  function showResult() {
    const m = G.match, r = m.result, fin = r.winner && !G.cupShown && G.state === 'match' ? finalOf(m) : null;
    const tourNote = G.cupNote || tourRecord(m) || leagueRecord(m);
    if (fin) { G.cupShown = true; G.cupNote = tourNote; saveMatch(); handOver(m, fin); return; }
    if (m.o.career && !G.careerNote) G.careerNote = careerAfter(m) || ' ';
    const crNote = m.o.career ? G.careerNote : '';
    const head = r.winner === 'user' ? 'You <span>won</span>' : r.winner === 'ai' ? 'You <span>lost</span>' : r.draw ? 'Match <span>drawn</span>' : 'Match <span>tied</span>';
    if (r.winner === 'user') Sound.play('cheer', true);
    G.world.crowd.react(r.winner === 'user' ? 1 : 0.6, 9);
    saveMatch();
    const potm = playerOfMatch(m);
    if (!G.recorded && !m.o.auto && !G.challenge && !G.nets && !G.academy) {
      G.recorded = true;
      CK.Records.addMatch(m, { kind: m.o.tourFx !== undefined ? 'tournament' : m.o.leagueFx !== undefined ? 'league' : m.o.career ? 'career' : 'match', venue: m.o.venue || '', potm: potm ? potm.name + ' (' + potm.line + ')' : '' });
      if (!m.o.versus) matchAchievements(m);
      if (G.afterResult) G.afterResult(m);
    }
    const back = m.o.career ? 'Back to your career' : m.o.leagueFx !== undefined ? 'Back to the league' : tourNote ? 'Back to the tournament' : 'Main menu';
    Hud.panel('<h2>' + head + '</h2><p class="lede"><b>' + r.text + '</b>' + (r.sub ? ' ' + r.sub : '') + '.</p>' +
      (potm ? '<div class="potm"><div><small>Player of the match</small><b>' + potm.name + '</b> ' + potm.team + ' &middot; ' + potm.line + '</div></div>' : '') + performers(m) +
      '<div class="cards">' + m.innings.map((x, i) => Hud.scorecard(m, i)).join('') + '</div>' +
      (tourNote ? '<p class="lede">' + tourNote + '</p>' : '') + (crNote && crNote.trim() ? '<p class="lede">' + crNote + '</p>' : '') +
      '<div class="btns"><button class="plate leather" data-auto="1" data-p="again">' + back + '</button>' + (G.moments && G.moments.length ? '<button class="plate" data-p="hl">Watch highlights (' + G.moments.length + ')</button>' : '') + '</div>');
    layout();
    $('panel-in').onclick = (e) => {
      if (e.target.closest('[data-p="hl"]')) { Sound.play('click'); playHighlights(() => showResult()); return; }
      if (e.target.closest('[data-p="again"]')) {
        Sound.play('click'); const career = m.o.career, league = m.o.leagueFx !== undefined; G.careerNote = null; toMenu();
        if (career) show('career'); else if (league) show('league'); else if (tourNote) show('tour');
      }
    };
  }

  function showGfx(which) {
    Hud.panel('<h2>The <span>numbers</span></h2>' + CK.Gfx.panelHtml(G.match, which) + '<div class="btns"><button class="plate" data-auto="1" data-p="back">Back</button></div>');
    layout();
    $('panel-in').onclick = (e) => {
      const t = e.target.closest('[data-g]');
      if (t) { Sound.play('click'); showGfx(t.dataset.g); return; }
      if (e.target.closest('[data-p="back"]')) { Sound.play('click'); showPause(); }
    };
  }

  function showHelp(fromPause) {
    Hud.panel('<h2>How to <span>play</span></h2>' + Hud.HELP + '<div class="btns"><button class="plate" data-auto="1" data-p="back">Back</button></div>');
    layout();
    $('panel-in').onclick = (e) => {
      if (!e.target.closest('[data-p="back"]')) return;
      Sound.play('click');
      if (fromPause) showPause(); else { Hud.closePanel(); layout(); }
    };
  }
  function showPause() {
    const m = G.match;
    const st = Voice.status();
    const note = st.why === 'none' || st.why === 'novoices' ? 'This browser has no voice to offer, so the commentary is shown as captions.'
      : st.why === 'blocked' ? 'The browser would not let the voice speak here, so the commentary is shown as captions.' : '';
    const cd = m.conditions(), cond = [{ sunny: 'Sunny', golden: 'Evening sun', overcast: 'Overcast, the ball swinging', hazy: 'Hot and hazy' }[cd.weather], cd.night ? 'under lights' : '',
      cd.dew ? 'dew on the outfield' : '', cd.wear > 0.45 ? 'the pitch wearing and turning' : cd.wear > 0.2 ? 'the pitch starting to wear' : ''].filter(Boolean).join(', ');
    Hud.panel('<h2>Paused</h2><p class="lede">' + m.batTeam.name + ' <b>' + m.inn.runs + '-' + m.inn.wkts + '</b> after ' + m.oversText(m.inn.balls) + ' overs. ' + cond + '.</p>' +
      '<div class="btns"><button class="plate leather" data-auto="1" data-p="resume">Resume</button><button class="plate" data-p="help">How to play</button><button class="plate" data-p="quit">Quit match</button></div>' +
      '<div class="btns small"><button class="plate" data-p="cam">Camera: ' + camNow().short + '</button><button class="plate" data-p="gfx">Broadcast graphics</button><button class="plate" data-p="talk">Commentary: ' + TALK_NAMES[G.set.talk].toLowerCase() + '</button>' +
      (st.voices > 1 && G.set.talk === 'voice' ? '<button class="plate" data-p="voice" id="p-voice">Voice: ' + esc(st.voice) + '</button>' : '') +
      (m.userBats && m.canDeclare() ? '<button class="plate" data-p="declare">Declare the innings</button>' : '') + '</div>' +
      (G.nets || G.challenge ? '' : G.sim.phase === 'pre' || G.sim.phase === 'runup'
        ? '<div class="btns sim"><span>Simulate</span><button class="plate" data-p="sim" data-m="over">This over</button><button class="plate" data-p="sim" data-m="wicket">To the next wicket</button>' +
          '<button class="plate" data-p="sim" data-m="five">Five overs</button><button class="plate" data-p="sim" data-m="innings">The innings</button></div>'
        : '<p class="lede fine">You can simulate overs once this ball is finished.</p>') +
      (note && G.set.talk === 'voice' ? '<p class="lede fine">' + note + '</p>' : ''));
    layout();
    $('panel-in').onclick = (e) => {
      const b = e.target.closest('[data-p]');
      if (!b) return;
      Sound.play('click');
      if (b.dataset.p === 'resume') resume();
      else if (b.dataset.p === 'help') showHelp(true);
      else if (b.dataset.p === 'quit') toMenu();
      else if (b.dataset.p === 'talk') { cycleTalk(); showPause(); }
      else if (b.dataset.p === 'sim') simulate(b.dataset.m);
      else if (b.dataset.p === 'gfx') showGfx('wagon');
      else if (b.dataset.p === 'cam') { onAction('camera'); showPause(); }
      else if (b.dataset.p === 'voice') { tryVoice(); $('p-voice').textContent = 'Voice: ' + Voice.status().voice; }   // the next voice introduces itself
      else if (b.dataset.p === 'declare') { b.dataset.p = 'declare2'; b.textContent = 'Sure? Declare at ' + m.inn.runs + '-' + m.inn.wkts; }
      else if (b.dataset.p === 'declare2') {
        const inn = m.inn, res = m.declare();
        if (!res) return;
        G.paused = false; G.frozen = true;                  // the ball in progress is abandoned
        Voice.say({ text: m.teams[inn.side].name + ' have declared on ' + inn.runs + ' for ' + inn.wkts + '.', pri: 3, mood: 0.5, ttl: 10 });
        saveMatch();
        if (res.matchEnd) showResult(); else showInnings();
      }
    };
  }
  function pause() {
    if (G.state !== 'match' || G.paused || Hud.panelOpen() || G.replay || G.ask) return;
    G.paused = true;
    Voice.hush();
    showPause();
  }
  function resume() { G.paused = false; Voice.hush(); Hud.closePanel(); layout(); lastT = performance.now(); }

  // ------------------------------------------------------------------ input
  // What the view needs to know each frame, and which camera angle is in use.
  function viewCtx() {
    const ub = !!(G.match && G.match.userBats);
    const orbit = G.screen === 'splash' || G.screen === 'home' || G.screen === 'settings';       // the ground from the air behind the title and menu
    return { mode: G.state === 'menu' ? (orbit ? 'orbit' : 'demo') : 'match', userBats: ub, cam: ub ? G.set.camBat : G.set.camBowl };
  }
  // The arrows work the way they look on screen from the current camera: `x`/`y` on the keys become a
  // direction on the ground (off side is +x, towards the bowler is -z).
  function groundDir(d) {
    const a = G.view.camAxes(viewCtx());
    return { x: d.x * a.rx + d.y * a.fx, z: d.x * a.rz + d.y * a.fz };
  }
  const SHOT_DIRS = ['U', 'UO', 'O', 'DO', 'D', 'DL', 'L', 'UL'];
  function shotDirFor(d) {
    if (!d.x && !d.y) return null;
    const g = groundDir(d);
    return SHOT_DIRS[((Math.round(Math.atan2(g.x, -g.z) / (Math.PI / 4)) % 8) + 8) % 8];
  }
  // Who is doing what: in a two-player match player 1 has the first team, player 2 the second
  const batPlayer = () => (G.match && G.match.o.versus ? (G.match.inn.side === 'user' ? 1 : 2) : 1);
  const bowlPlayer = () => (G.match && G.match.o.versus ? 3 - batPlayer() : 1);
  function dirKey() { return shotDirFor(Input.dir(batPlayer())); }
  function camList() { return G.view.cams[G.match && G.match.userBats ? 'bat' : 'bowl']; }
  function camNow() { const l = camList(), k = G.match && G.match.userBats ? G.set.camBat : G.set.camBowl; return l.find((c) => c.key === k) || l[0]; }

  function cycleCam() {
    const m = G.match, list = camList(), i = (list.indexOf(camNow()) + 1) % list.length;
    G.set[m.userBats ? 'camBat' : 'camBowl'] = list[i].key; G.view.cam.cut = true; saveSettings();
    Hud.toast('Camera ' + (i + 1) + ' of ' + list.length + ': ' + list[i].name, 2.2);
  }
  // a gamepad on the menus: up and down move between the buttons, A presses
  function navMenus(a) {
    const scope = Hud.panelOpen() ? $('panel') : document.querySelector('.sheet:not(.hidden)') || document.querySelector('#toss:not(.hidden)');
    if (!scope) return false;
    const list = [...scope.querySelectorAll('button:not([disabled])')].filter((b) => b.offsetParent);
    if (!list.length) return false;
    const i = list.indexOf(document.activeElement);
    if (a === 'navU' || a === 'navL') { (list[i <= 0 ? list.length - 1 : i - 1]).focus(); return true; }
    if (a === 'navD' || a === 'navR') { (list[i < 0 || i >= list.length - 1 ? 0 : i + 1]).focus(); return true; }
    if (a === 'main' || a === 'confirm') { const f = list.indexOf(document.activeElement) >= 0 ? document.activeElement : scope.querySelector('[data-auto]') || list[0]; f.click(); return true; }
    return false;
  }
  function onAction(a, p) {
    p = p || 1;
    if (/^nav/.test(a)) { if (G.state !== 'match' || Hud.panelOpen() || G.pick) navMenus(a); return; }
    if (Input.pads && (G.state !== 'match' || Hud.panelOpen()) && (a === 'main' || a === 'confirm') && document.activeElement && document.activeElement.tagName === 'BUTTON' && G.screen !== 'splash') { document.activeElement.click(); return; }
    if (a === 'mute') { Sound.init(); toggleSound(); return; }
    if (a === 'talk') { if (G.paused) { cycleTalk(); showPause(); } else cycleTalk(); return; }
    if (G.state === 'menu') {
      if (Hud.panelOpen()) return;
      if (G.screen === 'splash' && (a === 'confirm' || a === 'main')) $('s-play').click();
      else if (a === 'pause' && (G.screen === 'quick' || G.screen === 'setup' || G.screen === 'settings')) show('home');
      return;
    }
    if (G.state !== 'match') return;
    if (G.replay) { if (a === 'main' || a === 'confirm' || a === 'defend' || a === 'loft' || a === 'pause') G.replay.skip = true; return; }
    if (G.ask) { if (a === 'review') askAnswer(true); else if (a === 'main' || a === 'confirm' || a === 'defend' || a === 'pause') askAnswer(false); return; }
    if (a === 'sim') { if (!G.nets && !G.challenge) pause(); return; }
    if (a === 'pause') { if (G.paused) resume(); else pause(); return; }
    if (a === 'camera' && !G.pick) { cycleCam(); return; }
    if (G.paused) { if (Input.pads && (a === 'main' || a === 'confirm')) navMenus(a); return; }
    const sim = G.sim, m = G.match;
    // seen enough of the celebrations: on with the game
    if (sim.phase === 'dead' && G.show && sim.tDead > (sim.wicket ? 1.0 : 0.55) && (a === 'main' || a === 'confirm' || a === 'defend')) { cutShow(); return; }
    if (sim.phase === 'dead' && G.deadHandled && G.afterFn && sim.tDead > 0.8 && (a === 'main' || a === 'confirm' || a === 'defend')) { G.view.closeUps([]); G.view.cam.cut = true; G.after = Math.min(G.after, 0.05); return; }
    if (p === 2 && !m.o.versus) return;
    const num = /^n(\d)$/.exec(a);
    const role = m.o.versus ? (num ? 'bowl' : p === batPlayer() ? 'bat' : 'bowl') : m.userBats ? 'bat' : m.userBowls ? 'bowl' : null;
    if (G.pick) {
      if (num) { const b = G.pick[+num[1] - 1]; if (b && b.ok) chooseBowler(b.id); }
      return;
    }
    if (Hud.panelOpen()) return;
    if (a === 'help') { G.paused = true; showHelp(true); return; }
    if (role === 'bat') {
      // down the wicket: Q at any time before the stroke, or the sweep button while the bowler is still running in
      if (a === 'step' || (a === 'sweep' && sim.phase === 'runup')) { if (sim.stepOut()) Hud.toast('Down the wicket!', 1.1); return; }
      if (a === 'foot') { const nx = Input.touchFoot === null ? 'back' : Input.touchFoot === 'back' ? 'front' : null, el = $('t-f'); Input.setTouchFoot(nx); el.innerHTML = 'Foot<br>' + (nx || 'auto'); el.classList.toggle('on', !!nx); Sound.play('click'); return; }
      if (sim.phase === 'flight') {
        if (a === 'main' || a === 'loft' || a === 'defend' || a === 'sweep') {
          const dk = dirKey();
          // the key went down some milliseconds after the last frame was simulated; credit that time
          const lead = clamp((performance.now() - lastT) / 1000, 0, 0.05);
          sim.batInput(a === 'sweep' ? 'sweep' : a === 'main' ? 'stroke' : a === 'loft' ? 'loft' : dk ? 'push' : 'defend', dk, lead, Input.foot(batPlayer()));
        }
      } else if (sim.phase === 'play') {
        if (a === 'main') { if (sim.callRun()) Sound.play('click'); }
        else if (a === 'defend') sim.callBack();
      }
    } else if (role === 'bowl') {
      if (sim.phase === 'pre') {
        if (num) { sim.setVar(+num[1] - 1); Sound.play('click'); refreshBowlUi(); }
        else if (a === 'loft') { sim.setVar(sim.varIdx + 1); Sound.play('click'); refreshBowlUi(); }
        else if (a === 'field') cycleField();
        else if (a === 'sweep') toggleAround();
        else if (a === 'edit') openFieldEditor();
        else if (a === 'main' || a === 'confirm') { G.mem = { id: m.inn.bowler, x: sim.aim.x, z: sim.aim.z, v: sim.varIdx }; sim.bowlStart(); }
      } else if (sim.phase === 'runup' && (a === 'main' || a === 'confirm')) sim.bowlPress();
      else if (sim.phase === 'play' && sim.userCtl && (a === 'main' || a === 'defend')) { if (sim.callThrow(a === 'main' ? 1 : -1)) Sound.play('click'); }
    }
  }

  // ------------------------------------------------------------------ events from the simulation
  function handleEvent(e) {
    const sim = G.sim, m = G.match, live = G.state === 'match';
    G.view.onEvent(e, sim);
    if (live) Voice.say(Talk.onEvent(e, sim, m));
    switch (e.type) {
      case 'runup': if (live) { Hud.hideDeliveries(); $('h-report').classList.add('hidden'); } break;
      case 'marker': if (live && m.userBats) G.view.showMarker(e.x, e.z, lengthColour(CK.F.STUMP_Z - e.z, sim.isSpin)); break;
      case 'release':
        if (live && sim.reversing && !G.revSaid) { G.revSaid = true; setTimeout(() => { Hud.toast('The old ball is reversing', 3); Voice.say(Talk.say('reverse')); }, 900); }
        G.last = { kmh: e.kmh, name: e.name };
        if (live) { Sound.play('release'); CK.Gfx.hideLowerThird(); Hud.update(m, G.last); if (m.userBowls) G.view.hideMarker(); }
        break;
      case 'bounce': if (live) Sound.play('bounce'); if (e.pitch) G.view.hideMarker(); break;
      case 'swing': if (live && m.userBats) Hud.timing(e.res); break;
      case 'bat':
        if (!live) { if (e.kind === 'hit' && e.sp > 27) G.world.crowd.react(0.2, 0.9); break; }
        if (e.kind === 'hit') { Sound.play('bat', clamp(e.sp / 38, 0.1, 1)); if (e.sp > 31) Sound.play('ooh'); }
        if (e.kind === 'hit' && e.sp > 27) G.world.crowd.react(0.2, 0.9);
        else if (e.kind === 'edge') { Sound.play('edgeBat'); Sound.play('ooh'); }
        if (m.userBats && e.kind !== 'miss') Hud.timing(e.res);
        else if (m.userBowls && e.kind === 'edge') Hud.toast(e.res.edge + '!', 1.4);
        break;
      case 'pad': if (live) Sound.play('pad'); break;
      case 'stumps': if (live) Sound.play('stumps'); break;
      case 'catch': if (live) Sound.play('take'); break;
      case 'field': if (live) Sound.play('take'); break;
      case 'drop': G.world.crowd.react(0.3, 1.2); if (live) { Hud.toast(e.name + ' can’t hold on', 1.8); Sound.play('ooh'); } break;
      case 'misfield': if (live) Hud.toast('Misfield by ' + e.name, 1.6); break;
      case 'wide': G.view.signal('wide'); if (live) Hud.fx('wide'); break;
      case 'noball': G.view.signal('noball'); if (live) { Hud.fx('noball'); Hud.toast(e.why === 'overstep' ? 'Overstepped: free hit next ball' : 'Too high: free hit next ball', 2.6); } break;
      case 'meter':
        if (live && !e.overstep) Hud.released(e.auto ? 'Late: loose ball' : e.q >= 1 ? 'Perfect' : e.q > 0.75 ? 'Good' : 'Early: loose ball', e.auto || e.q <= 0.75 ? 'bad' : e.q >= 1 ? 'good' : 'fair');
        break;
      case 'run': if (live) Hud.toast(e.n === 1 ? '1 run' : e.n + ' runs', 1.2); break;
      case 'boundary':
        if (G.world.boardsFlash) { const t = m.batTeam; e.runs === 6 ? (G.world.boardsFlash('SIX!', t.trim, t.shirt, 4), live && !m.isTest && G.world.flames && G.world.flames(2.0)) : G.world.boardsFlash('FOUR', t.shirt, t.trim, 3); }
        if (!cutaways() || !live) G.view.signal(e.runs === 6 ? 'six' : 'four'); G.world.crowd.react(e.runs === 6 ? 1 : 0.72, e.runs === 6 ? 4 : 2.6, e.runs === 6 ? 'six' : 'four');
        if (live) { Sound.play('cheer', e.runs === 6); if (m.isTest) Sound.play('applause'); else { Sound.play('drums'); if (e.runs === 6) Sound.play('horn'); } }
        break;
      case 'wicket': if (G.world.boardsFlash) G.world.boardsFlash('WICKET', '#b3261e', '#f4f1e6', 3.5); G.view.signal('out'); if (live && G.world.flames && !m.isTest) G.world.flames(1.6); G.world.crowd.react(0.9, 3.2, 'out'); if (live) { Sound.play('cheer', true); if (!m.isTest) setTimeout(() => Sound.play('chant'), 1200); } break;
      case 'call': if (live && G.set.stumpMic !== false) Voice.stumpMic(['Yes!', 'Yep, one!', 'Come on!', 'Run!'][(Math.random() * 4) | 0]); break;
      case 'back': if (live && G.set.stumpMic !== false) Voice.stumpMic(['No! Get back!', 'Wait!', 'No!'][(Math.random() * 3) | 0]); break;
      default: break;
    }
  }

  // the ring where it will pitch says how long it is: red for a yorker, orange full, yellow a good length, blue short
  const lengthColour = (L, spin) => (L < (spin ? 2.0 : 2.3) ? '#ff5a4c' : L < (spin ? 3.8 : 4.8) ? '#ff9d3c' : L < (spin ? 5.8 : 8.2) ? '#ffe27a' : '#6fc3ff');
  const cutaways = () => G.set.tv !== 'off' && !G.nets && !G.academy;
  // Time slows, briefly, for the moments that decide things: a catch dropping into someone's hands, the bails going, a dive
  // for the line, a six on its way over the rope. Never while the player still has something to press.
  function drama(sim) {
    if (!cutaways() || G.state !== 'match' || G.set.slow === false) return 1;
    const ph = sim.phase, b = sim.ball;
    if (ph === 'dead' && sim.wicket) { const h = sim.wicket.how, T = sim.tDead; if (h === 'bowled' || h === 'stumped' || h === 'hit wicket') return T < 0.55 ? 0.30 : T < 0.8 ? 0.6 : 1; if (h === 'run out') return T < 0.7 ? 0.35 : 1; if (h === 'caught') return T < 0.35 ? 0.45 : 1; return 1; }
    if (ph === 'dead' && sim.boundary === 6) return sim.tDead < 0.8 ? 0.5 : 1;
    if (ph !== 'play') return 1;
    if (sim.liveCatch && b.y > 0.3) for (const f of sim.fielders) { const k = f.take; if (k && k.air && sim.t > k.tm - 0.42 && sim.t < k.tm + 0.1 && Math.hypot(f.x, f.z - 9) > 9) return 0.42; }
    for (const bt of sim.bats) if (bt.dive && sim.t - bt.dive.t < 0.7) return 0.45;
    return 1;
  }

  // ---- recording: every ball is kept as it is played, so it can be shown again
  const REC = { snaps: [], events: [], T: 0, tail: 0 };
  const REC_EVENTS = { stumps: 1, bounce: 1, bat: 1, pad: 1, wicket: 1, boundary: 1, release: 1, catch: 1 };
  function snap(s, T) {
    const F = s.fielders.map((f) => ({ i: f.i, role: f.role, pos: f.pos, deep: f.deep, name: f.name, label: f.label, x: f.x, z: f.z, face: f.face, act: f.act, actT: f.actT, u: f.u, v: f.v, state: f.state, diveDir: f.diveDir, take: f.take, done: f.done, wind: f.wind, hero: f.hero, catchY: f.catchY }));
    const B = s.bats.map((b) => ({ id: b.id, name: b.name, hand: b.hand, tech: b.tech, dive: b.dive, x: b.x, z: b.z, face: b.face, act: b.act, actT: b.actT, state: b.state, v: b.v }));
    const b = s.ball;
    return { T, mir: s.mir, armS: s.armS, phase: s.phase, t: s.t, ball: { x: b.x, y: b.y, z: b.z, vx: b.vx, vy: b.vy, vz: b.vz }, fielders: F, bats: B,
             holderI: s.holder ? s.fielders.indexOf(s.holder) : -1, strikerI: s.bats.indexOf(s.striker), shot: s.shot ? { res: s.shot.res, t0: s.shot.t0 } : null,
             wicket: s.wicket, thrown: s.thrown, dTraj: s.dTraj, xs: s.xs, u: s.meter.u, isSpin: s.isSpin, touchedBat: s.touchedBat, boundary: s.boundary, Tfollow: s.Tfollow, leave: s.leave, lost: s.ball.lost,
             Trun: s.Trun, tPhase: s.tPhase, hint: s.hint, plan: s.plan ? { foot: s.plan.foot, dir: s.plan.dir, type: s.plan.type } : null, d: s.d && s.d.bowler ? { bowler: { type: s.d.bowler.type, name: s.d.bowler.name, id: s.d.bowler.id, act: s.d.bowler.act } } : null };
  }
  // one moment of the recording, eased between two snapshots, in the shape the view expects of a simulation
  const MIX = { fielders: [], bats: [], ball: {}, meter: { u: 0 } };
  function mixSnap(a, b, w) {
    const m = MIX, L = (p, q) => p + (q - p) * w;
    m.mir = a.mir; m.armS = a.armS; m.phase = a.phase; m.t = L(a.t, b.t >= a.t ? b.t : a.t); m.shot = a.shot; m.wicket = a.wicket; m.thrown = a.thrown; m.dTraj = a.dTraj; m.xs = a.xs;
    m.meter.u = L(a.u, b.u); m.isSpin = a.isSpin; m.touchedBat = a.touchedBat; m.boundary = a.boundary; m.Tfollow = a.Tfollow; m.leave = a.leave; m.Trun = a.Trun; m.tPhase = L(a.tPhase, b.tPhase >= a.tPhase ? b.tPhase : a.tPhase); m.d = a.d; m.hint = a.hint; m.plan = a.plan; m.ball.lost = a.lost;
    for (const k of ['x', 'y', 'z', 'vx', 'vy', 'vz']) m.ball[k] = L(a.ball[k], b.ball[k]);
    for (let i = 0; i < a.fielders.length; i++) { const f = m.fielders[i] || (m.fielders[i] = {}); Object.assign(f, a.fielders[i]); f.x = L(f.x, b.fielders[i].x); f.z = L(f.z, b.fielders[i].z); if (b.fielders[i].actT > f.actT) f.actT = L(f.actT, b.fielders[i].actT); }
    for (let i = 0; i < a.bats.length; i++) { const f = m.bats[i] || (m.bats[i] = {}); Object.assign(f, a.bats[i]); f.x = L(f.x, b.bats[i].x); f.z = L(f.z, b.bats[i].z); }
    m.holder = a.holderI >= 0 ? m.fielders[a.holderI] : null; m.striker = m.bats[Math.max(0, a.strikerI)];
    return m;
  }
  const recT = (type) => { const x = REC.events.find((v) => v.e.type === type); return x ? x.T : null; };

  // o: { cam, from, to, keys: moments to slow down for, freeze: stop here and hold, title, onFreeze(R), onPost(R, t) } - done() when it is over
  function startReplay(o, done) {
    soon.length = 0;
    $('hud').classList.remove('cine', 'cutaway');
    const S = REC.snaps;
    if (S.length < 12) { done(); return; }
    const R = G.replay = Object.assign({ keys: [], freeze: null, title: 'Replay', post: 0, frozen: false, skip: false, k: 0, ev: 0 }, o, { done, src: o });
    R.from = Math.max(S[0].T, R.from); R.to = Math.min(S[S.length - 1].T, R.to); R.t = R.from;
    while (R.ev < REC.events.length && REC.events[R.ev].T < R.from) R.ev++;
    G.view.closeUps([]); G.view.newBall(); G.view.hideMarker();
    CK.Gfx.hideLowerThird(); Hud.clearFx();
    $('hud').classList.add('replaying'); $('h-replay').classList.remove('hidden'); $('h-replay-t').textContent = R.title;
    Hud.hint('');
  }
  function endReplay() {
    const R = G.replay;
    if (!R) return;
    G.replay = null;
    $('hud').classList.remove('replaying'); $('h-replay').classList.add('hidden'); $('h-drs').classList.add('hidden');
    G.view.hideTrack(); G.view.cam.cut = true;
    if (R.onEnd) R.onEnd(R);
    R.done(!!(R.src && R.src.skipped));
  }
  function replayFrame(dt) {
    const R = G.replay, S = REC.snaps;
    if (R.skip) { if (R.src) R.src.skipped = true; endReplay(); return; }
    let sp = R.slow || 1;
    if (R.frozen) { sp = 0; R.post += dt; if (R.onPost && R.onPost(R, R.post) === false) { endReplay(); return; } }
    else {
      for (const k of R.keys) if (k !== null && k !== undefined) { const d = Math.abs(R.t - k) / 0.42; if (d < 1) sp = Math.min(sp, 0.22 + 0.78 * d * d); }
      R.t += dt * sp;
      if (R.freeze !== null && R.t >= R.freeze) { R.t = R.freeze; R.frozen = true; if (R.onFreeze) R.onFreeze(R); }
      else if (R.t >= R.to) { endReplay(); return; }
    }
    while (R.k < S.length - 2 && S[R.k + 1].T <= R.t) R.k++;
    const a = S[R.k], b = S[Math.min(S.length - 1, R.k + 1)], w = clamp((R.t - a.T) / Math.max(1e-4, b.T - a.T), 0, 1);
    const m = mixSnap(a, b, w);
    while (R.ev < REC.events.length && REC.events[R.ev].T <= R.t) { const e = REC.events[R.ev++].e; G.view.onEvent(e, m); if (e.type === 'wicket') G.view.signal('out'); }
    G.view.update(m, dt * sp, { mode: 'match', userBats: !!G.match.userInnings, cam: G.match.userInnings ? G.set.camBat : G.set.camBowl, replay: R.cam, star: R.star });
  }
  // ---- the director: what the viewer sees between one ball and the next, as a list of steps. `cu` is a run of shots, `replay` a
  // run of angles, `wipe` covers the cut to whatever comes next. One press of the stroke button cuts the lot and gets on with it.
  function direct(steps, done) {
    const S = G.show = { steps, i: -1, done };
    const next = () => {
      if (G.show !== S) return;
      const st = steps[++S.i];
      if (!st) { G.show = null; done(); return; }
      if (st.cu) { G.after = st.cu.reduce((a, c) => a + c.dur - Math.min(0, c.t || 0), 0); G.view.closeUps(st.cu.map((c, i) => (i === st.cu.length - 1 ? Object.assign({}, c, { dur: c.dur + 0.8 }) : c))); G.afterFn = next; }          // (the last one holds until it is wiped or cut away)
      else if (st.wipe) { Hud.wipe(st.wipe); Sound.play('whoosh'); G.after = 0.44; G.afterFn = next; }
      else if (st.track) trackReplay(G.sim.outcome.lbw, null, (R) => { if (R === true) cutShow(); else next(); });
      else if (st.replay) angles(st.replay.filter(Boolean), st.out, (skipped) => { if (skipped) cutShow(); else next(); });
      else { G.after = st.wait || 0.05; G.afterFn = next; }
    };
    next();
  }
  // several angles of the same thing, one after another; the last is wiped away
  function angles(list, out, done) {
    const a = list.shift();
    if (!a) { done(false); return; }
    if (!list.length && out) { const f = a.onFreeze; a.freeze = a.freeze || a.to; a.onFreeze = (R) => { if (f) f(R); Hud.wipe(out); Sound.play('whoosh'); }; a.onPost = (R, t) => t < 0.44; }
    startReplay(a, () => { if (a.skipped) done(true); else if (list.length) angles(list, out, done); else done(false); });
  }
  function cutShow() {
    const S = G.show; G.show = null; if (!S) return;
    soon.length = 0; G.view.closeUps([]); G.view.cam.cut = true; Hud.clearWipe(); Hud.strip(null); Hud.clearFx(); CK.Gfx.hideLowerThird();
    G.after = 0.02; G.afterFn = S.done;
  }
  const LOGO = () => ({ word: 'Top of Off', kit: '#123c2e', trim: '#e9c46a' });
  const crestOf = (t, word, sub) => ({ word, sub, crest: t.key || t.name.slice(0, 3).toUpperCase(), kit: t.shirt, trim: t.trim });
  // Something to look at while the ball goes back to the bowler: who did it, what they made of it, or the ground. Never the
  // same kind of shot twice running, and now and then nothing at all.
  function breather(o, res, m, sim) {
    const list = [], bowler = { kind: 'field', i: 0, scene: 'back', dur: 1.9 }, add = (w, k, cu) => { if (k !== G.lastCut) list.push([w, k, cu]); };
    const beaten = o.shot && o.shot.kind === 'miss' || o.shot && o.shot.kind === 'edge', si = sim.striker ? sim.bats.indexOf(sim.striker) : 0, hands = sim.holder || sim.lastThrower, hi = hands ? sim.fielders.indexOf(hands) : -1;
    if (res.overEnd && !res.inningsEnd) {
      const a = Math.floor(Math.random() * 4) * Math.PI / 2 + 0.75;
      return [{ kind: 'ground', a, dur: 2.0 }].concat(Math.random() < 0.6 && !o.wide ? [{ kind: 'bat', i: 0, scene: 'chat', dur: 1.8 }] : []);
    }
    if (beaten) { add(3, 'rue', [{ kind: 'field', i: 0, scene: 'clip', clip: 'disappointed', dur: 1.9 }]); add(1.5, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
    else if (o.total === 0) { add(1.2, 'keep', [{ kind: 'field', i: 1, scene: 'clip', clip: 'clap', dur: 1.6 }]); add(1.4, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
    else { if (hi > 1 && hands.role !== 'bowler') add(1.6, 'field', [{ kind: 'field', i: hi, scene: 'clip', clip: Math.random() < 0.5 ? 'clap' : 'idle_shift', dur: 1.7 }]); add(1.0, 'guard', [{ kind: 'bat', i: si, scene: 'guard', dur: 1.8 }]); }
    add(2.2, 'back', [bowler]); add(0.5, 'ground', [{ kind: 'ground', a: Math.random() * 6.28, dur: 1.8 }]);
    if (!m.isTest && Math.random() < 0.12) list.length = 0;
    let t = Math.random() * list.reduce((a, c) => a + c[0], 0);
    for (const c of list) { t -= c[0]; if (t <= 0) { G.lastCut = c[1]; return c[2]; } }
    G.lastCut = ''; return null;
  }

  // the usual replay of a wicket or a six: television's angles on it
  function replayOf(o, done) { const a = replayAngles(o); if (a.track) { trackReplay(o.lbw, null, done); return; } angles(a, null, () => done()); }
  function replayAngles(o) {
    const rel = recT('release') || 0, hit = recT('bat'), pad = recT('pad'), wk = recT('wicket'), bd = recT('boundary');
    const last = REC.snaps.length ? REC.snaps[REC.snaps.length - 1].T : 0;
    if (o.wicket && o.wicket.how === 'lbw' && o.lbw && pad !== null) return { track: true };
    const H = hit !== null ? hit : rel;
    if (o.wicket) {
      const how = o.wicket.how, W = wk !== null ? wk : last;
      if (how === 'bowled') return [{ cam: 'stumps', from: rel - 0.35, to: W + 0.8, keys: [W], title: 'Replay: from behind the arm' }, { cam: 'stroke', from: rel + 0.05, to: W + 0.35, keys: [W] }, { cam: 'ballcam', from: rel - 0.12, to: W + 0.22, keys: [W], slow: 0.34, title: 'Replay: ball cam' }];
      if (how === 'run out') return [{ cam: o.wicket.end === -1 ? 'tvN' : 'tvS', from: W - 1.3, to: W + 0.8, keys: [W] }];
      if (how === 'stumped' || o.wicket.keeper) return [{ cam: 'stumps', from: rel - 0.1, to: W + 0.9, keys: [hit, W] }, { cam: 'stroke', from: rel + 0.05, to: (hit !== null ? hit : W) + 0.30, keys: [hit] }, hit !== null && how !== 'stumped' ? { cam: 'ballcam', from: rel - 0.12, to: hit + 0.16, keys: [hit], slow: 0.34, title: 'Replay: ball cam' } : null].filter(Boolean);
      return [{ cam: 'stroke', from: H - 0.45, to: (hit !== null ? hit : W) + 0.42, keys: [hit] }, { cam: 'catcher', star: REC.snaps.length ? REC.snaps[REC.snaps.length - 1].holderI : -1, from: Math.max(rel, W - 1.7), to: W + 1.1, keys: [W], title: 'Replay: the catch' }];
    }
    return [{ cam: 'stroke', from: H - 0.45, to: H + 0.45, keys: [hit] }, { cam: 'ball', from: H - 0.12, to: (bd !== null ? bd : last) + 0.30, keys: [hit] }];
  }

  // ---- ball tracking, for an LBW: the replay stops at the pad and the three questions are answered one by one
  // As on television: red is bad news for the batsman, green gets him off. Three reds and he has to go.
  const DRS_TEXT = { pitch: { line: ['In line', 'x'], off: ['Outside off', 'x'], leg: ['Outside leg', 'g'] }, impact: { in: ['In line', 'x'], call: ['Umpire’s call', 'a'], out: ['Outside', 'g'] },
                     wickets: { hit: ['Hitting', 'x'], call: ['Umpire’s call', 'a'], miss: ['Missing', 'g'] } };
  function trackReplay(L, review, done) {
    const rel = recT('release') || 0, pad = recT('pad');
    const rows = [['Pitching', DRS_TEXT.pitch[L.pitch]], ['Impact', DRS_TEXT.impact[L.impact]], ['Wickets', DRS_TEXT.wickets[L.wickets]]];
    const draw = (n, dec) => {
      let h = '<h4>' + (review ? 'Decision review' : 'Ball tracking') + '</h4>';
      for (let i = 0; i < n; i++) h += '<div class="r"><span>' + rows[i][0] + '</span><b class="' + rows[i][1][1] + '">' + rows[i][1][0] + '</b></div>';
      if (dec && review) h += '<div class="dec ' + (review.final ? 'out' : 'not') + '">' + (review.final ? 'Out' : 'Not out') + '</div><small>' + (review.overturned ? 'Decision overturned' : L.verdict === 'call' ? 'Umpire’s call: review kept' : 'Decision stands') + '</small>';
      $('h-drs').innerHTML = h; $('h-drs').classList.remove('hidden');
    };
    let shown = -1, told = false;
    startReplay({ cam: 'stumps', title: review ? 'Review' : 'Replay', from: rel - 0.5, to: pad + 5, keys: [pad], freeze: pad,
      onFreeze: () => { G.view.showTrack(G.sim.dTraj, L.imp.z); draw(0, false); },
      onPost: (R, t) => {
        const n = t < 0.7 ? 0 : t < 1.4 ? 1 : t < 2.1 ? 2 : 3, dec = t > 2.9;
        if (n + (dec ? 1 : 0) !== shown) { shown = n + (dec ? 1 : 0); draw(n, dec); if (n > 0) Sound.play('click'); }
        if (dec && review && !told) { told = true; Voice.say(Talk.say(L.verdict === 'call' ? 'reviewCall' : review.final ? 'reviewOut' : 'reviewNotOut')); G.world.crowd.react(0.6, 2); }
        return t < (review ? 5.2 : 3.4);
      } }, done);
  }

  // ---- a decision the player might want looked at again
  function askReview(text, left, yes, no) {
    G.ask = { t: 7, yes, no };
    $('h-ask').innerHTML = '<p>' + text + '</p><div class="btns"><button class="plate leather" data-a="yes">Review <kbd>R</kbd></button><button class="plate" data-a="no">Play on</button></div>' +
      '<p class="lede fine">' + left + (left === 1 ? ' review' : ' reviews') + ' left this innings</p><div class="bar"><i id="h-ask-bar" style="width:100%"></i></div>';
    $('h-ask').classList.remove('hidden');
    Hud.hint('');
  }
  function askAnswer(yes) {
    const A = G.ask;
    if (!A) return;
    G.ask = null; $('h-ask').classList.add('hidden');
    Sound.play('click');
    (yes ? A.yes : A.no)();
  }
  function askTick(dt) {
    const A = G.ask;
    A.t -= dt;
    const bar = $('h-ask-bar'); if (bar) bar.style.width = clamp(A.t / 7 * 100, 0, 100) + '%';
    if (A.t <= 0) askAnswer(false);
  }
  // An LBW shout has been answered by the umpire. Either side may send it upstairs if it has a review left.
  function reviewGate(o, next) {
    const m = G.match, L = o.lbw, inn = m.inn, given = L.given;
    const side = given ? inn.side : (inn.side === 'user' ? 'ai' : 'user');        // who the decision went against
    const key = given ? 'bat' : 'field';
    if (inn.reviews[key] <= 0 || REC.snaps.length < 12 || recT('pad') === null) { next(); return; }
    const go = () => {
      const final = L.verdict === 'call' ? given : L.verdict === 'out', overturned = final !== given;
      if (L.verdict !== 'call' && !overturned) inn.reviews[key]--;               // a failed review is lost
      G.reviewed = true;
      Voice.say(Talk.say('reviewAsk', { who: m.teams[side].name }));
      trackReplay(L, { final, overturned }, () => {
        if (overturned && final) {
          // out after all: the ball was dead the moment it hit the pad, so nothing run after it counts
          o.wicket = { how: 'lbw', id: L.batId, name: L.batName, fielder: null, keeper: false, cb: false };
          o.bat = o.b = o.lb = 0; o.boundary = 0; o.total = o.wd + o.nb;
          for (const id in o.starts) o.ends[id] = o.starts[id];
          G.view.signal('out'); Sound.play('cheer', true); G.world.crowd.react(0.9, 3);
        } else if (overturned) { o.wicket = null; Hud.callout('Not out', 'Decision overturned', 'gold'); }
        if (overturned && side === 'user') CK.Records.unlock('drsWin');
        next();
      });
    };
    if (side === 'user') askReview(given ? 'Given <b>out</b>, leg before. Send it upstairs?' : 'Not out, says the umpire. Review it?', inn.reviews[key], go, next);
    else {
      if (m.aiReviews(L)) { Hud.toast(m.teams[side].name + ' review the decision', 2.6); go(); } else next();
    }
  }

  // ---- the third umpire: a close run-out goes upstairs, square on, frame by frame
  function tvGate(o, next) {
    const tv = o.tv, m = G.match;
    let at = null;
    for (const x of REC.events) if (x.e.type === 'stumps' && x.e.runout) at = x.T;
    if (at === null) { next(); return; }
    G.reviewed = true;
    Voice.say(Talk.say('tvAsk'));
    let shown = 0;
    startReplay({ cam: tv.end > 0 ? 'tvS' : 'tvN', title: 'Third umpire', from: at - 1.5, to: at + 2, keys: [at], freeze: at + 0.03,
      onFreeze: () => { $('h-drs').innerHTML = '<h4>Third umpire</h4><div class="r"><span>Run out</span><b class="a">Checking</b></div><small>' + tv.name + '</small>'; $('h-drs').classList.remove('hidden'); },
      onPost: (R, t) => {
        if (t > 1.8 && !shown) {
          shown = 1;
          $('h-drs').innerHTML = '<h4>Third umpire</h4><div class="dec ' + (tv.out ? 'out' : 'not') + '">' + (tv.out ? 'Out' : 'Not out') + '</div><small>' + (tv.out ? 'Short of his ground by ' : 'Home by ') + Math.max(1, Math.round(Math.abs(tv.margin) * 100)) + ' cm</small>';
          Hud.fx(tv.out ? 'runout' : 'notout', { how: tv.out ? 'Out' : 'Not out', sub: tv.name });
          Sound.play(tv.out ? 'cheer' : 'click', tv.out); G.world.crowd.react(tv.out ? 0.9 : 0.4, 2);
          if (tv.out && m.userBowls === false && m.inn.side === 'ai') CK.Records.unlock('tvOut');
        }
        return t < 4.2;
      } }, () => { o.tvShown = true; next(); });
  }

  // ---- presentation: the pitch report before the first ball, the player of the match after the last
  function parScore(m) {
    const p = { flat: 0.6, green: -0.7, dusty: -0.3 }[m.pitch] || 0, w = { overcast: -0.5, hazy: 0.3 }[m.weather] || 0;
    if (m.isTest) return Math.round((m.dayOvers * Math.min(2, m.days) * 0.5 * (3.2 + p * 0.5 + w * 0.5)) / 10) * 10;
    const rate = (m.overs <= 20 ? 8.0 + (20 - m.overs) * 0.08 : 5.6) + p + w;
    return Math.round(rate * m.overs / 5) * 5;
  }
  function pitchReport(m) {
    const el = $('h-report');
    const pitch = { flat: 'Hard and flat. True bounce, runs on offer from ball one.', green: 'A green tinge. The seamers will get movement early on.', dusty: 'Dry and cracked already. It will grip and turn, more as the match goes on.' }[m.pitch] || '';
    const sky = { sunny: 'Clear and sunny', golden: 'Low evening sun, long shadows', overcast: 'Heavy cloud overhead: swing bowling weather', hazy: 'Hot and hazy, little in the air' }[m.weather] || 'Sunny';
    el.innerHTML = '<h3>Pitch <span>report</span></h3><div class="vn">' + (m.o.venue ? m.o.venue + ' &middot; ' : '') + m.teams.user.name + ' v ' + m.teams.ai.name + '</div>' +
      '<dl><dt>Surface</dt><dd>' + pitch + '</dd><dt>Conditions</dt><dd>' + sky + (m.night ? ', under lights. Dew later on.' : '.') + '</dd>' +
      (m.o.rainPlan ? '<dt>Forecast</dt><dd>Showers about. We may lose some overs.</dd>' : '') + '</dl>' +
      '<div class="par">' + (m.isTest ? 'A good first-innings score: ' : 'Par score: ') + parScore(m) + '</div>';
    el.classList.remove('hidden');
    clearTimeout(G.reportT);
    G.reportT = setTimeout(() => el.classList.add('hidden'), 6500);
  }
  // who won it for them: runs, wickets, and a bit extra for doing it on the winning side
  function playerOfMatch(m) {
    const P = {};
    const add = (side, name, k, v) => { const key = side + '|' + name; (P[key] || (P[key] = { side, name, bat: null, bowl: null, sc: 0 }))[k] = v; };
    for (const inn of m.innings) {
      const fs = inn.side === 'user' ? 'ai' : 'user';
      inn.bat.forEach((b) => { if (b.came) add(inn.side, b.name, 'bat', b); });
      for (const id in inn.bowl) if (inn.bowl[id].balls) add(fs, inn.bowl[id].name, 'bowl', inn.bowl[id]);
    }
    let best = null;
    for (const k in P) {
      const p = P[k];
      let sc = 0;
      if (p.bat) sc += p.bat.runs + (m.isTest ? 0 : Math.max(0, p.bat.runs - p.bat.balls) * 0.5);
      if (p.bowl) sc += p.bowl.wkts * 24 + (m.isTest ? 0 : Math.max(0, p.bowl.balls * 1.25 - p.bowl.runs) * 0.6);
      if (m.result.winner === p.side) sc *= 1.25;
      p.sc = sc;
      if (!best || sc > best.sc) best = p;
    }
    if (!best) return null;
    const parts = [];
    if (best.bat) parts.push(best.bat.runs + (best.bat.out ? '' : '*') + ' (' + best.bat.balls + ')');
    if (best.bowl) parts.push(best.bowl.wkts + '-' + best.bowl.runs);
    return { name: best.name, team: m.teams[best.side].name, line: parts.join(' and ') };
  }
  function performers(m) {
    const side = (s) => {
      const bats = [], bowls = [];
      for (const inn of m.innings) {
        if (inn.side === s) inn.bat.forEach((b) => { if (b.came) bats.push(b); });
        else for (const id in inn.bowl) if (inn.bowl[id].balls) bowls.push(inn.bowl[id]);
      }
      bats.sort((a, b) => b.runs - a.runs); bowls.sort((a, b) => b.wkts - a.wkts || a.runs - b.runs);
      return '<div><h4>' + m.teams[s].name + '</h4>' + bats.slice(0, 2).map((b) => '<span>' + b.name + '<b>' + b.runs + (b.out ? '' : '*') + ' (' + b.balls + ')</b></span>').join('') +
        bowls.slice(0, 2).map((b) => '<span>' + b.name + '<b>' + b.wkts + '-' + b.runs + '</b></span>').join('') + '</div>';
    };
    return '<div class="perf">' + side('user') + side('ai') + '</div>';
  }

  // ---- highlights: the big moments of the match kept as they happened, played back at the end
  function keepMoment(o, m, sIdx) {
    if (!G.moments || G.nets || REC.snaps.length < 20) return;
    const kind = o.wicket ? 'wicket' : o.boundary === 6 ? 'six' : 'four';
    const who = o.wicket ? o.wicket.name : m.inn.bat[sIdx] ? m.inn.bat[sIdx].name : '';
    G.moments.push({ snaps: REC.snaps.slice(), events: REC.events.slice(), o: { wicket: o.wicket, boundary: o.boundary, lbw: o.lbw }, kind,
      label: m.oversText(Math.max(0, m.inn.balls - (o.legal ? 1 : 0))) + ' &middot; ' + who + ' &middot; ' + (o.wicket ? 'Wicket' : kind === 'six' ? 'Six' : 'Four'),
      flip: G.view.V.flip, cur: m.cur, bat: m.inn.side, dTraj: G.sim.dTraj });
    // keep the best of them: wickets and sixes before fours
    if (G.moments.length > 18) { const i = G.moments.findIndex((x) => x.kind === 'four'); G.moments.splice(i >= 0 ? i : 0, 1); }
  }
  function playHighlights(done) {
    const list = (G.moments || []).slice(), m = G.match;
    const keep = { snaps: REC.snaps, events: REC.events };
    Hud.closePanel(); layout();
    let i = 0;
    const one = () => {
      if (i >= list.length || G.state !== 'match') {
        REC.snaps = keep.snaps; REC.events = keep.events;
        G.view.setup(m.bowlTeam, m.batTeam); CK.Gfx.hideLowerThird(); done(); return;
      }
      const h = list[i++];
      REC.snaps = h.snaps; REC.events = h.events;
      G.view.setup(m.teams[h.bat === 'user' ? 'ai' : 'user'], m.teams[h.bat]); G.view.setFlip(h.flip);
      G.sim.dTraj = h.dTraj || G.sim.dTraj;
      CK.Gfx.lowerThird('<div class="lt-card" style="--kit:' + m.teams[h.bat].shirt + ';--trim:' + m.teams[h.bat].trim + '"><div class="lt-t">Highlights &middot; ' + i + ' of ' + list.length + '</div><div class="lt-n">' + h.label + '</div></div>', 3.5);
      replayOf(h.o, one);
      if (G.replay) G.replay.title = 'Highlights';
      $('h-replay-t').textContent = 'Highlights';
    };
    one();
  }

  // ---- achievements, checked ball by ball
  function ballAchievements(o, res, m, sIdx, sBefore) {
    const A = CK.Records, inn = res.inningsEnd ? m.innings[m.cur] : m.inn;
    const mine = (inn.side === 'user');
    if (mine) {
      const b = inn.bat[sIdx];
      if (b && sBefore < 50 && b.runs >= 50) A.unlock('fifty');
      if (b && sBefore < 100 && b.runs >= 100) A.unlock('hundred');
      if (o.boundary === 6 && res.inningsEnd && !m.isTest && inn.balls >= m.overs * 6) A.unlock('lastBallSix');
      if (o.boundary === 6 && o.shot && o.shot.reverse) A.unlock('reverseSix');
      if (o.boundary && o.bat && o.shot && o.shot.scoop) A.unlock('scoopFour');
      const chips = res.overEnd ? (inn.overs[inn.overs.length - 1] || {}).chips || [] : inn.over;
      if (chips.filter((c) => c.k === 'six').length >= 3) A.unlock('threeSixes');
    } else {
      const lastId = res.overEnd ? (inn.overs[inn.overs.length - 1] || {}).bowlerId : inn.bowler;
      const f = lastId && inn.bowl[lastId];
      if (f && f.wkts >= 5) A.unlock('fiveFor');
      if (o.wicket && o.wicket.how !== 'run out') { G.hat = G.hat && G.hat.id === lastId ? { id: lastId, n: G.hat.n + 1 } : { id: lastId, n: 1 }; if (G.hat.n >= 3) A.unlock('hattrick'); }
      else if (o.legal || o.wide || o.noBall) { if (!(o.wide || o.noBall) && G.hat && G.hat.id === lastId) G.hat = null; }
      if (res.overEnd) { const ov = inn.overs[inn.overs.length - 1]; if (ov && ov.runs === 0 && ov.chips.every((c) => c.k === 'dot' || c.k === 'wkt')) A.unlock('maiden'); }
      if (o.wicket && o.wicket.how === 'bowled' && o.pitchAt && o.pitchAt.z > CK.F.STUMP_Z - 2.2) A.unlock('yorkerBowled');
      if (o.wicket && o.wicket.how === 'run out' && G.sim.userCtl) A.unlock('runOut');
    }
  }
  function matchAchievements(m) {
    const A = CK.Records, r = m.result;
    if (r.winner !== 'user') return;
    A.unlock('firstWin');
    if (A.winsSoFar() >= 5) A.unlock('win5');
    if (m.isTest) A.unlock('testWin');
    if (/innings/.test(r.text)) A.unlock('inningsWin');
    if (/by 1 run$/.test(r.text)) A.unlock('oneRun');
    if (m.dlsUsed) A.unlock('dlsWin');
    const last = m.inn;
    if (!m.isTest && m.lastInnings && last.side === 'user' && last.balls > m.overs * 6 - 6) A.unlock('lastOverWin');
  }
  function showAch(a) {
    const el = $('ach');
    el.innerHTML = '<div class="cup">&#127942;</div><div><small>Achievement unlocked</small><b>' + a[1] + '</b><span>' + a[2] + '</span></div>';
    el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
    Sound.play('cheer', false);
    clearTimeout(G.achT); G.achT = setTimeout(() => el.classList.remove('show'), 4200);
  }
  CK.Records.onUnlock = (a) => showAch(a);

  // ---- the records screen
  function refreshRec(tab) {
    const R = CK.Records, db = R.db, body = $('rec-body');
    const tabs = [['history', 'Matches'], ['bat', 'Batting'], ['bowl', 'Bowling'], ['records', 'Records'], ['ach', 'Achievements']];
    let h = '<div class="rec-tabs">' + tabs.map((t) => '<button class="plate' + (t[0] === tab ? ' on' : '') + '" data-t="' + t[0] + '">' + t[1] + '</button>').join('') + '</div><div class="rec-list">';
    const P = Object.values(db.players);
    if (tab === 'history') {
      h += db.history.length ? db.history.map((x) => '<div class="rec-row ' + (x.won > 0 ? 'won' : x.won < 0 ? 'lost' : '') + '"><div><b>' + x.userName + ' v ' + x.oppName + '</b> &middot; ' + x.fmt + (x.kind !== 'match' ? ' &middot; ' + x.kind : '') +
        '<small>' + x.result + (x.potm ? ' &middot; Player of the match: ' + x.potm : '') + '</small></div><div class="n">' + x.inns.map((i) => i.r + '-' + i.w).join(' / ') + '</div></div>').join('') : '<p class="lede">Finish a match and it will be here.</p>';
    } else if (tab === 'bat') {
      const L = P.filter((p) => p.inns).sort((a, b) => b.runs - a.runs).slice(0, 40);
      h += L.length ? '<table class="rec-t"><tr><th>Batsman</th><th>M</th><th>Runs</th><th>HS</th><th>Ave</th><th>SR</th><th>50</th><th>100</th><th>6s</th></tr>' + L.map((p) => '<tr><td>' + p.name + ' <small>' + p.team + '</small></td><td>' + p.m + '</td><td>' + p.runs + '</td><td>' + p.hs + (p.hsNo ? '*' : '') + '</td><td>' + (p.inns - p.no ? (p.runs / (p.inns - p.no)).toFixed(1) : '-') + '</td><td>' + (p.balls ? (100 * p.runs / p.balls).toFixed(0) : '-') + '</td><td>' + p.h50 + '</td><td>' + p.h100 + '</td><td>' + p.s6 + '</td></tr>').join('') + '</table>' : '<p class="lede">No innings played yet.</p>';
    } else if (tab === 'bowl') {
      const L = P.filter((p) => p.bb).sort((a, b) => b.wk - a.wk || a.rc - b.rc).slice(0, 40);
      h += L.length ? '<table class="rec-t"><tr><th>Bowler</th><th>M</th><th>Overs</th><th>Wkts</th><th>Best</th><th>Ave</th><th>Econ</th><th>5w</th></tr>' + L.map((p) => '<tr><td>' + p.name + ' <small>' + p.team + '</small></td><td>' + p.m + '</td><td>' + R.ov(p.bb) + '</td><td>' + p.wk + '</td><td>' + p.bestW + '-' + (p.bestR === 999 ? 0 : p.bestR) + '</td><td>' + (p.wk ? (p.rc / p.wk).toFixed(1) : '-') + '</td><td>' + (p.bb ? (6 * p.rc / p.bb).toFixed(2) : '-') + '</td><td>' + p.five + '</td></tr>').join('') + '</table>' : '<p class="lede">No overs bowled yet.</p>';
    } else if (tab === 'records') {
      const names = [['bestBat', 'Highest score'], ['bestBowl', 'Best bowling'], ['highTotal', 'Highest total'], ['lowTotal', 'Lowest total']];
      h += names.map(([k, n]) => { const r = db.rec[k]; return '<div class="rec-row"><div><b>' + n + '</b><small>' + (r ? r.who + (r.team ? ' (' + r.team + ')' : '') + ' v ' + r.vs + ' &middot; ' + r.fmt : 'Not set yet') + '</small></div><div class="n">' + (r ? r.v : '') + '</div></div>'; }).join('');
      const tw = db.history.filter((x) => x.won > 0).length;
      h += '<div class="rec-row"><div><b>Your record</b><small>' + db.history.length + ' played</small></div><div class="n">' + tw + ' won &middot; ' + db.history.filter((x) => x.won < 0).length + ' lost</div></div>';
      h += '<div class="btns small"><button class="plate" data-clear="1">Clear all records</button></div>';
    } else {
      const got = R.got;
      h += '<p class="lede fine">' + Object.keys(got).length + ' of ' + R.ACH.length + ' unlocked</p>' + R.ACH.map((a) => '<div class="rec-row' + (got[a[0]] ? '' : ' locked') + '"><div><span class="cup">' + (got[a[0]] ? '&#127942;' : '&#128274;') + '</span><b>' + a[1] + '</b><small>' + a[2] + '</small></div></div>').join('');
    }
    body.innerHTML = h + '</div>';
    body.onclick = (e) => {
      const t = e.target.closest('[data-t]');
      if (t) { Sound.play('click'); refreshRec(t.dataset.t); return; }
      const c = e.target.closest('[data-clear]');
      if (c) { if (c.dataset.sure) { CK.Records.clear(); refreshRec('records'); } else { c.dataset.sure = 1; c.textContent = 'Press again to clear everything'; } }
    };
  }

  function onDead() {
    const o = G.sim.outcome, L = o.lbw;
    if (G.state === 'match' && !G.nets && L && (L.given || L.close) && !o.wide) { reviewGate(o, () => finishBall(o)); return; }
    if (G.state === 'match' && !G.nets && o.tv && REC.snaps.length > 20) { tvGate(o, () => finishBall(o)); return; }
    finishBall(o);
  }
  // Rain: the covers come on, the overs go, and perhaps the target changes
  function rainBreak(r, next) {
    const m = G.match;
    $('rain').classList.remove('hidden'); G.world.setConditions('overcast', m.night); G.world.crowd.react(0.2, 2);
    Hud.callout('Rain stops play', '', '');
    Voice.say(Talk.say('rain'));
    // the players are off and the covers on, seen from up in the corner of the ground
    // (by the game's own clock, not the wall's: a pause has to hold it, and going back to the menu has to call it off)
    G.after = 1.3; G.afterFn = () => { G.world.props.covers(true); G.view.closeUps([{ kind: 'ground', a: 0.62, dur: 1e6 }]); G.after = 1.3; G.afterFn = notice; };
    const notice = () => {
      const t = m.cur === 0 ? 'The innings is cut to <b>' + r.overs + ' overs</b> a side. The side batting second will have a target set by DLS.'
        : m.batTeam.name + ' now need <b>' + (r.target - m.inn.runs) + '</b> from ' + (r.overs * 6 - m.inn.balls) + ' balls. Revised target <b>' + r.target + '</b> in ' + r.overs + ' overs (DLS).';
      G.frozen = true;
      Hud.panel('<h2>Rain <span>stops play</span></h2><p class="lede">' + r.lost + (r.lost === 1 ? ' over' : ' overs') + ' lost. ' + t + '</p><div class="btns"><button class="plate leather" data-auto="1" data-p="go">Play resumes</button></div>');
      layout();
      $('panel-in').onclick = (e) => {
        if (!e.target.closest('[data-p="go"]')) return;
        Sound.play('click'); Hud.closePanel(); layout(); G.frozen = false; G.world.props.covers(false); G.view.closeUps([]); G.view.cam.cut = true;
        $('rain').classList.add('hidden'); G.world.setConditions(m.weather, m.night); saveMatch();
        Hud.update(m, null); next();
      };
    };
  }

  function finishBall(o) {
    const m = G.match, live = G.state === 'match';
    const sIdx = m.inn.striker, sBefore = m.inn.bat[sIdx].runs, innBefore = m.inn;
    if (live) G.ballsSeen = (G.ballsSeen || 0) + 1;
    if (G.nets) {
      // in the nets a wicket is only a lesson
      netsBall(o);
      if (o.wicket) { o.wicket = null; for (const id in o.starts) o.ends[id] = o.starts[id]; }
    }
    const res = m.apply(o);
    scoreboard3d();
    if (live && !G.nets) { Voice.say(Talk.onBall(o, res, m, G.sim)); saveMatch(); }
    if (!live) {
      G.after = o.wicket ? 2.4 : 1.3;
      G.afterFn = () => {
        if (res.matchEnd) { startDemo(); return; }
        if (res.inningsEnd) { m.startNextInnings(m.aiFollowOn()); dress(); }
        nextBall();
      };
      return;
    }
    Hud.update(m, G.last); Hud.hint('watch'); Hud.hideMeter(); Hud.hideDeliveries(); G.view.hideMarker();
    const shot = o.shot && o.shot.kind !== 'miss' ? o.shot.shot : '';
    const kit = { kit: m.batTeam.shirt, trim: m.batTeam.trim };
    if (o.wicket) {
      const how = { caught: o.wicket.keeper ? 'Caught behind' : o.wicket.cb ? 'Caught and bowled' : 'Caught', bowled: 'Bowled', stumped: 'Stumped', lbw: 'LBW', 'run out': 'Run out', stumped: 'Stumped', 'hit wicket': 'Hit wicket' }[o.wicket.how] || 'Out';
      const slow = cutaways() && !G.reviewed && /bowled|stumped|run out|hit wicket/.test(o.wicket.how);          // let the bails be seen to go before the banner covers them
      if (cutaways()) later(slow ? 0.6 : 0.1, () => Hud.strip('out', { word: 'Wicket', text: '<strong>' + res.wicket.name + '</strong> ' + res.wicket.text, right: res.wicket.runs + '<small>(' + res.wicket.balls + ')</small>' }, 4.2));
      else later(slow ? 1.0 : 0, () => Hud.fx(o.wicket.how === 'run out' ? 'runout' : 'out', { how, sub: '<b>' + res.wicket.name + '</b> &nbsp;' + res.wicket.text + ' &nbsp;<b>' + res.wicket.runs + '</b> (' + res.wicket.balls + ')' }));
    }
    else if (o.boundary && cutaways()) { const six = o.boundary === 6, b = innBefore.bat[sIdx]; Hud.strip(six ? 'six' : 'four', Object.assign({ word: six ? 'Six' : 'Four', text: o.wide ? 'Wides to the rope' : o.bat ? '<strong>' + b.name + '</strong> ' + (shot || '').toLowerCase() : o.lb ? 'Leg byes' : 'Byes', right: o.bat ? b.runs + '<small>(' + b.balls + ')</small>' : '' }, kit), 3.2); }
    else if (o.boundary === 6) Hud.fx('six', Object.assign({ sub: shot || '' }, kit));
    else if (o.boundary === 4) Hud.fx('four', Object.assign({ sub: o.wide ? 'Wides to the rope' : o.bat ? shot : o.lb ? 'Leg byes' : 'Byes' }, kit));
    else if (!o.wide && !o.noBall && !G.nets) {
      if (o.b) Hud.toast(o.b + (o.b === 1 ? ' bye' : ' byes'), 1.4);
      else if (o.lb) Hud.toast(o.lb + (o.lb === 1 ? ' leg bye' : ' leg byes'), 1.4);
      else if (!o.bat) Hud.toast(o.shot ? (o.shot.kind === 'miss' ? 'Beaten. No run' : 'No run') : 'Left alone', 1.2);
    }
    let wait = o.wicket ? 3.2 : o.boundary ? 2.5 : 1.25;
    if (res.overEnd || res.inningsEnd) wait += 0.5;
    if (res.stumps) { Hud.callout('Stumps', 'Day ' + res.stumps + ': ' + m.batTeam.name + ' ' + m.inn.runs + '-' + m.inn.wkts, ''); wait += 1.8; }
    if (res.declared) { Hud.callout('Declared', m.batTeam.name + ' ' + m.inn.runs + '-' + m.inn.wkts, 'gold'); wait += 1; }
    const won = G.challenge ? challengeState(res) : null;
    const lessonOver = G.academy ? lessonBall(o) : false;
    if (!G.nets && !G.challenge && !G.academy && !m.o.versus) ballAchievements(o, res, m, sIdx, sBefore);
    if (!G.nets && (o.wicket || o.boundary)) keepMoment(o, m, sIdx);
    // the broadcast cards: a milestone, then the new man in, then the equation at the end of an over
    const sNow = innBefore.bat[sIdx].runs;
    let card = '', card0 = false;
    if (!G.nets && innBefore === m.inn) {
      for (const n of [50, 100, 150, 200]) if (sBefore < n && sNow >= n) card = CK.Gfx.milestoneCard(m.batTeam, m.inn, sIdx, n);
      if (!card && res.newBatsman && !res.inningsEnd) { const p = m.batTeam.players.find((q) => q.name === res.newBatsman); if (p) card = CK.Gfx.playerCard(m.batTeam, p); }
      if (!card && res.overEnd && !res.inningsEnd && m.chase() && !m.isTest) card = CK.Gfx.equationCard(m);
    }
    if (m.dew && !G.dewSaid) { G.dewSaid = true; setTimeout(() => Hud.toast('The dew is down: the ball is wet and hard to grip', 4), 1500); }
    const cont = () => {
      if (lessonOver) { lessonDone(); return; }
      if (G.academy && (res.inningsEnd || res.matchEnd)) { startLesson(G.academy.L); return; }
      if (res.rain && !res.matchEnd) { rainBreak(res.rain, () => { res.rain = null; cont(); }); return; }
      if (G.challenge && won !== null) { showChallengeResult(won); return; }
      if (G.nets && res.inningsEnd) { startNets(G.nets.type); return; }
      if (res.matchEnd) { showResult(); return; }
      if (res.inningsEnd) { showInnings(); return; }
      if (res.overEnd && !G.nets) {
        const ov = m.inn.overs[m.inn.overs.length - 1];
        Hud.toast('End of over ' + m.overNo + ': ' + ov.runs + (ov.runs === 1 ? ' run' : ' runs'), 2.4);
      } else if (res.newBatsman && !card) Hud.toast(res.newBatsman + ' comes to the crease', 2);
      if (card) CK.Gfx.lowerThird(card, 4.5);
      nextBall();
    };
    // a wicket or a six is worth seeing again, unless the review has just shown it
    const again = G.set.replays && !G.nets && !G.reviewed && !o.tvShown && (o.wicket || o.boundary === 6) && REC.snaps.length > 20;
    if (!cutaways() || res.stumps || res.declared) {
      if (again) { G.after = o.wicket && o.wicket.how === 'caught' && G.sim.holder && G.sim.holder.deep ? 2.9 : 1.5; G.afterFn = () => replayOf(o, () => { G.after = 0.8; G.afterFn = cont; }); }
      else { G.after = wait; G.afterFn = cont; }
      return;
    }
    // the coverage. The card goes up over the pictures it belongs to rather than over the next ball.
    const sim = G.sim, T = m.batTeam, steps = [], ang = again ? replayAngles(o) : [], showAgain = (wipe) => {
      if (ang.track) steps.push({ wipe }, { track: true }); else if (ang.length) steps.push({ wipe }, { replay: ang, out: LOGO() });
    };
    if (o.wicket) {
      // it happens; the finger, when he had to give it; the celebration; the stand; again, from every side; the walk; the next man
      const how = o.wicket.how, deep = how === 'caught' && sim.holder && sim.holder !== sim.keeper && Math.hypot(sim.holder.x, sim.holder.z) > 14, vi = Math.max(0, sim.bats.findIndex((b) => b.id === o.wicket.id));
      const hero = sim.party ? sim.fielders.indexOf(sim.party.hero) : deep ? sim.fielders.indexOf(sim.holder) : how === 'run out' && sim.lastThrower ? sim.fielders.indexOf(sim.lastThrower) : how === 'stumped' ? 1 : 0;
      const cu = [], where = Math.random() * 6.28, card = CK.Gfx.outCard(T, innBefore.bat.find((b) => b.id === o.wicket.id) || res.wicket, res.wicket.text);
      if (!G.reviewed && !o.tvShown && (how === 'lbw' || how === 'caught' && o.wicket.keeper || how === 'stumped' || how === 'run out')) cu.push({ kind: 'ump', sig: 'out', dur: 2.0 });
      if (!G.reviewed && !o.tvShown) cu.push({ kind: 'field', i: hero, dur: 2.9, party: true });
      cu.push({ kind: 'stand', a: where, dur: 1.5 });
      if (!G.reviewed && !o.tvShown) cu.push({ kind: 'bat', i: vi, dur: 1.5 });
      steps.push({ wait: G.reviewed || o.tvShown ? 0.9 : deep ? 1.9 : 1.8 }, { cu });
      showAgain({ word: 'Wicket', kit: '#8f1712', trim: '#ffffff', sub: m.bowlTeam.name });
      steps.push({ cu: [{ kind: 'bat', i: vi, scene: 'off', dur: 3.0, card, tall: 1.5 }] });
      if (res.newBatsman && !res.inningsEnd) {
        const p = T.players.find((q) => q.name === res.newBatsman);
        if (p) { steps.push({ cu: [{ kind: 'bat', i: vi, scene: 'in', who: { id: p.id, name: p.name, hand: p.hand || 1, tech: CK.batsmen.of(p) }, dur: 2.9, card: CK.Gfx.playerCard(T, p), tall: 1.5 }] }); card0 = true; }
      }
    } else if (o.boundary === 6) {
      const a = Math.atan2(sim.ball.x, sim.ball.z);
      steps.push({ wait: 1.0 }, { cu: [{ kind: 'stand', a, here: true, dur: 1.4 }] });
      showAgain(crestOf(T, 'Six'));
      steps.push({ cu: [{ kind: 'ump', sig: 'six', dur: 1.9 }] });
      if (o.bat && sim.striker && Math.random() < 0.7) steps.push({ cu: [Math.random() < 0.5 ? { kind: 'bat', id: sim.striker.id, dur: 1.6 } : { kind: 'bat', i: 0, scene: 'chat', dur: 1.8 }] });
    } else if (o.boundary) {
      steps.push({ wait: 0.8 }, { cu: [{ kind: 'ump', sig: 'four', dur: 1.8 }].concat(Math.random() < 0.5 || !o.bat ? [{ kind: 'field', i: 0, scene: 'clip', clip: 'disappointed', dur: 1.5 }] : [{ kind: 'bat', id: sim.striker && sim.striker.id, dur: 1.5 }]) });
    } else {
      const b = G.set.tv === 'full' && !G.challenge ? breather(o, res, m, sim) : null;
      steps.push({ wait: b ? 0.45 : wait }); if (b) steps.push({ cu: b });
    }
    // fifty, or a hundred: up goes the bat
    if (card && !card0 && /lt-ms/.test(card)) { const i = sim.striker ? sim.bats.findIndex((b) => b.id === innBefore.bat[sIdx].id) : -1; if (i >= 0) { steps.push({ cu: [{ kind: 'bat', i, scene: 'raise', dur: 3.4, card, tall: 1.75 }] }); card0 = true; } }
    if (card0) card = '';
    direct(steps, () => { if (card0) res.newBatsman = null; cont(); });
  }

  // ------------------------------------------------------------------ frame loop
  function liveUi() {
    const sim = G.sim, m = G.match, ph = sim.phase;
    const ts = $('t-s'), ta = $('t-a'), td = $('t-d'), tw = $('t-w');
    if (m.o.versus) {
      // two players: the bowler's aim and meter, and a prompt for each
      if (ph === 'pre') { G.view.showMarker(sim.aim.x, sim.aim.z, '#f6f2e4'); Hud.hideMeter(); Hud.aim(sim.aim.x, sim.aim.z); }
      else if (ph === 'runup') Hud.meter(sim.meter.u, sim.meter);
      else Hud.hideMeter();
      Hud.hint(ph === 'pre' || ph === 'runup' ? (batPlayer() === 1 ? 'versus1' : 'versus2') : ph === 'play' && !m.o.autoRun ? 'batRun' : 'watch');
    } else if (m.userBats) {
      const across = G.view.camAxes(viewCtx()).rx ? 'batPre' : 'batPreV';      // from side on, moving across the crease is up and down
      Hud.hint(ph === 'pre' || ph === 'runup' ? across : ph === 'flight' ? (G.view.camAxes(viewCtx()).fz > 0 ? 'batBallF' : 'batBall') : ph === 'play' && !m.o.autoRun ? 'batRun' : 'watch');
      if (Input.touch) { const run = ph === 'play'; ts.textContent = run ? 'Run' : 'Stroke'; ta.textContent = run ? 'Back' : 'Block'; td.style.visibility = tw.style.visibility = run ? 'hidden' : 'visible'; tw.textContent = ph === 'runup' && sim.meter.u > 0.55 && !sim.adv ? 'Step out' : 'Sweep'; $('t-f').style.visibility = run ? 'hidden' : 'visible'; }
    } else {
      if (ph === 'pre') { Hud.hint('bowlPre'); G.view.showMarker(sim.aim.x, sim.aim.z, '#f6f2e4'); Hud.hideMeter(); Hud.aim(sim.aim.x, sim.aim.z); }
      else if (ph === 'runup') { Hud.hint('bowlRun'); Hud.meter(sim.meter.u, sim.meter); }
      else if (ph === 'play' && sim.userCtl) { Hud.hint('fieldRun'); Hud.hideMeter(); }
      else { Hud.hint('watch'); Hud.hideMeter(); }
      if (Input.touch && ph === 'play' && sim.userCtl) { ts.textContent = 'To keeper'; ta.textContent = 'To bowler'; ta.style.visibility = 'visible'; td.style.visibility = tw.style.visibility = 'hidden'; }
      else if (Input.touch) { ts.textContent = ph === 'runup' ? 'Release' : 'Bowl'; ta.style.visibility = td.style.visibility = 'hidden'; tw.style.visibility = ph === 'pre' ? 'visible' : 'hidden'; tw.textContent = sim.around ? 'Over' : 'Around'; }
    }
    if (Input.touch && m.userBats) ta.style.visibility = 'visible'; else if (Input.touch) $('t-f').style.visibility = 'hidden';
    // the key prompts are there to learn from; after a couple of overs they get out of the way (H shows the controls)
    $('h-hint').classList.toggle('faded', (G.ballsSeen || 0) >= 12 && !(m.userBowls && ph === 'runup'));
    const ad = m.userBats && (ph === 'pre' || ph === 'runup' || ph === 'flight') && !sim.shotUsed ? dirKey() : null; sim.red = m.isTest;
    Hud.radar(sim, G.view.camAxes(viewCtx()).fz > 0, m.bowlTeam.shirt, m.batTeam.shirt, ad ? SHOT_DIRS.indexOf(ad) * Math.PI / 4 : null);
    Hud.runHud(sim, m);
    Hud.camera(camNow().short);
  }

  function tick(dt) {
    const sim = G.sim, m = G.match;
    if (!sim || !m || sim.phase === 'none' || G.frozen) return;
    const live = G.state === 'match';
    if (live && sim.phase !== 'dead' && !Hud.panelOpen()) {
      const db = Input.dir(batPlayer()), dw = Input.dir(bowlPlayer()), d = dw;
      // taking guard happens early; once the bowler is close the arrows are for aiming the shot
      const g = groundDir(db), gw = groundDir(dw);
      if (m.userBats && !sim.shotUsed) sim.hint = { dir: shotDirFor(db), foot: Input.foot(batPlayer()) };           // what he is shaping to do, so his feet can start
      if (m.userBats && g.x && (sim.phase === 'pre' || (sim.phase === 'runup' && sim.meter.u < 0.6))) sim.moveStance(g.x, dt);
      if (m.userBowls && sim.phase === 'pre' && (gw.x || gw.z)) sim.aimMove(gw.x, gw.z, dt);
      if (sim.userCtl) {
        // steering a fielder: arrows are read against the camera as it is pointing now
        if (sim.phase === 'play' && (d.x || d.y)) { const a = G.view.liveAxes(); sim.setSteer(d.x * a.rx + d.y * a.fx, d.x * a.rz + d.y * a.fz); }
        else sim.setSteer(0, 0);
      }
    }
    if (G.pick) return;                                   // waiting for a bowling change
    const rec = live && !G.nets && sim.phase !== 'pre' && (sim.phase !== 'dead' || REC.tail < 0.8);
    G.tsc = G.tsc === undefined ? 1 : G.tsc + (drama(sim) - G.tsc) * Math.min(1, dt * 11); if (G.tsc > 0.985) G.tsc = 1;
    const real = dt; dt *= G.tsc;
    sim.update(dt);
    if (rec) { REC.T += dt; if (sim.phase === 'dead') REC.tail += dt; if (REC.snaps.length < 5000) { sim.lend(); REC.snaps.push(snap(sim, REC.T)); sim.giveBack(); } }
    for (let i = 0; i < sim.events.length; i++) { const e = sim.events[i]; if (rec && REC_EVENTS[e.type]) REC.events.push({ T: REC.T, e }); handleEvent(e); }
    sim.events.length = 0;
    if (live && !Hud.panelOpen()) liveUi();
    if (soon.length) tickSoon(real);
    // a close-up has the screen to itself: the banner has had its moment
    const cq = G.view.V.closeQ && G.view.V.closeQ[0];
    const on = !!(cq && cq.t >= 0 && sim.phase === 'dead'), big = on && (sim.wicket || sim.boundary === 6 || cq.card);
    $('hud').classList.toggle('cine', !!big); $('hud').classList.toggle('cutaway', on && !big);
    if (on && !cq.cleared) $('h-skip').lastChild.textContent = Input.touch ? 'Tap to skip' : 'Skip';
    if (on && !cq.cleared) { cq.cleared = true; if (big) Hud.clearFx(); if (cq.card) CK.Gfx.lowerThird(cq.card, cq.dur - 0.1); else CK.Gfx.hideLowerThird(); }
    if (sim.phase === 'dead') {
      if (!G.deadHandled) { G.deadHandled = true; onDead(); }
      else if (G.afterFn) {
        G.after -= real;
        if (G.after <= 0) { const fn = G.afterFn; G.afterFn = null; fn(); }
      }
    }
  }

  // something to be done in a little while, by the game's own clock
  const soon = [];
  function later(t, fn) { if (t <= 0) fn(); else soon.push({ t, fn }); }
  function tickSoon(dt) { for (let i = soon.length - 1; i >= 0; i--) { soon[i].t -= dt; if (soon[i].t <= 0) soon.splice(i, 1)[0].fn(); } }
  // the picture is of this very moment, between the engine's steps
  function draw(dt) {
    if (G.replay) { replayFrame(0); return; }                    // one has just been called for: the old picture would steal its cut
    const s = G.sim, k = s && s.phase !== 'pre' && s.phase !== 'runup' && s.phase !== 'none' && G.tsc !== undefined ? G.tsc : 1; if (s && s.lend) s.lend();
    try { G.view.update(s, dt * k, viewCtx()); } finally { if (s && s.giveBack) s.giveBack(); }
  }
  function frame(now) {
    const dt = Math.min(0.05, Math.max(0, (now - lastT) / 1000));
    lastT = now;
    try {
      Input.poll();
      if (G.state === 'toss') { tossTick(dt); G.view.tossFrame(dt, G.toss.stage === 'flip'); }
      else if (G.replay) replayFrame(dt);
      else {
        if (G.ask) askTick(dt);
        if (!G.paused) tick(dt);
        draw(G.paused ? 0 : dt);
      }
      Voice.update();
    } catch (err) {
      // never leave the player with a frozen screen: log it and replay the ball
      if (window.console) console.error(err);
      if (++G.errors < 6) { try { if (G.state === 'toss') { startMatch(true, G.toss.cfg, true); } else { G.pick = null; G.replay = null; G.ask = null; $('hud').classList.remove('replaying'); $('h-ask').classList.add('hidden'); nextBall(); } } catch (e2) { /* give up quietly */ } }
    }
    requestAnimationFrame(frame);
  }

  function start(saved) {
    CK.mark('start');
    loadSettings();
    if (saved && saved.settings) Object.assign(G.set, saved.settings);
    CK.Human.loadFromPage(); if (CK.Clips) CK.Clips.load(); CK.mark('players');                             // real player bodies; simple figures if the model is missing
    G.world = CK.World.create($('gl'), G.set.pitch);
    CK.mark('ground');
    G.view = CK.View.create(G.world);
    CK.mark('figures');
    applyGfx();
    $('h-menu').addEventListener('click', (e) => { e.currentTarget.blur(); Sound.init(); onAction('pause'); });
    // a tap or a click anywhere gets on with it while the coverage is running
    $('app').addEventListener('pointerdown', (e) => {
      if (G.state !== 'match' || G.paused || G.ask || !(G.replay || G.show && G.view.V.q) || Hud.panelOpen() || e.target.closest('#h-menu, #panel, .sheet')) return;
      e.stopPropagation(); e.preventDefault(); onAction('main');
    }, true);
    $('h-cam').addEventListener('click', (e) => { e.currentTarget.blur(); onAction('camera'); });
    $('h-talk').addEventListener('click', (e) => { e.currentTarget.blur(); onAction('talk'); });
    Voice.init($('cap'), () => { if (G.world) talkLabel(); });
    Voice.setVoice(G.set.voiceName); Voice.setMode(G.set.talk); Voice.setMuted(!G.set.sound);
    G.world.crowd.build(G.set.crowd); G.world.crowd.warm(G.world.renderer, G.world.camera);
    buildMenu();
    applyEdits();
    { const L = loadLeague(); if (L && L.drafted) LG.register(L); }
    Input.bind(onAction, () => { $('app').classList.add('touch'); $('touch').classList.toggle('hidden', G.state !== 'match'); });
    window.addEventListener('resize', layout);
    window.addEventListener('blur', () => { if (G.state === 'match' && !G.paused && !Hud.panelOpen()) pause(); });
    document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'match' && !G.paused && !Hud.panelOpen()) pause(); });
    if (saved && saved.match && !saved.match.done) resumeMatch(saved.match); else { startDemo(); show('splash'); }
    $('app').classList.remove('booting'); CK.mark('ready');
    layout();
    lastT = performance.now();
    requestAnimationFrame(frame);
    const hot = window.claude && window.claude.hot;
    if (hot && hot.snapshot) hot.snapshot(() => ({ v: 1, settings: G.set, match: G.state === 'match' && G.match && !G.match.done ? JSON.parse(JSON.stringify(G.match)) : null }));
  }

  function boot() {
    const go = () => {
      const hot = window.claude && window.claude.hot;
      if (hot && hot.ready) hot.ready(start); else start((hot && hot.data) || {});
    };
    const fonts = document.fonts && document.fonts.load
      ? Promise.race([document.fonts.load('800 34px "Big Shoulders Display"'), new Promise((r) => setTimeout(r, 900))]).catch(() => {})
      : Promise.resolve();
    // what was saved may be kept with the page and not in this browser: give it a moment to arrive before starting
    // (a browser that already has its own copy need not wait long: anything newer is taken in when it comes)
    const saved = CK.ls && CK.ls.ready ? Promise.race([CK.ls.ready, new Promise((r) => setTimeout(r, CK.ls.getItem('topofoff.settings') ? 600 : 3500))]).catch(() => {}) : Promise.resolve();
    Promise.all([fonts, saved, CK.here]).then(go, go);
    // anything that turns up later still counts: edited sides and the home screen pick it up
    if (CK.ls) CK.ls.changed = (keys) => {
      if (!G.world) return;
      try { if (keys.includes('topofoff.teams')) applyEdits(); if (keys.includes('topofoff.league') && G.state !== 'match') { const L = loadLeague(); if (L && L.drafted) LG.register(L); } if (keys.includes('topofoff.settings') && G.state !== 'match') loadSettings(); if (G.state !== 'match') { teamRow(); if (G.screen === 'home') refreshHome(); } } catch (e) { /* next visit */ }
    };
  }

  boot();

  // hooks for automated tests
  G.step = (dt) => {
    if (G.state === 'toss') { tossTick(dt); G.view.tossFrame(dt, G.toss.stage === 'flip'); }
    else if (G.replay) replayFrame(dt);
    else { if (G.ask) askTick(dt); if (!G.paused) tick(dt); draw(G.paused ? 0 : dt); }
    Voice.update();
  };
  G.simulate = simulate; G.rec = REC; G._t = { tvGate, pitchReport, playHighlights, rainBreak, showResult };
  G.show = show;
  G.talk = Talk;
  G.act = onAction;
  G.shotDirFor = shotDirFor; G.groundDir = groundDir;
  CK.G = G;
})(window.CK = window.CK || {});
