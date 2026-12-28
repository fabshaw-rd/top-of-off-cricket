// Draws a running simulation: players, ball, marker, wickets and the cameras.
import * as THREE from 'three';
import { Fn, attribute, cameraProjectionMatrix, modelViewMatrix, uv, varying, vec4 } from 'three/tsl';
import * as BATS from '../core/batsmen.js';
import * as BAT from '../core/batting.js';
import * as BWL from '../core/bowlers.js';
import * as PH from '../core/physics.js';
import { F, clamp, lerp, smooth } from '../core/util.js';
import { SimK } from '../core/sim.js';
import { Arms } from './arms.js';
import { makeBall } from './ball.js';
import { Clips } from './clips.js';
import { Filmed } from './filmed.js';
import { Lens } from './gfx.js';
import { Human, makeRig } from './human.js';
import { Poses as P, newPose, copyPose, mixPose } from './rig.js';
import { SPONSORS } from './stadium.js';
import { Strokes } from './strokes.js';
import { warmGhosts } from './wear.js';

const V3 = THREE.Vector3;
const TAU = Math.PI * 2;
const SKINS = ['#dfae8c', '#d0a07a', '#b98560', '#94664a', '#6b4835'];
const UMP_Z = -12.0;

function shade(hex, k) {
  const c = new THREE.Color(hex);
  c.multiplyScalar(k);
  return '#' + c.getHexString();
}
function hash(s) { let h = 7; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }

function create(world) {
  const root = world.playRoot;
  const tmp = new V3();
  const V = { field: [], bats: [], umpire: null, flip: false, mir: 1, time: 0, sig: null, sigT: 0 };

  // ---- the jolt that goes through the camera when one is hit out of the ground. shakeTrauma (0 to 1) runs down in a straight line and is
  // gone in a quarter of a second; the picture moves by SHAKE.px of its pixels for a trauma of 1, up and down faster than side to side.
  // It turns the camera about its own two axes after everything else has aimed it, by the clock on the wall; cam.pos and cam.tgt, which
  // follow the ball, are left alone.
  const SHAKE = { time: 0.25, px: 4, x: 19, y: 24, six: 0.75, four: 0.35, middled: 0.75 }, calm = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)');
  V.shakeTrauma = 0; V.shakeFrom = 0; V.shakeT = 0;
  function jolt(w) { if (calm && calm.matches || w <= V.shakeTrauma) return; V.shakeTrauma = V.shakeFrom = w; V.shakeT = 0; }
  function shake(c, dt, ctx) {
    if (ctx.mode !== 'match' || ctx.replay) V.shakeTrauma = 0;
    if (V.shakeTrauma <= 0 || dt <= 0) return;
    const a = SHAKE.px * V.shakeTrauma * Math.SQRT1_2 * (c.fov * Math.PI / 180) / (world.renderer.domElement.clientHeight || 720), t = V.shakeT * 2 * Math.PI;
    c.rotateY(a * Math.sin(SHAKE.x * t + 0.6)); c.rotateX(a * Math.cos(SHAKE.y * t));
    V.shakeT += dt; V.shakeTrauma = Math.max(0, V.shakeFrom * (1 - V.shakeT / SHAKE.time));
  }

  // ---- ball
  const ballR = F.BALL_R * 1.6, ball = makeBall(ballR), ballG = ball.group, bw = new THREE.Vector3();
  root.add(ballG);
  // The ball turns as the engine has it turning (b.wx, b.wy, b.wz: physics.js), by the engine's clock. When it is let go its seam is where he has put it: standing
  // up straight behind the ball, at right angles to what it turns about, for a man who bowls seam up, so that it hardly seems to turn at all; wobbling a little for
  // a spinner; and coming round every way at once when he has scrambled it (b.scr)
  const spinQ = new THREE.Quaternion(), spinV = new THREE.Vector3(), seamZ = new THREE.Vector3(0, 0, 1), seamX = new THREE.Vector3(1, 0, 0), spun = { ph: null, t: 0 };
  function turnBall(b, t, ph, held) {
    const q = ball.mesh.quaternion, dt = clamp(t - spun.t, 0, 0.1), let_ = ph === 'flight' && spun.ph !== 'flight'; spun.ph = ph; spun.t = t; if (held && !let_) return;
    if (b.rolling) spinV.set(b.vz / F.BALL_R, 0, -b.vx / F.BALL_R); else spinV.set(b.wx || 0, b.wy || 0, b.wz || 0); let w = spinV.length(); if (w < 0.5) { if (!let_) return; spinV.set(-1, 0, 0); w = 1; } spinV.divideScalar(w);
    if (let_) { q.setFromUnitVectors(seamZ, spinV); q.multiply(spinQ.setFromAxisAngle(seamX, (b.scr || 0) * 1.05)); return; }
    q.premultiply(spinQ.setFromAxisAngle(spinV, w * dt)).normalize();
  }
  // Tests are played in whites with a red ball; everything else in colours with a white one
  // how the ball looks now: { shine, scuff } (ballCondition in core/match.js). Between balls
  function setBall(c) { ball.wear(c); }
  function setFormat(test) { V.whites = !!test; ball.red(test); if (world.setFormat) world.setFormat(V.whites); }
  const ballBlob = world.makeBlob(0.1, 0.1, 0.6);
  root.add(ballBlob);
  const halo = new THREE.Sprite(new THREE.SpriteMaterial({ map: (() => { const cv = document.createElement('canvas'); cv.width = cv.height = 64; const g = cv.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32); gr.addColorStop(0, 'rgba(255,255,255,0.95)'); gr.addColorStop(0.42, 'rgba(255,255,255,0.75)'); gr.addColorStop(0.62, 'rgba(255,250,235,0.22)'); gr.addColorStop(1, 'rgba(255,250,235,0)'); g.fillStyle = gr; g.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(cv); })(), transparent: true, depthWrite: false, fog: false }));
  halo.visible = false; halo.renderOrder = -1; root.add(halo);
  // the blur a fast ball leaves behind it: one tapering ribbon, always turned to the camera
  const TN = 16, tPos = new Float32Array(TN * 6), tCol = new Float32Array(TN * 8), tIdx = [], tGeo = new THREE.BufferGeometry();
  for (let i = 0; i + 1 < TN; i++) tIdx.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
  tGeo.setAttribute('position', new THREE.BufferAttribute(tPos, 3)); tGeo.setAttribute('color', new THREE.BufferAttribute(tCol, 4)); tGeo.setIndex(tIdx);
  const ribbon = new THREE.Mesh(tGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  ribbon.frustumCulled = false; ribbon.visible = false; root.add(ribbon);
  const tA = new V3(), tD = new V3(), tE = new V3();
  function drawTrail() {
    const n = trail.length / 3; ribbon.visible = n > 2; if (!ribbon.visible) return;
    tE.copy(world.camera.position); root.worldToLocal(tE);
    const c0 = ball.color, up = halo.visible ? 0.75 : 0, c = { r: c0.r + (1 - c0.r) * up, g: c0.g + (0.97 - c0.g) * up, b: c0.b + (0.9 - c0.b) * up }, wide = ballG.scale.x, a0 = halo.visible ? 0.36 : 0.26;
    for (let i = 0; i < TN; i++) {
      const k = Math.min(i, n - 1) * 3, q = Math.min(i + 1, n - 1) * 3, p0 = Math.max(0, Math.min(i, n - 1) - 1) * 3, f = 1 - i / (n - 1), w = i < n ? ballR * wide * 0.80 * Math.pow(Math.max(0, f), 0.8) : 0;
      tD.set(trail[p0] - trail[q], trail[p0 + 1] - trail[q + 1], trail[p0 + 2] - trail[q + 2]); tA.set(tE.x - trail[k], tE.y - trail[k + 1], tE.z - trail[k + 2]).cross(tD).normalize().multiplyScalar(w);
      tPos.set([trail[k] + tA.x, trail[k + 1] + tA.y, trail[k + 2] + tA.z, trail[k] - tA.x, trail[k + 1] - tA.y, trail[k + 2] - tA.z], i * 6);
      const o = i < n ? a0 * f * f : 0; tCol.set([c.r, c.g, c.b, o, c.r, c.g, c.b, o], i * 8);
    }
    tGeo.attributes.position.needsUpdate = tGeo.attributes.color.needsUpdate = true;
  }
  const trail = [];

  // ---- pitch marker
  const markerG = new THREE.Group();
  const ringMat = new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.95, depthWrite: false, side: THREE.DoubleSide });
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.17, 0.25, 28), ringMat);
  const dotMat = new THREE.MeshBasicMaterial({ color: '#ffe27a', transparent: true, opacity: 0.35, depthWrite: false, side: THREE.DoubleSide });
  const dot = new THREE.Mesh(new THREE.CircleGeometry(0.15, 20), dotMat);
  ring.rotation.x = dot.rotation.x = -Math.PI / 2;
  markerG.add(ring, dot); markerG.position.y = 0.02; markerG.visible = false; markerG.renderOrder = 3;
  root.add(markerG);

  // ---- dust
  // dust off the pitch, blades of grass off the outfield: small soft clouds that lift, spread and settle
  const DN = 72, dP = [], flat1 = new THREE.PlaneGeometry(1, 1), dGeo = new THREE.InstancedBufferGeometry(), dAt = new Float32Array(DN * 4), dCol = new Float32Array(DN * 4);      // where each is and how big; its colour
  const dustA = new THREE.InstancedBufferAttribute(dAt, 4).setUsage(THREE.DynamicDrawUsage), dustC = new THREE.InstancedBufferAttribute(dCol, 4).setUsage(THREE.DynamicDrawUsage); dGeo.setIndex(flat1.index); for (const k of ['position', 'uv']) dGeo.setAttribute(k, flat1.attributes[k]); dGeo.setAttribute('aAt', dustA); dGeo.setAttribute('aC', dustC); dGeo.instanceCount = DN;
  const dustM = new THREE.NodeMaterial(); Object.assign(dustM, { transparent: true, depthWrite: false, fog: false, side: THREE.DoubleSide, name: 'dust' });
  dustM.vertexNode = cameraProjectionMatrix.mul(modelViewMatrix.mul(vec4(attribute('aAt', 'vec4').xyz, 1)).add(vec4(attribute('position', 'vec3').xy.mul(attribute('aAt', 'vec4').w), 0, 0)));
  dustM.fragmentNode = Fn(() => { const c = varying(attribute('aC', 'vec4'), 'vDust'), q = uv().mul(2).sub(1).toVar(), r = q.x.mul(q.x).add(q.y.mul(q.y)).toVar(); r.greaterThan(1).discard(); return vec4(c.rgb, c.a.mul(r.oneMinus()).mul(r.oneMinus())); })();
  const dust = new THREE.Mesh(dGeo, dustM); dust.frustumCulled = false; dust.visible = false; root.add(dust);
  for (let i = 0; i < DN; i++) dP.push({ t: 1, life: 0 });
  let ballVX = 0, ballVZ = 0, dNext = 0;
  function spray(x, z, vx, vz, n, kind) {                          // kind: 'dust' | 'grass'
    for (let i = 0; i < n; i++) {
      const p = dP[dNext = (dNext + 1) % DN], a = Math.random() * 6.28, sp = Math.random(), g = kind === 'grass';
      Object.assign(p, { t: 0, life: (g ? 0.45 : 0.55) + Math.random() * (g ? 0.35 : 0.75), x: x + Math.cos(a) * 0.05, y: 0.03, z: z + Math.sin(a) * 0.05, vx: vx * (0.05 + 0.12 * sp) + Math.cos(a) * 0.5 * sp, vy: (g ? 1.6 : 0.7) * (0.4 + Math.random()), vz: vz * (0.05 + 0.12 * sp) + Math.sin(a) * 0.5 * sp, g, s0: g ? 0.016 + 0.014 * Math.random() : 0.05 + 0.05 * Math.random(), s1: g ? 0 : 0.35 + 0.45 * Math.random(), op: g ? 0.95 : 0.34 });
    }
  }
  function stepDust(dt) {
    let any = false; const lit = world.night ? 0.55 : 1;
    for (let i = 0; i < DN; i++) {
      const p = dP[i], on = p.t < p.life; dCol[i * 4 + 3] = 0; dAt[i * 4 + 3] = 0;
      if (on) {
        any = true; p.t += dt; const k = Math.min(1, p.t / p.life), drag = Math.exp(-(p.g ? 1.2 : 3.6) * dt); p.vx *= drag; p.vz *= drag; p.vy = p.vy * drag - (p.g ? 6.5 : 0.35) * dt; p.x += p.vx * dt; p.y = Math.max(0.02, p.y + p.vy * dt); p.z += p.vz * dt;
        dAt.set([p.x, p.y, p.z, p.s0 + p.s1 * Math.sqrt(k)], i * 4);
        const c = p.g ? [0.10, 0.17, 0.03] : [0.62, 0.50, 0.34]; dCol[i * 4] = c[0] * lit; dCol[i * 4 + 1] = c[1] * lit; dCol[i * 4 + 2] = c[2] * lit; dCol[i * 4 + 3] = p.op * (p.g ? 1 : (1 - k) * Math.min(1, k * 9));
      }
    }
    dust.visible = any; if (any) dustA.needsUpdate = dustC.needsUpdate = true;
  }

  function clearRigs() {
    for (const r of V.field.concat(V.bats, V.umpire ? [V.umpire] : [])) { root.remove(r.g); if (r.blob) root.remove(r.blob); if (r.dispose) r.dispose(); }
    V.field = []; V.bats = []; V.umpire = null;
    Human.resetNumbers();
  }
  function addRig(kit) {
    const r = makeRig(kit);
    r.blob = world.makeBlob(0.5, 0.33, 0.42);
    (r.mesh ? r.bat : r.g) && (r.mesh ? r.bat : r.g).traverse((o) => { if (o.isMesh) o.castShadow = o.receiveShadow = true; });           // (a player's own shadow: wear.js)
    root.add(r.g, r.blob);
    return r;
  }

  // How each player looks, worked out from his name so it is the same whenever he bats, bowls or fields.
  function lum(hex) { const c = new THREE.Color(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; }
  // A body and a face for each player, from his job and a little chance (the same every time for the same name).
  // Quicks tall and long-limbed, keepers compact, spinners anything, the odd big unit in the middle order.
  const SOUTH_ASIA = { PAK: 1, IND: 1, SRL: 1, BAN: 1, AFG: 1 };
  function physique(pl, team, skin) {
    let seed = hash(pl.name + '@' + (team.key || ''));
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    const between = (a, b) => a + (b - a) * rnd();
    const S = {}, bt = pl.bowl && pl.bowl.type;
    let h = between(0.975, 1.02), w = between(0.97, 1.02);
    if (bt === 'fast') { h += between(0.02, 0.055); S.lean = between(0.4, 1); S.muscular = between(0.3, 0.9); S.shoulders = between(0.6, 1.2); }
    else if (bt === 'medium') { S.muscular = between(0, 0.7); S.heavy = between(0, 0.6); S.shoulders = between(0.2, 0.8); }
    else if (bt === 'offspin' || bt === 'legspin') { if (rnd() < 0.5) S.slight = between(0.4, 1); else { S.heavy = between(0.2, 0.6); S.belly = between(0, 0.3); } h -= between(0, 0.03); }
    else if (pl.keeper) { h -= between(0.02, 0.05); S.muscular = between(0.3, 0.8); S.heavy = between(0, 0.5); }
    else {
      const pw = pl.power || 1;
      if (rnd() < 0.12) { S.heavy = between(0.45, 0.8); S.belly = between(0.15, 0.4); w += 0.02; }     // a big unit
      else { S.muscular = Math.min(1.1, Math.max(0, (pw - 0.9) * 2 + between(-0.1, 0.5))); S.shoulders = between(0, 1); if (rnd() < 0.3) S.lean = between(0.3, 0.9); }
    }
    // face: one of twenty-four real heads (tools/mhr/person.py), leaning a little towards another, and one or two things of his own
    const L = lum(skin), SAf = SOUTH_ASIA[team.key], heads = SAf ? [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14] : L < 0.40 ? [19, 20, 21, 22, 23, 24] : [11, 12, 13, 14, 15, 16, 17, 18], f1 = heads[Math.floor(rnd() * heads.length)], f2 = heads[Math.floor(rnd() * heads.length)], mixF = between(0, 0.32);
    S['f' + f1] = 1 - mixF; S['f' + f2] = (S['f' + f2] || 0) + mixF;
    S.faceFull = Math.min(0.8, (S.heavy || 0) * 0.7 + between(0, 0.15));
    for (let i = 0; i < 2; i++) { const k = ['noseWide', 'noseLong', 'jawWide', 'lipsFull', 'earsBig'][Math.floor(rnd() * 5)]; S[k] = between(0.1, 0.4); }
    // facial hair: more common in some sides than others, and in a colour that goes with the man
    const bp = SOUTH_ASIA[team.key] ? (team.key === 'AFG' || team.key === 'PAK' ? 0.75 : 0.55) : 0.35;
    const pick = (a) => a[Math.floor(rnd() * a.length)], SA = SOUTH_ASIA[team.key]; let beard = null;
    if (rnd() < bp) {                                       // paint: how much of a full beard, a goatee, a moustache; len: how far it stands off his face
      const col = L > 0.62 && rnd() < 0.5 ? pick(['#6a4a30', '#85552f', '#4a3526']) : pick(['#231c18', '#2b221c', '#342820']);
      beard = Object.assign({ color: col }, pick([{ paint: [0.40, 0, 0] }, { paint: [0.66, 0, 0] }, { paint: [0.90, 0, 0], len: 0.0030 }, { paint: [0.94, 0, 0], len: 0.0052 }].concat(SA ? [{ paint: [0.95, 0, 0], len: 0.0100 }, { paint: [0.18, 0, 0.9], shell: [0, 0, 1], len: 0.0032 }] : [{ paint: [0.20, 0.88, 0], shell: [0, 1, 0], len: 0.0036 }])));
    }
    // whose photographed face it is, and what the barber gave him
    const dk = L < 0.40 && !SA, face = dk ? pick(['ya', 'ma']) : pick(SA ? ['ys', 'ms', 'ys', 'ms', 'yd', 'mc'] : ['yc', 'yd', 'mc', 'yc', 'yd', 'ys', 'oc']);
    const fair = L > 0.60 && !SA, hairColor = fair ? pick(['#3a2a1c', '#5b4027', '#7a5a34', '#2a1f17', '#8a4a26', '#2a1f17']) : pick(['#1c1613', '#241b16', '#17120f', '#2e221a']);
    const cut = L < 0.36 && !SA ? pick(['tight', 'buzz', 'tight', 'shaved', 'curls']) : pick(SA ? ['short', 'swept', 'quiff', 'crop', 'full', 'short', 'curls'] : ['short', 'swept', 'crop', 'quiff', 'full', 'buzz', 'short']);
    const eyes = fair ? pick(['blue', 'grey', 'hazel', 'brown', 'blue']) : L > 0.5 && rnd() < 0.15 ? 'hazel' : rnd() < 0.5 ? 'dark' : 'brown';
    if (beard && dk) beard.curl = 0.05;
    S.blink = between(0.10, 0.22);                               // nobody stands in the sun with his eyes wide open
    if (beard && fair) beard.color = hairColor;
    // and the small things: dark glasses (on, or up on his cap), bands round the wrists, ink on an arm, sun cream
    const own = (k) => hash(pl.name + k) % 1000 / 1000, extra = { shades: world.night ? 0 : own('g') < 0.16 ? 1 : own('g') < 0.36 ? 2 : 0, lens: ['#1c2026', '#5a2c0e', '#122c50', '#24272c'][hash(pl.name + 'l') % 4], band: own('w') < 0.28 ? (own('v') < 0.5 ? 'white' : 'team') : '' };
    const ink = own('t') < (SAf ? 0.09 : 0.30) ? [1 + hash(pl.name + 'i') % 3, hash(pl.name + 'j') % 3] : null, zinc = !world.night && L > 0.45 && own('z') < 0.14 ? between(0.6, 1) : 0;
    return { extra, ink, zinc, shape: S, h, w, beard, face, cut, hairColor, eyes, brow: rnd() < 0.62 ? 1 : 0, browK: between(0.8, 1.15) };
  }

  function looksFor(team) {
    const out = {}, used = {};
    let base = 2;
    if (team.skin) { let best = 9; SKINS.forEach((s, i) => { const d = Math.abs(lum(s) - lum(team.skin)); if (d < best) { best = d; base = i; } }); }
    for (const pl of team.players) {
      let n = hash(pl.name + '#') % 99 + 1;
      while (used[n]) n = n % 99 + 1;
      used[n] = true;
      const h = hash(pl.name + 'b'), o = [0, 0, 0, -1, 1, 0, 1, -1][hash(pl.name) % 8];
      const skin = SKINS[clamp(base + o, 0, SKINS.length - 1)], ph = physique(pl, team, skin);
      out[pl.name] = { skin, sleeves: hash(pl.name + 's') % 10 < 3, shape: ph.shape, beard: ph.beard, face: ph.face, cut: ph.cut, hairColor: ph.hairColor, extra: ph.extra, ink: ph.ink, zinc: ph.zinc, eyes: ph.eyes, brow: ph.brow, browK: ph.browK,
                       h: ph.h, w: ph.w, number: n, label: pl.name.replace(/^\S+\.\s*/, '').toUpperCase() };
    }
    return out;
  }

  // every side has its own cut of shirt and its own (invented) sponsor
  function designFor(team) {
    const h = hash((team.key || team.name || '') + team.shirt);
    const light = lum(team.shirt) > 0.55;
    return { type: 1 + h % 6, color2: team.trim, color3: light ? shade(team.shirt, 0.25) : '#f6f4ec', sponsor: SPONSORS[(h >>> 3) % SPONSORS.length] };
  }
  // Dress the two sides. fieldTeam/batTeam: { shirt, trim, players[] }
  function setup(fieldTeam, batTeam) {
    clearRigs();
    const WH = '#f3f1e8', cloth = (t) => V.whites ? { shirt: WH, pants: WH, trim: t.shirt, cap: shade(t.shirt, 0.85), design: { type: 0, color2: t.shirt, color3: lum(t.shirt) > 0.5 ? '#1b2027' : t.shirt, sponsor: designFor(t).sponsor } } : { shirt: t.shirt, pants: shade(t.shirt, 0.92), trim: t.trim, design: designFor(t) };
    ballG.visible = ballBlob.visible = true;
    V.lookF = looksFor(fieldTeam); V.lookB = looksFor(batTeam);
    for (let i = 0; i < 11; i++) {
      const lk = V.lookF[fieldTeam.players[i].name];
      const kit = Object.assign(cloth(fieldTeam), { skin: lk.skin, head: i === 0 ? 'none' : 'cap', sleeves: lk.sleeves });
      if (i === 1) { kit.pads = true; kit.gloves = true; kit.gloveColor = fieldTeam.trim; }
      if (V.whites && (i === 3 || i === 7 || i === 9)) Object.assign(kit, { head: 'hat', hat: '#f1eee4' });                      // a sun hat for some of them in a Test
      V.field.push(addRig(kit));
    }
    for (let i = 0; i < 2; i++) {
      const lk = V.lookB[batTeam.players[i].name];
      V.bats.push(addRig(Object.assign(cloth(batTeam), { skin: lk.skin, head: 'helmet', helmet: shade(batTeam.shirt, 0.7), pads: true, gloves: true, bat: true, sleeves: lk.sleeves })));
    }
    V.umpire = addRig(V.whites ? { shirt: '#eceae2', pants: '#1c2028', skin: SKINS[1], trim: '#f1eee4', head: 'hat', sleeves: false } : { shirt: '#22252b', pants: '#16181c', skin: SKINS[1], trim: '#8fc7d6', head: 'hat', hat: '#24272d', shoes: '#1b1d21', sleeves: false });
    if (V.umpire.setLook) V.umpire.setLook({ skin: SKINS[1], face: 'oc', cut: 'crop', thin: true, shape: { heavy: 0.55, belly: 0.55, f15: 1, faceFull: 0.45, noseWide: 0.3 }, hairColor: '#6f6a64', eyes: 'brown', brow: 0, browK: 0.8, h: 1.0, w: 1.03 });
    V.umpire.place(0, UMP_Z, 0);
  }

  function setFlip(f) { V.flip = f; root.rotation.y = f ? Math.PI : 0; }
  // A left-handed striker: the simulation works as if he were right-handed and the whole field is drawn mirrored.
  function setMirror(m) { if (V.mir === m) return; V.mir = m; root.scale.x = m; cam.cut = true; }
  // each figure is mirrored again if he is left-handed (or left-armed) in the simulation's frame, so the
  // bat and the ball end up in the right hand; the name on his back must read the right way round either way
  function handed(r, s) {
    if (r.g.scale.x !== s) r.g.scale.x = s;
    if (r.flipNumber) r.flipNumber(s * V.mir < 0);
  }

  function newBall() {
    world.resetWicket(world.wickets[0]); world.resetWicket(world.wickets[1]);
    markerG.visible = false; trail.length = 0; if (V.closeQ) V.closeQ.length = 0; V.appealT = 0;
    ribbon.visible = false; trail.length = 0;
    for (const r of V.field.concat(V.bats)) r.fresh = true;
    V.sig = null; cam.cut = true; cam.hit = false; cam.since = 0; cam.style = ''; cam.thrown = null; cam.back = false;
  }

  function showMarker(x, z, color) {
    markerG.visible = true; markerG.position.set(x, 0.02, z);
    ringMat.color.set(color || '#ffe27a'); dotMat.color.set(color || '#ffe27a');
  }
  function hideMarker() { markerG.visible = false; }
  // where the ring on the pitch is on the screen, across and down from the top left, 0 to 1; null when there is none
  const mkv = new THREE.Vector3();
  function markerAt() { if (!markerG.visible) return null; markerG.getWorldPosition(mkv).project(world.camera); return { x: (mkv.x + 1) / 2, y: (1 - mkv.y) / 2 }; }

  const SIG = { out: 3.0, six: 2.6, four: 2.5, wide: 2.1, noball: 2.2, bye: 2.1, legbye: 2.0, freehit: 2.6 };
  function signal(kind) { V.sig = kind; V.sigT = SIG[kind] || 2.6; V.sigA = 0; }

  const landed = new WeakSet();                        // a replay goes through the same events again, and the ball only came down once
  function onEvent(e, sim) {
    if (e.type === 'pad') V.appealT = 1.7;                      // struck on the pad: everyone round the bat goes up
    if (e.type === 'stumps') {
      const w = world.wickets[e.end === 1 ? 0 : 1];
      world.breakWicket(w, e.end === 1 ? 1 : -1, e.sp || 12, Math.random);
    } else if (e.type === 'bounce') {
      const v = { x: ballVX, z: ballVZ };
      if (e.pitch) { if (!landed.has(e)) { landed.add(e); world.addMark(e.x, e.z, e.sp || 25); } spray(e.x, e.z, v.x, v.z, V.dusty ? 22 : 11, 'dust'); }
      else if ((e.sp || 0) > 9) spray(e.x, e.z, v.x, v.z, 10, Math.abs(e.x) < 1.5 && Math.abs(e.z) < 11 ? 'dust' : 'grass');
    } else if (e.type === 'bat' && e.kind !== 'miss') {
      hideMarker();
      if (e.isProjectedSix) jolt(SHAKE.six); else if (e.isProjectedFour && e.quality > SHAKE.middled) jolt(SHAKE.four);
    }
  }

  // ---- posing
  const scratch = newPose(), hA = new V3(), hB = new V3(), ballOff = new V3();
  function ballLocal(x, z, yaw, b, out) {             // the ball relative to a player, in his own frame
    const dx = b.x - x, dz = b.z - z, c = Math.cos(yaw), s = Math.sin(yaw);
    return out.set(dx * c - dz * s, b.y, dx * s + dz * c);
  }
  // turn the head to follow the ball; w: how completely (0..1)
  function watchBall(p, r, a, b, w) {
    ballLocal(a.x, a.z, r.yawV, b, tmp);
    const d = Math.hypot(tmp.x, tmp.z);
    p.headYaw = lerp(p.headYaw, clamp(Math.atan2(tmp.x, tmp.z), -1.4, 1.4), w);
    p.headPitch = lerp(p.headPitch, clamp(-Math.atan2(b.y - 1.6, Math.max(d, 0.6)), -0.75, 0.55), w);
  }
  // measured speed over the ground, so legs turn over at the pace the figure is really moving
  function track(r, x, z, dt) {
    if (r.fresh || r.px === undefined) { r.px = x; r.pz = z; r.spd = 0; r.mx = 0; r.mz = 0; return; }
    if (dt <= 0) return;
    r.mx = x - r.px; r.mz = z - r.pz;
    const v = Math.min(12, Math.hypot(r.mx, r.mz) / dt);
    r.spd += (v - r.spd) * Math.min(1, dt * 12);
    r.px = x; r.pz = z;
  }
  function turn(r, target, dt, rate) {                // nobody spins on the spot in one frame
    if (r.fresh || r.yawV === undefined) { r.yawV = target; r.yv = 0; return; } if (dt <= 0) return;
    const d = Math.atan2(Math.sin(target - r.yawV), Math.cos(target - r.yawV));
    // he has to get himself going round, and there is a limit to how fast a man pivots
    const was = r.yv || 0, go = clamp(d * (1 - Math.exp(-rate * dt)) / dt, -1.1 * rate, 1.1 * rate), more = 14 * rate * dt;
    r.yv = go * was < 0 || Math.abs(go) > Math.abs(was) ? was + clamp(go - was, -more, more) : go; r.yawV += r.yv * dt;
  }
  function strideOn(r, dt, sp) { r.phase += dt * TAU * Math.max(0.5, r.spd) / P.strideLen(sp); }

  // the bowler's run-up, delivery and follow-through come from motion capture when we have it, timed so the
  // captured moment of release lands on the game's
  // ---- a batsman on film (filmed.js). Which of his moments it shows: he waits in it from when the bowler is well into his run; he goes forward
  // or back to the ball in it, as if to play what he has been told to, or to defend; and if what he plays is a stroke there is film of, it has him
  // until he has held the finish
  // (OF: which film each stroke is played from. The back-foot defence is the punch, stopped at the ball: filmed.js, SOFT. Those nobody filmed are set out by hand: tools/anim/film/made.py)
  const DRIVE = 'driveF', OF = { driveF: DRIVE, defendF: 'defendF', squareF: 'squareF', flickF: 'flickF', punchB: 'punchB', defendB: 'punchB', cutB: 'cutB', pullB: 'pullB', hookB: 'pullB', upperB: 'cutB', glanceB: 'glanceB', glanceF: 'glanceF', lateF: 'squareF', slogF: 'slogF', sweepF: 'sweepF', paddleF: 'sweepF', slogsweepF: 'slogsweepF', reverseF: 'reverseF', scoopF: 'scoopF' }, WAIT = 0.58, AIM = { U: 2, UO: 27, UL: -18 }, PICK = -0.58;
  const ENDS = { stroke: 0.98, defend: 0.62, miss: 0.5, out: 0.42 };   // seconds after the ball: that is as long as he holds it (nobody poses who has missed it, or heard his stumps go)
  const THROUGH = 0.30;                                    // and if he runs, that is when he goes
  // (off the back foot, only what is not at his body: x, how far to the off side of him it is; y, how high. He makes room for himself in that film, and there is a limit to
  // that: least. What goes by him further down leg than that he does not get to: he plays as he would at one nearer to him, and misses it)
  const least = (name, y) => (!/B$/.test(name) ? -9 : OF[name] === 'punchB' ? clamp((y - 1.15) * 0.6, 0, 0.2) - 0.25 : -0.62), aimed = (name, x, y) => (x >= least(name, y) ? x : OF[name] === 'punchB' ? 0.24 : -0.30), filmOf = (name, x, y, any) => (OF[name] && Filmed.has(OF[name]) && (any || x >= least(name, y)) ? OF[name] : null);
  const filmFor = (r, res, name) => filmOf(name || Strokes.nameOf(res), (res.P.x - r.g.position.x) / r.body.scale.x, res.P.y / r.body.scale.y, res.kind === 'miss');
  // he has not played yet: null if he is shaping for something there is no film of. ci: where he will meet it. (All of them wait the way they do in the
  // drive: into any other film he goes as he picks up what sort of ball it is, PICK seconds before it is with him)
  // (atHim: it is short and at his body, and what a batsman gets ready to do with that is pull it, well out in front of him)
  function shapes(r, bt, sim, ci) {
    const u = sim.t - ci.t, h = sim.hint; if (sim.adv || sim.leave && u > -0.36) return null;
    const front = ci.foot === 'front', atHim = !front && ci.Px - r.g.position.x < 0.12 && ci.Py > 0.72, K = u > PICK && sim.t > 0.05 ? means(r, bt, sim, ci) : null, as = K ? Strokes.nameOf(K) : front ? 'defendF' : atHim ? 'pullB' : 'defendB', name = K ? filmFor(r, K, as) : filmOf(as, 0, 0, true);
    if (!name) return u < -0.42 ? Filmed.ask(r, DRIVE, 'wait', { t: V.time }) : null;
    if (name !== DRIVE && (u < PICK || sim.t < 0.05)) return Filmed.ask(r, DRIVE, 'wait', { t: V.time });
    const Z = r.body.scale, x = Z.x * aimed(as, ((K ? K.P.x : ci.Px) - r.g.position.x) / Z.x, (K ? K.P.y : ci.Py) / Z.y), z = ci.Pz - r.g.position.z - (atHim && !K ? 0.75 : 0), az = (h && h.dir in AIM ? AIM[h.dir] : front ? clamp((x - 0.32) * 75, -18, 27) : atHim ? -40 : clamp((x - 0.2) * 40, -12, 20)) * Math.PI / 180;
    const near = 1 - 0.25 * smooth((Math.abs(x - 0.30) - 0.30) / 0.25);
    return Filmed.ask(r, name, 'ready', { u, come: K || h && h.dir ? 1 : near, type: K && K.type, since: sim.t, T: name === DRIVE ? 0.22 : 0.26, steps: name !== DRIVE, at: K ? [x, K.P.y, K.P.z - r.g.position.z] : [x, ci.Py, z], face: K ? [K.n.x, K.n.y, K.n.z] : [Math.sin(az), -0.08, -Math.cos(az)] });
  }
  // what he means to play at this ball, as things are: the stroke he has been told to (or is holding the stick for), if he times it. null: he has not been told
  function means(r, bt, sim, ci) {
    const pl = sim.plan, h = sim.hint, dir = pl ? pl.dir : h ? h.dir : null; if (!pl && !dir) return null; const type = pl ? pl.type : 'stroke', foot = (pl ? pl.foot : h && h.foot) || null, key = type + dir + foot; let q = r.means;
    if (!q || q.traj !== sim.dTraj || q.key !== key) q = r.means = { traj: sim.dTraj, key, res: timed(bt, sim, ci.t - BAT.T_SWING, dir, type, foot) };
    return q.res && q.res.n && q.res.n.x * q.res.P.x * 0 === 0 ? q.res : null;
  }
  function timed(bt, sim, t0, dir, type, foot) {
    const ask = (t) => { try { return BAT.planShot(sim.dTraj, { t0: t, dir, type, foot }, { skill: bt.skill, power: bt.power, xs: sim.xs, tech: bt.tech, conf: bt.conf === undefined ? 0.5 : bt.conf }, { W: 0.1, field: null }, still); } catch (e) { return null; } }, res = ask(t0);
    return res && res.dt ? ask(t0 - res.dt) || res : res;
  }
  // where he is in it: seconds from letting the ball go, and how much of him it has
  function actionAt(r, f, sim, clip, S) {
    const B = BWL, ph = sim.phase; let tc = null, want = 0;
    if (ph === 'runup' && f.act !== 'mark') { tc = Math.min(0, B.clock(S, sim.Trun - sim.tPhase)); want = 1; }
    else if ((f.act === 'follow' || f.act === 'run' && sim.t < sim.Tfollow + 0.22) && (ph === 'flight' || ph === 'play' || ph === 'dead') && !(ph === 'dead' && sim.wicket && sim.t > 0.6)) {
      tc = sim.t;
      want = 1 - smooth((tc - (sim.Tfollow - 0.10)) / 0.30);                       // he comes up out of it running
    }
    return { tc, want };
  }
  // what is moving him: his bowling action (walking in, or his own part of it), or whatever the game has him doing
  function driver(r, f, sim) {
    if (f.role !== 'bowler' || f.stage || !Clips.ready || !sim.d || !sim.d.bowler) { r.sure = false; return f.act; }
    const S = BWL.of(sim.d.bowler), a = actionAt(r, f, sim, Clips.forBowler(S.type), S); r.sure = a.tc !== null && a.tc > -0.6 && a.tc < 0.12;
    if (a.want <= 0 && !(r.clipW > 0)) return f.act; const tc = a.tc === null ? r.clipT : a.tc; return tc !== undefined && BWL.frame(S, tc).start ? 'walk in' : 'bowl';
  }
  function bowlAction(r, f, sim, dt) {
    const C = Clips, B = BWL;
    if (!C || !C.ready || !r.proto || !sim.d || !sim.d.bowler) { r.clipW = 0; return; }
    const S = B.of(sim.d.bowler), clip = C.forBowler(S.type); let { tc, want } = actionAt(r, f, sim, clip, S);
    if (want > (r.clipW || 0)) r.clipW = Math.min(want, (r.clipW || 0) + dt / 0.25);
    else r.clipW = want > 0 ? want : Math.max(0, (r.clipW || 0) - dt / 0.25);
    if (r.clipW <= 0) return;
    if (tc === null) tc = r.clipT === undefined ? 0 : r.clipT;
    r.clipT = tc;
    const fr = B.frame(S, tc), w = smooth(r.clipW), k = fr.start ? C.forBowler('medium') : clip;
    C.pose(r, k, fr.f / k.fps, w, { hx: 0.6, smooth: true });
    shapeAction(r, S, tc, w);
  }
  // his own way of doing it, laid over the captured movement: the slot, the trunk, the front arm, the leap
  const ZAX = new V3(0, 0, 1), XAX = new V3(1, 0, 0), YAX = new V3(0, 1, 0);
  function shapeAction(r, S, tc, w) {
    if (!r.bend || w <= 0) return;
    const I = r.proto.idx, D = Math.PI / 180, on = (a, b, c, d) => smooth(clamp((tc - a) / (b - a), 0, 1)) * (1 - smooth(clamp((tc - c) / (d - c), 0, 1)));
    const rel = on(-0.40, -0.10, 0.06, 0.42) * w, coil = on(-0.62, -0.38, -0.30, -0.08) * w, high = on(-0.66, -0.42, -0.20, -0.04) * w, run = (1 - smooth(clamp((tc + 0.9) / 0.3, 0, 1))) * w;
    if (S.leap && !S.spin || S.spin && S.leap > 0) { const c = S.spin ? -0.40 : -0.43, q = clamp(1 - Math.pow((tc - c) / 0.19, 2), 0, 1); r.bones[I.hips].position.y += S.leap * q * w; }
    const ns = I.spine.length;
    // the capture folds flat once the ball has gone, and stays there with the other arm in the air. A quick's trunk goes over his front leg and comes up again
    const over = on(-0.01, 0.13, 0.34, 0.78) * w, wing = on(0.04, 0.22, 0.42, 0.80) * w, big = S.spin ? 0.6 : 1;
    r.bendStart();
    for (let i = 0; i < ns; i++) {
      if (over > 0) { r.bend(I.spine[i], XAX, -31 * big * D * over / ns); r.bend(I.spine[i], ZAX, 17 * big * D * over / ns); }
      if (rel > 0) r.bend(I.spine[i], ZAX, S.trunk * D * rel / ns);
      if (S.chest && coil > 0) r.bend(I.spine[i], YAX, -S.chest * D * coil / ns);
      if (S.fall && tc > 0) r.bend(I.spine[i], ZAX, -S.fall * 22 * D * on(0.05, 0.35, 0.6, 1.1) * w / ns);
    }
    if (rel > 0) r.bend(I.R.uarm, ZAX, S.slot * D * rel);
    if (wing > 0) r.bend(I.L.uarm, XAX, -46 * big * D * wing);
    if (high > 0) r.bend(I.L.uarm, XAX, -S.front * D * high);
    if (S.whip && run > 0) { r.bend(I.R.uarm, XAX, 14 * D * run); r.bend(I.L.uarm, XAX, 8 * D * run); }           // arms carried low as he runs
    // what the capture never had: the wrist. Laid back behind the ball, then snapped through it as it goes, and on over the
    // top. An off-spinner's hand turns over outwards round the ball as he lets go, a leg-spinner's the other way.
    if (r.wrist && tc > -0.45 && tc < 0.6) {
      const wrap = (a, b) => { const k = tc <= 0 ? -a * smooth(clamp((tc + 0.42) / 0.26, 0, 1)) * (1 - smooth(clamp((tc + 0.075) / 0.075, 0, 1))) : b * smooth(clamp(tc / 0.075, 0, 1)) * (1 - smooth(clamp((tc - 0.14) / 0.34, 0, 1))); return k * w; };
      const ty = S.type, fold = ty === 'fast' ? wrap(0.62, 0.80) : ty === 'medium' ? wrap(0.52, 0.68) : ty === 'legspin' ? wrap(0.45, 0.62) : wrap(0.32, 0.42), roll = ty === 'offspin' ? wrap(-0.62, -0.85) : ty === 'legspin' ? wrap(0.70, 0.95) : 0;
      r.wrist(true, fold, roll);
    }
    r.bendEnd();
  }

  // Captured walking and running for a man moving at spd m/s, at the rate at which his feet go back under him just as fast as the ground
  // does: at any other he skates. NATURAL: how fast each goes by itself, metres a second, on the game's own man (tools/truth.js measures it)
  const NATURAL = { walk: 1.58, jog: 2.96, run: 4.61, sprint: 5.52, run_back: 3.04, strafe_left: 4.1, strafe_right: 3.25 };
  function locoWant(spd, arms, r) {
    if (spd < 0.3) return null; const at = (name, lo, hi) => ({ name, rate: clamp(spd / (NATURAL[name] * (r && r.body ? r.body.scale.y : 1)), lo, hi), fade: 0.25, arms });
    if (r && r.mx !== undefined && spd > 1.2 && spd < 5.5) {
      // which way is he going, in his own frame? (mx, mz: his velocity on the ground)
      const c = Math.cos(r.yawV), s = Math.sin(r.yawV), sx = r.mx * c - r.mz * s, sz = r.mx * s + r.mz * c, L = Math.hypot(sx, sz) || 1;
      if (sz / L < -0.6) return Object.assign(at('run_back', 0.45, 1.5), { hx: 0 });
      if (Math.abs(sx / L) > 0.75) return Object.assign(at(sx > 0 ? 'strafe_left' : 'strafe_right', 0.45, 1.5), { hx: 0 });
    }
    return spd < 2.1 ? Object.assign(at('walk', 0.4, 1.4), { hx: 0.6 }) : Object.assign(at(spd < 3.8 ? 'jog' : spd < 5.2 ? 'run' : 'sprint', 0.65, 1.5), { hx: 0.3 });
  }
  // ---- taking the ball. The engine has already decided where and when his hands meet it (a `take`: x, y, z, tm); the
  // body is arranged round that, before it arrives and after.
  const inTake = (f) => f.take || (f.done && (f.act === 'pick' || f.act === 'catch' || f.act === 'dive' || f.act === 'fumble') ? f.done : null);
  // The captured dives: where the palms are at full stretch (metres from the hips, x to his left, z in front), for a ball
  // taken high and for one along the ground, and when in the clip that is.
  const DIVE = { L: { name: 'dive_left', hi: [0.72, 0.76], lo: [0.41, 0.54] }, R: { name: 'dive_right', hi: [-0.98, 0.47], lo: [-0.57, 0.82] } };
  const mark = (name, what) => { const c = Clips.list[name]; return c && c.events[what] !== undefined ? c.events[what] / c.fps : 0; };       // the moment that matters in a capture, in seconds from its beginning (tools/anim/mark_clips.py)
  const diveAt = (name, y) => lerp(mark(name, 'catchFrame'), mark(name, 'catchHighFrame'), clamp((y - 0.15) / 0.8, 0, 1));
  function planDive(r, k) {
    const h = clamp((k.y - 0.15) / 0.8, 0, 1), to = Math.atan2(k.x - k.rx, k.z - k.rz); let best = null, bd = 9;
    for (const key of ['L', 'R']) {
      const D = DIVE[key], ox = lerp(D.lo[0], D.hi[0], h), oz = lerp(D.lo[1], D.hi[1], h), yaw = to - Math.atan2(ox, oz);
      const d = Math.abs(Math.atan2(Math.sin(yaw - r.yawV), Math.cos(yaw - r.yawV)));
      if (d < bd) { bd = d; best = { k, name: D.name, yaw, side: key === 'L' ? 1 : -1, t: diveAt(D.name, k.y), ox: k.x - Math.sin(yaw) * oz - Math.cos(yaw) * ox - k.rx, oz: k.z - Math.cos(yaw) * oz + Math.sin(yaw) * ox - k.rz }; }
    }
    return best;
  }
  // Everything else he takes on his feet has a capture too: a leap for one over his head, hands up at the chest, down at the
  // knees, or scooped up on the run in one hand. He is stood so that hands meet ball in the capture's own catchFrame.
  const TAKE = { high: { name: 'catch_high', end: 2.6 }, mid: { name: 'catch_mid', end: 1.2 }, low: { name: 'catch_low', end: 1.95 }, runL: { name: 'pickup_run_l', end: 0.62, only: 'L' }, runR: { name: 'pickup_run_r', end: 0.56, only: 'R' } };
  const palmL = new V3(), palmR = new V3();
  function planTake(r, f, k) {
    const C = Clips; if (!C || !C.ready || !r.palmWorld || f.role === 'keeper') return null;
    const spd = Math.max(r.spd || 0, f.v || 0), y = k.y / r.body.scale.y, M = mine(r, k.x, k.y, k.z, tmp);
    const key = y > 1.74 ? 'high' : y > 0.98 ? 'mid' : y < 0.5 && spd > 2.4 && !k.air ? (M.x >= 0 ? 'runL' : 'runR') : 'low', T = TAKE[key], c = C.list[T.name];
    if (!c) return null; T.t = mark(T.name, 'catchFrame');
    if (!T.h) { const was = r.CL, now = C.keep(r, null); C.pose(r, c, T.t, 1, { hx: 0 }); r.palmWorld(false, palmL); r.body.worldToLocal(palmL); r.palmWorld(true, palmR); r.body.worldToLocal(palmR); T.h = (T.only === 'L' ? palmL : T.only === 'R' ? palmR : palmL.add(palmR).multiplyScalar(0.5)).clone(); r.CL = was; C.ease(r, now, 1); }
    const yaw = T.only ? Math.atan2(k.vx0 !== undefined ? k.vx0 : f.vx || Math.sin(r.yawV), k.vx0 !== undefined ? k.vz0 : f.vz || Math.cos(r.yawV)) : Math.atan2(k.x - k.rx, k.z - k.rz);
    const B = r.body.scale, hx = T.h.x * B.x * (r.g.scale.x < 0 ? -1 : 1), hz = T.h.z * B.z, s = Math.sin(yaw), c2 = Math.cos(yaw);
    let ox = k.x - (hx * c2 + hz * s) - k.rx, oz = k.z - (-hx * s + hz * c2) - k.rz; const L = Math.hypot(ox, oz); if (L > 0.9) { ox *= 0.9 / L; oz *= 0.9 / L; }
    return { k, key, T, yaw, ox, oz, over: T.h.y - y };
  }
  const DIVE_END = 3.25;
  const diveClock = (d, q) => { const t = d.t + q; return Math.min(DIVE_END, t < 1.5 ? t : 1.5 + (t - 1.5) * 1.55); };
  const throwRel = (w) => (w.under ? null : { name: 'throw_pitch', t: mark('throw_pitch', 'releaseFrame') });
  function mine(r, x, y, z, out) {                      // a point of the field in this figure's own frame and size
    const dx = x - r.g.position.x, dz = z - r.g.position.z, c = Math.cos(r.g.rotation.y), s = Math.sin(r.g.rotation.y), B = r.body.scale;
    return out.set((dx * c - dz * s) * Math.sign(r.g.scale.x || 1) / B.x, y / B.y, (dx * s + dz * c) / B.z);
  }
  // Everything but a dive: down to it, round it, or up to it, and then in to the body.
  const SHIFT = 0.24;
  function takePose(r, f, sim, dt, k, p) {
    const t = V.time, q = sim.t - k.tm, lead = Math.max(0.14, k.tm - k.t0), a = clamp(1 + q / lead, 0, 1);
    const keeper = f.role === 'keeper', sp = clamp(r.spd / 7.2, 0, 1);
    // what his feet are doing otherwise: in his crouch, on the run, or standing. He goes from one to the other in his own time: his boots do not change places in one picture
    const boots = r.feet || (r.feet = { k: null, how: 0, left: 0, run: 0, near: 0, was: newPose(), from: newPose() }), how = keeper && (sim.phase === 'flight' || q < 0) ? 2 : r.spd > 1.0 ? 1 : 0;
    if (how === 2) P.keeper(p, t, Math.max(0.35, smooth(k.y / 1.1))); else if (how) { strideOn(r, dt, sp); P.run(p, r.phase, sp); } else P.ready(p, t, 0.55 * (1 - smooth(q / 0.4)), r.seed);
    const begun = boots.k === k && boots.n === r.posed; if (!begun) { boots.k = k; boots.left = 0; boots.near = 0; } else if (boots.how !== how) { copyPose(boots.from, boots.was); boots.left = SHIFT; }
    boots.how = how; boots.n = (r.posed || 0) + 1; if (boots.left > 0) { boots.left = Math.max(0, boots.left - dt); mixPose(p, boots.from, smooth(boots.left / SHIFT)); } copyPose(boots.was, p);
    if (q <= 0 || !r.takeM || r.takeK !== k) { r.takeM = mine(r, k.x, k.y, k.z, r.takeM || new V3()); r.takeK = k; }           // once he has it, it goes with him
    const M = tmp.copy(r.takeM), g = scratch, L = Math.hypot(M.x, M.z);
    P.base(g);
    const low = clamp((0.95 - M.y) / 0.85, 0, 1), high = clamp((M.y - 1.45) / 0.6, 0, 1), far = clamp(L - 0.42, 0, 0.7);
    const nx = L > 0.05 ? M.x / L : 0, nz = L > 0.05 ? M.z / L : 1;
    g.hip.set(nx * (0.10 * low + 0.45 * far), 0.92 - 0.50 * low - 0.16 * far, nz * (0.02 * low + 0.45 * far) - 0.12 * low);
    g.lean.set(nx * (0.80 * low + 0.7 * far) , 1 - 0.62 * low, nz * (1.15 * low + 0.8 * far) - 0.16 * high);
    g.lift = Math.max(0, M.y - 2.02) * 0.9;
    // the near foot goes to it, the other stays behind
    const lf = boots.near || (boots.near = M.x >= -0.02 ? 1 : -1), st = 0.30 * low + 0.75 * far;
    g.footL.set(0.15 + (lf > 0 ? nx * st : 0), 0.07, (lf > 0 ? nz * st : -0.30 * low - 0.2 * far)); g.footR.set(-0.15 + (lf < 0 ? nx * st : 0), 0.07, (lf < 0 ? nz * st : -0.30 * low - 0.2 * far));
    const goes = r.spd > 1.6 && low < 0.45 ? 1 : 0; boots.run = begun ? boots.run + clamp(goes - boots.run, -dt / SHIFT, dt / SHIFT) : goes; g.footL.lerp(p.footL, smooth(boots.run)); g.footR.lerp(p.footR, smooth(boots.run));                    // on the move he keeps running through it
    g.handL.set(M.x + 0.05, M.y, M.z); g.handR.set(M.x - 0.05, M.y, M.z);
    g.headYaw = clamp(Math.atan2(M.x, M.z), -1, 1); g.headPitch = high ? -0.55 * high : 0.55 * low;
    const up = q > 0 ? smooth(q / (k.kind === 'gather' ? 0.30 : 0.36)) : 0, w = smooth(Math.min(1, a * 1.08)) * (1 - 0.85 * up);
    const drop = f.act === 'fumble';
    const hl = p.handL.clone(), hr = p.handR.clone();
    mixPose(p, g, w);
    // hands: out to the ball in good time, dead on it as it arrives, then giving with it and drawing it in
    const hw = smooth(clamp((a - 0.12) / 0.78, 0, 1));
    p.handL.copy(hl).lerp(g.handL, hw); p.handR.copy(hr).lerp(g.handR, hw);
    if (q > 0) {
      const c = 0.40 * soften(q) + 0.60 * smooth((q - 0.05) / 0.30), y = p.hip.y + 0.22;                    // (soft hands: they go with it at once, and then in to him)
      if (drop) { t0v.set(0.24, y - 0.25, 0.16); p.handL.lerp(t0v, c); t0v.set(-0.24, y - 0.25, 0.16); p.handR.lerp(t0v, c); p.headPitch = 0.5; }
      else { t0v.set(0.05, y, 0.27); p.handL.lerp(t0v, c); t0v.set(-0.05, y, 0.27); p.handR.lerp(t0v, c); }
    } else watchBall(p, r, f, sim.ball, 0.9);
    return { key: k, T: Math.min(0.22, lead * 0.6) };
  }
  const t0v = new V3();
  const CELEB = ['cheer', 'clap', 'victory', 'clap', 'cheer', 'clap'];
  // a captured clip has its own fingers. From far off they are not worked out, and then these do
  const CLIP_HANDS = { jog: 'LOOSE', clap: 'RELAXED', idle: 'RELAXED', idle_shift: 'RELAXED', disappointed: 'RELAXED', victory: 'FIST', cheer: 'FIST' };

  function poseFielder(r, f, sim, dt, walking) {
    r.want = null;
    const p = r.tgt, ph = sim.phase, t = V.time, b = sim.ball;
    let k = 14;
    if (f.stage) {
      if (f.act === 'stroll') { const sp = clamp(r.spd / 7, 0.03, 0.3); strideOn(r, dt, sp); P.run(p, r.phase, sp); p.headPitch = 0.10; r.want = locoWant(f.pace || r.spd, true, r); return 16; }
      if (f.glad !== undefined) { let q = (f.actT + f.glad * 1.37) % 9.7, k = 0; const G = [['cheer', 2.7], ['clap', 1.05], ['victory', 2.6], ['clap', 1.05], ['cheer', 2.3]]; while (q > G[k][1]) q -= G[k++][1]; P.celebrate(p, t + r.seed); r.want = { name: G[k][0], rate: 1, t0: 0.1, fade: 0.28 }; return 14; }      // one after another, each in his own time
      P.idle(p, t, r.seed); r.want = { name: f.clip || 'idle', rate: 1, t0: 0.4, cut: true }; return 14;
    }
    if (f.role === 'bowler') {
      if (f.act === 'mark') { P.idle(p, t, r.seed); p.handR.set(-0.14, 1.08, 0.24); r.want = r.spd > 0.3 ? locoWant(r.spd, true, r) : { name: 'idle', rate: 1, t0: r.seed * 3, fade: 0.35 }; return 12; }
      if (ph === 'runup') {
        const sp = clamp(r.spd / 7.4, sim.isSpin ? 0.15 : 0.3, 0.86);
        strideOn(r, dt, sp);
        if (f.act === 'run') { P.run(p, r.phase, sp); tmp.set(-0.16, 1.12, 0.22); p.handR.lerp(tmp, sim.isSpin ? 0.8 : 0.4); return 18; }
        P.bowl(p, f.u, 0, r.phase); return 34;
      }
      if (f.act === 'follow' && sim.t < sim.Tfollow + 0.25 && (ph === 'flight' || ph === 'play' || ph === 'dead') && !(ph === 'dead' && sim.wicket)) {
        // through the crease, then pulling up over a few strides while he watches where it went
        const tau = sim.t;
        P.bowl(p, 1, clamp(tau / 0.45, 0, 1), r.phase);
        const w = smooth((tau - 0.26) / 0.36);
        if (w > 0) {
          const sp = clamp(r.spd / 7.2, 0.02, 1);
          strideOn(r, dt, sp);
          P.run(scratch, r.phase, sp);
          // still bent over from the effort, coming up out of it stride by stride, then sitting back as he brakes
          const low = 1 - smooth((tau - 0.45) / 0.95);
          scratch.lean.z = 0.02 - 0.10 * clamp(r.spd / 4, 0, 1) * (1 - sp) * (1 - low) + (sim.isSpin ? 0.42 : 0.80) * low; scratch.hip.y -= (sim.isSpin ? 0.03 : 0.07) * low;
          scratch.twist += 0.30 * low; scratch.hipTwist += 0.10 * low;
          watchBall(scratch, r, f, b, 0.9);
          mixPose(p, scratch, w);
        }
        return 22;
      }
    }
    const one = f.act, k0 = inTake(f);
    r.dive = r.dive || null;
    if (f.role === 'keeper' && ph === 'flight' && !k0) {
      // on his toes, skipping across with the line, gloves to the ball
      const rise = smooth((b.z - 0) / 7);
      if (r.spd > 0.35) {
        r.phase += dt * TAU * 2.8;
        const side = r.mx * Math.cos(r.yawV) - r.mz * Math.sin(r.yawV);
        P.keeperShuffle(p, t, rise, r.phase, side >= 0 ? 1 : -1);
      } else P.keeper(p, t, rise);
      watchBall(p, r, f, b, 0.9);
      return 18;
    }
    if (k0 && k0.kind === 'dive') {
      // the captured dive, run so that he is at full stretch as the ball gets there
      if (!r.dive || r.dive.k !== k0) r.dive = planDive(r, k0);
      const q = sim.t - k0.tm, D = r.dive;
      P.dive(p, D.side, clamp(0.24 + q, 0.02, 0.6)); p.tiltZ = 0; p.lift = 0; P.hold(p);
      r.want = { name: D.name, t: diveClock(D, q), hx: 0, fade: 0.13, whole: true };
      const w = q < 0 ? smooth(1 + q / span(k0, 0.24)) : 1 - smooth((q - 0.03) / 0.16);
      if (w > 0) r.fix = inHand(r, k0, q, w, undefined, 0.07);
      if (diveClock(D, q) < DIVE_END - 0.02) return 20;
    } else if (r.dive && !k0 && (one === 'throw' || one === 'run')) r.dive = null;
    if (k0 && k0.kind !== 'dive' && r.tk && r.tk.k === k0 && one !== 'fumble') {
      const K = r.tk, T = K.T, q = sim.t - k0.tm, ct = T.t + q, busy = q < 0.02 || !(one === 'throw' || one === 'thrown');
      if (ct > -0.02 && ct < T.end && busy) {
        const sp = clamp(r.spd / 7.2, 0, 1);
        // at the chest and at a run: his legs go on running while the rest of him takes it, till he has pulled up
        if (q < 0) K.on = K.key === 'mid' && r.spd > 2.4; else if (r.spd < 1.4) K.on = false; K.own = K.on ? 0 : K.own === undefined ? 1 : Math.min(1, K.own + dt / 0.22);          // (own: when his legs stop running he gets down with it, but not all at once)
        if (r.spd > 1.0 && (q < 0 || K.on)) { strideOn(r, dt, sp); P.run(p, r.phase, sp); } else P.hold(p);
        r.want = { name: T.name, t: Math.max(0, ct), hx: 0, fade: 0.15 }; if (K.on) { const L = locoWant(r.spd, true, r); r.want.legs = false; r.want.pace = L ? L.rate : 1; }
        const w = q < 0 ? smooth(1 + q / span(k0, 0.24)) : T.only ? 1 - smooth((q - 0.04) / 0.20) : 1 - smooth((q - 0.10) / 0.26), wide = q < 0 ? smooth(1 + q / span(k0, 0.32)) : 1 - smooth((q - 0.05) / 0.34);
        r.fix = inHand(r, k0, q, w, T.only, T.only ? 0.08 : 0.18);
        r.down = K.on ? null : K.key === 'high' ? { sink: clamp(K.over, -0.25, 0.42) * wide } : { knees: clamp(K.over - 0.06, 0, T.only ? 0.30 : 0.36) * wide * smooth(K.own) };
        return 20;
      }
      if (ct <= -0.02) { const sp = clamp(r.spd / 7.2, 0.04, 1); strideOn(r, dt, sp); P.run(p, r.phase, sp); if (r.spd < 0.6) P.ready(p, t, 0.6, r.seed); watchBall(p, r, f, b, 0.9); r.want = locoWant(r.spd, true, r); return 20; }
    }
    if (one === 'cele') {
      if (f.hero) { P.celebrate(p, t + r.seed); r.want = { name: Math.floor(r.seed * 5) % 2 ? 'cheer' : 'victory', rate: 1, fade: 0.3 }; }
      else P.huddle(p, t, r.seed);
      return 12;
    }
    if (one === 'run' && ph === 'dead' && sim.wicket) {
      const sp = clamp(r.spd / 7.2, 0.04, 1); strideOn(r, dt, sp); P.run(p, r.phase, sp); const wing = f.hero && r.seed % 1 > 0.35;
      if (wing) P.wings(p, t, r.seed); r.want = locoWant(r.spd, !wing, null); return 18;
    }
    if (k0 && k0.kind !== 'dive' && !(ph === 'dead' && f === sim.holder && sim.t - k0.tm > 0.62) && !(one !== 'take' && sim.t - k0.tm > 0.9)) return takePose(r, f, sim, dt, k0, p);
    if (one === 'throw' && f.wind || one === 'thrown' && f.actT < 0.55) {
      const w = one === 'throw' ? f.wind : r.wind || { under: false, T: 0.36 }, q = one === 'throw' ? f.actT - w.T : f.actT;
      r.wind = w;
      if (w.under) { P.underarm(p, q, w.T); return { key: w, T: 0.12 }; }
      const c = throwRel(w);
      P.throwing(p, clamp(0.40 + q * 1.1, 0, 1)); r.want = { name: c.name, t: c.t + q, hx: 0, fade: 0.12 };
      return 30;
    }
    if (one === 'run') {
      const sp = clamp(r.spd / 7.2, 0.04, 1);
      strideOn(r, dt, sp);
      P.run(p, r.phase, sp);
      if (ph === 'flight' || ph === 'play') watchBall(p, r, f, b, sim.holder ? 0.5 : 0.92);
      r.want = locoWant(r.spd, true, r); r.going = r.goes === r.posed ? r.going + dt : 0; r.goes = (r.posed || 0) + 1;
      return lerp(5, 20, smooth(r.going / 0.16));                                          // (out of his crouch, and not with a start)
    }
    // the keeper whips the bails off: gloves through the stumps, then up he goes
    if (f.role === 'keeper' && ph === 'dead' && sim.wicket && sim.wicket.how === 'stumped') {
      if (sim.wicket !== r.stKey) { r.stKey = sim.wicket; r.stT = 0; }
      r.stT += dt;
      if (r.stT < 0.55) {
        P.keeper(p, t, 0.55);
        ballLocal(f.x, f.z, r.yawV, { x: 0, y: 0.62, z: F.STUMP_Z }, tmp);
        P.reach(p, tmp.x, tmp.y, tmp.z, 1 - smooth((r.stT - 0.3) / 0.25));
        return 34;
      }
    }
    // howzat: the keeper, the bowler and the men round the bat turn to the umpire with their arms up
    if (V.appealT > 0 && (ph === 'play' || ph === 'dead') && f !== sim.holder && one !== 'dive' && one !== 'throw'
        && (f.role === 'keeper' || f.role === 'bowler' || /slip|gully|short|silly/i.test(f.pos || '')) && !(sim.wicket && V.appealT < 0.2)) {
      const a = smooth(Math.min(1, (1.7 - V.appealT) / 0.18)) * smooth(Math.min(1, V.appealT / 0.3));
      P.appeal(p, t, r.seed, a);
      if (f.role === 'bowler') turn(r, Math.PI, dt, 7);         // round to the umpire behind him
      return 22;
    }
    if (f === sim.holder) {
      if (ph === 'dead' && sim.wicket) { P.celebrate(p, t + r.seed); p.handR.set(-0.3, 1.9, 0.1); r.want = { name: 'victory', rate: 1, fade: 0.35 }; return 14; }
      P.hold(p); r.want = { name: 'idle', rate: 1, t0: r.seed * 3, fade: 0.3 }; return 16;               // the ball in his hand, and he stands like anyone else
    }
    if (ph === 'dead' && sim.wicket && sim.wicket.how !== 'run out') {
      P.celebrate(p, t + r.seed);
      r.want = { name: CELEB[Math.floor(r.seed * 7) % CELEB.length], rate: 0.9 + (r.seed % 1) * 0.2, t0: (r.seed * 0.37) % 0.5, fade: 0.35 };
      return 10;
    }
    // waiting: keeper crouches, the ring walks in with the bowler and sets itself as he lets go
    if (f.role === 'keeper') {
      let rise = 0;
      if (ph === 'play' || ph === 'dead') rise = 1;
      else if (sim.isSpin === false && ph === 'pre') rise = 0.35;
      P.keeper(p, t, rise);
    } else if (walking > 0.04) {
      const sp = clamp(r.spd / 7.2, 0.02, 0.3);
      strideOn(r, dt, sp);
      if (r.spd > 0.25) P.run(p, r.phase, sp); else P.idle(p, t, r.seed); r.want = locoWant(r.spd, true, r) || { name: 'idle', rate: 1, t0: r.seed * 3, fade: 0.45 };
    } else if (ph === 'runup') { const close = sim.striker && Math.hypot(f.x - sim.striker.x, f.z - sim.striker.z) < 19; P.ready(p, t, smooth(close ? (sim.meter.u - 0.42 - 0.1 * (r.seed % 1)) / 0.24 : (sim.meter.u - 0.80) / 0.17), r.seed); }       // (the men near the bat are down long before the ring is)
    else if (ph === 'flight') P.ready(p, t, 1, r.seed);
    else if (ph === 'play' && !sim.holder && f.role !== 'bowler') P.ready(p, t, 0.4, r.seed);
    else { P.idle(p, t, r.seed); if (f.role !== 'bowler' && !(ph === 'play' && sim.holder)) r.want = { name: 'idle', rate: 1, t0: r.seed * 3, fade: 0.45 }; }
    if (ph === 'flight' || ph === 'play') watchBall(p, r, f, b, 0.9);
    return k;
  }

  // Where and when the striker will meet this ball (known as soon as it is bowled), for his first movement.
  function meeting(sim) {
    // what he has in mind: the computer's plan, or the way the player is holding the stick and the foot he has asked for
    const h = sim.shot && sim.shot.res && sim.shot.res.foot ? { pref: sim.shot.res.foot } : sim.plan ? { pref: sim.plan.foot, key: sim.plan.dir, type: sim.plan.type } : sim.hint && sim.hint.dir ? { pref: sim.hint.foot, key: sim.hint.dir } : { pref: sim.hint && sim.hint.foot, type: 'defend' };   // (nothing held: he shapes to defend, as in shaping, below)
    const key = h.pref + '|' + h.key;
    if (V.ciTraj !== sim.dTraj || V.ciXs !== sim.xs || V.ciKey !== key) {
      if (V.ciTraj !== sim.dTraj) V.foot = null;
      V.ciTraj = sim.dTraj; V.ciXs = sim.xs; V.ciKey = key;
      const ci = sim.dTraj ? BAT.contactInfo(sim.dTraj, sim.xs, h) : null;
      V.ci = ci && { foot: ci.foot, t: ci.c.t, Px: ci.c.x, Py: ci.c.y, Pz: ci.c.z };
    }
    return V.ci;
  }
  // He picks up the length early and his feet go: forward or back is decided well before the bat starts to come down.
  const firstMove = (sim, ci) => clamp((sim.t - (ci.t - 0.44)) / 0.27, 0, 1);
  const trigger = (sim) => (sim.phase === 'pre' ? 0 : sim.phase === 'runup' ? smooth(clamp((sim.meter.u - 0.86) / 0.14, 0, 1)) : 1);

  // Where his hands are held: on the ball, as it comes; and once he has it, it goes with him, however fast he is still sliding
  // soft: how far they give with it (metres), towards the chest: nearly all of that in the first tenth of a second, starting as fast as the ball was going
  const soften = (q) => 1 - Math.exp(-Math.max(0, q) / 0.045);
  const span = (k, most) => clamp(k.tm - k.t0, 0.06, most);                 // how long his hands have to get there: from when he saw that he would have to, however late that is
  function inHand(r, k, q, w, only, soft) {
    const g = r.g.position; if (q < 0 || !r.had || r.had.k !== k) r.had = { k, x: k.x - g.x, z: k.z - g.z, to: null };
    const h = r.had; if (soft && q >= 0) { if (!h.to) { r.g.updateMatrixWorld(true); root.worldToLocal(tmp.setFromMatrixPosition(r.bones[r.proto.idx.chest].matrixWorld)); h.to = new V3(tmp.x - g.x - h.x, tmp.y - k.y, tmp.z - g.z - h.z); h.to.multiplyScalar(Math.min(soft, 0.6 * h.to.length()) / (h.to.length() || 1)); } const s = soften(q); return { x: g.x + h.x + h.to.x * s, y: k.y + h.to.y * s, z: g.z + h.z + h.to.z * s, w, only }; }
    return { x: g.x + h.x, y: k.y, z: g.z + h.z, w, only };
  }
  // What he looks like playing, before he plays it. The last thing a batsman does is decide: by then his feet have gone and his
  // hands have started down for something. For the computer that is the stroke it is about to play; for the player it is the way he
  // is holding the stick (and with nothing held, a straight bat). So a late press finds a swing half made, not a man standing
  // with his bat in the air. If no press comes he checks it there. Only the picture: the engine knows nothing of it.
  const still = Object.assign(() => 0.5, { gauss: () => 0, chance: () => false });
  function shaping(r, bt, sim, ci) {
    const S = Strokes, pl = sim.plan, h = sim.hint, t0 = ci.t - BAT.T_SWING; if (!sim.dTraj || !Arms.ready || sim.t < (pl && pl.t0 ? Math.min(pl.t0, ci.t) : ci.t) - 0.31) return null;
    const dir = pl ? pl.dir : h ? h.dir : null, type = pl ? pl.type : dir ? 'stroke' : 'defend', foot = (pl ? pl.foot : h && h.foot) || null, key = type + dir + foot; let q = r.shape;
    if (!q || q.traj !== sim.dTraj || q.key !== key && sim.t < t0 + 0.05) {
      const res = timed(bt, sim, t0, dir, type, foot); q = r.shape = { traj: sim.dTraj, key, K: null };
      if (res && res.n && res.n.x * res.P.x * 0 === 0) { res.swing = BAT.T_SWING; q.K = S.plan(S.build(res, r.g.position.x, r.g.position.z, r.yawV, true, r.body.scale)); }
      return null;
    }
    const K = q.K; if (!K || !S.work(K)) return null; const u = sim.t - K.tc; if (u < -0.21) return null;
    return { K, u: u < -0.08 ? u : -0.08 + 0.03 * (1 - Math.exp(-(u + 0.08) / 0.03)) };
  }
  // Told so late that there is no time to change his mind, he gets it away with whatever he was shaping to play, if it is off the same foot (but nobody shapes to defend and hits it square on the leg side)
  const HASTE = 0.065;
  const hurried = (r, res, film) => { const S = r.fs, was = S && S.on && S.kind === 'ready' && r.filmed ? r.filmed.name : null; return film && was && was !== film && res.tc - res.t0 < HASTE && !/pull|hook/.test(res.style) && /B$/.test(was) === (res.foot === 'back') && Filmed.has(was) ? was : film; };
  function poseBat(r, bt, sim, dt, striker) {
    r.want = null; r.carry = 0; r.atBall = 0; r.under = null; r.film = null; r.filmOut = 0.4; r.filmOne = true; r.filmSteps = false;
    const p = r.tgt, t = V.time, ph = bt.stage ? 'pre' : sim.phase, b = sim.ball, T = P.tech = bt.tech || BATS.of(bt); P.trig = striker ? trigger(sim) : 0;
    const live = ph === 'flight' || ph === 'play';
    r.sink = null;
    if (bt.act === 'raise') {
      P.idle(p, t, r.seed); P.batCarry(p, false); const up = smooth(clamp(bt.actT / 0.7, 0, 1)); tmp.set(-0.34, 1.98 + 0.03 * Math.sin(t * 2.2), 0.16); p.handR.lerp(tmp, up); tmp.set(0.12, 1, 0.10).normalize(); p.batB.lerp(tmp, up).normalize(); p.batG.copy(p.handR); p.headPitch = -0.16 * up; return 14;
    }
    if (bt.act === 'off') {
      const sp = clamp(r.spd / 7, 0.03, 0.3); strideOn(r, dt, sp); P.run(p, r.phase, sp); P.batCarry(p, true); p.batB.set(0.02, -0.9, 0.42).normalize(); if (!bt.headUp) { p.lean.z += 0.06; p.headPitch = 0.42; } r.want = locoWant(bt.pace || r.spd, true, r); r.carry = 2; return 16;
    }
    if (bt.act === 'wait') { P.idle(p, t, r.seed); P.batCarry(p, false); r.want = { name: 'idle_shift', rate: 0.85, t0: (r.seed * 1.7) % 3, arms: true, hx: 0.6 }; r.carry = 2; return 12; }
    if (bt.dive && sim.t - bt.dive.t < 3.1) {
      // flat out for the line, bat first; then up and dust himself down
      const q = sim.t - bt.dive.t, up = q - 0.95, k = 0.42 / clamp((bt.dive.T || 0.4) * 0.92, 0.16, 0.42);
      P.hold(p); P.batCarry(p, false);
      if (up < 0) { r.want = { name: 'dive_run', t: Math.min(0.735, 0.30 + q * k * 1.25), hx: 0, fade: 0.10 }; r.sink = { to: 0.20, w: smooth(clamp((q * k - 0.14) / 0.24, 0, 1)), reach: smooth(clamp((q * k - 0.10) / 0.24, 0, 1)) }; }
      else { r.want = { name: 'getup_front', t: 2.2 + up * 1.25, hx: 0, fade: 0.28 }; if (up < 0.62) r.sink = { to: 0.19, w: 1 - smooth((up - 0.12) / 0.5), reach: 1 - smooth(up / 0.3) }; }
      return 20;
    }
    // off for a run: but the bat goes through first
    if (striker && bt.act !== 'shot' && live && sim.shot && r.stroke && r.stroke.res === sim.shot.res && r.stroke.film && sim.t - r.stroke.res.tc < THROUGH) { r.film = Filmed.ask(r, r.stroke.film, 'play', { K: r.stroke, u: sim.t - r.stroke.res.tc }); if (r.film) { r.filmOut = 0.34; P.batStance(p, 1, t); return 14; } }
    const moving = r.spd > 0.6 || (ph === 'play' && bt.state === 'run' && bt.v > 0.5);
    if ((bt.state === 'run' || (bt.v > 0.5 && bt.act === 'run')) && moving) {
      const v = ph === 'play' ? Math.max(bt.v, r.spd) : r.spd;
      // All of him from the capture, arms and legs of one stride. Pushing off he leans into it and his first steps are short and quick: a run of its full
      // tempo with less of it in his legs, over a man already down and going
      const now = bt.v || v, acc = dt > 0 ? clamp((now - (r.vWas === undefined ? now : r.vWas)) / dt, -9, 9) : r.acc || 0; r.vWas = now; if (dt > 0) r.acc = lerp(r.acc || 0, acc, 1 - Math.exp(-9 * dt));
      P.idle(p, 0, r.seed); P.batCarry(p, true); p.hip.y -= 0.07; p.lean.set(0, 1, clamp((r.acc || 0) * 0.036, -0.16, 0.20)); p.handR.set(-0.27, 0.95, 0.16); p.handL.set(0.27, 1.0, 0.12); p.batG.copy(p.handR);
      const tall = r.body ? r.body.scale.y : 1, fast = r.gait === 'sprint' ? v > 4.6 : v > 5.0, name = r.gait = fast ? 'sprint' : 'run', nat = NATURAL[name] * tall, rate = clamp(v / nat, 0.84, 1.5);
      r.want = { name, rate, fade: 0.18, arms: true, hx: 0.3, w: clamp(v / (nat * rate), 0.25, 1) }; r.carry = 1;
      if (striker && sim.shot && sim.shot.res.kind !== 'miss') {
        // setting off for a run straight after the stroke: finish the swing as the legs get going
        const res = sim.shot.res, u = sim.t - res.tc, w = smooth((u - 0.16) / 0.26);
        r.filmOut = 0.34; if (w < 1 && r.stroke && r.stroke.res === res && !r.stroke.film) {
          Strokes.pose(scratch, r.stroke, u, 1);
          mixPose(p, scratch, 1 - w);
          if (r.want) r.want.w *= w;                    // the legs take over only as the swing lets go
          return 30;
        }
      }
      return 20;
    }
    if (striker) {
      const ci = live || ph === 'dead' ? meeting(sim) : null;
      if (sim.shot && bt.act === 'shot') {
        // the stroke itself, to the engine's clock: the blade meets the ball when the ball is hit
        const res = sim.shot.res;
        if (res.n) {
          const film = r.stroke && r.stroke.res === res ? r.stroke.film : hurried(r, res, filmFor(r, res));
          if (!r.stroke || r.stroke.res !== res) { const gs = !film && r.shape && r.shape.traj === sim.dTraj && r.shape.K; r.stroke = Strokes.build(res, r.g.position.x, r.g.position.z, r.yawV, !!film, r.body.scale, gs && !gs.steps ? gs : null); r.stroke.film = film; if (film && res.kind === 'miss') r.stroke.P.x = aimed(r.stroke.name, r.stroke.P.x, r.stroke.P.y); r.strokePre = ci ? firstMove(sim, ci) : 0; r.shape = null; }
          const K = r.stroke, u = sim.t - res.tc;
          if (film) {
            r.filmOut = 0.8; r.filmSteps = true; const ends = ENDS[sim.wicket && sim.wicket.id === bt.id ? 'out' : res.kind === 'miss' ? 'miss' : res.type === 'defend' ? 'defend' : 'stroke']; if (u < ends) { r.film = Filmed.ask(r, film, 'play', { K, u, T: clamp(K.late ? K.left + K.late : K.left * 0.9, 0.05, 0.16) }); if (r.film) { P.batStance(p, 1, t); return 14; } }
            P.batWatch(p, t); watchBall(p, r, bt, b, 1); return u < ends + 0.6 ? 5 : 12;
          }
          r.filmOut = clamp(K.left * 0.95, 0.05, 0.2); r.filmOne = false; Strokes.pose(p, K, u, r.strokePre); r.atBall = 1 - smooth(clamp((Math.abs(u) - 0.004) / 0.045, 0, 1));
          const w = smooth((u - K.F - (res.type === 'defend' ? 0.30 : 0.26)) / 0.62);
          if (w > 0) { P.batWatch(scratch, t); watchBall(scratch, r, bt, b, 1); mixPose(p, scratch, w); const arc = Math.sin(Math.PI * w); p.handL.x += 0.12 * arc; p.handL.z += 0.17 * arc; p.handR.z += 0.17 * arc; p.batG.z += 0.17 * arc; if (w >= 1) return 12; }       // the hands come down round in front of him
          else if (u > 0) watchBall(p, r, bt, b, 0.9 * smooth((u - 0.03) / 0.25));
          r.under = { K, u };
          return { key: K, T: K.join, Tb: K.joinB, by: K.left };
        }
        P.batWatch(p, t); return 10;
      }
      if (bt.act === 'stance') {
        if (ph === 'pre' || ph === 'runup') r.under = { idle: t + r.seed, w: ph === 'pre' ? 1 : 1 - 0.7 * smooth((sim.meter.u - 0.55) / 0.3) };        // shifting his weight about, less and less as the bowler gets to him
        // waiting: tapping the crease his own way, or with the bat already up; now and then a look round the field
        if (ph === 'pre') { P.batStance(p, T.guard + T.tap[1] * Math.pow(Math.max(0, Math.sin(t * T.tap[0] + r.seed)), 2), t); if (T.key === 'shuffle') { p.hip.y += 0.012 * Math.sin(t * 7.2); p.hip.x += 0.02 * Math.sin(t * 3.6); } return 16; }
        if (ph === 'runup') {
          const filmed = Filmed.has(DRIVE), m = sim.meter.u, lift = filmed ? lerp(T.guard, 1, smooth((m - WAIT + 0.24) / 0.22)) : lerp(T.guard, Math.max(T.guard, P.LIFT), smooth((m - 0.52) / 0.45)), still = 1 - smooth((m - (filmed ? 0.32 : 0.55)) / (filmed ? 0.1 : 0.3));
          P.batStance(p, lift + T.tap[1] * still * Math.pow(Math.max(0, Math.sin(t * T.tap[0] + r.seed)), 2) + 0.012 * Math.sin(t * 6) * lift, t); if (filmed && m > WAIT) r.film = Filmed.ask(r, DRIVE, 'wait', { t: V.time, near: (m - WAIT) / 0.38, T: 0.5, steps: true });
          return 14;
        }
        if (sim.leave && ci && live && sim.t < ci.t + 0.35) {
          const w = smooth((sim.t - (ci.t - 0.36)) / 0.26);
          if (w > 0) { if (sim.leave === 'duck') Strokes.duck(p, w, r.yawV); else Strokes.leave(p, w, r.yawV); watchBall(p, r, bt, b, 0.8); return 26; }
        }
        if (ph === 'flight' && ci && b.z < bt.z + 0.3) {
          const S = Strokes, u = sim.t - ci.t, sh = shaping(r, bt, sim, ci); if (Filmed.has(DRIVE)) { r.film = shapes(r, bt, sim, ci); r.filmOut = 0.22; r.filmOne = false; }
          if (sh) { S.pose(p, sh.K, sh.u, firstMove(sim, ci)); r.under = { K: sh.K, u: sh.u }; return { key: sh.K, T: 0.12, Tb: 0.18 }; }
          P.batReady(p, ci, firstMove(sim, ci), bt.x, bt.z, r.yawV, t, clamp(sim.t / Math.max(0.12, ci.t - S.DOWN), 0, 1), clamp((u + S.DOWN) / S.DOWN, 0, 1));
          if (!r.gaze) watchBall(p, r, bt, b, 0.9);
          return 24;
        }
        if (r.fs && r.fs.on && r.fs.kind === 'ready') { r.filmOut = 0.75; r.filmSteps = true; }          // (he had gone forward or back to it: his boots come back one after the other)
        P.batWatch(p, t);                              // let it go, or it has gone past: relax and look where it went
        if (live) watchBall(p, r, bt, b, 0.9);
        return 8;
      }
    }
    // the other batsman: strolling out of his ground as the ball is bowled, otherwise leaning on his bat
    if (r.spd > 0.35) {
      const sp = clamp(r.spd / 7, 0.03, 1);
      strideOn(r, dt, sp);
      P.run(p, r.phase, sp); P.batCarry(p, true); r.want = locoWant(r.spd, r.spd < 2.1, r);
      if (live) watchBall(p, r, bt, b, 0.7);
      return 16;
    }
    P.idle(p, t, r.seed); P.batCarry(p, false);
    if (live) watchBall(p, r, bt, b, 0.8);
    return 12;
  }

  // ---- eyes. Whatever his body is doing, a cricketer is watching something: the ball while it is live, the man running in,
  // the batsman, a mate. Heads are turned after the pose is set, so captured movement and the game's own both get it.
  const eye = new V3(), eyeAt = { x: 0, y: 0, z: 0 }, qBat = new THREE.Quaternion();
  function lookFielder(r, f, sim, dt) {
    if (!r.gaze || !r.body.visible) return;
    if (f.stage) { r.gaze(null, 0, dt, 6); return; }
    const ph = sim.phase, b = sim.ball, run = r.clipW > 0.5; let w = 0.9, k = 9, at = null;
    if (ph === 'flight' || ph === 'play') { at = f === sim.holder ? (f.act === 'throw' || f.act === 'thrown' ? { x: 0, y: 1.0, z: b.z > 0 ? F.STUMP_Z : -F.STUMP_Z } : null) : b; const on = f.take || !sim.holder && f === sim.primary; w = on ? 1 : run ? 0.75 : 0.92; k = on ? 16 : 12; }      // the man going for it never takes his eyes off it
    else if (ph === 'pre' || ph === 'runup') { if (f.role === 'bowler') { at = { x: 0, y: 0.6, z: F.STUMP_Z }; w = run ? 0.85 : 0.7; } else { const bw = sim.fielders[0]; at = { x: bw.x, y: 1.5, z: bw.z }; } }
    else if (ph === 'dead') { if (r.want && /cheer|victory|fist|clap|dis|def/.test(r.want.name)) { w = 0.35; at = sim.wicket ? null : b; } else at = b.lost || sim.boundary ? { x: b.x, y: 2, z: b.z } : { x: 0, y: 1.4, z: 0 }; k = 4; }
    if (at) { mine(r, at.x, at.y, at.z, eye); if (Math.hypot(eye.x, eye.z) < 0.35 && eye.y < 1.9 && eye.y > 1.1) at = null; }
    r.gaze(at ? eye : null, w, dt, k);
  }
  // How far in front of his body the toe of a batsman's bat is when he runs it in, as the engine has it: home once he is past GROUND_Z means the toe is on the line.
  const REACH = F.CREASE_Z - SimK.GROUND_Z, lo = new THREE.Vector3(), IN = { G: new THREE.Vector3(), B: new THREE.Vector3() }, AX = new THREE.Vector3(1, 0, 0);
  // Coming home he gets down and slides the bat in ahead of him, its toe exactly where the umpires measure it; up again once he has pulled up.
  function runIn(r, bt, sim, dt) {
    const E = bt.z > 0 ? 1 : -1, h = E * bt.z, live = !bt.stage && (sim.phase === 'play' || sim.phase === 'dead') && !!r.palmsTo && r.body.visible;
    const toward = Math.cos(bt.face) * E > 0, was = r.bring || 0;
    if (!live || r.fresh || !was) r.near = 0; if (!live || r.fresh) r.bring = 0;
    if (!live) return;
    if (bt.dive) { r.bring = 0; return; }
    const want = toward && bt.act === 'run' && bt.v > 0.5 ? smooth(clamp((h - 5.45) / 2.40, 0, 1)) : was > 0.3 && bt.state === 'run' && bt.v < 0.3 && h > 7.9 ? was : 0;
    const w = r.bring = want >= was ? want : Math.max(want, was - 3.2 * dt); if (w < 0.01) return;
    const S = r.proto.idx.spine, sp = S.slice(1).concat(S.length > 1 ? [] : S), e = smooth(w);
    if (!r.bent) { r.bare = Clips.keep(r, r.bare); r.bent = true; }             // (how he was without it: the next picture starts from there, or the bend would build on itself)
    r.settle(0.17 * e); for (const i of sp) r.bend(i, AX, 0.62 * e / sp.length); r.bend(r.proto.idx.head, AX, -0.50 * e); r.bendEnd(); Clips.holdBat(r);
    // the toe, in his own space: ahead of him along the pitch, a little outside his bat hand
    lo.set(0, 0, 0); r.g.updateMatrixWorld(true); r.palmWorld(true, hA); root.worldToLocal(hA); lo.set(lerp(bt.x, hA.x, 0.8), 0.05, E * (h + REACH)); root.localToWorld(lo); r.toBody(lo);
    const L = r.batLen || (r.batLen = batLength(r.bat)), up = 0.50, run = Math.sqrt(L * L - (up - 0.05) * (up - 0.05)); hB.set(0, 0, E * (h + REACH - run)); hB.x = lerp(bt.x, hA.x, 0.8); hB.y = up; root.localToWorld(hB); r.toBody(hB);
    IN.G.copy(hB); IN.B.subVectors(lo, hB).normalize(); 
    reachBat(r, e, dt);
    // and the last centimetre or two, all of him
    toeAt.set(0, r.batLen, 0).applyQuaternion(r.bat.quaternion).add(r.bat.position); r.body.localToWorld(toeAt); root.worldToLocal(toeAt); const near = clamp(E * (h + REACH) - toeAt.z, -0.12, 0.12) * smooth((e - 0.5) / 0.5);
    r.near = (r.near || 0) + clamp(near - (r.near || 0), -1.2 * beat(dt), 1.2 * beat(dt)); r.g.position.z += r.near;               // (he does not start forward or back for it)
  }
  // One hand, the bat fast in it, stretched out so that the bat lies along IN.B with its handle near IN.G and its toe just where that puts it (his own space). The wrist
  // only bends as far as a wrist does; what it cannot do the arm makes good. w: how much of all that
  const LOOSE = 0.5, toeAt = new THREE.Vector3(), palmAt = new THREE.Vector3(), toeWant = new THREE.Vector3(), qSw = new THREE.Quaternion(), qTw = new THREE.Quaternion(), qF0 = new THREE.Quaternion(), qH0 = new THREE.Quaternion();
  function reachBat(r, w, dt) {
    if (w < 0.004) return; const A = r.proto.idx.R, L = r.batLen || (r.batLen = batLength(r.bat));
    r.palmWorld(true, palmAt); r.body.worldToLocal(palmAt); toeAt.set(0, L, 0).applyQuaternion(r.bat.quaternion).add(r.bat.position);
    toeWant.copy(IN.G).addScaledVector(IN.B, L); toeWant.lerpVectors(toeAt, toeWant, w); palmAt.lerp(IN.G, w);
    const B = r.bones, cold = r.turned === undefined || r.fresh || !(r.reached === r.posed - 1), dir = new THREE.Vector3(); r.reached = r.posed;
    // the hand put so that the bat lies along `dir`, turned about itself by a; gives how far short of that his wrist leaves it
    const lay = (a) => {
      B[A.farm].quaternion.copy(qF0); B[A.hand].quaternion.copy(qH0); r.refresh(); r.bendEnd(); Clips.holdBat(r); hB.set(0, 1, 0).applyQuaternion(r.bat.quaternion);
      qSw.setFromUnitVectors(hB, dir).multiply(r.Rw[A.hand]).premultiply(qTw.setFromAxisAngle(dir, a)); r.put(A.hand, qSw); r.tight = false; r.tendons(); r.bendEnd(); Clips.holdBat(r);
      // a loose hold: held at the end of the handle like this, the bat gives a little in the fingers
      hB.set(0, 1, 0).applyQuaternion(r.bat.quaternion); const off = hB.angleTo(dir); if (off > 1e-3) { qTw.setFromUnitVectors(hB, dir); qSw.identity().slerp(qTw, Math.min(1, LOOSE / off)); r.palmWorld(true, hA); r.body.worldToLocal(hA); r.bat.position.sub(hA).applyQuaternion(qSw).add(hA); r.bat.quaternion.premultiply(qSw); }
      return Math.max(0, off - LOOSE) + 0.05 * off;
    };
    const put = () => { r.palmsTo(palmAt.x, palmAt.y, palmAt.z, 1, 'R'); Clips.holdBat(r); qF0.copy(B[A.farm].quaternion); qH0.copy(B[A.hand].quaternion); dir.copy(IN.B); if (w < 1) { hB.set(0, 1, 0).applyQuaternion(r.bat.quaternion); dir.lerpVectors(hB, IN.B, w).normalize(); } };
    const look = (c, n, st) => { let best = 9, at = c; for (let q = -n; q <= n; q++) { const a = c + q * st, e = lay(a) + 0.02 * Math.abs(a); if (e < best) { best = e; at = a; } } return at; };
    const miss = () => { toeAt.set(0, L, 0).applyQuaternion(r.bat.quaternion).add(r.bat.position); return hB.subVectors(toeWant, toeAt).length(); };
    // the arm feels its way to it: each go starts from what the last one missed by, and the best of them is kept. Nothing good enough: again, from the other ways of holding it
    // (sure: and only as far as he has got with it. As he starts to go down for the line it is enough that the bat comes round: his hand goes there by the straight way)
    const from = palmAt.clone(), good = { d: 9, a: 0, p: new THREE.Vector3() }, sure = smooth(clamp((w - 0.45) / 0.45, 0, 1));
    const fine = r.close > 300, near = fine ? 0.004 : 0.02;                    // (seen from the stand, two centimetres will do: this is the dearest thing he does)
    for (let go = 0; go < (fine && sure ? 2 : 1) && (!go || good.d > 0.03); go++) {
      palmAt.copy(from); let a = cold || go || r.turned === undefined ? null : r.turned;
      for (let k = 0; k < (fine ? 8 : 4); k++) {
        put(); if (a === null) a = look(0, go ? 18 : fine ? 10 : 4, go || fine ? Math.PI / 18 : 0.4); else if (k < (fine ? 2 : 1)) a = look(a, fine ? 2 : 1, 0.08); lay(a); const d = miss(), step = hB.clone();
        if (d < good.d) { good.d = d; good.a = a; good.p.copy(palmAt); } if (d < near) break;
        if (!sure) break; palmAt.addScaledVector(step, (k < 3 ? 0.9 : 0.6) * sure); step.subVectors(palmAt, from); if (step.length() > 0.32 * sure) palmAt.copy(from).add(step.setLength(0.32 * sure));
      }
    }
    if (miss() > good.d + 0.001) { palmAt.copy(good.p); put(); lay(good.a); } r.turned = good.a; r.awry = good.d; follow(r, w, dt);
  }
  // What is easiest for his arm changes from one picture to the next, now and then to another way of holding it altogether, his hand turned over, bat and all. He does not
  // jump to it: his arm is always on its way there, QUICK about it (per second), and never faster than an arm is (SWIFT, radians in a second). All the while the toe of the
  // bat is where it is to be: that much it gives in his fingers
  const beat = (dt) => (dt > 0 ? Math.max(dt, 1 / 60) : 1);                 // (in slow motion as good as at once; and when time stands still, for a verdict, he is exactly where he was)
  const QUICK = 36, SWIFT = 20, qAt = new THREE.Quaternion(), pAt = new THREE.Vector3(), way = new THREE.Vector3();
  function follow(r, w, dt) {
    const A = r.proto.idx.R, B = r.bones, L = [A.uarm, A.farm, A.hand], m = r.follows || (r.follows = { n: -9, was: L.map(() => new THREE.Quaternion()), q: new THREE.Quaternion(), p: new THREE.Vector3() });
    const inHand = () => { r.ensure(A.hand); qTw.copy(r.Rw[A.hand]).invert(); qAt.copy(qTw).multiply(r.bat.quaternion); pAt.copy(r.bat.position).sub(r.Pw[A.hand]).applyQuaternion(qTw); }, toe = (o) => o.set(0, r.batLen, 0).applyQuaternion(r.bat.quaternion).add(r.bat.position); inHand();
    if (m.n === r.posed - 1 && !r.fresh) {
      const h = beat(dt), g = smooth(w / 0.3), part = lerp(1, 1 - Math.exp(-QUICK * h), g), most = lerp(9, SWIFT * h, g), go = (a, b) => { const an = a.angleTo(b); return an > 1e-4 ? Math.min(part, most / an) : 1; }; toe(way);
      L.forEach((i, k) => { const q = B[i].quaternion; qSw.copy(m.was[k]).slerp(q, go(m.was[k], q)); q.copy(qSw); }); r.refresh(); r.tight = false; r.tendons(); r.bendEnd();
      qSw.copy(m.q).slerp(qAt, go(m.q, qAt)); r.bat.quaternion.multiplyQuaternions(r.Rw[A.hand], qSw); r.bat.position.lerpVectors(m.p, pAt, part).applyQuaternion(r.Rw[A.hand]).add(r.Pw[A.hand]);
      r.palmWorld(true, hA); r.body.worldToLocal(hA); qSw.setFromUnitVectors(toe(toeAt).sub(hA).normalize(), way.sub(hA).normalize()); r.bat.position.sub(hA).applyQuaternion(qSw).add(hA); r.bat.quaternion.premultiply(qSw); inHand();
    }
    L.forEach((i, k) => m.was[k].copy(B[i].quaternion)); m.q.copy(qAt); m.p.copy(pAt); m.n = r.posed;
  }
  const batLength = (bat) => { let y = 0; for (const m of bat.children) if (m.geometry) { m.geometry.computeBoundingBox(); y = Math.max(y, m.position.y + m.geometry.boundingBox.max.y); } return y || 0.72; };
  // On the run: the bat in one hand, blade forward and down, going with the arm. The capture's fist had nothing in it: turned, as far as a wrist will, to where a bat hangs from it
  const aim = new THREE.Vector3();
  function carryBat(r, dt) {
    const go = r.carry && r.body.visible && r.CL && r.CL.cur ? smooth(clamp(r.CL.cur.w * 1.4, 0, 1)) : 0; r.carried = r.fresh ? go : lerp(r.carried || 0, go, 1 - Math.exp(-14 * dt)); const w = r.carried; if (w < 0.02 || !r.palmsTo || !r.body.visible) return;
    const A = r.proto.idx.R; if (!r.bent) { r.bare = Clips.keep(r, r.bare); r.bent = true; }
    r.palmWorld(true, hA); r.body.worldToLocal(hA); hB.set(0, 1, 0).applyQuaternion(r.bat.quaternion); if (r.carry !== 1 && r.carryWas !== 1) aim.set(-0.10, -1, 0.16 + 0.35 * clamp(hA.z, -0.25, 0.35)).normalize(); else aim.set(0.02, -0.88, 0.34 + 0.6 * clamp(hA.z, -0.25, 0.35)).normalize(); if (r.carry) r.carryWas = r.carry; aim.lerpVectors(hB, aim, w).normalize();
    r.ensure(A.hand); qSw.setFromUnitVectors(hB, aim).multiply(r.Rw[A.hand]); r.put(A.hand, qSw); r.tight = false; r.tendons(); r.bendEnd(); Clips.holdBat(r);
    hB.set(0, 1, 0).applyQuaternion(r.bat.quaternion); const off = hB.angleTo(aim); if (off > 1e-3) { qTw.setFromUnitVectors(hB, aim); qSw.identity().slerp(qTw, Math.min(1, LOOSE / off)); r.palmWorld(true, hA); r.body.worldToLocal(hA); r.bat.position.sub(hA).applyQuaternion(qSw).add(hA); r.bat.quaternion.premultiply(qSw); }
  }
  // Full length for the line: his slide along the ground is what puts the toe of the bat where it is measured. Eased out as he gets up.
  function slideIn(r, bt, sim, dt) {
    if (!bt.dive || !r.bat) { r.slid = 0; if (r.slide && !r.fresh) r.g.position.z += r.slide *= Math.exp(-4 * dt); else r.slide = 0; return; }                    // (sent on his way before he was up: what is left of it goes as he does)
    const q = sim.t - bt.dive.t, E = Math.cos(bt.face) > 0 ? 1 : -1, w = smooth(clamp(q / clamp((bt.dive.T || 0.4) * 0.92, 0.16, 0.42), 0, 1)) * (1 - smooth(clamp((q - 1.1) / 1.5, 0, 1))), L = r.batLen || (r.batLen = batLength(r.bat));
    if (q < 0.95) { lo.set(0, L, 0).applyQuaternion(r.bat.quaternion).add(r.bat.position); r.g.updateMatrixWorld(true); r.body.localToWorld(lo); root.worldToLocal(lo); r.slid = E * (bt.z + E * REACH - lo.z); }
    r.g.position.z += r.slide = E * w * (r.slid || 0);
  }
  function lookBat(r, bt, sim, dt, striker) {
    if (!r.gaze || !r.body.visible) return;
    if (bt.stage && bt.act !== 'stance') {
      if (bt.act !== 'wait' && !(bt.act === 'off' && bt.headUp)) { r.gaze(null, 0, dt, 6); return; }
      const s = r.yawV + 0.55 * Math.sin(r.seed * 5 + Math.floor((bt.actT + r.seed) / 1.15) * 2.4), px = bt.x + Math.sin(s) * 40, pz = bt.z + Math.cos(s) * 40; mine(r, px, 1.9, pz, eye); r.gaze(eye, 0.75, dt, 4); return;           // from one fielder to the next
    }
    const ph = bt.stage ? 'pre' : sim.phase, b = sim.ball, bw = sim.fielders[0]; let at = null, w = 0.9, k = 9;
    const res = striker && bt.act === 'shot' && sim.shot && sim.shot.res, u = res ? sim.t - res.tc : 9;
    if (res && res.n && res.kind !== 'miss' && ph === 'play' && u < 0.14) { at = res.P; w = 1; k = 14; }                       // head still, eyes on the place where he hit it, before he looks up
    else if (ph === 'pre' || ph === 'runup') at = { x: bw.x, y: 1.5, z: bw.z }; else if (ph === 'flight' || ph === 'play') at = b; else if (sim.wicket && sim.wicket.id === bt.id) { w = 0; } else at = sim.boundary || b.lost ? { x: b.x, y: Math.max(2, b.y), z: b.z } : null;
    if (r.carry && at === b) { ballLocal(bt.x, bt.z, r.yawV, b, tmp); if (Math.abs(Math.atan2(tmp.x, tmp.z)) > 1.15) at = { x: bt.x + Math.sin(r.yawV) * 12, y: 1.5, z: bt.z + Math.cos(r.yawV) * 12 }; w = 0.7; k = 6; }      // running: at the ball while it is ahead of him, and otherwise where he is going
    if (striker && ph === 'flight') {                                                                       // the ball, from the hand to the bat. It passes him faster than a head can turn: for the last of it he looks at where he is going to hit it, and it comes to him there
      w = 1; k = 18; const c = res && res.n ? res : null, m = c ? null : meeting(sim), to = c ? c.tc - sim.t : m ? m.t - sim.t : 9, g = smooth((0.17 - to) / 0.13);
      if (g > 0 && (c || m)) { const x = c ? c.P.x : m.Px, y = c ? c.P.y : m.Py, z = c ? c.P.z : m.Pz; at = eyeAt; at.x = lerp(b.x, x, g); at.y = lerp(b.y, y, g); at.z = lerp(b.z, z, g); }
    }
    if (at) mine(r, at.x, at.y, at.z, eye); r.gaze(at ? eye : null, w, dt, k);
  }
  // the lids come down now and then on anyone seen close to
  function blink(r, dt, who, sim) {
    if (!r.express) return; r.who = who;
    if (!(r.close > 420) || !r.body.visible) { if (r.expr) r.express(null); return; }
    r.blk = (r.blk === undefined ? r.seed : r.blk) + dt; const c = r.blk % (2.6 + (r.seed % 1.7)), q = c < 0.17 ? Math.sin(c / 0.17 * Math.PI) : 0, m = r.mood || (r.mood = Object.assign({ on: false }, CALM));
    const w = who && sim ? feels(r, who, sim) : CALM, snap = !m.on || r.cut; m.on = true; for (const k in CALM) m[k] = snap ? w[k] : m[k] + (w[k] - m[k]) * (1 - Math.exp(-dt * (w[k] > m[k] ? 9 : 3.5)));        // it comes over him quicker than it goes
    r.express(Object.assign({ blink: q * (1 - 0.5 * m.squint) }, { smile: m.smile, shout: m.shout, squint: m.squint, frown: m.frown, brow: m.brow, sad: m.sad }));
  }
  // (for the tools: his face as it will be in a moment)
  function feel(r, sim) { const w = Object.assign({}, r.who ? feels(r, r.who, sim) : CALM); r.mood = Object.assign({ on: true }, w); r.express(w); }
  // What he feels, on his face: the sun in his eyes, his mind on the ball, the effort, and what came of it. f: a fielder or a batsman of the game's (or the umpire)
  const CALM = { smile: 0, shout: 0, squint: 0, frown: 0, brow: 0, sad: 0 }, FEEL = Object.assign({}, CALM);
  function feels(r, f, sim) {
    const E = Object.assign(FEEL, CALM), s = r.seed, own = (n) => (Math.sin(s * 12.9898 * n + n) * 43758.5453 % 1 + 1) % 1, ph = f.stage ? 'stage' : sim.phase, t = sim.t, bats = V.bats.includes(r), ump = r === V.umpire, up = r.has && r.has.shades, want = (r.want && r.want.name) || '';
    if (!world.night && !up) E.squint = 0.12 + 0.30 * own(1); E.frown = 0.12 * own(2); E.smile = 0.14 * own(3);
    const set = (o) => { for (const k in o) E[k] = Math.max(E[k], o[k]); }, call = () => 0.62 + 0.38 * Math.sin(t * 5.5 + s * 7);
    if (ump) return E;
    if (ph === 'stage') { if (f.glad !== undefined || f.act === 'raise') { set({ smile: 1, shout: 0.35 * call() }); E.frown = 0; } else if (/clap|cheer|victory|fist/.test(want)) set({ smile: 0.7 }); else if (/dis|def/.test(want) || f.act === 'off') set({ sad: 0.8, frown: 0.2 }); return E; }
    if (ph === 'pre') { set({ frown: 0.2 }); return E; }
    if (ph === 'runup') { set({ frown: bats ? 0.5 : 0.35, squint: 0.35 }); if (f.role === 'bowler') set({ frown: 0.6 }); E.smile = 0; return E; }
    if (ph === 'flight' || ph === 'play') {
      E.smile = 0; set({ frown: 0.4, squint: 0.4 });
      if (f.role === 'bowler' && ph === 'flight') set({ frown: 0.9, shout: 0.16, sad: 0.25 });                                         // the effort of letting it go
      else if (bats && f.act === 'shot' && sim.shot) { const u = t - sim.shot.res.tc; if (u > -0.15 && u < 0.35) set({ frown: 0.9, shout: 0.10 }); }
      else if (bats && f.v > 3) set({ shout: 0.18, brow: 0.3 }); else if (f.take || f.act === 'dive') set({ brow: 0.5, shout: 0.18 }); return E;
    }
    if (ph === 'dead') {
      E.frown *= 0.5; const wkt = sim.wicket, bd = sim.boundary;
      if (bats) { if (wkt) set(wkt.id === f.id ? { sad: 0.9, frown: 0.35 } : { sad: 0.45 }); else if (bd) set(sim.striker === f ? { smile: bd === 6 ? 0.9 : 0.6 } : { smile: 0.45 }); return E; }
      if (wkt) { const lead = f.hero || f.role === 'bowler'; set(lead ? { smile: 0.8, shout: 0.85 * call(), brow: 0.25 } : { smile: 1, shout: (own(4) < 0.6 ? 0.45 : 0.15) * call() }); E.frown = lead ? 0.35 : 0; E.sad = 0; }
      else if (/dis|def/.test(want) || f.act === 'fumble' || f.done && f.done.act === 'fumble') set({ sad: 1, frown: 0.4, shout: 0.08 }); else if (bd) set(f.role === 'bowler' ? { sad: 0.55, frown: 0.7 } : { sad: 0.35 }); else if (/clap/.test(want)) set({ smile: 0.6 });
    }
    return E;
  }

  const tmpW = new THREE.Vector3(), fwdW = new THREE.Vector3();
  // shadows are drawn for the stretch of ground in front of the camera: tight when it is close, wide from the stands
  function aimShadows(c) {
    if (!world.focusShadow) return;
    c.getWorldDirection(fwdW);
    const hit = fwdW.y < -0.02 ? Math.min(140, c.position.y / -fwdW.y) : 140;
    const L = Math.hypot(fwdW.x, fwdW.z) || 1, reach = Math.min(hit * L, 75);
    // on a long lens only the stretch of ground that is in the picture, from the nearest that shows to a little way past what the shot is of: spread over the whole field
    // the shadow map is so coarse that it comes out as a pattern of dots on a bare arm
    const d = cam.pos.distanceTo(cam.tgt), f2 = c.fov * Math.PI / 360;
    if (c.fov < 26 && d < 120 && cam.tgt.y < 6) {
      const down = Math.asin(clamp(-fwdW.y, -1, 1)) + f2, n = Math.min(down > 0.01 ? c.position.y / Math.tan(down) : d, d - 2.5), far = d + Math.max(9, d * 0.3), r = Math.max((far - n) / 2 * 1.06 + 1.5, d * Math.tan(f2) * c.aspect * 1.15 + 2);
      if (!(V.shR > r && V.shR < r * 1.4 + 1)) V.shR = Math.ceil(r * 1.12 / 2) * 2; const m = Math.max(n, 0) + (far - Math.max(n, 0)) / 2;
      world.focusShadow(c.position.x + fwdW.x / L * m, c.position.z + fwdW.z / L * m, V.shR); return;
    }
    world.focusShadow(c.position.x + fwdW.x / L * reach * 0.62, c.position.z + fwdW.z / L * reach * 0.62, reach * 0.8 + 5);
  }
  function placeBlob(r) {
    const s = V.flip ? -1 : 1;
    r.blob.position.set(r.g.position.x + s * 0.09, 0.025, r.g.position.z - s * 0.06);
    r.blob.rotation.z = (V.flip ? Math.PI : 0) + 0.95;
    // where his real shadow falls the soft patch is only a touch of darkness under the feet
    if (r.blob.material.userData && world.shadowAt) {
      r.g.getWorldPosition(tmpW);
      const real = world.shadowAt(tmpW.x, tmpW.z);
      r.blob.material.opacity = (r.blob.userData.op || 0.42) * (real ? 0.3 : 1);
      if (real) r.blob.position.set(r.g.position.x, 0.025, r.g.position.z);
    }
  }

  // ---- cameras (worked out in play coordinates, then turned to the world)
  // The angles the player can switch between. Positions are in play coordinates: the bowler runs in from -Z
  // and the striker stands near +9; a right-hander's off side is +X.
  const CAMS = {
    bat: [
      { key: 'tv', short: 'Broadcast', name: 'Broadcast, behind the bowler\u2019s arm', pos: [0.3, 7.6, -47], tgt: [0, 0.9, 8.5], fov: 7, push: 0.115 },
      { key: 'behind', short: 'Behind', name: 'Behind the batsman', pos: [0.95, 3.15, 17.6], tgt: [0.12, 1.12, 0], fov: 31 },
      { key: 'side', short: 'Side on', name: 'Side on, from the off side', pos: [16, 2.6, 5.6], tgt: [0, 1.0, 5.4], fov: 25 },
      { key: 'keeper', short: 'Keeper', name: 'Over the keeper\u2019s shoulder', pos: [0.95, 2.05, 13.4], tgt: [0.05, 0.95, 0], fov: 40 },
      { key: 'high', short: 'High', name: 'High behind the batsman', pos: [0, 14, 32], tgt: [0, 0.5, -4], fov: 28 },
    ],
    bowl: [
      { key: 'tv', short: 'Broadcast', name: 'Broadcast, behind the bowler\u2019s arm', pos: [0.3, 7.6, -47], tgt: [0, 0.9, 8.5], fov: 7, push: 0.15, y0: 11 },
      { key: 'behind', short: 'Behind', name: 'Behind the bowler', pos: [1.0, 4.3, -28.5], tgt: [0, 0.9, 3.5], fov: 24 },
      { key: 'batend', short: 'Batsman\u2019s end', name: 'From the batsman\u2019s end', pos: [1.1, 5.0, 18.5], tgt: [0, 0.5, -2], fov: 32 },
      { key: 'side', short: 'Side on', name: 'Side on', pos: [-18, 3.2, 1.0], tgt: [0, 0.9, 1.0], fov: 40 },
      { key: 'high', short: 'High', name: 'High behind the bowler', pos: [0, 21, -30], tgt: [0, 0, 1], fov: 30 },
    ],
  };
  // where a replay is shown from: down the pitch on a long lens for anything at the stumps, square of the wicket for the rest
  const RCAMS = { stumps: { pos: [0.4, 8.6, -41], tgt: [0, 0.7, 9.6], fov: 7 }, field: { pos: [17, 3.0, 6.2], tgt: [0, 1.0, 6.4], fov: 27 },
                  // the third umpire's: square on to the popping crease at either end
                  tvS: { pos: [15, 1.1, F.CREASE_Z], tgt: [0, 0.78, F.CREASE_Z - 0.7], fov: 11.5, crease: 1 }, tvN: { pos: [15, 1.1, -F.CREASE_Z], tgt: [0, 0.78, -F.CREASE_Z - 0.6], fov: 11.5, crease: 1 } };
  // Replay cameras that move: low beside the batsman through the stroke; on the ball all the way, from behind the arm; on
  // the man under it; along the crease for a run-out.
  // The lens. Only a picture that nobody has to play by is shallow: replays, the umpire's review, the cutaways between balls and the ground behind the menu. With a ball
  // to be hit, bowled or caught everything is sharp. It is set on somebody, not at a distance (updateCamera measures that, and pulls the focus from one man to the next)
  const lens = (x, y, z, range, blur, held) => { V.lens = { on: [x, y, z], range, blur, held: !!held }; };
  // whom a replay is about just now: the bowler until he has let go; then, while the ball is on its way, round to the man on strike; and once it has been hit the ball, or whoever is diving for it or under it
  function about(sim, range, blur, held) {
    const st = sim.striker, bw = sim.fielders[0], b = sim.ball, ph = sim.phase;
    if (ph === 'pre' || ph === 'runup') return lens(bw.x, 1.2, bw.z, range, blur, held);
    if (ph === 'flight') { const k = smooth(clamp(sim.t / 0.30, 0, 1)); return lens(lerp(bw.x, st.x, k), 1.1, lerp(bw.z, st.z, k), range, blur, held); }
    if (Math.hypot(b.x - st.x, b.z - st.z) < 3 || !sim.touchedBat) return lens(st.x, 1.0, st.z, range, blur, held);
    let who = null, nd = 4.5; for (const f of sim.fielders) if (f.take || /dive|catch|slide/.test(f.act)) { const d = Math.hypot(f.x - b.x, f.z - b.z); if (d < nd) { nd = d; who = f; } }
    return who ? lens(who.x, 1.0, who.z, range, blur, held) : lens(b.x, b.y, b.z, range, blur, held);
  }
  const MOVING = {
    stroke(sim) { const st = sim.striker; dPos.set(st.x + 4.6, 0.85, st.z - 4.4); dTgt.set(st.x + 0.15, 1.0, st.z - 0.25); lens(st.x, 1.0, st.z - 0.1, 0.9, 0.9, true); return 24; },
    behind(sim) { const st = sim.striker; dPos.set(-0.9, 1.7, st.z - 26); dTgt.set(0.1, 1.05, st.z - 0.2); lens(st.x, 1.0, st.z, 2.6, 0.8, true); return 8.5; },
    // riding down the pitch with the ball, from over the bowler's shoulder to the batsman
    ballcam(sim, b, dt) {
      if (sim.phase === 'runup') { const f = sim.fielders[0]; b = { x: f.x, y: 1.7, z: f.z + 0.5 }; }                 // (still in his hand)
      const st = sim.striker, k = smooth(clamp((b.z + 6.5) / 8.5, 0, 1)), back = lerp(5.2, 2.6, k), sd = sim.armS || 1;
      const w = smooth(clamp((b.z - 3) / 5, 0, 1));                                            // round his front pad at the end, so the stumps can be seen
      dPos.set(lerp(b.x - sd * 0.75 * (1 - k), 0.85, w), lerp(2.6, 0.55, k) + 0.3 * Math.min(b.y, 2) * k, Math.min(b.z - back, st.z - 3.7)); dTgt.set(lerp(b.x * 0.9, 0.05, w), lerp(lerp(b.y - 0.1, lerp(b.y, 0.6, 0.4), k), 0.72, w), Math.min(b.z + 3, st.z + 0.8));
      for (const o of V.field.concat(V.bats, V.umpire ? [V.umpire] : [])) if (Math.hypot(o.g.position.x - cam.pos.x, o.g.position.z - cam.pos.z) < 1.5) o.g.visible = false;
      lens(b.x, b.y, b.z + 1, 5, 0.4); return 36; },
    // with the ball to the rope: first behind the man who is about to hit it, on the side away from where it will go (ctx.way: which way that is, ctx.hitAt: where he meets it), then close behind the ball
    ball(sim, b, dt, ctx) {
      const sp = Math.hypot(b.vx, b.vz) || 1, way = ctx.way, wait = way && !sim.touchedBat, at = wait ? ctx.hitAt : [b.x, b.y, b.z]; if (cam.cut || !cam.rd) cam.rd = way ? { x: way[0], z: way[1] } : { x: b.vx / sp, z: b.vz / sp };
      if (sim.touchedBat && sp > 3) { const x = lerp(cam.rd.x, b.vx / sp, 0.08), z = lerp(cam.rd.z, b.vz / sp, 0.08), l = Math.hypot(x, z); if (l > 0.2) { cam.rd.x = x / l; cam.rd.z = z / l; } }
      const k = way ? wait ? 0 : smooth(clamp(Math.hypot(b.x - ctx.hitAt[0], b.z - ctx.hitAt[2]) / 16, 0, 1)) : 1, D = lerp(6.0, 4.2, k);
      dPos.set(at[0] - cam.rd.x * D, Math.max(lerp(2.1, 1.2, k), at[1] + lerp(1.2, 0.75, k)), at[2] - cam.rd.z * D); dTgt.set(at[0] + cam.rd.x * 3, Math.max(0.8, at[1]), at[2] + cam.rd.z * 3);
      for (const o of V.field.concat(V.umpire ? [V.umpire] : [])) if (Math.hypot(o.g.position.x - cam.pos.x, o.g.position.z - cam.pos.z) < 1.8) o.g.visible = false;
      if (k < 0.15) lens(sim.striker.x, 1.0, sim.striker.z, 2.5, 0.8, true); else about(sim, 5, 0.6); return 32; },
    catcher(sim, b) { const f = sim.fielders[V.star] || sim.holder || sim.fielders.find((q) => q.take || q.done && /catch|dive/.test(q.act)) || sim.fielders[1]; const a = Math.atan2(-f.x, -f.z) + 0.55; dPos.set(f.x + Math.sin(a) * 8.5, 1.25, f.z + Math.cos(a) * 8.5); dTgt.set(f.x, 1.25 + 0.25 * clamp(b.y - 1.5, 0, 3), f.z); lens(f.x, 1.2, f.z, 1.6, 0.9, true); return 26; },
  };
  // The main television camera: high and wide as the bowler sets off, then closing in all the way through his run, so
  // that the batsman has grown to a third of the picture by the time the ball gets to him. `push` is how much of the
  // height of the picture he fills to begin with. Returns the lens; leaves the place and the aim in dPos and dTgt.
  function broadcast(sim, cc) {
    const ph = sim.phase, tr = ph === 'runup' ? sim.Trun - sim.tPhase : ph === 'flight' || ph === 'play' || ph === 'dead' ? -sim.t : 9;
    const span = Math.min(3.1, (sim.Trun || 3) + 0.2), e = smooth(1 - clamp(tr / span, 0, 1)), g = smooth(clamp(-tr / 0.55, 0, 1));
    const share = cc.push * Math.pow(0.262 / cc.push, e) * Math.pow((cc.y0 ? 0.335 : 0.292) / 0.262, g), zs = 8.6;
    const z = lerp(-62, -47, e), y = lerp(cc.y0 || 7.2, cc.y0 ? 8.0 : 5.8, e), D = zs - z, tall = 1.82 / share, f = 2 * Math.atan(tall / 2 / D);
    const feet = cc.y0 ? lerp(lerp(0.66, 0.545, e), 0.43, g) : lerp(lerp(0.60, 0.465, e), 0.415, g);              // how far up the picture his feet are: from low enough behind the bowler's arm the boards and the front rows stay in it
    // a step to the side the non-striker is on, to see past the umpire's hat to where the ball will pitch
    const other = sim.bats && sim.bats.find((q) => q !== sim.striker), side = cc.y0 || !other || Math.abs(other.x) < 0.3 ? 0 : Math.sign(other.x); cam.side = ph === 'pre' || ph === 'runup' && tr > 1.2 || cam.side === undefined ? side : cam.side;
    dPos.set(cc.y0 ? 0.3 : 1.25 * cam.side, y, z); dTgt.set(0, y - Math.tan(Math.atan(y / D) + (feet - 0.5) * f) * D, zs);
    return f * 180 / Math.PI;
  }
  function camCfg(ctx) { const list = ctx.userBats ? CAMS.bat : CAMS.bowl; return list.find((c) => c.key === ctx.cam) || list[0]; }
  // What the arrow keys mean on the ground for the chosen angle: `f` is where the up arrow points and `r` the
  // right arrow, snapped to the pitch's own axes so "up" never drifts sideways.
  function camAxes(ctx) {
    const c = camCfg(ctx), dx = c.tgt[0] - c.pos[0], dz = c.tgt[2] - c.pos[2];
    const fx = Math.abs(dx) > Math.abs(dz) ? Math.sign(dx) : 0, fz = fx ? 0 : Math.sign(dz) || 1;
    return { fx, fz, rx: -fz * V.mir, rz: fx * V.mir };          // a mirrored picture swaps the screen's left and right
  }
  const cam = { pos: new V3(0, 30, 80), tgt: new V3(0, 2, 0), fov: 36, cut: true, hit: false, anchor: new V3(), orbit: 0, lastPhase: '',
                since: 0, style: '', dir: new V3(), org: new V3(), thrown: null, back: false, from: new V3(), hitT: 0 };
  const HOLD = 0.42;                                   // how long the batting view stays on the stroke before it follows the ball
  const camP = new V3();
  function inFrame(b, sgn) {
    camP.set(b.x * sgn * V.mir, b.y, b.z * sgn).project(world.camera);
    return camP.z < 1 && Math.abs(camP.x) < 0.9 && Math.abs(camP.y) < 0.88;
  }
  const dPos = new V3(), dTgt = new V3();

  // Television's cutaways once the ball is dead. A list of shots, each held for a moment on a long lens from a little to one
  // side of the face: the man who has just hit it, the bowler, the umpire, the ground. A shot can also stage somebody -
  // the bowler strolling back to his mark, the new man on his way in - who for as long as it lasts is drawn there instead of
  // where the engine has him. V.q is the shot on the air.
  V.closeQ = []; V.q = null;
  // the cup is brought out: beside the square, where the winners get round it. fielders: whether it is the side in the field that has won
  function cupScene(fielders, lines) { const at = { x: -9, z: 1.5 }, w = root.localToWorld(new THREE.Vector3(at.x, 0, at.z)); world.props.cup({ x: w.x, z: w.z, yaw: Math.atan2(root.localToWorld(new THREE.Vector3(at.x - 1, 0, at.z)).x - w.x, 0) }, lines); closeUps([{ kind: fielders ? 'field' : 'bat', i: 0, scene: 'cup', at, dur: 1e6 }]); }
  function closeUps(list) { unstage(); V.closeQ = (list || []).map((x) => Object.assign({ t: 0, cut: true }, x)); }
  function unstage() { if (V.q && V.q.men) for (const m of V.q.men) { const r = rigOf(V.q.kind, m.i); if (r) r.fresh = true; } V.q = null; }
  const rigOf = (kind, i) => kind === 'ump' ? V.umpire : kind === 'bat' ? V.bats[i] : kind === 'field' ? V.field[i] : null;
  function stepClose(sim, dt, ctx) {
    const q = V.closeQ[0];
    if (!q) { if (V.q) unstage(); return; }
    if (!sim || sim.phase !== 'dead' || ctx.replay || ctx.mode !== 'match') { if (!sim || sim.phase !== 'dead') V.closeQ.length = 0; if (V.q) unstage(); return; }
    q.t += dt;
    if (q.t < 0) return;
    if (q.t >= q.dur) { unstage(); V.closeQ.shift(); cam.cut = true; if (V.closeQ[0]) stepClose(sim, 0, ctx); return; }
    if (q.cut) {
      q.cut = false; cam.cut = true; unstage(); V.q = q;
      if (q.kind === 'ump' && q.sig) signal(q.sig);
      if (q.kind === 'bat' && q.i === undefined) q.i = Math.max(0, sim.bats.findIndex((b) => b.id === q.id));
      // a full stand, not the open end of the ground (unless that is where the ball went)
      if (q.kind === 'stand' && !q.here) { const g = Lens.U.uGap.value, s = V.flip ? -1 : 1, off = (a, c) => Math.abs(Math.atan2(Math.sin(a - c), Math.cos(a - c))); q.a = q.a || 0; for (let i = 0; i < 12; i++) { const th = Math.atan2(Math.cos(q.a) * s, Math.sin(q.a) * s * V.mir); if (Math.abs(Math.sin(q.a)) < 0.42 || g.y > 0 && off(th, g.x) < g.y + 0.2 || g.w > 0 && off(th, g.z) < g.w + 0.2) q.a += 0.5; else break; } }
      q.men = stage(sim, q);
      for (const m of q.men || []) { const r = rigOf(q.kind, m.i); if (r) { r.fresh = true; r.want = null; } }
    }
    for (const m of q.men || []) {
      const go = m.pace || 0; m.actT += dt;
      if (go) { m.x += Math.sin(m.face) * go * dt; m.z += Math.cos(m.face) * go * dt; }
    }
  }
  // who is put where for a shot
  // A batsman off duty can face any way he likes, so he faces the light: the sun on his cheek, on the other side of his nose from the camera. (In the engine's own directions)
  const sA = new THREE.Vector3(), sB = new THREE.Vector3();
  function sunny(q) { root.updateMatrixWorld(true); root.worldToLocal(sA.set(0, 0, 0)); root.worldToLocal(sB.copy(world.lightDir)); sB.sub(sA); q.side = q.side || (q.i % 2 ? 1 : -1); return Math.atan2(sB.x, sB.z) + q.side * 0.5; }
  // and one who is where the game left him is taken from whichever side of his face is lit
  const sunSide = (q, yaw) => { if (q.sun === undefined) { const a = sunny(q) - q.side * 0.5 - yaw, d = Math.atan2(Math.sin(a), Math.cos(a)); q.sun = Math.sign(d || 1) * clamp(Math.abs(d) - 0.35, 0.2, 0.95); } return q.sun; };
  function stage(sim, q) {
    const man = (src, i, o) => Object.assign({}, src, { i, stage: true, take: null, done: null, dive: null, hero: 0, party: null, state: 'idle', v: 0, vx: 0, vz: 0, actT: 0 }, o);
    const f = sim.fielders[q.i], b = sim.bats[q.i], side = sim.side || 1, lit = q.kind === 'bat' ? sunny(q) : 0;
    switch (q.scene) {
      // between balls he is off duty: a few steps to clear his head, or just standing, his bat in one hand, seeing who has been moved where
      // back to his mark, over his shoulder the pitch he has just bowled on
      case 'back': return [man(f, 0, { x: side * 1.5, z: -17.5, face: Math.PI + side * 0.10, act: 'stroll', pace: 1.45 })];
      case 'clip': return [man(f, q.i, { face: Math.atan2(-f.x, 6 - f.z), act: 'clip', clip: q.clip })];
      // and his partner where he belongs, a pitch away
      case 'guard': { const j = 1 - q.i, o = sim.bats[j], walk = Math.random() < 0.5, a = man(b, q.i, Object.assign({ x: -0.3, z: F.CREASE_Z - 0.6, face: lit }, walk ? { act: 'off', headUp: true, pace: 1.25 } : { act: 'wait' })); return o ? [a, man(o, j, { x: 1.35 * (o.x < 0 ? -1 : 1), z: -F.CREASE_Z - 0.4, face: 0, act: 'idle' })] : [a]; }
      case 'in': return [man(b, q.i, Object.assign({ x: -Math.sin(lit) * 33, z: -Math.cos(lit) * 33, face: lit, act: 'off', headUp: true, pace: 1.55 }, q.who || {}))];
      case 'off': return [man(b, q.i, { x: Math.sin(lit) * 30, z: Math.cos(lit) * 30, face: lit, act: 'off', pace: 1.3 })];
      case 'raise': return [man(b, q.i, { face: Math.PI * 0.9, act: 'raise' })];
      // the winners round the cup
      case 'cup': { const n = q.kind === 'bat' ? 2 : Math.min(9, sim.fielders.length), c = q.at; return Array.from({ length: n }, (_, k) => { const a = n === 2 ? (k ? 0.95 : -0.95) : (k / (n - 1) - 0.5) * 2.5, R = n === 2 ? 1.05 : 1.45 + (k % 2) * 0.62; return man(q.kind === 'bat' ? sim.bats[k] : sim.fielders[k], k, { x: c.x + Math.cos(a) * R, z: c.z + Math.sin(a) * R, face: -Math.PI / 2 - a * 0.25, act: q.kind === 'bat' ? 'raise' : 'cele', glad: k }); }); }
      default: return null;
    }
  }
  const staged = (kind, i, was) => { const q = V.q; if (q && q.men && q.kind === kind) for (const m of q.men) if (m.i === i) return m; return was; };
  function closeShot(sim) {
    const q = V.q;
    if (!q) return 0;
    if (q.kind === 'ground') {
      // in the rain: down on the wet grass, with the covers and the lights lying in it
      if (q.low) { const a = 0.62 + q.t * 0.012, s = V.flip ? -1 : 1; dPos.set(-Math.sin(a) * 36 * s, 2.3 + q.t * 0.05, -Math.cos(a) * 36 * s); dTgt.set(3 * s, 3.4, 6 * s); lens(0, 0.5, 0, 14, 0.5); return 46; }
      // the whole ground from up in the corner, drifting round
      const a = (q.a === undefined ? 0.7 : q.a) + q.t * 0.018, R = 1.17; dPos.set(Math.sin(a) * F.BOUND_A * R, 27 - q.t * 0.5, Math.cos(a) * F.BOUND_B * R); dTgt.set(0, 4.5, 0); return 44;
    }
    if (q.kind === 'stand') {
      // the people who have just seen it: up at the seats from the grass, the lens creeping in
      const a = q.a || 0, x = Math.sin(a), z = Math.cos(a), ex = 1 / Math.hypot(x / (F.BOUND_A + 13), z / (F.BOUND_B + 13)); dTgt.set(x * ex, 7.2, z * ex); dPos.set(x * ex - x * 44 + z * 14, 2.0, z * ex - z * 44 - x * 14); lens(dTgt.x, dTgt.y, dTgt.z, 9, 0.7); return 19 - q.t * 0.6;
    }
    if (q.scene === 'cup') {
      // on the cup alone to begin with, then back until everybody is in
      const k = smooth(clamp((q.t - 1.6) / 2.6, 0, 1)), a = 0.42 * Math.cos(q.t * 0.16) * (0.4 + 0.6 * k), D = lerp(3.6, 6.4, k); dTgt.set(q.at.x, lerp(1.30, 1.36, k), q.at.z); dPos.set(q.at.x - Math.cos(a) * D, lerp(1.42, 1.5, k), q.at.z - Math.sin(a) * D);
      ballG.visible = ballBlob.visible = halo.visible = false; lens(q.at.x, 1.3, q.at.z, lerp(0.5, 1.8, k), 0.9, true); return lerp(13, 33, k);
    }
    const r = rigOf(q.kind, q.i), ump = q.kind === 'ump'; if (!r) return 0;
    const h = (r.look && r.look.h) || 1, side = q.side || (q.i % 2 ? 1 : -1), yaw = ump ? 0 : r.yawV || 0;
    // how much of him: a head and shoulders, or down to the waist; `far` is how long the lens is
    const tall = q.tall || (ump ? 2.15 : q.party ? 2.55 : 1.42), far = q.far || (ump ? 7.5 : q.party ? 8.5 : 9.5), turnBy = q.turn === undefined ? 0.24 : q.turn, drift = q.kind === 'bat' && !q.scene ? sunSide(q, yaw) + 0.022 * side * q.t : side * (turnBy + 0.022 * q.t), fx = Math.sin(yaw + drift), fz = Math.cos(yaw + drift);
    const D = far * (ump ? 1 - 0.03 * q.t : 1), px = r.g.position.x, pz = r.g.position.z;
    r.ensure && r.proto && r.ensure(r.proto.idx.head);
    const hy = r.proto ? Math.max(0.5, (r.Pw[r.proto.idx.head].y + 0.08) * h + r.g.position.y) : 1.6;
    q.hy = q.hy === undefined ? hy : lerp(q.hy, hy, 0.12);                                       // the man bobs as he walks; the operator does not
    const bars = sim.wicket || sim.boundary === 6 || q.card, top = ump ? 2.32 : q.party ? 2.42 : q.hy + tall * (bars ? 0.23 : 0.21);
    dTgt.set(px, top - tall / 2, pz);
    dPos.set(px + fx * D, q.low ? 0.45 : ump ? 1.15 : Math.max(0.6, q.party ? 1.3 : q.hy - 0.05), pz + fz * D);
    // nobody stands in the way of a close-up
    const all = V.field.concat(V.bats, V.umpire && !ump ? [V.umpire] : []);
    for (const o of all) {
      if (o === r) continue; if (q.kind === 'bat' && V.bats.includes(o) && Math.hypot(o.g.position.x - px, o.g.position.z - pz) < 4) { o.g.visible = o.blob.visible = false; continue; }      // (his partner, caught passing him)
      const ax = o.g.position.x - dPos.x, az = o.g.position.z - dPos.z, bx = px - dPos.x, bz = pz - dPos.z, L = Math.hypot(bx, bz) || 1, al = (ax * bx + az * bz) / L, off = Math.abs(ax * bz - az * bx) / L;
      if (al > -0.6 && al < L + (ump ? 1.6 : -0.45) && off < (ump ? 1.5 : 0.75)) o.g.visible = false;
    }
    if (ump || q.men) ballG.visible = ballBlob.visible = halo.visible = false;                       // nor does a ball left lying about
    lens(px, q.hy, pz, D * 0.16, 1.0, true);
    return 2 * Math.atan(tall / 2 / D) * 180 / Math.PI;
  }

  // ---- between overs: along the stands, from a camera out over the grass on the far side of the ground
  // It hangs well inside the rope and three men high, so no stand can come between; and it looks level, so the ground does not
  // come into the picture nearer than 25 m and nobody on it can fill the frame, wherever he is sent to field. The shot is worked
  // out in the ground's own directions, not the pitch's: the field may be turned round for the new over while it is on the air.
  const PAN = { r: 0.5, y: 9, up: 15, half: 0.19, slide: 3.2, fov: 27, sec: 2.5 };
  V.pan = null;
  // n: the over will do; another one is another stand. null: enough
  function sweep(n) {
    cam.cut = true; if (n === null) { V.pan = null; return; }
    const g = Lens.U.uGap.value, sun = Lens.U.uSunW.value, off = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b))), all = Array.from({ length: 24 }, (_, i) => i * Math.PI / 12);
    const full = all.filter((a) => !(g.y > 0 && off(a, g.x) < g.y + 0.12) && !(g.w > 0 && off(a, g.z) < g.w + 0.12));                                          // the people, not the open end of the ground
    const lit = sun.w === 1 ? full.filter((a) => Math.cos(a) * sun.x + Math.sin(a) * sun.z < -0.25 * Math.hypot(sun.x, sun.z)) : full, from = lit.length ? lit : full.length ? full : all;       // and on a sunny day the ones it shines on
    V.pan = { t: 0, a: from[Math.floor(n * 0.618034 % 1 * from.length)], way: n % 2 ? 1 : -1 };
  }
  function panShot(dt, turned) {
    const q = V.pan, k = clamp((q.t += dt) / PAN.sec, 0, 1.15) * 2 - 1, th = q.a + q.way * k * PAN.half, s = -q.way * k * PAN.slide;
    dPos.set(-Math.cos(q.a) * F.BOUND_A * PAN.r - Math.sin(q.a) * s, PAN.y, -Math.sin(q.a) * F.BOUND_B * PAN.r + Math.cos(q.a) * s);
    dTgt.set(Math.cos(th) * (F.BOUND_A + 25), PAN.up, Math.sin(th) * (F.BOUND_B + 25));
    const m = turned * V.mir; dPos.x *= m; dTgt.x *= m; dPos.z *= turned; dTgt.z *= turned;                                // (undone again below, with the rest of the turning)
    return PAN.fov;
  }

  function updateCamera(sim, dt, ctx) {
    const c = world.camera;
    let fov = 36, kp = 5, kt = 8, kf = 4;
    V.lens = null;
    const ph = sim ? sim.phase : 'none';
    if (V.pan && sim && ctx.mode === 'match' && !ctx.replay) { fov = panShot(dt, V.flip ? -1 : 1); kp = kt = kf = 30; }
    else if (!sim || ctx.mode === 'orbit') {
      cam.orbit += dt * 0.07;
      dPos.set(Math.sin(cam.orbit) * 78, 24 + 6 * Math.sin(cam.orbit * 0.7), Math.cos(cam.orbit) * 84);
      dTgt.set(0, 3, 0); fov = 40; kp = 2; kt = 2; lens(0, 0, 0, 17, 0.6);
    } else {
      const b = sim.ball, sp = Math.hypot(b.vx, b.vz), sgn = V.flip ? -1 : 1;
      if (sim.touchedBat && (ph === 'play' || ph === 'dead')) cam.since += dt;
      // stay on the stroke until it has been seen (or the ball has left the picture), then go with the ball
      if (ph === 'play' && !V.noHitCam && !(ctx.replay && ctx.replay !== 'field') && !cam.hit && sim.touchedBat && sp > 2.5 && cam.since > 0.12 && (cam.since > HOLD || !inFrame(b, sgn))) {
        cam.hit = true; cam.thrown = sim.thrown; cam.back = false;
        cam.dir.set(b.vx / sp, 0, b.vz / sp); cam.org.set(sim.striker.x, 0, sim.striker.z);
        // a ball coming back at the camera is followed from the stand behind it, like television; anything else from behind the ball
        const fx = cam.tgt.x - cam.pos.x, fz = cam.tgt.z - cam.pos.z, fl = Math.hypot(fx, fz) || 1;
        cam.style = !ctx.replay && camCfg(ctx).push ? 'pan' : (fx * cam.dir.x + fz * cam.dir.z) / fl > -0.3 ? 'follow' : 'tv'; cam.from.copy(cam.pos); cam.hitT = 0;
        if (cam.style === 'tv') {
          const pl = Math.hypot(cam.pos.x, cam.pos.z) || 1, ex = cam.pos.x / pl, ez = cam.pos.z / pl;
          const R = 1 / Math.hypot(ex / (F.BOUND_A + 24), ez / (F.BOUND_B + 24));
          cam.anchor.set(ex * R, 19, ez * R);
        }
        cam.cut = cam.style === 'tv';
      }
      const cs = V.q ? closeShot(sim) : 0;
      if (cs) { fov = cs; kp = 9; kt = 7; kf = 8; }
      else if (cam.hit && (ph === 'play' || ph === 'dead')) {
        // a throw: get round behind it so the stumps it is aimed at are in the picture
        if (sim.thrown && sim.thrown !== cam.thrown && sp > 4) {
          cam.thrown = sim.thrown; cam.back = true;
          if (cam.style === 'follow') { if (cam.dir.x * b.vx + cam.dir.z * b.vz < 0.5 * sp) cam.cut = true; cam.dir.set(b.vx / sp, 0, b.vz / sp); }
        } else if (!sim.thrown) cam.thrown = null;
        // look a little ahead of the ball, but never past the rope into the crowd
        const lead = sim.boundary ? 0 : cam.back ? 0.5 : 0.25;
        let lx = b.x + b.vx * lead, lz = b.z + b.vz * lead;
        const q = Math.hypot(lx / (F.BOUND_A + 1), lz / (F.BOUND_B + 1));
        if (q > 1) { lx /= q; lz /= q; }
        // with the man who is after it, when he is near enough for both to be in the picture
        if (b.y < 5 && !sim.thrown) { let n = null, nd = 15; for (const f of sim.fielders) { const d = Math.hypot(f.x - b.x, f.z - b.z); if (d < nd) { nd = d; n = f; } } if (n) { const k = 0.36 * smooth(clamp((15 - nd) / 5, 0, 1)); lx += (n.x - lx) * k; lz += (n.z - lz) * k; } }
        dTgt.set(lx, Math.max(0.7, b.y * (0.55 + 0.22 * clamp((b.y - 4) / 8, 0, 1))), lz);
        let top = 46, tall = 9.5 + b.y * 0.95 + (sim.boundary ? 5 : 0);
        if (cam.style === 'pan') {
          // the same camera, swinging round with the ball and lifting; for one hit back over its head it goes up and away
          cam.hitT += dt; const run = Math.hypot(b.x - cam.org.x, b.z - cam.org.z), up = smooth(clamp(cam.hitT / 1.1, 0, 1)), back = smooth(clamp((-cam.dir.z - 0.25) / 0.45, 0, 1));
          dPos.set(cam.from.x * (1 - up) - cam.dir.x * 5 * up, cam.from.y + up * (3.6 + 9.5 * back), cam.from.z - up * (3 + 40 * back)); kp = 5; top = lerp(46, 26, back);
          kt = lerp(3.2, 9, up); kf = lerp(3, 6, up); dTgt.y = Math.max(0.8, b.y * lerp(0.62, 0.86, back));
          tall = lerp(7.0, 7.6, up) + b.y * lerp(0.72, 0.42, back) + Math.min(1.4, run * 0.02) + 2 * back + (sim.boundary ? 2.0 : 0);
        } else if (cam.style === 'tv') {
          dPos.copy(cam.anchor); kp = 3; kt = 6;
        } else {
          const tr = Math.hypot(b.x - cam.org.x, b.z - cam.org.z);
          const D = cam.back ? 12 : 15 + 0.2 * tr + 0.9 * b.y;
          dPos.set(b.x - cam.dir.x * D, cam.back ? 6 : Math.min(11, 6.4 + 0.05 * tr + 0.25 * b.y), b.z - cam.dir.z * D);
          kp = 3.5; kt = 7;
          if (!cam.cut && dPos.distanceTo(cam.pos) > 34) cam.cut = true;
        }
        const dist = dPos.distanceTo(dTgt);
        // close in on a man getting under one, or on a dive for the line
        let near = 0; for (const f of sim.fielders) { const k = f.take || (sim.t - f.actT < 0 ? null : f.done); if (k && k.air && Math.abs(sim.t - k.tm) < 1.3) near = Math.max(near, smooth(clamp(1.6 - Math.abs(sim.t - k.tm + 0.15) * 1.6, 0, 1))); }
        fov = clamp(2 * Math.atan((tall - 4.2 * near) / 2 / dist) * 180 / Math.PI, 4.5, top);
      } else if (ctx.mode === 'demo') {
        dPos.set(8, 13, -52); dTgt.set(0, 1.5, 2); fov = 17; about(sim, 9, 0.7);
      } else {
        const mv = ctx.replay && MOVING[ctx.replay];
        if (mv) { fov = mv(sim, b, dt, ctx); kp = 6; kt = 9; if (ctx.replay === 'ballcam') kp = kt = 45; else if (ctx.replay === 'ball') kp = kt = 15; }
        else { const cc = ctx.replay ? RCAMS[ctx.replay] : camCfg(ctx); if (cc.push) { fov = broadcast(sim, cc); kp = kt = kf = 14; } else { dPos.fromArray(cc.pos); dTgt.fromArray(cc.tgt); fov = cc.fov; if (ctx.replay) { if (cc.crease) lens(cc.tgt[0], 0.7, cc.tgt[2], 1.6, 0.9); else lens(sim.striker.x, 1.0, sim.striker.z, trackG.visible ? 12 : 3.2, 0.9); } } }
      }
    }
    const cut = cam.cut; if (cam.cut) { cam.pos.copy(dPos); cam.tgt.copy(dTgt); cam.fov = fov; cam.cut = false; }
    else {
      cam.pos.lerp(dPos, 1 - Math.exp(-kp * dt)); cam.tgt.lerp(dTgt, 1 - Math.exp(-kt * dt));
      cam.fov += (fov - cam.fov) * (1 - Math.exp(-kf * dt));
    }
    // how far off the man is that the lens is on, along the way it points; when it is somebody else's turn the focus is pulled over to him, not jumped
    if (V.lens) { const o = V.lens.on, fx = cam.tgt.x - cam.pos.x, fy = cam.tgt.y - cam.pos.y, fz = cam.tgt.z - cam.pos.z, D = ((o[0] - cam.pos.x) * fx + (o[1] - cam.pos.y) * fy + (o[2] - cam.pos.z) * fz) / (Math.hypot(fx, fy, fz) || 1); cam.fd = Math.max(0.5, cut || cam.fd === undefined ? D : cam.fd + (D - cam.fd) * (1 - Math.exp(-10 * dt))); V.lens.focus = cam.fd; } else cam.fd = undefined;
    if (V.lens && V.lens.held) { const w = 0.0045 * cam.pos.distanceTo(cam.tgt) * Math.min(1, cam.fov / 21), q = V.time; cam.sx = Math.sin(q * 1.7) * w + Math.sin(q * 3.1 + 1) * w * 0.4; cam.sy = Math.sin(q * 2.3 + 2) * w * 0.7; } else cam.sx = cam.sy = 0;        // a man is holding this one
    const s = V.flip && sim && ctx.mode !== 'orbit' ? -1 : 1, mx = sim && ctx.mode !== 'orbit' ? s * V.mir : 1;
    c.position.set(cam.pos.x * mx, cam.pos.y, cam.pos.z * s);
    c.lookAt((cam.tgt.x + cam.sx) * mx, cam.tgt.y + cam.sy, cam.tgt.z * s);
    // in a tall, narrow frame open the lens up so the whole pitch still fits across
    const widen = c.aspect < 1.3 ? Math.min(1.75, 1.3 / c.aspect) : 1;
    const eff = widen === 1 ? cam.fov : 2 * Math.atan(Math.tan(cam.fov * Math.PI / 360) * widen) * 180 / Math.PI;
    if (Math.abs(c.fov - eff) > 0.01) { c.fov = eff; c.updateProjectionMatrix(); }
  }

  // A fielder standing in the camera's line of sight to the striker (the keeper up at the stumps, a close
  // catcher) is drawn see-through so the ball and the batsman stay in view.
  const fA = new V3(), fAB = new V3(), fP = new V3();
  function fadeBlockers(sim, ctx) {
    const on = !!(sim && ctx.mode === 'match' && !ctx.replay && !V.q && !V.pan && !cam.hit && sim.striker && (ctx.userBats || ctx.cam === 'batend'));
    if (on) {
      fA.copy(cam.pos);
      if (ctx.userBats) fAB.set(sim.striker.x, 1.0, sim.striker.z); else fAB.set(0, 0.6, 0);
      fAB.sub(fA);
    }
    const L2 = fAB.lengthSq() || 1;
    for (let i = 0; i < V.field.length; i++) {
      const r = V.field[i], f = sim && sim.fielders[i];
      if (!r.setFade) continue;
      let fade = false;
      if (on && f) {
        const lim = r.faded ? 0.95 : 0.78;
        fade = Math.hypot(f.x - fA.x, f.z - fA.z) < (r.faded ? 2.7 : 2.4) && fA.y < 3;      // right next to a low camera
        for (let k = 0; k < 3 && !fade; k++) {
          fP.set(f.x, 0.5 + k * 0.6, f.z).sub(fA);
          const t = fP.dot(fAB) / L2;
          if (t < 0.04 || t > 0.96 || t * Math.sqrt(L2) > 6.5) continue;        // only a man close to the camera is in the way
          fP.addScaledVector(fAB, -t);
          fade = fP.lengthSq() < lim * lim;
        }
      }
      r.setFade(fade);
    }
  }
  // Players outside the camera's view are not drawn (their bodies are the heaviest thing in the scene).
  const frustum = new THREE.Frustum(), projView = new THREE.Matrix4(), ball3 = new THREE.Sphere(new V3(), 1.9);
  function cullRigs() {
    const c = world.camera;
    c.updateMatrixWorld();
    projView.multiplyMatrices(c.projectionMatrix, c.matrixWorldInverse.copy(c.matrixWorld).invert());
    frustum.setFromProjectionMatrix(projView, c.coordinateSystem);
    const all = V.field.concat(V.bats, V.umpire ? [V.umpire] : []);
    for (const r of all) {
      if (!r.body) continue;
      r.g.getWorldPosition(ball3.center); ball3.center.y += 0.95;
      r.body.visible = V.noCull || frustum.intersectsSphere(ball3);
      if (r.setDetail && r.body.visible) {
        const px = (world.quality === 'low' ? 0.62 : world.quality === 'mid' ? 0.85 : 1) * 1.8 * (V.pxH || 900) / (2 * ball3.center.distanceTo(c.position) * Math.tan(c.fov * Math.PI / 360)), l = r.lod || 0; r.close = px;
        r.setDetail(px > (l > 0 ? 300 : 250) ? 0 : px > (l > 1 ? 105 : 85) ? 1 : 2);
      }
    }
  }

  // ---- per frame
  // dt: how much time has gone by for what is in the picture. ctx.held: so much of it the game stood still (loop.js), which goes for the
  // players and the ball but not for the camera or the stands; ctx.real: the same frame by the clock on the wall
  function update(sim, dt, ctx) {
    const all = dt; if (ctx.held) dt = Math.max(0, dt - ctx.held);
    V.time += dt; if (V.appealT > 0) V.appealT -= dt;
    setMirror(sim && sim.fielders.length ? sim.mir || 1 : 1);
    stepClose(sim, dt, ctx); V.star = ctx.star === undefined ? -1 : ctx.star;
    const t = V.time, still = ctx.held > 0 && dt <= 1e-9;             // nobody moves a finger: everything on the field is left as it was drawn last
    if (sim && sim.fielders.length && V.field.length && !still) {
      for (let i = 0; i < V.field.length; i++) {
        const f = staged('field', i, sim.fielders[i]), r = V.field[i];
        if (!f) { r.g.visible = false; r.blob.visible = false; continue; }
        r.g.visible = r.blob.visible = true;
        const lk = V.lookF && V.lookF[f.name];
        if (lk && r.setLook && r.look !== lk) r.setLook(lk);        // the figure in this position is now this player
        // the ring walks in as the bowler runs up, arriving on its marks as he lets go
        const ph0 = sim.phase, b0 = sim.ball;
        if (r.fresh) r.walkIn = f.role !== 'keeper' && f.role !== 'bowler' && !/slip|gully/i.test(f.pos || '') ? (f.deep ? 3.0 : 2.0) : 0;
        let off = 0, x = f.x, z = f.z;
        if (r.walkIn && (ph0 === 'pre' || ph0 === 'runup')) off = r.walkIn * (ph0 === 'pre' ? 1 : 1 - smooth((sim.meter.u - 0.12) / 0.70));
        if (off > 0) { const dx = -f.x, dz = F.STUMP_Z - f.z, L = Math.hypot(dx, dz) || 1; x -= dx / L * off; z -= dz / L * off; }
        // where a captured dive has to put his hips for the hands to be on the ball; he gets up where he landed
        if (r.fresh) { r.ox = r.oz = 0; r.dive = null; }
        const kd = inTake(f), dv = kd && kd.kind === 'dive' ? r.dive && r.dive.k === kd ? r.dive : (r.dive = planDive(r, kd)) : kd ? (r.tk && r.tk.k === kd ? r.tk : (r.tk = planTake(r, f, kd) || null)) : (r.tk = null);
        if (dv) { if (dv.x0 === undefined) { dv.x0 = r.ox || 0; dv.z0 = r.oz || 0; } const w = smooth(1 + (sim.t - kd.tm) / Math.max(0.2, kd.tm - kd.t0)); r.ox = lerp(dv.x0, dv.ox, w); r.oz = lerp(dv.z0, dv.oz, w); }      // from wherever the last one left him
        else if (r.ox || r.oz) { const e = Math.exp(-(f.v > 0.4 || ph0 !== 'play' ? 3 : 0.8) * dt); r.ox *= e; r.oz *= e; if (Math.hypot(r.ox, r.oz) < 0.01) r.ox = r.oz = 0; }
        x += r.ox; z += r.oz;
        track(r, x, z, dt);
        // which way he faces: where he is going, or towards the ball when he has nothing else to do
        let yaw = f.face;
        const busy = !!kd || f.act === 'throw' || (f.act === 'thrown' && f.actT < 0.5) || r.wantYaw;
        const toBall = Math.atan2(b0.x - f.x, b0.z - f.z);
        if (f.role === 'keeper' && ph0 === 'flight') yaw = toBall;
        else if (ph0 === 'play' && f !== sim.holder && f.act !== 'run' && !busy && !(f.role === 'bowler' && sim.t < sim.Tfollow)
                 && Math.hypot(b0.x - f.x, b0.z - f.z) > 2) yaw = toBall;
        if (dv) { if (sim.t < kd.tm + 0.05) turn(r, dv.yaw, dt, 16); else if (r.yawV === undefined || dv.T && (f.act === 'throw' || f.act === 'run')) turn(r, yaw, dt, 12); } else turn(r, yaw, dt, f.act === 'throw' ? 16 : kd ? 13 : 9);
        r.place(x, z, r.yawV);
        handed(r, f.role === 'bowler' ? sim.armS || 1 : 1);
        r.fix = null; r.down = null;
        r.mode = driver(r, f, sim);
        const how = poseFielder(r, f, sim, dt, off), fingers = r.want && CLIP_HANDS[r.want.name]; if (fingers) r.tgt.hL = r.tgt.hR = fingers;
        r.alone = f.role === 'bowler' && r.clipW > 0 && !(f.act === 'run' && ph0 !== 'runup' && ph0 !== 'pre');                 // (as he comes out of his action the running goes in beneath it)
        r.step(dt, how);
        if (Clips.ready) Clips.layer(r, dt, r.alone ? null : r.want);
        if (f.stage) r.clipW = 0; else if (f.role === 'bowler') bowlAction(r, f, sim, dt);
        Clips.finish(r, dt);
        if (r.down && r.body.visible) { if (r.down.knees) r.settle(r.down.knees); else if (r.down.sink) { r.bones[r.proto.idx.hips].position.y -= r.down.sink; r.refresh(); r.bendEnd(); } }
        lookFielder(r, f, sim, dt); blink(r, dt, f, sim);
        if (r.fix && r.palmsTo && r.body.visible) { hA.set(r.fix.x, r.fix.y, r.fix.z); root.localToWorld(hA); r.toBody(hA); r.palmsTo(hA.x, hA.y, hA.z, r.fix.w, r.fix.only); }
        placeBlob(r);
      }
      for (let i = 0; i < 2; i++) {
        const bt = staged('bat', i, sim.bats[i]), r = V.bats[i]; if (r.bent) { r.bent = false; Clips.ease(r, r.bare, 1); }
        const lk = V.lookB && V.lookB[bt.name];
        if (lk && r.setLook && r.look !== lk) r.setLook(lk);
        track(r, bt.x, bt.z, dt);
        turn(r, bt.face, dt, 10);
        r.place(bt.x, bt.z, r.yawV);
        handed(r, (bt.hand || 1) * (sim.mir || 1));
        const how = poseBat(r, bt, sim, dt, bt === sim.striker || bt.stage && bt.act === 'stance'); Filmed.before(r, dt); r.step(dt, how); const inFilm = r.film || r.fs.left > 0;
        const out = !bt.stage && sim.phase === 'dead' && sim.wicket && sim.wicket.id === bt.id;
        const done = !(bt.act === 'shot' && sim.shot && sim.shot.res.n && sim.t - sim.shot.res.tc < Strokes.FOLLOW + 0.1);                 // the stroke is finished first
        if (out && !r.want && bt.act !== 'off' && done) r.want = { name: 'disappointed', rate: 1, t0: 0.4, fade: 0.5 };
        if (Clips.ready) { Clips.layer(r, dt, r.want); r.sure = !!inFilm || bt === sim.striker && !!(sim.phase === 'flight' && r.shape && r.shape.K && bt.act === 'stance' || sim.shot && bt.act === 'shot' && bt.state !== 'run' && sim.shot.res.n && sim.t - sim.shot.res.tc < 0.5); Clips.finish(r, dt); Filmed.step(r, dt); }
        if (r.sink && r.body.visible) {
          const h = r.bones[r.proto.idx.hips].position; h.y = lerp(h.y, r.sink.to, r.sink.w); r.refresh(); r.bendEnd(); Clips.holdBat(r);
          // the bat goes out along the ground ahead of him
          r.palmWorld(true, hA); r.body.worldToLocal(hA); const gy = Math.max(0.10, lerp(hA.y, 0.10, r.sink.w)), sl = Math.min(0.85, (gy - 0.03) / 0.75); IN.G.set(hA.x, gy, hA.z + 0.16); IN.B.set(0.05, -sl, Math.sqrt(1 - sl * sl)).normalize();  if (r.palmsTo) reachBat(r, r.sink.reach, dt);
        } else if (!bt.dive) lookBat(r, bt, sim, dt, bt === sim.striker);
        carryBat(r, dt); slideIn(r, bt, sim, dt); runIn(r, bt, sim, dt);
        blink(r, dt, bt, sim);
        placeBlob(r);
        r.g.visible = r.blob.visible = true;
      }
      // ball
      const b = sim.ball, ph = sim.phase;
      for (let i = 0; i < V.field.length; i++) { V.field[i].gripR = 0; V.field[i].gripL = 0; }
      if (ph === 'pre' || ph === 'runup') {
        const r = V.field[0];
        r.gripR = 1;
        // in the bowler's hand, whichever that is
        if (r.clipW > 0.5 && r.palmWorld) r.palmWorld(true, hA); else r.handWorld(true, hA);
        root.worldToLocal(hA); ballG.position.copy(hA); if (!(r.clipW > 0.5)) ballG.position.y += 0.012;
      } else if (sim.holder) {
        const r = V.field[sim.holder.i];
        r.gripR = 1; r.gripL = 0.6;
        // in both hands while he gathers it, in the throwing hand once they part (and wherever his body has gone)
        (r.palmWorld || r.handWorld).call(r, true, hA); (r.palmWorld || r.handWorld).call(r, false, hB);
        const apart = smooth((hA.distanceTo(hB) - 0.2) / 0.2);
        hB.lerp(hA, 0.5 + 0.5 * apart); root.worldToLocal(hB);
        ballG.position.set(hB.x, Math.max(hB.y + 0.02, F.BALL_R), hB.z);
      } else ballG.position.set(b.x, Math.max(b.y, F.BALL_R), b.z);
      const sp = Math.hypot(b.vx, b.vy, b.vz);
      // Changing hands: whatever small gap there is between the hand and the ball's true path is let out over a few frames.
      const own = ph === 'pre' || ph === 'runup' ? 0 : sim.holder ? sim.holder.i : -1;
      if (V.own === undefined || ph === 'pre') { V.own = own; ballOff.set(0, 0, 0); }
      if (own !== V.own) {
        if (own >= 0) { const k = sim.holder && sim.holder.done; if (k) ballOff.set(k.x, k.y, k.z).sub(ballG.position); else ballOff.set(0, 0, 0); }
        else {
          const r = V.field[V.own]; (r.palmWorld || r.handWorld).call(r, true, hA); root.worldToLocal(hA); ballOff.copy(hA).sub(ballG.position);
          if (sp > 1) { hB.set(b.vx / sp, b.vy / sp, b.vz / sp); ballOff.addScaledVector(hB, -ballOff.dot(hB)); }         // only sideways of its path: along it, it is simply on its way
        }
        if (ballOff.length() > 0.45) ballOff.setLength(0.45);
        V.own = own;
      }
      if (ballOff.lengthSq() > 1e-6) { ballG.position.add(ballOff); ballOff.multiplyScalar(Math.exp(-dt * (own >= 0 ? 14 : 18))); }
      ballG.visible = !b.lost; ballBlob.visible = true;
      turnBall(b, sim.t, ph, own >= 0 || ph === 'pre' || ph === 'runup');
      // keep the ball readable when it is a long way from the camera
      const cd = Math.hypot(ballG.position.x - cam.pos.x, ballG.position.y - cam.pos.y, ballG.position.z - cam.pos.z);
      // its true size close to; from far off never less than about a hundredth of the picture's height, so it can be followed
      const hgtB = ballG.position.y, free = ph === 'play' && !sim.holder || ph === 'dead', seen = 2 * cd * Math.tan(cam.fov * Math.PI / 360), held = own >= 0 || ph === 'pre' || ph === 'runup';
      // drawn the size it is (72 mm). Only when that would leave it a speck does it grow, and then no more than it takes to follow it.
      const TRUE = F.BALL_R / ballR, least = seen * (held ? 0 : free ? 0.0070 + 0.0034 * clamp(hgtB / 5, 0, 1) : 0.0074) / (2 * ballR);
      const bsc = clamp(least, TRUE * 1.03, 4.0);
      ballG.scale.set(bsc, bsc, bsc);
      // out in the deep, against the crowd, the faintest light round it picks it out
      const hl = free && !b.lost ? clamp((cd - 26) / 24, 0, 1) : 0;
      halo.visible = hl > 0.02 && !ctx.replay || hl > 0.02 && ctx.replay === 'field'; if (halo.visible) { halo.position.copy(ballG.position); const hs = ballR * bsc * 4.2; halo.scale.set(hs, hs, 1); halo.material.opacity = (0.30 + 0.28 * clamp(hgtB / 6, 0, 1)) * hl; }
      ballBlob.position.set(ballG.position.x, 0.03, ballG.position.z);
      const hgt = ballG.position.y;
      ballBlob.material.opacity = 0.62 * clamp(1 - hgt / 14, 0.2, 1);
      const bs = 0.10 + Math.min(0.32, hgt * 0.03);
      ballBlob.scale.set(bs, bs, 1);
      // streak behind a fast ball
      const fast = (ph === 'flight' || ph === 'play') && !sim.holder && sp > 11;
      ballVX = sim.ball.vx || 0; ballVZ = sim.ball.vz || 0;
      if (fast) { if (trail.length > 8) { const a = trail, x1 = a[0] - a[6], y1 = a[1] - a[7], z1 = a[2] - a[8], x2 = ballG.position.x - a[0], y2 = ballG.position.y - a[1], z2 = ballG.position.z - a[2], k = Math.hypot(x1, y1, z1) * Math.hypot(x2, y2, z2); if (k > 1e-6 && (x1 * x2 + y1 * y2 + z1 * z2) / k < 0.8) trail.length = 0; }      // (off the bat, or off the pitch at an angle, it starts again: a blur has no corner in it)
        trail.unshift(ballG.position.x, ballG.position.y, ballG.position.z); if (trail.length > 36) trail.length = 36; }
      else if (trail.length) trail.length = Math.max(0, trail.length - 6);
      // umpire
      if (V.umpire) {
        V.umpire.g.visible = V.umpire.blob.visible = true;
        V.umpire.place(0, UMP_Z, 0);
        if (V.sigT > 0) { V.sigT -= dt; V.sigA += dt; } else V.sig = null;
        P.umpire(V.umpire.tgt, V.sig, t, V.sigA);
        V.umpire.step(dt, 14);
        if (V.umpire.gaze && V.umpire.body.visible) { mine(V.umpire, b.x, Math.max(0.4, b.y), b.z, eye); V.umpire.gaze(V.sig || ph === 'dead' ? null : eye, 0.8, dt, 6); }
        blink(V.umpire, dt, V.umpire, sim);
        placeBlob(V.umpire);
      }
    }
    // marker pulse
    if (markerG.visible) { const k = 1 + 0.08 * Math.sin(t * 9); ring.scale.set(k, k, 1); }
    stepDust(dt); if (world.tickFlames) world.tickFlames(all);
    world.updateWicket(world.wickets[0], dt); world.updateWicket(world.wickets[1], dt);
    updateCamera(sim, all, ctx); shake(world.camera, ctx.real === undefined ? all : ctx.real, ctx);
    fadeBlockers(sim, ctx);
    cullRigs();
    const ctl = sim && sim.userCtl && sim.phase === 'play' ? (sim.holder || sim.ctrl) : null;
    ctrlRing.visible = !!ctl && ctx.mode === 'match' && !ctx.replay;
    if (ctl) { ctrlRing.position.x = ctl.x; ctrlRing.position.z = ctl.z; ctrlRing.material.color.set(sim.holder ? 0x7fd18c : 0xffe27a); }
    // when it rains there is nobody out there, and the stumps are in; round the cup there are only the winners
    const alone = V.q && V.q.scene === 'cup' && V.q.men ? V.q : null, wet = world.props.wet;
    if (wet || alone) { const keep = alone ? alone.men.map((m) => rigOf(alone.kind, m.i)) : []; for (const r of V.field.concat(V.bats, V.umpire ? [V.umpire] : [])) if (!keep.includes(r)) { r.g.visible = r.blob.visible = false; if (r.body) r.body.visible = false; } if (wet) ballG.visible = ballBlob.visible = halo.visible = markerG.visible = false; }
    world.wickets[0].g.visible = world.wickets[1].g.visible = !wet;
    // while the ball tracking is up, only the batsman stays, so the path can be seen
    if (V.onlyStriker && sim) {
      for (const r of V.field) r.g.visible = r.blob.visible = false;
      for (let i = 0; i < 2; i++) if (sim.bats[i] !== sim.striker) V.bats[i].g.visible = V.bats[i].blob.visible = false;
      if (V.umpire) V.umpire.g.visible = V.umpire.blob.visible = false;
    }
    world.crowd.update(all); if (world.tick) world.tick(all); world.props.update(all, world.camera, ballG.visible ? ballG.getWorldPosition(bw) : null);
    drawTrail();
    aimShadows(world.camera);
    if (world.crowd.look) world.crowd.look(world.camera, V.pxH || world.renderer.domElement.height || 900, !!(V.lens && V.lens.range < 3 && V.lens.blur > 0.6 && world.quality === 'high'), world.quality === 'high' ? 2 : 1);
    world.draw(world.camera, Object.assign({}, V.lens, { speed: speedOf(sim, ctx.real === undefined ? all : ctx.real) }));
  }
  // what is moving, for the camera's shutter: every man in sight, the ball, and the bat of whoever is on strike
  const goers = [];
  function speedOf(sim, dt) {
    goers.length = 0; for (const r of V.field.concat(V.bats, V.umpire ? [V.umpire] : [])) if (r.g.visible && r.body && r.body.visible) goers.push({ o: r.g, r: 0.95, up: 0.9 });
    if (ballG.visible) goers.unshift({ o: ballG, r: 0.10, up: 0 }); const k = sim ? sim.bats.indexOf(sim.striker) : -1, r = V.bats[k];
    return { men: goers.slice(0, 16), bat: r && r.g.visible && r.bat, batLen: 0.72, open: clamp(0.0088 / Math.max(dt || 0.0167, 0.004), 0.15, 0.6) };
  }

  // ---- ball tracking: where the ball went (red) and where it was going (blue), against the line of the stumps
  const trackG = new THREE.Group(); trackG.visible = false; root.add(trackG);
  // the ring under the fielder the player is running
  const ctrlRing = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.72, 40), new THREE.MeshBasicMaterial({ color: 0xffe27a, transparent: true, opacity: 0.85, depthWrite: false }));
  ctrlRing.rotation.x = -Math.PI / 2; ctrlRing.position.y = 0.03; ctrlRing.visible = false; root.add(ctrlRing);
  // which way is up the screen and which is right, on the ground, for the camera as it is now
  const ax1 = new V3(), axM = new THREE.Matrix4();
  function liveAxes() {
    world.camera.getWorldDirection(ax1);
    axM.copy(root.matrixWorld).invert(); ax1.transformDirection(axM);
    ax1.y = 0; if (ax1.lengthSq() < 1e-6) ax1.set(0, 0, -1); ax1.normalize();
    // right on the screen is forward turned a quarter clockwise; a mirrored field turns it the other way
    return { fx: ax1.x, fz: ax1.z, rx: -ax1.z * V.mir, rz: ax1.x * V.mir };
  }
  function hideTrack() {
    for (const m of trackG.children.slice()) { trackG.remove(m); m.geometry.dispose(); m.material.dispose(); }
    trackG.visible = false; V.onlyStriker = false;
  }
  function showTrack(traj, impactZ) {
    hideTrack();
    const a = [], b = [];
    for (const p of traj.s) {
      if (p.z > F.STUMP_Z) break;
      (p.z <= impactZ ? a : b).push(new V3(p.x, Math.max(p.y, F.BALL_R), p.z));
    }
    const end = PH.atZ(traj, F.STUMP_Z);
    if (a.length) b.unshift(a[a.length - 1].clone());
    b.push(new V3(end.x, Math.max(end.y, F.BALL_R), F.STUMP_Z));
    const flat = (geo, color, op) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color, transparent: true, opacity: op, depthWrite: false, side: THREE.DoubleSide })); m.renderOrder = 4; trackG.add(m); return m; };
    const tube = (pts, color, op) => { if (pts.length > 1) flat(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, false, 'catmullrom', 0.1), Math.min(160, pts.length * 3), F.BALL_R, 8, false), color, op); };
    const strip = flat(new THREE.PlaneGeometry(F.STUMP_HALF_W * 2, F.STUMP_Z * 2), '#f3efe2', 0.2);
    strip.rotation.x = -Math.PI / 2; strip.position.y = 0.015;
    const zone = flat(new THREE.PlaneGeometry(F.STUMP_HALF_W * 2, F.STUMP_H), '#ffe27a', 0.3);
    zone.position.set(0, F.STUMP_H / 2, F.STUMP_Z);
    tube(a, '#e23b2e', 0.92); tube(b, '#3aa0ff', 0.85);
    trackG.visible = true; V.onlyStriker = true;
  }

  // ---- the toss: the two captains and the umpire in the middle, both sides walking out behind them,
  // and a camera drifting round high above the ground.
  const TOSS = { t: 0, files: [], drone: 0 };
  // where the drone starts from: across the ground from its pavilion, or whatever else is to be seen in the gap between the stands
  const droneFrom = () => { const g = world.bowl && world.bowl.layout.gaps[0]; return g ? Math.atan2(-Math.cos(g[0]), -Math.sin(g[0])) - 0.15 + (Math.random() - 0.5) * 0.3 : Math.random() * 6.28; };
  function tossSetup(teamA, teamB) {
    clearRigs(); setFlip(false); setMirror(1);
    ballG.visible = ballBlob.visible = false; markerG.visible = false;
    ribbon.visible = false; trail.length = 0;
    world.resetWicket(world.wickets[0]); world.resetWicket(world.wickets[1]);
    const mk = (team, pl, captain) => {
      const lk = looksFor(team)[pl.name];
      const r = addRig({ shirt: team.shirt, pants: shade(team.shirt, 0.92), skin: lk.skin, trim: team.trim, head: 'cap', sleeves: lk.sleeves });
      if (r.setLook) r.setLook(lk);
      r.captain = captain;
      return r;
    };
    // six of one side and five of the other follow their captains out
    TOSS.files = [];
    for (let i = 0; i < 11; i++) {
      const a = i < 6, team = a ? teamA : teamB, k = a ? i : i - 6;
      const r = mk(team, team.players[k + 1], false);
      r.file = a ? -1 : 1; r.slot = k;
      V.field.push(r); TOSS.files.push(r);
    }
    V.bats.push(mk(teamA, teamA.players[0], true), mk(teamB, teamB.players[0], true));
    V.umpire = addRig(V.whites ? { shirt: '#eceae2', pants: '#1c2028', skin: SKINS[1], trim: '#f1eee4', head: 'hat', sleeves: false } : { shirt: '#22252b', pants: '#16181c', skin: SKINS[1], trim: '#8fc7d6', head: 'hat', hat: '#24272d', shoes: '#1b1d21', sleeves: false });
    TOSS.t = 0; TOSS.drone = droneFrom(); if (world.night && world.wake) world.wake();              // (a night game: the lights come on as the drone goes round)
    for (const r of V.field.concat(V.bats, [V.umpire])) r.fresh = true;
    cam.cut = true;
  }
  // flipping: the coin is in the air, so everyone looks up
  function tossFrame(dt, flipping) {
    V.time += dt; TOSS.t += dt;
    const go = (r, k, want) => { r.want = want; r.step(dt, k); if (Clips.ready) { Clips.layer(r, dt, want); Clips.finish(r, dt); } }, wait = (r) => ({ name: 'idle', rate: 1, t0: r.seed * 3, fade: 0.4 });
    const t = V.time, T = TOSS.t;
    const CX = -7.5;                                      // the toss is held on the square, beside the pitch
    // captains face each other across the umpire
    for (let i = 0; i < 2; i++) {
      const r = V.bats[i], z = i ? 0.95 : -0.95;
      r.yawV = i ? Math.PI : 0;
      r.place(CX, z, r.yawV);
      P.idle(r.tgt, t, r.seed);
      if (flipping) { r.tgt.headPitch = -0.5; r.tgt.handR.set(-0.2, 1.05, 0.3); }
      go(r, 8, flipping ? null : wait(r)); placeBlob(r);
      r.g.visible = r.blob.visible = true; if (r.body) r.body.visible = true;
    }
    const u = V.umpire;
    u.place(CX - 1.25, 0, Math.PI / 2);
    P.idle(u.tgt, t, 3); if (flipping) u.tgt.headPitch = -0.5;
    u.step(dt, 8); placeBlob(u);
    u.g.visible = u.blob.visible = true; if (u.body) u.body.visible = true;
    // the rest come out from the boundary in two files and stop short of the square
    for (const r of TOSS.files) {
      const x0 = -44 - r.slot * 2.1, stop = -15 - r.slot * 1.7 - (r.file > 0 ? 0.8 : 0);
      const x = Math.min(stop, x0 + 1.55 * T), z = r.file * 1.5 + 0.25 * Math.sin(r.slot * 2.3);
      track(r, x, z, dt);
      r.yawV = Math.PI / 2;
      r.place(x, z, r.yawV);
      if (r.spd > 0.3) { const sp = clamp(r.spd / 7.2, 0.03, 0.3); strideOn(r, dt, sp); P.run(r.tgt, r.phase, sp); }
      else { P.idle(r.tgt, t, r.seed); if (flipping) r.tgt.headPitch = -0.3; }
      go(r, 12, r.spd > 0.3 ? locoWant(r.spd, true, r) : wait(r)); placeBlob(r);
      r.g.visible = r.blob.visible = true; if (r.body) r.body.visible = true;
    }
    // the drone: a slow turn round the ground, coming down and in as the players reach the middle
    const k = smooth(T / 10), a = TOSS.drone + T * 0.07;
    const R = lerp(62, 23, k), h = lerp(26, 7.5, k);      // inside the bowl, under the roof
    const c = world.camera;
    c.position.set(CX * 0.6 + Math.sin(a) * R, h, Math.cos(a) * R * 1.05);
    c.lookAt(lerp(-Math.sin(a) * 34, CX - 4, k), lerp(0, -3.2, k), lerp(-Math.cos(a) * 36, 0, k));    // the far side of the ground first, then the players: aimed low, so that they sit above the toss card
    const fov = lerp(44, 30, k);
    if (Math.abs(c.fov - fov) > 0.01) { c.fov = fov; c.updateProjectionMatrix(); }
    world.crowd.update(dt); if (world.tick) world.tick(dt); world.props.update(dt, world.camera, ballG.visible ? ballG.getWorldPosition(bw) : null);
    world.draw(c, { focus: Math.hypot(c.position.x - CX, c.position.y - 1.2, c.position.z), range: lerp(30, 5, k), blur: 0.8 * k });
  }

  // for world.prepare: what is not on show yet but may be needed at any moment
  function warm(group) { const r = V.bats[0] || V.field[0]; if (r && r.mesh) warmGhosts(r, group); }
  return { warm, setup, setFormat, setBall, setFlip, newBall, closeUps, sweep, cupScene, showMarker, hideMarker, markerAt, signal, onEvent, update, tossSetup, tossFrame, feel, showTrack, hideTrack, cam, cams: CAMS, camAxes, liveAxes, V };
}

export const View = { create };
