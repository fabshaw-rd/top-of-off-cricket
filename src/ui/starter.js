// What happens before the game itself runs: the data starts coming in while the page is still being read, the title screen
// shows how far it has got, and if something cannot be fetched it says so and offers another go.
(function (CK) {
  'use strict';
  const $ = (id) => document.getElementById(id), bar = $('s-bar'), word = $('s-word'), again = $('s-again'); let shown = -1;
  const say = (t) => { if (word) word.textContent = t; };
  const step = (u) => { const p = Math.min(100, Math.floor(u * 100)); if (p === shown) return; shown = p; if (bar) { bar.firstElementChild.style.width = p + '%'; bar.setAttribute('aria-valuenow', p); } say(p < 100 ? 'Loading ' + p + '%' : 'Setting the field'); };
  const mark = CK.mark = (n) => { (CK.times = CK.times || {})[n] = Math.round(performance.now()); }; mark('page');       // how the start went, in ms (tools/cachetest.js)
  let ok; CK.here = new Promise((r) => { ok = r; });                          // main.js waits for this
  function fail(t, retry) { say(t); if (bar) bar.classList.add('hidden'); if (again) { again.classList.remove('hidden'); again.onclick = () => { again.classList.add('hidden'); if (bar) bar.classList.remove('hidden'); shown = -1; retry(); }; } }
  function fetchAll() { step(0); CK.asset.need(step).then(() => { step(1); mark('data'); ok(); }).catch((e) => { if (window.console) console.warn(e.message); fail('Part of the game did not arrive. Check your connection.', fetchAll); }); }
  fetchAll();

  // the 3D library normally arrives from its script tag; try the other allowed hosts if it did not
  const hosts = ['https://unpkg.com/three@0.159.0/build/three.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/three.js/0.159.0/three.min.js'];
  function run() {
    if (!window.TOPOFOFF) { fail('The game did not arrive. Check your connection.', () => location.reload()); return; }
    if (window.THREE) { mark('code'); window.TOPOFOFF(); return; }
    if (!hosts.length) { fail('The 3D library did not arrive. Check your connection.', () => location.reload()); return; }
    const s = document.createElement('script'); s.src = hosts.shift(); s.onload = s.onerror = run; document.head.appendChild(s);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', run); else run();
})(window.CK = window.CK || {});
