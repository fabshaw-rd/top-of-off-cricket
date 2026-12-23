// What everything on the page shares: the game as it stands (G), its settings, what is saved, and who is holding which controls.
// The bottom of the pile: it imports none of the others. Above it come replay.js, flow.js, router.js and loop.js, in that order.
import { FORMATS } from '../core/match.js';
import { Sim } from '../core/sim.js';
import { Commentator } from '../core/talk.js';
import * as Teams from '../core/teams.js';
import { Box } from './box.js';
import { Input } from './input.js';
import { ls } from './store.js';
import { Voice } from './voice.js';

const $ = (id) => document.getElementById(id);
const TEAMS = Teams.TEAMS;
const Talk = new Commentator(null, Box);
const OVERS = [2, 5, 10, 20];
const DAY_OVERS = [15, 30, 45, 90];
const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// The game as it stands. (Where the ball in play has got to is flow.js's business: flow.state.)
const G = {
  state: 'menu',             // 'menu' (a demo match plays behind it), 'toss' or 'match'
  paused: false, match: null, sim: null, world: null, view: null,
  after: 0, afterFn: null,   // what happens next once the ball is dead, and in how many seconds
  frozen: false,             // nothing moves until a panel has been answered
  screen: 'splash', toss: null, replay: null, show: null, ask: null, challenge: null, nets: null, debut: null, reviewed: false,
  set: { team: 'PAK', opp: 'AUS', overs: 5, difficulty: 'medium', pitch: 'flat', autoRun: false, sound: true, camBat: 'tv', camBowl: 'tv', camV: 0, talk: 'voice', voiceName: '',
         format: 't20', shortOvers: 5, days: 3, dayOvers: 30, crowd: '', replays: true, netsType: 'mixed', fielding: 'auto', weather: 'sunny', night: false, ground: 'standard', players: 1, tv: 'full' },
  last: null, pick: null, mem: null, errors: 0, coach: { bat: false, bowl: false },
};
// The frame's clock (loop.js): when the last frame was, in ms, and how fast time runs just now (1, or less for the big moments).
const clock = { last: 0, rate: 1 };
// What the match asks of the screens without knowing them; router.js fills it in:
//   debut: what is different about the first three overs anybody plays (debut.js)
//   show(screen)  layout()  scoreboard()  bowlUi()  pickBowler()  result()  challengeResult(won)  lessonResult()
const page = {};

// The one place where chance comes in from outside: a new seed for a new match, tournament or league. Everything that happens in
// it follows from that and from what the player does. (Which close-up is shown between balls is nobody's business but the view's.)
const newSeed = () => ((Math.random() * 4294967295) >>> 0) || 1;
const newSim = (m, more) => new Sim(Object.assign({ rng: m.rng, ground: m.o.ground || 'standard', pitch: m.pitch, diff: m.simDiff() }, more));

function loadSettings() {
  let j0 = null; try { const j = j0 = JSON.parse(ls.getItem('topofoff.settings') || 'null'); if (j && typeof j === 'object') Object.assign(G.set, j); } catch (e) { /* no storage */ }
  delete G.set.broadcast;                                   // the old two-way camera switch
  // the broadcast camera took over as the one you start with: anyone on the old starting angle moves to it, once
  if (!(G.set.camV >= 2)) { G.newCam = !!j0; if (G.set.camBat === 'behind' || G.set.camBat === 'front') G.set.camBat = 'tv'; if (G.set.camBowl === 'behind') G.set.camBowl = 'tv'; G.set.camV = 2; }
  if (!TEAMS.find((t) => t.key === G.set.team)) G.set.team = 'PAK';
  if (!TEAMS.find((t) => t.key === G.set.opp) || G.set.opp === G.set.team) G.set.opp = G.set.team === 'AUS' ? 'IND' : 'AUS';
  if (G.set.closeUps === false) G.set.tv = 'off'; delete G.set.closeUps;                    // (it used to be on or off)
  if (['full', 'big', 'off'].indexOf(G.set.tv) < 0) G.set.tv = 'full';
  if (OVERS.indexOf(G.set.overs) < 0) G.set.overs = 5;
  if (Voice.MODES.indexOf(G.set.talk) < 0) G.set.talk = 'voice';
  if (!FORMATS[G.set.format]) G.set.format = 't20';
  if ([2, 5, 10].indexOf(G.set.shortOvers) < 0) G.set.shortOvers = 5;
  if (!(G.set.days >= 1 && G.set.days <= 5)) G.set.days = 3;
  if (DAY_OVERS.indexOf(G.set.dayOvers) < 0) G.set.dayOvers = 30;
  // a phone gets the lighter crowd unless the player has chosen otherwise
  if (['full', 'light', 'off'].indexOf(G.set.crowd) < 0) G.set.crowd = window.matchMedia && window.matchMedia('(pointer: coarse)').matches ? 'light' : 'full';
}
function saveSettings() { try { ls.setItem('topofoff.settings', JSON.stringify(G.set)); } catch (e) { /* no storage */ } }

// ---- the competitions under way, as they are kept
function loadTour() { try { const j = JSON.parse(ls.getItem('topofoff.tour') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
function saveTour(T) { try { if (T) ls.setItem('topofoff.tour', JSON.stringify(T)); else ls.removeItem('topofoff.tour'); } catch (e) { /* no storage */ } }
function loadLeague() { try { const j = JSON.parse(ls.getItem('topofoff.league') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
function saveLeague(L) { try { if (L) ls.setItem('topofoff.league', JSON.stringify(L)); else ls.removeItem('topofoff.league'); } catch (e) { /* no storage */ } }
function loadCareer() { try { const j = JSON.parse(ls.getItem('topofoff.career') || 'null'); return j && j.v === 1 ? j : null; } catch (e) { return null; } }
function saveCareer(C) { try { if (C) ls.setItem('topofoff.career', JSON.stringify(C)); else ls.removeItem('topofoff.career'); } catch (e) { /* no storage */ } }

// ---- the camera, and what the arrows mean from where it stands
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
// overs that may not be simulated: practice, lessons, and the Daily Chase, where every ball is the player's own to face
const noSim = () => !!(G.nets || G.challenge || G.debut || G.match && G.match.o.daily);
const cutaways = () => G.set.tv !== 'off' && !G.nets && !G.academy && !G.debut;

export { noSim, $, TEAMS, Talk, OVERS, DAY_OVERS, cap, esc, G, clock, page, newSeed, newSim, loadSettings, saveSettings, loadTour, saveTour, loadLeague, saveLeague, loadCareer, saveCareer, viewCtx, groundDir, SHOT_DIRS, shotDirFor, batPlayer, bowlPlayer, dirKey, camList, camNow, cutaways };
