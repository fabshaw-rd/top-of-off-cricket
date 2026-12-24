#!/usr/bin/env python3
"""A walk and a jog: one whole stride of a real man each, going round. Written into tools/cooked/clips.json as `walk` and `jog`.

From Carnegie Mellon's motion library (mocap.cs.cmu.edu), which may be used in games that are sold: subject 39, an easy, upright walk with the
arms swinging, and subject 35 at the pace of a man going after a ball he will get to anyway. He is on the spot in it (the game moves him), so his
feet have to go back under him just as fast as the ground does or he skates. tools/truth.js measures that on the game's own man, and
NATURAL in src/view/view.js says it.
  python3 -I tools/anim/make_gait.py <folder of .bvh files>      39_01 35_18    then: node tools/cook/pack_bin.js clips"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import mocap as M
import bvh_clip as B

J = M.J
#         what it is taken from, between what times (seconds) a whole stride lies, and how far (metres) its hips come down so that the boots of
#         the game's man, whose legs are not quite the same, are on the grass
GAITS = {'walk': ('39_01', 0.80, 1.35, 0.022), 'jog': ('35_18', 0.55, 0.95, 0.0)}


def gait(folder, name, src, least, most, down, out=None):
    P, R, P0, fps = B.capture(os.path.join(folder, src + '.bvh')); P, R = M.low_pass(P, fps, 8), M.smooth_turns(R, fps, 8)
    d = P[-1, 0] - P[0, 0]; P, R = M.turned(P, R, -np.arctan2(d[0], d[2])); P, R, slid = M.lock_feet(P, R, fps); speed = (P[-1, 0, 2] - P[0, 0, 2]) / (len(P) - 1) * fps
    # the stretch after which he is most nearly back where he began: every joint, on the spot
    X = P - P[:, :1] * [1, 0, 1]; best = (1e9, 0, 0); lo, hi = int(least * fps), int(most * fps)
    for a in range(int(0.12 * fps), len(P) - lo - int(0.1 * fps)):
        for n in range(lo, min(hi, len(P) - a - int(0.1 * fps))):
            e = np.sqrt(np.mean(np.sum((X[a + n] - X[a]) ** 2, -1))) + 0.02 * np.sqrt(np.mean(np.sum(((X[a + n + 2] - X[a + n - 2]) - (X[a + 2] - X[a - 2])) ** 2, -1))) * fps / 4
            if e < best[0]: best = (e, a, n)
    e, a, n = best; T = n / fps; m = int(round(T * M.FPS)); t = a + np.arange(m + 1) * n / m; i = np.floor(t).astype(int); u = (t - i)[:, None, None]
    p = P[i] * (1 - u) + P[i + 1] * u; q = M.even(R); q = q[i] * (1 - u) + q[i + 1] * u; q /= np.linalg.norm(q, axis=-1, keepdims=True)
    p[:, :, 2] -= (np.arange(m + 1) / m * (p[-1, 0, 2] - p[0, 0, 2]) + p[0, 0, 2])[:, None]; p[:, :, 0] -= (np.arange(m + 1) / m * (p[-1, 0, 0] - p[0, 0, 0]) + p[0, 0, 0])[:, None]
    # and what is still missing at the join, given back a little all the way round
    w = np.arange(m + 1) / m; end = Rot.from_quat(q[-1]) * Rot.from_quat(q[0]).inv(); v = end.as_rotvec()
    for k in range(m + 1): q[k] = (Rot.from_rotvec(-v * w[k]) * Rot.from_quat(q[k])).as_quat()
    p[:, 0, 1] -= w * (p[-1, 0, 1] - p[0, 0, 1]) + down; p[:, 0, 0] -= np.mean(p[:-1, 0, 0])
    # how he carries his shoulders as he goes: what the game's man, who was made with his arms hanging, counts his own from (square.js, atEase)
    def ease(s):
        l = Rot.from_quat(q[:-1, J['Spine2']]).inv() * Rot.from_quat(q[:-1, J[s + 'Shoulder']]); return l.as_rotvec().mean(0)
    l, r = ease('Left'), ease('Right'); v = np.array([(l[0] + r[0]) / 2, (l[1] - r[1]) / 2, (l[2] - r[2]) / 2]); at = lambda v: [round(float(x), 5) for x in Rot.from_rotvec(v).as_quat()]
    clip = M.cooked(p, q, P0, loop=True); clip['ease'] = {'L': at(v), 'R': at(v * [1, -1, -1])}; M.put(name, clip, out); print(name, src, m + 1, 'frames; one stride in %.2f s at %.2f m/s, hips at %.2f m; the join was out by %.1f cm; planted feet had slid %.1f cm' % (T, speed, P0[0, 1], e * 100, slid * 100))


if __name__ == '__main__':
    for name, v in GAITS.items(): gait(sys.argv[1], name, *v, *sys.argv[2:])
