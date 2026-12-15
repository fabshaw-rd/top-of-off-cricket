// Checks that the human players loaded and times their posing code.
const { open } = require('./play.js');
(async () => {
  const { browser, page } = await open(1280, 720);
  await page.click('#m-bat'); await page.waitForTimeout(600);
  const res = await page.evaluate(() => {
    const V = CK.G.view.V, rigs = V.field.concat(V.bats, [V.umpire]);
    const t0 = performance.now();
    for (let k = 0; k < 200; k++) for (const r of rigs) r.apply(r.cur);
    const ms = (performance.now() - t0) / 200;
    const info = CK.G.world.renderer.info;
    return { human: !!CK.Human.proto, err: CK.Human.error && CK.Human.error.message, rigs: rigs.length, isHuman: rigs[0] instanceof CK.HumanRig,
      poseMsPerFrame: +ms.toFixed(3), calls: info.render.calls, tris: info.render.triangles, parts: CK.Human.proto && CK.Human.proto.parts, verts: CK.Human.proto && CK.Human.proto.geo.attributes.position.count,
      head: CK.Human.proto && CK.Human.proto.head };
  });
  console.log(JSON.stringify(res));
  await browser.close();
})();
