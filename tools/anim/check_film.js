// How far can film be trusted? Our own man goes through a captured movement, he is filmed doing it from one side and from in front as two phones
// would, the film goes through watch.js and pose_clip.py, and what comes out is held up against what he really did.
//   POSE_DIR=<the pose package> node tools/anim/check_film.js [clip=RightArmFastBowler] [from=3.1] [to=4.95] [keep=folder]
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process'), { open } = require('../play.js'), { watch } = require('./watch.js');
// again=1 keep=folder: the film that is there already
const o = Object.assign({ clip: 'RightArmFastBowler', from: 3.1, to: 4.95 }, Object.fromEntries(process.argv.slice(2).map((a) => a.split('='))));
(async () => {
  const dir = o.keep || fs.mkdtempSync(path.join(os.tmpdir(), 'truth-')); fs.mkdirSync(dir, { recursive: true });
  if (!o.again) {
  const { browser, page } = await open(1500, 640, { crowd: 'off' }); await page.evaluate(() => { window.requestAnimationFrame = () => 0; }); await page.click('#m-bat'); await page.waitForTimeout(300);
  const info = await page.evaluate(({ clip, from, to }) => {
    const G = CK.G, V = G.view.V, W = G.world; W.setQuality('mid'); document.getElementById('hud').style.display = 'none'; for (let i = 0; i < 30; i++) G.step(1 / 60);
    const r = V.field[3], c = CK.Clips.list[clip], h = c.hips, at = (t) => { const f = Math.min(c.frames - 1, Math.max(0, Math.round(t * c.fps))); return [h[f * 3], h[f * 3 + 2]]; }, a = at(from), b = at(to); r.setBuild(1, 1); r.g.scale.x = 1; for (const q of V.field.concat(V.bats, [V.umpire])) if (q && q !== r) q.g.visible = false;
    const real = W.draw, mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2], names = { ls: 'uarm', le: 'farm', lw: 'hand', lh: 'thigh', lk: 'shin', la: 'foot' };
    window.film_ = (cam, i) => { const t = from + i / 30; r.body.visible = true; r.place(-mid[0], 4 - mid[1], 0); CK.Poses.idle(r.tgt, 0, 0); r.fresh = true; r.step(1 / 60, 99); CK.Clips.pose(r, c, t, 1, { root: true, whole: true }); r.tight = false; r.tendons(); r.g.updateMatrixWorld(true); const C = W.camera, g = r.g.parent, k = r.body.scale.y;
      const run = Math.abs(b[1] - a[1]), p = g.localToWorld(cam ? new THREE.Vector3(3, 1.5, 4 + run / 2 + 8) : new THREE.Vector3(-15, 1.5, 4)), q = g.localToWorld(new THREE.Vector3(0, 1.15, cam ? 4 + run / 2 - 1 : 4)); C.position.copy(p); C.lookAt(q); C.fov = cam ? 22 : 2 * Math.atan((run + 2.6) / 2 / C.aspect / 15) * 57.3; C.near = 0.1; C.updateProjectionMatrix(); C.updateMatrixWorld(true); W.focusShadow(q.x, q.z, 8); real.call(W, C, null);
      const v = new THREE.Vector3(), out = []; for (const s of ['L', 'R']) for (const n in names) { v.setFromMatrixPosition(r.bones[r.proto.idx[s][names[n]]].matrixWorld); g.worldToLocal(v); out.push([+v.x.toFixed(4), +v.y.toFixed(4), +v.z.toFixed(4)]); } return [document.getElementById('gl').toDataURL('image/jpeg', 0.9), out]; };
    return Math.round((to - from) * 30) + 1;
  }, { clip: o.clip, from: +o.from, to: +o.to });
  const truth = []; for (const cam of [0, 1]) { fs.mkdirSync(path.join(dir, 'cam' + cam), { recursive: true }); for (let i = 0; i < info; i++) { const [im, j] = await page.evaluate(([c, i]) => window.film_(c, i), [cam, i]); fs.writeFileSync(path.join(dir, 'cam' + cam, String(i).padStart(4, '0') + '.jpg'), Buffer.from(im.split(',')[1], 'base64')); if (!cam) truth.push(j); } }
  await browser.close(); fs.writeFileSync(path.join(dir, 'truth.json'), JSON.stringify(truth));
  }
  for (const cam of [0, 1]) { const d = path.join(dir, 'cam' + cam), t = await watch(fs.readdirSync(d).sort().map((f) => path.join(d, f))); fs.writeFileSync(path.join(dir, 'cam' + cam + '.json'), JSON.stringify({ fps: 30, frames: t })); console.log('camera ' + (cam + 1) + ': found him in ' + t.filter(Boolean).length + ' of ' + t.length + ' frames'); }
  console.log(execFileSync('python3', ['-I', path.join(__dirname, 'check_film.py'), dir]).toString().trim());
  if (!o.keep) fs.rmSync(dir, { recursive: true, force: true });
})().catch((e) => { console.error(e.message.split('\n').slice(0, 6).join('\n')); process.exit(1); });
