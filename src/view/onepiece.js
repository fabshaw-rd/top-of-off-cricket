// Fewer things to draw. Whatever stands still and has no picture on it (concrete, steel, paint) is melted into one mesh, each corner
// carrying its own colour, roughness and whether it is metal; and things that share one material are joined into one as well.
import * as THREE from 'three';
import { Fn, attribute, float, length, mix, positionWorld, property, smoothstep, step, uniform, varying, vec4 } from 'three/tsl';
import { Lens } from './gfx.js';

const m4 = new THREE.Matrix4(), m1 = new THREE.Matrix4(), nm = new THREE.Matrix3(), v = new THREE.Vector3(), c = new THREE.Color(), METAL = 0.35;
let stuff = null;
// How light it is outside the ground: the land out there is not to be lit by the floodlights, which know nothing of walls
export const outside = uniform(1);
// aStuff: the colour as its square root (so that the dark ones keep their steps), and roughness in the low seven bits, metal in the eighth
function material() {
  if (stuff) return stuff; const m = stuff = new THREE.MeshStandardNodeMaterial({ side: THREE.DoubleSide }), a = varying(attribute('aStuff', 'vec4'), 'vStuff'), metal = property('float', 'isMetal'); m.name = 'concrete and steel';
  m.colorNode = Fn(() => { metal.assign(step(0.5, a.w)); return vec4(a.xyz.mul(a.xyz).mul(mix(1, outside, smoothstep(0.95, 1.3, length(positionWorld.xz.div(Lens.U.uRoof.xy))).mul(step(positionWorld.y, 0.3)))), 1); })(); m.roughnessNode = a.w.mul(255).sub(metal.mul(128)).div(127); m.metalnessNode = metal.mul(float(METAL)); return m;
}
const plain = (o) => { const m = o.material; return o.isMesh && !Array.isArray(m) && m.isMeshStandardMaterial && !m.isNodeMaterial && !m.map && !m.bumpMap && !m.normalMap && !m.transparent && !m.alphaTest && !m.emissiveMap && m.emissive.getHex() === 0 && !o.castShadow; };
// every copy of a mesh there is, with where it stands
function each(o, fn) { if (o.isInstancedMesh) for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, m1); fn(m4.multiplyMatrices(o.matrixWorld, m1)); } else fn(m4.copy(o.matrixWorld)); }
function gather(list, uvs) {
  let nv = 0, ni = 0; for (const o of list) { const g = o.geometry, k = o.isInstancedMesh ? o.count : 1; nv += g.attributes.position.count * k; ni += (g.index ? g.index.count : g.attributes.position.count) * k; }
  const P = new Float32Array(nv * 3), N = new Int8Array(nv * 4), S = uvs ? null : new Uint8Array(nv * 4), T = uvs ? new Float32Array(nv * 2) : null, I = nv > 65535 ? new Uint32Array(ni) : new Uint16Array(ni); let kv = 0, ki = 0;
  for (const o of list) { const g = o.geometry, p = g.attributes.position, n = g.attributes.normal, t = g.attributes.uv, col = o.material.vertexColors ? g.attributes.color : null, m = o.material, ix = g.index;
    each(o, (at) => {
      nm.getNormalMatrix(at); const turned = at.determinant() < 0;
      for (let i = 0; i < p.count; i++) {
        v.fromBufferAttribute(p, i).applyMatrix4(at).toArray(P, (kv + i) * 3); v.fromBufferAttribute(n, i).applyMatrix3(nm).normalize(); N[(kv + i) * 4] = Math.round(v.x * 127); N[(kv + i) * 4 + 1] = Math.round(v.y * 127); N[(kv + i) * 4 + 2] = Math.round(v.z * 127);
        if (T) { T[(kv + i) * 2] = t.getX(i); T[(kv + i) * 2 + 1] = t.getY(i); } else { c.copy(m.color); if (col) { c.r *= col.getX(i); c.g *= col.getY(i); c.b *= col.getZ(i); } const q = (kv + i) * 4; S[q] = Math.round(Math.sqrt(Math.min(1, c.r)) * 255); S[q + 1] = Math.round(Math.sqrt(Math.min(1, c.g)) * 255); S[q + 2] = Math.round(Math.sqrt(Math.min(1, c.b)) * 255); S[q + 3] = Math.round(Math.min(1, m.roughness) * 127) + (m.metalness > 0.15 ? 128 : 0); }
      }
      const n3 = ix ? ix.count : p.count; for (let i = 0; i < n3; i += 3) for (let k = 0; k < 3; k++) { const j = i + (turned && k ? 3 - k : k); I[ki++] = kv + (ix ? ix.getX(j) : j); }
      kv += p.count;
    }); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(P, 3)); g.setAttribute('normal', new THREE.BufferAttribute(N, 4, true)); if (S) g.setAttribute('aStuff', new THREE.BufferAttribute(S, 4, true)); if (T) g.setAttribute('uv', new THREE.BufferAttribute(T, 2)); g.setIndex(new THREE.BufferAttribute(I, 1)); g.computeBoundingSphere(); return g;
}
const still = (m) => { m.matrixAutoUpdate = false; return m; }, list = (root, ok) => { const l = []; root.updateMatrixWorld(true); root.traverse((o) => { if (ok(o)) l.push(o); }); return l; };

// All the plain things in `root` (which must have no parent yet), and in the groups lent to it, as one mesh in `root`
export function melt(root, lent) {
  const own = list(root, plain), all = own.concat(...(lent || []).map((g) => list(g, plain))); if (!all.length) return null;
  const m = still(new THREE.Mesh(gather(all, false), material())); m.name = 'melted'; for (const o of own) { o.parent.remove(o); o.geometry.dispose(); if (o.dispose) o.dispose(); } root.add(m); return m;
}
// Meshes of one material, pictures and all, as one mesh; they are taken from wherever they hang. In the space of `root`, which is not placed yet
export function join(root, meshes) {
  root.updateMatrixWorld(true); for (const o of meshes) o.updateWorldMatrix(true, false); const m = still(new THREE.Mesh(gather(meshes, true), meshes[0].material)); m.name = meshes[0].name; m.renderOrder = meshes[0].renderOrder; for (const o of meshes) { if (o.parent) o.parent.remove(o); o.geometry.dispose(); } root.add(m); return m;
}
