// Renders the supplied models as they come, to judge them. Usage: node tools/assets/view.js <stadium|stadium2|man|bat>
const { openLab, ROOT } = require('./lab.js');
const path = require('path');
(async () => {
  const what = process.argv[2] || 'stadium';
  const lab = await openLab(1500, 900, { '/in/': '/home/claude/incoming/' });
  const info = await lab.page.evaluate(async (what) => {
    const tex = (u, srgb) => new Promise((res) => new THREE.TextureLoader().load(u, (t) => { if (srgb !== false) t.colorSpace = THREE.SRGBColorSpace; res(t); }));
    const quiet = new THREE.LoadingManager(); quiet.setURLModifier((u) => (/\.(png|jpg|jpeg|tga|bmp)$/i.test(u) ? 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' : u));
    if (what.startsWith('stadium')) {
      const s = new FBXLoader(quiet).parse(await fetchBuf('/in/stadium/source/Cricket%20stadium.fbx'), '');
      const maps = { 'Ground texture': 'Ground.png', 'Pitch': 'Pitch.png', 'Boundary texture': 'Boundary.png', 'Rope texture': 'Rope_02.png', 'Scoreboard screen': 'Scoreboard.png' };
      const cache = {};
      for (const k in maps) cache[k] = await tex('/in/stadium/textures/' + maps[k]);
      s.traverse((o) => { if (o.isMesh) { const ms = Array.isArray(o.material) ? o.material : [o.material]; ms.forEach((m) => { if (cache[m.name]) { m.map = cache[m.name]; m.color.set('#ffffff'); m.transparent = true; m.alphaTest = 0.4; } m.side = THREE.DoubleSide; }); } });
      s.scale.setScalar(0.01); scene.add(s);
      if (what === 'stadium') look(0, 95, 190, 0, 5, 0, 40); else if (what === 'stadium2') look(30, 3.5, 12, -40, 14, -60, 55); else look(22, 9, 0.5, 4, 0.5, -0.2, 30);
      return 'ok';
    }
    if (what === 'man') {
      const m = new FBXLoader(quiet).parse(await fetchBuf('/in/cricketer_rar/ASSET.fbx'), '');
      const c = await tex('/in/cricketer_rar/TEXTURES/Color.png'), n = await tex('/in/cricketer_rar/TEXTURES/Normal.png', false);
      const mat = new THREE.MeshStandardMaterial({ map: c, normalMap: n, roughness: 0.75, metalness: 0 });
      m.traverse((o) => { if (o.isMesh) o.material = mat; });
      const h = 63.16, sc = 1.8 / h;
      for (const [i, yaw] of [[-1, 0], [0, Math.PI / 2], [1, Math.PI]]) { const k = SkeletonUtils.clone(m); k.scale.setScalar(sc); k.position.x = i * 1.9; k.rotation.y = yaw; scene.add(k); }
      look(0, 1.25, 6.4, 0, 0.92, 0, 32);
      return 'ok';
    }
    if (what === 'bat') {
      const b = new OBJLoader().parse(new TextDecoder().decode(await fetchBuf('/in/bat/source/bat_rns.obj')));
      const c = await tex('/in/bat/textures/bat_texture.png');
      b.traverse((o) => { if (o.isMesh) o.material = new THREE.MeshStandardMaterial({ map: c, roughness: 0.7 }); });
      const box = new THREE.Box3().setFromObject(b), cen = box.getCenter(new THREE.Vector3());
      for (const [i, yaw] of [[-1.5, 0], [-0.5, Math.PI / 2], [0.5, Math.PI], [1.5, -Math.PI / 2]]) { const k = b.clone(); const g = new THREE.Group(); k.position.copy(cen).multiplyScalar(-1); g.add(k); g.rotation.y = yaw; g.position.x = i * 2.2; scene.add(g); }
      look(0, 0, 13, 0, 0, 0, 36);
      return JSON.stringify([box.min.toArray(), box.max.toArray()]);
    }
  }, what);
  console.log(info);
  await lab.page.waitForTimeout(300);
  await lab.page.evaluate(() => renderer.render(scene, camera));
  await lab.page.screenshot({ path: path.join(ROOT, 'shots', 'asset_' + what + '.png') });
  await lab.browser.close();
})();
