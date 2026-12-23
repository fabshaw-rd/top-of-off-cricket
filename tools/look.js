// Pictures of fixed moments, and what each costs to draw: draw calls and triangles, by kind of thing.
//   node tools/look.js out/folder [scene,scene]      SHOTS=0: only count      GPU=webgpu: ask Chrome for WebGPU (default: WebGL 2)      PAGE=file.html: another build
const { open } = require('./play.js'), fs = require('fs'), path = require('path');
const SCENES = {
  // name: [conditions, how to get there, camera key]. cam: a camera of the match; at/to/fov: a camera of our own
  bat_tv: { cam: 'tv' }, bat_behind: { cam: 'behind' }, bat_side: { cam: 'side' }, bat_keeper: { cam: 'keeper' }, bat_high: { cam: 'high' },
  play_tv: { cam: 'tv', play: 0.9 }, play_high: { cam: 'high', play: 1.4 },
  close_bat: { who: 'striker', at: [-1.9, 0.1, -3.0], to: [0, -0.62, 0], fov: 36 }, close_face: { who: 'striker', at: [-0.75, 0.05, -1.15], to: [0, 0.02, 0], fov: 26 }, close_back: { who: 'striker', at: [1.4, 0.35, 2.4], to: [0, -0.35, 0], fov: 34 }, close_keeper: { who: 'keeper', at: [-0.8, 0.2, -2.6], to: [0, -0.3, 0], fov: 34 }, face_keeper: { who: 'keeper', at: [0.3, 0.05, -1.05], to: [0, 0.0, 0], fov: 24 }, mid_field: { who: 'field', at: [1.0, 0.4, -9], to: [0, -0.6, 0], fov: 22 }, far_field: { who: 'field', at: [1.0, 1.4, -24], to: [0, -0.6, 0], fov: 16 },
  bowler: { who: 'bowler', at: [1.2, 0.0, 3.4], to: [0, -0.5, 0], fov: 34 }, umpire: { who: 'umpire', at: [0.6, 0.0, 3.2], to: [0, -0.6, 0], fov: 36 }, wicket: { at: [0.55, 0.62, 8.9], to: [0, 0.38, 10.06], fov: 24 }, ball: { at: [0.32, 0.30, 5.68], to: [0, 0.12, 5.2], fov: 16, ball: [0, 0.12, 5.2] },
  stand: { at: [-20, 2.2, 6], to: [-66, 7.5, 16], fov: 22 }, dugout: { at: [-42, 1.8, 26], to: [-57, 1.4, 40], fov: 26 }, wide: { at: [0, 26, -96], to: [0, 6, 0], fov: 46 }, sky: { at: [0, 1.7, -20], to: [-40, 26, 40], fov: 60 },
  night_tv: { cam: 'tv', night: 1 }, night_wide: { at: [0, 26, -96], to: [0, 6, 0], fov: 46, night: 1 }, overcast_side: { cam: 'side', weather: 'overcast' }, golden_tv: { cam: 'tv', weather: 'golden' }, low_tv: { cam: 'tv', gfx: 'low' }, mid_tv: { cam: 'tv', gfx: 'mid' },
};
(async () => {
  const out = process.argv[2] || '/tmp/look/now', only = process.argv[3] ? process.argv[3].split(',') : Object.keys(SCENES), W = +(process.env.W || 1280), H = +(process.env.H || 720); fs.mkdirSync(out, { recursive: true });
  const init = () => { let s = 4242; window.__seed = (n) => { s = n >>> 0; }; Math.random = () => { s = (s + 0x6D2B79F5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; };
  const { browser, page, log } = await open(W, H, Object.assign({ crowd: process.env.CROWD || 'full', init, gpu: process.env.GPU }, process.env.PAGE ? { url: 'file://' + path.resolve(process.env.PAGE) } : {}));
  await page.waitForFunction(() => CK.G.world.props.ready, null, { timeout: 60000 }).catch(() => {}); await page.waitForTimeout(2500);
  await page.evaluate(() => { window.requestAnimationFrame = () => 0; __seed(99); document.getElementById('m-bat').click(); });
  await page.waitForTimeout(400);
  // up to the moment the ball is just in front of the batsman, always the same ball
  await page.evaluate(() => { const G = CK.G; G.set.tv = 'off'; __seed(7); const draw = G.world.draw; G.world.draw = () => {}; let g = 0; while (!(G.sim.phase === 'flight' && G.sim.dTraj && G.sim.t > 0.28) && g++ < 3000) G.step(1 / 60); G.world.draw = draw; document.getElementById('app').querySelectorAll(':scope > *').forEach((e) => { if (e.id !== 'gl' && !e.contains(document.getElementById('gl'))) e.style.visibility = 'hidden'; }); document.querySelectorAll('.sheet, #splash').forEach((e) => { e.style.display = 'none'; }); });
  const rows = [];
  for (const nm of only) { const S = SCENES[nm]; if (!S) { console.log('no scene', nm); continue; }
    const r = await page.evaluate(async ([S, H, pics]) => {
      const G = CK.G, W = G.world, R = W.renderer, frames = (n) => { for (let i = 0; i < n; i++) G.view.update(G.sim, 1 / 60, { mode: 'match', userBats: true, cam: S.cam || 'tv' }); };
      W.setConditions(S.weather || 'sunny', !!S.night); W.setQuality(S.gfx || 'high', true); if (W.governOff) W.governOff();
      if (S.play && !G.__hit) { G.__hit = 1; const s = G.sim; s.batInput('stroke', 'UO', 0); }
      if (S.play) { const d = W.draw; W.draw = () => {}; let g = 0; while (G.sim.t < 0.6 + S.play && g++ < 400) G.step(1 / 60); W.draw = d; }
      const real = W.draw; let last = null; W.draw = (cam, o) => { last = [cam, o]; }; frames(S.play ? 2 : 30);
      const cam = last[0]; let o = last[1]; if (S.ball) { const b = G.view.V.ballG || null; void b; }
      if (S.who) { const V = G.view.V, k = S.who === 'field' ? 6 : G.sim.fielders.findIndex((f) => f.role === S.who), r = S.who === 'striker' ? V.bats[0] : S.who === 'umpire' ? V.umpire : V.field[k]; r.g.updateMatrixWorld(true); const h = r.bones[r.proto.idx.head].matrixWorld.elements, c = [h[12], h[13] + 0.1, h[14]]; S = Object.assign({}, S, { at: S.at.map((x, i) => x + c[i]), to: S.to.map((x, i) => x + c[i]) }); }
      if (S.at) { cam.position.set(...S.at); cam.up.set(0, 1, 0); cam.lookAt(...S.to); cam.fov = S.fov; cam.updateProjectionMatrix(); cam.updateMatrixWorld(true); o = {}; const d = Math.hypot(...S.at.map((x, i) => x - S.to[i])); W.focusShadow(S.to[0], S.to[2], Math.max(5, d * 1.5)); if (W.crowd.look) for (let i = 0; i < 5; i++) W.crowd.look(cam, W.renderer.domElement.height, false, 2); W.props.update(0.016, cam, null); { const V = G.view.V; for (const r of V.field.concat(V.bats, [V.umpire])) if (r && r.setDetail) { r.body.updateWorldMatrix(true, false); const e = r.body.matrixWorld.elements, px = 1.8 * H / (2 * Math.hypot(e[12] - cam.position.x, e[13] + 0.9 - cam.position.y, e[14] - cam.position.z) * Math.tan(cam.fov * Math.PI / 360)); r.setDetail(px > 275 ? 0 : px > 95 ? 1 : 2); } } }
      W.draw = real; W.scene.updateMatrixWorld(true);
      // whose is each call?
      const by = {}, kind = (ob) => { let p = ob, n = ''; while (p) { if (p.userData && p.userData.kind) { n = p.userData.kind; break; } p = p.parent; } if (n) return n; if (ob.isSkinnedMesh) return 'player'; p = ob; while (p) { const V = G.view.V; if (V.field.concat(V.bats, [V.umpire]).some((r) => r && r.g === p)) return 'player kit'; if (p === W.props.group) return 'props'; if (W.wickets.some((w) => w.g === p)) return 'wickets'; if (p === W.playRoot) return 'marks, ball'; p = p.parent; } if (ob.isInstancedMesh || (ob.geometry && ob.geometry.isInstancedBufferGeometry)) return 'crowd'; return ob.geometry && ob.geometry.type === 'PlaneGeometry' && ob.geometry.parameters.width === 2 ? 'lens' : 'ground'; };
      let calls = 0, tris = 0; const note = (ob, c, t) => { const k = kind(ob); (by[k] || (by[k] = [0, 0]))[0] += c; by[k][1] += t; calls += c; tris += t; };
      if (R.isWebGLRenderer) { const rb = R.renderBufferDirect; R.renderBufferDirect = function (cam, sc, geo, mat, ob, group) { const a = R.info.render.calls, t = R.info.render.triangles; rb.call(R, cam, sc, geo, mat, ob, group); note(ob, R.info.render.calls - a, R.info.render.triangles - t); }; W.draw(cam, o); W.draw(cam, o); for (const k in by) delete by[k]; calls = tris = 0; W.draw(cam, o); R.renderBufferDirect = rb; }
      else { if (W.settle) await W.settle(cam, o); W.draw(cam, o); W.draw(cam, o); await new Promise((q) => setTimeout(q, 150)); const up = R.info.update; R.info.update = function (ob, count, inst) { const t0 = this.render.triangles, c0 = this.render.drawCalls; up.call(this, ob, count, inst); note(ob, this.render.drawCalls - c0, this.render.triangles - t0); }; W.draw(cam, o); R.info.update = up; }
      // (the picture is taken in the same breath as it is drawn: a WebGPU canvas is empty again afterwards)
      let url = null; if (pics) { const gl = R.domElement, cv = document.createElement('canvas'), w = cv.width = gl.width, h = cv.height = gl.height, g = cv.getContext('2d');
        if (R.backend && R.backend.isWebGPUBackend) {             // a headless Chrome cannot show a WebGPU canvas, so the last pass goes into a target that can be read
          const t = window.__into || (window.__into = new THREE.RenderTarget(w, h, { type: THREE.UnsignedByteType, depthBuffer: false })); t.setSize(w, h); W.draw(cam, Object.assign({}, o, { into: t })); const px = await R.readRenderTargetPixelsAsync(t, 0, 0, w, h), im = g.createImageData(w, h); im.data.set(px.subarray(0, w * h * 4)); for (let i = 3; i < im.data.length; i += 4) im.data[i] = 255; g.putImageData(im, 0, 0);
        } else { W.draw(cam, o); g.drawImage(gl, 0, 0); } url = cv.toDataURL('image/png'); }
      return { by, calls, tris, url };
    }, [S, H, process.env.SHOTS !== '0']);
    if (r.url) fs.writeFileSync(path.join(out, nm + '.png'), Buffer.from(r.url.split(',')[1], 'base64')); delete r.url;
    rows.push([nm, r]); console.log(nm.padEnd(14), String(r.calls).padStart(4), 'calls', (r.tris / 1000).toFixed(0).padStart(5) + 'k triangles  ', Object.entries(r.by).sort((a, b) => b[1][0] - a[1][0]).map(([k, v]) => k + ' ' + v[0] + '/' + (v[1] / 1000).toFixed(0) + 'k').join(', '));
  }
  fs.writeFileSync(path.join(out, 'cost.json'), JSON.stringify(Object.fromEntries(rows))); console.log(log.length ? 'CONSOLE PROBLEMS: ' + log.slice(0, 6).join('\n') : 'clean console'); await browser.close();
})().catch((e) => { console.log('FAILED', e.message.slice(0, 1500)); process.exit(1); });
