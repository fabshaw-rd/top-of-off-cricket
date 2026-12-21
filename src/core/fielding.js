// Field settings. Positions are for a right-handed striker at +Z, off side +X.
(function (CK) {
  'use strict';
  const F = CK.F;

  // name -> [x, z], deep = outside the 30-yard circle
  const POS = {
    point:        [23, 13],
    backwardPoint:[20, 18],
    gully:        [9, 16.5],
    cover:        [22, 0],
    extraCover:   [16, -12],
    midOff:       [12, -17],
    midOn:        [-12, -17],
    midwicket:    [-21, -4],
    squareLeg:    [-23, 10],
    shortFineLeg: [-13, 24],
    thirdMan:     [31.5, 52, true],
    fineLeg:      [-28, 54, true],
    deepSquareLeg:[-57, 13, true],
    deepMidwicket:[-52, -26, true],
    longOn:       [-17, -58, true],
    longOff:      [17, -58, true],
    deepCover:    [56, -14, true],
    deepPoint:    [57, 14, true],
    shortCover:   [11, 2],
    shortMidwicket:[-11, -1],
    deepExtraCover:[42, -42, true],
    deepBackwardSquare:[-50, 34, true],
    deepThirdMan: [24, 58, true],
    straightHit:  [0, -62, true],
  };
  const LABEL = {
    point: 'Point', backwardPoint: 'Backward point', gully: 'Gully', cover: 'Cover', extraCover: 'Extra cover',
    midOff: 'Mid-off', midOn: 'Mid-on', midwicket: 'Midwicket', squareLeg: 'Square leg', shortFineLeg: 'Short fine leg',
    thirdMan: 'Third man', fineLeg: 'Fine leg', deepSquareLeg: 'Deep square leg', deepMidwicket: 'Deep midwicket',
    longOn: 'Long-on', longOff: 'Long-off', deepCover: 'Deep cover', deepPoint: 'Deep point',
    slip1: 'First slip', slip2: 'Second slip', slip3: 'Third slip', legSlip: 'Leg slip', shortLeg: 'Short leg', sillyPoint: 'Silly point',
    shortCover: 'Short cover', shortMidwicket: 'Short midwicket', deepExtraCover: 'Deep extra cover', deepBackwardSquare: 'Deep backward square',
    deepThirdMan: 'Deep third man', straightHit: 'Long stop at the sightscreen',
  };
  LABEL.straightHit = 'Straight hit';
  // the places near the bat, worked out from where the keeper stands
  const CLOSE = ['slip1', 'slip2', 'slip3', 'legSlip', 'shortLeg', 'sillyPoint'];
  function closeSpot(p, kx, keeperZ, spin) {
    if (p === 'slip1') return [kx + (spin ? 1.35 : 2.05), keeperZ + (spin ? 0.75 : 0.5)];
    if (p === 'slip2') return [kx + (spin ? 2.5 : 3.45), keeperZ + (spin ? 0.5 : 0.2)];
    if (p === 'slip3') return [kx + (spin ? 3.6 : 4.8), keeperZ + (spin ? 0.2 : -0.2)];
    if (p === 'legSlip') return [kx - (spin ? 1.5 : 2.2), keeperZ + (spin ? 0.4 : 0.3)];
    if (p === 'shortLeg') return [-3.6, 8.6];
    return [3.4, 7.4];                                   // silly point
  }
  const isDeep = (p) => !!(POS[p] && POS[p][2]);

  // Nine fielders each, besides the bowler and the keeper.
  const PRESETS = {
    attack:   { name: 'Attacking', deep: 2, list: ['slip1', 'slip2', 'point', 'cover', 'midOff', 'midOn', 'midwicket', 'fineLeg', 'thirdMan'] },
    balanced: { name: 'Balanced',  deep: 4, list: ['point', 'cover', 'midOff', 'midOn', 'midwicket', 'deepSquareLeg', 'fineLeg', 'thirdMan', 'deepCover'] },
    spread:   { name: 'Spread',    deep: 4, list: ['slip1', 'point', 'cover', 'midOff', 'midwicket', 'longOff', 'longOn', 'deepMidwicket', 'deepSquareLeg'] },
    defend:   { name: 'Defensive', deep: 5, list: ['point', 'extraCover', 'midwicket', 'shortFineLeg', 'longOff', 'longOn', 'deepMidwicket', 'deepSquareLeg', 'deepCover'] },
  };
  const ORDER = ['attack', 'balanced', 'spread', 'defend'];

  function mk(i, name, pos, role, x, z, deep) {
    const close = role === 'keeper' || CLOSE.indexOf(pos) >= 0 || pos === 'gully';
    return {
      i, name, pos, label: role === 'keeper' ? 'Wicketkeeper' : role === 'bowler' ? 'Bowler' : LABEL[pos],
      role, x, z, hx: x, hz: z, deep: !!deep,
      face: Math.atan2(-x, F.CREASE_Z - z),           // looking at the striker
      spd: role === 'keeper' ? 5.6 : role === 'bowler' ? 6.4 : deep ? 7.4 : 7.0,
      react0: close ? 0.13 : 0.22,
      reach: 0.8, dive: role === 'keeper' ? 1.0 : role === 'bowler' ? 0.35 : 0.9, maxH: 2.45,
      state: 'idle', tx: x, tz: z, react: 0, stun: 0, v: 0, vx: 0, vz: 0, take: null, done: null, wind: null, holdT: 0, icpt: null,
      act: 'idle', actT: 0, diveDir: 0,
    };
  }

  // names: [bowlerName, keeperName, ...nine fielder names]
  function build(presetKey, spin, keeperZ, names) {
    const preset = Array.isArray(presetKey) ? { list: presetKey } : PRESETS[presetKey] || PRESETS.balanced;
    const out = [];
    out.push(mk(0, names[0], 'bowler', 'bowler', 0.74, -12, false));
    const kx = spin ? 0.18 : 0.38;
    out.push(mk(1, names[1], 'keeper', 'keeper', kx, keeperZ, false));
    for (let j = 0; j < preset.list.length; j++) {
      const p = preset.list[j];
      let x, z, deep = false;
      if (CLOSE.indexOf(p) >= 0) [x, z] = closeSpot(p, kx, keeperZ, spin);
      else {
        x = POS[p][0]; z = POS[p][1]; deep = !!POS[p][2];
        if (deep) { x *= F.BOUND_A / 62; z *= F.BOUND_B / 66; }        // the men on the rope stay on the rope, whatever the size of the ground
      }
      out.push(mk(j + 2, names[j + 2], p, 'field', x, z, deep));
    }
    return out;
  }

  const fieldName = (key) => Array.isArray(key) ? 'Your field' : (PRESETS[key] || PRESETS.balanced).name;
  CK.fielding = { POS, PRESETS, ORDER, LABEL, CLOSE, closeSpot, isDeep, fieldName, build };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
