"""Which square drive from behind (A) and which from the side (B) were played most alike (see square_cameras.py): B's clock may run a little unevenly, and his man may be moved as a whole by a few centimetres"""
import os
WORK = os.environ.get('FILM_WORK', 'work')
import json, numpy as np, sys
from scipy.spatial.transform import Rotation as Rot
from scipy.optimize import least_squares
C = json.load(open(WORK + '/cams.json')); D = {v: json.load(open(WORK + '/%s.json' % v)) for v in 'AB'}; at = {v: {n: f for n, f in zip(D[v]['names'], D[v]['frames'])} for v in 'AB'}
HIT = {'A': [3461.7, 3559.2, 3657.3, 3871.5, 3954.6], 'B': [4256.2, 4343.7, 4435.6, 4532.5, 4630.5]}
K = [0, 7, 8, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32]; W = np.array([1, 1, 1, 1, 1, .8, .8, 1, 1, .7, .7, .4, .4, 1.3, 1.3, 1, 1])
def cam(v): c = np.array(C[v]); R = Rot.from_rotvec(c[:3]).as_matrix(); return R, -R.T @ c[3:6], 1000 * np.exp(c[6])
Ra, oa, fa = cam('A'); Rb, ob, fb = cam('B')
def rays(v, h):
    R, o, f = cam(v); T = np.arange(-30, 31); P = np.array([[at[v][int(round(h)) + t]['i'][k][:2] for k in K] for t in T], float); from scipy.ndimage import median_filter; P = median_filter(P, (3, 1, 1)); t = (T + round(h) - h) / 30.0; d = np.concatenate([(P - [640, 360]) / f, np.ones(P.shape[:2] + (1,))], -1) @ R; return t, d / np.linalg.norm(d, axis=-1, keepdims=True)
def gap(da, db, off):      # how far two rays miss each other, metres
    n = np.cross(da, db); n /= np.maximum(1e-6, np.linalg.norm(n, axis=-1, keepdims=True)); return np.abs(np.sum((ob + off - oa) * n, -1))
RA, RB = [rays('A', h) for h in HIT['A']], [rays('B', h) for h in HIT['B']]; out = []
grid = np.arange(-.75, .76, 1 / 30)
def between(t, d, q): i = np.clip(np.searchsorted(t, q) - 1, 0, len(t) - 2); u = ((q - t[i]) / (t[i + 1] - t[i]))[:, None, None]; e = d[i] * (1 - u) + d[i + 1] * u; return e / np.linalg.norm(e, axis=-1, keepdims=True)
def match(a, b):
    ta, da = RA[a]; tb, db = RB[b]; A = between(ta, da, grid); shifts = np.arange(-.20, .201, 1 / 60); off = np.zeros(3)
    for it in range(4):
        E = np.stack([np.minimum(gap(A, between(tb, db, np.clip(grid + s, tb[0], tb[-1])), off), .25) @ W / W.sum() for s in shifts], 1)             # time x shift
        # a smooth way through: the clock may drift by little
        n, m = E.shape; best = E.copy() + .02 * np.abs(shifts)[None]; frm = np.zeros((n, m), int); pen = (.6 * np.abs(np.subtract.outer(np.arange(m), np.arange(m))) / m) + 9 * (np.abs(np.subtract.outer(np.arange(m), np.arange(m))) > 1)
        for i in range(1, n): c = best[i - 1][None] + pen; frm[i] = c.argmin(1); best[i] += c.min(1)
        j = best[-1].argmin(); path = [j]
        for i in range(n - 1, 0, -1): j = frm[i, j]; path.append(j)
        sh = shifts[np.array(path[::-1])]; B = between(tb, db, np.clip(grid + sh, tb[0], tb[-1]))
        def r(o): n_ = np.cross(A, B); n_ /= np.maximum(1e-6, np.linalg.norm(n_, axis=-1, keepdims=True)); return np.concatenate([(np.sum((ob + o - oa) * n_, -1) * W).ravel() / .03, o / .15])
        off = least_squares(r, np.clip(off, [-.039, -.019, -.099], [.039, .019, .099]), loss='soft_l1', bounds=([-.04, -.02, -.10], [.04, .02, .10])).x
    g = gap(A, B, off); return g, sh, off
if __name__ == '__main__':
    print('median and mean miss (cm) over all points and moments; the shift of the clock from beginning to end (s); how B\'s man is moved')
    for a in range(5):
        for b in range(5):
            g, sh, off = match(a, b); print('A%d B%d  %.1f %.1f' % (a + 1, b + 1, 100 * np.median(g), 100 * np.minimum(g, .25).mean()), 'clock', np.round(sh[::9], 3).tolist(), 'moved', np.round(off, 2).tolist())
