// Turns motion-capture clips (glTF, Mixamo-named skeleton) into compact data the game can play on its own rig.
// For each bone and frame we store the bone's world-space turn away from its rest pose, in the game's frame
// (Y up, running towards +Z). The game puts that turn on top of its own rest pose, so the two skeletons
// do not have to match in proportions or in how their bones are oriented.
//   node tools/anim/cook_clips.js <clip.glb> tools/cooked/clips.json merge=1 as=<name>                    one of Mixamo's
//   node tools/anim/cook_clips.js <pack.glb> tools/cooked/clips.json merge=1 clips=Clip[,Clip...] tpose=<one of Mixamo's, glb>      a bowling pack
// assets/clips.bin is then written from it (cook/pack_bin.js). Look at it with node tools/truth.js, which measures the game's man against the one who was captured.
const fs = require('fs');
const THREE = require('three'), square = require('./square.js');
const [src, out, ...rest] = process.argv.slice(2);
const opts = Object.fromEntries(rest.map((a) => a.split('=')));
const want = (opts.clips || '').split(',').filter(Boolean);
const FPS = +(opts.fps || 30);

const b = fs.readFileSync(src);
const jl = b.readUInt32LE(12), doc = JSON.parse(b.slice(20, 20 + jl).toString());
const binStart = 20 + jl + 8, bin = b.slice(binStart);
function acc(i) {
  const a = doc.accessors[i], v = doc.bufferViews[a.bufferView];
  const n = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[a.type];
  const off = (v.byteOffset || 0) + (a.byteOffset || 0);
  const arr = new Float32Array(a.count * n);
  const stride = v.byteStride || n * 4;
  for (let k = 0; k < a.count; k++) for (let c = 0; c < n; c++) arr[k * n + c] = bin.readFloatLE(off + k * stride + c * 4);
  return { arr, n, count: a.count };
}

// the skeleton: everything under the node called Hips, plus the chain above it
doc.nodes.forEach((n) => { if (n.name) n.name = n.name.replace(/^mixamorig\d*:?/, ''); });
const N = doc.nodes, parent = new Array(N.length).fill(-1);
N.forEach((n, i) => (n.children || []).forEach((c) => { parent[c] = i; }));
const hipsI = N.findIndex((n) => n.name === 'Hips');
const under = new Set();
(function walk(i) { under.add(i); (N[i].children || []).forEach(walk); })(hipsI);
const chain = []; for (let p = parent[hipsI]; p >= 0; p = parent[p]) chain.push(p);
const bones = [...under].filter((i) => !/_end$|Eye|HeadTop|4$/.test(N[i].name));     // no end markers, eyes or fingertips
const rest0 = N.map((n) => ({ t: new THREE.Vector3(...(n.translation || [0, 0, 0])), r: new THREE.Quaternion(...(n.rotation || [0, 0, 0, 1])), s: new THREE.Vector3(...(n.scale || [1, 1, 1])) }));

function worlds(local) {                       // local TRS per node -> world matrices for the skeleton and its parents
  const W = new Map();
  const get = (i) => {
    if (W.has(i)) return W.get(i);
    const L = local[i], m = new THREE.Matrix4().compose(L.t, L.r, L.s);
    const p = parent[i];
    const w = p >= 0 && (under.has(p) || chain.includes(p)) ? get(p).clone().multiply(m) : m;
    W.set(i, w); return w;
  };
  for (const i of under) get(i);
  return W;
}
const dec = (m) => { const t = new THREE.Vector3(), q = new THREE.Quaternion(), s = new THREE.Vector3(); m.decompose(t, q, s); return { t, q }; };

const restW = worlds(rest0);
const restQ = new Map(), restP = new Map();
for (const i of under) { const d = dec(restW.get(i)); restQ.set(i, d.q); restP.set(i, d.t); }

const boneNames = bones.map((i) => 'mixamorig' + N[i].name);
const result = opts.merge && fs.existsSync(out) ? JSON.parse(fs.readFileSync(out, 'utf8')) : { fps: FPS, clips: {} };
const generic = !!opts.as;                     // a clip that is not a bowling action: no release, faces the way it was captured
const unit = (() => { const hipsY = restP.get(hipsI).y - Math.min(...[...under].filter((i) => /Foot/.test(N[i].name)).map((i) => restP.get(i).y)); return hipsY > 10 ? 0.01 : 1; })();
for (const anim of doc.animations) {
  const name = generic ? opts.as : anim.name.replace(/^.*\|/, '');
  if (want.length && !want.includes(name)) continue;
  const ch = anim.channels.map((c) => { const s = anim.samplers[c.sampler]; return { node: c.target.node, path: c.target.path, t: acc(s.input).arr, v: acc(s.output) }; });
  const dur = Math.max(...ch.map((c) => c.t[c.t.length - 1]));
  let F = Math.floor(dur * FPS) + 1;
  const sample = (c, time) => {
    const t = c.t; let k = 0;
    while (k < t.length - 2 && t[k + 1] < time) k++;
    const a = t[k], bb = t[Math.min(k + 1, t.length - 1)], w = bb > a ? Math.min(1, Math.max(0, (time - a) / (bb - a))) : 0, n = c.v.n, V = c.v.arr;
    const k2 = Math.min(k + 1, t.length - 1);
    if (n === 4) { const q0 = new THREE.Quaternion(V[k * 4], V[k * 4 + 1], V[k * 4 + 2], V[k * 4 + 3]), q1 = new THREE.Quaternion(V[k2 * 4], V[k2 * 4 + 1], V[k2 * 4 + 2], V[k2 * 4 + 3]); return q0.slerp(q1, w); }
    return new THREE.Vector3(V[k * 3] + (V[k2 * 3] - V[k * 3]) * w, V[k * 3 + 1] + (V[k2 * 3 + 1] - V[k * 3 + 1]) * w, V[k * 3 + 2] + (V[k2 * 3 + 2] - V[k * 3 + 2]) * w);
  };
  const frames = [];
  for (let f = 0; f < F; f++) {
    const time = f / FPS, local = rest0.map((r) => ({ t: r.t.clone(), r: r.r.clone(), s: r.s.clone() }));
    for (const c of ch) { const v = sample(c, time); if (c.path === 'rotation') local[c.node].r.copy(v); else if (c.path === 'translation') local[c.node].t.copy(v); else if (c.path === 'scale') local[c.node].s.copy(v); }
    const W = worlds(local), fr = { q: new Map(), p: new Map() };
    for (const i of under) { const d = dec(W.get(i)); fr.q.set(i, d.q); fr.p.set(i, d.t); }
    frames.push(fr);
  }
  // which way is he running? from where the hips start to where they are a moment before he lets go
  const rh = N.findIndex((n) => n.name === 'RightHand');
  let rel = 0, best = -1e9;
  if (!generic) for (let f = Math.floor(F * 0.3); f < F; f++) { const y = frames[f].p.get(rh).y; if (y > best) { best = y; rel = f; } }
  const h0 = frames[0].p.get(hipsI), h1 = frames[Math.max(1, rel - 6)].p.get(hipsI);
  let dir = new THREE.Vector3(h1.x - h0.x, 0, h1.z - h0.z);
  if (dir.length() < 0.5) { const fwd = new THREE.Vector3(0, 0, 1).applyQuaternion(frames[0].q.get(hipsI).clone().multiply(restQ.get(hipsI).clone().invert())); dir.set(fwd.x, 0, fwd.z); }
  dir.normalize();
  const yaw = generic ? 0 : Math.atan2(dir.x, dir.z);                         // turn him so that he runs along +Z
  const Qa = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -yaw), Qai = Qa.clone().invert();
  const ground = Math.min(...frames.map((fr) => Math.min(...[...under].filter((i) => /Foot|Toe/.test(N[i].name)).map((i) => fr.p.get(i).y))));
  const f0 = generic ? 0 : Math.max(0, rel - Math.round(4 * FPS));
  frames.splice(0, f0); const Fall = F; F = frames.length; rel -= f0;
  const q16 = new Int16Array(F * bones.length * 4), hips = new Float32Array(F * 3), hand = new Float32Array(F * 3);
  for (let f = 0; f < F; f++) {
    bones.forEach((i, k) => {
      const D = frames[f].q.get(i).clone().multiply(restQ.get(i).clone().invert());   // world turn from rest
      const G = Qa.clone().multiply(D).multiply(Qai);                                // in the running frame
      if (G.w < 0) { G.x = -G.x; G.y = -G.y; G.z = -G.z; G.w = -G.w; }
      const o = (f * bones.length + k) * 4;
      q16[o] = Math.round(G.x * 32767); q16[o + 1] = Math.round(G.y * 32767); q16[o + 2] = Math.round(G.z * 32767); q16[o + 3] = Math.round(G.w * 32767);
    });
    const hp = frames[f].p.get(hipsI).clone().applyQuaternion(Qa), hd = frames[f].p.get(rh).clone().applyQuaternion(Qa);
    hips.set([hp.x * unit, (hp.y - ground) * unit, hp.z * unit], f * 3); hand.set([hd.x * unit, (hd.y - ground) * unit, hd.z * unit], f * 3);
  }
  // what it is measured from, and how his bones lie in that: the T-pose (square.js says why). A pack that was saved in some other pose needs one that was not: tpose=<any Mixamo clip, glb>
  const feetRest = Math.min(...[...under].filter((i) => /Foot|Toe/.test(N[i].name)).map((i) => restP.get(i).y));
  const T = square.restOf(opts.tpose || src), lies = square.rests(T, boneNames), round = (v) => { const o = []; for (let k = 0; k < v.length; k += 3) o.push(...new THREE.Vector3(v[k], v[k + 1], v[k + 2]).applyQuaternion(Qa).toArray().map((x) => +x.toFixed(4) || 0)); return o; };
  if (!opts.tpose) { const arm = T.LeftArm.p, hand = T.LeftHand.p; if (Math.abs(arm.y - hand.y) > 0.12 * arm.distanceTo(hand)) throw new Error(src + ' was not saved in a T-pose: give one that was, tpose=<a Mixamo clip, glb>'); }
  result.clips[name] = { frames: F, rel, restDir: round(lies.restDir), side: round(lies.side), ease: true, hipsH: +((restP.get(hipsI).y - feetRest) * unit).toFixed(4), bones: boneNames, loop: !!opts.loop,
    q: Buffer.from(q16.buffer).toString('base64'), hips: Buffer.from(hips.buffer).toString('base64'), hand: Buffer.from(hand.buffer).toString('base64') };
  if (opts.tpose) square.retake(result.clips[name], square.turns(T, square.restOf(src), boneNames).map((q) => Qa.clone().multiply(q).multiply(Qai)));
  console.log(name, 'frames', F, 'release frame', rel, '(' + (rel / FPS).toFixed(2) + ' s)', 'hand height at release', (best * unit).toFixed(2), 'run yaw', (yaw * 180 / Math.PI).toFixed(0), 'travel to release', hp(h0, h1));
}
function hp(a, b) { return Math.hypot(b.x - a.x, b.z - a.z).toFixed(2) + ' m'; }
result.from = 'T'; if (!result.ease) result.ease = square.atEase(result.clips, ['idle', 'idle_shift', 'jog']);
fs.writeFileSync(out, JSON.stringify(result));
console.log('wrote', out, (fs.statSync(out).size / 1024).toFixed(0), 'KB', Object.keys(result.clips).length, 'clips');
if (require('path').resolve(out) === require('path').join(__dirname, '../cooked/clips.json')) require('../cook/pack_bin.js').pack(['clips']);
