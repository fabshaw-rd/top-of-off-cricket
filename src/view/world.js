// The ground: sky, outfield, pitch, rope, stands, floodlights, scoreboards, wickets.
import * as THREE from 'three';
import { Fn, If, abs, atan, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, clamp, cos, determinant, dot, exp, float, floor, fract, fwidth, instanceIndex, instancedDynamicBufferAttribute, length, materialColor, materialRoughness, max, mix, modelWorldMatrix, normalView, normalize, positionGeometry, positionView,
  positionWorld, pow, property, select, sign, sin, smoothstep, specularColor, specularColorBlended, specularF90, step, uniform, uniformTexture, uv, varying, vec2, vec3, vec4 } from 'three/tsl';
import { GROUNDS } from '../core/teams.js';
import * as PATCH from '../core/patches.js';
import { F } from '../core/util.js';
import { Crowd } from './crowd.js';
import { grade, CASTERS, Lens, bump, createRenderer, envLight, hazeNode, shadeSun, ss, stadiumLight, turn } from './gfx.js';
import { createWeather, mirrored, rings } from './weather.js';
import { setAmbient, setReflections, setSurfaceDetail } from './human.js';
import { thin } from './kit.js';
import { join, outside } from './onepiece.js';
import { createPitchWear } from './pitchwear.js';
import { Props } from './props.js';
import { SPONSORS, Stadium } from './stadium.js';
import * as Stands from './stands.js';
import * as Far from './far.js';

const { A, B, SCREEN_D } = Stadium;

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
const FONT = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
const repeat = (t, u, v) => { t.wrapS = t.wrapT = THREE.RepeatWrapping; if (u) t.repeat.set(u, v || u); return t; };

// Close-cropped turf seen from above: thousands of blades lying every way. Red: how high; green: a dry blade here and there.
function bladeTexture() {
  const t = canvasTex(512, 512, (g, w, h) => {
    g.fillStyle = 'rgb(70,0,0)'; g.fillRect(0, 0, w, h);
    const r = rnd(17); g.lineCap = 'round';
    for (let i = 0; i < 15000; i++) {
      const x = r() * w, y = r() * h, a = -Math.PI / 2 + (r() - 0.5) * 2.5, l = 7 + r() * 15, k = i / 15000, v = Math.floor(60 + k * 120 + r() * 70), dry = r() < 0.13 ? Math.floor(90 + r() * 150) : 0;
      g.strokeStyle = 'rgb(' + v + ',' + dry + ',0)'; g.lineWidth = 1 + r() * 1.5;
      for (const ox of x < 24 ? [0, w] : x > w - 24 ? [0, -w] : [0]) for (const oy of y < 24 ? [0, h] : y > h - 24 ? [0, -h] : [0]) { g.beginPath(); g.moveTo(x + ox, y + oy); g.lineTo(x + ox + Math.cos(a) * l, y + oy + Math.sin(a) * l); g.stroke(); }
    }
  });
  t.colorSpace = THREE.NoColorSpace; t.anisotropy = 16;
  return repeat(t);
}
function logoTexture(word) {
  const t = canvasTex(1024, 256, (g, w, h) => {
    g.fillStyle = '#000'; g.fillRect(0, 0, w, h); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle';
    let px = 236; g.font = '900 ' + px + 'px ' + FONT; const m = g.measureText(word).width; if (m > w * 0.94) { px = Math.floor(px * w * 0.94 / m); g.font = '900 ' + px + 'px ' + FONT; }
    g.save(); g.translate(w / 2, h / 2 + 8); g.scale(1, Math.min(1.5, 236 / px)); g.fillText(word, 0, 0); g.restore();
  });
  t.colorSpace = THREE.NoColorSpace; return t;
}

// The outfield. The stripes are not paint: the mower lays the grass over one way and then the other, and it looks
// lighter where it leans away from you. So they are worked out from where the camera is, and change as it moves.
// tiny noise pictures and colours all come from one set of values (GU in create)
function mowing(U) {
  const band = (t) => clamp(abs(fract(t.mul(0.5)).mul(2).sub(1)).mul(2).sub(1).mul(14), -1, 1), at = (x) => band(x.div(U.uMow.y).add(0.5));
  return Fn(([p, vd]) => {
    const q = p.add(U.uNoise.sample(p.mul(0.05)).rg.sub(0.5).mul(0.35)).toVar(), lean = float(0).toVar();
    If(U.uMow.x.lessThan(0.5), () => { lean.assign(at(q.x).mul(vd.y.mul(0.96).add(0.10))); })
      .ElseIf(U.uMow.x.lessThan(1.5), () => { lean.assign(at(q.x).mul(vd.y.add(0.12)).add(at(q.y).mul(vd.x.add(0.12))).mul(0.62)); })
      .ElseIf(U.uMow.x.lessThan(2.5), () => { const r = vec2(q.x.add(q.y), q.y.sub(q.x)).mul(0.70711).toVar(), d = vec2(vd.x.add(vd.y), vd.y.sub(vd.x)).mul(0.70711).toVar(); lean.assign(at(r.x).mul(d.y.add(0.12)).add(at(r.y).mul(d.x.add(0.12))).mul(0.62)); })
      .Else(() => { const e = q.div(U.uGround.xy).toVar(), tg = normalize(vec2(e.y.negate(), e.x)); lean.assign(band(length(e).mul(U.uGround.x).div(U.uMow.y)).mul(dot(vd, tg).mul(0.95).add(0.10))); });
    return lean;
  });
}
// Grass and clay are full of holes that swallow light: they shine far less at a low angle than three.js supposes of anything rough
const uSheen = uniform(0.5);
class Matt extends THREE.MeshStandardNodeMaterial { setupSpecular() { specularColor.assign(vec3(uSheen.mul(0.04))); specularColorBlended.assign(vec3(uSheen.mul(0.04))); specularF90.assign(uSheen); } }
function outfieldMaterial(U) {
  const m = new Matt({ color: '#ffffff', roughness: 0.94, metalness: 0, envMapIntensity: 0.55 }), mowLean = mowing(U); m.name = 'outfield';
  const gC = property('vec3', 'grassC'), gBlade = property('float', 'grassBlade'), gHigh = property('float', 'grassHigh'), gPool = property('float', 'grassPool');       // worked out with the colour, used again for the relief and the glow
  m.colorNode = Fn(() => {
    const N = (p) => U.uNoise.sample(p), gp = positionWorld.xz.toVar(), dist = length(positionView).toVar(), vd = normalize(gp.sub(cameraPosition.xz).add(1e-4)).toVar();
    const n1 = N(gp.mul(0.017)).toVar(), n2 = N(gp.mul(0.093).add(0.37)).toVar(), n3 = N(gp.mul(0.61)).toVar();
    const b1 = U.uBlades.sample(gp.mul(1.18)).rg.toVar(), b2 = U.uBlades.sample(vec2(gp.x.mul(0.8).sub(gp.y.mul(0.6)), gp.x.mul(0.6).add(gp.y.mul(0.8))).mul(0.43)).rg.toVar();
    const near = float(1).div(dist.mul(0.126).div(cameraProjectionMatrix.element(1).y).add(1)).toVar(), blade = mix(b2.r, b1.r, 0.6).toVar();
    // tone: broad patches, then clumps, then blades
    const n4 = N(vec2(gp.x.mul(0.8).add(gp.y.mul(0.6)), gp.y.mul(0.8).sub(gp.x.mul(0.6))).mul(0.29)).toVar();
    const tone = float(0.5).add(n1.r.sub(0.5).mul(0.55)).add(n2.r.sub(0.5).mul(0.55)).add(n4.g.sub(0.5).mul(0.55)).add(n3.g.sub(0.5).mul(0.80).mul(near.add(0.25))).add(blade.sub(0.45).mul(near.mul(0.9).add(0.45))).toVar();
    const gc = mix(U.uGLo, U.uGHi, clamp(tone, 0, 1)).toVar();
    gc.assign(mix(gc, vec3(0.215, 0.180, 0.070), clamp(b1.g.mul(0.55).add(b2.g.mul(0.3)).mul(near.mul(0.5).add(0.08)).add(max(n1.g.sub(0.60), 0).mul(0.5)), 0, 0.35)));
    const mw = mowLean(gp, vd).toVar();
    // the square: cut shorter and drier, with last month's pitches fading back into it
    const sqr = abs(gp).toVar(), rag = n2.g.sub(0.5).mul(0.9).add(n3.r.sub(0.5).mul(0.5)).toVar(), inSq = ss(0.5, -0.5, max(sqr.x.sub(14.6), sqr.y.sub(13.6)).add(rag)).toVar();
    mw.mulAssign(inSq.mul(0.85).oneMinus());
    gc.mulAssign(mw.mul(0.235).add(1)); gc.r.mulAssign(mw.mul(0.05).add(1));
    gc.assign(mix(gc, vec3(0.092, 0.130, 0.036).mul(tone.mul(0.7).add(0.65)), inSq.mul(0.55)));
    const si = floor(gp.x.div(3.66).add(0.5)).toVar(), sl = abs(gp.x.sub(si.mul(3.66)));
    If(abs(si).lessThan(3.5).and(abs(si).greaterThan(0.5)), () => {
      const hs = fract(sin(si.mul(12.9898).add(4.1)).mul(43758.5453)).toVar(), on = ss(0.16, -0.16, max(sl.sub(1.5), sqr.y.sub(11.3)).add(rag.mul(0.30))), st = mix(vec3(0.118, 0.142, 0.048), vec3(0.205, 0.176, 0.088), hs).mul(tone.mul(0.65).add(0.67)), worn = ss(2.6, 0.4, abs(sqr.y.sub(9.6))).mul(0.45).add(0.35);
      gc.assign(mix(gc, st, on.mul(hs.mul(hs).mul(0.42).add(0.16)).mul(worn.add(0.50))));
    });
    // bowlers' run-ups and the ends of the pitch, worn thin
    const ru = ss(1.7, 0.2, abs(gp.x.add(sign(gp.y).mul(0.9))).add(rag)).mul(smoothstep(11.2, 12.4, sqr.y)).mul(ss(27.0, 14.0, sqr.y)), cr = ss(2.6, 1.2, sqr.x.add(rag.mul(0.6))).mul(ss(13.6, 11.8, sqr.y.add(rag)));
    gc.assign(mix(gc, vec3(0.185, 0.145, 0.074).mul(tone.mul(0.6).add(0.7)), clamp(ru.mul(0.42).add(cr.mul(0.55)), 0, 0.7).mul(smoothstep(0.2, 0.7, n3.g.add(0.15)))));
    // paint: the sponsor at each end, and the inner circle's discs
    const en = sign(gp.y), lu = vec2(gp.x.mul(en), abs(gp.y).sub(U.uGround.y.mul(0.66)).negate()).div(vec2(33.0, 12.5)).toVar(), word = U.uLogo.sample(vec2(float(0.5).sub(lu.x), float(0.5).sub(lu.y))).r.toVar();
    If(abs(lu.x).lessThan(0.5).and(abs(lu.y).lessThan(0.5)), () => { gc.assign(mix(gc, vec3(0.62, 0.65, 0.58).mul(blade.mul(0.45).add(0.70)), word.mul(smoothstep(0.25, 0.7, blade).mul(0.20).add(0.27)))); });
    const cz = max(sqr.y.sub(10.06), 0).toVar(), cr2 = length(vec2(gp.x, cz)).toVar();
    If(abs(cr2.sub(27.43)).lessThan(0.5), () => { const along = sqr.y.greaterThan(10.06).select(atan(cz, sqr.x).mul(27.43).add(10.06), sqr.y), c1 = fract(along.div(4.57).add(0.5)).sub(0.5).mul(4.57); gc.assign(mix(gc, vec3(0.86), ss(0.17, 0.13, length(vec2(c1, cr2.sub(27.43)))))); });
    // outside the rope it is not looked after as well
    gc.mulAssign(mix(1.0, 0.82, smoothstep(1.0, 1.01, length(gp.div(U.uGround.xy)))));
    // wet: darker and deeper in colour, and water standing where it is trodden down
    const damp = Lens.U.uWet.x.toVar(); If(damp.greaterThan(0.01), () => { gPool.assign(smoothstep(mix(0.74, 0.47, damp), mix(0.82, 0.57, damp), n2.r.mul(0.42).add(n1.g.mul(0.34)).add(n3.g.mul(0.24)).sub(ss(17, 11, max(abs(gp.x), abs(gp.y).sub(3))).mul(0.16).mul(Lens.U.uWet.y.oneMinus())))); gc.mulAssign(mix(vec3(1), mix(vec3(0.62, 0.72, 0.56), vec3(0.26, 0.30, 0.24), gPool), damp)); }).Else(() => { gPool.assign(0); });
    gC.assign(gc); gBlade.assign(blade); gHigh.assign(blade.mul(0.012).add(n3.g.mul(0.010)).mul(near)); return vec4(gc, 1);
  })();
  m.normalNode = bump(gHigh);
  // the shine of it: broken up by the blades, and clear over the pools
  const wetGrass = Fn(() => { const c = vec3(0).toVar(), damp = Lens.U.uWet.x; If(damp.greaterThan(0.01), () => { const p = positionWorld, n = vec2(gBlade.sub(0.5), gHigh.mul(20).sub(0.2)).mul(mix(0.9, 0.12, gPool)).add(rings(p.xz).mul(gPool).mul(0.5)); c.assign(mirrored(p, n, mix(1.0, 0.10, gPool)).mul(mix(0.17, 1.0, gPool)).mul(damp)); }); return c; });
  // sunlight coming through the blades when you look towards it
  m.emissiveNode = Fn(() => { const vv = normalize(positionWorld.sub(cameraPosition)).toVar(), bl = pow(max(dot(normalize(vv.xz.add(1e-4)), normalize(sunAt.xz.add(1e-4))), 0), 3).mul(abs(vv.y).oneMinus()).mul(step(sunAt.w, 1.5)).mul(step(0.5, sunAt.w)); return gC.mul(vec3(1.05, 1.15, 0.45)).mul(bl).mul(0.62).mul(stadiumLight(positionWorld)).mul(gBlade.mul(0.9).add(0.55)).add(wetGrass()); })();
  return m;
}
const sunAt = Lens.U.uSunW;
// blades standing up round a low camera, wrapped so that they are always underfoot wherever it goes
function tufts(U) {
  const g = new THREE.InstancedBufferGeometry(), pos = []; let N = 26000; const R = 5.0;
  for (let k = 0; k < 5; k++) { const a = k * 1.257 + 0.3, ox = Math.cos(a * 2.1) * 0.02, oz = Math.sin(a * 1.7) * 0.02, dx = Math.cos(a) * 0.0035, dz = Math.sin(a) * 0.0035, lx = Math.cos(a * 3.3) * 0.012, lz = Math.sin(a * 2.9) * 0.012, h = 0.011 + 0.007 * ((k * 7) % 5) / 5; pos.push(ox - dx, 0, oz - dz, 0, ox + dx, 0, oz + dz, 0, ox + lx, h, oz + lz, 1); }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 4));                                    // (the fourth: 1 at the tip)
  const off = new Float32Array(N * 3), r = rnd(3); for (let i = 0; i < N * 3; i++) off[i] = r();
  g.setAttribute('aOff', new THREE.InstancedBufferAttribute(off, 3)); g.instanceCount = N;
  const m = new THREE.NodeMaterial(), uAt = uniform(new THREE.Vector3()), mowLean = mowing(U); m.side = THREE.DoubleSide; m.fog = false; m.name = 'tufts';
  const P4 = attribute('position', 'vec4'), aOff = attribute('aOff', 'vec3');
  const wp = Fn(() => {
    const c = fract(aOff.xy.sub(uAt.xz.div(2 * R))).sub(0.5).mul(2 * R).toVar(), d = length(c).toVar(), xz = turn(P4.xz, aOff.z.mul(6.283)), w = vec3(c.x.add(uAt.x), 0, c.y.add(uAt.z)).toVar(), s = abs(w.xz).toVar();
    const bare = step(s.x, 1.75).mul(step(s.y, 11.9)), sqr = step(s.x, 14.6).mul(step(s.y, 13.6)), k = bare.oneMinus().mul(sqr.oneMinus()).mul(ss(5.0, 1.6, d)).mul(aOff.z.mul(0.8).add(0.6)), wide = d.mul(0.25).add(1);
    return w.add(vec3(xz.x, P4.y, xz.y).mul(vec3(wide, 1, wide)).mul(k));
  })();
  m.vertexNode = cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp, 1));
  const vP = varying(wp, 'vTuft'), vT = varying(P4.w, 'vTip'), vR = varying(aOff.z, 'vTuftR');
  m.fragmentNode = Fn(() => {
    const vd = normalize(vP.xz.sub(cameraPosition.xz)).toVar(), mw = mowLean(vP.xz, vd), c = mix(U.uGLo, U.uGHi, vR.mul(0.45).add(0.30)).mul(mw.mul(0.2).add(1)).mul(mix(0.72, 1.12, vT)).toVar(); c.assign(mix(c, vec3(0.24, 0.21, 0.08), step(0.97, vR).mul(0.18)));
    const bl = pow(max(dot(vd, normalize(sunAt.xz)), 0), 3).mul(step(sunAt.w, 1.5));
    return vec4(c.mul(U.uSunC.mul(stadiumLight(vP)).mul(bl.mul(0.7).add(0.62)).add(c.mul(U.uSkyC))), 1);
  })();
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; mesh.visible = false; mesh.userData.uAt = uAt; return mesh;
}

// The pitch: rolled clay with the grass shaved off it, cracks, foot holes at the ends, scuffs on a length, chalk.
const pitchCache = {};
function pitchTexture(kind) {
  if (pitchCache[kind]) return pitchCache[kind];
  const base = kind === 'green' ? [176, 176, 124] : kind === 'dusty' ? [203, 172, 130] : [204, 190, 156];
  const bump = document.createElement('canvas'); bump.width = 512; bump.height = 4096; const b = bump.getContext('2d');
  const t = canvasTex(512, 4096, (g, w, h) => {
    const sx = w / 3.3, sz = h / 23.6, cx = w / 2, cz = h / 2, r = rnd(kind === 'green' ? 11 : kind === 'dusty' ? 23 : 5);
    g.fillStyle = 'rgb(' + base + ')'; g.fillRect(0, 0, w, h); b.fillStyle = '#808080'; b.fillRect(0, 0, w, h);
    const soft = (x, y, rx, ry, c0) => { g.save(); g.translate(x, y); g.scale(rx, ry); const q = g.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(' + c0 + ')'); q.addColorStop(1, 'rgba(' + c0.split(',').slice(0, 3).join(',') + ',0)'); g.fillStyle = q; g.fillRect(-1, -1, 2, 2); g.restore(); };
    for (let i = 0; i < 260; i++) soft(r() * w, r() * h, 30 + r() * 90, 60 + r() * 260, r() < 0.5 ? '232,214,176,' + (0.10 + r() * 0.12) : '132,104,66,' + (0.07 + r() * 0.10));
    // the roller's lengthwise grain
    for (let i = 0; i < 2600; i++) { g.fillStyle = r() < 0.5 ? 'rgba(244,232,202,0.055)' : 'rgba(96,72,40,0.06)'; g.fillRect(r() * w, r() * h, 1 + r() * 2, 40 + r() * 240); }
    for (let i = 0; i < 30000; i++) { g.fillStyle = r() < 0.5 ? 'rgba(255,246,220,0.16)' : 'rgba(84,60,30,0.17)'; const q = 0.6 + r() * 1.3; g.beginPath(); g.ellipse(r() * w, r() * h, q, q * (0.7 + r() * 0.8), r() * 3, 0, 7); g.fill(); }
    // grass left on it: dead and pale, or live on a green one
    const nG = kind === 'green' ? 26000 : kind === 'dusty' ? 1500 : 7000;
    for (let i = 0; i < nG; i++) { g.strokeStyle = kind === 'green' ? 'rgba(' + (74 + r() * 50 | 0) + ',' + (112 + r() * 44 | 0) + ',46,0.34)' : 'rgba(' + (150 + r() * 60 | 0) + ',' + (146 + r() * 40 | 0) + ',84,0.30)'; g.lineWidth = 1; const x = r() * w, y = r() * h; g.beginPath(); g.moveTo(x, y); g.lineTo(x + (r() - 0.5) * 7, y + (r() - 0.5) * 12); g.stroke(); }
    // cracks
    const crack = (x, y, a, len, wd) => { for (let i = 0; i < len; i++) { const nx = x + Math.cos(a) * 9, ny = y + Math.sin(a) * 9; g.strokeStyle = 'rgba(58,38,18,' + 0.55 * wd / 2.4 + ')'; g.lineWidth = wd; g.beginPath(); g.moveTo(x, y); g.lineTo(nx, ny); g.stroke(); g.strokeStyle = 'rgba(255,244,214,0.20)'; g.beginPath(); g.moveTo(x + 1.6, y + 1); g.lineTo(nx + 1.6, ny + 1); g.stroke(); b.strokeStyle = 'rgba(0,0,0,0.8)'; b.lineWidth = wd + 1; b.beginPath(); b.moveTo(x, y); b.lineTo(nx, ny); b.stroke(); x = nx; y = ny; a += (r() - 0.5) * 0.9; if (r() < 0.09 && wd > 1) crack(x, y, a + (r() < 0.5 ? 1 : -1) * (0.7 + r()), len * 0.45 | 0, wd * 0.65); } };
    const nC = kind === 'dusty' ? 46 : 0; for (let i = 0; i < nC; i++) crack(r() * w, r() * h, r() < 0.65 ? Math.PI / 2 + (r() - 0.5) * 0.7 : r() * 6.28, (kind === 'dusty' ? 12 : 6) + r() * (kind === 'dusty' ? 26 : 12) | 0, (kind === 'dusty' ? 1.1 : 0.7) + r() * (kind === 'dusty' ? 1.5 : 0.7));
    for (const s of [-1, 1]) {
      // a few old scuffs on a good length, and what is left of the holes from the last match: the rest is up to this one (pitchwear.js)
      for (let i = 0; i < 40; i++) { const x = cx + (r() + r() - 1) * 0.75 * sx, y = cz + s * (2.2 + (r() + r()) * 2.9) * sz; soft(x, y, 3 + r() * 5, 5 + r() * 14, '92,62,30,' + (0.06 + r() * 0.10)); }
      soft(cx, cz + s * 4.8 * sz, 1.0 * sx, 3.2 * sz, '140,106,62,0.09');
      for (const [fx, fz, rx, rz, al] of [[0.60, 8.35, 0.30, 0.55, 0.34], [-0.60, 8.35, 0.30, 0.55, 0.30], [0.62, 7.45, 0.26, 0.75, 0.16], [-0.62, 7.45, 0.26, 0.75, 0.16], [0.10, 8.75, 0.55, 0.30, 0.26], [0.7, 10.1, 0.3, 0.7, 0.24], [-0.7, 10.1, 0.3, 0.7, 0.22]]) {
        soft(cx + fx * sx, cz + s * fz * sz, rx * sx, rz * sz, '96,68,36,' + al); b.save(); b.translate(cx + fx * sx, cz + s * fz * sz); b.scale(rx * sx, rz * sz); const q = b.createRadialGradient(0, 0, 0, 0, 0, 1); q.addColorStop(0, 'rgba(0,0,0,' + al + ')'); q.addColorStop(1, 'rgba(0,0,0,0)'); b.fillStyle = q; b.fillRect(-1, -1, 2, 2); b.restore();
        for (let i = 0; i < 46; i++) { const x = cx + (fx + (r() + r() - 1) * rx) * sx, y = cz + s * (fz + (r() + r() - 1) * rz) * sz; g.fillStyle = r() < 0.6 ? 'rgba(74,50,24,0.42)' : 'rgba(240,224,190,0.38)'; g.beginPath(); g.ellipse(x, y, 0.8 + r() * 2.2, 1 + r() * 2.4, r() * 3, 0, 7); g.fill(); b.fillStyle = r() < 0.6 ? 'rgba(0,0,0,0.6)' : 'rgba(255,255,255,0.6)'; b.fillRect(x, y, 3, 4); }
      }
    }
    g.globalCompositeOperation = 'multiply'; g.fillStyle = kind === 'green' ? 'rgb(208,206,184)' : 'rgb(207,196,174)'; g.fillRect(0, 0, w, h); g.globalCompositeOperation = 'source-over';
    // chalk: brushed on by hand, so not quite even, and worn where people stand
    const line = (x0, z0, x1, z1) => { const L = Math.hypot((x1 - x0) * sx, (z1 - z0) * sz), n = L / 2 | 0; for (let i = 0; i <= n; i++) { const k = i / n, x = cx + (x0 + (x1 - x0) * k) * sx, y = cz + (z0 + (z1 - z0) * k) * sz; const worn = Math.abs(z0) < 9.4 && Math.abs(x - cx) < 0.8 * sx ? 0.62 : 0.95; g.fillStyle = 'rgba(250,249,244,' + (worn * (0.7 + 0.3 * r())) + ')'; const q = 0.052 * (x0 === x1 ? sx : sz); if (x0 === x1) g.fillRect(x - q / 2 + (r() - 0.5), y, q, 3); else g.fillRect(x, y - q / 2 + (r() - 0.5), 3, q); } };
    for (const s of [-1, 1]) { line(-1.6, s * 8.815, 1.6, s * 8.815); line(-1.32, s * 10.06, 1.32, s * 10.06); for (const x of [-1.32, 1.32]) line(x, s * 8.84, x, s * 11.5); for (const x of [-0.89, 0.89]) line(x, s * 8.84, x, s * 9.35); }
  });
  t.anisotropy = 16; t.image = thin(t.image);
  const bt = new THREE.CanvasTexture(thin(bump)); bt.anisotropy = 8;
  return (pitchCache[kind] = { map: t, bump: bt });
}

// ---- pictures for the stands
function standTextures() {
  const T = {};
  T.seat = repeat(canvasTex(64, 64, (g, w, h) => { g.clearRect(0, 0, w, h); const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#ffffff'); q.addColorStop(1, '#a9a9a9'); g.fillStyle = q; g.beginPath(); g.roundRect ? g.roundRect(5, 3, 54, 61, 12) : g.rect(5, 3, 54, 61); g.fill(); g.fillStyle = 'rgba(0,0,0,0.18)'; g.fillRect(10, 30, 44, 3); })); T.seat.wrapT = THREE.ClampToEdgeWrapping;
  const box = (glow) => repeat(canvasTex(512, 128, (g, w, h) => { const r = rnd(8); g.fillStyle = glow ? '#000' : '#5b6e7c'; g.fillRect(0, 0, w, h);
    for (let i = 0; i < 4; i++) { const x = i * 128, lit = r() < 0.75; if (glow) { if (lit) { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#fff3d6'); q.addColorStop(1, '#6b5a3a'); g.fillStyle = q; g.fillRect(x + 5, 6, 118, h - 12); } } else { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, '#8fa7b8'); q.addColorStop(1, '#33424d'); g.fillStyle = q; g.fillRect(x + 5, 6, 118, h - 12); }
      g.fillStyle = glow ? '#000' : '#1b242b'; for (let p = 0; p < 4; p++) { const px = x + 14 + r() * 96; g.fillRect(px, 62, 15, 70); g.beginPath(); g.arc(px + 7, 53, 9, 0, 7); g.fill(); } g.fillStyle = glow ? '#000' : '#dfe4e6'; g.fillRect(x, 0, 5, h); } g.fillRect(0, 0, w, 5); }));
  T.glass = box(false); T.glassGlow = box(true);
  T.rib = repeat(canvasTex(128, 32, (g, w, h) => { g.fillStyle = '#c9ced1'; g.fillRect(0, 0, w, h); for (let i = 0; i < 8; i++) { g.fillStyle = i % 2 ? 'rgba(0,0,0,0.13)' : 'rgba(255,255,255,0.16)'; g.fillRect(i * 16, 0, 8, h); } g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, 5, h); }));
  T.stair = repeat(canvasTex(32, 512, (g, w, h) => { g.fillStyle = '#b9b7ae'; g.fillRect(0, 0, w, h); for (let i = 0; i < 40; i++) { const y = i * 12.8; g.fillStyle = 'rgba(0,0,0,0.38)'; g.fillRect(0, y, w, 4); g.fillStyle = i % 2 ? '#e7d27a' : '#cfcdc4'; g.fillRect(0, y + 4, w, 2.4); } }));
  // foliage: clumps of leaves, ragged at the edge because what is seen edge-on is left out here and there
  T.leafMat = new THREE.MeshStandardNodeMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide }); T.leafMat.name = 'leaves';
  T.leafMat.colorNode = Fn(() => { const N = uniformTexture(Lens.noiseTexture()), w = positionWorld, n = (p) => N.sample(p).g;
    const lf = n(w.xy.mul(0.21).add(w.z.mul(0.13))).mul(0.5).add(n(w.zy.mul(0.55).add(w.x.mul(0.2))).mul(0.5)), ed = abs(dot(normalize(normalView), normalize(positionView))), gone = ed.lessThan(smoothstep(0.35, 0.62, n(w.xy.mul(0.33).add(w.z.mul(0.21)))).mul(0.75));
    gone.discard(); return vec4(mix(vec3(0.018, 0.042, 0.010), vec3(0.105, 0.155, 0.035), smoothstep(0.32, 0.68, lf)).mul(outside.max(0.42)), 1); })();
  const cache = {};
  T.skyline = (kind) => cache[kind] || (cache[kind] = (() => { const t = canvasTex(4096, 256, (g, w, h) => {
    const r = rnd(kind.length * 31 + 7); g.clearRect(0, 0, w, h);
    const ridge = (base, amp, col, rough) => { const n = 7, ph = []; for (let i = 0; i < n; i++) ph.push(r() * 6.28); g.fillStyle = col; g.beginPath(); g.moveTo(0, h); for (let x = 0; x <= w; x += 4) { let y = 0; for (let i = 0; i < n; i++) y += Math.sin(x / w * 6.2832 * (i * 2 + 2) + ph[i]) / (i * rough + 1); g.lineTo(x, base - y * amp); } g.lineTo(w, h); g.fill(); };
    if (kind === 'hills') { ridge(112, 38, '#8797a6', 0.7); ridge(150, 26, '#6e8088', 0.8); ridge(192, 14, '#56674f', 1); }
    else if (kind === 'desert') { ridge(188, 14, '#c0a985', 1); ridge(208, 8, '#a98e67', 1); }
    else if (kind === 'sea') { ridge(196, 12, '#8ba0ae', 1); g.fillStyle = '#4c7f97'; g.fillRect(0, 216, w, 40); }
    else ridge(198, 9, '#7f9080', 1.2);
    if (kind === 'city' || kind === 'sea') for (let L = 0; L < 2; L++) for (let x = 0; x < w;) { const bw = 16 + r() * 44, tall = Math.pow(Math.max(0, Math.sin(x / w * 12.6 + 1)), 2), bh = (18 + r() * 40 + tall * r() * 130) * (L ? 0.75 : 1); if (r() < (kind === 'sea' ? 0.4 : 0.85)) { const v = (L ? 104 : 140) + r() * 26; g.fillStyle = 'rgb(' + (v - 8 | 0) + ',' + (v + 2 | 0) + ',' + (v + 14 | 0) + ')'; g.fillRect(x, 214 - bh, bw, bh + 42); g.fillStyle = 'rgba(40,52,66,0.30)'; for (let yy = 214 - bh + 5; yy < 214; yy += 6) g.fillRect(x + 3, yy, bw - 6, 2.6); g.fillStyle = 'rgba(255,255,255,0.13)'; g.fillRect(x, 214 - bh, bw * 0.3, bh + 42); } x += bw + r() * 10; }
    for (let i = 0; i < 1500; i++) { const x = r() * w, q = 5 + r() * 11; g.fillStyle = kind === 'desert' ? 'rgb(' + (120 + r() * 26 | 0) + ',' + (112 + r() * 22 | 0) + ',72)' : 'rgb(' + (58 + r() * 26 | 0) + ',' + (78 + r() * 30 | 0) + ',' + (48 + r() * 16 | 0) + ')'; if (kind === 'desert' && r() < 0.8) continue; g.beginPath(); g.ellipse(x, 226 + r() * 18, q, q * 0.9, 0, 0, 7); g.fill(); }
    g.fillStyle = kind === 'sea' ? '#4c7f97' : kind === 'desert' ? '#a98f66' : '#5d6d49'; g.fillRect(0, 240, w, 16); }); t.wrapS = THREE.RepeatWrapping; return t; })());
  return T;
}

function boardsTexture() {
  return canvasTex(4096, 128, (g, w, h) => {
    g.setTransform(2, 0, 0, 2, 0, 0); w /= 2; h /= 2;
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
  return canvasTex(2048, 64, (g, w, h) => {
    g.setTransform(2, 0, 0, 2, 0, 0); w /= 2; h /= 2;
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

function stumpTexture(plain) {
  return canvasTex(64, 512, (g, w, h) => {
    if (!plain) {                                                   // one-day stumps: painted, with the sponsor's name up them
      const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, '#123c8c'); q.addColorStop(0.5, '#2a68d8'); q.addColorStop(1, '#123c8c'); g.fillStyle = q; g.fillRect(0, 0, w, h);
      g.fillStyle = '#f4c430'; g.fillRect(0, h * 0.12, w, 9); g.fillRect(0, h * 0.80, w, 9);
      g.save(); g.translate(w / 2, h * 0.46); g.rotate(-Math.PI / 2); g.fillStyle = '#ffffff'; g.font = '900 20px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const k of [-1, 0, 1]) g.fillText('KESTREL AIR', 0, k * w / 3 + 1); g.restore(); return;
    }
    const q = g.createLinearGradient(0, 0, w, 0); q.addColorStop(0, '#d8b06c'); q.addColorStop(0.5, '#f0d29a'); q.addColorStop(1, '#d8b06c'); g.fillStyle = q; g.fillRect(0, 0, w, h);
    const r = rnd(4); for (let i = 0; i < 40; i++) { g.fillStyle = 'rgba(120,76,30,' + (0.05 + r() * 0.12) + ')'; g.fillRect(r() * w, 0, 1 + r() * 2, h); }
    g.fillStyle = '#b3261e'; g.fillRect(0, h * 0.30, w, h * 0.34); g.fillStyle = '#f4f1e6'; g.fillRect(0, h * 0.285, w, 7); g.fillRect(0, h * 0.64, w, 7);
    g.save(); g.translate(w / 2, h * 0.47); g.rotate(-Math.PI / 2); g.fillStyle = '#f4f1e6'; g.font = '900 22px ' + FONT; g.textAlign = 'center'; g.textBaseline = 'middle'; for (const k of [-1, 0, 1]) g.fillText('KESTREL AIR', 0, k * w / 3 + 1); g.restore();
  });
}
// Three stumps and two bails, with lights in them that come on when the wicket is broken. A stump the ball hits hard comes out of
// the ground and cartwheels; the others are knocked back. These are only the places where things are: makeSticks() draws them.
function makeWicket() {
  const g = new THREE.Group(), stumps = [], bails = [];
  for (const x of [-0.095, 0, 0.095]) { const piv = new THREE.Object3D(); piv.position.set(x, 0, 0); g.add(piv); stumps.push({ piv, x0: x, rx: 0, rz: 0, tx: 0, tz: 0, v: new THREE.Vector3(), w: new THREE.Vector3(), fly: false }); }      // pivot at the foot of the stump so it can topple
  for (const x of [-0.0475, 0.0475]) { const m = new THREE.Object3D(); m.rotation.z = Math.PI / 2; m.position.set(x, F.STUMP_H + 0.010, 0); g.add(m); bails.push({ m, home: m.position.clone(), v: new THREE.Vector3(), on: true, spin: 0 }); }
  return { g, stumps, bails, glow: 0, broken: false, t: 0 };
}
// one shape out of several turned on a lathe: [radius, height] from the bottom up, and what each stretch is made of (0 painted wood, 1 the light, 2 bare wood)
function turned(runs, n) {
  const P = [], N = [], T = [], K = [], I = [];
  for (const { prof, kind } of runs) for (let j = 0; j + 1 < prof.length; j++) { const [r0, y0] = prof[j], [r1, y1] = prof[j + 1], nl = Math.hypot(y1 - y0, r0 - r1) || 1, ny = (r0 - r1) / nl, nr = (y1 - y0) / nl, k = P.length / 3; const all = prof[prof.length - 1][1] - prof[0][1] || 1;
    for (let i = 0; i <= n; i++) { const a = i / n * Math.PI * 2, c = Math.sin(a), z = Math.cos(a); for (const [r, y] of [[r0, y0], [r1, y1]]) { P.push(c * r, y, z * r); N.push(c * nr, ny, z * nr); T.push(i / n, (y - prof[0][1]) / all); K.push(kind); } if (i < n) { const q = k + i * 2; I.push(q, q + 2, q + 1, q + 1, q + 2, q + 3); } } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(T, 2)); g.setAttribute('aKind', new THREE.Float32BufferAttribute(K, 1)); g.setIndex(I); return g;
}
// Both wickets in two draws. Stumps are painted and varnished, or bare varnished ash in a Test; the light in the caps comes on by wicket
function makeSticks(wickets, root, noise) {
  const H = F.STUMP_H, r = 0.0190, look = { paint: uniform(new THREE.Color('#ffffff')), bare: uniform(new THREE.Color('#2a68d8')), shine: uniform(1), map: uniformTexture(stumpTexture(true)) }, kind = varying(attribute('aKind', 'float'), 'vStick');
  const stumpG = turned([{ kind: 2, prof: [[0.0008, -0.090], [0.0175, 0]] }, { kind: 0, prof: [[r * 0.985, 0], [r, 0.02], [r, H - 0.046], [r * 0.93, H - 0.040]] }, { kind: 1, prof: [[r * 0.90, H - 0.040], [r * 0.985, H - 0.037], [r * 0.985, H - 0.004], [r * 0.90, H], [0.004, H], [0.0001, H - 0.004]] }], 14);
  const b = 0.0108, bailG = turned([{ kind: 2, prof: [[0.0001, -0.0545], [0.0052, -0.054], [0.0056, -0.047], [b * 0.62, -0.043], [b, -0.038], [b, -0.029], [b * 0.7, -0.026]] }, { kind: 1, prof: [[0.0112, -0.025], [0.0134, -0.020], [0.0137, 0], [0.0134, 0.020], [0.0112, 0.025]] }, { kind: 2, prof: [[b * 0.7, 0.026], [b, 0.029], [b, 0.038], [b * 0.62, 0.043], [0.0056, 0.047], [0.0052, 0.054], [0.0001, 0.0545]] }], 10);
  const glowS = new THREE.InstancedBufferAttribute(new Float32Array(6), 1), glowB = new THREE.InstancedBufferAttribute(new Float32Array(4), 1); for (const a of [glowS, glowB]) a.setUsage(THREE.DynamicDrawUsage); stumpG.setAttribute('aGlow', glowS); bailG.setAttribute('aGlow', glowB);
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0 }); m.name = 'stumps';
  const isLed = kind.sub(1).abs().lessThan(0.5), isBare = kind.greaterThan(1.5), wood = sin(uv().x.mul(97).add(sin(uv().y.mul(9)).mul(1.4))).mul(0.5).add(0.5);        // grain running up the stick
  // What a season has done to them: chips and scratches through the lacquer, most of all on the bails, which are forever being knocked off and stood on, and earth where the stumps have been in the ground. pWorn: how far through, pEarth: how dirty
  const pWorn = property('float', 'stickWorn'), pEarth = property('float', 'stickEarth'), own = varying(float(instanceIndex).mul(0.173), 'vStickOwn');
  m.colorNode = Fn(() => {
    const face = vec2(select(determinant(modelWorldMatrix).lessThan(0), uv().x.oneMinus(), uv().x), uv().y).toVar(), q = vec2(uv().x.mul(0.12), positionGeometry.y).toVar(), N = (a, b, o) => noise.sample(vec2(q.x.mul(a).add(own), q.y.mul(b).add(own.mul(1.7)).add(o))).toVar(), patch = N(3.1, 3.1, 0).r, chips = N(17, 17, 0.3).g, long = N(41, 2.6, 0.6).g, round_ = N(1.9, 37, 0.1).g;
    const hurt = isBare.select(smoothstep(0.585, 0.64, chips.mul(0.62).add(patch.mul(0.38))).max(smoothstep(0.66, 0.72, round_).mul(0.45)), smoothstep(0.685, 0.715, chips.mul(0.45).add(patch.mul(0.55))).max(smoothstep(0.66, 0.74, long).mul(smoothstep(0.24, 0.05, q.y)).mul(0.8)));
    pWorn.assign(isLed.select(0, hurt)); pEarth.assign(isLed.or(isBare).select(0, smoothstep(0.075, 0.0, q.y.add(patch.sub(0.5).mul(0.10))).mul(0.85)));
    const c = isLed.select(vec3(0.045, 0.008, 0.006), isBare.select(look.bare.mul(wood.mul(0.10).add(0.92)), look.map.sample(face).rgb.mul(look.paint).mul(wood.mul(0.05).add(0.97)))).toVar();
    c.assign(mix(c, vec3(0.50, 0.335, 0.165).mul(wood.mul(0.25).add(0.80)), pWorn.mul(0.78))); return vec4(mix(c, vec3(0.34, 0.235, 0.13), pEarth), 1);
  })();
  m.roughnessNode = isLed.select(0.32, mix(mix(0.62, 0.38, look.shine).add(wood.mul(0.06)), 0.88, pWorn.max(pEarth)));
  const coat = pWorn.max(pEarth).oneMinus(); m.clearcoatNode = isLed.select(1, mix(0.45, 1.0, look.shine).mul(coat)); m.clearcoatRoughnessNode = isLed.select(0.10, mix(0.28, 0.07, look.shine));                                // gloss paint under varnish, or varnish alone
  m.normalNode = bump(wood.mul(0.00003).sub(pWorn.mul(0.00022)));
  m.emissiveNode = isLed.select(vec3(1.0, 0.0232, 0.0060).mul(varying(attribute('aGlow', 'float'), 'vStickGlow')), vec3(0));
  const draw = (g, n) => { const im = new THREE.InstancedMesh(g, m, n); im.instanceMatrix.setUsage(THREE.DynamicDrawUsage); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; root.add(im); return im; }, S = draw(stumpG, 6), B = draw(bailG, 4), m4 = new THREE.Matrix4(), none = new THREE.Matrix4().makeScale(0, 0, 0), turn90 = new THREE.Matrix4().makeRotationY(1.6);
  // red ball: varnished wood; white ball: gloss blue
  const maps = [look.map.value, stumpTexture(false)];
  return {
    whites(w) { look.map.value = maps[w ? 0 : 1]; look.paint.value.set(w ? '#d9b878' : '#ffffff'); look.bare.value.set(w ? '#e6c78c' : '#2a68d8'); look.shine.value = w ? 0 : 1; },
    place() { let seen = false; wickets.forEach((w, k) => { const on = w.g.visible; seen = seen || on; w.g.updateMatrix(); w.stumps.forEach((q, i) => { q.piv.updateMatrix(); S.setMatrixAt(k * 3 + i, on ? m4.multiplyMatrices(w.g.matrix, q.piv.matrix).multiply(turn90) : none); glowS.array[k * 3 + i] = w.glow; }); w.bails.forEach((q, i) => { q.m.updateMatrix(); B.setMatrixAt(k * 2 + i, on ? m4.multiplyMatrices(w.g.matrix, q.m.matrix) : none); glowB.array[k * 2 + i] = w.glow; }); }); S.visible = B.visible = seen; S.instanceMatrix.needsUpdate = B.instanceMatrix.needsUpdate = glowS.needsUpdate = glowB.needsUpdate = true; },
  };
}
function breakWicket(w, dirZ, force, rng) {
  if (w.broken) return;
  w.broken = true; w.t = 0;
  const f = Math.min(1, 0.45 + force / 30), hit = force > 17 ? Math.floor(rng() * 3) : -1;
  w.stumps.forEach((s, i) => {
    s.tx = dirZ * (0.10 + rng() * 0.55) * f; s.tz = (rng() - 0.5) * 0.5 * f;
    if (i === hit) { s.fly = true; s.v.set((rng() - 0.5) * 1.6, 1.6 + rng() * 1.5, dirZ * (2.6 + rng() * 2.6) * f); s.w.set(dirZ * (7 + rng() * 9), (rng() - 0.5) * 3, (rng() - 0.5) * 5); }
    else if (hit < 0 && force < 9) { s.tx *= 0.25; s.tz *= 0.25; }
  });
  for (const b of w.bails) { b.on = false; b.v.set((rng() - 0.5) * 2.5, 2.2 + rng() * 2.4 * f, dirZ * (1 + rng() * 3) * f); b.spin = 8 + rng() * 14; }
}
function resetWicket(w) {
  w.broken = false; w.t = 0; w.glow = 0;
  for (const s of w.stumps) { s.rx = s.rz = s.tx = s.tz = 0; s.fly = false; s.piv.position.set(s.x0, 0, 0); s.piv.rotation.set(0, 0, 0); }
  for (const b of w.bails) { b.on = true; b.m.position.copy(b.home); b.m.rotation.set(0, 0, Math.PI / 2); b.v.set(0, 0, 0); }
}
const upv = new THREE.Vector3();
function updateWicket(w, dt) {
  if (!w.broken) return;
  w.t += dt; w.glow = w.t < 4 ? (Math.sin(w.t * 26) > -0.5 ? 9 : 2.5) : Math.max(0, 9 - (w.t - 4) * 9);
  const k = 1 - Math.exp(-12 * dt);
  for (const s of w.stumps) {
    if (!s.fly) { s.rx += (s.tx - s.rx) * k; s.rz += (s.tz - s.rz) * k; s.piv.rotation.set(s.rx, 0, s.rz); continue; }
    // a stick in the air: its middle falls, it turns about that, and an end catches the ground
    s.v.y -= 9.81 * dt; s.piv.rotation.x += s.w.x * dt; s.piv.rotation.y += s.w.y * dt; s.piv.rotation.z += s.w.z * dt; s.piv.position.addScaledVector(s.v, dt);
    upv.set(0, F.STUMP_H, 0).applyEuler(s.piv.rotation); const low = Math.min(s.piv.position.y, s.piv.position.y + upv.y) - 0.018;
    if (low < 0) { s.piv.position.y -= low; if (s.v.y < 0) s.v.y *= -0.3; s.v.x *= 0.72; s.v.z *= 0.72; s.w.multiplyScalar(0.55); const lie = Math.asin(Math.max(-1, Math.min(1, upv.y / F.STUMP_H))); if (Math.abs(s.v.y) < 0.5) { s.v.y = 0; s.piv.rotation.x += Math.sign(Math.cos(s.piv.rotation.x) * Math.sin(s.piv.rotation.x) || 1) * lie * Math.min(1, 9 * dt); } }
  }
  for (const b of w.bails) {
    if (b.on) continue;
    b.v.y -= 9.81 * dt;
    b.m.position.addScaledVector(b.v, dt);
    b.m.rotation.x += b.spin * dt; b.m.rotation.y += b.spin * 0.6 * dt;
    if (b.m.position.y < 0.012) { b.m.position.y = 0.012; b.v.set(b.v.x * 0.4, Math.abs(b.v.y) * 0.25, b.v.z * 0.4); b.spin *= 0.5; if (Math.abs(b.v.y) < 0.4) { b.v.set(0, 0, 0); b.spin = 0; } }
  }
}

async function create(canvas, pitchKind) {
  const L = Lens, LU = L.U;
  const renderer = await createRenderer(canvas);
  let maxDpr = Math.min(window.devicePixelRatio || 1, 2), scale = 1;
  renderer.setPixelRatio(maxDpr);
  const scene = new THREE.Scene();
  scene.fogNode = hazeNode;                                        // haze (gfx.js)
  const camera = new THREE.PerspectiveCamera(36, 16 / 9, 0.25, 1600);

  // light: the sun (or the main bank of floodlights) with a shadow, a second light from across the ground, and the sky
  const sunDir = new THREE.Vector3(-0.62, 0.60, 0.34).normalize();
  const hemi = new THREE.HemisphereLight('#bcd6ff', '#5b6b34', 0.5); scene.add(hemi);
  const sun = new THREE.DirectionalLight('#fff1da', 4.4), fill = new THREE.DirectionalLight('#dfe9ff', 0.0), fill2 = new THREE.DirectionalLight('#e6eeff', 0.0); scene.add(fill2);
  sun.position.copy(sunDir).multiplyScalar(200); fill.position.set(80, 60, -50);
  scene.add(sun, sun.target, fill, fill.target); shadeSun(sun);
  const lightDir = sunDir.clone();
  let shadowsOn = true, sx = 0, sz = 0, sr = 30, mapSize = 2048;
  sun.castShadow = true; sun.shadow.mapSize.set(mapSize, mapSize); sun.shadow.bias = -0.0004; sun.shadow.normalBias = 0.02; sun.shadow.radius = 2;
  sun.shadow.camera.layers.enable(CASTERS);                        // things that are there only to throw a shadow (human.js)
  function focusShadow(x, z, radius) {
    if (!shadowsOn) return;
    // move in whole texels so the edges do not crawl as the camera pans
    const r = Math.min(95, Math.max(5, Math.ceil(radius))), step = (2 * r) / mapSize * 4;
    sr = r; sx = Math.round(x / step) * step; sz = Math.round(z / step) * step;
    sun.target.position.set(sx, 0, sz);
    sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position);
    const c = sun.shadow.camera;
    if (c.right !== r) { c.left = -r; c.right = r; c.top = r; c.bottom = -r; c.near = 20; c.far = 320; c.updateProjectionMatrix(); }
  }
  const shadowAt = (x, z) => shadowsOn && Math.abs(x - sx) < sr * 0.92 && Math.abs(z - sz) < sr * 0.92;
  function setShadows(on, size) {
    shadowsOn = !!on; sun.castShadow = shadowsOn;
    if (size && size !== mapSize) { mapSize = size; sun.shadow.mapSize.set(size, size); }
  }

  // sky, and the light it puts on everything that shines
  const sky = L.makeSky(); scene.add(sky.mesh);
  const pmrem = new THREE.PMREMGenerator(renderer), envScene = new THREE.Scene(), envSky = L.makeSky(); let envRT = null;
  const envGround = new THREE.Mesh(new THREE.CircleGeometry(9, 24), new THREE.MeshBasicMaterial({ color: '#3c5a22', toneMapped: false, fog: false })); envGround.rotation.x = -Math.PI / 2; envGround.position.y = -1;
  const envStand = new THREE.Mesh(new THREE.CylinderGeometry(8, 8, 3.4, 24, 1, true), new THREE.MeshBasicMaterial({ color: '#565a5e', side: THREE.BackSide, toneMapped: false, fog: false })); envStand.position.y = 0.6;
  // what helmets, visors, bats and steel have round them: the boards, two tiers of people, the bright strip between, the dark under the roof
  envStand.material.map = canvasTex(1024, 128, (g, W2, H2) => { const r = rnd(31), row = (y0, y1, f) => { for (let y = y0; y < y1; y += 3) for (let x = 0; x < W2; x += 3) { g.fillStyle = f(r); g.fillRect(x, y, 3, 3); } }, mob = (q) => { const c = q(); return c < 0.30 ? '#2b4f9c' : c < 0.52 ? '#c9a13a' : c < 0.68 ? '#2e6b3d' : c < 0.86 ? '#8d8f93' : '#e9e6df'; }; g.fillStyle = '#50555b'; g.fillRect(0, 0, W2, H2); row(0, 26, (q) => (q() < 0.5 ? '#1c2024' : '#2a3036')); row(26, 66, mob); for (let x = 0; x < W2; x += 64) { g.fillStyle = ['#f4f4f0', '#e2b93b', '#2f66c4', '#d23a35'][(x / 64) % 4]; g.fillRect(x, 66, 60, 8); } row(74, 110, mob); for (let x = 0; x < W2; x += 128) { g.fillStyle = ['#ffffff', '#1c4fae', '#f0c63c', '#1f2a2c'][(x / 128) % 4]; g.fillRect(x, 112, 124, 14); } });
  const envLamps = new THREE.Group(); for (let i = 0; i < 8; i++) { const a = i / 8 * Math.PI * 2 + 0.3, m = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.6), new THREE.MeshBasicMaterial({ color: new THREE.Color(16, 16.5, 17), side: THREE.DoubleSide, toneMapped: false, fog: false })); m.position.set(Math.cos(a) * 7, 4.6, Math.sin(a) * 7); m.lookAt(0, 0, 0); envLamps.add(m); }
  envScene.add(envSky.mesh, envGround, envStand, envLamps);
  function relightEnv() { const rt = pmrem.fromScene(envScene, 0.02, 0.1, 40, envRT ? { renderTarget: envRT } : {}); envRT = rt; useEnv(); }
  // the reflected surroundings light everything; the fast setting makes do with a stronger plain sky
  function useEnv() { const on = quality !== 'low'; envLight.light.value = envRT.texture; setReflections(on); scene.environmentNode = on ? envLight : null; hemi.intensity = look.hemi[2] + (on ? 0 : look.env * (night ? 0.5 : 1.25)); }

  // outfield
  const GU = { uMow: uniform(new THREE.Vector4(0, 5.6, 0, 0)), uGround: uniform(new THREE.Vector4(A, B, 0, 0)), uNoise: uniformTexture(L.noiseTexture()), uBlades: uniformTexture(bladeTexture()), uLogo: uniformTexture(logoTexture(SPONSORS[0])),
               uGLo: uniform(new THREE.Color(0.026, 0.060, 0.010)), uGHi: uniform(new THREE.Color(0.092, 0.160, 0.029)), uSunC: uniform(new THREE.Color(1.2, 1.1, 1.0)), uSkyC: uniform(new THREE.Color(0.3, 0.34, 0.4)) };
  const stadium = new THREE.Group(); scene.add(stadium);           // everything out to the skyline, stretched to the ground's size
  const ground = new THREE.Mesh(new THREE.RingGeometry(0.01, 1, 96, 6), outfieldMaterial(GU));
  ground.rotation.x = -Math.PI / 2; ground.scale.set(A + 4.8, B + 4.8, 1); ground.receiveShadow = true; stadium.add(ground);
  const turf = tufts(GU); scene.add(turf);

  // pitch
  const pt = pitchTexture(pitchKind || 'flat');
  const pitchMat = new THREE.MeshStandardNodeMaterial({ map: pt.map, bumpMap: pt.bump, bumpScale: 1.6, roughness: 0.86, transparent: true, envMapIntensity: 0.7, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(3.3, 23.6), pitchMat);
  pitch.rotation.x = -Math.PI / 2; pitch.position.y = 0.004; pitch.receiveShadow = true; pitch.renderOrder = 1; scene.add(pitch);
  // what this match has done to it: where every ball has come down, and the bowlers' footmarks (pitchwear.js)
  const wear = createPitchWear(), mp = new THREE.Vector3();
  function addMark(x, z, speed) { mp.set(x, 0, z); playRoot.localToWorld(mp); if (Math.abs(mp.x) <= 1.6 && Math.abs(mp.z) <= 11.6) wear.bounce(mp.x, mp.z, speed); }
  // the patches the ball has worn (core/patches.js), as a small picture laid over the pitch: darker and crumbled the more often they have
  // been hit, and with an amber edge to them while a spinner is choosing where to put it
  const worn = new Uint8Array(PATCH.NX * PATCH.NZ * 4), wornT = new THREE.DataTexture(worn, PATCH.NX, PATCH.NZ); wornT.magFilter = wornT.minFilter = THREE.LinearFilter; wornT.needsUpdate = true; const uFind = uniform(0), pRough = property('float', 'pitchRough');
  pitchMat.colorNode = Fn(() => {
    const c = materialColor.toVar(), p = vec2(positionGeometry.x, positionGeometry.y.negate());
    const g1 = GU.uNoise.sample(p.mul(0.9)).toVar(), grit = GU.uNoise.sample(p.mul(2.3)).g.mul(0.55).add(GU.uNoise.sample(p.mul(7.1)).g.mul(0.45)).toVar();
    const q = p.add(vec2(g1.g, GU.uNoise.sample(p.mul(0.9).add(0.37)).g).sub(0.5).mul(vec2(0.22, 0.40)));                                                    // the edge of a patch wanders: the ball does not wear squares
    const n = uniformTexture(wornT).sample(q.div(vec2(PATCH.NX * PATCH.W, PATCH.NZ * PATCH.L)).add(0.5)).r.mul(8).toVar();                                // how often it has been hit, eased from patch to patch, 8 at most
    const k = smoothstep(0.6, 4.2, n.add(grit.sub(0.5).mul(2.6))).toVar();
    c.rgb.assign(mix(c.rgb, c.rgb.mul(vec3(0.66, 0.57, 0.47)).add(grit.sub(0.45).mul(0.26)), k.mul(0.40)));
    const over = smoothstep(1.7, 2.7, n), edge = over.mul(smoothstep(2.6, 3.6, n).oneMinus()); c.rgb.assign(mix(c.rgb, vec3(1.0, 0.50, 0.07), over.mul(0.26).add(edge.mul(0.36)).mul(uFind)));
    // Where the ball has pitched there is a dark dent, and loosened clay round it; where the feet have been it is broken up, dark and light
    // together. The first few of anything tell most, and none of it ever goes black. All of it takes what polish the roller gave the clay
    const w = uniformTexture(wear.texture).sample(uv()).rgb.toVar(), fine = GU.uNoise.sample(p.mul(13.7)).g.toVar(), deep = (x, k) => exp(x.mul(k).negate()).oneMinus();
    const dents = deep(w.r, fine.mul(6).add(4.5)).toVar(), loose = deep(w.b, grit.mul(14).add(6)).toVar(), feet = deep(w.g, grit.mul(9).add(fine.mul(6)).add(0.5)).toVar();
    c.rgb.assign(mix(c.rgb, c.rgb.mul(vec3(0.68, 0.59, 0.49)), loose.mul(0.92))); c.rgb.assign(mix(c.rgb, c.rgb.mul(vec3(0.42, 0.33, 0.25)), dents.mul(0.84)));
    c.rgb.assign(mix(c.rgb, c.rgb.mul(mix(vec3(0.50, 0.42, 0.33), vec3(1.14, 1.08, 0.99), smoothstep(0.52, 0.68, fine))), feet.mul(0.80)));
    pRough.assign(mix(materialRoughness, 1, max(max(dents, loose), max(feet, k.mul(0.7)))));
    { const damp = Lens.U.uWet.x; c.rgb.assign(mix(c.rgb, c.rgb.mul(vec3(0.66, 0.60, 0.54)), damp.mul(0.75))); pRough.assign(mix(pRough, 0.30, damp.mul(0.8))); }
    // where it gives way to the grass: the mower's line, a hand's breadth of thinning turf, not a cut-out
    const rim = GU.uNoise.sample(p.mul(0.31)).g.sub(0.5).mul(0.20).add(grit.sub(0.5).mul(0.26)).add(fine.sub(0.5).mul(0.14)).toVar(), q0 = abs(p), inside = float(1.56).sub(q0.x).min(float(11.62).sub(q0.y).mul(0.6)).add(rim.mul(0.55)).toVar();
    c.a.assign(smoothstep(-0.035, 0.075, inside)); return c;
  })();
  pitchMat.roughnessNode = pRough; pitchMat.emissiveNode = Fn(() => { const c = vec3(0).toVar(), damp = Lens.U.uWet.x; If(damp.greaterThan(0.01), () => { const g = GU.uNoise.sample(positionWorld.xz.mul(0.7)).rg.toVar(), pool = smoothstep(0.50, 0.68, g.r).toVar(); c.assign(mirrored(positionWorld, g.sub(0.5).mul(0.22).add(rings(positionWorld.xz).mul(0.4)), mix(0.6, 0.12, pool)).mul(mix(0.45, 0.95, pool)).mul(damp)); }); return c; })();
  let wornKey = '';
  function showPatches(map, find) {
    uFind.value += ((find ? 1 : 0) - uFind.value) * 0.2; let sum = 0; for (let i = 0; i < map.length; i++) sum = (sum * 31 + map[i]) | 0; if (sum === wornKey) return; wornKey = sum; wear.catchUp(map);
    for (let i = 0; i < map.length; i++) worn[i * 4] = Math.min(8, map[i]) / 8 * 255; wornT.needsUpdate = true;
  }

  // rope, cushions and the screens round the boundary
  const steelwork = [new THREE.Group(), new THREE.Group()];         // what is only steel, canvas or rope goes into one piece with the concrete (stadium.js): the first lot on every ground, the second where there are towers
  const std = (o) => new THREE.MeshStandardMaterial(Object.assign({ roughness: 0.9, metalness: 0 }, o));
  const pts = [];
  for (let i = 0; i < 96; i++) { const a = (i / 96) * Math.PI * 2; pts.push(new THREE.Vector3(A * Math.cos(a), 0.05, B * Math.sin(a))); }
  const rope = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), 256, 0.045, 6, true), std({ color: '#f4f1e6' })); steelwork[0].add(rope);
  const cush = cushionTexture(); cush.wrapS = THREE.RepeatWrapping;
  const cushM = std({ map: cush, side: THREE.DoubleSide, roughness: 0.6 });
  const cu = new THREE.Mesh(ringStrip(A + 0.08, B + 0.08, 0.02, A + 0.42, B + 0.42, 0.34, 160, 10), cushM); cu.castShadow = true; stadium.add(cu);
  steelwork[0].add(new THREE.Mesh(ringStrip(A + 0.42, B + 0.42, 0.34, A + 0.72, B + 0.72, 0.02, 160, 10), std({ color: '#d9d6cc', side: THREE.DoubleSide })));
  const bt = boardsTexture(); bt.wrapS = THREE.RepeatWrapping;
  // light-emitting panels: brighter than anything the sun lights, with the dots showing when you are close
  const led = (map, k) => { const m = new THREE.MeshBasicNodeMaterial({ map, side: THREE.DoubleSide }); m.color.setScalar(k); m.colorNode = Fn(() => { const px = uv().mul(vec2(2048, 64)).toVar(), w = max(fwidth(px.x), fwidth(px.y)), q = fract(px).sub(0.5).toVar(); return vec4(materialColor.rgb.mul(mix(dot(q, q).mul(-1.5).add(1.15), 0.9, clamp(w.mul(1.6), 0, 1))), 1); })(); return m; };
  const boardMat = led(bt, 1.15);
  const brd = new THREE.Mesh(ringStrip(A + 4.6, B + 4.6, 0.06, A + 4.68, B + 4.68, 1.08, 160, 5), boardMat); brd.castShadow = true; stadium.add(brd);
  steelwork[0].add(new THREE.Mesh(ringStrip(A + 4.72, B + 4.72, 1.10, A + 5.2, B + 5.2, 0, 160, 1), std({ color: '#20262b', side: THREE.DoubleSide })));
  const flashTex = canvasTex(2048, 64, (g, w, h) => paintFlash(g, w, h, 'FOUR', '#e9c46a', '#10231c')); flashTex.wrapS = THREE.RepeatWrapping;
  const rt2 = bt.clone(); rt2.wrapS = THREE.RepeatWrapping; rt2.needsUpdate = true; const ribbonMat = led(rt2, 1.25);
  let flashT = 0, clock = 0;
  // the screens round the boundary: an event takes them over for a few seconds, flashing
  function boardsFlash(word, bg, fg, seconds) {
    const c = flashTex.image; paintFlash(c.getContext('2d'), c.width, c.height, word, bg, fg); flashTex.needsUpdate = true;
    flashT = seconds || 3; shout = { word, bg, fg }; shoutT = flashT + 0.8; drawBoard();
  }

  // the flame jets behind the rope: they go up for a six or a wicket
  const fire = { t: 0, T: 0, uT: uniform(0), uK: uniform(0), uAB: uniform(new THREE.Vector2(1, 1)), g: null };
  {
    const m = new THREE.NodeMaterial(); Object.assign(m, { transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, name: 'flames' });
    // eight sheets, all in one piece: each corner knows which jet it belongs to (z: the way round the ground), and turns to face the camera
    const ge = new THREE.BufferGeometry(), P = [], Q = [], I = []; for (let i = 0; i < 8; i++) for (let j = 0; j <= 6; j++) { const k = P.length / 3; for (const x of [-1.3, 1.3]) { P.push(x, 7.5 * j / 6, (i + 0.5) / 8 * Math.PI * 2); Q.push(x < 0 ? 0 : 1, j / 6); } if (j < 6) I.push(k, k + 1, k + 2, k + 1, k + 3, k + 2); }
    ge.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); ge.setAttribute('uv', new THREE.Float32BufferAttribute(Q, 2)); ge.setIndex(I);
    const foot = vec2(cos(positionGeometry.z), sin(positionGeometry.z)).mul(fire.uAB), at = cameraViewMatrix.mul(vec4(foot.x, positionGeometry.y, foot.y, 1));
    m.vertexNode = cameraProjectionMatrix.mul(vec4(at.x.add(positionGeometry.x.mul(uv().y.mul(0.9).add(0.55))), at.yzw));
    const vS = varying(fract(foot.x.mul(0.37).add(foot.y.mul(0.11))), 'vJet');
    const h = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453)), n = Fn(([p]) => { const i = floor(p).toVar(), f = fract(p).toVar(); f.assign(f.mul(f).mul(f.mul(-2).add(3))); return mix(mix(h(i), h(i.add(vec2(1, 0))), f.x), mix(h(i.add(vec2(0, 1))), h(i.add(vec2(1, 1))), f.x), f.y); });
    m.fragmentNode = Fn(() => {
      const x = uv().x.mul(2).sub(1).toVar(), y = uv().y.toVar(), q = vec2(x.mul(2.2).add(vS.mul(20)), y.mul(3.2).sub(fire.uT.mul(5.5))).toVar();
      const f = n(q).mul(0.6).add(n(q.mul(2.3)).mul(0.3)).add(n(q.mul(5)).mul(0.12)).toVar(), top = fire.uK.mul(n(vec2(fire.uT.mul(3), vS.mul(9))).mul(0.25).add(0.75)).toVar();
      const body = smoothstep(0, 0.35, abs(x).mul(y.mul(0.6).add(1.1)).oneMinus().mul(1.1).sub(f.mul(0.55).mul(y.add(0.4)))).mul(smoothstep(top.sub(0.45), top, y.add(f.mul(0.18))).oneMinus()).toVar();
      return vec4(mix(vec3(1.0, 0.86, 0.45), vec3(1.0, 0.30, 0.04), smoothstep(0.05, 0.85, y.add(abs(x).mul(0.5)))).mul(body).mul(3.2), body);
    })();
    fire.g = new THREE.Mesh(ge, m); fire.g.frustumCulled = false; fire.g.visible = false; scene.add(fire.g);
  }
  function flames(sec) { fire.T = sec || 1.6; fire.t = 0; fire.uAB.value.set(F.BOUND_A + 2.2, F.BOUND_B + 2.2); }
  function tickFlames(dt) {
    if (fire.T <= 0) { if (fire.g.visible) fire.g.visible = false; return; }
    fire.t += dt; const k = Math.min(1, fire.t / 0.18) * Math.min(1, Math.max(0, (fire.T - fire.t) / 0.5)); fire.g.visible = true; fire.uT.value += dt; fire.uK.value = k; if (fire.t >= fire.T) fire.T = 0;
  }

  // floodlight towers
  const T = standTextures(); T.ribbonMat = ribbonMat; T.lampMat = new THREE.MeshBasicMaterial({ color: '#dfe5ea' });
  const glowTex = canvasTex(128, 128, (g, w, h) => { const gr = g.createRadialGradient(64, 64, 1, 64, 64, 62); gr.addColorStop(0, 'rgba(255,255,255,1)'); gr.addColorStop(0.12, 'rgba(240,246,255,0.5)'); gr.addColorStop(0.4, 'rgba(220,232,255,0.12)'); gr.addColorStop(1, 'rgba(220,232,255,0)'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
  const bank = canvasTex(256, 160, (g, w, h) => { g.fillStyle = '#15191d'; g.fillRect(0, 0, w, h); for (let j = 0; j < 5; j++) for (let i = 0; i < 8; i++) { const x = 16 + i * 32, y = 16 + j * 32, q = g.createRadialGradient(x, y, 1, x, y, 13); q.addColorStop(0, '#fff'); q.addColorStop(0.7, '#e8eef5'); q.addColorStop(1, '#59636c'); g.fillStyle = q; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill(); } });
  const towers = new THREE.Group(), glowAt = [], heads = []; stadium.add(towers); const headMat = new THREE.MeshBasicMaterial({ map: bank }), steel = std({ color: '#aab1b6', roughness: 0.5, metalness: 0.4 });
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * Math.PI / 2, x = (A + 52) * Math.cos(a), z = (B + 52) * Math.sin(a);
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.7, 1.5, 66, 10), steel); pole.position.set(x, 33, z); steelwork[1].add(pole);
    const head = new THREE.Group(); head.position.set(x * 0.985, 68, z * 0.985); head.lookAt(0, 0, 0); steelwork[1].add(head);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(15, 9.4), headMat); face.position.z = 0.7; const back = new THREE.Mesh(new THREE.BoxGeometry(15.4, 9.8, 1.2), steel); head.add(face, back); heads.push(face); glowAt.push(...head.position.clone().multiplyScalar(0.965).toArray(), 0);
  }
  join(towers, heads);
  // the glare round the lamps at night
  const glowM = new THREE.SpriteNodeMaterial({ fog: false, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: '#dfe9ff' }); glowM.positionNode = instancedDynamicBufferAttribute(new THREE.InstancedBufferAttribute(new Float32Array(glowAt), 4), 'vec4').xyz; glowM.scaleNode = float(64); glowM.name = 'glare';
  { const r = uv().sub(0.5).length().mul(2).toVar(), k = r.oneMinus().max(0).toVar(); glowM.opacityNode = k.mul(k).mul(k).mul(float(0.022).div(r.mul(r).add(0.022)).add(0.045)); }      // falls away to nothing without a rim (worked out, not a picture: 256 steps show in a dark sky)
  const glow = new THREE.Sprite(glowM); glow.count = 4; glow.frustumCulled = false; glow.visible = false; towers.add(glow);

  // sight screens, and the two big screens
  const sbCanvas = document.createElement('canvas'); sbCanvas.width = 1024; sbCanvas.height = 512;
  const sbTex = new THREE.CanvasTexture(sbCanvas); sbTex.colorSpace = THREE.SRGBColorSpace; sbTex.anisotropy = 4;
  const sbMat = new THREE.MeshBasicNodeMaterial({ map: sbTex }); sbMat.color.setScalar(1.35);
  // two thirds of each screen shows the pictures going out on television, unless there is something to shout about
  const SBU = { uFeed: uniformTexture(new THREE.DataTexture(new Uint8Array([0, 0, 0, 255]), 1, 1)), uLive: uniform(0), uGain: uniform(1) }; SBU.uFeed.value.needsUpdate = true;
  sbMat.colorNode = Fn(() => { const c = materialColor.rgb.toVar(), w = uv(), q = vec2(w.x.div(0.625), w.y.oneMinus()), px = fract(w.mul(vec2(340, 170))).sub(0.5), dots = smoothstep(0.30, 0.5, max(abs(px.x), abs(px.y))).mul(0.10).mul(ss(0.020, 0.006, fwidth(w.x))).oneMinus(), live = SBU.uFeed.sample(q).rgb;        // (a picture of ours has its top at 0)
    If(SBU.uLive.greaterThan(0.5).and(q.x.lessThan(1)), () => { c.assign(live.mul(SBU.uGain)); }); return vec4(c.mul(dots), 1); })();
  const SCREENS = [{ th: Math.atan2(-1, -0.52), half: 0.135 }, { th: Math.atan2(1, 0.52), half: 0.135 }];
  const slats = canvasTex(512, 256, (g, w, h) => { g.fillStyle = '#ffffff'; g.fillRect(0, 0, w, h); for (let i = 0; i < 16; i++) { g.fillStyle = 'rgba(0,0,0,' + (0.02 + 0.03 * ((i * 0.618) % 1)) + ')'; g.fillRect(0, i * 16, w, 15); g.fillStyle = 'rgba(0,0,0,0.20)'; g.fillRect(0, i * 16 + 15, w, 1); } g.fillStyle = 'rgba(0,0,0,0.16)'; for (let i = 1; i < 6; i++) g.fillRect(i * w / 6, 0, 1.5, h); g.fillStyle = 'rgba(0,0,0,0.35)'; g.fillRect(0, 0, w, 3); g.fillRect(0, h - 4, w, 4); g.fillRect(0, 0, 3, h); g.fillRect(w - 3, 0, 3, h); });
  const sightMat = std({ color: '#f3f1ea', side: THREE.DoubleSide, roughness: 0.8, map: slats });
  const sights = [], shows = [];
  for (const s of [-1, 1]) {
    const screen = new THREE.Mesh(new THREE.PlaneGeometry(15, 6.4), sightMat);
    screen.position.set(0, 4.4, s * (B + SCREEN_D)); sights.push(screen);                     // (its frames: props.js)
  }
  for (const S of SCREENS) {
    const g = new THREE.Group(), d = 26.6; g.position.set((A + d) * Math.cos(S.th), 24.4, (B + d) * Math.sin(S.th)); g.lookAt(0, 8, 0); steelwork[0].add(g);
    const fr = new THREE.Mesh(new THREE.BoxGeometry(21.4, 11.4, 1.1), std({ color: '#14191d', roughness: 0.6 })), face = new THREE.Mesh(new THREE.PlaneGeometry(20.4, 10.2), sbMat); face.position.z = 0.57; g.add(fr, face); shows.push(face);
    for (const x of [-8, 8]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.8, 26, 0.8), steel); leg.position.set(x, -18, -0.4); g.add(leg); }
  }
  { const g = new THREE.Group(); join(g, sights); join(g, shows); stadium.add(g); }
  let board = null, shout = null, shoutT = 0;
  function drawBoard() {
    const g = sbCanvas.getContext('2d'), W = 1024, H = 512, X = 640, o = board || { name: 'TOP OF OFF', key: '', shirt: '#123c2e', trim: '#e9c46a', score: '', overs: '', line: '', bats: [], bowler: null }, ff = '"Big Shoulders Display", "Arial Narrow", Arial, sans-serif';
    const fit = (t, x, y, w, px, wt, al) => { g.textAlign = al || 'left'; g.font = wt + ' ' + px + 'px ' + ff; const m = g.measureText(t).width; if (m > w) g.font = wt + ' ' + Math.floor(px * w / m) + 'px ' + ff; g.fillText(t, x, y); };
    const ink = (hex) => { const c = parseInt(hex.slice(1), 16); return 0.3 * (c >> 16) + 0.59 * ((c >> 8) & 255) + 0.11 * (c & 255) > 150 ? '#101418' : '#ffffff'; };
    g.textBaseline = 'middle';
    // the window: a shout, or the name of the show when there is no picture to put in it
    const w = shout || { word: o.name, bg: o.shirt, fg: o.trim }, q = g.createLinearGradient(0, 0, X, H); q.addColorStop(0, w.bg); q.addColorStop(1, '#0b0f14'); g.fillStyle = q; g.fillRect(0, 0, X, H);
    g.save(); g.beginPath(); g.rect(0, 0, X, H); g.clip(); g.fillStyle = 'rgba(255,255,255,0.07)'; for (let i = -2; i < 8; i++) { g.beginPath(); g.moveTo(i * 130, H); g.lineTo(i * 130 + 60, H); g.lineTo(i * 130 + 230, 0); g.lineTo(i * 130 + 170, 0); g.fill(); } g.fillStyle = w.fg; fit(w.word, X / 2, H / 2 + 10, X - 70, shout ? 300 : 120, 900, 'center'); g.restore();
    // the card
    g.fillStyle = '#0e131a'; g.fillRect(X, 0, W - X, H); g.fillStyle = o.shirt; g.fillRect(X, 0, W - X, 74); g.fillStyle = o.trim; g.fillRect(X, 74, W - X, 6); g.fillStyle = ink(o.shirt); fit(o.name, X + 20, 40, W - X - 40, 52, 800);
    g.fillStyle = '#ffffff'; fit(o.score, X + 20, 146, 236, 122, 900); g.fillStyle = '#e9c46a'; fit(o.overs, W - 20, 132, 124, 54, 800, 'right'); g.fillStyle = '#9aa6b4'; fit('OVERS', W - 20, 174, 120, 26, 700, 'right');
    g.fillStyle = '#e9c46a'; g.fillRect(X, 212, W - X, 46); g.fillStyle = '#101418'; fit(o.line, X + 20, 237, W - X - 40, 36, 800);
    (o.bats || []).forEach((b, i) => { const y = 300 + i * 56; if (b.on) { g.fillStyle = 'rgba(255,255,255,0.10)'; g.fillRect(X, y - 27, W - X, 54); g.fillStyle = '#e9c46a'; g.fillRect(X, y - 27, 7, 54); } g.fillStyle = b.on ? '#ffffff' : '#b7c0cc'; fit(b.name, X + 22, y + 2, 236, 40, 700); g.fillStyle = '#ffffff'; fit(String(b.r), W - 76, y + 2, 70, 48, 900, 'right'); g.fillStyle = '#9aa6b4'; fit(String(b.b), W - 18, y + 6, 50, 30, 700, 'right'); });
    if (o.bowler) { g.fillStyle = o.bshirt || '#26303c'; g.fillRect(X, 412, W - X, H - 412); g.fillStyle = ink(o.bshirt || '#26303c'); fit(o.bowler.name, X + 22, 464, 220, 42, 700); fit(o.bowler.fig, W - 18, 464, 120, 50, 900, 'right'); }
    sbTex.needsUpdate = true;
  }
  function setScoreboard(o) { board = Array.isArray(o) ? null : o; drawBoard(); }
  drawBoard();


  // everything that changes ends each over hangs off playRoot
  const playRoot = new THREE.Group();
  scene.add(playRoot);
  const wickets = [makeWicket(), makeWicket()];
  wickets[0].g.position.set(0, 0, F.STUMP_Z);       // striker's end
  wickets[1].g.position.set(0, 0, -F.STUMP_Z);      // bowler's end
  const sticks = makeSticks(wickets, playRoot, GU.uNoise);
  playRoot.add(wickets[0].g, wickets[1].g);

  // red ball or white: the one is seen against white screens and played with wooden stumps, the other against black ones
  function setFormat(whites) { sightMat.color.set(whites ? '#f3f1ea' : '#0f1317'); sticks.whites(whites); }
  setFormat(false);

  // the soft shade under a man or the ball. Each is only a place on the ground, with a strength; one draw does them all
  const NB = 72, blobs = [], blobA = new THREE.InstancedBufferAttribute(new Float32Array(NB), 1).setUsage(THREE.DynamicDrawUsage), blobG = new THREE.PlaneGeometry(1, 1); blobG.setAttribute('aOp', blobA);
  const blobM = new THREE.MeshBasicNodeMaterial({ color: '#000000', transparent: true, depthWrite: false, side: THREE.DoubleSide }), blobP = uniformTexture(blobTexture()); blobM.opacityNode = blobP.sample(uv()).a.mul(varying(attribute('aOp', 'float'), 'vBlob')); blobM.name = 'blobs';
  const blobI = new THREE.InstancedMesh(blobG, blobM, NB); blobI.frustumCulled = false; blobI.renderOrder = 3; blobI.instanceMatrix.setUsage(THREE.DynamicDrawUsage); scene.add(blobI);
  function makeBlob(rx, rz, opacity) {
    const m = new THREE.Object3D(); m.material = { opacity: opacity || 0.5, userData: {} }; m.userData.op = opacity || 0.5;
    m.rotation.x = -Math.PI / 2; m.scale.set(rx * 2, rz * 2, 1); m.position.y = 0.012; blobs.push(m); return m;
  }
  const lamplit = [], fanM = new THREE.Matrix4(), fanP = new THREE.Vector3(), fanQ = new THREE.Quaternion(), fanE = new THREE.Euler(), fanS = new THREE.Vector3();
  function placeBlobs() {
    let n = 0; for (let i = blobs.length - 1; i >= 0; i--) { const b = blobs[i]; if (!b.parent) { blobs.splice(i, 1); continue; } if (!b.visible || !b.parent.visible || n >= NB) continue; b.updateWorldMatrix(true, false); blobI.setMatrixAt(n, b.matrixWorld); blobA.array[n++] = b.material.opacity; if (night && b.scale.x > 0.6) lamplit.push(b); }
    // under the lamps everybody has a faint shadow from each tower, fanned out from his feet
    for (const b of lamplit) for (const a of [0.62, 2.35, 3.95]) { if (n >= NB) break; const e = b.matrixWorld.elements; fanM.compose(fanP.set(e[12] + Math.cos(a) * 0.95, 0.018, e[14] + Math.sin(a) * 0.95), fanQ.setFromEuler(fanE.set(-Math.PI / 2, 0, -a)), fanS.set(2.3, 0.50, 1)); blobI.setMatrixAt(n, fanM); blobA.array[n++] = 0.30; }
    lamplit.length = 0;
    blobI.count = n; blobI.visible = n > 0; blobI.instanceMatrix.needsUpdate = blobA.needsUpdate = true;
  }

  function resize() {
    const w = canvas.clientWidth || 1, h = canvas.clientHeight || 1;
    renderer.setPixelRatio(maxDpr * scale);
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  function freshPitch() { wear.clear(); wornKey = ''; }           // a new match
  function setPitch(kind) { const t = pitchTexture(kind); pitchMat.map = t.map; pitchMat.bumpMap = t.bump; pitchMat.needsUpdate = true; freshPitch(); }

  // the stands, and the people in them
  let bowl = null, bowlKey = '';
  const crowd = Crowd.create(stadium, A, B, [
    Object.assign({ detail: true }, Stadium.LO), Object.assign({ detail: false }, Stadium.HI),
  ]);
  // Something that arrives late gets its shaders ready while the game goes on, and is only then shown
  function compiled(group) { const at = renderer.getRenderTarget(); renderer.setRenderTarget(post ? post.target : null); let p = null; try { p = renderer.compileAsync(group, camera, scene); } catch (e) { p = Promise.resolve(); } renderer.setRenderTarget(at); return p.catch(() => {}); }
  function soon(group) { const p = compiled(group); group.visible = false; group.userData.due = true; p.then(() => { group.visible = true; group.userData.due = false; }); }
  const props = Props.create(scene, renderer, soon); props.bench((l) => crowd.setBench(l)); props.onWet = (w) => { pitch.visible = !w; };
  // The stands of a ground come in a file of their own (stands.js). Until it is here the plain ones of stadium.js stand in for them; when it has come its
  // shaders are made ready while the game goes on, and it takes their place at a quiet moment: `quiet` says when (main.js)
  let late = null, quiet = null;
  const bowlOf = (key) => Stadium.build(key, A, B, T, steelwork), scrap = (b) => { stadium.remove(b.group); b.group.traverse((o) => { if (o.geometry && o.geometry !== T.leafGeo) o.geometry.dispose(); const t = o.material && o.material.map; if (t && t.userData.own) t.dispose(); }); };
  function buildBowl(key) {
    if (bowlKey === key) return; bowlKey = key; if (late) { scrap(late); late = null; }
    place(bowlOf(key)); if (bowl.made) return;
    Stands.want(key).then((ok) => { if (!ok || bowlKey !== key || bowl.made) return; const b = bowlOf(key); compiled(b.group).then(() => { if (bowlKey === key && !bowl.made && !late) late = b; else scrap(b); }); });
  }
  function place(b) {
    if (bowl) scrap(bowl); bowl = b; stadium.add(b.group); Far.show(b.group.userData.skyline); towers.visible = b.layout.gaps.length > 0;                  // a full bowl carries its lights on the roof
    burn(); crowd.setPlan(Stadium.seatFree(b.layout, A, B, SCREENS, b.made), b.made ? Stands.seats(bowlKey) : null, b.made ? Stands.members(bowlKey) : null);      // (stands that bring their own light know what falls on every seat)
    const g = b.layout.gaps; LU.uGap.value.set(g[0] ? g[0][0] : 0, g[0] ? g[0][1] : 0, g[1] ? g[1][0] : 0, g[1] ? g[1][1] : 0);
  }
  // before the first picture: the stands of the ground it will show, for which we wait a little if they are still on their way
  async function stands(key, ms) { if (Stands.exists(key)) await Promise.race([Stands.want(key), new Promise((r) => setTimeout(r, ms))]); buildBowl(key); dressBowl(); crowdLit(); }

  // weather and light: 'sunny' | 'overcast' | 'hazy' | 'golden', and whether it is under the floodlights
  const lc = (r, g, b) => new THREE.Color(r, g, b);
  const LOOK = {
    sunny:    { top: lc(0.050, 0.17, 0.50), mid: lc(0.19, 0.42, 0.82), hor: lc(0.66, 0.80, 0.95), disc: lc(1.0, 0.92, 0.75), cloud: [0.555, 1.05, 0.95], sun: ['#fff0d6', 4.7], hemi: ['#a9c8ff', '#6f7048', 0.46], haze: [0.60, 0.72, 0.87, 0.0007], haze2: [1.0, 0.92, 0.76, 0.30], dir: [-0.62, 0.60, 0.36], shade: 1, env: 0.9, exp: 1.26, far: [1.35, 1.32, 1.25], air: 1 },
    overcast: { top: lc(0.27, 0.32, 0.38), mid: lc(0.42, 0.47, 0.53), hor: lc(0.62, 0.66, 0.70), disc: lc(0, 0, 0), cloud: [0.36, 0.66, 0.96], sun: ['#e9eef4', 1.15], hemi: ['#c3ccd6', '#56603c', 0.75], haze: [0.56, 0.60, 0.64, 0.0013], haze2: [0.6, 0.62, 0.64, 0.0], dir: [-0.4, 0.85, 0.3], shade: 0, env: 1.15, exp: 1.38, far: [0.52, 0.56, 0.60], air: 1.5 },
    hazy:     { top: lc(0.20, 0.32, 0.50), mid: lc(0.45, 0.56, 0.68), hor: lc(0.86, 0.82, 0.70), disc: lc(1.0, 0.86, 0.6), cloud: [0.63, 1.0, 0.5], sun: ['#ffe3b4', 4.0], hemi: ['#d9d4c4', '#77693f', 0.5], haze: [0.82, 0.76, 0.63, 0.0027], haze2: [1.1, 0.93, 0.66, 0.6], dir: [-0.55, 0.62, 0.36], shade: 1, env: 1.0, exp: 0.95, far: [1.30, 1.18, 0.98], air: 2.6 },
    showers:  { top: lc(0.17, 0.21, 0.27), mid: lc(0.29, 0.34, 0.40), hor: lc(0.47, 0.52, 0.58), disc: lc(0, 0, 0), cloud: [0.30, 0.55, 0.98], sun: ['#dfe8f2', 0.95], hemi: ['#b4c2d2', '#4c5638', 0.78], haze: [0.36, 0.41, 0.47, 0.0017], haze2: [0.5, 0.54, 0.58, 0.0], dir: [-0.4, 0.85, 0.3], shade: 0, env: 1.0, exp: 1.30, far: [0.40, 0.44, 0.49], air: 2.0, lamps: 0.75, wet: 0.72, rain: 0.34 },
    rain:     { top: lc(0.105, 0.13, 0.17), mid: lc(0.18, 0.21, 0.26), hor: lc(0.31, 0.35, 0.40), disc: lc(0, 0, 0), cloud: [0.22, 0.42, 1.0], sun: ['#d6e2f0', 0.7], hemi: ['#a6b7cb', '#3f482f', 0.74], haze: [0.22, 0.26, 0.31, 0.0030], haze2: [0.4, 0.44, 0.48, 0.0], dir: [-0.4, 0.85, 0.3], shade: 0, env: 0.85, exp: 1.28, far: [0.28, 0.32, 0.37], air: 3.2, lamps: 1, wet: 1, rain: 1 },
    golden:   { low: [1.15, 0.36, 0.035, 1.0], top: lc(0.035, 0.10, 0.30), mid: lc(0.15, 0.25, 0.42), hor: lc(0.52, 0.41, 0.33), disc: lc(1.3, 0.80, 0.42), cloud: [0.53, 1.0, 0.95], sun: ['#ffd39a', 5.8], hemi: ['#a9bce6', '#6f7040', 0.62], haze: [0.50, 0.42, 0.38, 0.0008], haze2: [1.5, 0.74, 0.26, 0.60], dir: [-0.78, 0.43, 0.38], shade: 1, roof: 19, lamps: 0.42, env: 0.9, exp: 1.10, far: [1.45, 0.92, 0.55], air: 1.5 },
    night:    { top: lc(0.002, 0.004, 0.011), mid: lc(0.006, 0.011, 0.026), hor: lc(0.030, 0.042, 0.070), disc: lc(0, 0, 0), cloud: [0.60, 0.035, 0.6], sun: ['#f1f5ff', 3.5], hemi: ['#b4c4e6', '#666c50', 0.62], haze: [0.030, 0.042, 0.068, 0.0022], haze2: [0, 0, 0, 0], dir: [-0.50, 0.74, 0.45], shade: 2, env: 0.55, exp: 1.12 },
  };
  // the grade of each: [colour of the shadows, snap], [colour of the lights, strength of colour]
  const TINT = { sunny: [[0.95, 0.995, 1.05, 0.22], [1.03, 1.0, 0.955, 1.05]], golden: [[0.92, 0.97, 1.10, 0.26], [1.07, 1.0, 0.88, 1.06]], hazy: [[1.0, 0.99, 0.98, 0.16], [1.04, 1.0, 0.93, 0.95]], overcast: [[0.93, 0.99, 1.06, 0.20], [0.99, 1.0, 1.01, 0.92]],
                 showers: [[0.93, 0.99, 1.07, 0.26], [0.99, 1.0, 1.01, 1.02]], rain: [[0.86, 0.98, 1.13, 0.28], [0.97, 1.0, 1.04, 0.90]], night: [[0.90, 0.97, 1.13, 0.24], [1.02, 1.0, 0.975, 1.06]] };
  // light in the air: [the floodlights' beams, the sun over the roof]
  const AIR = { sunny: [0, 0.0009], golden: [0.080, 0.0027], hazy: [0, 0.0022], overcast: [0, 0], showers: [0.0028, 0], rain: [0.0074, 0], night: [0.0170, 0] };
  const sheets = createWeather(renderer, scene), lampAir = Array.from({ length: 8 }, () => new THREE.Vector4()), white = lc(0.86, 0.93, 1.0), sunAir = lc(1, 1, 1), litDrop = lc(0, 0, 0), lampDrop = lc(0, 0, 0); let waking = 9, mood = 'sunny';
  let quality = 'high', night = false, look = LOOK.sunny, wetKey = '';
  function setConditions(weather, isNight) {
    const key = weather + '|' + !!isNight; if (key === wetKey) return; wetKey = key;
    night = !!isNight; const wasRain = sheets.fall > 0.6, falling = weather === 'rain' || weather === 'showers', D = LOOK[weather] || LOOK.sunny; mood = falling && !night ? weather : night ? 'night' : weather;
    const K = look = night ? LOOK.night : D, lamps = night ? 1 : K.lamps || 0; sheets.set(D.wet || 0, D.rain || 0, !(weather === 'rain' || wasRain)); grade(...(falling && night ? TINT.rain.map((a, i) => a.map((x, j) => (x + TINT.night[i][j]) / 2)) : TINT[mood] || TINT.sunny));
    lightDir.set(...K.dir).normalize(); LU.uSunW.value.set(lightDir.x, lightDir.y, lightDir.z, K.shade); outside.value = night ? 0.05 : 1;
    for (const s of [sky.u, envSky.u]) { s.uTop.value.copy(K.top); s.uMid.value.copy(K.mid); s.uHor.value.copy(K.hor); s.uSunC.value.copy(K.disc); s.uLow.value.set(...(K.low || [0, 0, 0, 0])); s.uCloud.value.set(night && (weather === 'overcast' || falling) ? 0.32 : K.cloud[0], K.cloud[1], K.cloud[2], 0); s.uStars.value = night && weather !== 'overcast' && !falling ? 1 : 0; }
    envSky.u.uSunC.value.multiplyScalar(0.12); uSheen.value = night ? 0.22 : 0.5;
    sun.color.set(K.sun[0]); sun.intensity = K.sun[1]; hemi.color.set(K.hemi[0]); hemi.groundColor.set(K.hemi[1]); hemi.intensity = K.hemi[2];
    sun.position.copy(lightDir).multiplyScalar(160).add(sun.target.position); sun.shadow.radius = K.shade === 0 ? 7 : 2;
    fill.intensity = night ? 2.1 : K === LOOK.golden ? 0.75 : 0.5; fill2.intensity = night ? 1.3 : 0; fill2.position.set(lightDir.z * 100, 62, -lightDir.x * 100); fill.color.set(night ? '#e6eeff' : '#c9dcff'); fill.position.set(-lightDir.x * 100, night ? 80 : 40, -lightDir.z * 100);
    LU.uHaze.value.set(...K.haze); if (night && falling) { LU.uHaze.value.w *= weather === 'rain' ? 1.35 : 1.15; LU.uHaze.value.x *= 1.7; LU.uHaze.value.y *= 1.7; LU.uHaze.value.z *= 1.7; } LU.uHaze2.value.set(...K.haze2); LU.uRoof.value.z = K.roof || Stadium.ROOF.yIn;
    GU.uSunC.value.copy(sun.color).multiplyScalar(sun.intensity / Math.PI); GU.uSkyC.value.copy(K.mid).multiplyScalar(0.55).addScalar(0.05 * K.env);
    envLamps.visible = lamps > 0.5; envStand.material.color.setScalar(night ? 0.11 : K.shade ? 0.46 : 0.52); envGround.material.color.setRGB(0.10, 0.118, 0.055).multiplyScalar(night ? 0.8 : K.shade ? 1.05 : 0.7);
    relightEnv(); renderer.toneMappingExposure = K.exp; envK = K.env;
    lampsOn = lamps; glow.visible = lamps > 0; burn();
    boardMat.color.setScalar(night ? 0.95 : 1.2); ribbonMat.color.setScalar(night ? 1.0 : 1.1); sbMat.color.setScalar(night ? 1.1 : 1.35);
    dressBowl();
    Far.light({ sun: K.shade === 1 ? GU.uSunC.value : lc(0, 0, 0), sky: night ? lc(0.010, 0.013, 0.022) : K.mid.clone().lerp(K.hor, 0.5).multiplyScalar(K.env * (K.shade ? 0.95 : 1.5)), day: night ? lc(0.010, 0.013, 0.022) : lc(...K.far), lamps: night ? 1.5 : 0, air: K.air || 1 });
    crowdLit();
    setAmbient(night ? 0.25 : weather === 'overcast' ? 0.5 : 0.6);
  }
  // The floodlights coming on: bank after bank, each stuttering before it holds and then warming up to white. k: 0 .. 1 of all their light
  let lampsOn = 0, gloom = 1; const steady = (i) => { const t = waking - i * 0.42; return t <= 0 ? 0 : t > 2.4 ? 1 : (t < 0.5 ? (Math.sin(t * 61) > 0.2 ? 0.5 : 0.06) : 0.45 + 0.55 * Math.min(1, (t - 0.5) / 1.9)); };
  function burn() {
    let all = 0; for (let i = 0; i < 4; i++) all += steady(i) / 4; const k = lampsOn * all; gloom = night ? 0.42 + 0.58 * all : 1;
    headMat.color.setScalar(0.75 + 8.6 * k); T.lampMat.color.setScalar(0.7 + 12.3 * k); glowM.color.setRGB(0.875 * k, 0.94 * k, k); if (night) sun.intensity = LOOK.night.sun[1] * (0.30 + 0.70 * all);
    const tall = towers.visible, g = LU.uRoof.value; for (let i = 0; i < 8; i++) { const v = lampAir[i], on = lampsOn * steady(i % 4); if (tall) { if (i < 4) { v.set(glowAt[i * 4] * stadium.scale.x, glowAt[i * 4 + 1], glowAt[i * 4 + 2] * stadium.scale.z, on); } else v.w = 0; } else { const a = (i + 0.5) / 8 * Math.PI * 2; v.set(g.x * 0.985 * Math.cos(a), g.z - 1.5, g.y * 0.985 * Math.sin(a), on * 0.40); } }
  }
  function wake() { waking = 0; }
  let envK = 1;
  // the light on the stands and on the people in them
  function crowdLit() {
    if (!bowl) return; const K = look, made = bowl.made, lamps = lc(1.0, 0.97, 0.92).multiplyScalar(0.62), none = lc(0, 0, 0), sky = lc(K.hemi[2] * 0.55, K.hemi[2] * 0.62, K.hemi[2] * 0.74).addScalar(night ? 0.012 : 0.05);
    crowd.setLight(made && night ? { sun: none, sky: lc(0.012, 0.014, 0.02), lamps: lamps.clone().multiplyScalar(1.45) } : { sun: GU.uSunC.value, sky });
    if (made) Stands.light({ sun: K.shade === 1 ? GU.uSunC.value : none, which: K === LOOK.golden ? 2 : K === LOOK.hazy ? 1 : 0, sky: night ? lc(0.010, 0.013, 0.022) : K.mid.clone().lerp(K.hor, 0.5).multiplyScalar(1.05 * K.env), lamps: night ? lamps : none, glow: night ? [1.25, 5, 13, 0.12] : [0.10, 0.12, 0.7, 1], air: K.hor, turf: night ? lc(0.06, 0.09, 0.03) : lc(0.09, 0.14, 0.04) });
  }
  function dressBowl() { if (!bowl) return; const u = bowl.group.userData; if (u.skyline.material.color) u.skyline.material.color.setScalar(night ? 0.035 : look === LOOK.golden ? 0.7 : 0.92); u.glass.emissiveIntensity = night ? 1.0 : 0.22; for (const m of u.signs) m.color.setScalar(night ? 1.6 : 1.05); u.lite.emissiveIntensity = night ? 0.03 : 0.16; }

  // camera flashes going off in the stands when the crowd is on its feet
  const NF = 60, fr = rnd(77), flAt = new THREE.InstancedBufferAttribute(new Float32Array(NF * 4), 4).setUsage(THREE.DynamicDrawUsage), flPos = flAt.array;
  const flM = new THREE.SpriteNodeMaterial({ map: glowTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, color: new THREE.Color(3, 3, 3.2) }); flM.positionNode = instancedDynamicBufferAttribute(flAt, 'vec4').xyz; flM.scaleNode = float(1.7); flM.name = 'camera flashes';
  const flashes = new THREE.Sprite(flM); flashes.count = NF; flashes.frustumCulled = false; flashes.visible = false; stadium.add(flashes);
  function tick(dt) {
    if (waking < 5) { waking += dt; burn(); }
    litDrop.copy(look.hor).multiplyScalar(night ? 2.2 : 0.95); lampDrop.copy(white).multiplyScalar((night ? 0.85 : 0.40) * lampsOn); sheets.tick(dt, litDrop, lampDrop);
    clock += dt; sky.u.uTime.value = clock; Stands.tick(clock); Far.tick(clock); if (late && (!quiet || quiet())) { const b = late; late = null; place(b); dressBowl(); crowdLit(); }
    if (shoutT > 0) { shoutT -= dt; if (shoutT <= 0) { shout = null; drawBoard(); } }
    // screens: the adverts drift round; an event flashes on and off
    bt.offset.x = rt2.offset.x = (clock * 0.004) % 1;
    if (flashT > 0) { flashT -= dt; flashTex.offset.x = (clock * 0.05) % 1; const on = Math.sin(clock * 16) > -0.35 && flashT > 0; boardMat.map = on ? flashTex : bt; ribbonMat.map = on ? flashTex : rt2; }
    // flashes: a few new ones every frame, more the louder it is
    const lvl = crowd.mood || 0, n = Math.min(NF, Math.round(Math.max(0, lvl - 0.1) * 26 + (night ? 1.2 : 0.2) * (fr() < 0.3 ? 1 : 0)));
    for (let i = 0; i < n; i++) {
      const a = fr() * Math.PI * 2, hi = fr() < 0.45, u = fr(), r = hi ? 26 + u * 16 : 7.5 + u * 16, y = hi ? 16.6 + u * 13.5 : 2.2 + u * 9.6;
      flPos[i * 4] = (A + r) * Math.cos(a); flPos[i * 4 + 1] = y + 1.1; flPos[i * 4 + 2] = (B + r) * Math.sin(a);
    }
    flashes.visible = n > 0; flashes.count = Math.max(1, n); flAt.needsUpdate = true;
  }
  const MOW = { standard: 'stripes', bowl: 'rings', harbour: 'diamonds', mound: 'checks', fort: 'stripes', national: 'diamonds', mountain: 'checks' };
  const MOWN = { stripes: 0, checks: 1, diamonds: 2, rings: 3 };
  let groundKey = '';
  function setGround(g) {
    if (g.key === groundKey) return; groundKey = g.key;
    const m = MOW[g.key] || 'stripes', i = Math.max(0, GROUNDS.indexOf(g));
    GU.uMow.value.set(MOWN[m], m === 'stripes' ? 5.6 : 6.6, 0, 0); GU.uGround.value.set(g.a, g.b, 0, 0);
    GU.uLogo.value.dispose(); GU.uLogo.value = logoTexture(SPONSORS[(i * 3) % SPONSORS.length]);
    stadium.scale.set(g.a / A, 1, g.b / B);
    LU.uRoof.value.set((A + Stadium.ROOF.in) * g.a / A, (B + Stadium.ROOF.in) * g.b / B, look.roof || Stadium.ROOF.yIn, 10);
    buildBowl(g.key); dressBowl(); crowdLit(); props.layout(g);
  }
  if (document.fonts && document.fonts.addEventListener) document.fonts.addEventListener('loadingdone', () => { const w = SPONSORS[((GROUNDS ? Math.max(0, GROUNDS.findIndex((g) => g.key === groundKey)) : 0) * 3) % SPONSORS.length]; GU.uLogo.value.dispose(); GU.uLogo.value = logoTexture(w); });

  // ---- drawing. Quality: 'high' everything; 'mid' film, glare and shadows; 'low' straight to the screen.
  // If frames take too long the picture is drawn a little smaller, and in the end more simply.
  let post = null, slow = 0, last = 0, seen = 0, auto = true;
  function setQuality(q, fixed) {
    quality = q; props.setLow(q === 'low'); auto = !fixed; scale = 1; slow = 0; seen = 0;
    maxDpr = Math.min(window.devicePixelRatio || 1, q === 'high' ? 2 : q === 'mid' ? 1.5 : 1.25);
    setShadows(q !== 'low', q === 'high' ? 2048 : 1024);
    if (q !== 'low' && !post) post = L.createPost(renderer);
    if (q === 'low' && post) { post.dispose(); post = null; }
    setSurfaceDetail(q !== 'low'); sheets.setQuality(q);
    if (envRT) useEnv();
    resize();
  }
  function govern() {
    const now = performance.now(), ms = now - last; last = now;
    if (!auto || ms > 1200 || ms < 2) return;                        // (a longer gap is a hidden tab, not a slow frame)
    seen++; if (seen < (slow > 90 ? 20 : 60)) { slow += (ms - slow) * 0.12; return; }                                 // let the first seconds of loading pass
    slow += (ms - slow) * 0.03;
    if ((seen % 60 === 0 && slow > 24) || (seen % 12 === 0 && slow > 60)) { if (scale > 0.62 && (slow < 60 || quality === 'low')) { scale *= 0.86; resize(); } else if (quality === 'high') { setQuality('mid'); } else if (quality === 'mid') setQuality('low'); slow = 16; seen = 60; }
  }
  // o.focus: distance to what the shot is about; o.blur: how shallow the focus is (0 none)
  const size2 = new THREE.Vector2();
  function draw(cam, o) {
    o = o || {}; govern();
    sky.mesh.position.copy(cam.position);
    turf.visible = quality === 'high' && cam.position.y < 3.4 && cam.fov < 60;
    if (turf.visible) { cam.getWorldDirection(mp); const k = Math.min(3.2, cam.position.y * 1.6); turf.userData.uAt.value.set(cam.position.x + mp.x * k, 0, cam.position.z + mp.z * k); }
    placeBlobs(); sticks.place(); renderer.updateFrame(); renderer.info.reset();
    if (!post) { renderer.setRenderTarget(null); renderer.setOutputRenderTarget(o.into || null); renderer.render(scene, cam); return; }
    // the mirror: what stands round a wet ground, from beneath it. Nothing lying flat, no crowd, nothing small
    const hide = [ground, turf, pitch, blobI, crowd.group, props.group, props.sheet, flashes, glow].filter(Boolean); if (sheets.wet > 0.03 && o.speed) for (const m of o.speed.men) if (m.r < 0.5 || Math.hypot(m.o.getWorldPosition(mp).x - cam.position.x, mp.z - cam.position.z) > 24) hide.push(m.o); if (sheets.wet > 0.03) { sun.shadow.autoUpdate = false; renderer.getDrawingBufferSize(size2); sheets.reflect(cam, size2.x, size2.y, hide, post, props.wet); sun.shadow.autoUpdate = true; }
    const A = AIR[mood] || AIR.sunny, shine = A[0] * lampsOn * (night && sheets.fall > 0.05 ? 1.1 : 1); sunAir.copy(sun.color);
    post.render(scene, cam, { into: o.into, speed: o.speed && quality !== 'low' ? o.speed : null, air: shine > 0 || A[1] > 0 ? { lamps: shine, low: 0.03 + 0.10 * Math.max(0, sheets.fall - 0.4), sun: look.shade === 1 ? A[1] : 0, at: lampAir, lampC: white, sunC: sunAir } : null, ao: quality === 'high', dof: quality === 'high' && o.blur ? { at: o.focus || 10, range: o.range || 1.2, amount: o.blur } : null, exposure: look.exp * gloom, bloom: night ? 0.34 : lampsOn > 0.5 ? 0.26 : lampsOn ? 0.19 : 0.17, feed: true }); { const f = post.feed; if (f) SBU.uFeed.value = f; SBU.uLive.value = f && !shout ? 1 : 0; SBU.uGain.value = night ? 0.9 : 1.15; }
  }

  // Everything the picture could need, made ready behind the loading screen: every shader of the ground, the players and the crowd is put
  // together and handed to the graphics chip now (compileAsync), whether or not it is on show yet, and then one frame is drawn. After
  // that nothing new has to be built in the middle of a ball. more(group) may add things of its own.
  async function prepare(more, step) {
    const extra = new THREE.Group(), was = []; crowd.warm(extra); if (more) more(extra); scene.add(extra); scene.updateMatrixWorld(true); placeBlobs(); sticks.place();
    scene.traverse((o) => { was.push([o, o.visible || !!o.userData.due, o.frustumCulled]); o.visible = true; o.frustumCulled = false; }); renderer.setRenderTarget(post ? post.target : null);
    try { await renderer.compileAsync(scene, camera, null, step ? (e) => step(e.loaded / Math.max(1, e.total)) : null); } catch (e) { console.warn('Shaders not made ready beforehand:', e.message); }
    for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; } scene.remove(extra); renderer.setRenderTarget(null);
  }

  scene.traverse((o) => { if (o.isMesh && o.material && (o.material.isMeshStandardMaterial || o.material.isMeshStandardNodeMaterial) && !o.receiveShadow) { for (let q = o; q; q = q.parent) if (q === stadium) return; o.receiveShadow = true; } });      // (nothing casts a shadow as far out as the stands)
  setConditions('sunny', false); props.layout(GROUNDS[0]);
  return { wake, get wet() { return sheets.wet; }, get rain() { return sheets.fall; }, sheets, renderer, scene, camera, prepare, get lens() { return post; }, playRoot, wickets, sunDir, lightDir, makeBlob, focusShadow, shadowAt, setShadows, setQuality, draw, addMark, wear, freshPitch, showPatches, tick, boardsFlash, flames, tickFlames, sponsors: SPONSORS, setScoreboard, setPitch, setConditions, setFormat, setGround, stands, expect: (key) => { Stands.want(key); }, resize, crowd, props,
           get quality() { return quality; }, get night() { return night; }, get bowl() { return bowl; }, set quiet(f) { quiet = f; }, breakWicket, resetWicket, updateWicket };
}

export const World = { create, A, B, SCREEN_D };
