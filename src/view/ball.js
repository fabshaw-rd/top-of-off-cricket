// The ball: lacquered leather in two halves, sewn together with six rows of stitches that stand up from it. One side is kept
// polished, the other has gone rough. All of it is worked out from where a point is on the ball, so it holds however close the camera comes.
import * as THREE from 'three';
import { Fn, abs, asin, atan, clamp, dFdx, dFdy, float, floor, fract, fwidth, max, min, mix, normalView, normalize, positionGeometry, property, select, sin, smoothstep, uniform, uniformTexture, vec2, vec4 } from 'three/tsl';
import { Lens, ss, tilt } from './gfx.js';

const ROWS = [0.052, 0.122, 0.192], SEAM = 0.27, STITCHES = 78;                 // in radians away from the join: the rows on either side, and where the sewn band ends (20 mm across on a ball of 72)
export function makeBall(R) {
  // finer where the seam is, and swollen there by a fiftieth of its size
  const P = [], N = [], I = [], lats = [-1.5707, -1.25, -0.95, -0.68, -0.46, -0.32, -SEAM, -0.23, -0.12, 0, 0.12, 0.23, SEAM, 0.32, 0.46, 0.68, 0.95, 1.25, 1.5707], nu = 32;
  for (const la of lats) for (let i = 0; i <= nu; i++) { const a = i / nu * Math.PI * 2, c = Math.cos(la), n = [c * Math.cos(a), c * Math.sin(a), Math.sin(la)], r = R * (Math.abs(la) < SEAM - 0.02 ? 1.018 : 1); P.push(n[0] * r, n[1] * r, n[2] * r); N.push(...n); }
  for (let j = 0; j + 1 < lats.length; j++) for (let i = 0; i < nu; i++) { const k = j * (nu + 1) + i; I.push(k, k + 1, k + nu + 1, k + 1, k + nu + 2, k + nu + 1); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3)); g.setIndex(I);

  const uC = uniform(new THREE.Color()), uThread = uniform(new THREE.Color()), uLift = uniform(new THREE.Color()), noise = uniformTexture(Lens.noiseTexture());
  const m = new THREE.MeshPhysicalNodeMaterial({ metalness: 0 }), pH = property('float', 'ballHigh'), pR = property('float', 'ballRough'), pC = property('float', 'ballCoat'); m.name = 'ball';
  m.colorNode = Fn(() => {
    const q = normalize(positionGeometry).toVar(), la = asin(clamp(q.z, -1, 1)).toVar(), lo = atan(q.y, q.x).toVar(), al = abs(la).toVar(), px = max(fwidth(la), 0.0004).toVar();
    const band = ss(SEAM, SEAM - 0.05, al).toVar(), side = select(la.greaterThan(0), 1, -1);
    // each row: short slanting stitches, end to end, pulled down into the leather at either end
    let st = float(0); for (const [i, r] of ROWS.entries()) { const f = fract(lo.mul(STITCHES / (Math.PI * 2)).add(la.mul(side).sub(r).mul(9)).add(i * 0.37)).sub(0.5).abs(), w = ss(0.030, 0.014, abs(al.sub(r))).mul(ss(0.47, 0.33, f)); st = max(st, w); }
    const far = smoothstep(0.012, 0.045, px).toVar(), stitch = mix(st, band.mul(0.62), far).toVar();                    // (too small to see one by one: the band as a whole)
    const join = ss(0.012, 0.003, al).mul(far.oneMinus()), quarter = ss(0.010, 0.003, abs(q.x)).mul(smoothstep(SEAM, SEAM + 0.06, al)).mul(far.oneMinus()).toVar();      // where the halves meet; and the seam across each half, sewn from inside
    const grain = noise.sample(q.xy.div(abs(q.z).add(1)).mul(2.6).add(side.mul(0.31))).toVar(), rough = smoothstep(-0.05, 0.05, la).oneMinus().toVar(), scuff = smoothstep(0.52, 0.72, grain.r).mul(rough).toVar();
    const c = uC.mul(grain.g.sub(0.5).mul(0.22).add(1)).toVar(); c.assign(mix(c, c.mul(0.62).add(0.035), scuff.mul(0.55))); c.mulAssign(band.mul(0.10).oneMinus()); c.mulAssign(join.max(quarter.mul(0.8)).mul(0.6).oneMinus()); c.assign(mix(c, uThread, clamp(stitch, 0, 1)));
    pH.assign(band.mul(0.0011).add(st.mul(0.0008).mul(far.oneMinus())).sub(quarter.mul(0.0004)).add(grain.b.mul(rough).mul(0.00005)).mul(R / 0.036));
    pR.assign(mix(mix(0.30, 0.56, rough), 0.82, stitch)); pC.assign(mix(mix(1.0, 0.30, rough), 0, stitch)); return vec4(c, 1);
  })();
  m.normalNode = tilt(normalView, vec2(dFdx(pH), dFdy(pH))); m.clearcoatNormalNode = m.normalNode; m.roughnessNode = pR; m.clearcoatNode = pC; m.clearcoatRoughnessNode = float(0.12); m.emissiveNode = uLift;
  const mesh = new THREE.Mesh(g, m), group = new THREE.Group(); group.add(mesh); mesh.castShadow = true; mesh.receiveShadow = false;
  return { group, mesh, color: uC.value,
    // red with white thread, or white with green
    red(on) { uC.value.set(on ? '#a51510' : '#f6f3ea'); uThread.value.set(on ? '#efe9d6' : '#2f4a3e'); uLift.value.set(on ? '#2a0503' : '#4a4944'); } };
}
