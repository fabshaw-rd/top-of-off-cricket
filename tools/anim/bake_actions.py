#!/usr/bin/env python3
"""Takes the bowlers' ground covered (metres, relative to the moment of release) out of the captured actions, so the
simulation can move each man exactly as his feet do. Writes src/core/actions.js.  python3 -I tools/anim/bake_actions.py"""
import json, base64, os, re
import numpy as np
root = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
j = json.load(open(os.path.join(root, 'tools/cooked/clips.json')))
KEY = {'fast': 'RightArmFastBowler', 'medium': 'RightArmMediumFastBowler', 'offspin': 'RightArmOffSpinner', 'legspin': 'RightArmLegSpinner'}
# the frame at which the ball leaves the hand: just past the top, the hand moving fastest and starting down
REL = {'fast': 133.0, 'medium': 120.05, 'offspin': 50.0, 'legspin': 70.35}
# measured on the game's own figure at that frame (scratch tool: palms from the middle of the hips; feet on the ground).
# palm: x to his left, y up, z ahead. foot: how far the planted front ankle is ahead of the hips. drop: the captures were
# solved on a taller pair of legs and leave these men this far off the grass.
PALM = {'fast': [0.00, 2.00, 0.41], 'medium': [0.06, 1.98, 0.45], 'offspin': [-0.18, 1.99, 0.27], 'legspin': [-0.16, 1.92, 0.26]}
FOOT = {'fast': 0.26, 'medium': 0.26, 'offspin': 0.09, 'legspin': 0.41}
DROP = {'fast': 0.18, 'medium': 0.18, 'offspin': 0.145, 'legspin': 0.165}
# the last honest frame of each: from there the captures were eased off to a standstill, which nobody running at six metres a second does. The game
# takes his run on from it (sim.js, pullUp)
END = {'fast': 150.0, 'medium': 137.0, 'offspin': 62.0, 'legspin': 88.5}
LINE = -8.84 - 0.12                                      # the ankle lands just behind the popping crease
out = {}
for k, name in KEY.items():
    c = j['clips'][name]; p = np.frombuffer(base64.b64decode(c['hips']), 'f4').reshape(-1, 3)
    z = p[:, 2].astype(float); w = np.exp(-0.5 * (np.arange(-3, 4) / 1.0) ** 2); w /= w.sum()
    z = np.convolve(np.pad(z, 3, mode='reflect', reflect_type='odd'), w, 'valid'); z = np.maximum.accumulate(z) * 0.965
    zr = np.interp(REL[k], np.arange(len(z)), z)
    out[k] = {'rel': REL[k], 'end': END[k], 'z': [round(float(v - zr), 3) for v in z], 'palm': PALM[k], 'hip': round(LINE - FOOT[k], 3), 'drop': DROP[k], 'clip': name}
path = os.path.join(root, 'src/core/actions.js'); js = open(path).read()          # the numbers are put into the module; the rest of it is written by hand
js, n = re.subn(r'^const A = \{.*\};$', lambda m: 'const A = ' + json.dumps(out, separators=(',', ':')) + ';', js, flags=re.M); assert n == 1, 'src/core/actions.js has no line for them'
open(path, 'w').write(js)
for k in out: print(k, 'rel', out[k]['rel'], 'end', out[k]['end'], 'start', out[k]['z'][0], 'n', len(out[k]['z']))
