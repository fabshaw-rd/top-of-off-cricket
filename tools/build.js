// Bundles the source modules into the game, twice over:
//   dist/index.html        one self-contained page, everything inside it (open it from disk; the tests use it)
//   dist/site/             the page for the web: a small index.html, with the code and each piece of data in files of their own, named
//                          by what is in it, so that a browser can keep it (src/ui/vault.js) and fetch only what has changed
// node tools/build.js [template] [outfile]
const fs = require('fs'), path = require('path'), crypto = require('crypto'), zlib = require('zlib');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8'), there = (f) => fs.existsSync(path.join(root, f));
const esbuild = require('esbuild');

// ---- the code. Standard modules (import and export), bundled by esbuild from two ways in: src/ui/starter.js, the loader, which
// stands in the page itself, and src/ui/main.js, the game. three.js is a bundle of its own, because it seldom changes and a browser can
// then keep it: only the parts of it that are used (its WebGPU build and TSL, the shader language), which it leaves in window.THREE and
// window.TSL. So `import * as THREE from 'three'` and `import { … } from 'three/tsl'` become the names that are used, read from there.
const sources = (d) => fs.readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? sources(path.join(d, e.name)) : /\.js$/.test(e.name) ? [path.join(d, e.name)] : []));
const FOR_TOOLS = ['BufferGeometry', 'Color', 'Euler', 'Matrix4', 'Quaternion', 'SkinnedMesh', 'Vector3', 'Vector4'];                        // (tools/ use these on the finished page)
const names = (() => { const T = new Set(FOR_TOOLS), S = new Set(); for (const f of sources(path.join(root, 'src/view'))) { const t = fs.readFileSync(f, 'utf8'); for (const m of t.matchAll(/\bTHREE\.(\w+)/g)) T.add(m[1]); for (const m of t.matchAll(/import \{([^}]*)\} from 'three\/tsl'/g)) for (const n of m[1].split(',')) { const k = n.trim().split(/\s+as\s+/)[0]; if (k) S.add(k); } } return { three: [...T].sort(), 'three/tsl': [...S].sort() }; })();
const threeNames = { name: 'three', setup(b) {
  b.onResolve({ filter: /^three(\/tsl)?$/ }, (a) => ({ path: a.path, namespace: 'three' }));
  b.onLoad({ filter: /.*/, namespace: 'three' }, (a) => ({ contents: 'export const { ' + names[a.path].join(', ') + ' } = window.' + (a.path === 'three' ? 'THREE' : 'TSL') + ';', loader: 'js' }));
} };
const library = async () => { const T = names.three, S = names['three/tsl'], r = await esbuild.build({ stdin: { contents: "import { " + T.join(', ') + " } from 'three/webgpu';\nimport { " + S.map((n) => n + ' as t_' + n).join(', ') + " } from 'three/tsl';\nwindow.THREE = { " + T.join(', ') + " };\nwindow.TSL = { " + S.map((n) => n + ': t_' + n).join(', ') + ' };', resolveDir: root, loader: 'js' }, bundle: true, write: false, format: 'iife', target: 'es2022', charset: 'utf8', legalComments: 'none', minify: true, logLevel: 'warning' }); return '/* three.js r' + require(path.join(root, 'node_modules/three/package.json')).version.split('.')[1] + ', (c) three.js authors, MIT licence */\n' + r.outputFiles[0].text; };
// small: without blanks and comments (names stay, so that an error can still be read)
const bundle = async (entry, small) => (await esbuild.build({ entryPoints: [path.join(root, entry)], bundle: true, write: false, format: 'iife', target: 'es2020', charset: 'utf8', legalComments: 'none', plugins: [threeNames], minifyWhitespace: small, minifySyntax: small, logLevel: 'warning' })).outputFiles[0].text;
// the game is one function on the page, and what the loader calls it with (src/ui/loader.js) is its argument
const wrap = (code) => 'window.TOPOFOFF = function (LOADER) {\n' + code + '};';

// ---- numbers in an order that travels smaller; vault.js unpack() puts them back
function pack(b64, wide, steps) {
  const b = Buffer.from(b64, 'base64'), v = new Int16Array(new Uint8Array(b).buffer), n = v.length, rows = n / wide, u = Buffer.alloc(n * 2); if (rows !== Math.floor(rows)) throw new Error('does not divide by ' + wide);
  for (let c = 0; c < wide; c++) { let last = 0; for (let r = 0; r < rows; r++) { const x = v[r * wide + c], d = steps ? (x - last) << 16 >> 16 : x; last = x; const z = ((d << 1) ^ (d >> 31)) & 0xffff, i = c * rows + r; u[i] = z & 255; u[n + i] = z >> 8; } }
  return u.toString('base64');
}
const squeeze = {
  'assets/gear.json': (t) => { const j = JSON.parse(t); for (const g of Object.values(j)) if (g.l && g.l.length > 2) delete g.i; return JSON.stringify(j); },             // (the full pieces are only for making the lighter ones from)
  'assets/folds.json': (t) => { const j = JSON.parse(t); for (const q of Object.values(j)) { q.mm = pack(q.mm, 3, false); q.z = 1; } return JSON.stringify(j); },
  'assets/clips.json': (t) => { const j = JSON.parse(t); for (const c of Object.values(j.clips)) { const wide = Buffer.from(c.q, 'base64').length / 2 / c.frames; c.q = pack(c.q, wide, true); c.z = wide; } return JSON.stringify(j); },
  'assets/morphs.json': (t) => { const j = JSON.parse(t); if (j.verts >= 65536) return t; for (const m of j.morphs) { m.idx = pack(m.idx, 1, true); m.d = pack(m.d, 3, false); } j.z = 1; return JSON.stringify(j); },
};

// ---- the data: id, file, when it is needed (1 before the start, 2 pictures close behind, 3 when asked for)
const DATA = [['asset-player', 'assets/player.glb', 1], ['asset-bat', 'assets/bat.glb', 1], ['asset-bowl', 'assets/clips.json', 1], ['asset-morphs', 'assets/morphs.json', 1], ['asset-lods', 'assets/player_lod.json', 1], ['asset-fan', 'assets/fan.json', 1], ['asset-gear', 'assets/gear.json', 1], ['asset-voice', 'assets/voice.json', 1]]
  .concat([['asset-props', 'assets/props.json', 2], ['asset-folds', 'assets/folds.json', 2], ['asset-cup', 'assets/cup.json', 3]], ['light', 'dark'].map((n) => ['asset-skin-' + n, 'assets/skin_' + n + '.jpg', 2]), ['cloth', 'eyes', 'skinnrm', 'paint_a', 'paint_b', 'face_ya', 'face_ma', 'face_ys', 'face_ms', 'face_yc', 'face_yd', 'face_mc', 'face_oc'].map((n) => ['asset-tx-' + n, 'assets/' + n + '.jpg', 2]))
  .filter(([, f]) => there(f) && !process.env.NO_ASSETS);
const VOICES = ['voice-1.mp3', 'voice-2.mp3'].filter((f) => there('assets/' + f));
const print = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
const body = (f) => /\.json$/.test(f) ? Buffer.from((squeeze[f] || ((t) => t))(read(f))) : /\.glb$/.test(f) ? Buffer.from(JSON.stringify(fs.readFileSync(path.join(root, f)).toString('base64'))) : fs.readFileSync(path.join(root, f));
const kb = (n) => (n / 1024).toFixed(0) + ' KB', put = (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); };
const page = (list, code, tags, vault) => { let h = read(process.argv[2] || 'src/index.html'); const set = (k, v) => { h = h.replace(k, () => v); }; if (h.includes('/*CSS*/')) set('/*CSS*/', read('src/ui/style.css')); set('<!--LIST-->', '<script type="application/json" id="asset-list">' + JSON.stringify(list) + '</script>\n<script>\n' + vault + '</script>'); set('<!--ASSETS-->', tags); set('<!--CODE-->', code); return h; };
const dist = path.join(root, 'dist'), file = DATA.map(([id, f, st]) => [id, f, st, body(f)]);

(async () => {
const [vault, game, lib] = await Promise.all([bundle('src/ui/starter.js', false), bundle('src/ui/main.js', false).then(wrap), library()]);

// one page with everything in it. The voices are too big for that and lie beside it
const voiceList = Object.fromEntries(VOICES.map((f) => { const b = fs.readFileSync(path.join(root, 'assets', f)); return [f, [f, b.length, print(b), 3]]; }));
const tags = file.map(([id, f, , b]) => '<script type="' + (/\.json$/.test(f) ? 'application/json' : 'application/octet-stream') + '" id="' + id + '">' + (/\.jpg$/.test(f) ? b.toString('base64') : b.toString()) + '</script>').join('\n');
const whole = page(voiceList, '<script>\n' + lib.replace(/<\/script/g, '<\\/script') + '</script>\n<script>\n' + game + '\n</script>', tags, vault), out = path.join(dist, process.argv[3] || 'index.html');
put(out, whole); for (const f of VOICES) put(path.join(dist, f), fs.readFileSync(path.join(root, 'assets', f)));
console.log('built', out, kb(whole.length));
if (process.argv[2]) return;

// the page for the web
const site = path.join(dist, 'site'); fs.rmSync(site, { recursive: true, force: true }); const list = {}; let one = 0, two = 0;
// the host sends files as they are, so whatever gets much smaller is squeezed here, as text (vault.js lets it out)
const squash = (b) => { const z = Buffer.from(JSON.stringify(zlib.gzipSync(b, { level: 9 }).toString('base64'))); return z.length < b.length * 0.9 ? z : null; };
for (const [id, f, st, b0] of file) { const z = /\.jpg$/.test(f) ? null : squash(b0), b = z || b0, h = print(b), name = 'data/' + path.basename(f).replace(/\.\w+$/, '') + '.' + h + (/\.jpg$/.test(f) ? '.jpg' : '.json'); list[id] = z ? [name, b.length, h, st, 1] : [name, b.length, h, st]; put(path.join(site, name), b); if (st === 1) one += b.length; else two += b.length; }
for (const f of VOICES) { const b = fs.readFileSync(path.join(root, 'assets', f)), h = print(b), name = 'data/' + f.replace('.mp3', '') + '.' + h + '.mp3'; list[f] = [name, b.length, h, 3]; put(path.join(site, name), b); }
// The code is kept in the browser like the rest: the web host asks for every file again on each visit, and sends it as it is, so
// comments and blanks are taken out here.
const [lean, small] = await Promise.all([bundle('src/ui/starter.js', true), bundle('src/ui/main.js', true).then(wrap)]);
const code = {}; let three = 0;
for (const [id, name, b] of [['code-three', 'three', Buffer.from(lib)], ['code-game', 'game', Buffer.from(small)]]) { const z = squash(b), h = print(z), f = 'code/' + name + '.' + h + '.json'; code[id] = [f, z.length, h, 1, 1]; put(path.join(site, f), z); three += z.length; }
const front = page(Object.assign(code, list), '', '', lean); put(path.join(site, 'index.html'), front);
console.log('built', site, 'page', kb(front.length), 'code', kb(three), 'to start', kb(one), 'pictures', kb(two));
})().catch((e) => { console.error(e.message || e); process.exit(1); });
