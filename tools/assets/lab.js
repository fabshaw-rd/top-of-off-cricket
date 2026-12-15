// A headless three.js "lab" for looking at and converting third-party models (FBX, OBJ, GLB).
// Local files are served to the page on a pretend origin; nothing here touches the network.
//   const { openLab } = require('./lab.js'); const lab = await openLab(w, h); await lab.page.evaluate(...)
const { chromium } = require('/opt/npm-tools/node_modules/playwright');
const fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '..', '..');
const TYPES = { '.js': 'application/javascript', '.html': 'text/html', '.png': 'image/png', '.jpg': 'image/jpeg', '.json': 'application/json', '.glb': 'model/gltf-binary' };
async function openLab(w, h, mounts) {
  mounts = Object.assign({ '/node_modules/': path.join(ROOT, 'node_modules') + '/' }, mounts || {});
  const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--no-sandbox'] });
  const page = await browser.newPage({ viewport: { width: w || 1200, height: h || 800 } });
  page.on('console', (m) => { const t = m.text(); if (/GL Driver/.test(t)) return; if (m.type() === 'error' || m.type() === 'warning' || process.env.LOG) console.log('[' + m.type() + ']', t.slice(0, 300)); });
  page.on('pageerror', (e) => console.log('[pageerror]', e.message, (e.stack || '').split('\n').slice(0, 3).join(' | ')));
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#8a93a0;overflow:hidden}canvas{display:block}</style>
<script type="importmap">{"imports":{"three":"/node_modules/three/build/three.module.js","three/addons/":"/node_modules/three/examples/jsm/"}}</script></head><body>
<script type="module">
import * as THREE from 'three';
import { FBXLoader } from 'three/addons/loaders/FBXLoader.js';
import { OBJLoader } from 'three/addons/loaders/OBJLoader.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js';
import * as BGU from 'three/addons/utils/BufferGeometryUtils.js';
import * as SkeletonUtils from 'three/addons/utils/SkeletonUtils.js';
Object.assign(window, { THREE, FBXLoader, OBJLoader, GLTFLoader, GLTFExporter, BGU, SkeletonUtils });
const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
renderer.setSize(innerWidth, innerHeight); document.body.appendChild(renderer.domElement);
const scene = new THREE.Scene(); scene.background = new THREE.Color('#8a93a0');
scene.add(new THREE.HemisphereLight('#ffffff', '#59636e', 2.0));
const sun = new THREE.DirectionalLight('#ffffff', 2.2); sun.position.set(3, 6, 4); scene.add(sun);
const camera = new THREE.PerspectiveCamera(35, innerWidth / innerHeight, 0.01, 5000);
Object.assign(window, { renderer, scene, camera });
window.look = (px, py, pz, tx, ty, tz, fov) => { camera.position.set(px, py, pz); camera.lookAt(tx, ty, tz); camera.fov = fov || 35; camera.updateProjectionMatrix(); renderer.render(scene, camera); };
window.fetchBuf = async (url) => (await fetch(url)).arrayBuffer();
window.describe = (root) => {
  const out = { meshes: [], bones: 0, anim: (root.animations || []).map((a) => a.name + ':' + a.duration.toFixed(2) + 's/' + a.tracks.length) };
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  out.box = [box.min.toArray().map((v) => +v.toFixed(3)), box.max.toArray().map((v) => +v.toFixed(3))];
  root.traverse((o) => {
    if (o.isBone) out.bones++;
    if (o.isMesh) {
      const g = o.geometry, mats = Array.isArray(o.material) ? o.material : [o.material];
      const b = new THREE.Box3().setFromObject(o);
      out.meshes.push({ name: o.name, skinned: !!o.isSkinnedMesh, verts: g.attributes.position.count, tris: (g.index ? g.index.count : g.attributes.position.count) / 3,
        attrs: Object.keys(g.attributes).join(','), groups: g.groups.length, morphs: Object.keys(g.morphAttributes || {}).length,
        mats: mats.map((m) => m.name + '/' + m.type + '/' + (m.color ? '#' + m.color.getHexString() : '') + (m.map ? '/map:' + (m.map.name || (m.map.image && m.map.image.src ? m.map.image.src.split('/').pop() : '?')) : '') + (m.transparent ? '/transparent' : '')),
        size: b.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)), centre: b.getCenter(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)) });
    }
  });
  return out;
};
window.ready = true;
</script></body></html>`;
  await page.route('http://local.test/**', (r) => {
    const u = new URL(r.request().url());
    const p = decodeURIComponent(u.pathname);
    if (p === '/' || p === '/index.html') return r.fulfill({ body: html, contentType: 'text/html' });
    for (const m of Object.keys(mounts)) {
      if (p.startsWith(m)) {
        const f = path.resolve(mounts[m], p.slice(m.length));
        if (!f.startsWith(path.resolve(mounts[m]))) break;
        if (fs.existsSync(f) && fs.statSync(f).isFile()) return r.fulfill({ body: fs.readFileSync(f), contentType: TYPES[path.extname(f).toLowerCase()] || 'application/octet-stream' });
      }
    }
    return r.fulfill({ status: 404, body: 'not found' });
  });
  await page.goto('http://local.test/');
  await page.waitForFunction('window.ready === true', null, { timeout: 30000 });
  return { browser, page };
}
module.exports = { openLab, ROOT };
