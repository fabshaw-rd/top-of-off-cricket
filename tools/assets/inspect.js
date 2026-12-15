// Usage: node tools/assets/inspect.js   (prints what is inside the three supplied models)
const { openLab } = require('./lab.js');
(async () => {
  const lab = await openLab(1200, 800, { '/in/': '/home/claude/incoming/' });
  const res = await lab.page.evaluate(async () => {
    const out = {};
    const fbx = new FBXLoader();
    const quiet = new THREE.LoadingManager(); quiet.setURLModifier((u) => (/\.(png|jpg|jpeg|tga|bmp)$/i.test(u) ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' : u));
    const names = (root) => { const t = []; root.traverse((o) => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { for (const k of ['map', 'normalMap', 'emissiveMap', 'alphaMap']) if (m[k]) t.push(m.name + '.' + k + '=' + (m[k].name || '?')); }); } }); return t; };
    const stad = new FBXLoader(quiet).parse(await fetchBuf('/in/stadium/source/Cricket%20stadium.fbx'), '/in/stadium/textures/');
    out.stadium = describe(stad); out.stadiumTex = names(stad);
    out.stadiumNodes = []; stad.traverse((o) => { if (!o.isMesh && o !== stad && o.children.length) out.stadiumNodes.push(o.name + '(' + o.children.length + ')'); });
    const man = new FBXLoader(quiet).parse(await fetchBuf('/in/cricketer_rar/ASSET.fbx'), '/in/cricketer_rar/TEXTURES/');
    out.cricketer = describe(man); out.cricketerTex = names(man);
    const bones = []; man.traverse((o) => { if (o.isBone) bones.push(o.name); }); out.boneNames = bones.slice(0, 80);
    const bat = new OBJLoader().parse(new TextDecoder().decode(await fetchBuf('/in/bat/source/bat_rns.obj')));
    out.bat = describe(bat);
    return out;
  });
  const keys = process.argv.slice(2);
  for (const k of (keys.length ? keys : Object.keys(res))) console.log(k, JSON.stringify(res[k]).slice(0, 3000));
  await lab.browser.close();
})();
