// Lighter versions of the player for when he is far off: the same vertices, fewer triangles.
//   node tools/cook/cook_lod.js assets/player.glb assets/player_lod.json
const fs = require('fs');
(async () => {
  const { MeshoptSimplifier: S } = await import('meshoptimizer'); await S.ready;
  const buf = fs.readFileSync(process.argv[2]), jl = buf.readUInt32LE(12), doc = JSON.parse(buf.slice(20, 20 + jl).toString()), bin = buf.slice(28 + jl);
  const acc = (i) => { const a = doc.accessors[i], v = doc.bufferViews[a.bufferView], n = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 }[a.type], T = { 5126: Float32Array, 5123: Uint16Array, 5125: Uint32Array, 5120: Int8Array, 5121: Uint8Array }[a.componentType];
    const off = (v.byteOffset || 0) + (a.byteOffset || 0), size = a.count * n, b = bin.slice(off, off + size * T.BYTES_PER_ELEMENT); return new T(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); };
  const prims = doc.meshes[0].primitives, pos = acc(prims[0].attributes.POSITION), nrm = acc(prims[0].attributes.NORMAL);
  const P = pos instanceof Float32Array ? pos : Float32Array.from(pos), N = nrm instanceof Float32Array ? nrm : Float32Array.from(nrm, (x) => x / 127);
  // share of the triangles kept, and the largest slip allowed (of the model's size): middle distance, far off
  const K = { skin: [0.26, 0.07], shirt: [0.30, 0.07], sleeve: [0.35, 0.10], pants: [0.45, 0.14], shoes: [0.24, 0.06], gloves: [0.24, 0.06], gloves2: [0.24, 0.06], eyes: [0.10, 0], number: [0.5, 0.2], lashes: [0, 0] };
  // hair and beard come in layers: fewer of them further off
  const LAYERS = { hair: [8, [2, 5], [5]], beard: [6, [1, 4], [3]] };
  const out = [[], []], rep = [];
  for (const pr of prims) { const name = doc.materials[pr.material].name, ix = Uint32Array.from(acc(pr.indices)), k = K[name] || [0.3, 0.08];
    for (let l = 0; l < 2; l++) { if (LAYERS[name]) { const [n, ...pick] = LAYERS[name], len = ix.length / n; let all = []; for (const q of pick[l]) { const part = ix.slice(q * len, (q + 1) * len); all = all.concat(Array.from(S.simplify(part, P, 3, Math.floor(len * (l ? 0.22 : 0.5) / 3) * 3, 0.03)[0])); } out[l].push(Buffer.from(Uint16Array.from(all).buffer).toString('base64')); rep.push(name + l + ':' + all.length / 3); continue; }
      // bare skin in three lots, so that a finely modelled head does not leave him with sticks for arms
      if (name === 'skin') { const lots = [[], [], []]; for (let t = 0; t < ix.length; t += 3) { const x = Math.abs(P[ix[t] * 3]), y = P[ix[t] * 3 + 1]; lots[x < 0.16 ? 0 : y > 1.055 ? 1 : 2].push(ix[t], ix[t + 1], ix[t + 2]); }
        let all = []; lots.forEach((L, q) => { const w = [[0.24, 0.06], [0.60, 0.24], [0.20, 0.05]][q][l]; all = all.concat(Array.from(S.simplifyWithAttributes(Uint32Array.from(L), P, 3, N, 3, [0.15, 0.15, 0.15], null, Math.floor(L.length * w / 3) * 3, [[0.01, 0.03], [0.003, 0.008], [0.01, 0.03]][q][l])[0])); }); out[l].push(Buffer.from(Uint16Array.from(all).buffer).toString('base64')); rep.push(name + l + ':' + all.length / 3); continue; }
      let r = new Uint32Array(0); const want = Math.floor(ix.length * k[l] / 3) * 3;
      if (want >= ix.length) r = ix; else if (want > 0) r = S.simplifyWithAttributes(ix, P, 3, N, 3, [0.15, 0.15, 0.15], null, want, l ? 0.06 : 0.02)[0];
      out[l].push(Buffer.from(Uint16Array.from(r).buffer).toString('base64')); rep.push(name + l + ':' + r.length / 3); } }
  fs.writeFileSync(process.argv[3], JSON.stringify({ verts: P.length / 3, lods: out })); console.log(rep.join(' '), '|', [0, 1].map((l) => out[l].reduce((a, s) => a + Buffer.from(s, 'base64').length / 6, 0)).join(' / '), 'triangles', (fs.statSync(process.argv[3]).size / 1024).toFixed(0) + ' KB');
})();
