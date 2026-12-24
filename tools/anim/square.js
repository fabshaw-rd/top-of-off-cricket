// What every capture is measured from, and how the bones of the captured man lie in it: the pose his skeleton was made in, standing straight,
// feet flat, arms out to the sides, palms down (Mixamo's T-pose; the bowling pack is on the same skeleton, but was saved in another pose).
// The game has to lay its own man's arms, legs and hands along these before a captured turn means the same on both (bind, src/view/clips.js),
// so each of those bones is written down by two directions: along it, and the way it folds, or for a hand the way its thumb is.
//   A hand goes by its knuckles. (It used to go by its first child, which is the thumb: every captured hand came out folded 45 degrees too far
//   and its palm turned 50 degrees the wrong way. tools/truth.js looks for that sort of thing now.)
// Trunk, neck, head, feet: nothing. Both men stood straight on flat feet when they were made; where the joints are inside them is another matter.
//   node tools/anim/square.js tools/cooked/clips.json tpose=<a Mixamo clip, glb> [pack=<the bowling pack, glb>]       sees to clips cooked already
const fs = require('fs'), THREE = require('three'), V3 = THREE.Vector3, Quat = THREE.Quaternion;
const plain = (n) => (n || '').replace(/^mixamorig\d*:?/, '');
// a glTF's skeleton as it was saved: { name: { p, q } } in the world
function restOf(file) {
  const b = fs.readFileSync(file), N = JSON.parse(b.slice(20, 20 + b.readUInt32LE(12)).toString()).nodes, par = new Array(N.length).fill(-1), W = [], out = {}; N.forEach((n, i) => (n.children || []).forEach((c) => { par[c] = i; }));
  const get = (i) => { if (W[i]) return W[i]; const n = N[i], m = new THREE.Matrix4().compose(new V3(...(n.translation || [0, 0, 0])), new Quat(...(n.rotation || [0, 0, 0, 1])), new V3(...(n.scale || [1, 1, 1]))); return (W[i] = par[i] >= 0 ? get(par[i]).clone().multiply(m) : m); };
  N.forEach((n, i) => { const p = new V3(), q = new Quat(), s = new V3(); get(i).decompose(p, q, s); out[plain(n.name)] = { p, q }; }); return out;
}
const NEXT = { Arm: 'ForeArm', ForeArm: 'Hand', Hand: 'HandMiddle1', UpLeg: 'Leg', Leg: 'Foot' };
// along it, and across: for one bone of a skeleton standing in the T-pose. Nothing at all for a bone that needs no squaring
function lie(T, name) {
  const m = /^(Left|Right)(.+)$/.exec(name), none = [0, 0, 0]; if (!m) return { along: none, side: none };
  const [, s, k] = m, f = /^Hand(Thumb|Index|Middle|Ring|Pinky)([123])$/.exec(k), next = f ? s + 'Hand' + f[1] + (+f[2] + 1) : NEXT[k] && s + NEXT[k]; if (!next || !T[next]) return { along: none, side: none };
  const along = new V3().subVectors(T[next].p, T[name].p).normalize(), side = new V3();
  if (f) side.set(0, -1, 0); else if (k === 'Hand') side.subVectors(T[s + 'HandIndex1'].p, T[s + 'HandPinky1'].p); else if (/Leg/.test(k)) side.set(1, 0, 0); else side.crossVectors(along, new V3(0, 0, 1));          // fingers: out of the palm. Knees fold about an axis to his left; elbows, so that the forearm comes forward
  side.addScaledVector(along, -side.dot(along)).normalize(); const r = (v) => v.toArray().map((x) => +x.toFixed(4) || 0); return { along: r(along), side: r(side) };
}
const rests = (T, bones) => { const L = bones.map((b) => lie(T, plain(b))); return { restDir: L.flatMap((l) => l.along), side: L.flatMap((l) => l.side) }; };
// the same for a capture of which only the directions of its arms and legs are known (Carnegie Mellon's, tools/anim/bvh_clip.py): no fingers, so a hand lies along its forearm
function known(dirs, bones) {
  const T = {}, put = (n, from, v) => { T[n] = { p: new V3().addVectors(T[from].p, v) }; }, dir = (n) => { const i = bones.findIndex((b) => plain(b) === n) * 3; return new V3(dirs[i], dirs[i + 1], dirs[i + 2]); }, ahead = new V3(0, 0, 0.04);
  for (const s of ['Left', 'Right']) { T[s + 'Arm'] = { p: new V3() }; T[s + 'UpLeg'] = { p: new V3() }; put(s + 'ForeArm', s + 'Arm', dir(s + 'Arm')); put(s + 'Hand', s + 'ForeArm', dir(s + 'ForeArm')); put(s + 'HandMiddle1', s + 'Hand', dir(s + 'ForeArm')); put(s + 'HandIndex1', s + 'HandMiddle1', ahead); put(s + 'HandPinky1', s + 'HandMiddle1', ahead.clone().negate()); put(s + 'Leg', s + 'UpLeg', dir(s + 'UpLeg')); put(s + 'Foot', s + 'Leg', dir(s + 'Leg')); }
  return rests(T, bones);
}
// from another pose of the same skeleton to the T-pose: the turn of each bone between the two
const turns = (T, P, bones) => bones.map((b) => { const n = plain(b); return P[n] && T[n] ? P[n].q.clone().multiply(T[n].q.clone().invert()) : new Quat(); });
const un64 = (s) => new Int16Array(new Uint8Array(Buffer.from(s, 'base64')).buffer), to64 = (a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength).toString('base64');
function retake(c, by) {                                  // the same movement, measured from the T-pose instead
  const q = un64(c.q), n = c.bones.length, a = new Quat(); for (let i = 0; i < q.length / 4; i++) { a.set(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3]).normalize().multiply(by[i % n]); if (a.w < 0) a.set(-a.x, -a.y, -a.z, -a.w); [a.x, a.y, a.z, a.w].forEach((x, k) => { q[i * 4 + k] = Math.round(x * 32767); }); } c.q = to64(q);
}
// How he carries his shoulders when he is only standing there, on his chest and from the T-pose. The game's man was made with his arms hanging
// and his shoulders as they are then, so that is where these are counted from
function atEase(clips, names) {
  const out = {}; for (const s of ['Left', 'Right']) { const v = new V3(); let n = 0; for (const nm of names) { const c = clips[nm]; if (!c) continue; const q = un64(c.q), w = c.bones.length, ic = c.bones.findIndex((b) => plain(b) === 'Spine2'), is = c.bones.findIndex((b) => plain(b) === s + 'Shoulder'), at = (f, i) => new Quat(...q.subarray((f * w + i) * 4, (f * w + i) * 4 + 4)).normalize(); for (let f = 0; f < c.frames; f += 5) { const l = at(f, ic).invert().multiply(at(f, is)); if (l.w < 0) l.set(-l.x, -l.y, -l.z, -l.w); const an = 2 * Math.acos(Math.min(1, l.w)), k = an < 1e-6 ? 2 : an / Math.sin(an / 2); v.x += l.x * k; v.y += l.y * k; v.z += l.z * k; n++; } } v.multiplyScalar(1 / n); out[s] = v; }
  // both alike
  const x = (out.Left.x + out.Right.x) / 2, y = (out.Left.y - out.Right.y) / 2, z = (out.Left.z - out.Right.z) / 2, q = (a, b, c) => { const v = new V3(a, b, c), l = v.length(); return new Quat().setFromAxisAngle(v.multiplyScalar(1 / (l || 1)), l).toArray().map((e) => +e.toFixed(5)); }; return { L: q(x, y, z), R: q(x, -y, -z) };
}
module.exports = { plain, restOf, lie, rests, known, turns, retake, atEase };
if (require.main === module) {
  const [file, ...rest] = process.argv.slice(2), o = Object.fromEntries(rest.map((a) => a.split('='))), j = JSON.parse(fs.readFileSync(file, 'utf8')), T = restOf(o.tpose), P = o.pack && restOf(o.pack), man = /^mixamorigLeftHandThumb1$/;
  if (j.from === 'T') { console.log('seen to already'); process.exit(0); }
  for (const [name, c] of Object.entries(j.clips)) {
    const bat = /^bat_/.test(name), bowl = /Bowler|Spinner/.test(name);                                   // (the batting captures are on another skeleton, in a T-pose of its own; it has no hands to speak of)
    if (bowl) { if (!P) throw new Error('the bowling pack is needed too: pack=…'); retake(c, turns(T, P, c.bones)); }
    if (!bat && !c.bones.some((b) => man.test(b))) throw new Error(name + ': not that skeleton'); Object.assign(c, bat ? known(c.restDir, c.bones) : rests(T, c.bones)); delete c.child;
  }
  j.ease = atEase(j.clips, ['idle', 'idle_shift', 'jog']); for (const name in j.clips) if (!/^bat_/.test(name)) j.clips[name].ease = true; j.from = 'T'; fs.writeFileSync(file, JSON.stringify(j)); console.log(Object.keys(j.clips).length + ' clips squared; shoulders at ease', JSON.stringify(j.ease));
}
