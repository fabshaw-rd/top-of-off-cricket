// Stitches the source files into one self-contained page: dist/index.html
const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(root, f), 'utf8');
const core = ['util', 'physics', 'batting', 'batsmen', 'fielding', 'ai', 'actions', 'bowlers', 'sim', 'teams', 'match', 'tour', 'league', 'talk'].map((f) => 'src/core/' + f + '.js');
const view = ['gfx', 'stadium', 'world', 'crowd', 'rig', 'kit', 'arms', 'warm', 'strokes', 'human', 'clips', 'view'].map((f) => 'src/view/' + f + '.js');
const ui = fs.existsSync(path.join(root, 'src/ui')) ? ['store', 'audio', 'box', 'voice', 'input', 'hud', 'graphics', 'records', 'main'].map((f) => 'src/ui/' + f + '.js').filter((f) => fs.existsSync(path.join(root, f))) : [];
const js = core.concat(view, ui).map((f) => '// ---- ' + f + '\n' + read(f)).join('\n');
const tplFile = process.argv[2] || 'src/index.html';
let html = read(tplFile);
if (html.includes('/*CSS*/')) html = html.replace('/*CSS*/', () => read('src/ui/style.css'));
html = html.replace('/*JS*/', () => js);
// binary assets travel inside the page as base64 text
const assets = [['asset-player', 'assets/player.glb'], ['asset-bat', 'assets/bat.glb']].filter(([, f]) => fs.existsSync(path.join(root, f)) && !process.env.NO_ASSETS)
  .map(([id, f]) => '<script type="application/octet-stream" id="' + id + '">' + fs.readFileSync(path.join(root, f)).toString('base64') + '</script>').join('\n');
const clips = path.join(root, 'assets/clips.json'), morphs = path.join(root, 'assets/morphs.json');
const clipTag = fs.existsSync(clips) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-bowl">' + fs.readFileSync(clips, 'utf8') + '</script>' : '';
const morphTag = fs.existsSync(morphs) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-morphs">' + fs.readFileSync(morphs, 'utf8') + '</script>' : '';
const lods = path.join(root, 'assets/player_lod.json');
const lodTag = fs.existsSync(lods) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-lods">' + fs.readFileSync(lods, 'utf8') + '</script>' : '';
const fan = path.join(root, 'assets/fan.json'), fanTag = fs.existsSync(fan) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-fan">' + fs.readFileSync(fan, 'utf8') + '</script>' : '';
const gear = path.join(root, 'assets/gear.json'), gearTag = fs.existsSync(gear) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-gear">' + fs.readFileSync(gear, 'utf8') + '</script>' : '';
const vox = path.join(root, 'assets/voice.json'), voxTag = fs.existsSync(vox) && !process.env.NO_ASSETS ? '\n<script type="application/json" id="asset-voice">' + fs.readFileSync(vox, 'utf8') + '</script>' : '';
const skinTags = ['light', 'dark'].filter((n) => fs.existsSync(path.join(root, 'assets/skin_' + n + '.jpg')) && !process.env.NO_ASSETS)
  .map((n) => '\n<script type="application/octet-stream" id="asset-skin-' + n + '">' + fs.readFileSync(path.join(root, 'assets/skin_' + n + '.jpg')).toString('base64') + '</script>').join('');
const texTags = ['cloth', 'eyes', 'skinnrm', 'paint_a', 'paint_b'].concat(['ya', 'ma', 'ys', 'ms', 'yc', 'yd', 'mc', 'oc'].map((k) => 'face_' + k)).filter((n) => fs.existsSync(path.join(root, 'assets/' + n + '.jpg')) && !process.env.NO_ASSETS)
  .map((n) => '\n<script type="application/octet-stream" id="asset-tx-' + n + '">' + fs.readFileSync(path.join(root, 'assets/' + n + '.jpg')).toString('base64') + '</script>').join('');
html = html.replace('<!--ASSETS-->', () => assets + clipTag + morphTag + lodTag + fanTag + gearTag + voxTag + skinTags + texTags);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const out = path.join(root, 'dist', process.argv[3] || 'index.html');
fs.writeFileSync(out, html);
for (const f of ['voice-1.mp3', 'voice-2.mp3']) if (fs.existsSync(path.join(root, 'assets', f))) fs.copyFileSync(path.join(root, 'assets', f), path.join(root, 'dist', f));       // the recorded commentary lies beside the page
console.log('built', out, (html.length / 1024).toFixed(0) + ' KB');
