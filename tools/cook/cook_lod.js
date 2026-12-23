// The three versions of the player that the game draws: close to, across the pitch, and in the deep. All of them use the points
// of the full model (assets/player.glb, 84,700 triangles), which is only ever measured and never drawn; they just join up fewer of them.
//   node tools/cook/cook_lod.js assets/player.glb assets/player_lod.json
const fs = require('fs');
(async () => {
  const { MeshoptSimplifier: S } = await import('meshoptimizer'); await S.ready;
  const buf = fs.readFileSync(process.argv[2]), jl = buf.readUInt32LE(12), doc = JSON.parse(buf.slice(20, 20 + jl).toString()), bin = buf.slice(28 + jl);
  const acc = (i) => { const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5120: Int8Array, 5121: Uint8Array }[a.componentType];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0), size = a.count * n, b = bin.slice(off, off + size * T.BYTES_PER_ELEMENT); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const prims = doc.meshes[0].primitives, pos = acc(prims[0].attributes.POSITION), nrm = acc(prims[0].attributes.NORMAL);
  const P = pos instanceof Float32Array ? pos : Float32Array.from(pos), N = nrm instanceof Float32Array ? nrm : Float32Array.from(nrm, (x) => x / 127);
  // How many triangles each part may have, by level. With the helmet, the pads and the bat a batsman comes to 25,000 / 10,000 / 4,000.
  const WANT = { shirt: [2700, 1250, 420], sleeve: [430, 190, 70], pants: [1700, 800, 330], shoes: [1700, 640, 260], gloves: [2900, 1100, 380], gloves2: [2500, 950, 330], eyes: [360, 60, 0], number: [110, 60, 32], lashes: [200, 0, 0] };
  // Bare skin in lots, so that a finely modelled head does not leave him with sticks for arms: head, arms, neck and legs; and the front of the face by itself
  const SKIN = { face: [2700, 760, 230], head: [1500, 520, 170], arms: [1900, 900, 420], rest: [700, 300, 130] };
  // hair and beard come in layers: fewer of them further off. [how many there are, which are kept by level]
  const LAYERS = { hair: [8, [0, 1, 2, 3, 4, 5, 6, 7], [1, 3, 5], [5]], beard: [6, [0, 1, 2, 3, 4, 5], [1, 3], [3]] }, HAIR = { hair: [2000, 720, 240], beard: [1500, 480, 210] };
  const SLIP = [0.012, 0.03, 0.08], WN = [0.5, 0.25, 0.12];                                                           // how far a surface may move (of his size), and how much the way it faces counts
  // (only the points of the piece in hand are shown to the simplifier: hair lies on the very points of the scalp, and points shared by place would all be held fast)
  const less = (ix, want, l, slip) => { want = Math.floor(want) * 3; if (want >= ix.length) return Array.from(ix); if (want <= 0) return []; const w = WN[l], own = [...new Set(ix)], at = new Map(own.map((v, i) => [v, i])), p = new Float32Array(own.length * 3), n = new Float32Array(own.length * 3);
    own.forEach((v, i) => { for (let c = 0; c < 3; c++) { p[i * 3 + c] = P[v * 3 + c]; n[i * 3 + c] = N[v * 3 + c]; } });
    return Array.from(S.simplifyWithAttributes(Uint32Array.from(ix, (v) => at.get(v)), p, 3, n, 3, [w, w, w], null, want, slip || SLIP[l])[0], (i) => own[i]); };
  const out = [[], [], []], rep = {}, eyeY = 1.678;
  for (const pr of prims) { const name = doc.materials[pr.material].name, ix = Uint32Array.from(acc(pr.indices)); rep[name] = [ix.length / 3];
    for (let l = 0; l < 3; l++) { let all = [];
      if (LAYERS[name]) { const [n, ...pick] = LAYERS[name], len = ix.length / n; for (const q of pick[l]) all = all.concat(less(ix.slice(q * len, (q + 1) * len), HAIR[name][l] / pick[l].length, l, 0.05)); }
      else if (name === 'skin') { const lots = { face: [], head: [], arms: [], rest: [] };
        for (let t = 0; t < ix.length; t += 3) { const x = Math.abs(P[ix[t] * 3]), y = P[ix[t] * 3 + 1], z = P[ix[t] * 3 + 2]; lots[x > 0.16 ? 'arms' : y > eyeY - 0.13 ? (z > 0.045 && y < eyeY + 0.06 ? 'face' : 'head') : 'rest'].push(ix[t], ix[t + 1], ix[t + 2]); }
        for (const k in lots) all = all.concat(less(Uint32Array.from(lots[k]), SKIN[k][l], l)); }
      else all = less(ix, (WANT[name] || [1500, 600, 200])[l], l, name === 'shoes' ? [0.03, 0.06, 0.12][l] : 0);
      out[l].push(Buffer.from(Uint16Array.from(all).buffer).toString('base64')); rep[name].push(all.length / 3); } }
  fs.writeFileSync(process.argv[3], JSON.stringify({ verts: P.length / 3, near: true, lods: out }));
  for (const k in rep) console.log(k.padEnd(9), rep[k].join(' > ')); const sum = (l, not) => Object.keys(rep).filter((k) => !not.includes(k)).reduce((a, k) => a + rep[k][l], 0);
  console.log('everything', [0, 1, 2, 3].map((l) => sum(l, [])).join(' > '), '| a batsman without helmet, pads and bat', [0, 1, 2, 3].map((l) => sum(l, ['gloves2', 'sleeve'])).join(' > '), '| a fielder', [0, 1, 2, 3].map((l) => sum(l, ['gloves2', 'gloves', 'sleeve'])).join(' > '), '|', (fs.statSync(process.argv[3]).size / 1024).toFixed(0) + ' KB');
})();
