#!/usr/bin/env python3
"""Takes the bowlers' ground covered (metres, relative to the moment of release) out of the captured actions, so the
simulation can move each man exactly as his feet do. Writes src/core/actions.js.  python3 -I tools/anim/bake_actions.py"""
import json, base64, os
import numpy as np
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
j = json.load(open(os.path.join(root, 'tools/cooked/clips.json')))
KEY = {'fast': 'RightArmFastBowler', 'medium': 'RightArmMediumFastBowler', 'offspin': 'RightArmOffSpinner', 'legspin': 'RightArmLegSpinner'}
# the frame at which the ball leaves the hand: just past the top, the hand moving fastest and starting down
REL = {'fast': 133.0, 'medium': 120.05, 'offspin': 50.0, 'legspin': 70.35}
# measured on the game's own figure at that frame (scratch tool: palms from the middle of the hips; feet on the ground).
# palm: x to his left, y up, z ahead. foot: how far the planted front ankle is ahead of the hips. drop: the captures were
# solved on a taller pair of legs and leave these men this far off the grass.
PALM = {'fast': [0.08, 2.03, 0.37], 'medium': [0.16, 2.02, 0.40], 'offspin': [-0.13, 2.03, 0.18], 'legspin': [-0.11, 1.97, 0.28]}
FOOT = {'fast': 0.26, 'medium': 0.26, 'offspin': 0.09, 'legspin': 0.41}
DROP = {'fast': 0.18, 'medium': 0.18, 'offspin': 0.145, 'legspin': 0.165}
LINE = -8.84 - 0.12                                      # the ankle lands just behind the popping crease
out = {}
for k, name in KEY.items():
    c = j['clips'][name]; p = np.frombuffer(base64.b64decode(c['hips']), 'f4').reshape(-1, 3)
    z = p[:, 2].astype(float); w = np.exp(-0.5 * (np.arange(-3, 4) / 1.0) ** 2); w /= w.sum()
    z = np.convolve(np.pad(z, 3, mode='reflect', reflect_type='odd'), w, 'valid'); z = np.maximum.accumulate(z) * 0.965
    zr = np.interp(REL[k], np.arange(len(z)), z)
    out[k] = {'rel': REL[k], 'z': [round(float(v - zr), 3) for v in z], 'palm': PALM[k], 'hip': round(LINE - FOOT[k], 3), 'drop': DROP[k], 'clip': name}
js = """// Made by tools/anim/bake_actions.py: how far each kind of bowler has come at every captured frame (30 a second), measured
// from where he is when he lets the ball go, and where his hand is at that moment. The simulation moves him by this and the
// view plays the same frames, so his feet do not slide and the ball leaves from his fingers.
(function (CK) {
  'use strict';
  const A = %s;
  const FPS = 30, EASE = 0.8;
  const of = (type) => A[type] || A.medium;
  // The captured run is already at speed, so he winds up to it over the first part of the run-up. Returns seconds of
  // clip relative to the release (negative before it) for a run-up `tp` seconds old that lasts `Trun`.
  function clipTime(tp, Trun) {
    if (tp >= EASE) return tp - Trun;
    const x = Math.max(0, tp) / EASE;
    return EASE - Trun - EASE * (0.3 * (1 - x) + 0.7 * (0.5 - x * x * x + 0.5 * x * x * x * x));
  }
  function travel(type, tc) {                       // metres from the release point at clip time tc
    const a = of(type), z = a.z, f = a.rel + tc * FPS, n = z.length - 1;
    if (f <= 0) return z[0] + f * (z[3] - z[0]) / 3;
    if (f >= n) return z[n];
    const i = Math.floor(f); return z[i] + (z[i + 1] - z[i]) * (f - i);
  }
  CK.actions = { of, clipTime, travel, FPS, after: (type) => (of(type).z.length - 1 - of(type).rel) / FPS };
})(typeof globalThis !== 'undefined' ? (globalThis.CK = globalThis.CK || {}) : (window.CK = window.CK || {}));
""" % json.dumps(out, separators=(',', ':'))
open(os.path.join(root, 'src/core/actions.js'), 'w').write(js)
for k in out: print(k, 'rel', out[k]['rel'], 'start', out[k]['z'][0], 'end', out[k]['z'][-1], 'n', len(out[k]['z']))
