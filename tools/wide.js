// A wide look at the whole ground. Usage: node tools/wide.js [out name]
const { open, shot } = require('./play.js');
(async () => {
  const { browser, page } = await open(1500, 900);
  await page.evaluate(() => { document.getElementById('menu').style.display = 'none'; const G = CK.G; G.paused = true; const w = G.world, c = w.camera; c.clearViewOffset && c.clearViewOffset();
    const r = w.renderer.render.bind(w.renderer); w.renderer.render = (s, cam) => { cam.position.set(60, 70, 150); cam.lookAt(0, 4, 0); cam.fov = 44; cam.updateProjectionMatrix(); r(s, cam); }; });
  await page.waitForTimeout(900);
  await shot(page, process.argv[2] || 'wide');
  await browser.close();
})();
