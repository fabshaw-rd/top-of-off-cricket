// The stands and the pavilion, modelled and lit in Blender (tools/ground), one file to a ground. Every corner brings its own light with it: how
// much sky it sees, what the sunlit grass and walls throw back at it, whether the sun reaches it, and what the lamps do to it at night. Here
// that is only added up, for the weather of the day; the edge of the roof's shadow comes from the lens (gfx.js), as for everything else.
// A ground without a file, or whose file has not come yet, gets the plainer stands of stadium.js.
import * as THREE from 'three';
import { Discard, Fn, If, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, dot, float, floor, fract, max, mix, modelWorldMatrix, normalize, pow, reflect, select, sin, smoothstep, step, uniform, uniformTexture, varying, vec2, vec3, vec4 } from 'three/tsl';
import { Lens, hazeAt, stadiumLight } from './gfx.js';
import { asset } from '../ui/loader.js';
import { thin } from './kit.js';

const colour = (r, g, b) => uniform(new THREE.Color(r, g, b));
const U = { sun: colour(1.5, 1.4, 1.2), sky: colour(0.3, 0.4, 0.55), lamps: colour(0, 0, 0), air: colour(0.6, 0.75, 0.9), turf: colour(0.08, 0.12, 0.03), which: uniform(1), glow: uniform(new THREE.Vector4(0.1, 0.5, 0.7, 0.3)), time: uniform(0), a: colour(0.1, 0.4, 0.2), at: colour(0.9, 0.9, 0.85), b: colour(0.8, 0.5, 0.1), bt: colour(0.1, 0.3, 0.1) };

// ---- the files: read when a ground is asked for, and kept. Two pictures are shared by all of them: every surface there is, and what of it shines at night
const files = {}, coming = {}, id = (key) => 'asset-ground-' + key; let pics = null, pictures = null;
const picture = (name) => asset.image(name).then((u) => new Promise((ok, no) => { if (!u) { no(new Error('no ' + name)); return; } const im = new Image(); im.onload = () => ok(im); im.onerror = no; im.src = u; }));
export const exists = (key) => asset.has(id(key));
export const ready = (key) => !!(files[key] && pics);
// true as soon as everything is here; false if there is none, or it will not come. The last two grounds are held on to; an older one is let go of, and read again from what the browser has kept
const held = [];
function hold(key) { const i = held.indexOf(key); if (i >= 0) held.splice(i, 1); held.push(key); while (held.length > 2) { const k = held.shift(); delete files[k]; delete coming[k]; asset.forget(id(k)); } }
export function want(key) {
  if (ready(key)) return Promise.resolve(true); if (!exists(key)) return Promise.resolve(false);
  if (!pictures) { pictures = Promise.all([picture('asset-tx-stand'), picture('asset-tx-stand_n')]).then((l) => { pics = l.map(texture); }); pictures.catch(() => { pictures = null; }); }
  return coming[key] || (coming[key] = Promise.all([asset.load(id(key)), pictures]).then(() => { if (!files[key]) files[key] = asset.container(id(key)); if (files[key]) hold(key); return ready(key); }).catch(() => false).then((ok) => { if (!ok) delete coming[key]; return ok; }));
}
const bytes = (f, k, T = Uint8Array) => { const a = f.array(k); return new T(a.buffer, a.byteOffset, a.byteLength); };

// ---- how it is drawn
let lots = null;
function texture(im, k) { const t = new THREE.Texture(thin(im)); t.flipY = false; t.colorSpace = k ? THREE.NoColorSpace : THREE.SRGBColorSpace; t.anisotropy = k ? 2 : 4; t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.wrapS = THREE.RepeatWrapping; t.wrapT = THREE.ClampToEdgeWrapping; t.needsUpdate = true; return t; }
// lot: 0 solid things, 1 the seats (cut out), 2 railings and fins, which one looks through, 3 what shines of itself or mirrors
function material(lot, M) {
  const day = uniformTexture(pics[0]), dark = uniformTexture(pics[1]), sq = (v) => v.mul(v), v4 = (k) => attribute(k, 'vec4');
  const at = varying(vec2(0), 'vStUv'), wpos = varying(vec3(0), 'vStP'), soft = varying(vec3(0), 'vStA'), hard = varying(vec3(0), 'vStS'), kind = varying(float(0), 'vStK'), nor = varying(vec3(0), 'vStN');
  const m = new THREE.NodeMaterial(); Object.assign(m, { side: lot === 0 || lot === 3 ? THREE.FrontSide : THREE.DoubleSide, fog: false, lights: false, name: ['stand', 'stand seats', 'stand rails', 'stand lights'][lot] });
  m.vertexNode = Fn(() => {
    const t = v4('aTint').toVar(), l = v4('aLight').toVar(), n4 = v4('normal').toVar(), n = n4.xyz, code = floor(t.w.mul(255).add(0.5)).toVar(), wp = modelWorldMatrix.mul(vec4(attribute('position', 'vec4').xyz, 1)).xyz.toVar(), paint = sq(t.xyz).toVar(), clear = float(0).toVar();
    if (lot === 0) If(code.greaterThan(3.5), () => {
      // the clear sheets of the roof let some of the day through; the flags are in the colours of the two sides, and wave
      clear.assign(step(code, 4.5)); If(code.greaterThan(5.5), () => { const s = t.x.mul(t.x).toVar(); paint.assign(select(code.lessThan(6.5), U.a, select(code.lessThan(7.5), U.at, select(code.lessThan(8.5), U.b, U.bt)))); wp.addAssign(n.mul(sin(s.mul(6.5).sub(U.time.mul(4.2)).add(code.mul(0.7))).mul(s).mul(0.20))); });
    });
    const sunlit = fract(floor(n4.w.mul(127).add(0.5).div(U.which)).div(4)).mul(4 / 3), warm = l.w;
    kind.assign(code); at.assign(attribute('uv', 'vec2').mul(vec2(M.umax, 1))); wpos.assign(wp); nor.assign(n);
    soft.assign(paint.mul(U.sky.mul(l.x.mul(l.x).mul(M.top.sky)).add(U.sun.mul(l.y.mul(l.y).mul(M.top.bounce * 1.6))).add(U.lamps.mul(vec3(1, warm.mul(-0.42).add(1), warm.mul(-0.75).add(1))).mul(l.z.mul(l.z).mul(M.top.night))).add(U.sun.mul(0.16).add(U.sky.mul(0.25)).mul(clear))));
    hard.assign(paint.mul(U.sun).mul(sunlit).mul(max(dot(n, Lens.U.uSunW.xyz), 0)));
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp, 1));
  })();
  m.fragmentNode = Fn(() => {
    const n4 = lot ? dark.sample(at).toVar() : null; if (lot === 1) Discard(n4.r.lessThan(0.42));
    const l = soft.toVar(); If(hard.g.greaterThan(0.002), () => { l.addAssign(hard.mul(stadiumLight(wpos))); });
    const c = day.sample(at).rgb.mul(l).toVar();
    if (lot === 3) {
      // what shines of itself: rooms, small lamps, floodlights; and what glass mirrors
      const k = kind, room = step(k, 1.5), pane = max(room, step(4.5, k)); c.addAssign(sq(n4.rgb).mul(select(k.lessThan(1.5), U.glow.x, select(k.lessThan(2.5), U.glow.y, select(k.lessThan(3.5), U.glow.z, 0)))));
      const v = normalize(wpos.sub(cameraPosition)).toVar(), r = reflect(v, normalize(nor)), f = pow(max(float(1).add(dot(v, normalize(nor))), 0), 4).mul(0.7).add(0.05), glass = pane.mul(select(room.greaterThan(0.5), smoothstep(0.02, 0.16, max(n4.r, max(n4.g, n4.b))), 1));
      c.addAssign(mix(U.turf, U.air, smoothstep(-0.06, 0.10, r.y)).mul(f).mul(glass).mul(U.glow.w));
    }
    return vec4(hazeAt(c, wpos), lot === 2 ? n4.r : 1);
  })();
  if (lot === 2) { m.transparent = true; m.depthWrite = false; m.forceSinglePass = true; }
  return m;
}
// the whole of it, in as few pieces as let the part behind the camera be left out
export function build(key) {
  const f = files[key], M = f.meta, G = new THREE.Group(), [bx, by, bz] = M.bound, big = Math.max(bx, by, bz);
  if (!lots) lots = [0, 1, 2, 3].map((l) => material(l, M));
  const at = { position: new THREE.BufferAttribute(f.array('pos'), 4, true), normal: new THREE.BufferAttribute(bytes(f, 'nrm', Int8Array), 4, true), uv: new THREE.BufferAttribute(f.array('uv'), 2, true), aTint: new THREE.BufferAttribute(bytes(f, 'tint'), 4, true), aLight: new THREE.BufferAttribute(bytes(f, 'light'), 4, true) }, index = new THREE.BufferAttribute(f.array('index'), 1);
  for (const [lot, from, count, x, y, z, r] of M.parts) { const g = new THREE.BufferGeometry(); for (const k in at) g.setAttribute(k, at[k]); g.setIndex(index); g.setDrawRange(from, count); g.boundingSphere = new THREE.Sphere(new THREE.Vector3(x / bx, y / by, z / bz), r / big); const m = new THREE.Mesh(g, lots[lot]); m.name = lots[lot].name; m.matrixAutoUpdate = false; m.matrix.makeScale(bx, by, bz);      // (the places are kept as parts of the whole)
    m.renderOrder = lot === 2 ? 2 : 0; G.add(m); }
  return G;
}

// ---- the light of the day. o: { sun, sky, lamps: colours; which: 0 the usual sun, 1 a hazy day's, 2 the evening's; glow: [rooms, small lamps, floodlights, how much glass mirrors], air, turf: what it mirrors }
export function light(o) { U.sun.value.copy(o.sun); U.sky.value.copy(o.sky); U.lamps.value.copy(o.lamps); U.which.value = [1, 4, 16][o.which]; U.glow.value.set(...o.glow); U.air.value.copy(o.air); U.turf.value.copy(o.turf); }
export function tick(t) { U.time.value = t; }
export function flags(a, b, at, bt) { U.a.value.set(a); U.b.value.set(b); U.at.value.set(at); U.bt.value.set(bt); }
// ... and the light on a seat (by day, by night), and on the people who always sit in the pavilion
const pair = (b, j, T) => [(b[j * 4] / 255) ** 2 * T.sky / 0.55, (b[j * 4 + 1] / 255) ** 2 * T.night];
export function seats(key) { const f = files[key], b = bytes(f, 'seats'), n = f.meta.seats[1], T = f.meta.top; return (tier, r, th) => pair(b, (tier ? 21 + r : r) * n + Math.floor(((th / (Math.PI * 2)) % 1 + 1) % 1 * n), T); }
export function members(key) { const f = files[key], P = f.meta.people; if (!P.length) return null; const b = bytes(f, 'members'); return P.map((p, i) => [p[0], p[1], p[2], f.meta.face, ...pair(b, i, f.meta.top)]); }
