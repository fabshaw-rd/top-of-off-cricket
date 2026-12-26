// Rain and what it leaves: drops falling round the camera and bursting where they land, and wet ground that gives back what stands over it.
//   uWet (gfx.js)  x: how wet the ground is, y: how hard it rains, z: the clock, w: 1 when there is a mirror to look into
// The mirror is a second, smaller picture taken from under the ground, looking up at where the camera is: whatever is flat and wet looks up its own
// place in it. Only what shows is in it: the stands, the boards, the lamps, the sky, and the players when they are near. No crowd, no small things.
import * as THREE from 'three';
import { Fn, If, attribute, cameraPosition, cameraProjectionMatrix, cameraViewMatrix, cross, dot, exp, float, floor, fract, length, max, mix, mod, normalize, positionGeometry, pow, sin, smoothstep, uniform, uniformTexture, varyingProperty, vec2, vec3, vec4 } from 'three/tsl';
import { Lens, ss } from './gfx.js';

const U = Lens.U, hash = (p) => fract(sin(dot(p, vec2(127.1, 311.7))).mul(43758.5453));
const uMir = uniform(new THREE.Matrix4()), blank = new THREE.DataTexture(new Uint8Array([90, 100, 112, 255]), 1, 1), pic = uniformTexture(blank); blank.needsUpdate = true;

// drops falling on standing water: rings going out from a place in every cell, a new place each time. How the surface is tilted
export const rings = Fn(([p]) => {
  const out = vec2(0).toVar();
  for (const [k, s] of [[2.3, 0], [3.9, 7.7]]) {
    const q = p.mul(k).add(s).toVar(), c = floor(q).toVar(), a = U.uWet.z.mul(1.35).add(hash(c).mul(9)).toVar(), n = floor(a), u = fract(a).toVar();
    const at = vec2(hash(c.add(n.mul(3.1))), hash(c.add(n.mul(5.3)).add(17))).mul(0.5).add(0.25), d = fract(q).sub(at).toVar(), r = length(d).toVar(), w = r.sub(u.mul(0.42)).mul(34);
    out.addAssign(d.div(max(r, 1e-3)).mul(sin(w)).mul(exp(w.mul(w).mul(-0.10))).mul(u.oneMinus()).mul(ss(0.5, 0.36, r)));
  }
  return out.mul(U.uWet.y);
});
// What a wet place shows. wp: the point, n: how the water is tilted there, soft: 0 glass .. 1 broken up by the grass
export const mirrored = Fn(([wp, n, soft]) => {
  const v = normalize(wp.sub(cameraPosition)).toVar(), look = max(v.y.negate(), 0.01).toVar(), d = length(wp.sub(cameraPosition)).toVar(), c = vec3(0).toVar();
  If(U.uWet.w.greaterThan(0.5), () => {
    // a rough wet surface draws a light out into a streak towards whoever is looking
    const q = uMir.mul(vec4(wp.x, 0, wp.z, 1)).toVar(), b = q.xy.div(q.w).mul(vec2(0.5, -0.5)).add(0.5).toVar(), far = n.mul(vec2(0.028, 0.075)), lod = soft.mul(2.0).add(0.1), run = soft.mul(0.060).add(0.003);
    let w = 0; for (const [i, k] of [[-2, 0.6], [-1, 0.9], [0, 1], [1, 0.9], [2, 0.6], [3.4, 0.3]]) { c.addAssign(pic.sample(b.add(far).add(vec2(0, run.mul(i)))).level(lod).rgb.min(vec3(26)).mul(k)); w += k; }
    c.divAssign(w);
  }).Else(() => {
    // no mirror on this machine: the sky, the dark of the stands under it, and the light of the air
    const up = look.add(n.y.mul(0.12)); c.assign(mix(U.uHaze.rgb.mul(0.34), U.uHaze.rgb.mul(0.80), smoothstep(0.08, 0.60, up)));
  });
  const f = pow(look.oneMinus(), 3.4).mul(0.92).add(mix(0.09, 0.0, smoothstep(0.35, 0.9, soft)));              // (a little more than water really gives back from above: a wet ground seen from the stand has to look wet)
  return c.mul(f).mul(ss(260, 90, d));
});

export function createWeather(renderer, scene) {
  const G = new THREE.Group(); G.name = 'rain'; scene.add(G);
  const seeded = (n) => { const a = new Float32Array(n * 4); let s = 9; for (let i = 0; i < a.length; i++) { s = (s * 1664525 + 1013904223) >>> 0; a[i] = s / 4294967296; } return new THREE.InstancedBufferAttribute(a, 4); };
  const quad = (n) => { const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); g.setAttribute('aSeed', seeded(n)); g.instanceCount = n; return g; };
  const glass = (name) => { const m = new THREE.NodeMaterial(); Object.assign(m, { name, transparent: true, depthWrite: false, fog: false, lights: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendEquation: THREE.AddEquation, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor }); return m; };
  const uLit = uniform(new THREE.Color(0.5, 0.55, 0.62)), uLamp = uniform(new THREE.Color(0, 0, 0)), uFall = uniform(new THREE.Vector3(1.5, -9.2, 0.7)), N = 16000, S = 3200;

  // the drops. Near, middling and far ones share a mesh: each lives in a box of its own size that goes about with the camera
  const drops = glass('rain'), seed = attribute('aSeed', 'vec4'), corner = positionGeometry, vA = varyingProperty('float', 'vDropA'), vC = varyingProperty('vec3', 'vDropC'), vQ = varyingProperty('vec2', 'vDropQ');
  drops.vertexNode = Fn(() => {
    const near = seed.w, box = mix(11, 58, near).toVar(), size = vec3(box, box.mul(0.62), box).toVar(), lens = cameraProjectionMatrix.element(1).y.div(3).max(0.4).toVar(), ahead = vec3(cameraViewMatrix.element(0).z, cameraViewMatrix.element(1).z, cameraViewMatrix.element(2).z).negate(), mid = cameraPosition.add(ahead.mul(box.mul(0.40))).toVar(), p = mod(seed.xyz.mul(size).add(uFall.mul(U.uWet.z.mul(seed.w.mul(0.25).add(0.88)))).sub(mid), size).sub(size.mul(0.5)).add(mid).toVar();
    const to = p.sub(cameraPosition).toVar(), d = max(length(to), 0.2).toVar(), dir = normalize(uFall).toVar(), side = normalize(cross(dir, to)).toVar(), wide = max(d.mul(0.00058).div(lens), 0.0010), len = mix(0.20, 0.55, near);
    const wp = p.add(side.mul(corner.x).mul(wide)).sub(dir.mul(corner.y).mul(len)).toVar();
    // (against a lamp a drop is all light: it bends round it)
    vC.assign(uLit.add(uLamp.mul(smoothstep(-6, 26, to.y).mul(0.9).add(0.35)))); vA.assign(smoothstep(lens.mul(1.5), lens.mul(5), d).mul(smoothstep(0, 0.1, p.y)).mul(smoothstep(box.mul(0.36), box.mul(0.5), length(p.sub(mid).xz)).oneMinus()).mul(U.uWet.y.mul(0.6).add(0.4))); vQ.assign(corner.xy);
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(wp, 1));
  })();
  drops.fragmentNode = Fn(() => { const x = vQ.x.clamp(-1, 1), a = vA.clamp(0, 1).mul(x.mul(x).oneMinus().mul(0.8).add(0.2)).mul(smoothstep(0, 0.25, vQ.y)).mul(ss(1, 0.55, vQ.y)).mul(0.50).toVar(); return vec4(max(vC, vec3(0)).mul(a), a.mul(0.35)); })();
  const rain = new THREE.Mesh(quad(N), drops); rain.frustumCulled = false; rain.renderOrder = 20; G.add(rain);

  // and where they come down: a crown of spray the height of a finger, gone in a fifth of a second
  const spray = glass('splashes'), sA = varyingProperty('float', 'vSpA'), sQ = varyingProperty('vec2', 'vSpQ'), sU = varyingProperty('float', 'vSpU');
  spray.vertexNode = Fn(() => {
    const a = U.uWet.z.mul(seed.w.mul(1.6).add(3.6)).add(seed.z.mul(31)).toVar(), n = floor(a), u = fract(a).toVar(), R = 24, at = vec2(hash(seed.xy.add(n.mul(0.137))), hash(seed.yx.add(n.mul(0.271)).add(3.3))).toVar();
    const q = mod(at.mul(R).sub(cameraPosition.xz), R).sub(R / 2).add(cameraPosition.xz).toVar(), to = vec3(q.x, 0.02, q.y).sub(cameraPosition).toVar(), d = length(to), side = normalize(vec3(to.z, 0, to.x.negate())), big = mix(0.014, 0.032, seed.x).mul(u.mul(0.8).add(0.5)).toVar();
    sA.assign(u.oneMinus().mul(ss(R / 2, R * 0.3, length(to.xz))).mul(smoothstep(1.2, 2.5, d))); sQ.assign(corner.xy); sU.assign(u);
    return cameraProjectionMatrix.mul(cameraViewMatrix).mul(vec4(vec3(q.x, 0.012, q.y).add(side.mul(corner.x).mul(big)).add(vec3(0, 1, 0).mul(corner.y).mul(big).mul(1.3)), 1));
  })();
  spray.fragmentNode = Fn(() => { const r = length(vec2(sQ.x, sQ.y.mul(0.9))).toVar(), w = r.sub(sU.mul(0.6).add(0.3)).mul(7), a = exp(w.mul(w).negate()).mul(sA.clamp(0, 1)).mul(0.34).mul(ss(1, 0.7, r)).toVar(); return vec4(uLit.add(uLamp.mul(0.7)).mul(a), a.mul(0.3)); })();
  const splash = new THREE.Mesh(quad(S), spray); splash.frustumCulled = false; splash.renderOrder = 19; G.add(splash);

  // the mirror
  const cam = new THREE.PerspectiveCamera(), M = new THREE.Matrix4(), F = new THREE.Matrix4().makeScale(1, -1, 1); let rt = null, on = 'high'; cam.matrixAutoUpdate = true;
  function reflect(from, w, h, hide, post, idle) {
    U.uWet.value.w = 0; if (!((on === 'high' || on === 'mid' && idle) && U.uWet.value.x > 0.03 && post)) return 0;      // (idle: nobody is out there, so a small machine has a hand free for it)
    const less = on === 'high' ? 1 : 2, W = Math.max(8, w >> less), H = Math.max(8, h >> less);
    if (!rt) { rt = new THREE.RenderTarget(W, H, { type: THREE.HalfFloatType, format: THREE.RGBAFormat, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, generateMipmaps: true, depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(W, H, THREE.UnsignedIntType) }); } else if (rt.width !== W || rt.height !== H) rt.setSize(W, H);
    from.updateMatrixWorld(true); M.multiplyMatrices(F, from.matrixWorld).multiply(F); M.decompose(cam.position, cam.quaternion, cam.scale); cam.projectionMatrix.copy(from.projectionMatrix); cam.projectionMatrixInverse.copy(from.projectionMatrixInverse); cam.near = from.near; cam.far = from.far; cam.updateMatrixWorld(true);
    uMir.value.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    const was = hide.map((o) => o.visible); for (const o of hide) o.visible = false; G.visible = false;
    renderer.setRenderTarget(rt); renderer.render(scene, cam); renderer.setRenderTarget(null);
    hide.forEach((o, i) => { o.visible = was[i]; }); G.visible = true; pic.value = rt.texture; U.uWet.value.w = 1; return 1;
  }
  // how wet and how hard, and where they are on their way to
  let wet = 0, fall = 0, toWet = 0, toFall = 0, clock = 0;
  function set(w, r, now) { if (r === 0 && toFall > 0.6 && !now) wet = Math.min(wet, 0.62);                 // (the ropes have been over it, and the soaker over the square)
    toWet = w; toFall = r; if (now) { wet = w; fall = r; } }
  function tick(dt, lit, lamp) {
    clock = (clock + dt) % 3600; fall += Math.sign(toFall - fall) * Math.min(Math.abs(toFall - fall), dt / 2.6); wet += toWet > wet ? Math.min(toWet - wet, dt / 5) : (toWet - wet) * (1 - Math.exp(-dt / 70)); if (Math.abs(toWet - wet) < 0.004) wet = toWet;
    U.uWet.value.x = wet; U.uWet.value.y = fall; U.uWet.value.z = clock; uLit.value.copy(lit); uLamp.value.copy(lamp);
    const few = on === 'high' ? 1 : on === 'mid' ? 0.5 : 0.3; rain.visible = splash.visible = fall > 0.01; rain.geometry.instanceCount = Math.max(1, Math.round(N * few * Math.min(1, fall))); splash.geometry.instanceCount = Math.max(1, Math.round(S * few * Math.min(1, fall)));
  }
  return { group: G, reflect, set, tick, setQuality(q) { on = q; if (q === 'low' && rt) { rt.dispose(); rt = null; pic.value = blank; } }, get wet() { return wet; }, get fall() { return fall; } };
}
