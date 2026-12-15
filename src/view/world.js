// The ground: sky, outfield, pitch, rope, stands, floodlights, scoreboards, wickets.
(function (CK) {
  'use strict';
  const F = CK.F;
  const A = F.BOUND_A, B = F.BOUND_B;

  function canvasTex(w, h, draw) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    draw(c.getContext('2d'), w, h);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  }
  function rnd(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }

  // A band that follows the boundary ellipse, from (a0,b0,y0) to (a1,b1,y1).
  function ringStrip(a0, b0, y0, a1, b1, y1, n, uRep) {
    const pos = [], uv = [], idx = [];
    for (let i = 0; i <= n; i++) {
      const th = (i / n) * Math.PI * 2, c = Math.cos(th), s = Math.sin(th);
      pos.push(a0 * c, y0, b0 * s, a1 * c, y1, b1 * s);
      uv.push((i / n) * uRep, 0, (i / n) * uRep, 1);
      if (i < n) { const k = i * 2; idx.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }

  // Invented sponsors (any likeness to a real company is an accident) for the boards, the rope and the outfield.
  const SPONSORS = ['KESTREL AIR', 'NORDVIK', 'ZAPPO COLA', 'AURUM BANK', 'TERRA TYRES', 'VOLTA', 'BLUE HERON', 'MERIDIAN', 'KITE MOBILE', 'SOLARA'];
  CK.SPONSORS = SPONSORS;
  const FONT = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
  // how the groundsman has cut it: 'stripes', 'checks', 'diamonds' or 'rings'
  function paintGrass(g, w, h, mow, logo) {
    {
      const sc = w / 200, cx = w / 2, cy = h / 2;        // 200 m across
      g.fillStyle = '#2c7038'; g.fillRect(0, 0, w, h);
      // mown stripes inside the rope
      g.save();
      g.beginPath(); g.ellipse(cx, cy, (A + 1.5) * sc, (B + 1.5) * sc, 0, 0, Math.PI * 2); g.clip();
      const LIGHT = '#3f9349', DARK = '#337b3e';
      g.fillStyle = DARK; g.fillRect(0, 0, w, h);
      if (mow === 'rings') {
        for (let r = 84, i = 0; r > 0; r -= 6, i++) { g.fillStyle = i % 2 ? LIGHT : DARK; g.beginPath(); g.ellipse(cx, cy, r * sc, r * sc * B / A, 0, 0, Math.PI * 2); g.fill(); }
      } else {
        const sw = (mow === 'stripes' ? 6 : 7.5) * sc;
        g.save(); g.translate(cx, cy); if (mow === 'diamonds') g.rotate(Math.PI / 4);
        g.fillStyle = LIGHT;
        for (let i = -24; i < 24; i++) for (let j = -24; j < 24; j++) {
          if (mow === 'stripes') { if (j === 0 && (i & 1)) g.fillRect(i * sw + sw / 2 - sw, -h, sw + 1, h * 2); }
          else if ((i + j) & 1) g.fillRect(i * sw - sw / 2, j * sw - sw / 2, sw + 1, sw + 1);
        }
        g.restore();
      }
      // the sponsor's name painted on the outfield at each end, stretched so that it reads from the far end's cameras
      if (logo) {
        g.save(); g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 ' + Math.round(5.2 * sc) + 'px ' + FONT;
        for (const end of [1, -1]) {
          g.save(); g.translate(cx, cy + end * 41 * sc); g.scale(1, 2.6); if (end > 0) g.rotate(Math.PI);
          g.globalAlpha = 0.82; g.fillStyle = '#f4f6ee'; g.fillText(logo, 0, 0);
          g.restore();
        }
        g.restore();
      }
      // the square
      g.fillStyle = '#5b9a57'; g.fillRect(cx - 13 * sc, cy - 13.5 * sc, 26 * sc, 27 * sc);
      const tones = ['#7fa864', '#8eae68', '#a3b673', '#8eae68', '#7fa864'];
      for (let i = 0; i < 5; i++) { if (i === 2) continue; g.fillStyle = tones[i]; g.fillRect(cx + (i - 2.5) * 3.6 * sc + 0.3 * sc, cy - 11.6 * sc, 3.0 * sc, 23.2 * sc); }
      // 30-yard circle markers
      g.fillStyle = 'rgba(255,255,255,0.85)';
      const dot = (x, z) => { g.beginPath(); g.arc(cx + x * sc, cy + z * sc, 0.16 * sc + 0.6, 0, Math.PI * 2); g.fill(); };
      for (let z = -8; z <= 8; z += 4) { dot(27.43, z); dot(-27.43, z); }
      for (let i = 0; i < 40; i++) {
        const a = (i / 40) * Math.PI * 2;
        const x = 27.43 * Math.cos(a), z0 = 27.43 * Math.sin(a);
        dot(x, z0 + (z0 >= 0 ? 10.06 : -10.06));
      }
      g.restore();
      // grain
      const r = rnd(7);
      for (let i = 0; i < 90000; i++) {
        g.fillStyle = r() > 0.5 ? 'rgba(255,255,200,0.045)' : 'rgba(0,30,0,0.06)';
        g.fillRect(r() * w, r() * h, 1 + r() * 2.5, 1 + r() * 2.5);
      }
    }
  }
  function grassTexture() { return canvasTex(2048, 2048, (g, w, h) => paintGrass(g, w, h, 'stripes', SPONSORS[0])); }

  function pitchTexture(kind) {
    const base = kind === 'green' ? '#b9b77d' : kind === 'dusty' ? '#c9ab78' : '#cdb986';
    return canvasTex(256, 2048, (g, w, h) => {
      const sx = w / 3.05, sz = h / 23.2, cx = w / 2, cz = h / 2;
      g.fillStyle = base; g.fillRect(0, 0, w, h);
      const r = rnd(kind === 'green' ? 11 : kind === 'dusty' ? 23 : 5);
      for (let i = 0; i < 16000; i++) {
        g.fillStyle = r() > 0.5 ? 'rgba(255,245,210,0.07)' : 'rgba(70,50,20,0.07)';
        g.fillRect(r() * w, r() * h, 1 + r() * 3, 1 + r() * 5);
      }
      if (kind === 'green') { for (let i = 0; i < 5000; i++) { g.fillStyle = 'rgba(70,130,60,0.10)'; g.fillRect(r() * w, r() * h, 2, 2 + r() * 6); } }
      if (kind === 'dusty') { for (let i = 0; i < 60; i++) { g.strokeStyle = 'rgba(90,60,30,0.25)'; g.lineWidth = 1; g.beginPath(); const x = r() * w, y = r() * h; g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 30, y + (r() - 0.5) * 40); g.stroke(); } }
      // worn patches on a length and in the footmarks
      for (const s of [-1, 1]) {
        const gr = g.createRadialGradient(cx, cz + s * 4.6 * sz, 2, cx, cz + s * 4.6 * sz, 2.2 * sz);
        gr.addColorStop(0, 'rgba(120,95,55,0.20)'); gr.addColorStop(1, 'rgba(120,95,55,0)');
        g.fillStyle = gr; g.fillRect(0, cz + s * 4.6 * sz - 2.4 * sz, w, 4.8 * sz);
        g.fillStyle = 'rgba(95,75,45,0.22)';
        g.beginPath(); g.ellipse(cx + 0.55 * sx, cz + s * 8.9 * sz, 0.22 * sx, 0.55 * sz, 0, 0, Math.PI * 2); g.fill();
        g.beginPath(); g.ellipse(cx - 0.55 * sx, cz + s * 8.9 * sz, 0.22 * sx, 0.55 * sz, 0, 0, Math.PI * 2); g.fill();
      }
      // creases
      g.fillStyle = '#f6f4ea';
      const lw = 0.05;
      const hline = (z, x0, x1) => g.fillRect(cx + x0 * sx, cz + z * sz - lw * sz / 2, (x1 - x0) * sx, Math.max(2, lw * sz));
      const vline = (x, z0, z1) => g.fillRect(cx + x * sx - Math.max(1, lw * sx / 2), cz + z0 * sz, Math.max(2, lw * sx), (z1 - z0) * sz);
      for (const s of [-1, 1]) {
        hline(s * 8.84, -1.525, 1.525);             // popping crease
        hline(s * 10.06, -1.32, 1.32);              // bowling crease
        vline(-1.32, Math.min(s * 8.84, s * 11.5), Math.max(s * 8.84, s * 11.5));
        vline(1.32, Math.min(s * 8.84, s * 11.5), Math.max(s * 8.84, s * 11.5));
        vline(-0.89, Math.min(s * 8.84, s * 9.3), Math.max(s * 8.84, s * 9.3));     // wide guides
        vline(0.89, Math.min(s * 8.84, s * 9.3), Math.max(s * 8.84, s * 9.3));
      }
    });
  }

  function crowdTexture() {
    return canvasTex(1024, 512, (g, w, h) => {
      g.fillStyle = '#22303a'; g.fillRect(0, 0, w, h);
      const r = rnd(99);
      const shirts = ['#e9e4d6', '#d9483b', '#2f6fb4', '#f0c53a', '#3a9a5a', '#e8e8f0', '#8a4fa8', '#f08a3c', '#1d2330', '#c9d2dc', '#e06a8a', '#58b8c9'];
      const skins = ['#e2b490', '#c08a5e', '#8e5f3d', '#f0c8a8', '#6f4a31'];
      for (let row = 0; row < 26; row++) {
        const y = 10 + row * 19;
        g.fillStyle = row % 2 ? '#2a3944' : '#263540'; g.fillRect(0, y + 9, w, 10);
        for (let x = 3 + (row % 2) * 6; x < w - 6; x += 12) {
          if (r() < 0.09) continue;                         // an empty seat
          g.fillStyle = shirts[Math.floor(r() * shirts.length)];
          g.fillRect(x, y + 3, 9, 11);
          g.fillStyle = skins[Math.floor(r() * skins.length)];
          g.fillRect(x + 2, y - 3, 5, 6);
        }
      }
    });
  }

  function boardsTexture() {
    return canvasTex(2048, 64, (g, w, h) => {
      const words = [SPONSORS[0], 'HOWZAT', SPONSORS[3], SPONSORS[1], 'TOP OF OFF', SPONSORS[2], SPONSORS[5], SPONSORS[4]];
      const cols = [['#b3261e', '#f3efe2'], ['#10231c', '#e9c46a'], ['#f3efe2', '#10231c'], ['#1d4e89', '#f3efe2'], ['#e9c46a', '#10231c'], ['#2a6f4f', '#f3efe2'], ['#f3efe2', '#b3261e'], ['#22303a', '#e9c46a']];
      const pw = w / words.length;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      for (let i = 0; i < words.length; i++) {
        g.fillStyle = cols[i][0]; g.fillRect(i * pw, 0, pw, h);
        g.fillStyle = cols[i][1]; g.font = '700 34px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
        g.fillText(words[i], i * pw + pw / 2, h / 2 + 2);
        g.fillStyle = 'rgba(0,0,0,0.25)'; g.fillRect(i * pw, 0, 3, h);
      }
    });
  }

  // the perimeter screens when something has happened: one word, over and over
  function paintFlash(g, w, h, word, bg, fg) {
    g.fillStyle = bg; g.fillRect(0, 0, w, h);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = fg; g.font = '900 46px ' + FONT;
    const n = 8, pw = w / n;
    for (let i = 0; i < n; i++) { g.fillText(word, i * pw + pw / 2, h / 2 + 3); g.fillStyle = fg; }
  }
  // triangular cushions along the rope, in the sponsors' colours
  function cushionTexture() {
    return canvasTex(1024, 32, (g, w, h) => {
      const cols = [['#f4f1e6', '#b3261e'], ['#1d4e89', '#f4f1e6'], ['#e9c46a', '#10231c'], ['#f4f1e6', '#1d4e89']];
      const n = 8, pw = w / n;
      g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '800 20px ' + FONT;
      for (let i = 0; i < n; i++) {
        const c = cols[i % cols.length];
        g.fillStyle = c[0]; g.fillRect(i * pw, 0, pw, h);
        g.fillStyle = c[1]; g.fillText(SPONSORS[(i * 3 + 1) % SPONSORS.length], i * pw + pw / 2, h / 2 + 1);
        g.fillStyle = 'rgba(0,0,0,0.3)'; g.fillRect(i * pw, 0, 2, h);
      }
    });
  }

  function blobTexture() {
    return canvasTex(64, 64, (g, w, h) => {
      const gr = g.createRadialGradient(32, 32, 2, 32, 32, 31);
      gr.addColorStop(0, 'rgba(0,0,0,0.9)'); gr.addColorStop(0.55, 'rgba(0,0,0,0.55)'); gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr; g.fillRect(0, 0, w, h);
    });
  }

  function makeWicket(mats) {
    const g = new THREE.Group();
    const stumps = [], bails = [];
    const sg = new THREE.CylinderGeometry(0.019, 0.019, F.STUMP_H, 8);
    for (const x of [-0.095, 0, 0.095]) {
      const piv = new THREE.Group();                   // pivot at the foot of the stump so it can topple
      piv.position.set(x, 0, 0);
      const m = new THREE.Mesh(sg, mats.stump);
      m.position.y = F.STUMP_H / 2;
      piv.add(m); g.add(piv);
      stumps.push({ piv, rx: 0, rz: 0, tx: 0, tz: 0 });
    }
    const bg = new THREE.CylinderGeometry(0.011, 0.011, 0.105, 6);
    for (const x of [-0.0475, 0.0475]) {
      const m = new THREE.Mesh(bg, mats.stump);
      m.rotation.z = Math.PI / 2; m.position.set(x, F.STUMP_H + 0.012, 0);
      g.add(m);
      bails.push({ m, home: m.position.clone(), v: new THREE.Vector3(), on: true, spin: 0 });
    }
    return { g, stumps, bails, broken: false };
  }
  function breakWicket(w, dirZ, force, rng) {
    if (w.broken) return;
    w.broken = true;
    const f = Math.min(1, 0.45 + force / 30);
    for (const s of w.stumps) { s.tx = dirZ * (0.25 + rng() * 0.9) * f; s.tz = (rng() - 0.5) * 0.9 * f; }
    for (const b of w.bails) { b.on = false; b.v.set((rng() - 0.5) * 2.5, 2.2 + rng() * 2.2 * f, dirZ * (1 + rng() * 3) * f); b.spin = 8 + rng() * 14; }
  }
  function resetWicket(w) {
    w.broken = false;
    for (const s of w.stumps) { s.rx = s.rz = s.tx = s.tz = 0; s.piv.rotation.set(0, 0, 0); }
    for (const b of w.bails) { b.on = true; b.m.position.copy(b.home); b.m.rotation.set(0, 0, Math.PI / 2); b.v.set(0, 0, 0); }
  }
  function updateWicket(w, dt) {
    if (!w.broken) return;
    const k = 1 - Math.exp(-12 * dt);
    for (const s of w.stumps) { s.rx += (s.tx - s.rx) * k; s.rz += (s.tz - s.rz) * k; s.piv.rotation.set(s.rx, 0, s.rz); }
    for (const b of w.bails) {
      if (b.on) continue;
      b.v.y -= 9.81 * dt;
      b.m.position.addScaledVector(b.v, dt);
      b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * 0.6 * dt;
      if (b.m.position.y < 0.012) { b.m.position.y = 0.012; b.v.set(b.v.x * 0.4, Math.abs(b.v.y) * 0.25, b.v.z * 0.4); b.spin *= 0.5; if (Math.abs(b.v.y) < 0.4) { b.v.set(0, 0, 0); b.spin = 0; } }
    }
  }

  function create(canvas, pitchKind) {
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    const scene = new THREE.Scene();
    scene.fog = new THREE.Fog('#c6dcf2', 220, 1100);
    const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.3, 2400);

    // light
    const sunDir = new THREE.Vector3(-0.5, 0.78, 0.38).normalize();
    const hemi = new THREE.HemisphereLight('#dcecff', '#4b6a3a', 1.55);
    scene.add(hemi);
    const sun = new THREE.DirectionalLight('#fff3d8', 2.5);
    sun.position.copy(sunDir).multiplyScalar(200);
    scene.add(sun, sun.target);
    // real shadows, over the part of the ground the camera is looking at
    const lightDir = sunDir.clone();
    let shadowsOn = true, sx = 0, sz = 0, sr = 30;
    sun.castShadow = true; sun.shadow.mapSize.set(2048, 2048); sun.shadow.bias = -0.0005; sun.shadow.normalBias = 0.03; sun.shadow.radius = 2.5;
    function focusShadow(x, z, radius) {
      if (!shadowsOn) return;
      // move in whole texels so the edges do not crawl as the camera pans
      const r = Math.min(95, Math.max(9, radius)), step = (2 * r) / 2048 * 4;
      sr = r; sx = Math.round(x / step) * step; sz = Math.round(z / step) * step;
      sun.target.position.set(sx, 0, sz);
      sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position);
      const c = sun.shadow.camera;
      if (c.right !== r) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 20; c.far = 320; c.updateProjectionMatrix(); }
    }
    const shadowAt = (x, z) => shadowsOn && Math.abs(x - sx) < sr * 0.92 && Math.abs(z - sz) < sr * 0.92;
    function setShadows(on) { shadowsOn = !!on; sun.castShadow = shadowsOn; }

    // sky
    const skyG = new THREE.SphereGeometry(1800, 32, 16);
    const col = [], top = new THREE.Color('#2a6fd6'), mid = new THREE.Color('#8fbfee'), hor = new THREE.Color('#dbe9f6'), c = new THREE.Color();
    const sp = skyG.attributes.position;
    for (let i = 0; i < sp.count; i++) {
      const y = Math.max(0, sp.getY(i) / 1800);
      if (y < 0.22) c.copy(hor).lerp(mid, y / 0.22); else c.copy(mid).lerp(top, Math.min(1, (y - 0.22) / 0.6));
      col.push(c.r, c.g, c.b);
    }
    skyG.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
    function paintSky(t, m, h) {
      const T = new THREE.Color(t), M = new THREE.Color(m), Hc = new THREE.Color(h), ca = skyG.attributes.color;
      for (let i = 0; i < sp.count; i++) {
        const y = Math.max(0, sp.getY(i) / 1800);
        if (y < 0.22) c.copy(Hc).lerp(M, y / 0.22); else c.copy(M).lerp(T, Math.min(1, (y - 0.22) / 0.6));
        ca.setXYZ(i, c.r, c.g, c.b);
      }
      ca.needsUpdate = true;
    }
    scene.add(new THREE.Mesh(skyG, new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.BackSide, fog: false, depthWrite: false })));
    const puff = canvasTex(256, 128, (g, w, h) => {
      const r = rnd(41);
      for (let i = 0; i < 26; i++) {
        const x = 40 + r() * 176, y = 46 + r() * 40, rad = 18 + r() * 30;
        const gr = g.createRadialGradient(x, y, 1, x, y, rad);
        gr.addColorStop(0, 'rgba(255,255,255,0.55)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr; g.fillRect(0, 0, w, h);
      }
    });
    const cr = rnd(5), clouds = [];
    for (let i = 0; i < 22; i++) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puff, fog: false, transparent: true, opacity: 0.75 + cr() * 0.2, depthWrite: false }));
      s.userData.op = s.material.opacity; s.userData.extra = i >= 12; s.visible = i < 12; clouds.push(s);
      const a = cr() * Math.PI * 2, rad = 900 + cr() * 500;
      s.position.set(Math.cos(a) * rad, 260 + cr() * 420, Math.sin(a) * rad);
      const sc = 380 + cr() * 420; s.scale.set(sc, sc * 0.42, 1);
      scene.add(s);
    }

    // outfield
    const lam = (o) => new THREE.MeshLambertMaterial(o);
    const ground = new THREE.Mesh(new THREE.CircleGeometry(100, 72), lam({ map: grassTexture() }));
    ground.rotation.x = -Math.PI / 2;
    // everything from the outfield out is in one group, stretched to the size of the ground being played on
    const stadium = new THREE.Group(); scene.add(stadium);
    stadium.add(ground);
    const apron = new THREE.Mesh(new THREE.RingGeometry(99, 600, 48), lam({ color: '#6f7a70' }));
    apron.rotation.x = -Math.PI / 2; apron.position.y = -0.05;
    stadium.add(apron);

    // pitch
    const pitchMat = lam({ map: pitchTexture(pitchKind || 'flat') });
    const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.05, 23.2), pitchMat);
    pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.008;
    scene.add(pitch);

    // rope and boards
    const pts = [];
    for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(A * Math.cos(a), 0.11, B * Math.sin(a))); }
    stadium.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 192, 0.12, 6, true), lam({ color: '#f4f1e6' })));
    const cush = cushionTexture(); cush.wrapS = THREE.RepeatWrapping;
    stadium.add(new THREE.Mesh(ringStrip(A + 0.2, B + 0.2, 0.02, A + 0.72, B + 0.72, 0.36, 128, 10), lam({ map: cush, side: THREE.DoubleSide })));
    const bt = boardsTexture(); bt.wrapS = THREE.RepeatWrapping;
    const boardMat = new THREE.MeshBasicMaterial({ map: bt, side: THREE.DoubleSide });
    stadium.add(new THREE.Mesh(ringStrip(A + 4.6, B + 4.6, 0, A + 4.7, B + 4.7, 1.05, 128, 5), boardMat));
    const flashTex = canvasTex(2048, 64, (g, w, h) => paintFlash(g, w, h, 'FOUR', '#e9c46a', '#10231c')); flashTex.wrapS = THREE.RepeatWrapping;
    let flashT = 0, clock = 0;
    // the screens round the boundary: an event takes them over for a few seconds, flashing
    function boardsFlash(word, bg, fg, seconds) {
      const c = flashTex.image; paintFlash(c.getContext('2d'), c.width, c.height, word, bg, fg); flashTex.needsUpdate = true;
      flashT = seconds || 3;
    }

    // stands
    const ct = crowdTexture(); ct.wrapS = THREE.RepeatWrapping;
    const crowdLo = lam({ map: ct, side: THREE.DoubleSide });
    const ct2 = ct.clone(); ct2.needsUpdate = true; ct2.wrapS = THREE.RepeatWrapping;
    const crowdHi = lam({ map: ct2, side: THREE.DoubleSide });
    const concrete = lam({ color: '#b9bdb8', side: THREE.DoubleSide });
    const standMats = [crowdLo, crowdHi, concrete];
    const dark = lam({ color: '#27323a', side: THREE.DoubleSide });
    stadium.add(new THREE.Mesh(ringStrip(A + 6.5, B + 6.5, 0, A + 6.5, B + 6.5, 1.6, 96, 1), dark));
    stadium.add(new THREE.Mesh(ringStrip(A + 6.5, B + 6.5, 1.6, A + 25, B + 25, 12.5, 96, 30), crowdLo));
    stadium.add(new THREE.Mesh(ringStrip(A + 25, B + 25, 12.5, A + 25, B + 25, 16, 96, 1), lam({ color: '#e9e4d6', side: THREE.DoubleSide })));
    stadium.add(new THREE.Mesh(ringStrip(A + 25, B + 25, 16, A + 43, B + 43, 31, 96, 36), crowdHi));
    stadium.add(new THREE.Mesh(ringStrip(A + 43, B + 43, 0, A + 43, B + 43, 37, 96, 1), concrete));
    stadium.add(new THREE.Mesh(ringStrip(A + 27, B + 27, 39, A + 46, B + 46, 36, 96, 1), lam({ color: '#eef0ee', side: THREE.DoubleSide })));

    // floodlights
    const poleG = new THREE.CylinderGeometry(0.9, 1.3, 62, 8), headG = new THREE.BoxGeometry(13, 8, 1.2), heads = [], glows = [];
    const glowTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,250,1)'); gr.addColorStop(0.25, 'rgba(255,250,230,0.55)'); gr.addColorStop(1, 'rgba(255,250,230,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    for (let i = 0; i < 4; i++) {
      const a = Math.PI / 4 + i * Math.PI / 2;
      const x = (A + 50) * Math.cos(a), z = (B + 50) * Math.sin(a);
      const pole = new THREE.Mesh(poleG, lam({ color: '#8d9499' })); pole.position.set(x, 31, z); stadium.add(pole);
      const head = new THREE.Mesh(headG, new THREE.MeshBasicMaterial({ color: '#f4f6fa' }));
      head.position.set(x * 0.985, 64, z * 0.985); head.lookAt(0, 0, 0); stadium.add(head); heads.push(head);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTex, fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.position.copy(head.position).multiplyScalar(0.97); glow.scale.set(70, 70, 1); glow.visible = false; stadium.add(glow); glows.push(glow);
    }

    // sight screens and scoreboards at both ends
    const sbCanvas = document.createElement('canvas'); sbCanvas.width = 512; sbCanvas.height = 256;
    const sbTex = new THREE.CanvasTexture(sbCanvas); sbTex.colorSpace = THREE.SRGBColorSpace;
    for (const s of [-1, 1]) {
      const screen = new THREE.Mesh(new THREE.PlaneGeometry(15, 6.2), new THREE.MeshBasicMaterial({ color: '#f1efe6', side: THREE.DoubleSide }));
      screen.position.set(0, 4.2, s * (B + 6.3)); stadium.add(screen);
      const frame = new THREE.Mesh(new THREE.BoxGeometry(19.4, 10.2, 1), lam({ color: '#0d1a15' }));
      frame.position.set(s * -34, 24, s * (B + 31)); frame.lookAt(0, 6, 0); stadium.add(frame);
      const face = new THREE.Mesh(new THREE.PlaneGeometry(18, 9), new THREE.MeshBasicMaterial({ map: sbTex }));
      face.position.copy(frame.position); face.lookAt(0, 6, 0); face.translateZ(0.56); stadium.add(face);
    }
    function setScoreboard(lines) {
      const g = sbCanvas.getContext('2d');
      g.fillStyle = '#10231c'; g.fillRect(0, 0, 512, 256);
      g.strokeStyle = '#f3efe2'; g.lineWidth = 3; g.strokeRect(8, 8, 496, 240);
      g.fillStyle = '#f3efe2'; g.textBaseline = 'middle';
      g.font = '700 40px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; g.textAlign = 'left';
      g.fillText(lines[0] || '', 26, 50);
      g.textAlign = 'right'; g.font = '700 92px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
      g.fillText(lines[1] || '', 486, 128);
      g.textAlign = 'left'; g.font = '600 34px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif'; g.fillStyle = '#e9c46a';
      g.fillText(lines[2] || '', 26, 128);
      g.fillStyle = '#f3efe2'; g.font = '500 30px "Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
      g.fillText(lines[3] || '', 26, 208);
      sbTex.needsUpdate = true;
    }
    setScoreboard(['', '', '', '']);

    // everything that changes ends each over hangs off playRoot
    const playRoot = new THREE.Group();
    scene.add(playRoot);
    const mats = { stump: lam({ color: '#e8d9a8' }) };
    const wickets = [makeWicket(mats), makeWicket(mats)];
    wickets[0].g.position.set(0, 0, F.STUMP_Z);       // striker's end
    wickets[1].g.position.set(0, 0, -F.STUMP_Z);      // bowler's end
    playRoot.add(wickets[0].g, wickets[1].g);

    const blobTex = blobTexture();
    function makeBlob(rx, rz, opacity) {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial({ map: blobTex, transparent: true, depthWrite: false, opacity: opacity || 0.5 })); m.userData.op = opacity || 0.5;
      m.rotation.x = -Math.PI / 2; m.scale.set(rx * 2, rz * 2, 1); m.position.y = 0.025; m.renderOrder = 2;
      return m;
    }

    function resize() {
      const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    }
    function setPitch(kind) { const t = pitchTexture(kind); pitchMat.map.dispose(); pitchMat.map = t; pitchMat.needsUpdate = true; }

    // the people in the stands: a full lower tier of figures, and a simpler upper one
    const crowd = CK.Crowd.create(stadium, A, B, sunDir, [
      { d0: 7.1, y0: 1.95, d1: 24.6, y1: 12.25, rows: 21, detail: true },
      { d0: 25.6, y0: 16.35, d1: 42.6, y1: 30.7, rows: 20, detail: false },
    ]);

    // weather and light: 'sunny' | 'overcast' | 'hazy', and whether it is under the floodlights
    const LOOK = {
      sunny:    { sky: ['#2a6fd6', '#8fbfee', '#dbe9f6'], fog: '#c6dcf2', hemi: ['#dcecff', 1.55], sun: ['#fff3d8', 2.5], clouds: 0, cop: 1 },
      overcast: { sky: ['#5d6b78', '#97a3ad', '#c3cad0'], fog: '#b8c1c8', hemi: ['#d7dee4', 1.5], sun: ['#e6ebef', 0.95], clouds: 1, cop: 1, grey: 1 },
      hazy:     { sky: ['#7ea4c8', '#c4d2da', '#e6e1cf'], fog: '#ddd8c6', hemi: ['#ece6d6', 1.5], sun: ['#ffe7c0', 2.1], clouds: 0, cop: 0.6 },
    };
    function setConditions(weather, isNight) {
      const night_ = night = !!isNight;
      const L = LOOK[weather] || LOOK.sunny;
      if (night) {
        paintSky('#03050b', '#0a1322', weather === 'overcast' ? '#232a33' : '#1a2536');
        scene.fog.color.set('#0e1520'); hemi.color.set('#c9d6ec'); hemi.groundColor.set('#2c4026'); hemi.intensity = 0.5;
        sun.color.set('#f5f7ff'); sun.intensity = 2.3; lightDir.set(20, 200, 10).normalize(); sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position);
      } else {
        paintSky(L.sky[0], L.sky[1], L.sky[2]);
        scene.fog.color.set(L.fog); hemi.color.set(L.hemi[0]); hemi.groundColor.set('#4b6a3a'); hemi.intensity = L.hemi[1];
        sun.color.set(L.sun[0]); sun.intensity = L.sun[1]; lightDir.copy(sunDir); sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position);
        sun.shadow.radius = weather === 'overcast' ? 6 : 2.5;
      }
      if (CK.setAmbient) CK.setAmbient(night ? 0.4 : weather === 'overcast' ? 0.85 : 1);
      scene.fog.near = weather === 'hazy' && !night ? 160 : 220;
      for (const s of clouds) {
        s.visible = !s.userData.extra || !!L.clouds;
        s.material.opacity = s.userData.op * (night ? 0.12 : L.cop) ;
        s.material.color.set(L.grey ? (night ? '#555' : '#c4c9cd') : '#ffffff');
      }
      for (const h of heads) h.material.color.set(night ? '#ffffff' : '#f4f6fa');
      for (const g of glows) g.visible = !!night;
      // the stands sit in the dark beyond the reach of the lights
      for (const m of standMats) { if (!m.userData.day) m.userData.day = m.color.clone(); m.color.copy(m.userData.day).multiplyScalar(night ? 0.42 : weather === 'overcast' ? 0.85 : 1); }
      crowd.setLight(night ? 0.62 : weather === 'overcast' ? 0.85 : 1);
    }

    // camera flashes going off in the stands when the crowd is on its feet
    const NF = 60, fr = rnd(77), flPos = new Float32Array(NF * 3);
    const flG = new THREE.BufferGeometry(); flG.setAttribute('position', new THREE.BufferAttribute(flPos, 3));
    const flashes = new THREE.Points(flG, new THREE.PointsMaterial({ map: glowTex, size: 5.5, sizeAttenuation: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: '#ffffff' }));
    flashes.frustumCulled = false; stadium.add(flashes);
    let night = false;
    function tick(dt) {
      clock += dt;
      // screens: the adverts drift round; an event flashes on and off
      bt.offset.x = (clock * 0.004) % 1;
      if (flashT > 0) { flashT -= dt; flashTex.offset.x = (clock * 0.05) % 1; boardMat.map = Math.sin(clock * 16) > -0.35 ? flashTex : bt; if (flashT <= 0) boardMat.map = bt; }
      // flashes: a few new ones every frame, more the louder it is
      const lvl = crowd.level || 0, n = Math.min(NF, Math.round(lvl * 46 + (night ? 1.2 : 0.25) * (fr() < 0.5 ? 1 : 0)));
      for (let i = 0; i < n; i++) {
        const a = fr() * Math.PI * 2, hi = fr() < 0.45, u = fr();
        const r = hi ? 25 + u * 18 : 6.5 + u * 18.5, y = hi ? 16 + u * 15 : 1.6 + u * 10.9;
        flPos[i * 3] = (A + r) * Math.cos(a); flPos[i * 3 + 1] = y + 1.1; flPos[i * 3 + 2] = (B + r) * Math.sin(a);
      }
      flG.attributes.position.needsUpdate = true; flG.setDrawRange(0, n);
    }
    const MOW = { standard: 'stripes', bowl: 'rings', harbour: 'diamonds', mound: 'checks', fort: 'stripes', national: 'diamonds', mountain: 'checks' };
    let cut = 'stripes|0';
    function setGround(g) {
      const key = (MOW[g.key] || 'stripes') + '|' + (CK.GROUNDS ? Math.max(0, CK.GROUNDS.indexOf(g)) : 0);
      if (key !== cut) {
        cut = key;
        const tex = ground.material.map, c = tex.image;
        paintGrass(c.getContext('2d'), c.width, c.height, MOW[g.key] || 'stripes', SPONSORS[(+key.split('|')[1] * 3) % SPONSORS.length]);
        tex.needsUpdate = true;
      }
      stadium.scale.set(g.a / A, 1, g.b / B);
      concrete.color.set(g.tint || '#b9bdb8'); if (concrete.userData.day) concrete.userData.day = concrete.color.clone();
    }

    scene.traverse((o) => { if (o.isMesh && o.material && o.material.isMeshLambertMaterial) o.receiveShadow = true; });
    for (const w of wickets) w.g.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    return { renderer, scene, camera, playRoot, wickets, sunDir, makeBlob, focusShadow, shadowAt, setShadows, tick, boardsFlash, sponsors: SPONSORS, setScoreboard, setPitch, setConditions, setGround, resize, crowd,
             breakWicket, resetWicket, updateWicket };
  }

  CK.World = { create };
})(window.CK = window.CK || {});
