// Broadcast graphics: wagon wheel, pitch map, run worm, partnership, and the lower-third cards.
// Everything is drawn as SVG from the ball-by-ball record each innings keeps (inn.log).
import * as BATS from '../core/batsmen.js';
import * as BWL from '../core/bowlers.js';
import { F } from '../core/util.js';

const $ = (id) => document.getElementById(id);
const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
// log rows: [batsman index, bowler id, runs off the bat, boundary, out, pitched x, z, went x, z]
const L = { BAT: 0, BOWL: 1, RUNS: 2, BND: 3, OUT: 4, PX: 5, PZ: 6, HX: 7, HZ: 8 };
const handOf = (team, i) => (team.players[i] && team.players[i].hand < 0 ? -1 : 1);
const COL = { 1: '#f3efe2', 2: '#9fd3ff', 3: '#9fd3ff', 4: '#e9c46a', 6: '#ff6a5c' };

// Seen from behind the bowler: the striker at the top, the off side of a right-hander on the left (a left-hander's, hand -1, on the right).
function wagon(inn, batIdx, size, hand) {
  const S = size || 240, k = (S / 2 - 8) / F.BOUND_B, cx = S / 2, cy = S / 2;
  const X = (x) => cx - x * k, Y = (z) => cy - z * k;
  let svg = '<svg viewBox="0 0 ' + S + ' ' + S + '" class="gx-wagon"><ellipse cx="' + cx + '" cy="' + cy + '" rx="' + (F.BOUND_A * k) + '" ry="' + (F.BOUND_B * k) + '" fill="#2c7a41" stroke="#f3efe2" stroke-width="1.5"/>' +
    '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + (27.4 * k) + '" ry="' + (30 * k) + '" fill="none" stroke="rgba(243,239,226,.35)" stroke-dasharray="3 3"/>' +
    '<rect x="' + (cx - 1.6 * k) + '" y="' + Y(10.1) + '" width="' + (3.2 * k) + '" height="' + (20.2 * k) + '" fill="#dcc68c"/>';
  const bx = X(0), by = Y(9);
  let runs = 0, balls = 0, n4 = 0, n6 = 0;
  for (const r of inn.log || []) {
    if (r[L.BAT] !== batIdx) continue;
    balls++; runs += r[L.RUNS];
    if (r[L.BND] === 4 && r[L.RUNS]) n4++; if (r[L.BND] === 6) n6++;
    if (!r[L.RUNS] || r[L.HX] === null) continue;
    const c = COL[r[L.BND] || Math.min(3, r[L.RUNS])] || '#f3efe2';
    svg += '<line x1="' + bx + '" y1="' + by + '" x2="' + X(r[L.HX]).toFixed(1) + '" y2="' + Y(r[L.HZ]).toFixed(1) + '" stroke="' + c + '" stroke-width="' + (r[L.BND] ? 1.8 : 1.2) + '" stroke-linecap="round" opacity=".92"/>';
  }
  svg += '<text x="8" y="' + (S - 8) + '" class="gx-side">' + (hand < 0 ? 'LEG' : 'OFF') + '</text><text x="' + (S - 8) + '" y="' + (S - 8) + '" class="gx-side" text-anchor="end">' + (hand < 0 ? 'OFF' : 'LEG') + '</text></svg>';
  return { svg, runs, balls, n4, n6 };
}

// Where one bowler has been pitching it: the batsman's stumps at the top.
function pitchMap(innList, bowlerId, w) {
  const W = w || 150, H = W * 1.9, k = W / 3.6, cx = W / 2;
  const X = (x) => cx - x * k, Y = (z) => (F.STUMP_Z + 0.9 - z) * (H / 15);          // the last fifteen metres of the pitch
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="gx-pitch"><rect x="' + (cx - 1.52 * k) + '" y="0" width="' + (3.04 * k) + '" height="' + H + '" fill="#cdb67c"/>';
  const bands = [['Full', 0.6, 4.2], ['Good', 4.2, 7.6], ['Short', 7.6, 15]];
  for (const [nm, a, b] of bands) {
    const y0 = Y(F.STUMP_Z - a), y1 = Y(F.STUMP_Z - b);
    svg += '<line x1="' + (cx - 1.52 * k) + '" x2="' + (cx + 1.52 * k) + '" y1="' + y1 + '" y2="' + y1 + '" stroke="rgba(15,33,27,.3)"/><text x="' + (cx + 1.52 * k + 3) + '" y="' + ((y0 + y1) / 2 + 3) + '" class="gx-band">' + nm + '</text>';
  }
  svg += '<line x1="' + (cx - 1.32 * k) + '" x2="' + (cx + 1.32 * k) + '" y1="' + Y(F.CREASE_Z) + '" y2="' + Y(F.CREASE_Z) + '" stroke="#fff" stroke-width="1.5"/>';
  for (const s of [-1, 0, 1]) svg += '<rect x="' + (X(s * 0.1143) - 1.5) + '" y="' + (Y(F.STUMP_Z) - 2) + '" width="3" height="5" fill="#fff"/>';
  let balls = 0, runs = 0, wk = 0;
  for (const inn of innList) for (const r of inn.log || []) {
    if (r[L.BOWL] !== bowlerId) continue;
    balls++; runs += r[L.RUNS]; wk += r[L.OUT];
    if (r[L.PX] === null || r[L.PZ] < F.STUMP_Z - 14) continue;
    const c = r[L.OUT] ? '#ff3b2e' : r[L.BND] ? '#2f6bd9' : r[L.RUNS] ? '#f3efe2' : '#1b2a24';
    svg += '<circle cx="' + X(r[L.PX]).toFixed(1) + '" cy="' + Y(r[L.PZ]).toFixed(1) + '" r="' + (r[L.OUT] ? 4 : 3) + '" fill="' + c + '" stroke="rgba(0,0,0,.35)"/>';
  }
  return { svg: svg + '</svg>', balls, runs, wk };
}

// Runs over by over for every innings so far.
function worm(m, w, h) {
  const W = w || 420, H = h || 200, pad = 26;
  const inns = m.innings.filter((i) => i.overs.length || i.balls);
  const maxO = Math.max(m.overs || 0, ...inns.map((i) => i.overs.length + 1), 5);
  let maxR = 20;
  const series = inns.map((i) => { let c = 0; const pts = [[0, 0]]; i.overs.forEach((o, k) => { c += o.runs; pts.push([k + 1, c, o.chips.filter((x) => x.t === 'W').length]); }); if (i.over.length) pts.push([i.overs.length + i.over.length / 6, i.runs, 0]); maxR = Math.max(maxR, c, i.runs); return { pts, side: i.side }; });
  maxR = Math.ceil(maxR / 20) * 20;
  const X = (o) => pad + (W - pad - 8) * o / maxO, Y = (r) => H - 18 - (H - 30) * r / maxR;
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="gx-worm">';
  for (let r = 0; r <= maxR; r += maxR / 4) svg += '<line x1="' + pad + '" x2="' + (W - 8) + '" y1="' + Y(r) + '" y2="' + Y(r) + '" stroke="rgba(243,239,226,.12)"/><text x="' + (pad - 4) + '" y="' + (Y(r) + 3) + '" class="gx-ax" text-anchor="end">' + Math.round(r) + '</text>';
  const step = maxO > 30 ? 10 : 5;
  for (let o = 0; o <= maxO; o += step) svg += '<text x="' + X(o) + '" y="' + (H - 4) + '" class="gx-ax" text-anchor="middle">' + o + '</text>';
  series.forEach((s, i) => {
    const col = m.teams[s.side].shirt === '#1b1d22' ? '#b9c2cc' : m.teams[s.side].trim;
    const c = i % 2 ? col : (m.teams[s.side].shirt === '#1b1d22' ? '#d9dee3' : m.teams[s.side].trim);
    svg += '<polyline fill="none" stroke="' + (i >= 2 ? c : i ? '#e9c46a' : '#7fd18c') + '" stroke-width="2.2" ' + (i >= 2 ? 'stroke-dasharray="5 3" ' : '') + 'points="' + s.pts.map((p) => X(p[0]).toFixed(1) + ',' + Y(p[1]).toFixed(1)).join(' ') + '"/>';
    for (const p of s.pts) if (p[2]) svg += '<circle cx="' + X(p[0]) + '" cy="' + Y(p[1]) + '" r="3.5" fill="#ff6a5c" stroke="#0f211b"/>';
  });
  svg += '</svg>';
  const key = series.map((s, i) => '<span><i style="background:' + (i ? '#e9c46a' : '#7fd18c') + '"></i>' + esc(m.inningsName ? m.inningsName(i) : m.teams[s.side].name) + '</span>').join('');
  return svg + '<div class="gx-key">' + key + '</div>';
}

// The stand now: how many, off how many, and who made them. (A match picked up part of the way through counts from there.)
function stand(m) {
  const inn = m.inn, last = inn.fow.length ? inn.fow[inn.fow.length - 1] : inn.from || { runs: 0, balls: 0 }, log = inn.log || [];
  let from = 0, w = 0;
  if (inn.fow.length) for (let i = 0; i < log.length; i++) if (log[i][L.OUT] && ++w === inn.fow.length) from = i + 1;
  const chips = [].concat(...inn.overs.map((o) => o.chips), inn.over), wide = (i) => chips.length === log.length && /wd$/.test(chips[i].t);          // (a chip a ball, in the same order)
  const one = (i) => { const o = { name: inn.bat[i].name, runs: 0, balls: 0 }; for (let k = from; k < log.length; k++) if (log[k][L.BAT] === i) { o.runs += log[k][L.RUNS]; if (!wide(k)) o.balls++; } return o; };
  const a = one(inn.striker), b = one(inn.nonStriker), runs = inn.runs - last.runs;
  return { runs, balls: inn.balls - last.balls, a, b, extras: Math.max(0, runs - a.runs - b.runs), wkt: inn.wkts + 1, whole: inn.wkts === inn.fow.length };
}
function partnership(m) {
  const S = stand(m), pa = S.a.runs + S.b.runs ? Math.round(100 * S.a.runs / (S.a.runs + S.b.runs)) : 50;
  return '<div class="gx-part"><div class="gx-pt"><b>' + S.runs + '</b> off ' + S.balls + ' balls<small>' + ordinal(S.wkt) + ' wicket partnership</small></div>' +
    '<div class="gx-bar"><i style="width:' + pa + '%"></i></div><div class="gx-pn"><span>' + esc(S.a.name) + ' <b>' + S.a.runs + '</b></span><span>' + esc(S.b.name) + ' <b>' + S.b.runs + '</b></span></div></div>';
}
const ordinal = (n) => n + (n % 10 === 1 && n !== 11 ? 'st' : n % 10 === 2 && n !== 12 ? 'nd' : n % 10 === 3 && n !== 13 ? 'rd' : 'th');

// ---- lower thirds: a card that slides up for a few seconds without stopping play
let ltTimer = 0;
function lowerThird(html, secs) {
  const el = $('h-lt');
  if (!el) return;
  el.innerHTML = html; el.classList.add('show');
  clearTimeout(ltTimer);
  ltTimer = setTimeout(() => el.classList.remove('show'), (secs || 4) * 1000);
}
function hideLowerThird() { const el = $('h-lt'); if (el) el.classList.remove('show'); clearTimeout(ltTimer); }
function playerCard(team, p, extra) {
  const hand = p.hand < 0 ? 'Left-hand bat' : 'Right-hand bat';
  return '<div class="lt-card" style="--kit:' + team.shirt + ';--trim:' + team.trim + '"><div class="lt-t">' + esc(team.name) + '</div><div class="lt-n">' + esc(p.name) + '</div>' +
    '<div class="lt-s">' + esc(p.role) + ' &middot; ' + hand + (p.style ? ' &middot; ' + esc(p.style) : '') + (BATS ? ' &middot; ' + esc(BATS.of(p).name) : '') + (extra ? ' &middot; ' + extra : '') + '</div></div>';
}
// his innings, as he walks off
function outCard(team, b, how) {
  return '<div class="lt-card" style="--kit:' + team.shirt + ';--trim:' + team.trim + '"><div class="lt-t">' + esc(how) + '</div><div class="lt-n">' + esc(b.name) + ' ' + b.runs + ' <small>(' + b.balls + ')</small></div>' +
    '<div class="lt-s">' + b.fours + (b.fours === 1 ? ' four' : ' fours') + ' &middot; ' + b.sixes + (b.sixes === 1 ? ' six' : ' sixes') + ' &middot; strike rate ' + (b.balls ? Math.round(100 * b.runs / b.balls) : 0) + '</div></div>';
}
function bowlerCard(team, p, fig) {
  return '<div class="lt-card" style="--kit:' + team.shirt + ';--trim:' + team.trim + '"><div class="lt-t">' + esc(team.name) + ' &middot; into the attack</div><div class="lt-n">' + esc(p.name) + '</div>' +
    '<div class="lt-s">' + esc(p.bowl.label) + (BWL ? ' &middot; ' + esc(BWL.of(p.bowl).name.replace(/^\w/, (c) => c.toLowerCase())) : '') + ' &middot; around ' + Math.round(p.bowl.pace * 3.6) + ' km/h' + (fig && fig.balls ? ' &middot; ' + Math.floor(fig.balls / 6) + (fig.balls % 6 ? '.' + fig.balls % 6 : '') + '-' + fig.runs + '-' + fig.wkts : '') + '</div></div>';
}
function milestoneCard(team, inn, idx, n) {
  const b = inn.bat[idx], wg = wagon(inn, idx, 120, handOf(team, idx));
  return '<div class="lt-card lt-ms" style="--kit:' + team.shirt + ';--trim:' + team.trim + '">' + wg.svg + '<div><div class="lt-t">' + (n >= 100 ? 'Hundred' : 'Fifty') + '</div><div class="lt-n">' + esc(b.name) + ' ' + b.runs + '</div>' +
    '<div class="lt-s">' + b.balls + ' balls &middot; ' + b.fours + ' fours &middot; ' + b.sixes + ' sixes &middot; strike rate ' + (b.balls ? (100 * b.runs / b.balls).toFixed(0) : 0) + '</div></div></div>';
}
function equationCard(m) {
  const ch = m.chase();
  if (!ch) return '';
  return '<div class="lt-card lt-eq" style="--kit:' + m.batTeam.shirt + ';--trim:' + m.batTeam.trim + '"><div class="lt-t">' + esc(m.batTeam.name) + ' need</div><div class="lt-n">' + ch.need + ' <small>from</small> ' + ch.left + ' <small>balls</small></div>' +
    '<div class="lt-s">Required rate ' + ch.rrr.toFixed(2) + ' &middot; current rate ' + (m.inn.balls ? (6 * m.inn.runs / m.inn.balls).toFixed(2) : '0.00') + ' &middot; ' + (10 - m.inn.wkts) + ' wickets in hand</div></div>';
}

// ---- between overs: one card, over pictures of the crowd. Three of them take turns: where the last over landed, the stand, and
// where the man on strike has been scoring. One that has nothing to show yet gives way to the next.
// On the map and in the list beside it: grey for nothing, green for runs, gold for the rope, red for a wicket.
const toneOf = (c, r) => (c.k === 'wkt' ? 'wkt' : r[L.BND] ? 'bnd' : c.k === 'dot' ? 'dot' : 'run');
function said(c, r) {
  const t = /^(\d*)(\+?)(wd|nb|lb|b)$/.exec(c.t), n = t && +t[1] || 0;
  if (c.k === 'wkt') return 'Wicket'; if (c.k === 'six') return 'Six'; if (c.k === 'four') return 'Four'; if (c.k === 'dot') return 'No run';
  if (!t) return c.t + (c.t === '1' ? ' run' : ' runs');
  if (t[3] === 'wd') return n > 1 ? n + ' wides' : 'Wide'; if (t[3] === 'nb') return 'No ball' + (n ? ' + ' + n : '');
  return n + (t[3] === 'lb' ? ' leg bye' : ' bye') + (n === 1 ? '' : 's');
}
function lastOver(m) {
  const inn = m.inn, ov = inn.overs[inn.overs.length - 1], log = inn.log || [], sent = inn.sentDown || []; if (!ov || log.length < ov.chips.length) return null;
  let n = 0; const N = ov.chips.length;
  return { ov, balls: ov.chips.map((c, i) => { const r = log[log.length - N + i], s = sent[sent.length - N + i] || [0, '']; return { no: /wd$|nb$/.test(c.t) ? '+' : String(++n), tone: toneOf(c, r), text: said(c, r), kmh: s[0], name: s[1], x: r[L.PX], z: r[L.PZ] }; }) };
}
function mapCard(m) {
  const O = lastOver(m); if (!O) return null;
  // the last eleven metres of the pitch, his stumps at the top; across it is drawn wider than it is, so that the line can be read
  const W = 116, H = 172, kx = 80 / 3.05, ky = H / 12, cx = 43, X = (x) => cx - x * kx, Y = (z) => (F.STUMP_Z + 0.9 - z) * ky, at = (d) => Y(F.STUMP_Z - d);
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="oc-pitch" role="img" aria-label="Where each ball pitched"><rect x="3" width="80" height="' + H + '" rx="2" fill="#c9b27a"/><rect x="3" y="' + at(4.2) + '" width="80" height="' + (at(7.6) - at(4.2)) + '" fill="#dcc994"/>';
  for (const [t, a, b] of [['Full', 0.6, 4.2], ['Good', 4.2, 7.6], ['Short', 7.6, 11.1]]) svg += '<text x="88" y="' + ((at(a) + at(b)) / 2 + 3).toFixed(1) + '">' + t + '</text>';
  svg += '<path d="M' + (cx - 1.32 * kx) + ' ' + Y(F.CREASE_Z) + 'h' + 2.64 * kx + 'M' + (cx - 1.32 * kx) + ' ' + Y(F.STUMP_Z) + 'h' + 2.64 * kx + '" stroke="#fff" stroke-width="1.4"/>';
  for (const s of [-1, 0, 1]) svg += '<rect x="' + (X(s * 0.1143) - 1.2).toFixed(1) + '" y="' + (Y(F.STUMP_Z) - 4) + '" width="2.4" height="6" fill="#2a2115"/>';
  // two on the same spot are eased apart, just enough for both numbers to be read
  const R = 6.6, dots = O.balls.filter((b) => b.x !== null).map((b) => ({ b, x: Math.min(76, Math.max(10, X(b.x))), y: Math.min(H - 8, Math.max(8, Y(b.z))) }));
  for (let k = 0; k < 24; k++) for (let i = 0; i < dots.length; i++) for (let j = 0; j < i; j++) { const p = dots[i], q = dots[j], dx = p.x - q.x || 0.01 * (i - j), dy = p.y - q.y, d = Math.hypot(dx, dy); if (d < 11.5) { const u = (11.5 - d) / 2 / d; p.x += dx * u; p.y += dy * u; q.x -= dx * u; q.y -= dy * u; } }
  for (const d of dots) svg += '<g class="t-' + d.b.tone + '"><circle cx="' + d.x.toFixed(1) + '" cy="' + d.y.toFixed(1) + '" r="' + R + '"/><text x="' + d.x.toFixed(1) + '" y="' + (d.y + 3.1).toFixed(1) + '">' + d.b.no + '</text></g>';
  const f = m.inn.bowl[O.ov.bowlerId], wk = O.ov.chips.filter((c) => c.k === 'wkt').length, n = O.balls.length;
  return { key: 'map', side: m.bowlTeam, title: O.ov.bowler, sub: f ? m.oversText(f.balls).replace(/\.0$/, '') + '-' + f.runs + '-' + f.wkts : '', right: O.ov.runs + (O.ov.runs === 1 ? ' run' : ' runs') + (wk ? ', ' + wk + (wk === 1 ? ' wicket' : ' wickets') : ''),
    body: svg + '</svg><ol class="oc-balls' + (n > 7 ? ' many' : '') + '">' + O.balls.map((b) => '<li class="t-' + b.tone + '"><i>' + b.no + '</i><b>' + (b.kmh || '&ndash;') + '<small>km/h</small></b><span>' + esc(b.name) + '</span><em>' + b.text + '</em></li>').join('') + '</ol>' };
}
function standCard(m) {
  const S = stand(m); if (S.balls < 1) return null;
  const who = (o, c) => '<div class="' + c + '"><b>' + o.runs + '<small>' + o.balls + '</small></b><span>' + esc(o.name) + '</span></div>', seg = (n, c) => (n ? '<i class="' + c + '" style="flex-grow:' + n + '"></i>' : '');
  return { key: 'stand', side: m.batTeam, title: S.whole ? ordinal(S.wkt) + ' wicket partnership' : 'Together in this chase', sub: '', right: '',
    body: '<div class="oc-tot"><div><b>' + S.runs + '</b><span>' + (S.runs === 1 ? 'run' : 'runs') + '</span></div><div><b>' + S.balls + '</b><span>' + (S.balls === 1 ? 'ball' : 'balls') + '</span></div><div><b>' + (6 * S.runs / S.balls).toFixed(2) + '</b><span>run rate</span></div></div>' +
      '<div class="oc-split">' + (S.runs ? seg(S.a.runs, 'a') + seg(S.extras, 'x') + seg(S.b.runs, 'b') : '<i class="x" style="flex-grow:1"></i>') + '</div><div class="oc-who">' + who(S.a, 'a') + (S.extras ? '<div class="x"><b>' + S.extras + '</b><span>Extras</span></div>' : '') + who(S.b, 'b') + '</div>' };
}
// the ground in eight, round from straight back past the bowler on the off side to straight on the leg side
const ZONES = ['Long off', 'Cover', 'Point', 'Third', 'Fine leg', 'Square leg', 'Midwicket', 'Long on'];
function wheelCard(m) {
  const inn = m.inn, log = inn.log || [], shots = (i) => log.filter((r) => r[L.BAT] === i && r[L.RUNS] && r[L.HX] !== null), i = [inn.striker, inn.nonStriker].find((k) => shots(k).length); if (i === undefined) return null;
  const b = inn.bat[i], hand = handOf(m.batTeam, i), list = shots(i), sum = ZONES.map(() => 0), H = 172, k = (H / 2 - 3) / F.BOUND_B, W = Math.round(F.BOUND_A * k * 2 + 6), cx = W / 2, cy = H / 2, X = (x) => cx - x * k, Y = (z) => cy - z * k, z0 = 9;
  for (const r of list) { const a = Math.atan2(r[L.HX] * hand, z0 - r[L.HZ]); sum[Math.floor(((a + 2 * Math.PI) % (2 * Math.PI)) / (Math.PI / 4)) % 8] += r[L.RUNS]; }
  const top = Math.max(...sum), all = sum.reduce((a, c) => a + c, 0);
  // how far it is to the rope that way from where he stands
  const rope = (a) => { const dx = Math.sin(a) * hand, dz = -Math.cos(a), A = F.BOUND_A, B = F.BOUND_B, p = dx * dx / A / A + dz * dz / B / B, q = z0 * dz / B / B, c = z0 * z0 / B / B - 1, d = (-q + Math.sqrt(q * q - p * c)) / p; return [dx * d, z0 + dz * d]; };
  const pt = (p) => X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1);
  let svg = '<svg viewBox="0 0 ' + W + ' ' + H + '" class="oc-ground" role="img" aria-label="Where ' + esc(b.name) + ' has scored"><ellipse cx="' + cx + '" cy="' + cy + '" rx="' + F.BOUND_A * k + '" ry="' + F.BOUND_B * k + '" fill="#245c38"/>', nums = '';
  sum.forEach((n, j) => {
    const a0 = j * Math.PI / 4, P = []; for (let s = 0; s <= 8; s++) P.push(pt(rope(a0 + s * Math.PI / 32)));
    svg += '<path d="M' + pt([0, z0]) + 'L' + P.join('L') + 'Z" fill="#8fe39f" fill-opacity="' + (n ? 0.10 + 0.34 * n / top : 0).toFixed(2) + '" stroke="#fff" stroke-opacity=".16" stroke-width=".7"/>';
    if (n) { const e = rope(a0 + Math.PI / 8), u = 0.80; nums += '<text x="' + X(e[0] * u).toFixed(1) + '" y="' + (Y(z0 + (e[1] - z0) * u) + 3.6).toFixed(1) + '">' + n + '</text>'; }
  });
  svg += '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + 27.4 * k + '" ry="' + 30 * k + '" fill="none" stroke="#f3efe2" stroke-opacity=".3" stroke-width=".8" stroke-dasharray="3 3"/>';
  svg += '<rect x="' + (cx - 1.7 * k) + '" y="' + Y(10.1) + '" width="' + 3.4 * k + '" height="' + 20.2 * k + '" fill="#dcc68c"/>';
  for (const r of list) svg += '<line x1="' + X(0) + '" y1="' + Y(z0) + '" x2="' + X(r[L.HX]).toFixed(1) + '" y2="' + Y(r[L.HZ]).toFixed(1) + '" class="w' + (r[L.BND] === 6 ? 6 : r[L.BND] === 4 ? 4 : 1) + '"/>';
  svg += '<ellipse cx="' + cx + '" cy="' + cy + '" rx="' + F.BOUND_A * k + '" ry="' + F.BOUND_B * k + '" fill="none" stroke="#f3efe2" stroke-width="1.6"/>' + nums + '</svg>';
  const best = sum.map((n, j) => [n, j]).filter((x) => x[0]).sort((p, q) => q[0] - p[0]).slice(0, 3);
  return { key: 'wheel', side: m.batTeam, title: b.name, sub: b.runs + ' <small>(' + b.balls + ')</small>', right: 'Strike rate ' + (b.balls ? Math.round(100 * b.runs / b.balls) : 0),
    body: svg + '<div class="oc-zones"><ul>' + best.map(([n, j]) => '<li><span>' + ZONES[j] + '</span><u><i style="transform:scaleX(' + (n / top).toFixed(3) + ')"></i></u><b>' + n + '</b></li>').join('') + '</ul><p class="oc-key"><span class="w1">1 to 3</span><span class="w4">' + b.fours + (b.fours === 1 ? ' four' : ' fours') + '</span><span class="w6">' + b.sixes + (b.sixes === 1 ? ' six' : ' sixes') + '</span></p><p class="oc-share">' + Math.round(100 * (sum[0] + sum[1] + sum[2] + sum[3]) / all) + '% on the off side</p></div>' };
}
// the line at the foot: something the score bar underneath does not say
function overNote(m) {
  const inn = m.inn, ch = m.chase(), left = 10 - inn.wkts, hand = left + (left === 1 ? ' wicket' : ' wickets') + ' in hand';
  if (ch && ch.left <= 300) return 'Required rate <b>' + ch.rrr.toFixed(2) + '</b>, ' + hand;
  if (m.isTest) return hand;
  return 'Heading for <b>' + Math.round(inn.runs + (m.overs * 6 - inn.balls) * inn.runs / Math.max(1, inn.balls)) + '</b> at this rate, ' + hand;
}
const TURNS = [mapCard, standCard, wheelCard];
// The card for the over that has just ended: which one, in whose colours, and what is on it. hint: how to get on with the game
function overCard(m, hint) {
  const n = m.overNo; let c = null; for (let i = 0; i < 3 && !c; i++) c = TURNS[(n - 1 + i) % 3](m);
  if (!c) return null;
  return { key: c.key, kit: c.side.shirt, trim: c.side.trim, html: '<header><span class="oc-over">End of over <b>' + n + '</b></span><h3>' + esc(c.title) + (c.sub ? ' <em>' + c.sub + '</em>' : '') + '</h3>' + (c.right ? '<span class="oc-right">' + c.right + '</span>' : '') + '</header>' +
    '<div class="oc-body">' + c.body + '</div><footer><span>' + overNote(m) + '</span><span class="oc-skip">' + hint + '</span></footer>' };
}

// the full set, for the pause menu
function panelHtml(m, which) {
  const inn = m.inn;
  const tabs = [['wagon', 'Wagon wheel'], ['pitch', 'Pitch map'], ['worm', 'Run worm'], ['part', 'Partnership']];
  let body = '';
  if (which === 'wagon') {
    body = '<div class="gx-two">' + [inn.striker, inn.nonStriker].map((i) => { const w = wagon(inn, i, 220, handOf(m.batTeam, i)); const b = inn.bat[i]; return '<div class="gx-cell">' + w.svg + '<p><b>' + esc(b.name) + '</b> ' + b.runs + ' (' + b.balls + ') &middot; ' + w.n4 + 'x4 ' + w.n6 + 'x6</p></div>'; }).join('') + '</div>' +
      '<p class="gx-legend"><i style="background:#f3efe2"></i>1 <i style="background:#9fd3ff"></i>2-3 <i style="background:#e9c46a"></i>4 <i style="background:#ff6a5c"></i>6</p>';
  } else if (which === 'pitch') {
    const ids = Object.keys(inn.bowl).filter((id) => inn.bowl[id].balls);
    const now = inn.bowler && ids.indexOf(inn.bowler) < 0 ? [inn.bowler].concat(ids) : ids;
    body = '<div class="gx-row">' + (now.length ? now.slice(0, 6).map((id) => { const p = pitchMap([inn], id, 110); const f = inn.bowl[id]; return '<div class="gx-cell">' + p.svg + '<p><b>' + esc(f.name.split(' ').pop()) + '</b> ' + p.wk + '-' + p.runs + '</p></div>'; }).join('') : '<p class="lede">Nobody has bowled yet.</p>') + '</div>' +
      '<p class="gx-legend"><i style="background:#1b2a24"></i>dot <i style="background:#f3efe2"></i>runs <i style="background:#2f6bd9"></i>boundary <i style="background:#ff3b2e"></i>wicket</p>';
  } else if (which === 'worm') body = worm(m, 440, 210);
  else body = partnership(m) + '<div class="gx-fow">' + (inn.fow.length ? '<b>Fall of wickets:</b> ' + inn.fow.map((f) => f.wkt + '-' + f.runs + ' (' + esc(f.name.split(' ').pop()) + ')').join(', ') : 'No wicket down yet.') + '</div>';
  return '<div class="gx-tabs">' + tabs.map((t) => '<button class="plate' + (t[0] === which ? ' on' : '') + '" data-g="' + t[0] + '">' + t[1] + '</button>').join('') + '</div><div class="gx-body">' + body + '</div>';
}

export const Gfx = { wagon, pitchMap, worm, partnership, lowerThird, hideLowerThird, playerCard, outCard, bowlerCard, milestoneCard, equationCard, overCard, panelHtml };
