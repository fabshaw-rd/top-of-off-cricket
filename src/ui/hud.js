// The broadcast overlay and the scoreboard panels.
import { F } from '../core/util.js';

const $ = (id) => document.getElementById(id);
let toastTimer = 0, timingTimer = 0;

function textOn(hex) {
  const c = parseInt(hex.slice(1), 16), r = c >> 16, g = (c >> 8) & 255, b = c & 255;
  return (0.299 * r + 0.587 * g + 0.114 * b) > 150 ? '#0f211b' : '#ffffff';
}

function show(on) { $('hud').classList.toggle('hidden', !on); }

const sur = (n) => n.replace(/^\S+\s/, '');
const crest = (el, t) => {
  el.style.setProperty('--kit', t.shirt); el.style.setProperty('--trim', t.trim);
  el.firstChild.textContent = t.key; el.style.color = textOn(t.shirt);
};
function update(m, last) {
  const inn = m.inn;
  crest($('h-team'), m.batTeam); crest($('h-team2'), m.bowlTeam);
  $('h-score').textContent = inn.runs + '-' + inn.wkts;
  const bf = m.isTest ? 0 : m.overs * 6 - inn.balls;
  $('h-ovl').innerHTML = m.oversText(inn.balls) + (m.isTest ? ' <small>overs &middot; day ' + m.day + '</small>' : ' <small>(' + bf + ')</small>');
  // the line under the score: what the viewer most needs to know
  const ch = m.chase(), ld = m.isTest ? m.lead() : 0;
  let t;
  if (ch && ch.need > 0) t = ch.left > 300 ? 'Need ' + ch.need + ' to win' : 'Need ' + ch.need + ' from ' + ch.left + (ch.left === 1 ? ' ball' : ' balls');
  else if (m.isTest && m.cur > 0 && !m.lastInnings) t = ld >= 0 ? 'Lead by ' + ld : 'Trail by ' + (-ld);
  else t = 'Run rate ' + m.runRate().toFixed(2);
  $('h-msg').textContent = t;
  $('h-free').classList.toggle('hidden', !inn.freeHit);
  $('h-pp').classList.toggle('hidden', !m.powerplay || inn.freeHit);
  const s = inn.bat[inn.striker], n = inn.bat[inn.nonStriker], bp0 = m.batTeam.players;
  const lh = (x) => { const p = bp0.find((q) => q.name === x.name); return p && p.hand < 0 ? '<i class="lh">L</i>' : ''; };
  // the orange line: how well set he is
  const set = (b) => Math.round(100 * m.confidence(b));
  const one = (b, on) => '<div class="br' + (on ? ' on' : '') + '"><div class="bt"><span class="nm"><i class="st">' + (on ? '&#9656;' : '') + '</i><span class="full">' + b.name.toUpperCase() + '</span><span class="short">' + sur(b.name).toUpperCase() + '</span>' + lh(b) + '</span>' +
    '<span class="rs"><b>' + b.runs + '</b><small>' + b.balls + '</small></span></div><div class="ln"><i style="width:' + set(b) + '%"></i></div></div>';
  $('h-bat').innerHTML = one(n, false) + one(s, true);
  const bp = inn.bowler ? m.bowlerPlayer() : null, fig = bp ? inn.bowl[bp.id] : null;
  $('h-bowl').innerHTML = bp ? '<div class="bt"><span class="nm"><span class="full">' + bp.name.toUpperCase() + '</span><span class="short">' + sur(bp.name).toUpperCase() + '</span></span><span class="rs"><b>' + fig.wkts + '-' + fig.runs + '</b><small>' + m.oversText(fig.balls) + '</small></span></div>' +
    '<div class="ln' + (m.userBowls ? ' tank' : '') + (m.fatigue(bp.id) > 0.35 ? ' tired' : '') + '"><i style="width:' + Math.round(100 * (m.userBowls ? m.staminaOf(bp.id) : 1 - m.fatigue(bp.id))) + '%"></i></div>' : '<div class="bt"><span class="nm dim">NEW BOWLER</span></div>';
  const legal = inn.over.length;
  let ov = inn.over.map((c) => '<span class="chip ' + c.k + '">' + (c.k === 'dot' ? '' : c.t) + '</span>').join('');
  for (let i = inn.over.filter((c) => c.k !== 'extra' || /b$/.test(c.t)).length; i < 6; i++) ov += '<span class="chip empty"></span>';
  $('h-chips').innerHTML = ov;
  const sp = $('h-spd');
  if (last && last.kmh && last !== spLast) { spLast = last; sp.innerHTML = '<b>' + last.kmh.toFixed(0) + '</b> km/h' + (last.effort ? '<em>Effort</em>' : '') + (last.name ? '<small>' + last.name + '</small>' : ''); sp.classList.remove('show'); void sp.offsetWidth; sp.classList.add('show'); }
  else if (!last && inn.over.length === 0) { spLast = null; sp.innerHTML = ''; }
}
let spLast = null;

// ---- the big moments: four, six, wicket, run out. A band sweeps across in the batting side's colours.
let fxTimer = 0;
function fx(kind, o) {
  const el = $('h-fx');
  o = o || {};
  const big = kind === 'six' ? '6' : kind === 'four' ? '4' : '';
  const word = { four: 'Four', six: 'Six', out: 'Out', notout: 'Not out', runout: 'Run out', wide: 'Wide', noball: 'No ball', freehit: 'Free hit', maiden: 'Maiden', fifty: 'Fifty', hundred: 'Hundred' }[kind] || kind;
  el.className = 'fx ' + kind;
  el.style.setProperty('--kit', o.kit || '#0f211b'); el.style.setProperty('--trim', o.trim || '#e9c46a');
  el.innerHTML = kind === 'wide' || kind === 'noball' || kind === 'freehit'
    ? '<div class="fx-tag">' + word + '</div>'
    : '<div class="fx-band"><div class="fx-shine"></div></div>' +
      (big ? '<div class="fx-num">' + big + '</div>' : '') +
      '<div class="fx-word">' + (o.how || word) + '</div>' +
      (o.sub ? '<div class="fx-sub">' + o.sub + '</div>' : '') +
      (kind === 'six' ? '<div class="fx-burst">' + Array.from({ length: 14 }, (_, i) => '<i style="--a:' + (i * 360 / 14) + 'deg"></i>').join('') + '</div>' : '');
  void el.offsetWidth; el.classList.add('go');
  clearTimeout(fxTimer);
  fxTimer = setTimeout(() => { el.className = 'fx'; el.innerHTML = ''; }, kind === 'out' || kind === 'runout' || kind === 'notout' ? 3000 : kind === 'six' ? 2500 : 2200);
}
function clearFx() { const el = $('h-fx'); el.className = 'fx'; el.innerHTML = ''; clearTimeout(fxTimer); }

// ---- the same moments the way the broadcast does them: a slim strip over the score while the pictures carry on...
let stTimer = 0;
function strip(kind, o, secs) {
  const el = $('h-wkt'); clearTimeout(stTimer);
  if (!kind) { el.classList.remove('show'); return; }
  el.className = 'wkt ' + kind; el.style.setProperty('--kit', o.kit || '#0f211b'); el.style.setProperty('--trim', o.trim || '#e9c46a'); el.style.setProperty('--ink', textOn(o.kit || '#0f211b')); el.style.setProperty('--ink2', textOn(o.trim || '#e9c46a'));
  el.innerHTML = '<b>' + o.word + '</b><span>' + (o.text || '') + '</span>' + (o.right ? '<em>' + o.right + '</em>' : '');
  void el.offsetWidth; el.classList.add('show');
  stTimer = setTimeout(() => el.classList.remove('show'), (secs || 3) * 1000);
}
// ... and a wipe across the whole screen from one part of the coverage to the next, in the colours of whoever it belongs to
let wpTimer = 0;
function wipe(o) {
  const el = $('h-wipe'); clearTimeout(wpTimer);
  el.className = 'wipe'; el.style.setProperty('--ink', textOn(o.kit || '#0f3d2c')); el.style.setProperty('--kit', o.kit || '#0f3d2c'); el.style.setProperty('--trim', o.trim || '#e9c46a');
  el.innerHTML = '<i class="w1"></i><i class="w2"></i><i class="w3"></i><div class="wp-in">' + (o.crest ? '<span class="wp-crest">' + o.crest + '</span>' : '') + '<b' + (o.word.length > 7 ? ' class="long"' : '') + '>' + o.word + '</b>' + (o.sub ? '<small>' + o.sub + '</small>' : '') + '</div>';
  void el.offsetWidth; el.classList.add('go');
  wpTimer = setTimeout(clearWipe, 1200);
}
function clearWipe() { const el = $('h-wipe'); clearTimeout(wpTimer); el.className = 'wipe'; el.innerHTML = ''; }

// ---- between overs: a card slides up from behind the score bar, and down again when it has been seen (graphics.js has what is on it).
// It hangs from the bar, so it is clear of it on any screen. c: the card; null: away with it. Nothing waits for it: how long it
// stays is the game's own business (flow.js), and it can be sent away at any moment.
let ocTimer = 0;
function overCard(c) {
  const el = $('h-over'); clearTimeout(ocTimer);
  if (!c) { if (!el.classList.contains('show')) { el.innerHTML = ''; return; } el.classList.remove('show'); ocTimer = setTimeout(() => { el.innerHTML = ''; }, 260); return; }
  el.className = 'oc oc-' + c.key; el.style.setProperty('--kit', c.kit); el.style.setProperty('--trim', c.trim); el.style.setProperty('--ink', textOn(c.kit));
  el.innerHTML = c.html; void el.offsetWidth; el.classList.add('show');
}
// the pictures between overs have the screen to themselves: no keys, field or meters over them
function between(on) { $('hud').classList.toggle('between', on); }

// ---- the running tracker: both batsmen on a strip of pitch, and how safe the run is
function runHud(sim, m) {
  const el = $('h-run');
  const running = sim.phase === 'play' && !sim.boundary && !sim.wicket && sim.touchedBat !== undefined && (sim.runActive || sim.runs > 0 || sim.bats.some((b) => b.state === 'run'));
  if (!running) { if (!el.classList.contains('hidden')) el.classList.add('hidden'); return; }
  el.classList.remove('hidden');
  const Z = F.CREASE_Z + 1.2;
  // the striker's end on the right, as it is from the bowler's end
  const pos = (z) => (50 + 50 * Math.max(-1, Math.min(1, z / Z))).toFixed(1) + '%';
  $('h-run-a').style.left = pos(sim.bats[0].z); $('h-run-b').style.left = pos(sim.bats[1].z);
  $('h-run-n').textContent = sim.runs;
  const eta = sim.fieldEta(), ends = [1, -1];
  let margin = 9;
  for (const b of sim.bats) {
    if (b.state !== 'run') continue;
    const k = ends.indexOf(b.dest), left = Math.max(0, F.CREASE_Z - b.dest * b.z);
    const tB = sim.t + Math.max(0, b.turnT || 0) + left / Math.max(b.v, 5);
    margin = Math.min(margin, eta[k] - tB);
  }
  const call = $('h-run-call');
  const st = margin > 8 ? ['Safe', 'ok'] : margin > 0.7 ? ['Safe', 'ok'] : margin > 0 ? ['Close', 'amber'] : ['Danger', 'red'];
  call.textContent = sim.bats.some((b) => b.state === 'run') ? st[0] : 'In';
  el.className = 'runhud ' + (sim.bats.some((b) => b.state === 'run') ? st[1] : 'ok');
  const ball = $('h-run-ball');
  if (sim.thrown) { ball.style.display = 'block'; ball.style.left = sim.thrown.end > 0 ? '100%' : '0%'; }
  else ball.style.display = 'none';
  el.style.setProperty('--kit', m.batTeam.shirt);
}

function callout(big, small, cls) {
  const el = $('h-call'), b = $('h-call-big');
  b.textContent = big; b.className = 'big' + (cls ? ' ' + cls : '');
  $('h-call-small').textContent = small || '';
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  document.getElementById('app').classList.add('calling'); clearTimeout(callT); callT = setTimeout(() => document.getElementById('app').classList.remove('calling'), 1900);
}
let callT = 0;
function toast(text, dur) {
  const el = $('h-toast');
  el.textContent = text; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), (dur || 2.2) * 1000);
}

// What he did right and wrong with the last ball. For a couple of seconds the batsmen's names in the bar give way to three
// boxes: which foot he went on, when he swung, and whether it was the ball for that stroke. Green, amber or red.
function timing(res) {
  const el = $('h-fb'), C = ['bad', 'fair', 'good'];
  const t = res.label === 'Perfect' ? 2 : res.label === 'Early' || res.label === 'Late' ? 1 : 0;
  const f = res.footing === undefined ? 2 : res.footing;
  const reach = res.why === 'reach', lost = res.why === 'no direction', air = res.risk || 0, q = res.type === 'defend' ? (reach ? 0 : 2) : reach || lost || air > 0.40 ? 0 : air > 0.22 ? 1 : res.s === undefined ? 1 : res.s > 0.8 ? 2 : res.s > 0.42 ? 1 : 0;
  const word = reach ? 'Out of reach' : lost ? 'No aim' : air > 0.40 ? 'Bad length' : res.type === 'defend' && q === 2 ? 'Safe' : q === 2 ? 'Good' : q === 1 ? 'Risky' : 'Poor';
  const box = (l, v, c) => '<div class="' + C[c] + '"><small>' + l + '</small><b>' + v + '</b></div>';
  const s = res.shot + (res.kind === 'edge' ? ' &middot; ' + res.edge.toLowerCase() : res.kind === 'miss' && !reach ? ' &middot; missed' : '');
  el.innerHTML = '<p>' + s + '</p>' + box('Footwork', res.foot === 'back' ? 'Back foot' : 'Front foot', f) + box('Timing', res.label, t) + box('Shot choice', word, q);
  el.classList.add('show');
  clearTimeout(timingTimer);
  timingTimer = setTimeout(clearTiming, 3000);
}
function clearTiming() { $('h-fb').classList.remove('show'); }

// the button prompts, down the right above the strip, only for what can be done right now
const K = (k) => '<kbd>' + k + '</kbd>';
const row = (k, t) => '<div class="pr">' + k + '<span>' + t + '</span></div>';
const HINTS = {
  batPre: row(K('&larr;') + K('&rarr;'), 'Guard') + row(K('S'), 'Stroke') + row(K('D'), 'Loft') + row(K('W'), 'Sweep') + row(K('A'), 'Block') + row(K('Shift') + K('Z'), 'Back / front foot') + row(K('Q'), 'Step out'),
  batPreV: row(K('&uarr;') + K('&darr;'), 'Guard') + row(K('S'), 'Stroke') + row(K('D'), 'Loft') + row(K('W'), 'Sweep') + row(K('A'), 'Block'),
  batBall: row(K('&#8592;&#8593;&#8594;'), 'Direction') + row(K('S'), 'Stroke') + row(K('D'), 'Loft') + row(K('W'), 'Sweep') + row(K('A'), 'Block') + row(K('Shift') + K('Z'), 'Back / front foot'),
  batBallF: row(K('&#8592;&#8595;&#8594;'), 'Direction') + row(K('S'), 'Stroke') + row(K('D'), 'Loft') + row(K('W'), 'Sweep') + row(K('A'), 'Block') + row(K('Shift') + K('Z'), 'Back / front foot'),
  batRun: row(K('S'), 'Run') + row(K('A'), 'Send back'),
  bowlPre: row(K('&#8592;&#8593;&#8594;'), 'Target') + row(K('Shift'), 'Effort ball') + row(K('S'), 'Run in'),
  bowlRun: row(K('S'), 'Release in the green') + row(K('Shift'), 'Effort ball'),
  fieldRun: row(K('&#8592;&#8593;&#8594;'), 'Run fielder') + row(K('S'), 'Throw: keeper') + row(K('A'), 'Throw: bowler'),
  watch: '',
  versus1: row(K('&larr;&uarr;&rarr;') + K('S') + K('D') + K('W') + K('A'), 'P1 bats') + row(K('IJKL') + K('N') + K('1') + K('5'), 'P2 bowls: aim, run in, delivery'),
  versus2: row(K('IJKL') + K('N') + K('U') + K('O') + K('B'), 'P2 bats') + row(K('&larr;&uarr;&rarr;') + K('S') + K('1') + K('5'), 'P1 bowls: aim, run in, delivery'),
};
let hintNow = '';
function hint(kind) {
  if (kind === hintNow) return;
  hintNow = kind;
  const el = $('h-hint');
  if (!kind || !HINTS[kind]) { el.classList.add('hidden'); return; }
  el.innerHTML = HINTS[kind] + '<div class="pr sub">' + K('P') + '<span>Menu</span>' + K('C') + '<span>Camera</span></div>'; el.classList.remove('hidden');
}

let camNow = '';
function camera(name) { if (name !== camNow) { camNow = name; $('h-cam-name').textContent = name; } }
let talkNow = '';
function talk(name) { if (name !== talkNow) { talkNow = name; $('h-talk-name').textContent = name; } }

// Delivery picker for the player's bowler.
// Bowling: the delivery wheel and the length list, bottom right above the bar.
const LENGTHS = { pace: [['Yorker', 1.2], ['Full', 3.3], ['Good', 6.2], ['Short', 10.2]], spin: [['Yorker', 1.0], ['Full', 3.0], ['Good', 4.6], ['Short', 7.0]] };
let lenSet = LENGTHS.pace, onLen = null;
function deliveries(vars, idx, fieldName, fieldLocked, onPick, onField, around, onAround, onEdit, spin, onLength, onEffort) {
  const el = $('h-dlv');
  el.classList.remove('hidden');
  lenSet = spin ? LENGTHS.spin : LENGTHS.pace; onLen = onLength;
  const N = vars.length, R = 62, r0 = 22, C = 70;
  let svg = '<svg viewBox="0 0 140 140" class="wheel">';
  vars.forEach((v, i) => {
    const a0 = -Math.PI / 2 - Math.PI / N + i * 2 * Math.PI / N, a1 = a0 + 2 * Math.PI / N;
    const p = (a, r) => (C + r * Math.cos(a)).toFixed(1) + ',' + (C + r * Math.sin(a)).toFixed(1);
    const am = (a0 + a1) / 2, lx = C + 43 * Math.cos(am), ly = C + 43 * Math.sin(am);
    const words = v.name.toUpperCase().split(' ');
    svg += '<g class="seg' + (i === idx ? ' on' : '') + '" data-i="' + i + '"><path d="M' + p(a0, r0) + 'L' + p(a0, R) + 'A' + R + ',' + R + ' 0 0 1 ' + p(a1, R) + 'L' + p(a1, r0) + 'A' + r0 + ',' + r0 + ' 0 0 0 ' + p(a0, r0) + 'Z"/>' +
      '<text x="' + lx.toFixed(1) + '" y="' + (ly - (words.length - 1) * 4.5).toFixed(1) + '">' + words.map((w, k) => '<tspan x="' + lx.toFixed(1) + '" dy="' + (k ? 9 : 0) + '">' + w + '</tspan>').join('') + '</text>' +
      '<text class="k" x="' + (C + 28 * Math.cos(am)).toFixed(1) + '" y="' + (C + 28 * Math.sin(am) + 3).toFixed(1) + '">' + (i + 1) + '</text></g>';
  });
  svg += '<circle cx="70" cy="70" r="' + (r0 - 3) + '" class="hub"/><text x="70" y="74" class="hubt">' + (around ? 'RTW' : 'OTW') + '</text></svg>';
  el.innerHTML = '<div class="dw"><div class="dh">Delivery</div>' + svg + '<div class="dsub" id="h-dhint">' + (vars[idx] ? vars[idx].hint : '') + '</div></div>' +
    '<div class="dl"><div class="dh">Length</div>' + lenSet.map((L, i) => '<button data-l="' + i + '"><i>' + ['&uarr;', '', '', '&darr;'][i] + '</i>' + L[0] + '</button>').join('') +
    '<div class="dline" id="h-aim-line"></div><span class="hidden" id="h-aim-len"></span>' +
    '<div class="dx"><button data-f="1"' + (fieldLocked ? ' disabled' : '') + '><i>F</i>' + fieldName + '</button><button data-e="1"><i>E</i>Set field</button><button data-w="1"><i>W</i>' + (around ? 'Around' : 'Over') + '</button><button data-x="1" id="h-eff"><i>&#8679;</i>Effort ball</button></div></div>';
  aimNow = ''; stamNow = '-';
  el.onclick = (e) => {
    const g = e.target.closest('[data-i]'), b = e.target.closest('button');
    if (g) { onPick(+g.dataset.i); return; }
    if (!b) return;
    b.blur();
    if (b.dataset.f) onField(); else if (b.dataset.e) onEdit(); else if (b.dataset.w) onAround(); else if (b.dataset.x) onEffort(); else if (b.dataset.l && onLen) onLen(F.STUMP_Z - lenSet[+b.dataset.l][1]);
  };
}
function hideDeliveries() { $('h-dlv').classList.add('hidden'); }
// Name the spot the bowler is aiming at. x: +off side, z: along the pitch.
let aimNow = '';
// worn: how much more a spinner will get off that patch of the pitch (0: nothing)
function aim(x, z, worn) {
  const L = F.STUMP_Z - z;
  const line = x > 0.75 ? 'Wide of off' : x > 0.14 ? 'Outside off' : x >= -0.12 ? 'At the stumps' : x >= -0.4 ? 'Down leg' : 'Wide down leg';
  let k = 0, best = 99;
  lenSet.forEach((d, i) => { if (Math.abs(d[1] - L) < best) { best = Math.abs(d[1] - L); k = i; } });
  const now = k + line + (worn || 0); if (now === aimNow) return;
  aimNow = now;
  const el = $('h-dlv');
  if (!el) return;
  el.querySelectorAll('[data-l]').forEach((b, i) => b.classList.toggle('on', i === k));
  const ln = $('h-aim-line'); if (ln) { ln.textContent = worn ? 'Worn patch: ' + Math.round(worn * 100) + '% more turn' : line; ln.classList.toggle('worn', !!worn); }
}

const M0 = 0.45, M1 = 1.07;
function meter(u, m) {
  const el = $('h-meter');
  el.classList.remove('hidden'); $('h-meterlab').classList.remove('hidden');
  const pos = (x) => Math.max(0, Math.min(1, (x - M0) / (M1 - M0))) * 100;
  $('h-m-ok').style.left = pos(m.lo) + '%'; $('h-m-ok').style.width = (pos(1.0) - pos(m.lo)) + '%'; el.classList.toggle('eff', !!m.effort);
  $('h-m-no').style.width = (100 - pos(1.0)) + '%';
  $('h-m-needle').style.left = pos(u) + '%';
  $('h-m-fill').style.width = pos(u) + '%';
  const lock = $('h-m-lock');
  lock.classList.toggle('hidden', !m.locked || m.auto);
  if (m.locked) lock.style.left = pos(m.at) + '%';
  if (!relOn) { const l = $('h-meterlab'); l.textContent = m.effort ? 'Effort ball' : 'Release'; l.className = 'meterlab' + (m.effort ? ' eff' : ''); }
}
// What the bowler has left this over, with a mark at every effort ball; and what the one being asked for will take out of it.
// o: { left: 0..1, on: it is being asked for, can, cost, gives: '+7 km/h', touch }; or nothing, to put it away
let stamNow = '';
function stamina(o) {
  const key = o ? [o.left, o.on, o.can, o.gives, o.touch, o.pre].join() : ''; if (key === stamNow) return; stamNow = key;
  const el = $('h-stam'), tb = $('t-a'), row = $('h-eff'), ln = document.querySelector('#h-bowl .ln.tank');
  el.classList.toggle('hidden', !o); if (!o) { tb.classList.remove('eff', 'on', 'spent'); return; }
  const left = Math.round(o.left * 100), cost = Math.round(o.cost * 100), after = o.on ? left - cost : left;
  $('h-stam-f').style.width = after + '%'; $('h-stam-c').style.left = after + '%'; $('h-stam-c').style.width = (o.on ? cost : 0) + '%'; el.setAttribute('aria-valuenow', left);
  el.classList.toggle('on', !!o.on); el.classList.toggle('spent', !o.can && !o.on); el.classList.toggle('pre', !!o.pre);
  $('h-stam-t').innerHTML = o.on ? o.gives : !o.can ? 'Spent until the next over' : o.touch ? '' : K('Shift') + ' effort ball';
  if (ln) { ln.firstChild.style.width = after + '%'; ln.classList.toggle('low', after < cost); }
  tb.classList.add('eff'); tb.classList.toggle('on', !!o.on); tb.classList.toggle('spent', !o.can && !o.on); tb.style.setProperty('--left', left + '%');
  if (row) { row.classList.toggle('on', !!o.on); row.disabled = !o.can && !o.on; }
}
// how he let it go, said on the meter itself
let relOn = 0;
function released(text, cls) {
  const l = $('h-meterlab'); l.textContent = text; l.className = 'meterlab ' + cls; clearTimeout(relOn);
  relOn = setTimeout(() => { relOn = 0; hideMeter(); }, 1100);
}
function hideMeter() { if (relOn) return; $('h-meter').classList.add('hidden'); $('h-meterlab').classList.add('hidden'); }

// Field placings seen from above, turned the same way as the camera.
// A word beside the thing it is about, with a line to it. o: { key, title, text (html), now: it is time to press, side: which side of the
// thing it goes ('l', 'r', 't', and underneath if there is no room to either side; 'c' for the middle of the screen, about nothing in particular), el: the id of what it is about, or
// xy: a place on the screen, 0 to 1 }. Null puts it away.
let tipNow = '', tipAt = '', tipBox = [0, 0];
function tip(o) {
  const el = $('h-tip'), ln = $('h-tip-l'); let a = null;
  if (o && o.xy) { const A = $('app'), x = o.xy.x * A.clientWidth, y = o.xy.y * A.clientHeight; a = { l: x - 26, r: x + 26, t: y - 14, b: y + 14 }; }
  else if (o && o.el) { const e = $(o.el), r = e && e.getBoundingClientRect(); if (r && r.width && r.height) a = { l: r.left, r: r.right, t: r.top, b: r.bottom }; }
  if (!o || !a && o.side !== 'c') { if (tipNow) { tipNow = tipAt = ''; el.classList.add('hidden'); ln.classList.add('hidden'); } return; }
  const says = o.key + '|' + o.title + '|' + (o.text || '') + '|' + !!o.now;
  if (says !== tipNow) {
    const same = tipNow.split('|')[0] === o.key; tipNow = says; tipAt = '';
    el.innerHTML = '<b>' + o.title + '</b>' + (o.text ? '<span>' + o.text + '</span>' : ''); el.className = 'tip' + (o.now ? ' now' : '') + (same ? '' : ' in'); if (!same) { void el.offsetWidth; el.classList.remove('in'); }
    tipBox = [el.offsetWidth, el.offsetHeight];
  }
  const A = $('app'), W = A.clientWidth, H = A.clientHeight, [w, h] = tipBox, gap = W < 700 ? 22 : 34, fit = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  let x, y; if (!a) { x = W / 2 - w / 2; y = H * 0.27; }
  else { const mx = (a.l + a.r) / 2, my = (a.t + a.b) / 2; let s = o.side; if (s === 'r' && a.r + gap + w > W - 12) s = a.l - gap - w < 12 ? 'b' : 'l'; x = s === 'r' ? a.r + gap : s === 'l' ? a.l - gap - w : mx - w / 2; y = s === 't' ? a.t - gap * 0.8 - h : s === 'b' ? a.b + gap * 1.6 : my - h / 2; }
  x = Math.round(fit(x, 12, W - w - 12)); y = Math.round(fit(y, 58, H - h - 58));
  const at = x + ',' + y + (a ? ',' + Math.round(a.l) + ',' + Math.round(a.t) : ''); if (at === tipAt) return; tipAt = at;
  el.style.transform = 'translate(' + x + 'px,' + y + 'px)'; ln.classList.toggle('hidden', !a); if (!a) return;
  const bx = x + w / 2, by = y + h / 2, px = fit(bx, a.l, a.r), py = fit(by, a.t, a.b), qx = fit(px, x, x + w), qy = fit(py, y, y + h), L = ln.firstElementChild, C = ln.lastElementChild;
  L.setAttribute('x1', qx); L.setAttribute('y1', qy); L.setAttribute('x2', px); L.setAttribute('y2', py); C.setAttribute('cx', px); C.setAttribute('cy', py);
}

function radar(sim, turned, fieldColor, batColor, aimAt) {
  const cv = $('h-radar'), g = cv.getContext('2d'), W = cv.width, H = cv.height;
  const k = Math.min((W / 2 - 8) / F.BOUND_A, (H / 2 - 8) / F.BOUND_B), cx = W / 2, cy = H / 2, o = turned ? -1 : 1, mx = o * (sim.mir || 1);
  g.clearRect(0, 0, W, H);
  g.beginPath(); g.ellipse(cx, cy, F.BOUND_A * k + 6, F.BOUND_B * k + 6, 0, 0, 7); g.fillStyle = 'rgba(15,33,27,.9)'; g.fill();
  g.beginPath(); g.ellipse(cx, cy, F.BOUND_A * k, F.BOUND_B * k, 0, 0, 7); g.fillStyle = '#2c7a41'; g.fill();
  g.lineWidth = 2; g.strokeStyle = 'rgba(243,239,226,.85)'; g.stroke();
  // 30-yard circle
  const r30 = 27.43 * k, pz = F.STUMP_Z * k;
  g.beginPath(); g.arc(cx, cy - pz, r30, Math.PI, 0); g.lineTo(cx + r30, cy + pz); g.arc(cx, cy + pz, r30, 0, Math.PI); g.closePath();
  g.setLineDash([5, 5]); g.lineWidth = 1.5; g.strokeStyle = 'rgba(243,239,226,.45)'; g.stroke(); g.setLineDash([]);
  g.fillStyle = '#dcc68c'; g.fillRect(cx - 1.9 * k, cy - 10.5 * k, 3.8 * k, 21 * k);
  if (aimAt !== undefined && aimAt !== null && sim.bats[0]) {
    // the slice of the field the stick is pointing at
    const b0 = sim.striker || sim.bats[0], a = Math.atan2(-o * Math.cos(aimAt), mx * Math.sin(aimAt)), x0 = cx + mx * b0.x * k, y0 = cy + o * b0.z * k, gr = g.createRadialGradient(x0, y0, 4, x0, y0, W * 0.62);
    gr.addColorStop(0, 'rgba(255,226,122,.75)'); gr.addColorStop(1, 'rgba(255,226,122,.18)');
    g.save(); g.beginPath(); g.ellipse(cx, cy, F.BOUND_A * k, F.BOUND_B * k, 0, 0, 7); g.clip(); g.beginPath(); g.moveTo(x0, y0); g.arc(x0, y0, W, a - 0.34, a + 0.34); g.closePath(); g.fillStyle = gr; g.fill(); g.restore();
  }
  const dot = (x, z, r, fill, ring) => { g.beginPath(); g.arc(cx + mx * x * k, cy + o * z * k, r, 0, 7); g.fillStyle = fill; g.fill(); g.lineWidth = 2; g.strokeStyle = ring; g.stroke(); };
  for (const f of sim.fielders) dot(f.x, f.z, 5, fieldColor, '#f3efe2');
  for (const b of sim.bats) dot(b.x, b.z, 4, batColor, '#0f211b');
  const b = sim.ball;
  if (sim.phase === 'flight' || sim.phase === 'play') dot(b.x, b.z, 4, sim.red ? '#ff3b2f' : '#ffffff', sim.red ? '#ffffff' : '#0f211b');
}

// ---- panels
function panel(html) {
  $('panel-in').innerHTML = html;
  $('panel').classList.remove('hidden'); $('hud').classList.add('under');
  const b = $('panel-in').querySelector('[data-auto]') || $('panel-in').querySelector('button');
  if (b) setTimeout(() => { try { b.focus({ preventScroll: true }); } catch (e) { /* not focusable */ } }, 30);
}
function closePanel() { $('panel').classList.add('hidden'); $('panel-in').innerHTML = ''; $('hud').classList.remove('under'); }
function panelOpen() { return !$('panel').classList.contains('hidden'); }

function scorecard(m, i) {
  const inn = m.innings[i], team = m.teams[inn.side];
  const ex = inn.extras, exT = ex.wd + ex.nb + ex.b + ex.lb;
  void team;
  let h = '<table class="card2"><caption>' + m.inningsName(i) + ' ' + inn.runs + '-' + inn.wkts + (inn.declared ? ' dec' : '') + ' (' + m.oversText(inn.balls) + ' ov)</caption>' +
    '<tr><th>Batting</th><th>R</th><th>B</th><th>4s</th><th>6s</th></tr>';
  for (const b of inn.bat) {
    if (!b.came) continue;
    h += '<tr><td>' + b.name + '<span class="how">' + m.dismissalText(b) + '</span></td><td><b>' + b.runs + '</b></td><td>' + b.balls + '</td><td>' + b.fours + '</td><td>' + b.sixes + '</td></tr>';
  }
  h += '<tr class="tot"><td>Extras ' + exT + '</td><td colspan="4">wd ' + ex.wd + ', nb ' + ex.nb + ', b ' + ex.b + ', lb ' + ex.lb + '</td></tr></table>';
  h += '<table class="card2"><tr><th>Bowling</th><th>O</th><th>R</th><th>W</th></tr>';
  for (const id in inn.bowl) { const b = inn.bowl[id]; h += '<tr><td>' + b.name + '</td><td>' + m.oversText(b.balls) + '</td><td>' + b.runs + '</td><td><b>' + b.wkts + '</b></td></tr>'; }
  return h + '</table>';
}

const HELP =
  '<dl class="keys">' +
  '<h3>Batting</h3>' +
  '<dt>' + K('&larr;') + ' ' + K('&rarr;') + '</dt><dd>Before the ball is bowled: move across your crease.</dd>' +
  '<dt>Arrow keys</dt><dd>As the ball arrives: where to hit, the way it looks on the screen. From the broadcast camera down is straight back past the bowler, left and right are square of the wicket and up is behind it. From behind the batsman, up is straight. With no arrow he plays a straight bat down the line of the stumps: anything well wide, or up at his body, is a nick or a miss.</dd>' +
  '<dt>' + K('S') + ' or ' + K('Space') + '</dt><dd>Play a stroke along the ground. Press about when the ball pitches.</dd>' +
  '<dt>' + K('D') + '</dt><dd>Lofted shot. Clears the rope when you time it; a mistimed one is a catch. Get settled first, and wait for one that is full or short: a good length goes up off the top edge.</dd>' +
  '<dt>' + K('A') + '</dt><dd>Block. With an arrow held, a soft push into a gap for a single.</dd>' +
  '<dt>The ring</dt><dd>Shows where the ball will pitch, and how long it is: red is a yorker, orange full, yellow a good length, blue short.</dd>' +
  '<dt>Short ball</dt><dd>Hold towards the leg side and press ' + K('S') + ' to pull or hook it, ' + K('D') + ' to take it on over the rope. Towards the off side cuts it.</dd>' +
  '<dt>Which foot</dt><dd>He goes forward to a full ball and back to a short one by himself. Hold ' + K('Shift') + ' to make him play back or ' + K('Z') + ' to make him come forward (triggers on a gamepad, the Foot button on a phone).</dd>' +
  '<dt>' + K('W') + ' and ' + K('Q') + '</dt><dd>Sweep, with an arrow for which kind; come down the pitch.</dd>' +
  '<dt>The three boxes</dt><dd>After every stroke the score bar marks your footwork, timing and choice of shot: green is right, amber risky, red wrong.</dd>' +
  '<dt>After the hit</dt><dd>' + K('S') + ' run, ' + K('A') + ' send the batsmen back.</dd>' +
  '<h3>Bowling</h3>' +
  '<dt>Arrow keys</dt><dd>Move the target on the pitch: line and length.</dd>' +
  '<dt>' + K('1') + '&ndash;' + K('5') + '</dt><dd>Choose the delivery: swing, seam, cutters, spin variations.</dd>' +
  '<dt>' + K('F') + '</dt><dd>Change the field once the powerplay is over.</dd>' +
  '<dt>' + K('Shift') + '</dt><dd>Effort ball: hold it as you run in and until you let go (on a phone, tap Effort). A quick bowler finds 7 km/h, a spinner 18% more spin, but the green is a quarter narrower. It takes a third of his stamina, so there are two in an over.</dd>' +
  '<dt>Worn patches</dt><dd>Where the ball has landed three times or more the pitch breaks up. A spinner who finds that patch again gets 15 to 25% more turn, and a bounce nobody can trust. The target goes amber over one.</dd>' +
  '<dt>' + K('S') + ' then ' + K('S') + '</dt><dd>Start the run-up, then release with the needle in the green. Past the line is a no-ball.</dd>' +
  '<h3>Matches</h3>' +
  '<dt>Quick play</dt><dd>Pick two sides and the overs, and choose to bat or bowl.</dd>' +
  '<dt>Play a match</dt><dd>T20I, ODI or a Test of the length you choose, with a toss. In a Test you can declare from the pause menu, and a match that runs out of time is a draw.</dd>' +
  '<dt>Ratings</dt><dd>Each side is rated for batting, bowling and fielding, and plays like it.</dd>' +
  '<dt>' + K('X') + '</dt><dd>Simulate: let the computer play this over, up to the next wicket, five overs or the rest of the innings.</dd>' +
  '<dt>' + K('R') + '</dt><dd>Review an LBW decision that has gone against you, while you have reviews left. Ball tracking settles it.</dd>' +
  '<dt>Replays</dt><dd>Wickets and sixes are shown again in slow motion. Any key skips a replay, and ' + K('S') + ' skips the celebrations; Settings turns them off.</dd>' +
  '<h3>Any time</h3>' +
  '<dt>' + K('C') + '</dt><dd>Change the camera angle: five when you bat (front on, side on and more), four when you bowl. The arrows always work the way they look on screen.</dd>' +
  '<dt>' + K('V') + '</dt><dd>Commentary: spoken with captions, captions only, or off. There are two in the box, one calling the play and one with the asides. If you would rather have your browser&rsquo;s own voice, change it from the pause menu.</dd>' +
  '<dt>' + K('P') + ' ' + K('M') + ' ' + K('G') + '</dt><dd>Pause, sound on or off, frame rate shown or hidden.</dd>' +
  '</dl>' +
  '<p class="credit">Player bodies, clothes and hair are built from the open MakeHuman data (CC0). Some of the batsmen’s movement was made from data obtained from mocap.cs.cmu.edu; that database was created with funding from NSF EIA-0196217. Names are invented.</p>';

export const Hud = { overCard, between, tip, stamina, show, update, fx, clearFx, strip, wipe, clearWipe, runHud, callout, toast, timing, clearTiming, released, hint, camera, talk, deliveries, hideDeliveries, aim, radar, meter, hideMeter, panel, closePanel, panelOpen, scorecard, HELP, textOn };
