// The Daily Chase as the player meets it: the card on the menu with the clock to the next one, the one attempt that counts and the practice
// after it, and the score with its text to share. What the day's chase is, and what a score is worth, is worked out in core/daily.js; what
// has been played is kept by records.js. A match is one of these if it says so itself (match.o.daily), so nothing here has to be switched off again.
import * as Daily from '../core/daily.js';
import * as Teams from '../core/teams.js';
import { Sound } from './audio.js';
import { Hud } from './hud.js';
import { Records } from './records.js';
import { ownBests } from './store.js';
import { Voice } from './voice.js';
import { page, G, $, Talk } from './state.js';
import { at, on, IN_FLIGHT, BALL_IN_PLAY, launch, resumeMatch, toMenu } from './flow.js';
import { playHighlights } from './replay.js';

const now = () => new Date(Date.now()), today = () => now().toISOString().slice(0, 10);
const clock = () => { const s = Math.max(0, Math.ceil((864e5 - Date.now() % 864e5) / 1000)), p = (n) => String(n).padStart(2, '0'); return p(Math.floor(s / 3600)) + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); };
const n = (x) => x.toLocaleString('en-US'), balls = (k) => k + (k === 1 ? ' ball' : ' balls');
let shown = null;                                          // the day on the card, and its chase
const chase = () => { const d = today(); if (!shown || shown.date !== d) shown = Daily.generateDailyScenario(d); return shown; };

// ------------------------------------------------------------------ the card on the menu
const SKY = { sunny: 'clear skies', golden: 'evening sun', overcast: 'heavy cloud', hazy: 'hot and hazy' }, PITCH = { flat: 'Flat pitch', green: 'Green pitch', dusty: 'Dusty pitch' };
const about = (S) => (S.wkts === 1 ? 'One' : 'Two') + ' down already. ' + PITCH[S.pitch] + ', ' + (S.night ? 'under lights' + (S.weather === 'sunny' ? '' : ', ' + SKY[S.weather]) : SKY[S.weather]) + ', ' + S.venue + '.';
const WORD = { 6: 'six', 4: 'four', r: 'runs', '.': 'no run', W: 'wicket', x: 'extra' }, KIND = { 6: 's6', 4: 's4', r: 'sr', '.': 's0', W: 'sw', x: 'sx' };
const marks = (R) => '<div class="dy-marks">' + R.overs.map((o, i) => '<span role="img" aria-label="Over ' + (i + 1) + ': ' + [...o].map((c) => WORD[c]).join(', ') + '">' + [...o].map((c) => '<i class="' + KIND[c] + '"></i>').join('') + '</span>').join('') + '</div>';
const words = (R) => Daily.verdict(R).replace(/^[A-Z]+/, (w) => w[0] + w.slice(1).toLowerCase()).replace(/\bwkt/, 'wicket');
// the stands of today's ground are sent for a little after the card is first shown, when everything else has come
let sent = ''; const expect = (key) => { if (sent === key) return; sent = key; setTimeout(() => { if (G.world) G.world.expect(key); }, 5000); };
function card() {
  const S = chase(), r = Records.daily.get(S.date), R = r && r.state === 'done' ? r.result : null, open = r && !R; if (!R) expect(S.ground); const kit = (k) => { const t = Teams.DEFAULTS.find((x) => x.key === k); return '<i style="background:linear-gradient(90deg,' + t.shirt + ' 62%,' + t.trim + ' 62%)"></i>'; };
  let big = S.target, line = 'to win from ' + S.overs * 6 + ' balls', small = about(S), more = '', btns = '<button class="plate leather" data-d="play">Play today&rsquo;s chase</button>', foot = 'The same ' + S.overs * 6 + ' balls for everybody. Your first attempt is the one that counts.';
  if (open) {
    const inn = r.match.innings[1], left = S.overs * 6 - inn.balls; big = S.target - inn.runs; line = 'more from ' + balls(left); small = S.userName + ' are ' + inn.runs + '-' + inn.wkts + ' after ' + Math.floor(inn.balls / 6) + '.' + inn.balls % 6 + ' overs.';
    btns = '<button class="plate leather" data-d="resume">Carry on</button>'; foot = 'Your official attempt is waiting where you left it.';
  }
  if (R) {
    big = n(R.score); line = words(R); small = 'Chasing ' + R.target + ' with ' + (S.wkts === 1 ? 'one' : 'two') + ' down. That is your official score for today.'; more = marks(R);
    btns = '<button class="plate leather" data-d="share">Share</button><button class="plate" data-d="practice">Practise it</button>'; foot = r.practice ? 'Practised ' + (r.practice.n === 1 ? 'once' : r.practice.n + ' times') + ', best ' + n(r.practice.best) + '. Practice does not count.' : '';
  }
  $('daily').innerHTML = '<div class="dy-top"><h2>Daily Chase</h2><span><small>Next one in</small> <b id="dy-clock">' + clock() + '</b></span></div>' +
    '<div class="dy-teams">' + kit(S.user) + S.userName + ' <em>v</em> ' + kit(S.opp) + S.oppName + '</div>' +
    '<div class="dy-need"><b>' + big + '</b><div><span>' + line + '</span><small>' + small + '</small></div></div>' + more + '<div class="dy-go">' + btns + '</div>' + (foot ? '<p>' + foot + '</p>' : '');
}
setInterval(() => { if (G.screen !== 'home' || !shown) return; if (shown.date !== today()) card(); else { const c = $('dy-clock'); if (c) c.textContent = clock(); } }, 1000);
$('daily').addEventListener('click', (e) => {
  const b = e.target.closest('[data-d]'); if (!b) return; const d = b.dataset.d;
  if (d === 'share') { Sound.init(); Sound.play('click'); share(Records.daily.get(chase().date).result, b); } else play(d === 'practice');
});

// ------------------------------------------------------------------ playing it
function play(practice) {
  Sound.init(); Sound.play('click'); Voice.hush();
  const S = chase(), r = Records.daily.get(S.date);
  if (r && r.state === 'open') { carryOn(r); return; }
  const official = !practice && !r, m = Daily.dailyMatch(S, { official, autoRun: G.set.autoRun });
  if (official) Records.daily.open(m);                      // from here on it is the one that counts
  G.challenge = G.nets = G.academy = G.careerInfo = null;
  launch(m); note(); Hud.callout('Daily Chase', S.userName + ' need ' + S.target + ' from ' + S.overs * 6 + ' balls', 'gold'); Voice.say(Talk.rejoin(m));
}
// back to an attempt that was left. A ball that had been bowled by then is gone
function carryOn(r) {
  const j = r.match; let lost = false;
  if (r.ball) { const m = Daily.matchFrom(j); if (m.ballNo === r.ball) { if (m.needBowler) m.setBowler(m.suggestBowler(m.rng)); Daily.forfeit(m); lost = true; if (m.done) { Records.daily.finish(m); card(); return; } r.match = m; Records.daily.keep(m); } }
  resumeMatch(JSON.parse(JSON.stringify(r.match))); Voice.say(Talk.rejoin(G.match)); if (lost) setTimeout(() => Hud.toast('The ball you left has gone down as a dot', 3.5), 900);
}
on(IN_FLIGHT, () => { if (G.state === 'match' && G.match.o.daily) Records.daily.bowled(G.match); });
// which of the two this is, up in the corner for as long as it lasts
function note() {
  const D = G.match.o.daily, el = $('h-note'); if (!D) return;
  el.innerHTML = '<span class="dy-wide">Daily Chase ' + D.date + ' &middot; </span><b>' + (Records.daily.mine(G.match) ? 'Official attempt' : 'Practice, does not count') + '</b>'; el.classList.remove('hidden');
}
const pauseNote = () => (!G.match.o.daily || !Records.daily.mine(G.match) ? '' : ' Leave, and your attempt waits for you until the day is over.' + (at(IN_FLIGHT, BALL_IN_PLAY) ? ' This ball has been bowled, though: it would go down as a dot.' : ''));

// ------------------------------------------------------------------ how it went
let last = null;                                           // the result on the panel, so that the highlights can come back to it
function result() {
  const m = G.match; if (!last || last.m !== m) { last = Object.assign({ m }, Records.daily.finish(m)); if (last.R.won) Sound.play('cheer', true); G.world.crowd.react(last.R.won ? 1 : 0.5, 9); }
  const R = last.R, P = Daily.RULES.points, row = (what, sum) => '<div><span>' + what + '</span><b>' + (sum < 0 ? '&minus;' + n(-sum) : n(sum)) + '</b></div>', was = !R.official && last.day && last.day.result;
  Hud.panel('<h2>' + (R.won ? 'Chased <span>down</span>' : R.tied ? 'Scores <span>level</span>' : 'Not <span>today</span>') + '</h2><p class="lede"><b>' + m.result.text + '</b>' + (m.result.sub ? ' ' + m.result.sub : '') + '. ' + m.batTeam.name + ' ' + R.runs + '-' + R.wkts + ', chasing ' + R.target + '.</p>' +
    '<div class="dy-score' + (R.official ? '' : ' off') + '"><div class="dy-sum"><small>' + (R.official ? 'Official score' : 'Practice, does not count') + '</small><b>' + n(R.score) + '</b></div><div class="dy-rows">' + row('Won the chase', R.won ? P.win : 0) + row(R.runs + (R.runs === 1 ? ' run' : ' runs'), R.runs * P.run) + row(balls(R.ballsLeft) + ' left', R.ballsLeft * P.ball) + row(R.lost + (R.lost === 1 ? ' wicket' : ' wickets') + ' lost', R.lost ? -R.lost * P.wicket : 0) + '</div></div>' + marks(R) +
    '<p class="lede fine" id="dy-line">' + (was ? 'Your official score for the day stays at <b>' + n(was.score) + '</b>.' : '') + '</p>' +
    '<div class="btns">' + (R.official ? '<button class="plate leather" data-auto="1" data-p="share">Share</button><button class="plate" data-p="again">Practise it</button>' : '<button class="plate leather" data-auto="1" data-p="again">Play it again</button>') +
    (G.moments && G.moments.length ? '<button class="plate" data-p="hl">Watch highlights (' + G.moments.length + ')</button>' : '') + '<button class="plate" data-p="menu">Main menu</button></div>');
  page.layout();
  if (last.table) last.table.then((t) => { const el = $('dy-line'); if (el && last && last.R === R) el.innerHTML = standing(t); });
  $('panel-in').onclick = (e) => {
    const b = e.target.closest('[data-p]'), p = b && b.dataset.p; if (!p) return;
    if (p === 'share') { Sound.play('click'); share(R, b); return; }
    Sound.play('click'); if (p === 'hl') playHighlights(result); else if (p === 'again') again(R.date); else toMenu();
  };
}
// The same day's again, though the clock may have gone past midnight meanwhile
function again(date) { const m = Daily.dailyMatch(Daily.generateDailyScenario(date), { official: false, autoRun: G.set.autoRun }); Voice.hush(); launch(m); note(); Hud.callout('Practice', 'The same chase, and it does not count', 'gold'); }
// what submitDailyScore had to say: the player's own days, and his place in the table once there is one
function standing(t) {
  const k = t.played, own = t.isBest && k > 1 ? 'Your best so far.' : t.best && k > 1 ? 'Your best is <b>' + n(t.best.score) + '</b>, on ' + t.best.date + '.' : 'Your first Daily Chase.';
  return (t.rank ? 'You are <b>number ' + n(t.rank) + '</b>' + (t.players ? ' of ' + n(t.players) : '') + ' today. ' : '') + own + (k > 1 ? ' Won ' + t.won + ' of ' + k + (t.streak > 1 ? ', ' + t.streak + ' days in a row' : '') + '.' : '');
}

// ------------------------------------------------------------------ telling somebody
// Copies the text. A page inside another page is often refused the clipboard; then it is done the old way, and if that is refused too, the
// text is put where he can copy it himself.
async function copy(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch (e) { /* not allowed here */ }
  const t = document.createElement('textarea'); t.value = text; t.readOnly = true; t.className = 'dy-copy off'; document.body.appendChild(t); let ok = false;
  try { t.select(); t.setSelectionRange(0, text.length); ok = document.execCommand('copy'); } catch (e) { /* nor here */ }
  t.remove(); return ok;
}
async function share(R, button) {
  const text = Daily.shareText(R), ok = await copy(text), was = 'Share', old = button.parentNode.parentNode.querySelector('.dy-copy'); if (old) old.remove();
  if (ok) { button.textContent = 'Copied'; setTimeout(() => { if (button.isConnected) button.textContent = was; }, 2200); return; }
  const t = document.createElement('textarea'); t.className = 'dy-copy'; t.readOnly = true; t.rows = text.split('\n').length; t.value = text; t.setAttribute('aria-label', 'Your score, to copy'); button.parentNode.before(t); t.focus(); t.select();
}

page.daily = { card, play, note, pauseNote, result, bests: ownBests };
export { today };
