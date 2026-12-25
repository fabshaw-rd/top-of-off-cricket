// Where the game starts: the page's own events, the ground and the players, and the first screen.
import * as LG from '../core/league.js';
import { Clips } from '../view/clips.js';
import { Human } from '../view/human.js';
import { GFX } from '../view/kit.js';
import { View } from '../view/view.js';
import { World } from '../view/world.js';
import { Sound } from './audio.js';
import { harness } from './harness.js';
import { Hud } from './hud.js';
import { Input } from './input.js';
import { mark, here } from './loader.js';
import { ls } from './store.js';
import { Voice } from './voice.js';
import { loadSettings, G, $, loadLeague, Talk, shotDirFor, groundDir } from './state.js';
import { REC, playHighlights } from './replay.js';
import { at, OVER_TRANSITION, RUN_UP, IN_FLIGHT, BALL_IN_PLAY, skipOver, resumeMatch, startDemo, toMenu, flow, simulate, tvGate, pitchReport, rainBreak } from './flow.js';
import { applyGfx, gfxLevel, onAction, talkLabel, buildMenu, applyEdits, layout, pause, show, teamRow, refreshHome, showResult } from './router.js';
import { startDebut, debutWanted } from './debut.js';
import './daily.js';
import { run, turn } from './loop.js';

// The press that sent something away must not land on what was underneath it as well: its click goes nowhere
function oneClick() {
  const w = window, eat = (e) => { if (!e.isTrusted) return; e.stopPropagation(); e.preventDefault(); off(); }, up = () => setTimeout(off, 120), off = () => { w.removeEventListener('click', eat, true); w.removeEventListener('pointerup', up, true); w.removeEventListener('pointercancel', up, true); };
  w.addEventListener('click', eat, true); w.addEventListener('pointerup', up, true); w.addEventListener('pointercancel', up, true);
}

async function start(saved) {
  mark('start');
  const first = !(saved && (saved.match || saved.settings)) && debutWanted();            // nothing kept from before: somebody new
  loadSettings();
  if (saved && saved.settings) Object.assign(G.set, saved.settings);
  if (/\bperf\b/.test(location.hash)) G.set.perf = true;
  GFX.small = gfxLevel() !== 'high';
  Human.loadFromPage(); Clips.load(); mark('players');                             // real player bodies; simple figures if the model is missing
  G.world = await World.create($('gl'), G.set.pitch);
  mark('ground');
  G.view = View.create(G.world);
  mark('figures');
  applyGfx();
  $('h-menu').addEventListener('click', (e) => { e.currentTarget.blur(); Sound.init(); onAction('pause'); });
  // a tap or a click anywhere gets on with it while the coverage is running
  $('app').addEventListener('pointerdown', (e) => {
    const over = at(OVER_TRANSITION);
    if (G.state !== 'match' || G.paused || G.ask || !(over || G.replay || G.show && G.view.V.q) || Hud.panelOpen() || e.target.closest('#h-menu, #panel, .sheet')) return;
    e.stopPropagation(); e.preventDefault();
    if (over) { if (skipOver()) oneClick(); } else onAction('main');
  }, true);
  $('h-cam').addEventListener('click', (e) => { e.currentTarget.blur(); onAction('camera'); });
  $('h-talk').addEventListener('click', (e) => { e.currentTarget.blur(); onAction('talk'); });
  Voice.init($('cap'), () => { if (G.world) talkLabel(); });
  Voice.setVoice(G.set.voiceName); Voice.setMode(G.set.talk); Voice.setMuted(!G.set.sound);
  await G.world.stands(G.set.ground || 'standard', 2500); mark('stands'); G.world.quiet = () => G.state !== 'match' || !at(RUN_UP, IN_FLIGHT, BALL_IN_PLAY);
  G.world.crowd.build(G.set.crowd);
  buildMenu();
  applyEdits();
  { const L = loadLeague(); if (L && L.drafted) LG.register(L); }
  Input.bind(onAction, () => { $('app').classList.add('touch'); $('touch').classList.toggle('hidden', G.state !== 'match'); },
    (again) => { if (G.state !== 'match' || G.paused || !at(OVER_TRANSITION)) return false; if (!again) skipOver(); return true; });          // between overs any key will do
  window.addEventListener('resize', layout);
  window.addEventListener('blur', () => { if (G.state === 'match' && !G.paused && !Hud.panelOpen()) pause(); });
  document.addEventListener('visibilitychange', () => { if (document.hidden && G.state === 'match' && !G.paused && !Hud.panelOpen()) pause(); });
  if (saved && saved.match && !saved.match.done) resumeMatch(saved.match); else { startDemo(); show('splash'); }
  layout(); G.view.update(G.sim, 1 / 60, { mode: 'demo' });
  const word = $('s-word'), bar = $('s-bar'); await G.world.prepare(G.view.warm, (u) => { const p = Math.round(u * 100) + '%'; if (word) word.textContent = 'Setting the field ' + p; if (bar) bar.firstElementChild.style.width = p; }); mark('shaders');
  if (first && debutWanted()) startDebut();                  // (asked again: what he has kept may have arrived meanwhile)
  $('app').classList.remove('booting'); mark('ready');
  run();
  const hot = window.claude && window.claude.hot;
  if (hot && hot.snapshot) hot.snapshot(() => ({ v: 1, settings: G.set, match: G.state === 'match' && G.match && !G.match.done && !G.debut ? JSON.parse(JSON.stringify(G.match)) : null }));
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
  const saved = ls && ls.ready ? Promise.race([ls.ready, new Promise((r) => setTimeout(r, ls.getItem('topofoff.settings') ? 600 : 3500))]).catch(() => {}) : Promise.resolve();
  Promise.all([fonts, saved, here]).then(go, go);
  // anything that turns up later still counts: edited sides and the home screen pick it up
  if (ls) ls.changed = (keys) => {
    if (!G.world) return;
    if (G.debut && G.debut.waiting && !/\bdebut\b/.test(location.hash)) toMenu();             // not new after all: what he has kept was slow to arrive
    try { if (keys.includes('topofoff.teams')) applyEdits(); if (keys.includes('topofoff.league') && G.state !== 'match') { const L = loadLeague(); if (L && L.drafted) LG.register(L); } if (keys.includes('topofoff.settings') && G.state !== 'match') loadSettings(); if (G.state !== 'match') { teamRow(); if (G.screen === 'home') refreshHome(); } } catch (e) { /* next visit */ }
  };
}

boot();

// for the tests in tools/ (harness.js)
Object.assign(G, { flow, step: turn, act: onAction, goTo: show, simulate, talk: Talk, rec: REC, shotDirFor, groundDir, _t: { tvGate, pitchReport, playHighlights, rainBreak, showResult } });
harness(G);
