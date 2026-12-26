// Everything that is not the cricket: which screen is up, the panels over the game, the keys and what they mean just now, and
// keeping the score bar, the prompts and the big screen in step with the match.
import * as AI from '../core/ai.js';
import * as BWL from '../core/bowlers.js';
import * as FLD from '../core/fielding.js';
import * as PATCH from '../core/patches.js';
import * as LG from '../core/league.js';
import { FORMATS, DIFF } from '../core/match.js';
import { REVERSE } from '../core/physics.js';
import * as Teams from '../core/teams.js';
import { GROUNDS } from '../core/teams.js';
import * as TR from '../core/tour.js';
import { clamp, makeRng, F } from '../core/util.js';
import { Sound } from './audio.js';
import { Gfx } from './graphics.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { Records } from './records.js';
import { ls } from './store.js';
import { Voice } from './voice.js';
import { G, $, TEAMS, saveSettings, loadTour, DAY_OVERS, Talk, OVERS, saveTour, newSeed, esc, loadLeague, saveLeague, loadCareer, saveCareer, camNow, clock, camList, batPlayer, dirKey, cutaways, viewCtx, SHOT_DIRS, page, noSim } from './state.js';
import { playHighlights, cutShow } from './replay.js';
import { OVER_TRANSITION, skipOver, startDemo, savedMatch, applyGround, crowdColors, resumeMatch, startNets, startChallenge, CHALLENGES, askAnswer, startToss, startMatch, tossPick, on, acadDone, LESSONS, startLesson, NETS, doneSet, toMenu, ROLES, BOWL_TYPES, careerTeams, at, PRE_BALL, nextBall, dress, saveMatch, finalOf, RUN_UP, simulate, matchOver, inningsOver, DEAD_BALL, IN_FLIGHT, BALL_IN_PLAY, INNINGS_BREAK } from './flow.js';
import { startDebut } from './debut.js';

const PITCHES = [['green', 'Green top'], ['flat', 'Flat deck'], ['dusty', 'Dust bowl']];
const LEVELS = [['easy', 'Club'], ['medium', 'First class'], ['hard', 'International']];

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
  // (on the menu not the Daily Chase: its one attempt should not begin because somebody pressed Enter twice)
  const el = screen && $(screen === 'home' ? 'hm-list' : SHEETS[screen]), first = el && (el.querySelector('[data-auto]') || el.querySelector('button.leather') || el.querySelector('button:not([hidden])'));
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
function refreshHome() {
  const T = loadTour(); page.daily.card();
  $('hm-tour-sub').textContent = T ? T.name + ': ' + TEAMS.find((t) => t.key === T.user).name + '. ' + (TR.status(T) || 'Under way') : 'Eight sides, two groups, semi-finals and a final';
  const j = savedMatch(), b = $('hm-continue');
  b.hidden = !j;
  if (!j) return;
  const inn = j.innings[j.cur], name = (k) => (TEAMS.find((t) => t.key === k) || {}).name || k, f = FORMATS[j.o.format] || FORMATS.short;
  $('hm-continue-sub').textContent = name(j.o.user) + ' v ' + name(j.o.opp) + ', ' + (f.key === 'short' ? (j.o.overs || 5) + ' overs' : f.name) + '. ' +
    name(inn.side === 'user' ? j.o.user : j.o.opp) + ' ' + inn.runs + '-' + inn.wkts + ' (' + Math.floor(inn.balls / 6) + '.' + (inn.balls % 6) + ')';
}
function refreshSetup() {
  const f = G.set.format;
  plates($('u-format'), ['t20', 'odi', 'test', 'short'].map((k) => [k, FORMATS[k].name]), f, (v) => { G.set.format = v; saveSettings(); refreshSetup(); });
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
  plates($('u-ground'), GROUNDS.map((g) => [g.key, g.name]), G.set.ground, (v) => { G.set.ground = v; const g = GROUNDS.find((x) => x.key === v); G.set.pitch = g.pitch; saveSettings(); applyGround(v); refreshSetup(); });
  { const g = GROUNDS.find((x) => x.key === G.set.ground) || GROUNDS[0]; $('u-ground-blurb').textContent = (g.city ? g.city + '. ' : '') + g.blurb + ' Boundaries ' + g.a + ' m square, ' + g.b + ' m straight.'; }
  plates($('u-players'), [['1', 'One player'], ['2', 'Two players']], String(G.set.players || 1), (v) => { G.set.players = +v; saveSettings(); refreshSetup(); });
  $('u-players-blurb').classList.toggle('hidden', G.set.players !== 2);
  plates($('u-weather'), [['sunny', 'Sunny'], ['overcast', 'Overcast'], ['hazy', 'Hot and hazy'], ['golden', 'Evening sun'], ['showers', 'Light rain'], ['random', 'Surprise me']], G.set.weather, (v) => { G.set.weather = v; saveSettings(); if (v !== 'random') G.world.setConditions(v, f !== 'test' && G.set.night); });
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
  plates($('g-perf'), [['1', 'Show'], ['0', 'Hide']], G.set.perf ? '1' : '0', (v) => { G.set.perf = v === '1'; saveSettings(); });
  const st = Voice.status(), vb = $('g-voice');
  vb.hidden = !(st.voices > 1 && st.effective === 'voice');
  vb.textContent = 'Voice: ' + st.voice;
}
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
    plates($('tr-diff'), LEVELS, G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
    plates($('tr-team'), TEAMS.filter((t) => !t.career).map((t) => [t.key, t.name]), G.set.team, (v) => { G.set.team = v; if (G.set.opp === v) G.set.opp = v === 'AUS' ? 'IND' : 'AUS'; saveSettings(); });
    $('tr-start').onclick = () => { Sound.play('click'); saveTour(TR.create({ seed: newSeed(), kind: TSET.kind, overs: TSET.overs, user: G.set.team, difficulty: G.set.difficulty })); refreshTour(); };
    return;
  }
  TR.advance(T);
  saveTour(T);
  const f = TR.pending(T), u = T.user, st = TR.status(T); if (f && f.ground) G.world.expect(f.ground);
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
  const press = (id, fn) => { const e = $(id); if (e) e.onclick = () => { Sound.play('click'); fn(); }; };
  press('tr-play', () => { const opp = f.a === u ? f.b : f.a; startToss(Object.assign(TR.fmt(T), { user: u, opp, difficulty: T.difficulty, pitch: f.pitch, weather: f.weather || 'sunny', night: !!f.night, ground: f.ground || 'standard', autoRun: G.set.autoRun, tourFx: f.id, tourName: T.name })); });
  press('tr-sim', () => { const x = TR.simUser(T); saveTour(T); refreshTour(); Hud.toast(x.res.text, 4); });
  press('tr-new', () => { saveTour(null); refreshTour(); });
  press('tr-quit', () => { if ($('tr-quit').dataset.sure) { saveTour(null); refreshTour(); } else { $('tr-quit').dataset.sure = '1'; $('tr-quit').textContent = 'Press again to confirm'; } });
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
  if (f.stage === 'final' && won) Records.unlock('tournament');
  return f.stage === 'final' ? (won ? 'You have won the ' + T.name + '!' : 'Runners-up in the ' + T.name + '.')
    : f.stage === 'semi' ? (won ? 'Through to the final.' : 'Out in the semi-final.')
    : (won ? 'Two points' : 'No points') + ' in Group ' + f.group + (m.result.winner ? '' : ' (' + res.text.toLowerCase() + ')') + '.';
}
function refreshChal() {
  const ad = acadDone();
  $('c-debut').onclick = startDebut; $('c-debut').classList.toggle('done', /"chase"/.test(ls.getItem('topofoff.debut') || ''));
  $('c-acad').innerHTML = LESSONS.map((L, i) => '<button class="plate' + (ad[L.key] ? ' done' : '') + '" data-l="' + i + '"' + (i && !ad[LESSONS[i - 1].key] && !ad[L.key] ? ' disabled' : '') + '><b><i>' + (i + 1) + '</i>' + L.name + '</b><small>' + L.text.replace(/<[^>]+>/g, '') + '</small></button>').join('');
  $('c-acad').onclick = (e) => { const b = e.target.closest('button[data-l]'); if (b && !b.disabled) startLesson(LESSONS[+b.dataset.l]); };
  plates($('c-nets'), NETS.map((n) => [n[0], n[1]]), G.set.netsType, (v) => { G.set.netsType = v; saveSettings(); });
  const a = TEAMS.find((t) => t.key === G.set.team), b = TEAMS.find((t) => t.key === G.set.opp), done = doneSet();
  $('c-blurb').textContent = 'Challenges: you are ' + a.name + ' against ' + b.name + ', at ' + DIFF[G.set.difficulty].name + ' level. Change sides on the match screen.';
  $('c-list').innerHTML = CHALLENGES.map((c) => '<button class="plate' + (done[c.key] ? ' done' : '') + '" data-k="' + c.key + '"><b>' + c.name + '</b><small>' + c.blurb + '</small></button>').join('');
}
function showChallengeResult(won) {
  const C = G.challenge, m = G.match, inn = m.inn;
  if (won) { try { const d = doneSet(); d[C.key] = true; ls.setItem('topofoff.done', JSON.stringify(d)); if (CHALLENGES.every((c) => d[c.key])) Records.unlock('allChallenges'); } catch (e) { /* no storage */ } Sound.play('cheer', true); G.world.crowd.react(1, 8); }
  G.afterFn = null; G.frozen = true;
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
    plates($('lg-diff'), LEVELS, G.set.difficulty, (v) => { G.set.difficulty = v; saveSettings(); });
    $('lg-start').onclick = () => { Sound.play('click'); const N = LG.create({ seed: newSeed(), user: LSET.user, overs: LSET.overs, difficulty: G.set.difficulty }); LG.draftAI(N); saveLeague(N); refreshLeague(); };
    return;
  }
  LG.register(L);
  LG.advance(L); saveLeague(L);
  const f = LG.pending(L), u = L.user, st = LG.status(L); if (f && f.ground) G.world.expect(f.ground);
  let h = '';
  if (L.champion) h += '<div class="tr-next"><h3>' + (L.champion === u ? 'League <span>champions</span>' : esc(frName(L.champion)) + ' <span>win it</span>') + '</h3><div class="btns"><button class="plate leather" id="lg-new">New league</button></div></div>';
  else if (f) {
    const opp = f.a === u ? f.b : f.a, R = Teams.TEAMS.find((t) => t.key === opp).rate;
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
  const press = (id, fn) => { const e = $(id); if (e) e.onclick = () => { Sound.play('click'); fn(); }; };
  press('lg-play', () => { const opp = f.a === u ? f.b : f.a; startToss({ format: L.overs === 20 ? 't20' : 'short', overs: L.overs, user: u, opp, difficulty: L.difficulty, pitch: f.pitch, weather: f.weather || 'sunny', night: !!f.night, ground: f.ground || 'standard', autoRun: G.set.autoRun, leagueFx: f.id }); });
  press('lg-sim', () => { const x = LG.simUser(L); saveLeague(L); refreshLeague(); Hud.toast(x.res.text, 4); });
  press('lg-squad', () => squadPanel(L));
  press('lg-new', () => { saveLeague(null); refreshLeague(); });
  press('lg-quit', () => { const b = $('lg-quit'); if (b.dataset.sure) { saveLeague(null); refreshLeague(); } else { b.dataset.sure = 1; b.textContent = 'Press again to confirm'; } });
}
function squadPanel(L) {
  const t = Teams.build(L.user);
  $('lg-body').innerHTML = '<div class="dr-sq">' + t.players.map((p, i) => '<div><b>' + (i + 1) + '. ' + esc(p.name) + '</b><span>' + esc(Teams.TEAMS.find((x) => x.key === p.from).name) + ' &middot; ' + LG.SLOT[i] + (p.bowl ? ' &middot; ' + p.bowl.label : '') + ' &middot; bat ' + Teams.batRating(p) + (p.bowl ? ', bowl ' + Teams.bowlRating(p) : '') + '</span></div>').join('') + '</div><div class="btns"><button class="plate" id="lg-sqback">Back</button></div>';
  $('lg-sqback').onclick = () => { Sound.play('click'); refreshLeague(); };
}
function draftScreen(L) {
  const body = $('lg-body'), slot = L.round, P = LG.pool(L, slot), me = L.squads[L.user];
  const card = (c) => '<button data-c="' + c.from + '"><b>' + esc(c.name) + '</b><small>' + esc(c.country) + ' &middot; ' + (c.p.hand < 0 ? 'left-hand' : 'right-hand') + ' bat &middot; ' + esc(c.p.style || '') + (c.p.bowl ? ' &middot; ' + esc(c.p.bowl.label) + ' ' + Math.round(c.p.bowl.pace * 3.6) + ' km/h' : '') + '</small>' +
    '<span class="rt">' + (slot >= 7 ? c.bowl : c.bat) + '<small>' + (slot >= 7 ? 'bowling' : slot >= 5 ? 'bat ' + c.bat + ' / bowl ' + c.bowl : 'batting') + '</small></span></button>';
  body.innerHTML = '<div class="dr-head"><b>Round ' + (slot + 1) + ' of 11: ' + LG.SLOT[slot] + '</b><span>Your pick for ' + esc(frName(L.user)) + '</span></div>' +
    '<div class="dr-grid"><div class="dr-pool" id="dr-pool">' + P.map(card).join('') + '</div><div><div class="dr-sq">' + me.map((s, i) => '<div class="' + (i === slot ? 'now' : '') + '"><b>' + (i + 1) + '</b><span>' + (s ? esc(Teams.build(s.from).players[s.i].name) : LG.SLOT[i]) + '</span></div>').join('') + '</div>' +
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
  const res = TR.result({}, m.innings.slice(0, 2).map((i) => ({ side: key(i.side), runs: i.runs, wkts: i.wkts, balls: i.balls })), m.result.winner ? key(m.result.winner) : null, m.rng);
  LG.record(L, f.id, res); saveLeague(L);
  const won = res.winner === L.user;
  if (f.stage === 'final' && won) Records.unlock('league');
  return f.stage === 'final' ? (won ? 'League champions!' : 'Beaten in the final.') : f.stage === 'semi' ? (won ? 'Through to the final.' : 'Out in the playoffs.') : (won ? 'Two points.' : 'No points this time.');
}

// ======================================================================== team editor
function loadEdits() { try { return JSON.parse(ls.getItem('topofoff.teams') || '{}') || {}; } catch (e) { return {}; } }
function saveEdits(E) { try { ls.setItem('topofoff.teams', JSON.stringify(E)); } catch (e) { /* no storage */ } }
function applyEdits() { const E = loadEdits(); for (const k in E) Teams.register(JSON.parse(JSON.stringify(E[k]))); }
let edKey = null;
function refreshEditor() {
  const body = $('ed-body'), list = Teams.TEAMS.filter((t) => !t.squad && !t.career);
  if (!edKey) {
    const E = loadEdits();
    body.innerHTML = '<p class="blurb">Pick a side to change it, or make a new one. Changes are kept on this device.</p><div class="fr-pick">' +
      list.map((t) => '<button class="plate" data-k="' + t.key + '" style="--c:' + t.shirt + ';--t:' + t.trim + '"><i></i>' + esc(t.name) + (E[t.key] ? ' *' : '') + '</button>').join('') +
      '</div><div class="btns"><button class="plate leather" id="ed-new">Make a new side</button></div>';
    body.querySelector('.fr-pick').onclick = (e) => { const b = e.target.closest('[data-k]'); if (b) { Sound.play('click'); edKey = b.dataset.k; refreshEditor(); } };
    $('ed-new').onclick = () => {
      Sound.play('click');
      let n = 1; while (Teams.TEAMS.find((t) => t.key === 'X' + String(n).padStart(2, '0'))) n++;
      const base = JSON.parse(JSON.stringify(Teams.TEAMS.find((t) => t.key === 'NED')));
      const def = Object.assign(base, { key: 'X' + String(n).padStart(2, '0'), name: 'New Side ' + n, custom: true, shirt: '#7a3fbf', trim: '#ffd23f' });
      Teams.register(def); const E2 = loadEdits(); E2[def.key] = def; saveEdits(E2); edKey = def.key; refreshEditor();
    };
    return;
  }
  const t = Teams.TEAMS.find((x) => x.key === edKey);
  const slider = (k, lab) => '<label><span>' + lab + '</span><input type="range" min="55" max="99" value="' + t.rate[k] + '" data-r="' + k + '"><b class="v" id="ed-v-' + k + '">' + t.rate[k] + '</b></label>';
  body.innerHTML = '<div class="ed-form"><label><span>Name</span><input type="text" id="ed-name" maxlength="24" value="' + esc(t.name) + '"></label>' +
    '<label><span>Shirt</span><input type="color" id="ed-shirt" value="' + t.shirt + '"><span>Trim</span><input type="color" id="ed-trim" value="' + t.trim + '"></label>' +
    slider('bat', 'Batting') + slider('bowl', 'Bowling') + slider('field', 'Fielding') +
    '<div class="ed-names">' + t.names.map((n, i) => '<label><span>' + (i + 1) + '</span><input type="text" maxlength="22" data-n="' + i + '" value="' + esc(n) + '" title="' + Teams.ROLE[i] + '"></label>').join('') + '</div>' +
    '<div class="btns"><button class="plate leather" id="ed-save">Save</button><button class="plate" id="ed-cancel">Back to the list</button>' + (t.custom ? '<button class="plate" id="ed-del">Delete this side</button>' : '<button class="plate" id="ed-reset">Reset to the original</button>') + '</div></div>';
  body.querySelectorAll('[data-r]').forEach((r) => { r.oninput = () => { $('ed-v-' + r.dataset.r).textContent = r.value; }; });
  $('ed-save').onclick = () => {
    Sound.play('click');
    const def = JSON.parse(JSON.stringify(t));
    def.name = $('ed-name').value.trim() || t.name; def.shirt = $('ed-shirt').value; def.trim = $('ed-trim').value;
    body.querySelectorAll('[data-r]').forEach((r) => { def.rate[r.dataset.r] = +r.value; });
    body.querySelectorAll('[data-n]').forEach((x) => { const v = x.value.trim(); if (v) def.names[+x.dataset.n] = v; });
    Teams.register(def); const E = loadEdits(); E[def.key] = def; saveEdits(E);
    Hud.toast(def.name + ' saved', 2); edKey = null; refreshEditor();
  };
  $('ed-cancel').onclick = () => { Sound.play('click'); edKey = null; refreshEditor(); };
  const del = $('ed-del'), reset = $('ed-reset');
  if (del) del.onclick = () => { const E = loadEdits(); delete E[t.key]; saveEdits(E); Teams.unregister(t.key); edKey = null; refreshEditor(); };
  if (reset) reset.onclick = () => { const E = loadEdits(); delete E[t.key]; saveEdits(E); Teams.register(JSON.parse(JSON.stringify(Teams.DEFAULTS.find((d) => d.key === t.key)))); edKey = null; refreshEditor(); };
}
const CNEW = { name: '', country: 'PAK', role: 'bat', hand: 1, bowl: 'fast', arm: 1, overs: 10 };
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
    plates($('cr-country'), Teams.TEAMS.filter((t) => !t.squad && !t.career).map((t) => [t.key, '<i style="--c:' + t.shirt + ';--t:' + t.trim + ';width:14px;height:14px;border-radius:50%;display:inline-block;background:var(--c);border:2px solid var(--t);margin-right:6px"></i>' + t.name]), CNEW.country, (v) => { CNEW.country = v; });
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
  const nat = Teams.TEAMS.find((t) => t.key === C.country) || Teams.TEAMS[0], S = C.stats, r = C.ratings;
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
  const opps = Teams.TEAMS.filter((t) => !t.squad && !t.career && !t.custom && t.key !== C.country);
  const seed = newSeed(), r = makeRng(seed).fork('fixture'), opp = r.pick(opps);
  const info = careerTeams(C, opp.key);
  G.careerInfo = { id: info.id, name: C.name };
  const g = r.pick(GROUNDS);
  startToss({ seed, format: C.overs === 20 ? 't20' : 'short', overs: C.overs, user: 'CRM', opp: 'CRO', difficulty: C.level === 'international' ? 'hard' : 'medium', pitch: g.pitch, weather: r.chance(0.25) ? 'overcast' : 'sunny', night: r.chance(0.4), ground: g.key, autoRun: G.set.autoRun, career: true, careerOpp: opp.key });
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
    if (bat.runs >= 100) { S.h100++; Records.unlock('careerTon'); } else if (bat.runs >= 50) S.f50++;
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
    Records.unlock('careerCap');
  }
  saveCareer(C);
  return note;
}
function lessonDone() {
  const A = G.academy, i = LESSONS.indexOf(A.L), next = LESSONS[i + 1];
  const d = acadDone(); d[A.L.key] = true;
  try { ls.setItem('topofoff.academy', JSON.stringify(d)); } catch (e) { /* no storage */ }
  if (LESSONS.every((l) => d[l.key])) Records.unlock('academy');
  G.afterFn = null; G.frozen = true;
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

function scoreboard3d() {
  const m = G.match, inn = m.inn, ch = m.chase();
  const ld = m.isTest ? m.lead() : 0;
  const t = m.batTeam, last = (n) => n.replace(/^\S+\s/, '').toUpperCase(), bp = inn.bowler ? m.bowlerPlayer() : null, fig = bp ? inn.bowl[bp.id] : null, a = inn.bat[inn.striker], b = inn.bat[inn.nonStriker];
  G.world.setScoreboard({ name: t.name.toUpperCase(), key: t.key, shirt: t.shirt, trim: t.trim, bshirt: m.bowlTeam.shirt, score: inn.runs + '-' + inn.wkts, overs: m.oversText(inn.balls),
    line: ch && ch.need > 0 ? (ch.left > 300 ? 'NEED ' + ch.need + ' TO WIN' : 'NEED ' + ch.need + ' FROM ' + ch.left)
      : m.isTest && m.cur > 0 ? (ld >= 0 ? 'LEAD BY ' + ld : 'TRAIL BY ' + (-ld)) : (m.isTest ? 'DAY ' + m.day + '   ' : '') + 'RUN RATE ' + m.runRate().toFixed(2),
    bats: [a, b].filter(Boolean).map((x, i) => ({ name: last(x.name), r: x.runs, b: x.balls, on: i === 0 })), bowler: bp ? { name: last(bp.name), fig: fig.wkts + '-' + fig.runs } : null });
}

function refreshBowlUi() {
  const m = G.match, sim = G.sim;
  if (G.state === 'match' && m.userBowls && at(PRE_BALL)) {
    Hud.deliveries(AI.varsFor(sim.d.bowler, sim.armS), sim.varIdx, FLD.fieldName(sim.d.field), m.powerplay && !m.customField,
      (i) => { sim.setVar(i); Sound.play('click'); refreshBowlUi(); }, cycleField, sim.around, toggleAround, openFieldEditor, sim.isSpin,
      (z) => { if (at(PRE_BALL)) { sim.aim.z = z; Sound.play('click'); } }, askEffort);
  } else Hud.hideDeliveries();
}
// an effort ball asked for with a tap or a click rather than a held key: it stays asked for until the ball is bowled, or a second tap
function askEffort() {
  const sim = G.sim; if (!G.match.userBowls || !at(PRE_BALL, RUN_UP)) return;
  if (!Input.touchEffort && !sim.canEffort()) { Hud.toast(sim.meter.locked ? 'Too late: he has let it go' : 'He has nothing extra left this over', 1.6); return; }
  Input.setTouchEffort(!Input.touchEffort); sim.setEffort(Input.touchEffort); Sound.play('click');
}
// a change to the field or the angle: set the ball up again, keeping the aim
function rebowl(fn) {
  const m = G.match, sim = G.sim;
  if (!m.userBowls || !at(PRE_BALL)) return;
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
  if (!m.userBowls || !at(PRE_BALL)) return;
  G.paused = true;
  const list = sim.fielders.slice(2).map((f) => f.pos);
  let sel = -1;
  const kx = sim.keeper.hx !== undefined ? sim.keeper.hx : sim.keeper.x, kz = sim.keeper.hz !== undefined ? sim.keeper.hz : sim.keeper.z;
  const placeOf = (p) => FLD.CLOSE.indexOf(p) >= 0 ? FLD.closeSpot(p, kx, kz, sim.isSpin) : FLD.POS[p];
  const S = 2.05, cx = 150, cy = 140, X = (x) => cx - x * S, Y = (z) => cy - z * S * 0.95;     // seen from behind the bowler: the striker at the top, off side on the left
  const draw = () => {
    const deep = list.filter(FLD.isDeep).length, ok = deep <= m.maxDeep;
    let svg = '<svg viewBox="0 0 300 290" class="fe-map"><ellipse cx="150" cy="' + Y(0) + '" rx="' + (F.BOUND_A * S) + '" ry="' + (F.BOUND_B * S * 0.95) + '" fill="#2c7a41" stroke="#f3efe2" stroke-width="2"/>' +
      '<rect x="' + (cx - 27.4 * S) + '" y="' + (Y(10) - 27.4 * S * 0.95) + '" width="' + (54.8 * S) + '" height="' + (20 * S * 0.95 + 54.8 * S * 0.95) + '" rx="' + (27.4 * S) + '" fill="none" stroke="rgba(243,239,226,.45)" stroke-dasharray="4 4"/>' +
      '<rect x="' + (cx - 3) + '" y="' + Y(10.5) + '" width="6" height="' + (21 * S * 0.95) + '" fill="#dcc68c"/>' +
      '<text x="' + (cx - 95) + '" y="280" class="fe-side">OFF</text><text x="' + (cx + 70) + '" y="280" class="fe-side">LEG</text>';
    for (const p of FIELD_SPOTS) {
      if (list.indexOf(p) >= 0) continue;
      const [x, z] = placeOf(p);
      svg += '<g class="fe-spot" data-p="' + p + '"><circle cx="' + X(x) + '" cy="' + Y(z) + '" r="7"/><title>' + FLD.LABEL[p] + '</title></g>';
    }
    const kxz = [kx, kz];
    svg += '<circle cx="' + X(kxz[0]) + '" cy="' + Y(kxz[1]) + '" r="5" fill="' + m.bowlTeam.shirt + '" stroke="#0f211b"/>';
    svg += '<circle cx="' + X(0.7) + '" cy="' + Y(-12) + '" r="5" fill="' + m.bowlTeam.shirt + '" stroke="#0f211b"/>';
    list.forEach((p, i) => {
      const [x, z] = placeOf(p);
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
  if (!m.userBowls || !at(PRE_BALL) || (m.powerplay && !m.customField)) return;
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
  const actionOf = (id) => { const p = m.bowlTeam.players.find((q) => q.id === id); return p && p.bowl ? ', ' + BWL.of(p.bowl).name.replace(/^\w/, (c) => c.toLowerCase()) : ''; };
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
// a final has been won: the cup first, with the winners round it, then the card
function handOver(m, lines) {
  const side = m.teams[m.result.winner], fielding = side === m.bowlTeam; let gone = false;
  const carryOn = () => { if (gone) return; gone = true; clearTimeout(t); removeEventListener('keydown', key, true); removeEventListener('pointerdown', carryOn, true); $('hud').classList.remove('cine'); if (G.match === m) showResult(); }, key = (e) => { if (!e.repeat) carryOn(); };
  const t = setTimeout(carryOn, window.__cupHold || 8200); setTimeout(() => { if (!gone) { addEventListener('keydown', key, true); addEventListener('pointerdown', carryOn, true); } }, 1200);
  $('hud').classList.add('cine'); G.view.cupScene(fielding, lines); Hud.callout('Champions', side.name, 'six'); G.world.boardsFlash('CHAMPIONS', side.shirt, side.trim, 9); G.world.flames(3); G.world.crowd.react(1, 9); Sound.play('cheer', true);
}
function showResult() {
  if (G.match.o.daily) { page.daily.result(); return; }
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
    Records.addMatch(m, { kind: m.o.tourFx !== undefined ? 'tournament' : m.o.leagueFx !== undefined ? 'league' : m.o.career ? 'career' : 'match', venue: m.o.venue || '', potm: potm ? potm.name + ' (' + potm.line + ')' : '' });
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
  Hud.panel('<h2>The <span>numbers</span></h2>' + Gfx.panelHtml(G.match, which) + '<div class="btns"><button class="plate" data-auto="1" data-p="back">Back</button></div>');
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
const ballWords = (c, cd) => (c.shine > 0.7 ? 'the ball still shining' : c.shine > 0.35 ? 'the shine going off the ball' : c.scuff > REVERSE.scuff && cd.reverse ? 'the ball scuffed, and reversing for anyone over 132 km/h' : 'the ball old and dull');
function showPause() {
  const m = G.match;
  const st = Voice.status();
  const note = st.why === 'none' || st.why === 'novoices' ? 'This browser has no voice to offer, so the commentary is shown as captions.'
    : st.why === 'blocked' ? 'The browser would not let the voice speak here, so the commentary is shown as captions.' : '';
  const cd = m.conditions(), cond = [{ sunny: 'Sunny', golden: 'Evening sun', overcast: 'Overcast, the ball swinging', showers: 'Light rain, the ball swinging', hazy: 'Hot and hazy' }[cd.weather], cd.night ? 'under lights' : '',
    cd.dew ? 'dew on the outfield' : '', cd.wear > 0.45 ? 'the pitch wearing and turning' : cd.wear > 0.2 ? 'the pitch starting to wear' : '', ballWords(m.ballCondition, cd)].filter(Boolean).join(', ');
  Hud.panel('<h2>Paused</h2><p class="lede">' + m.batTeam.name + ' <b>' + m.inn.runs + '-' + m.inn.wkts + '</b> after ' + m.oversText(m.inn.balls) + ' overs. ' + cond + '.' + page.daily.pauseNote() + '</p>' +
    '<div class="btns"><button class="plate leather" data-auto="1" data-p="resume">Resume</button><button class="plate" data-p="help">How to play</button><button class="plate" data-p="quit">' + (G.debut ? 'Skip the debut' : 'Quit match') + '</button></div>' +
    '<div class="btns small"><button class="plate" data-p="cam">Camera: ' + camNow().short + '</button><button class="plate" data-p="gfx">Broadcast graphics</button><button class="plate" data-p="perf">Frame rate: ' + (G.set.perf ? 'shown' : 'hidden') + '</button><button class="plate" data-p="talk">Commentary: ' + TALK_NAMES[G.set.talk].toLowerCase() + '</button>' +
    (st.voices > 1 && G.set.talk === 'voice' ? '<button class="plate" data-p="voice" id="p-voice">Voice: ' + esc(st.voice) + '</button>' : '') +
    (m.userBats && m.canDeclare() ? '<button class="plate" data-p="declare">Declare the innings</button>' : '') + '</div>' +
    (noSim() ? '' : at(PRE_BALL, RUN_UP)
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
    else if (b.dataset.p === 'quit') { if (G.debut) page.debut.leave(); else toMenu(); }
    else if (b.dataset.p === 'talk') { cycleTalk(); showPause(); }
    else if (b.dataset.p === 'sim') simulate(b.dataset.m);
    else if (b.dataset.p === 'gfx') showGfx('wagon');
    else if (b.dataset.p === 'perf') { onAction('perf'); showPause(); }
    else if (b.dataset.p === 'cam') { onAction('camera'); showPause(); }
    else if (b.dataset.p === 'voice') { tryVoice(); $('p-voice').textContent = 'Voice: ' + Voice.status().voice; }   // the next voice introduces itself
    else if (b.dataset.p === 'declare') { b.dataset.p = 'declare2'; b.textContent = 'Sure? Declare at ' + m.inn.runs + '-' + m.inn.wkts; }
    else if (b.dataset.p === 'declare2') {
      const inn = m.inn, res = m.declare();
      if (!res) return;
      G.paused = false; G.frozen = true;                  // the ball in progress is abandoned
      Voice.say({ text: m.teams[inn.side].name + ' have declared on ' + inn.runs + ' for ' + inn.wkts + '.', pri: 3, mood: 0.5, ttl: 10 });
      saveMatch();
      if (res.matchEnd) matchOver(); else inningsOver();
    }
  };
}
function pause() {
  if (G.state !== 'match' || G.paused || Hud.panelOpen() || G.replay || G.ask || G.debut && G.debut.waiting) return;
  G.paused = true;
  Voice.hush();
  showPause();
}
function resume() { G.paused = false; Voice.hush(); Hud.closePanel(); layout(); clock.last = performance.now(); }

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
  if (a === 'perf') { G.set.perf = !G.set.perf; saveSettings(); refreshSettings(); return; }
  if (a === 'talk') { if (G.paused) { cycleTalk(); showPause(); } else cycleTalk(); return; }
  if (G.state === 'menu') {
    if (Hud.panelOpen()) return;
    if (G.screen === 'splash' && (a === 'confirm' || a === 'main')) $('s-play').click();
    else if (a === 'pause' && (G.screen === 'quick' || G.screen === 'setup' || G.screen === 'settings')) show('home');
    return;
  }
  if (G.state !== 'match') return;
  if (G.debut && G.debut.waiting) { if (a === 'main' || a === 'confirm') page.debut.begin(); return; }
  if (G.replay) { if (a === 'main' || a === 'confirm' || a === 'defend' || a === 'loft' || a === 'pause') G.replay.skip = true; return; }
  if (G.ask) { if (a === 'review') askAnswer(true); else if (a === 'main' || a === 'confirm' || a === 'defend' || a === 'pause') askAnswer(false); return; }
  // between overs everything else is a way of getting on with it (the keyboard and the screen say so themselves: input.js, main.js)
  if (at(OVER_TRANSITION) && !G.paused) { if (a === 'pause') pause(); else skipOver(); return; }
  if (a === 'sim') { if (!noSim()) pause(); return; }
  if (a === 'pause') { if (G.paused) resume(); else pause(); return; }
  if (a === 'camera' && !G.pick) { cycleCam(); return; }
  if (G.paused) { if (Input.pads && (a === 'main' || a === 'confirm')) navMenus(a); return; }
  const sim = G.sim, m = G.match;
  // seen enough of the celebrations: on with the game
  if (at(DEAD_BALL) && G.show && sim.tDead > (sim.wicket ? 1.0 : 0.55) && (a === 'main' || a === 'confirm' || a === 'defend')) { cutShow(); return; }
  if (at(DEAD_BALL) && G.afterFn && sim.tDead > 0.8 && (a === 'main' || a === 'confirm' || a === 'defend')) { G.view.closeUps([]); G.view.cam.cut = true; G.after = Math.min(G.after, 0.05); return; }
  if (p === 2 && !m.o.versus) return;
  const num = /^n(\d)$/.exec(a);
  const role = m.o.versus ? (num ? 'bowl' : p === batPlayer() ? 'bat' : 'bowl') : m.userBats ? 'bat' : m.userBowls ? 'bowl' : null;
  if (G.pick) {
    if (num) { const b = G.pick[+num[1] - 1]; if (b && b.ok) chooseBowler(b.id); }
    return;
  }
  if (Hud.panelOpen()) return;
  if (a === 'effort') { if (role === 'bowl') askEffort(); return; }
  if (a === 'help') { G.paused = true; showHelp(true); return; }
  if (role === 'bat') {
    // down the wicket: Q at any time before the stroke, or the sweep button while the bowler is still running in
    if (a === 'step' || (a === 'sweep' && at(RUN_UP))) { if (sim.stepOut()) Hud.toast('Down the wicket!', 1.1); return; }
    if (a === 'foot') { const nx = Input.touchFoot === null ? 'back' : Input.touchFoot === 'back' ? 'front' : null, el = $('t-f'); Input.setTouchFoot(nx); el.innerHTML = 'Foot<br>' + (nx || 'auto'); el.classList.toggle('on', !!nx); Sound.play('click'); return; }
    if (at(IN_FLIGHT)) {
      if (a === 'main' || a === 'loft' || a === 'defend' || a === 'sweep') {
        const dk = dirKey();
        // the key went down some milliseconds after the last frame was simulated; credit that time
        const lead = clamp((performance.now() - clock.last) / 1000, 0, 0.05) * clock.rate;
        sim.batInput(a === 'sweep' ? 'sweep' : a === 'main' ? 'stroke' : a === 'loft' ? 'loft' : dk ? 'push' : 'defend', dk, lead, Input.foot(batPlayer()));
      }
    } else if (at(BALL_IN_PLAY)) {
      if (a === 'main') { if (sim.callRun()) Sound.play('click'); }
      else if (a === 'defend') sim.callBack();
    }
  } else if (role === 'bowl') {
    if (at(PRE_BALL)) {
      if (num) { sim.setVar(+num[1] - 1); Sound.play('click'); refreshBowlUi(); }
      else if (a === 'loft') { sim.setVar(sim.varIdx + 1); Sound.play('click'); refreshBowlUi(); }
      else if (a === 'field') cycleField();
      else if (a === 'sweep') toggleAround();
      else if (a === 'edit') openFieldEditor();
      else if (a === 'main' || a === 'confirm') { G.mem = { id: m.inn.bowler, x: sim.aim.x, z: sim.aim.z, v: sim.varIdx }; sim.bowlStart(); }
    } else if (at(RUN_UP) && (a === 'main' || a === 'confirm')) sim.bowlPress();
    else if (at(BALL_IN_PLAY) && sim.userCtl && (a === 'main' || a === 'defend')) { if (sim.callThrow(a === 'main' ? 1 : -1)) Sound.play('click'); }
  }
}

// ------------------------------------------------------------------ events from the simulation
function handleEvent(e) {
  const sim = G.sim, m = G.match, live = G.state === 'match'; if (G.debut) page.debut.event(e, sim);
  G.view.onEvent(e, sim);
  if (live) Voice.say(Talk.onEvent(e, sim, m));
  switch (e.type) {
    case 'runup': if (live) { Hud.hideDeliveries(); $('h-report').classList.add('hidden'); } break;
    case 'marker': if (live && m.userBats) G.view.showMarker(e.x, e.z, lengthColour(F.STUMP_Z - e.z, sim.isSpin)); break;
    case 'release':
      if (live && sim.reversing && !G.revSaid) { G.revSaid = true; setTimeout(() => { Hud.toast('The old ball is reversing', 3); Voice.say(Talk.say('reverse')); }, 900); }
      G.last = { kmh: e.kmh, name: e.name, effort: e.effort };
      if (live) { Sound.play('release'); Gfx.hideLowerThird(); Hud.update(m, G.last); if (m.userBowls) G.view.hideMarker(); }
      break;
    case 'bounce': if (live) Sound.play('bounce'); if (e.pitch) { G.view.hideMarker(); G.world.showPatches(m.patches, 0); if (live && e.worn) Hud.toast('Out of the worn patch: it grips', 1.6); } break;
    case 'swing': if (live && m.userBats) Hud.timing(e.res); break;
    case 'bat':
      if (!live) { if (e.kind === 'hit' && e.sp > 27) G.world.crowd.react(0.2, 0.9); break; }
      if (e.kind !== 'miss') { Sound.play('bat', e); if (e.isEdge || e.exitSpeed > 31) Sound.play('ooh'); }
      if (e.kind === 'hit' && e.sp > 27) G.world.crowd.react(0.2, 0.9);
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
      if (live && !e.overstep) Hud.released(e.auto ? 'Late: loose ball' : e.q >= 1 ? (e.effort ? 'Perfect effort' : 'Perfect') : e.q > 0.75 ? 'Good' : 'Early: loose ball', e.auto || e.q <= 0.75 ? 'bad' : e.q >= 1 ? 'good' : 'fair');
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
function matchAchievements(m) {
  const A = Records, r = m.result;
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
Records.onUnlock = (a) => showAch(a);

// ---- the records screen
function refreshRec(tab) {
  const R = Records, db = R.db, body = $('rec-body');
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
    if (c) { if (c.dataset.sure) { Records.clear(); refreshRec('records'); } else { c.dataset.sure = 1; c.textContent = 'Press again to clear everything'; } }
  };
}

// the bowler's target; for a spinner it goes amber over a patch the ball has worn, where there is more in the pitch for him
function aimRing(sim, m) {
  const worn = sim.isSpin ? PATCH.help(PATCH.count(m.patches, ...PATCH.ground(sim.aim.x, sim.aim.z, m.overNo % 2 ? -1 : 1, sim.mir))) : 0;
  G.view.showMarker(sim.aim.x, sim.aim.z, worn ? '#ffb43c' : '#f6f2e4'); Hud.aim(sim.aim.x, sim.aim.z, worn);
}

// ------------------------------------------------------------------ the score bar, the meters and the prompts, every frame
function liveUi() {
  const sim = G.sim, m = G.match;
  const ts = $('t-s'), ta = $('t-a'), td = $('t-d'), tw = $('t-w');
  if (m.o.versus) {
    // two players: the bowler's aim and meter, and a prompt for each
    if (at(PRE_BALL)) { aimRing(sim, m); Hud.hideMeter(); }
    else if (at(RUN_UP)) Hud.meter(sim.meter.u, sim.meter);
    else Hud.hideMeter();
    Hud.hint(at(PRE_BALL, RUN_UP) ? (batPlayer() === 1 ? 'versus1' : 'versus2') : at(BALL_IN_PLAY) && !m.o.autoRun ? 'batRun' : 'watch');
  } else if (m.userBats) {
    const across = G.view.camAxes(viewCtx()).rx ? 'batPre' : 'batPreV';      // from side on, moving across the crease is up and down
    Hud.hint(at(PRE_BALL, RUN_UP) ? across : at(IN_FLIGHT) ? (G.view.camAxes(viewCtx()).fz > 0 ? 'batBallF' : 'batBall') : at(BALL_IN_PLAY) && !m.o.autoRun ? 'batRun' : 'watch');
    if (Input.touch) { const run = at(BALL_IN_PLAY); ts.textContent = run ? 'Run' : 'Stroke'; ta.textContent = run ? 'Back' : 'Block'; td.style.visibility = tw.style.visibility = run ? 'hidden' : 'visible'; tw.textContent = at(RUN_UP) && sim.meter.u > 0.55 && !sim.adv ? 'Step out' : 'Sweep'; $('t-f').style.visibility = run ? 'hidden' : 'visible'; }
  } else {
    if (at(PRE_BALL)) { Hud.hint('bowlPre'); aimRing(sim, m); Hud.hideMeter(); }
    else if (at(RUN_UP)) { Hud.hint('bowlRun'); Hud.meter(sim.meter.u, sim.meter); }
    else if (at(BALL_IN_PLAY) && sim.userCtl) { Hud.hint('fieldRun'); Hud.hideMeter(); }
    else { Hud.hint('watch'); Hud.hideMeter(); }
    if (Input.touch && at(BALL_IN_PLAY) && sim.userCtl) { ts.textContent = 'To keeper'; ta.textContent = 'To bowler'; ta.style.visibility = 'visible'; td.style.visibility = tw.style.visibility = 'hidden'; }
    else if (Input.touch) { ts.textContent = at(RUN_UP) ? 'Release' : 'Bowl'; ta.textContent = 'Effort'; ta.style.visibility = at(PRE_BALL, RUN_UP) ? 'visible' : 'hidden'; td.textContent = 'Field'; td.style.visibility = at(PRE_BALL) && !(m.powerplay && !m.customField) ? 'visible' : 'hidden'; tw.style.visibility = at(PRE_BALL) ? 'visible' : 'hidden'; tw.textContent = sim.around ? 'Over' : 'Around'; }
  }
  if (Input.touch && m.userBats) ta.style.visibility = 'visible'; else if (Input.touch) $('t-f').style.visibility = 'hidden';
  // the same round buttons mean other things to a bowler: what they say is what they do
  const inHand = !m.userBats && at(PRE_BALL, RUN_UP); if (Input.touch) { ta.dataset.a = inHand ? 'effort' : 'defend'; td.dataset.a = inHand ? 'field' : 'loft'; if (m.userBats) td.textContent = 'Loft'; }
  const asked = inHand && sim.meter.effort;
  Hud.stamina(m.userBowls && at(PRE_BALL, RUN_UP, IN_FLIGHT) ? { left: sim.stamina, on: asked, can: sim.stamina >= AI.EFFORT.cost - 1e-6, cost: AI.EFFORT.cost, pre: at(PRE_BALL), touch: Input.touch,
    gives: AI.effortIs(sim.d.bowler, sim.varIdx) === 'pace' ? '+' + AI.EFFORT.kmh + ' km/h' : '+' + Math.round((AI.EFFORT.revs - 1) * 100) + '% spin' } : null);
  G.world.showPatches(m.patches, m.userBowls && sim.isSpin && at(PRE_BALL, RUN_UP) ? 1 : 0);
  // the key prompts are there to learn from; after a couple of overs they get out of the way (H shows the controls)
  $('h-hint').classList.toggle('faded', (G.ballsSeen || 0) >= 12 && !(m.userBowls && at(RUN_UP)));
  const ad = m.userBats && at(PRE_BALL, RUN_UP, IN_FLIGHT) && !sim.shotUsed ? dirKey() : null; sim.red = m.isTest;
  Hud.radar(sim, G.view.camAxes(viewCtx()).fz > 0, m.bowlTeam.shirt, m.batTeam.shirt, ad ? SHOT_DIRS.indexOf(ad) * Math.PI / 4 : null);
  Hud.runHud(sim, m);
  Hud.camera(camNow().short);
  if (G.debut) page.debut.live(sim, m);
}

// a close-up has the screen to itself: the banner has had its moment
function coverage(sim) {
  const cq = G.view.V.closeQ && G.view.V.closeQ[0];
  const shown = !!(cq && cq.t >= 0 && sim.phase === 'dead'), big = shown && (sim.wicket || sim.boundary === 6 || cq.card);
  $('hud').classList.toggle('cine', !!big); $('hud').classList.toggle('cutaway', shown && !big);
  if (!shown || cq.cleared) return;
  $('h-skip').lastChild.textContent = Input.touch ? 'Tap to skip' : 'Skip';
  cq.cleared = true; if (big) Hud.clearFx(); if (cq.card) Gfx.lowerThird(cq.card, cq.dur - 0.1); else Gfx.hideLowerThird();
}

// ------------------------------------------------------------------ what the match may ask of the screens, and what they listen for
Object.assign(page, { show, layout, scoreboard: scoreboard3d, bowlUi: refreshBowlUi, pickBowler: openBowlerPick, result: showResult, challengeResult: showChallengeResult, lessonResult: lessonDone });
on(INNINGS_BREAK, showInnings);

export { show, teamRow, refreshHome, applyGfx, gfxLevel, buildMenu, talkLabel, layout, applyEdits, showResult, pause, onAction, handleEvent, liveUi, coverage };
