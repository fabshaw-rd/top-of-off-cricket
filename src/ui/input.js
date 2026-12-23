// Keyboard and touch. Held directions are polled; everything else is an action.

const keys = {};
const touchDir = { x: 0, y: 0 };
let handler = null, touchSeen = false;

const ACTIONS = {
  KeyS: 'main', Space: 'main', KeyD: 'loft', KeyA: 'defend', KeyW: 'sweep', KeyQ: 'step', KeyE: 'edit', Enter: 'confirm',
  KeyF: 'field', KeyC: 'camera', KeyV: 'talk', KeyX: 'sim', KeyR: 'review', KeyM: 'mute', KeyP: 'pause', Escape: 'pause', KeyH: 'help', KeyG: 'perf',
  Digit1: 'n1', Digit2: 'n2', Digit3: 'n3', Digit4: 'n4', Digit5: 'n5', Digit6: 'n6',
  Numpad1: 'n1', Numpad2: 'n2', Numpad3: 'n3', Numpad4: 'n4', Numpad5: 'n5', Numpad6: 'n6',
};
const HOLD = { ArrowLeft: 1, ArrowRight: 1, ArrowUp: 1, ArrowDown: 1, KeyI: 1, KeyJ: 1, KeyK: 1, KeyL: 1, ShiftLeft: 1, ShiftRight: 1, KeyZ: 1, Slash: 1, Period: 1 };
// the second player on the same keyboard: I J K L to aim, N play / bowl, U loft, O sweep, B block
const P2 = { KeyN: 'main', KeyU: 'loft', KeyO: 'sweep', KeyB: 'defend' };
// gamepads: the standard layout. A play, B sweep, X block, Y loft, LB field, RB review, back camera, start pause
const PAD = { 0: 'main', 1: 'sweep', 2: 'defend', 3: 'loft', 4: 'field', 5: 'review', 8: 'camera', 9: 'pause' };
const padFoot = [null, null]; let touchFoot = null;
const padDir = [{ x: 0, y: 0 }, { x: 0, y: 0 }], padPrev = [[], []];
let padsSeen = 0;

function fire(a, p) { if (handler) handler(a, p || 1); }

// Read the gamepads once a frame: directions are held, buttons fire on the way down.
function poll() {
  const gp = navigator.getGamepads ? navigator.getGamepads() : [];
  let n = 0;
  for (let i = 0; i < gp.length && n < 2; i++) {
    const g = gp[i];
    if (!g || !g.connected) continue;
    const p = n++, b = g.buttons, ax = g.axes;
    const on = (k) => !!(b[k] && (b[k].pressed || b[k].value > 0.5));
    let x = (on(15) ? 1 : 0) - (on(14) ? 1 : 0), y = (on(12) ? 1 : 0) - (on(13) ? 1 : 0);
    if (!x && !y && ax.length >= 2) { const X = ax[0], Y = -ax[1]; if (Math.hypot(X, Y) > 0.45) { const a = Math.round(Math.atan2(Y, X) / (Math.PI / 4)); x = Math.round(Math.cos(a * Math.PI / 4)); y = Math.round(Math.sin(a * Math.PI / 4)); } }
    padFoot[p] = on(6) ? 'back' : on(7) ? 'front' : null;                   // left trigger: back foot, right trigger: front foot
    const pd = padDir[p], was = pd.x || pd.y ? pd.x + ',' + pd.y : '';
    pd.x = x; pd.y = y;
    if ((x || y) && was !== x + ',' + y) fire('nav' + (y > 0 ? 'U' : y < 0 ? 'D' : x > 0 ? 'R' : 'L'), p + 1);
    for (const k in PAD) { const now = on(+k); if (now && !padPrev[p][k]) fire(PAD[k], p + 1); padPrev[p][k] = now; }
  }
  padsSeen = n;
}

// Keys that are the computer's or the browser's rather than the game's, for when any key will do
const NOT_ANY = /^(F\d+|Tab|Escape|Control|Alt|AltGraph|Meta|OS|Fn|ContextMenu|PrintScreen|Pause|Dead|Process|Unidentified|.*Lock|(Audio|Media|Browser|Launch|Brightness).*)$/;

// onAny: told of every key as it goes down, whatever it is for in the game. If it says true the press was for it, and that is that
function bind(onAction, onTouch, onAny) {
  handler = onAction;
  window.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'SELECT' || t.tagName === 'TEXTAREA')) return;
    if (HOLD[e.code]) keys[e.code] = true;                 // (held on through whatever else it does)
    if (onAny && ACTIONS[e.code] !== 'pause' && !NOT_ANY.test(e.key) && onAny(e.repeat)) { e.preventDefault(); return; }
    if (HOLD[e.code]) { e.preventDefault(); return; }
    if (P2[e.code] && Input.versus) { if (!e.repeat) fire(P2[e.code], 2); return; }
    const a = ACTIONS[e.code];
    if (!a) return;
    if (e.code === 'Space' || e.code === 'Enter') {
      // let a focused button take Enter/Space on menus and panels
      if (t && t.tagName === 'BUTTON' && !t.closest('#hud')) return;
      e.preventDefault();
    }
    if (e.repeat) return;
    fire(a);
  });
  window.addEventListener('keyup', (e) => { if (HOLD[e.code]) keys[e.code] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; touchDir.x = touchDir.y = 0; });

  // touch pad
  const pad = document.getElementById('t-pad'), act = document.getElementById('t-act');
  // the thumbstick: it comes to wherever the thumb lands, and reads eight ways
  const stick = document.getElementById('t-stick'), knob = document.getElementById('t-knob');
  let sp = null;
  const R = 46;
  const setDir = (dx, dy) => {
    const m = Math.hypot(dx, dy);
    if (m < R * 0.32) { touchDir.x = touchDir.y = 0; }
    else { const a = Math.atan2(-dy, dx), k = Math.round(a / (Math.PI / 4)); touchDir.x = Math.round(Math.cos(k * Math.PI / 4)); touchDir.y = Math.round(Math.sin(k * Math.PI / 4)); }
    const c = Math.min(1, R / (m || 1));
    knob.style.transform = 'translate(' + (dx * c) + 'px,' + (dy * c) + 'px)';
  };
  pad.addEventListener('pointerdown', (e) => {
    e.preventDefault(); try { pad.setPointerCapture(e.pointerId); } catch (err) { /* synthetic pointer */ }
    const r = pad.getBoundingClientRect(), w = stick.offsetWidth;
    sp = { id: e.pointerId, x: e.clientX, y: e.clientY };
    stick.style.left = (e.clientX - r.left - w / 2) + 'px'; stick.style.top = (e.clientY - r.top - w / 2) + 'px'; stick.style.bottom = 'auto';
    stick.classList.add('live'); setDir(0, 0);
  });
  pad.addEventListener('pointermove', (e) => { if (sp && e.pointerId === sp.id) setDir(e.clientX - sp.x, e.clientY - sp.y); });
  const up = (e) => {
    if (!sp || e.pointerId !== sp.id) return;
    sp = null; touchDir.x = touchDir.y = 0; knob.style.transform = '';
    stick.classList.remove('live'); stick.style.left = ''; stick.style.top = ''; stick.style.bottom = '';
  };
  pad.addEventListener('pointerup', up); pad.addEventListener('pointercancel', up);
  act.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    e.preventDefault();
    b.classList.add('down'); setTimeout(() => b.classList.remove('down'), 140);
    fire(b.dataset.a);
  });
  window.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'touch' && !touchSeen) { touchSeen = true; if (onTouch) onTouch(); }
  }, true);
  window.addEventListener('contextmenu', (e) => { if (touchSeen) e.preventDefault(); });
}

// Held direction: x right is +1, y up is +1. p: which player (1 or 2)
function dir(p) {
  if (p === 2) {
    let x = (keys.KeyL ? 1 : 0) - (keys.KeyJ ? 1 : 0), y = (keys.KeyI ? 1 : 0) - (keys.KeyK ? 1 : 0);
    if (!x && !y) { x = padDir[1].x; y = padDir[1].y; }
    return { x, y };
  }
  let x = (keys.ArrowRight ? 1 : 0) - (keys.ArrowLeft ? 1 : 0);
  let y = (keys.ArrowUp ? 1 : 0) - (keys.ArrowDown ? 1 : 0);
  if (!x && !y) { x = touchDir.x; y = touchDir.y; }
  if (!x && !y) { x = padDir[0].x; y = padDir[0].y; }
  return { x, y };
}

// Which foot he has asked to play off, if any. Shift: back, Z: front (second player: . and /); on a phone, a button.
function foot(p) {
  if (p === 2) return keys.Period ? 'back' : keys.Slash ? 'front' : padFoot[1];
  return keys.ShiftLeft || keys.ShiftRight ? 'back' : keys.KeyZ ? 'front' : padFoot[0] || touchFoot;
}
// The bowler is being asked for something extra, for as long as it is held: Shift or Z (second player: . or /), either trigger; on a
// phone the button stays down until the ball is bowled.
let touchEffort = false;
const effort = (p) => (p === 2 ? !!(keys.Period || keys.Slash || padFoot[1]) : !!(keys.ShiftLeft || keys.ShiftRight || keys.KeyZ || padFoot[0] || touchEffort));
export const Input = { bind, dir, poll, foot, effort, setTouchEffort(on) { touchEffort = !!on; }, get touchEffort() { return touchEffort; }, setTouchFoot(f) { touchFoot = f; }, get touchFoot() { return touchFoot; }, versus: false, get touch() { return touchSeen; }, get pads() { return padsSeen; } };
