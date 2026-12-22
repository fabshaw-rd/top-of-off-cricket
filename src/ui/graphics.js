// Broadcast graphics: wagon wheel, pitch map, run worm, partnership, and the lower-third cards.
// Everything is drawn as SVG from the ball-by-ball record each innings keeps (inn.log).
(function (CK) {
  'use strict';
  const $ = (id) => document.getElementById(id);
  const F = CK.F;
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // log rows: [batsman index, bowler id, runs off the bat, boundary, out, pitched x, z, went x, z]
  const L = { BAT: 0, BOWL: 1, RUNS: 2, BND: 3, OUT: 4, PX: 5, PZ: 6, HX: 7, HZ: 8 };
  const COL = { 1: '#f3efe2', 2: '#9fd3ff', 3: '#9fd3ff', 4: '#e9c46a', 6: '#ff6a5c' };

  // Seen from behind the bowler: the striker at the top, the off side of a right-hander on the left.
  function wagon(inn, batIdx, size) {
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
    svg += '<text x="8" y="' + (S - 8) + '" class="gx-side">OFF</text><text x="' + (S - 8) + '" y="' + (S - 8) + '" class="gx-side" text-anchor="end">LEG</text></svg>';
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

  // The stand now: how many, off how many, and who made them.
  function partnership(m) {
    const inn = m.inn, last = inn.fow.length ? inn.fow[inn.fow.length - 1] : { runs: 0, balls: 0 };
    let from = 0;
    if (inn.log) { let w = 0; for (let i = 0; i < inn.log.length; i++) if (inn.log[i][L.OUT]) { w++; if (w === inn.fow.length) from = i + 1; } }
    const by = {}; let balls = 0;
    for (const r of (inn.log || []).slice(from)) { by[r[L.BAT]] = (by[r[L.BAT]] || 0) + r[L.RUNS]; balls++; }
    const a = inn.bat[inn.striker], b = inn.bat[inn.nonStriker], ra = by[inn.striker] || 0, rb = by[inn.nonStriker] || 0, tot = inn.runs - last.runs;
    const pa = tot ? Math.round(100 * ra / Math.max(1, ra + rb)) : 50;
    return '<div class="gx-part"><div class="gx-pt"><b>' + tot + '</b> off ' + balls + ' balls<small>' + ordinal(inn.wkts + 1) + ' wicket partnership</small></div>' +
      '<div class="gx-bar"><i style="width:' + pa + '%"></i></div><div class="gx-pn"><span>' + esc(a.name) + ' <b>' + ra + '</b></span><span>' + esc(b.name) + ' <b>' + rb + '</b></span></div></div>';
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
      '<div class="lt-s">' + esc(p.role) + ' &middot; ' + hand + (p.style ? ' &middot; ' + esc(p.style) : '') + (CK.batsmen ? ' &middot; ' + esc(CK.batsmen.of(p).name) : '') + (extra ? ' &middot; ' + extra : '') + '</div></div>';
  }
  // his innings, as he walks off
  function outCard(team, b, how) {
    return '<div class="lt-card" style="--kit:' + team.shirt + ';--trim:' + team.trim + '"><div class="lt-t">' + esc(how) + '</div><div class="lt-n">' + esc(b.name) + ' ' + b.runs + ' <small>(' + b.balls + ')</small></div>' +
      '<div class="lt-s">' + b.fours + (b.fours === 1 ? ' four' : ' fours') + ' &middot; ' + b.sixes + (b.sixes === 1 ? ' six' : ' sixes') + ' &middot; strike rate ' + (b.balls ? Math.round(100 * b.runs / b.balls) : 0) + '</div></div>';
  }
  function bowlerCard(team, p, fig) {
    return '<div class="lt-card" style="--kit:' + team.shirt + ';--trim:' + team.trim + '"><div class="lt-t">' + esc(team.name) + ' &middot; into the attack</div><div class="lt-n">' + esc(p.name) + '</div>' +
      '<div class="lt-s">' + esc(p.bowl.label) + (CK.bowlers ? ' &middot; ' + esc(CK.bowlers.of(p.bowl).name.replace(/^\w/, (c) => c.toLowerCase())) : '') + ' &middot; around ' + Math.round(p.bowl.pace * 3.6) + ' km/h' + (fig && fig.balls ? ' &middot; ' + Math.floor(fig.balls / 6) + (fig.balls % 6 ? '.' + fig.balls % 6 : '') + '-' + fig.runs + '-' + fig.wkts : '') + '</div></div>';
  }
  function milestoneCard(team, inn, idx, n) {
    const b = inn.bat[idx], wg = wagon(inn, idx, 120);
    return '<div class="lt-card lt-ms" style="--kit:' + team.shirt + ';--trim:' + team.trim + '">' + wg.svg + '<div><div class="lt-t">' + (n >= 100 ? 'Hundred' : 'Fifty') + '</div><div class="lt-n">' + esc(b.name) + ' ' + b.runs + '</div>' +
      '<div class="lt-s">' + b.balls + ' balls &middot; ' + b.fours + ' fours &middot; ' + b.sixes + ' sixes &middot; strike rate ' + (b.balls ? (100 * b.runs / b.balls).toFixed(0) : 0) + '</div></div></div>';
  }
  function equationCard(m) {
    const ch = m.chase();
    if (!ch) return '';
    return '<div class="lt-card lt-eq" style="--kit:' + m.batTeam.shirt + ';--trim:' + m.batTeam.trim + '"><div class="lt-t">' + esc(m.batTeam.name) + ' need</div><div class="lt-n">' + ch.need + ' <small>from</small> ' + ch.left + ' <small>balls</small></div>' +
      '<div class="lt-s">Required rate ' + ch.rrr.toFixed(2) + ' &middot; current rate ' + (m.inn.balls ? (6 * m.inn.runs / m.inn.balls).toFixed(2) : '0.00') + ' &middot; ' + (10 - m.inn.wkts) + ' wickets in hand</div></div>';
  }

  // the full set, for the pause menu
  function panelHtml(m, which) {
    const inn = m.inn;
    const tabs = [['wagon', 'Wagon wheel'], ['pitch', 'Pitch map'], ['worm', 'Run worm'], ['part', 'Partnership']];
    let body = '';
    if (which === 'wagon') {
      body = '<div class="gx-two">' + [inn.striker, inn.nonStriker].map((i) => { const w = wagon(inn, i, 220); const b = inn.bat[i]; return '<div class="gx-cell">' + w.svg + '<p><b>' + esc(b.name) + '</b> ' + b.runs + ' (' + b.balls + ') &middot; ' + w.n4 + 'x4 ' + w.n6 + 'x6</p></div>'; }).join('') + '</div>' +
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

  CK.Gfx = { wagon, pitchMap, worm, partnership, lowerThird, hideLowerThird, playerCard, outCard, bowlerCard, milestoneCard, equationCard, panelHtml };
})(window.CK = window.CK || {});
