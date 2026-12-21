// The bowl round the field: terraced stands with seats, aisles and tunnels, a mid-level of glass and screens, a
// cantilevered roof, trees and a skyline where the stands are low. Built for each ground from a short description.
(function (CK) {
  'use strict';
  const TAU = Math.PI * 2, AISLES = 30;
  const LO = { d0: 7.1, y0: 1.95, d1: 24.6, y1: 12.25, rows: 21 }, HI = { d0: 25.6, y0: 16.35, d1: 42.6, y1: 30.7, rows: 20 };
  const LOWROWS = 11, ROOF = { in: 24, out: 47, yIn: 42, yOut: 37.5 };
  // gaps: [where, half its width] in radians round from the +x side: there the stand is a single open terrace
  const LAYOUT = {
    standard: { gaps: [[2.55, 0.52]], seat: '#3f6f9e', seat2: '#e8e6dc', back: 'city', steel: '#e9ecee' },
    bowl: { gaps: [], seat: '#27496b', seat2: '#c9a640', back: 'city', steel: '#d8dde1' },
    harbour: { gaps: [[0.35, 0.62], [3.6, 0.42]], seat: '#1f7f8c', seat2: '#eef0ec', back: 'sea', steel: '#f1f3f2' },
    mound: { gaps: [[2.9, 0.85], [0.1, 0.8]], seat: '#8c2f34', seat2: '#e9e2d0', back: 'trees', steel: '#e6e3da' },
    fort: { gaps: [[2.3, 0.45]], seat: '#c8742f', seat2: '#e9dcc0', back: 'desert', steel: '#e8dcc6' },
    national: { gaps: [], seat: '#2d6b45', seat2: '#efeee6', back: 'city', steel: '#e2e6e4' },
    mountain: { gaps: [[2.75, 0.75], [5.6, 0.4]], seat: '#5a4b86', seat2: '#e7e5ee', back: 'hills', steel: '#e4e7ea' },
  };
  const angd = (a, b) => Math.abs(((a - b + Math.PI) % TAU + TAU) % TAU - Math.PI);
  const inGap = (L, th, m) => L.gaps.some((g) => angd(th, g[0]) < g[1] + (m || 0));

  function builder() {
    const pos = [], nor = [], col = [], uv = [], idx = [];
    const c = new THREE.Color();
    return {
      // one quad: four corners [x,y,z], a normal, a shade per corner, and texture coordinates
      quad(p, n, sh, t, tint) {
        const k = pos.length / 3; c.set(tint || '#fff');
        for (let i = 0; i < 4; i++) { pos.push(...p[i]); nor.push(...n); const s = sh[i]; col.push(c.r * s, c.g * s, c.b * s); uv.push(...(t ? t[i] : [0, 0])); }
        // wind it to face the way its normal points, or two-sided lighting would turn the normal round
        const a = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], b = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
        const f = (a[1] * b[2] - a[2] * b[1]) * n[0] + (a[2] * b[0] - a[0] * b[2]) * n[1] + (a[0] * b[1] - a[1] * b[0]) * n[2];
        if (f >= 0) idx.push(k, k + 1, k + 2, k, k + 2, k + 3); else idx.push(k, k + 2, k + 1, k, k + 3, k + 2);
      },
      mesh(mat) {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
        g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx);
        const m = new THREE.Mesh(g, mat); m.matrixAutoUpdate = false; return m;
      },
    };
  }

  function build(key, A, B, T) {
    const L = LAYOUT[key] || LAYOUT.standard, G = new THREE.Group();
    const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ vertexColors: true, roughness: 0.92, metalness: 0, side: THREE.DoubleSide }, o));
    const conc = builder(), seats = builder(), glass = builder(), ribbon = builder(), roof = builder(), dark = builder();
    const N = 168, P = (th, d, y) => [(A + d) * Math.cos(th), y, (B + d) * Math.sin(th)];
    let arc = 0;
    // the angle steps land exactly on the edges of the gaps
    const ths = []; for (let i = 0; i <= N; i++) ths.push(i / N * TAU);
    for (const g of L.gaps) for (const s of [-1, 1]) { const e = ((g[0] + s * g[1]) % TAU + TAU) % TAU; let b = 0; for (let i = 1; i < N; i++) if (Math.abs(ths[i] - e) < Math.abs(ths[b] - e)) b = i; ths[b] = e; }
    const band = (B_, t0, t1, d0, y0, d1, y1, s0, s1, tint, u) => {
      const m = (t0 + t1) / 2, ox = Math.cos(m), oz = Math.sin(m), dd = d1 - d0, dy = y1 - y0, l = Math.hypot(dd, dy) || 1;
      // facing in towards the middle and up
      let n = [-dy / l * ox, dd / l, -dy / l * oz]; if (dd < 0 || (dd === 0 && dy < 0)) n = [-n[0], -n[1], -n[2]];
      B_.quad([P(t0, d0, y0), P(t1, d0, y0), P(t1, d1, y1), P(t0, d1, y1)], n, [s0, s0, s1, s1], u && [[u[0], 0], [u[1], 0], [u[1], 1], [u[0], 1]], tint);
    };
    const tier = (T0, t0, t1, rows, ao, u0, u1) => {
      const dd = (T0.d1 - T0.d0) / T0.rows, dy = (T0.y1 - T0.y0) / T0.rows;
      for (let r = 0; r < rows; r++) {
        const d = T0.d0 + dd * r, y = T0.y0 + dy * r - 0.32, k = ao(r / T0.rows);
        band(conc, t0, t1, d, y - dy, d, y, 0.42 * k, 0.8 * k, '#b4b3ac');              // riser
        band(conc, t0, t1, d, y, d + dd, y, 0.85 * k, 0.45 * k, '#b4b3ac');             // tread
        const block = Math.floor(((t0 + t1) / 2) / TAU * AISLES);
        band(seats, t0, t1, d + dd * 0.62, y + 0.06, d + dd * 0.70, y + 0.86, 0.6 * k, 1.0 * k, (block % 5 === 2) ? L.seat2 : L.seat, [u0 / 0.52, u1 / 0.52]);
      }
    };
    for (let i = 0; i < N; i++) {
      const t0 = ths[i], t1 = ths[i + 1], tm = (t0 + t1) / 2, len = Math.hypot((A + 15) * (Math.cos(t1) - Math.cos(t0)), (B + 15) * (Math.sin(t1) - Math.sin(t0)));
      const u0 = arc, u1 = arc + len; arc = u1;
      const gap = inGap(L, tm);
      band(conc, t0, t1, 4.75, 0.0, 6.5, 0.0, 0.5, 0.4, '#8d9088');                      // the track behind the boards
      band(conc, t0, t1, 6.5, 0.0, 6.5, 1.65, 0.35, 0.8, '#39434b');
      band(conc, t0, t1, 6.5, 1.65, 7.1, 1.65, 0.8, 0.6, '#c9c8c0');
      tier(LO, t0, t1, gap ? LOWROWS : LO.rows, gap ? () => 1 : (x) => 1 - 0.62 * Math.pow(Math.max(0, (x - 0.45) / 0.55), 1.3), u0, u1);
      if (gap) {
        const d = LO.d0 + (LO.d1 - LO.d0) * LOWROWS / LO.rows, y = LO.y0 + (LO.y1 - LO.y0) * LOWROWS / LO.rows - 0.32;
        band(conc, t0, t1, d, y, d + 3.2, y, 0.9, 0.9, '#bdbcb4'); band(conc, t0, t1, d + 3.2, y, d + 3.2, y + 1.1, 0.7, 0.9, L.steel); band(conc, t0, t1, d + 3.3, y + 1.1, d + 3.3, 0, 0.7, 0.5, '#a5a69f');
        continue;
      }
      // the middle: a dark concourse, boxes behind glass, a run of screens, and the lip of the tier above
      band(dark, t0, t1, 24.9, 11.6, 24.9, 12.9, 0.35, 0.2, '#30383f');
      band(glass, t0, t1, 24.7, 12.8, 24.7, 14.9, 1, 1, '#ffffff', [u0 / 3.2, u1 / 3.2]);
      band(conc, t0, t1, 24.4, 12.55, 24.4, 12.85, 0.9, 0.9, L.steel);
      band(conc, t0, t1, 21.4, 14.75, 24.8, 14.9, 0.3, 0.22, '#8d918f');                  // soffit over the back rows
      band(ribbon, t0, t1, 21.4, 14.85, 21.4, 16.05, 1, 1, '#ffffff', [u0 / 46, u1 / 46]);
      band(conc, t0, t1, 21.35, 16.05, 25.6, 16.05, 0.9, 0.55, '#c3c2ba');
      band(conc, t0, t1, 21.3, 16.05, 21.3, 16.25, 1, 1, L.steel);
      tier(HI, t0, t1, HI.rows, (x) => 0.92 - 0.55 * Math.pow(x, 1.2), u0, u1);
      band(dark, t0, t1, 43, 30.2, 43.2, 37.5, 0.5, 0.18, '#59636a');
      band(conc, t0, t1, 46.8, 37.4, 46.8, 0, 0.9, 0.5, L.steel);
      // roof: a thin wing, pale on top, ribbed and dim beneath, with a deep front edge
      const uu = [u0 / 3.1, u1 / 3.1];
      band(roof, t0, t1, ROOF.in, ROOF.yIn, ROOF.out, ROOF.yOut, 0.30, 0.20, '#b9c0c4', uu);
      band(conc, t0, t1, ROOF.in, ROOF.yIn + 1.3, ROOF.out, ROOF.yOut + 0.8, 1, 0.9, L.steel);
      band(conc, t0, t1, ROOF.in - 0.05, ROOF.yIn - 0.1, ROOF.in - 0.05, ROOF.yIn + 1.35, 0.85, 1, L.steel);
    }
    // close off the ends of the big stands where they meet a gap
    for (const g of L.gaps) for (const s of [-1, 1]) {
      const th = g[0] + s * g[1], n = [s * Math.sin(th), 0, -s * Math.cos(th)];
      const cap = (pts, sh, tint) => conc.quad(pts.map((p) => P(th, p[0], p[1])), n, sh, null, tint);
      cap([[16.2, 0], [46.8, 0], [46.8, 12.3], [24.6, 12.3]], [0.5, 0.5, 0.8, 0.8], '#b9b8b0'); cap([[21.4, 14.8], [46.8, 14.8], [46.8, 37], [43, 31]], [0.7, 0.6, 0.9, 0.9], '#c6c5bd');
      cap([[24.6, 12.3], [46.8, 12.3], [46.8, 14.8], [24.6, 14.8]], [0.6, 0.6, 0.6, 0.6], '#6d757a');
    }
    G.add(conc.mesh(std({ roughness: 0.95 })), dark.mesh(std({ roughness: 1 })));
    G.add(seats.mesh(std({ map: T.seat, alphaTest: 0.4, roughness: 0.55 })));
    const gm = std({ color: '#ffffff', map: T.glass, roughness: 0.18, metalness: 0.2, emissive: '#ffe2b0', emissiveMap: T.glassGlow, emissiveIntensity: 0.5 }); G.add(glass.mesh(gm));
    G.add(ribbon.mesh(T.ribbonMat));
    G.add(roof.mesh(std({ map: T.rib, roughness: 0.7 })));

    // instances: stair flights, tunnels, roof trusses, columns, lamps
    const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), s3 = new THREE.Vector3(), one = new THREE.Vector3(1, 1, 1);
    const inst = (geo, mat, list) => { const im = new THREE.InstancedMesh(geo, mat, list.length); list.forEach((m, i) => im.setMatrixAt(i, m)); im.computeBoundingSphere(); im.matrixAutoUpdate = false; G.add(im); return im; };
    const place = (th, d, y, tilt, sx, sy, sz) => { const p = P(th, d, y); e.set(tilt || 0, Math.atan2(-Math.cos(th) * (B + d), -Math.sin(th) * (A + d)) , 0, 'YXZ'); return m4.clone().compose(v.set(p[0], p[1], p[2]), q.setFromEuler(e), s3.set(sx || 1, sy || 1, sz || 1)); };
    const box = new THREE.BoxGeometry(1, 1, 1), plain = (c, r, m) => new THREE.MeshStandardMaterial({ color: c, roughness: r === undefined ? 0.9 : r, metalness: m || 0 });
    const stairs = [], mouths = [], frames = [];
    const slopeL = Math.hypot(LO.d1 - LO.d0, LO.y1 - LO.y0), aL = Math.atan2(LO.y1 - LO.y0, LO.d1 - LO.d0), slopeH = Math.hypot(HI.d1 - HI.d0, HI.y1 - HI.y0), aH = Math.atan2(HI.y1 - HI.y0, HI.d1 - HI.d0);
    for (let i = 0; i < AISLES; i++) {
      const th = i / AISLES * TAU, gap = inGap(L, th, 0.02), k = gap ? LOWROWS / LO.rows : 1;
      stairs.push(place(th, LO.d0 + (LO.d1 - LO.d0) * k / 2, LO.y0 + (LO.y1 - LO.y0) * k / 2 - 0.22, aL, 1.25, 0.16, slopeL * k));
      if (!gap) {
        stairs.push(place(th, (HI.d0 + HI.d1) / 2, (HI.y0 + HI.y1) / 2 - 0.22, aH, 1.25, 0.16, slopeH));
        if (i % 2) { mouths.push(place(th, 15.3, 6.75, 0, 2.3, 1.9, 1.4)); frames.push(place(th, 15.5, 7.8, 0, 2.9, 0.2, 2.0)); }
      }
    }
    inst(box, new THREE.MeshStandardMaterial({ map: T.stair, roughness: 0.95 }), stairs);
    inst(box, plain('#0c0f12', 1), mouths); inst(box, plain(L.steel, 0.8), frames);
    const beams = [], cols = [], lamps = [], NT = 72, wing = Math.hypot(ROOF.out - ROOF.in, ROOF.yIn - ROOF.yOut), aR = -Math.atan2(ROOF.yIn - ROOF.yOut, ROOF.out - ROOF.in);
    for (let i = 0; i < NT; i++) {
      const th = (i + 0.5) / NT * TAU; if (inGap(L, th, 0.03)) continue;
      beams.push(place(th, (ROOF.in + ROOF.out) / 2, (ROOF.yIn + ROOF.yOut) / 2 - 0.45, aR, 0.28, 0.8, wing));
      if (i % 2 === 0) { cols.push(place(th, 43.4, 26, 0, 0.5, 24, 0.5)); cols.push(place(th, 24.2, 13.7, 0, 0.35, 2.4, 0.35)); }
      for (let k = -1; k <= 1; k++) lamps.push(place(th + k * 0.018, ROOF.in + 0.35, ROOF.yIn - 0.45, 0.55, 1.0, 0.55, 0.12));
    }
    if (beams.length) { inst(box, plain('#aab2b7', 0.6, 0.3), beams); inst(box, plain('#c4c9cc', 0.7), cols); }
    const lampMat = T.lampMat; if (lamps.length) inst(box, lampMat, lamps);

    // trees behind the open terraces, and a skyline all round
    let seed = 91; const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
    const crowns = [], trunks = [];
    for (const g of L.gaps) { const n = Math.round(g[1] * (L.back === 'desert' ? 16 : 46)); for (let i = 0; i < n; i++) {
      const th = g[0] + (rnd() * 2 - 1) * g[1] * 0.98, d = 26 + rnd() * 34, h = 7 + rnd() * 8;
      trunks.push(place(th, d, h * 0.3, 0, 0.5, h * 0.6, 0.5));
      for (let k = 0; k < 13; k++) { const up = rnd(); crowns.push(place(th + (rnd() - 0.5) * 0.062 * (1.15 - up), d + (rnd() - 0.5) * 5 * (1.15 - up), h * (0.42 + up * 0.58), rnd() * 6, 1.0 + rnd() * 1.5, 0.9 + rnd() * 1.1, 1.0 + rnd() * 1.5)); } } }
    if (crowns.length) { inst(T.leafGeo, T.leafMat, crowns); inst(box, plain('#4a3b2c', 1), trunks); }
    const sky = new THREE.Mesh(new THREE.CylinderGeometry(620, 620, 130, 96, 1, true), new THREE.MeshBasicMaterial({ map: T.skyline(L.back), transparent: true, side: THREE.BackSide, depthWrite: false, color: '#ffffff' }));
    sky.position.y = 52; sky.renderOrder = -5; G.add(sky);
    const plainG = new THREE.Mesh(new THREE.RingGeometry(1, 1, 64, 1), new THREE.MeshStandardMaterial({ color: L.back === 'sea' ? '#3c6f86' : L.back === 'desert' ? '#a98f66' : '#6d7c56', roughness: L.back === 'sea' ? 0.35 : 1 }));
    plainG.geometry = new THREE.RingGeometry(A + 17, 660, 64, 1); plainG.rotation.x = -Math.PI / 2; plainG.position.y = -0.12; G.add(plainG);
    G.userData = { skyline: sky, glass: gm, plain: plainG };
    return { group: G, layout: L };
  }

  // is this seat taken out: by an aisle, a tunnel, a sight screen, a big screen, or because the stand stops there
  function seatFree(L, A, B, screens) {
    return (th, tier, row, x, z, y) => {
      const f = th / TAU * AISLES, near = Math.abs(f - Math.round(f)) / AISLES * TAU * Math.hypot(x, z);
      if (near < 0.85) return false;
      const gap = inGap(L, th, 0.004);
      if (gap && (tier === 1 || row >= LOWROWS)) return false;
      if (tier === 0) {
        if (!gap && Math.round(f) % 2 && near < 1.75 && row >= 7 && row <= 13) return false;
        if (Math.abs(x) < 8.3 && y < 8.4) return false;
      }
      for (const s of screens) { const a = Math.atan2(z / B, x / A); if (angd(a, s.th) < s.half && (tier === 1 ? row < 17 : gap && row > 5)) return false; }
      return true;
    };
  }
  CK.Stadium = { build, seatFree, LAYOUT, LO, HI, ROOF, inGap };
})(window.CK = window.CK || {});
