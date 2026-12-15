// Squads. Names are invented; any resemblance to real players is coincidental.
// Every side uses the same batting order of roles:
// 0-1 openers, 2-3 top order, 4 wicketkeeper, 5 seam all-rounder, 6 spin all-rounder,
// 7 fast bowler, 8 swing bowler, 9 leg-spinner, 10 fast bowler.
(function (CK) {
  'use strict';

  const BAT_SKILL = [0.86, 0.84, 0.90, 0.86, 0.80, 0.74, 0.70, 0.50, 0.45, 0.38, 0.32];
  const BAT_POWER = [1.00, 0.98, 1.00, 1.05, 1.00, 1.07, 1.00, 0.96, 0.90, 0.86, 0.86];
  const ROLE = ['Opener', 'Opener', 'Top order', 'Top order', 'Wicketkeeper', 'All-rounder', 'All-rounder', 'Fast bowler', 'Swing bowler', 'Leg-spinner', 'Fast bowler'];
  const BOWL = {
    5:  { type: 'medium',  label: 'Medium pace',  pace: 33.0, skill: 0.72, swing: 0.70, spin: 0 },
    6:  { type: 'offspin', label: 'Off spin',     pace: 23.5, skill: 0.76, swing: 0,    spin: 0.86 },
    7:  { type: 'fast',    label: 'Fast',         pace: 40.0, skill: 0.82, swing: 0.60, spin: 0 },
    8:  { type: 'fast',    label: 'Fast-medium swing', pace: 37.0, skill: 0.86, swing: 1.00, spin: 0 },
    9:  { type: 'legspin', label: 'Leg spin',     pace: 22.8, skill: 0.80, swing: 0,    spin: 1.00 },
    10: { type: 'fast',    label: 'Express pace', pace: 41.2, skill: 0.78, swing: 0.50, spin: 0 },
  };

  // rate: how good each side is at the three disciplines, out of 100. 85 plays exactly as the base figures above.
  const TEAMS = [
    { key: 'PAK', name: 'Pakistan',     shirt: '#0a5d33', trim: '#c9ea6a', skin: '#b98557', rate: { bat: 85, bowl: 91, field: 80 },
      names: ['T. Qureshi', 'H. Farooqi', 'S. Baloch', 'Z. Mirza', 'K. Sheikh', 'A. Durrani', 'F. Lodhi', 'U. Chaudhry', 'N. Bhatti', 'R. Siddiqui', 'M. Tareen'] },
    { key: 'IND', name: 'India',        shirt: '#1668c9', trim: '#ff8a1f', skin: '#a9764d', rate: { bat: 93, bowl: 90, field: 88 },
      names: ['V. Deshmukh', 'R. Bhatnagar', 'A. Kulkarni', 'S. Rathore', 'K. Menon', 'D. Chauhan', 'P. Nambiar', 'M. Sandhu', 'J. Solanki', 'Y. Reddy', 'H. Dhillon'] },
    { key: 'AUS', name: 'Australia',    shirt: '#f2c318', trim: '#0d5c3a', skin: '#e0b08c', rate: { bat: 91, bowl: 92, field: 92 },
      names: ['J. Whitlock', 'B. Harrow', 'M. Calloway', 'T. Brennan', 'L. Fenwick', 'C. Dalby', 'N. Ashcroft', 'R. Mackay', 'D. Thorne', 'S. Kellaway', 'P. Garrity'] },
    { key: 'ENG', name: 'England',      shirt: '#c62536', trim: '#152a5c', skin: '#e3b796', rate: { bat: 90, bowl: 86, field: 87 },
      names: ['O. Pemberton', 'W. Hartley', 'E. Ashdown', 'G. Fairbrook', 'H. Lockwood', 'T. Radcliffe', 'A. Winslow', 'J. Mercer', 'C. Holloway', 'F. Draycott', 'R. Thackeray'] },
    { key: 'RSA', name: 'South Africa', shirt: '#11896a', trim: '#f4d23c', skin: '#8e5f3d', rate: { bat: 87, bowl: 90, field: 90 },
      names: ['D. Venter', 'K. Mokoena', 'J. van Rooyen', 'T. Naidoo', 'P. Dlamini', 'A. Steenkamp', 'R. Khumalo', 'L. Erasmus', 'S. Mabuza', 'W. Fourie', 'N. Zulu'] },
    { key: 'NZL', name: 'New Zealand',  shirt: '#1b1d22', trim: '#b9c2cc', skin: '#d6a47f', rate: { bat: 86, bowl: 87, field: 91 },
      names: ['H. Tane', 'B. Whitaker', 'L. Parata', 'C. Redmond', 'J. Aitken', 'M. Tipene', 'S. Hadleigh', 'D. Corbett', 'T. Ngata', 'R. Lindsay', 'K. Forsyth'] },
    { key: 'SRL', name: 'Sri Lanka',    shirt: '#14307a', trim: '#f2c230', skin: '#9b6b45', rate: { bat: 82, bowl: 83, field: 82 },
      names: ['D. Wickramage', 'S. Gunasekara', 'K. Ranatunge', 'N. Abeysinghe', 'P. Liyanage', 'A. Senanayake', 'T. Rajapura', 'L. Dissanayaka', 'C. Hettige', 'M. Weerakoon', 'R. Jayakody'] },
    { key: 'WIN', name: 'West Indies',  shirt: '#7a1f3d', trim: '#f0c53a', skin: '#6f4a31', rate: { bat: 83, bowl: 80, field: 82 },
      names: ['D. Baptiste', 'K. Greaves', 'R. Alleyne', 'J. Lashley', 'S. Maynard', 'A. Springer', 'T. Phillip', 'C. Daley', 'M. Fontaine', 'O. Cumberbatch', 'L. Prescod'] },
    { key: 'AFG', name: 'Afghanistan',  shirt: '#2a52b8', trim: '#e23b3b', skin: '#c59a72', rate: { bat: 79, bowl: 86, field: 78 },
      names: ['H. Wardak', 'N. Safi', 'I. Mangal', 'R. Hotak', 'S. Ahmadzai', 'K. Noorzai', 'M. Popal', 'F. Jalali', 'W. Sahak', 'A. Barakzai', 'Z. Niazi'] },
    { key: 'BAN', name: 'Bangladesh',   shirt: '#0b7a4b', trim: '#e03a3e', skin: '#a8754c', rate: { bat: 78, bowl: 80, field: 78 },
      names: ['T. Chowdhury', 'S. Talukdar', 'M. Biswas', 'R. Mridha', 'N. Howlader', 'A. Molla', 'J. Sikder', 'K. Bhuiyan', 'F. Akand', 'H. Majumder', 'I. Pramanik'] },
    { key: 'IRE', name: 'Ireland',      shirt: '#2fb866', trim: '#14306b', skin: '#e6bc9d', rate: { bat: 74, bowl: 75, field: 78 },
      names: ['C. Gallagher', 'S. Donnelly', 'P. Kavanagh', 'R. Quigley', 'D. Hanlon', 'M. Foley', 'A. Keane', 'J. Tierney', 'N. Carroll', 'E. Lynch', 'B. Dempsey'] },
    { key: 'ZIM', name: 'Zimbabwe',     shirt: '#d6332b', trim: '#f7d117', skin: '#7a5236', rate: { bat: 73, bowl: 75, field: 77 },
      names: ['T. Moyo', 'B. Ncube', 'K. Sibanda', 'R. Dube', 'S. Mhlanga', 'C. Nyathi', 'P. Gumbo', 'L. Tshuma', 'D. Marufu', 'W. Chikowore', 'M. Zhou'] },
    { key: 'NED', name: 'Netherlands',  shirt: '#f36c21', trim: '#1b3a8c', skin: '#e4b896', rate: { bat: 72, bowl: 73, field: 77 },
      names: ['J. de Groot', 'M. Visser', 'T. van Dijk', 'R. Bakker', 'S. Mulder', 'D. Hendriks', 'L. Smits', 'P. Jansen', 'K. Vermeer', 'B. de Wit', 'A. Kuiper'] },
    { key: 'SCO', name: 'Scotland',     shirt: '#5a2d82', trim: '#f2d14b', skin: '#e8c1a4', rate: { bat: 71, bowl: 72, field: 76 },
      names: ['A. Drummond', 'C. Mackenzie', 'R. Lennox', 'J. Kerr', 'M. Baxter', 'F. Sinclair', 'D. Rennie', 'G. Carmichael', 'S. Dunlop', 'H. Abernethy', 'L. Guthrie'] },
  ];
  const overall = (r) => Math.round(0.4 * r.bat + 0.4 * r.bowl + 0.2 * r.field);
  for (const t of TEAMS) t.rate.overall = overall(t.rate);

  // Each player's own make-up, fixed by his name: which hand he bats with, which arm he bowls with, and his tempo.
  function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); } return (h >>> 0) / 4294967296; }
  const STYLES = [['Anchor', 0.8, 1.03, 0.96], ['Accumulator', 0.95, 1.01, 0.99], ['Stroke-maker', 1.05, 1.0, 1.03], ['Aggressor', 1.25, 0.97, 1.07]];
  function makeup(t, i, name) {
    const h1 = hash(t.key + name), h2 = hash(name + '#arm'), h3 = hash(name + '#style');
    const hand = h1 < (i <= 6 ? 0.3 : 0.18) ? -1 : 1;
    // the swing bowler and the finger spinner are the likeliest to be left-armers; a wrist spinner seldom is
    const arm = BOWL[i] ? (h2 < ({ 5: 0.15, 6: 0.42, 7: 0.12, 8: 0.5, 9: 0.12, 10: 0.15 }[i] || 0) ? -1 : 1) : 1;
    const st = i >= 7 ? STYLES[h3 < 0.5 ? 1 : 3] : STYLES[Math.min(3, (h3 * 4) | 0)];
    return { hand, arm, style: st[0], tempo: st[1], skillK: st[2], powerK: st[3], vsSpin: 0.94 + 0.12 * hash(name + '#spin') };
  }
  const ARM_LABEL = { medium: 'Left-arm medium', fast: 'Left-arm fast', offspin: 'Left-arm orthodox', legspin: 'Left-arm wrist spin' };

  // Sides made up of other sides' players (a franchise draft): each slot names a player and the side he came from
  function buildSquad(t) {
    const cache = {};
    const players = t.squad.map((s, i) => {
      const src = (cache[s.from] || (cache[s.from] = build(s.from))).players[s.i];
      const p = Object.assign({}, src, { id: t.key + i, idx: i, keeper: i === 4, from: s.from, role: src.role });
      if (src.bowl) p.bowl = Object.assign({}, src.bowl, { id: p.id });
      return p;
    });
    return { key: t.key, name: t.name, shirt: t.shirt, trim: t.trim, skin: t.skin, rate: t.rate, fieldSkill: 1 + (t.rate.field - 85) * 0.006, players };
  }
  // How good a player is, out of 100, as a batsman and as a bowler
  const batRating = (p) => Math.round(Math.min(99, 22 + 78 * p.skill * Math.sqrt(p.power)));
  const bowlRating = (p) => (p.bowl ? Math.round(Math.min(99, 30 + 70 * p.bowl.skill * (AIspin(p.bowl) ? 1 : 0.75 + 0.25 * p.bowl.pace / 40))) : 0);
  const AIspin = (b) => b.type === 'offspin' || b.type === 'legspin';
  // a side's ratings worked out from its players
  function rateSquad(players) {
    const bat = players.slice(0, 7).reduce((a, p) => a + batRating(p), 0) / 7;
    const bw = players.filter((p) => p.bowl).sort((a, b) => bowlRating(b) - bowlRating(a)).slice(0, 5);
    const bowl = bw.reduce((a, p) => a + bowlRating(p), 0) / Math.max(1, bw.length);
    const r = { bat: Math.round(bat + 4), bowl: Math.round(bowl + 4), field: 84 };
    r.overall = overall(r);
    return r;
  }
  // add or replace a side (custom, edited, franchise, career)
  function register(def) {
    const i = TEAMS.findIndex((x) => x.key === def.key);
    if (!def.rate) def.rate = { bat: 85, bowl: 85, field: 84 };
    def.rate.overall = overall(def.rate);
    if (i >= 0) TEAMS[i] = def; else TEAMS.push(def);
    if (def.squad) { const b = buildSquad(def); def.rate = rateSquad(b.players); }
    return def;
  }
  function unregister(key) { const i = TEAMS.findIndex((x) => x.key === key); if (i >= 0) TEAMS.splice(i, 1); }
  const DEFAULTS = TEAMS.map((t) => JSON.parse(JSON.stringify(t)));

  function build(key) {
    const t = TEAMS.find((x) => x.key === key) || TEAMS[0];
    if (t.squad) return buildSquad(t);
    const fb = 1 + (t.rate.bat - 85) * 0.006, fw = 1 + (t.rate.bowl - 85) * 0.006;
    const players = t.names.map((name, i) => {
      const mk = makeup(t, i, name);
      const p = { id: t.key + i, idx: i, name, role: ROLE[i], skill: Math.min(0.97, BAT_SKILL[i] * fb * mk.skillK), power: BAT_POWER[i] * (1 + (t.rate.bat - 85) * 0.002) * mk.powerK,
                  keeper: i === 4, bowl: null, hand: mk.hand, style: mk.style, tempo: mk.tempo, vsSpin: mk.vsSpin };
      if (BOWL[i]) {
        p.bowl = Object.assign({ id: p.id, name, arm: mk.arm }, BOWL[i]);
        if (mk.arm < 0) p.bowl.label = BOWL[i].type === 'fast' && i === 8 ? 'Left-arm swing' : ARM_LABEL[BOWL[i].type];
        if (mk.arm < 0 && BOWL[i].type === 'legspin') p.role = 'Wrist spinner';
        if (mk.arm < 0 && BOWL[i].type === 'offspin') p.role = 'Spin all-rounder';
        p.bowl.skill = Math.min(0.97, p.bowl.skill * fw); p.bowl.pace *= 1 + (t.rate.bowl - 85) * 0.0012;
      }
      return p;
    });
    // a career player takes his place in the side
    if (t.insert) {
      const s = t.insert.slot, ip = t.insert.player;
      const p = Object.assign({}, players[s], ip, { id: t.key + s, idx: s, keeper: s === 4 });
      p.bowl = ip.bowl ? Object.assign({ id: p.id, name: ip.name }, ip.bowl) : players[s].bowl ? Object.assign({}, players[s].bowl, { id: p.id, name: ip.name }) : null;
      if (!ip.bowl && ip.noBowl) p.bowl = null;
      players[s] = p;
    }
    return { key: t.key, name: t.name, shirt: t.shirt, trim: t.trim, skin: t.skin, rate: t.rate, fieldSkill: 1 + (t.rate.field - 85) * 0.006, players };
  }

  // The grounds. Names are invented. a, b: the boundary, square and straight, in metres.
  const GROUNDS = [
    { key: 'standard', name: 'Top of Off Oval', city: '', a: 62, b: 66, pitch: 'flat', tint: '#b9bdb8', blurb: 'A standard international ground. Nothing to fear, nothing given away.' },
    { key: 'bowl', name: 'Great Southern Bowl', city: 'Melbourne', a: 71, b: 78, pitch: 'flat', tint: '#c7cbd4', blurb: 'Huge square boundaries. Twos are on, sixes have to be earned.' },
    { key: 'harbour', name: 'Harbour Lights Stadium', city: 'Mumbai', a: 57, b: 61, pitch: 'flat', tint: '#d0c2a8', blurb: 'Short boundaries and a road of a pitch. Bowlers beware.' },
    { key: 'mound', name: 'St Swithin\u2019s Mound', city: 'London', a: 60, b: 66, pitch: 'green', tint: '#a8b4a2', blurb: 'Old, green and usually under cloud. The ball does things here.' },
    { key: 'fort', name: 'Old Fort Ground', city: 'Galle', a: 60, b: 64, pitch: 'dusty', tint: '#d8cdb6', blurb: 'Hot, dry and slow. The spinners will be bowling from the first hour.' },
    { key: 'national', name: 'National Bowl', city: 'Karachi', a: 64, b: 68, pitch: 'flat', tint: '#b7c3b5', blurb: 'Flat early on, reverse swing later with the abrasive square.' },
    { key: 'mountain', name: 'Table Mountain Oval', city: 'Cape Town', a: 63, b: 67, pitch: 'green', tint: '#bfc4c9', blurb: 'Pace and bounce, with the south-easter blowing across.' },
  ];
  CK.GROUNDS = GROUNDS;
  CK.setGround = (key) => { const g = GROUNDS.find((x) => x.key === key) || GROUNDS[0]; CK.F.BOUND_A = g.a; CK.F.BOUND_B = g.b; return g; };

  CK.teams = { TEAMS, build, register, unregister, batRating, bowlRating, rateSquad, ROLE, BOWL, DEFAULTS };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
