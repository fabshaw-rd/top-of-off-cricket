// The ball: lacquered leather in two halves, sewn together with six rows of stitches that stand up from it. A new one shines all over. As it
// gets older (wear) the lacquer goes and the leather is scuffed, dirtied and nicked: sooner on one side, while they go on polishing the other.
// Everything but the scuffs is worked out from where a point is on the ball, so it holds however close the camera comes.
import * as THREE from 'three';
import { Fn, abs, asin, atan, clamp, dFdx, dFdy, float, floor, fract, fwidth, materialClearcoat, materialRoughness, max, min, mix, normalView, normalize, positionGeometry, property, select, sin, smoothstep, uniform, uniformTexture, vec2, vec4 } from 'three/tsl';
import { Lens, ss, tilt } from './gfx.js';

const ROWS = [0.052, 0.122, 0.192], SEAM = 0.27, STITCHES = 78;                 // in radians away from the join: the rows on either side, and where the sewn band ends (20 mm across on a ball of 72)
const GLOSS = { rough: [0.18, 0.72], coat: [0.85, 0.05] };                       // new, and with no shine left
// What a ball picks up in its life, on a canvas. Red: how soon each bit of leather is scuffed (the bright bits first); green: nicks and
// scratches; blue: dirt and grass. One half of the ball is the whole picture seen from its middle, the other half the same one turned round
function scuffTexture() {
  const N = 512, cv = document.createElement('canvas'); cv.width = cv.height = N; const g = cv.getContext('2d'); let s = 77; const r = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  g.fillStyle = '#000'; g.fillRect(0, 0, N, N); g.globalCompositeOperation = 'lighter';
  const blob = (x, y, q, c, a) => { const k = g.createRadialGradient(x, y, 0, x, y, q); k.addColorStop(0, `rgba(${c},${a})`); k.addColorStop(0.6, `rgba(${c},${a * 0.55})`); k.addColorStop(1, `rgba(${c},0)`); g.fillStyle = k; g.fillRect(x - q, y - q, q * 2, q * 2); };
  for (let i = 0; i < 150; i++) blob(r() * N, r() * N, 18 + r() * 60, '255,0,0', 0.05 + r() * 0.13);
  for (let i = 0; i < 1500; i++) blob(r() * N, r() * N, 2 + r() * 7, '255,0,0', 0.06 + r() * 0.20);
  for (let i = 0; i < 46; i++) blob(r() * N, r() * N, 24 + r() * 70, '0,0,255', 0.06 + r() * 0.16);
  for (let i = 0; i < 260; i++) { const x = r() * N, y = r() * N, a = r() * 6.28, L = 4 + r() * r() * 46; g.strokeStyle = `rgba(0,255,0,${0.25 + r() * 0.6})`; g.lineWidth = 0.7 + r() * 1.5; g.lineCap = 'round'; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + Math.cos(a) * L * 0.5 + (r() - 0.5) * 6, y + Math.sin(a) * L * 0.5 + (r() - 0.5) * 6, x + Math.cos(a) * L, y + Math.sin(a) * L); g.stroke(); }
  for (let i = 0; i < 320; i++) blob(r() * N, r() * N, 1.2 + r() * 3.2, '0,255,0', 0.5 + r() * 0.5);
  const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.NoColorSpace; t.anisotropy = 8; return t;
}
export function makeBall(R) {
  // finer where the seam is, and swollen there by a fiftieth of its size
  const P = [], N = [], I = [], lats = [-1.5707, -1.25, -0.95, -0.68, -0.46, -0.32, -SEAM, -0.23, -0.12, 0, 0.12, 0.23, SEAM, 0.32, 0.46, 0.68, 0.95, 1.25, 1.5707], nu = 32;
  for (const la of lats) for (let i = 0; i <= nu; i++) { const a = i / nu * Math.PI * 2, c = Math.cos(la), n = [c * Math.cos(a), c * Math.sin(a), Math.sin(la)], r = R * (Math.abs(la) < SEAM - 0.02 ? 1.018 : 1); P.push(n[0] * r, n[1] * r, n[2] * r); N.push(...n); }
  for (let j = 0; j + 1 < lats.length; j++) for (let i = 0; i < nu; i++) { const k = j * (nu + 1) + i; I.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);

  const uC = uniform(new THREE.Color()), uThread = uniform(new THREE.Color()), uLift = uniform(new THREE.Color()), uDull = uniform(new THREE.Color()), uNick = uniform(new THREE.Color()), uWorn = uniform(0), uScuff = uniform(0), marks = uniformTexture(scuffTexture()), noise = uniformTexture(Lens.noiseTexture());
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0, roughness: GLOSS.rough[0], clearcoat: GLOSS.coat[0] }), pH = property('float', 'ballHigh'), pR = property('float', 'ballRough'), pC = property('float', 'ballCoat'); m.name = 'ball';
  m.colorNode = Fn(() => {
    const q = normalize(positionGeometry).toVar(), la = asin(clamp(q.z, -1, 1)).toVar(), lo = atan(q.y, q.x).toVar(), al = abs(la).toVar(), px = max(fwidth(la), 0.0004).toVar();
    const band = ss(SEAM, SEAM - 0.05, al).toVar(), side = select(la.greaterThan(0), 1, -1);
    // each row: short slanting stitches, end to end, pulled down into the leather at either end
    let st = float(0); for (const [i, r] of ROWS.entries()) { const f = fract(lo.mul(STITCHES / (Math.PI * 2)).add(la.mul(side).sub(r).mul(9)).add(i * 0.37)).sub(0.5).abs(), w = ss(0.030, 0.014, abs(al.sub(r))).mul(ss(0.47, 0.33, f)); st = max(st, w); }
    const far = smoothstep(0.012, 0.045, px).toVar(), stitch = mix(st, band.mul(0.62), far).toVar();                    // (too small to see one by one: the band as a whole)
    const join = ss(0.012, 0.003, al).mul(far.oneMinus()), quarter = ss(0.010, 0.003, abs(q.x)).mul(smoothstep(SEAM, SEAM + 0.06, al)).mul(far.oneMinus()).toVar();      // where the halves meet; and the seam across each half, sewn from inside
    const grain = noise.sample(q.xy.div(abs(q.z).add(1)).mul(2.6).add(side.mul(0.31))).toVar(), rough = smoothstep(-0.05, 0.05, la).oneMinus().toVar();
    const seen = marks.sample(q.xy.div(abs(q.z).add(1)).mul(select(la.greaterThan(0), 1, -1)).mul(0.49).add(0.5)).rgb.toVar(), S = uScuff.mul(mix(0.72, 1.12, rough)).toVar(), edge = S.mul(1.15).oneMinus();
    const scuff = smoothstep(edge.sub(0.10), edge.add(0.22), seen.r).mul(smoothstep(0, 0.12, S)).toVar(), nick = seen.g.mul(smoothstep(0.04, 0.7, S)).toVar(), near = far.mul(0.45).oneMinus().toVar();        // (from a distance it stays brighter, so that it can be followed)
    const c = uC.mul(grain.g.sub(0.5).mul(0.22).add(1)).toVar(); c.assign(mix(c, uDull.mul(grain.g.mul(0.5).add(0.75)), clamp(uWorn.mul(0.30).add(scuff.mul(0.55)).add(seen.b.mul(S).mul(0.45)), 0, 0.9).mul(near))); c.assign(mix(c, uNick, nick.mul(0.75).mul(near))); c.mulAssign(band.mul(0.10).oneMinus()); c.mulAssign(join.max(quarter.mul(0.8)).mul(0.6).oneMinus()); c.assign(mix(c, mix(uThread, uThread.mul(uDull).mul(1.15), S.mul(0.7)), clamp(stitch, 0, 1)));
    pH.assign(band.mul(0.0011).add(st.mul(0.0008).mul(far.oneMinus())).sub(quarter.mul(0.0004)).add(grain.b.mul(S).mul(0.00006)).sub(nick.mul(far.oneMinus()).mul(0.00012)).mul(R / 0.036));
    // the shine goes from the rough side first: halfway through its life the two are furthest apart, new or old they are alike
    const apart = rough.mul(2).sub(1).mul(uWorn.mul(uWorn.oneMinus())); pR.assign(mix(clamp(materialRoughness.add(apart.mul(0.55)).add(scuff.mul(0.10)), 0.05, 0.9), 0.82, stitch)); pC.assign(mix(clamp(materialClearcoat.sub(apart.mul(0.9)), 0, 1).mul(scuff.mul(0.6).oneMinus()), 0, stitch)); return vec4(c, 1);
  })();
  m.normalNode = tilt(normalView, vec2(dFdx(pH), dFdy(pH))); m.clearcoatNormalNode = m.normalNode; m.roughnessNode = pR; m.clearcoatNode = pC; m.clearcoatRoughnessNode = float(0.12); m.emissiveNode = uLift.mul(uScuff.mul(0.45).oneMinus());
  const mesh = new THREE.Mesh(g, m), group = new THREE.Group(); group.add(mesh); mesh.castShadow = true; mesh.receiveShadow = false;
  return { group, mesh, color: uC.value, material: m,
    wear({ shine, scuff }) { m.roughness = GLOSS.rough[1] + (GLOSS.rough[0] - GLOSS.rough[1]) * shine; m.clearcoat = GLOSS.coat[1] + (GLOSS.coat[0] - GLOSS.coat[1]) * shine; uWorn.value = 1 - shine; uScuff.value = scuff; },
    // red with white thread, or white with green
    red(on) { uC.value.set(on ? '#a51510' : '#f6f3ea'); uThread.value.set(on ? '#efe9d6' : '#2f4a3e'); uLift.value.set(on ? '#2a0503' : '#4a4944'); uDull.value.set(on ? '#4a1a12' : '#a59a80'); uNick.value.set(on ? '#b07a52' : '#5f594a'); } };
}
