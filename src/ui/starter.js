// What happens before the game itself runs: the data starts coming in while the page is still being read, the title screen
// shows how far it has got, and if something cannot be fetched it says so and offers another go.
// The game is a function, window.TOPOFOFF: the one name the two scripts share. It is handed what the loader has (loader.js).
import { asset } from './vault.js';

const $ = (id) => document.getElementById(id), bar = $('s-bar'), word = $('s-word'), again = $('s-again'); let shown = -1;
const say = (t) => { if (word) word.textContent = t; };
const step = (u) => { const p = Math.min(100, Math.floor(u * 100)); if (p === shown) return; shown = p; if (bar) { bar.firstElementChild.style.width = p + '%'; bar.setAttribute('aria-valuenow', p); } say(p < 100 ? 'Loading ' + p + '%' : 'Setting the field'); };
const times = {}, mark = (n) => { times[n] = Math.round(performance.now()); }; mark('page');       // how the start went, in ms (tools/cachetest.js)
let ok; const here = new Promise((r) => { ok = r; });                       // main.js waits for this
function fail(t, retry) { say(t); if (bar) bar.classList.add('hidden'); if (again) { again.classList.remove('hidden'); again.onclick = () => { again.classList.add('hidden'); if (bar) bar.classList.remove('hidden'); shown = -1; retry(); }; } }
let voices = true, ground = 'standard'; try { const s = JSON.parse(localStorage.getItem('topofoff.settings') || '{}'); voices = !s.talk || s.talk === 'voice'; ground = s.ground || ground; } catch (e) { /* nothing saved */ }
function fetchAll() { step(0); asset.need(step, voices).then(() => { step(1); mark('data'); ok(); }).catch((e) => { if (window.console) console.warn(e.message); fail('Part of the game did not arrive. Check your connection.', () => { fetchAll(); getCode(); }); }); }
// the stands of the ground that comes first: sent for at once, but behind what the game cannot start without (main.js waits a moment for them)
const stands = () => { for (const id of ['asset-ground-' + ground, 'asset-tx-stand', 'asset-tx-stand_n']) asset.load(id).catch(() => null); };

// The code. On the web it is two files of the list, three.js and the game, kept in this browser like the data; in the single-file build
// both lie in the page.
let ran = false;
const put = (id) => { const t = asset.text(id); if (!t) return; const s = document.createElement('script'); s.textContent = t + '\n//# sourceURL=' + id + '.js'; document.head.appendChild(s); };
function run() {
  if (ran) return;
  if (!window.THREE) put('code-three'); if (!window.TOPOFOFF) put('code-game');
  if (!window.TOPOFOFF) { fail('The game did not arrive. Check your connection.', () => location.reload()); return; }
  if (!window.THREE) { fail('The 3D library did not arrive. Check your connection.', () => location.reload()); return; }
  ran = true; mark('code'); window.TOPOFOFF({ asset, mark, here, times });
}
const page = new Promise((r) => { if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', r); else r(); });
function getCode() { const web = asset.has('code-game'); Promise.all([page, web && asset.load('code-game'), web && asset.load('code-three').catch(() => null)]).then(run, () => {}); }       // (if it does not come, fetchAll says so)
fetchAll(); getCode(); stands();
