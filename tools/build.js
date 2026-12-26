// Bundles the source modules into the game, twice over:
//   dist/index.html        one self-contained page, everything inside it (open it from disk; the tests use it)
//   dist/site/, claude/    the page for the web: a small index.html, with the code and each piece of data in files of their own, named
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

// (of the gear the full pieces are only for making the lighter ones from)
const trim = { 'assets/gear.json': (t) => { const j = JSON.parse(t); for (const g of Object.values(j)) if (g.l && g.l.length > 2) delete g.i; return JSON.stringify(j); } };

// ---- the data: id, file, when it is needed (1 before the start, 2 pictures close behind, 3 when asked for, 4 the same and never earlier)
const DATA = [['asset-player', 'assets/player.glb', 1], ['asset-bat', 'assets/bat.glb', 1], ['asset-bowl', 'assets/clips.bin', 1], ['asset-morphs', 'assets/morphs.bin', 1], ['asset-lods', 'assets/player_lod.bin', 1], ['asset-fan', 'assets/fan.json', 1], ['asset-gear', 'assets/gear.json', 1], ['asset-voice', 'assets/voice.json', 1]]
  .concat([['asset-props', 'assets/props.bin', 2], ['asset-folds', 'assets/folds.bin', 2], ['asset-cup', 'assets/cup.bin', 3]], ['standard', 'bowl', 'harbour', 'mound', 'fort', 'national', 'mountain'].map((k) => ['asset-ground-' + k, 'assets/ground_' + k + '.bin', 4]), ['city', 'sea', 'town', 'coast', 'mountain'].map((k) => ['asset-far-' + k, 'assets/far_' + k + '.webp', 4]), [['asset-tx-trees', 'assets/trees.webp', 2]], ['light', 'dark'].map((n) => ['asset-skin-' + n, 'assets/skin_' + n + '.jpg', 2]), ['cloth', 'eyes', 'skinnrm', 'paint_a', 'paint_b', 'face_ya', 'face_ma', 'face_ys', 'face_ms', 'face_yc', 'face_yd', 'face_mc', 'face_oc', 'stand', 'stand_n'].map((n) => ['asset-tx-' + n, 'assets/' + n + '.jpg', 2]))
  .filter(([, f]) => there(f) && !process.env.NO_ASSETS);
const VOICES = ['voice-1.mp3', 'voice-2.mp3'].filter((f) => there('assets/' + f));
const print = (b) => crypto.createHash('sha256').update(b).digest('hex').slice(0, 12);
const body = (f) => /\.json$/.test(f) ? Buffer.from((trim[f] || ((t) => t))(read(f))) : fs.readFileSync(path.join(root, f));
const kb = (n) => (n / 1024).toFixed(0) + ' KB', put = (f, b) => { fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, b); };
const page = (list, code, tags, vault) => { let h = read(process.argv[2] || 'src/index.html'); const set = (k, v) => { h = h.replace(k, () => v); }; if (h.includes('/*CSS*/')) set('/*CSS*/', read('src/ui/style.css')); set('<!--LIST-->', '<script type="application/json" id="asset-list">' + JSON.stringify(list) + '</script>\n<script>\n' + vault + '</script>'); set('<!--ASSETS-->', tags); set('<!--CODE-->', code); return h; };
const dist = path.join(root, 'dist'), file = DATA.map(([id, f, st]) => [id, f, st, body(f)]);

(async () => {
const [vault, game, lib] = await Promise.all([bundle('src/ui/starter.js', false), bundle('src/ui/main.js', false).then(wrap), library()]);

// The host sends files as they are, so whatever gets smaller is squeezed here; vault.js lets it out, and says how such a file is laid out.
// Numbers in containers are first put the way that squeezes best
const { filtered } = await import('../src/view/container.js');
const squash = (b, numbers) => { const f = numbers ? Buffer.from(filtered(new Uint8Array(b).buffer)) : b, z = zlib.deflateRawSync(f, { level: 9 }), h = Buffer.alloc(12); h.write('CKZ1'); h.writeUInt32LE(f.length, 4); h.writeUInt32LE(numbers ? 1 : 0, 8); return Buffer.concat([h, z]); };

// one page with everything in it. The voices are too big for that and lie beside it
const voiceList = Object.fromEntries(VOICES.map((f) => { const b = fs.readFileSync(path.join(root, 'assets', f)); return [f, [f, b.length, print(b), 3]]; }));
const tags = file.map(([id, f, st, b]) => '<script type="' + (/\.json$/.test(f) ? 'application/json' : 'application/octet-stream') + '" id="' + id + (st === 4 && /\.bin$/.test(f) ? '" data-z>' : '">') + (/\.json$/.test(f) ? b.toString() : (st === 4 && /\.bin$/.test(f) ? squash(b, true) : b).toString('base64')) + '</script>').join('\n');      // (the grounds go in squeezed, as on the web: there are seven of them)
const whole = page(voiceList, '<script>\n' + lib.replace(/<\/script/g, '<\\/script') + '</script>\n<script>\n' + game + '\n</script>', tags, vault), out = path.join(dist, process.argv[3] || 'index.html');
put(out, whole); for (const f of VOICES) put(path.join(dist, f), fs.readFileSync(path.join(root, 'assets', f)));
console.log('built', out, kb(whole.length));
if (process.argv[2]) return;

// ---- the page for the web, twice. dist/site: for a web host of one's own, the squeezed files as they are (*.bin). dist/claude: for
// claude.ai, which hands files of that kind only to people with an account that was let in, and nothing to somebody with a public link: there
// the same bytes go as text (*.json, one string of base64), a third longer on the way and the same thing once they are here (src/ui/vault.js).
// A file is named after what is sent, and kept in the browser under what is in it
const sum = (b) => { let h = b.length; for (let i = 0; i + 4 <= b.length; i += 61 * 4) h = Math.imul(h ^ b.readUInt32LE(i), 16777619); return h >>> 0; };
// The code is kept in the browser like the rest: the web host asks for every file again on each visit, and sends it as it is, so
// comments and blanks are taken out here.
const [lean, small] = await Promise.all([bundle('src/ui/starter.js', true), bundle('src/ui/main.js', true).then(wrap)]);
const base = (f) => path.basename(f).replace(/\.\w+$/, ''), all = [['code-three', 'code/three', 1, Buffer.from(lib)], ['code-game', 'code/game', 1, Buffer.from(small)]].map(([id, n, st, b]) => [id, n, st, b, squash(b)])
  .concat(file.map(([id, f, st, b]) => [id, 'data/' + base(f), st, b, /\.(jpg|webp)$/.test(f) ? null : squash(b, /\.bin$/.test(f)), path.extname(f)]), VOICES.map((f) => [f, 'data/' + base(f), 3, fs.readFileSync(path.join(root, 'assets', f)), null, '.mp3']));
for (const [folder, asText] of [['site', false], ['claude', true]]) {
  const site = path.join(dist, folder), list = {}, n = { code: 0, 1: 0, 2: 0 }; fs.rmSync(site, { recursive: true, force: true });
  for (const [id, name, st, plain, z, ext] of all) {
    const out = !z ? plain : asText ? Buffer.from(JSON.stringify(z.toString('base64'))) : z, f = name + '.' + print(out) + (!z ? ext : asText ? '.json' : '.bin');
    put(path.join(site, f), out); list[id] = [f, out.length, print(plain), st].concat(z ? [plain.length, sum(plain)] : []); n[/^code/.test(f) ? 'code' : st] += out.length;
  }
  const front = page(list, '', '', lean); put(path.join(site, 'index.html'), front); console.log('built', site, 'page', kb(front.length), 'code', kb(n.code), 'to start', kb(n[1]), 'pictures', kb(n[2]));
}
})().catch((e) => { console.error(e.message || e); process.exit(1); });
