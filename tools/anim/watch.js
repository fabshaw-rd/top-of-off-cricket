// Finds the man in a piece of film: 33 points of his body in every frame, in metres from the middle of his hips and in the picture too.
//   npm i --no-save @mediapipe/pose        (Google's MediaPipe, Apache License 2.0; the model comes in the package and nothing is sent anywhere)
//   node tools/anim/watch.js film.mp4 track.json [from=0] [to=end] [fps=30] [crop=x,y,w,h]
// One man, all of him in the picture, one unbroken shot: a cut, a replay or somebody walking in front ruins it. If there are cuts it says so
// and takes the longest stretch between them. Slow motion is welcome (slow=4 for film slowed four times). Then: pose_clip.py
const fs = require('fs'), os = require('os'), path = require('path'), { execFileSync } = require('child_process');
const [film, out, ...rest] = process.argv.slice(2), o = Object.fromEntries(rest.map((a) => a.split('='))), FPS = +(o.fps || 30), SLOW = +(o.slow || 1);
const find = () => { for (const d of [process.env.POSE_DIR, path.join(__dirname, '../../node_modules/@mediapipe/pose')]) if (d && fs.existsSync(path.join(d, 'pose.js'))) return d; throw new Error('needs the pose package: npm i --no-save @mediapipe/pose'); };
async function watch(frames, log = () => {}) {                                        // frames: paths of pictures, in order
  const { chromium } = require('/opt/npm-tools/node_modules/playwright'), dir = find();
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  try {
    const page = await browser.newPage(); const at = 'http://pose.test/';
    await page.route('**/*', (r) => { const u = new URL(r.request().url()), n = decodeURIComponent(u.pathname.slice(1)); if (u.hostname !== 'pose.test') return r.abort(); if (!n) return r.fulfill({ contentType: 'text/html', body: '<!doctype html><script src="pose.js"></script>' });
      const f = n.startsWith('frame/') ? frames[+n.slice(6)] : path.join(dir, path.basename(n)); if (!f || !fs.existsSync(f)) return r.fulfill({ status: 404, body: '' }); return r.fulfill({ body: fs.readFileSync(f), contentType: /\.js$/.test(f) ? 'text/javascript' : /\.wasm$/.test(f) ? 'application/wasm' : /\.jpg$/.test(f) ? 'image/jpeg' : /\.png$/.test(f) ? 'image/png' : 'application/octet-stream' }); });
    await page.goto(at);
    // He is looked for in the whole picture and then in pieces of it, because the model loses anybody who is small in the frame; once found he is
    // cut out with room round him, enlarged and looked at again, and the next frame is searched where he was going to be.
    await page.evaluate(async () => {
      const P = new window.Pose({ locateFile: (f) => f }); let got = null; P.setOptions({ staticImageMode: true, modelComplexity: 2, smoothLandmarks: false, minDetectionConfidence: 0.5 }); P.onResults((r) => { got = r; }); await P.initialize();
      const cv = document.createElement('canvas'), g = cv.getContext('2d'), r5 = (v) => Math.round(v * 1e5) / 1e5; let im = null, was = null;
      const look = async (x, y, w, h) => { const k = Math.min(4, 760 / Math.max(w, h)); cv.width = Math.round(w * k); cv.height = Math.round(h * k); g.fillStyle = '#777'; g.fillRect(0, 0, cv.width, cv.height); g.drawImage(im, -x * k, -y * k, im.width * k, im.height * k); got = null; await P.send({ image: cv }); if (!got || !got.poseWorldLandmarks) return null;
        const L = got.poseLandmarks.map((p) => [x + p.x * w, y + p.y * h]), see = got.poseWorldLandmarks.reduce((s, p) => s + p.visibility, 0) / 33, ys = L.map((p) => p[1]), xs = L.map((p) => p[0]), y0 = Math.min(...ys), y1 = Math.max(...ys), x0 = Math.min(...xs), x1 = Math.max(...xs); return { w: got.poseWorldLandmarks.map((p) => [r5(p.x), r5(p.y), r5(p.z), r5(p.visibility)]), i: L.map((p) => p.map(r5)), see, box: [(x0 + x1) / 2, (y0 + y1) / 2, Math.max(y1 - y0, x1 - x0)] }; };
      const about = (b, k) => { const s = Math.max(40, b[2] * k); return look(b[0] - s / 2, b[1] - s / 2, s, s); };
      window.forget_ = () => { was = null; };
      window.see_ = async (i) => {
        im = new Image(); im.src = 'frame/' + i; await im.decode(); let f = null;
        if (was) { const go = [was.box[0] + (was.v ? was.v[0] : 0), was.box[1] + (was.v ? was.v[1] : 0), was.box[2]]; f = await about(go, 1.9) || await about(go, 2.6); }
        if (!f) { f = await look(0, 0, im.width, im.height); for (const s of [im.height, im.height * 0.6]) { if (f) break; for (let y = 0; y <= im.height - s + 1; y += s * 0.34) for (let x = 0; x <= Math.max(0, im.width - s) + 1; x += s * 0.5) { const c = await look(x, y, s, s); if (c && (!f || c.see > f.see)) f = c; } } if (f) f = await about(f.box, 1.7) || f; }
        if (f) was = { box: f.box, v: was ? [f.box[0] - was.box[0], f.box[1] - was.box[1]] : null }; else if (was) was.v = null;
        return f && { w: f.w, i: f.i, size: [im.width, im.height] };
      };
    });
    const track = new Array(frames.length).fill(null); let first = -1;
    for (let i = 0; i < frames.length; i++) { track[i] = await page.evaluate((i) => window.see_(i), i); if (track[i] && first < 0) first = i; if (i % 20 === 0) log(i + ' of ' + frames.length); }
    for (let i = first - 1, on = false; i >= 0; i--) { if (!on) { await page.evaluate(() => window.forget_()); await page.evaluate((i) => window.see_(i), i + 1); on = true; } track[i] = await page.evaluate((i) => window.see_(i), i); if (!track[i]) break; }       // and back from there, for the frames before he was noticed
    return track;
  } finally { await browser.close(); }
}
// where the picture changes altogether from one frame to the next
function cuts(dir) {
  const py = 'import cv2,glob,sys\nfs=sorted(glob.glob(sys.argv[1]+"/*.jpg"));p=None;o=[]\nfor i,f in enumerate(fs):\n    h=cv2.calcHist([cv2.cvtColor(cv2.resize(cv2.imread(f),(160,90)),cv2.COLOR_BGR2HSV)],[0,2],None,[24,24],[0,180,0,256]);cv2.normalize(h,h)\n    if p is not None and cv2.compareHist(p,h,cv2.HISTCMP_CORREL)<0.6:o.append(i)\n    p=h\nprint(" ".join(map(str,o)))';
  return execFileSync('python3', ['-I', '-c', py, dir]).toString().trim().split(' ').filter(Boolean).map(Number);
}
async function main() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'film-')), vf = [o.crop && 'crop=' + o.crop.split(',').slice(2).concat(o.crop.split(',').slice(0, 2)).join(':'), 'fps=' + FPS].filter(Boolean).join(',');
  try {
    execFileSync('ffmpeg', ['-v', 'error', ...(o.from ? ['-ss', o.from] : []), ...(o.to ? ['-to', o.to] : []), '-i', film, '-vf', vf, '-q:v', '2', path.join(tmp, '%06d.jpg')]);
    let f = fs.readdirSync(tmp).sort().map((n) => path.join(tmp, n)); const c = [0, ...cuts(tmp), f.length]; let best = [0, 0]; for (let i = 0; i + 1 < c.length; i++) if (c[i + 1] - c[i] > best[1] - best[0]) best = [c[i], c[i + 1]];
    if (c.length > 2) console.log('there are ' + (c.length - 2) + ' cuts in it; taking ' + (best[0] / FPS).toFixed(2) + ' to ' + (best[1] / FPS).toFixed(2) + ' s');
    f = f.slice(best[0], best[1]); const track = await watch(f, (s) => console.log(s)), seen = track.filter(Boolean).length;
    fs.writeFileSync(out, JSON.stringify({ fps: FPS * SLOW, film: path.basename(film), frames: track })); console.log('found him in ' + seen + ' of ' + track.length + ' frames, ' + (track.length / FPS / SLOW).toFixed(2) + ' s of movement; wrote ' + out);
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
module.exports = { watch }; if (require.main === module) main().catch((e) => { console.error(e.message.split('\n')[0]); process.exit(1); });
