"""Where a second camera stands as the first one sees it, from what both of them saw and nothing else: how it is turned, which way it lies, both lenses, how far its
clock is out. cameras.py begins here. (Every pair of sightings of one thing at one moment has to lie on a line that those eight numbers give: Sampson's distance.)"""
import json, numpy as np, marks
from marks import ST, BAT, WORK, NT, B, believed, tick
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Rot
from scipy.interpolate import CubicSpline
W, H = 1280, 720
SIG = {11: 9, 12: 9, 13: 8, 14: 10, 15: 8, 16: 10, 23: 10, 24: 10, 25: 14, 26: 14, 27: 6, 28: 6, 0: 8, 7: 8, 8: 8, 31: 8, 32: 8, 29: 7, 30: 7}      # how far out the finder is, in pixels


def pairs(A, C):
    D = {v: json.load(open(WORK + '/%s.json' % v)) for v in (A, C)}; out = []
    def track(v, k): r = [(tick(v, n), *f['i'][k][:2], f['w'][k][3]) for n, f in zip(D[v]['names'], D[v]['frames']) if f and believed(v, tick(v, n), k)]; r = np.array(r).reshape(-1, 4); p = r[:, 1:3]; return r[:, 0], np.array([np.median(p[max(0, i - 2):i + 3], 0) for i in range(len(p))]).reshape(-1, 2), r[:, 3]
    for k, s in SIG.items():
        ta, pa, ca = track(A, k); tb, pb, cb = track(C, k)
        if len(ta) < 8 or len(tb) < 8: continue
        m = (tb > ta[0] + 2) & (tb < ta[-1] - 2); w = np.minimum(np.interp(tb[m], ta, ca), cb[m]); out.append((k, tb[m], pb[m], (lambda t, ta=ta, pa=pa: np.stack([np.interp(t, ta, pa[:, c]) for c in (0, 1)], -1)), s, np.where(w > .5, w, 0)))
    def bat(v, end): r = np.array([(tick(v, n), *q[2 * end:2 * end + 2]) for n, q in sorted(BAT[v].items()) if (q[4:] or (1, 1))[end] >= .4]).reshape(-1, 3); return r[:, 0], r[:, 1:]
    for end, nm in ((0, 'toe'), (1, 'top')):
        ta, pa = bat(A, end); tb, pb = bat(C, end)
        if len(ta) < 5 or len(tb) < 5: continue
        cs = CubicSpline(ta, pa); gap = np.array([np.min(np.abs(ta - t)) + np.diff(ta)[min(np.searchsorted(ta, t), len(ta) - 2)] * .25 for t in tb]); m = (tb > ta[0] + 2) & (tb < ta[-1] - 2) & (gap < 6); out.append((nm, tb[m], pb[m], cs, 3.0, np.ones(m.sum())))
    return out, [(ST[A][j], ST[C][j], 1.0) for j in range(9) if ST[A][j] and ST[C][j]] + [(p[A], p[C], p.get('w', 1.0)) for p in B.get('still', []) if A in p and C in p]


def essential(p):
    R = Rot.from_rotvec(p[:3]).as_matrix(); t = np.array([np.sin(p[3]) * np.cos(p[4]), np.sin(p[4]), np.cos(p[3]) * np.cos(p[4])]); E = np.array([[0, -t[2], t[1]], [t[2], 0, -t[0]], [-t[1], t[0], 0]]) @ R
    Ka, Kc = (np.array([[1 / f, 0, -W / 2 / f], [0, 1 / f, -H / 2 / f], [0, 0, 1]]) for f in (1000 * np.exp(p[5]), 1000 * np.exp(p[6]))); return Kc.T @ E @ Ka, R, t
def sampson(F, a, b): a = np.c_[a, np.ones(len(a))]; b = np.c_[b, np.ones(len(b))]; Fa, Fb = a @ F.T, b @ F; return np.sum(b * Fa, 1) / np.sqrt(Fa[:, 0] ** 2 + Fa[:, 1] ** 2 + Fb[:, 0] ** 2 + Fb[:, 1] ** 2)


def two(A, C, talk=True):
    """-> rotation vector, direction (length 1), lens of A, lens of C, clock of C"""
    P, still = pairs(A, C); sa, sb, sw = (np.array(x, float) for x in zip(*still)) if still else (np.zeros((0, 2)), np.zeros((0, 2)), np.zeros(0)); la, lc = (np.log(marks.V[v].get('lens', d) / 1000) for v, d in ((A, 870), (C, 1300)))
    def res(p):
        F = essential(p)[0]; r = [sampson(F, f(tb + p[7]), pb) / s * w / np.sqrt(max(1, len(tb) / 30)) for _, tb, pb, f, s, w in P] + ([sampson(F, sa, sb) / .7 * sw] if len(sa) else []); return np.concatenate(r + [[(p[5] - la) / .25, (p[6] - lc) / .4, p[7] / 1.0]])
    side = np.radians(marks.V[C].get('side', 75)); best = None              # about how far round he is seen from there: to the right of the first camera is more
    for yaw in (side - .35, side, side + .35):
        for tilt in (-.1, .15):
            R = Rot.from_euler('yx', [yaw, tilt]); t = np.array([0, 0, 5.]) - R.apply([0, 0, 4.5]); t /= np.linalg.norm(t); r = least_squares(res, np.r_[R.as_rotvec(), np.arctan2(t[0], t[2]), np.arcsin(t[1]), la, lc, 0], loss='soft_l1', f_scale=1.5, max_nfev=200)
            if best is None or r.cost < best.cost: best = r
    p = best.x; F, R, t = essential(p)
    if talk: print(C, 'as', A, 'sees it: turned %.1f deg, lenses %.0f %.0f, clock %.2f; out by (px)' % (np.degrees(np.linalg.norm(p[:3])), *(1000 * np.exp(p[5:7])), p[7]), ' '.join('%s %.1f' % (nm, np.median(np.abs(sampson(F, f(tb + p[7]), pb)))) for nm, tb, pb, f, s, w in P), 'still', np.round(sampson(F, sa, sb), 1).tolist() if len(sa) else '-')
    return p[:3], t, 1000 * np.exp(p[5]), 1000 * np.exp(p[6]), p[7], P


def middle(p3, t, fa, fc, clock, P):
    """The two ends of his legs' bones and his hips in 3D with the cameras one apart: what gives the true distance."""
    R = Rot.from_rotvec(p3).as_matrix(); Pa = np.diag([fa, fa, 1]) @ np.eye(3, 4); Pc = np.diag([fc, fc, 1]) @ np.c_[R, t]; o = np.array([W / 2, H / 2]); X = {}
    for nm, tb, pb, f, s, w in P:
        a, b = f(tb + clock) - o, pb - o; M = np.stack([a[:, :1] * Pa[2] - Pa[0], a[:, 1:] * Pa[2] - Pa[1], b[:, :1] * Pc[2] - Pc[0], b[:, 1:] * Pc[2] - Pc[1]], 1); v = np.linalg.svd(M)[2][:, -1]; X[nm] = (tb, v[:, :3] / v[:, 3:], w > 0)
    return X
def clock(A, C, R, t, fa, fc):
    """The two cameras known: how far out their clocks are, and everything both saw in 3D (as A has it)."""
    P, _ = pairs(A, C); E = np.array([[0, -t[2], t[1]], [t[2], 0, -t[0]], [-t[1], t[0], 0]]) @ R / np.linalg.norm(t); Ka, Kc = (np.array([[1 / f, 0, -W / 2 / f], [0, 1 / f, -H / 2 / f], [0, 0, 1]]) for f in (fa, fc)); F = Kc.T @ E @ Ka
    miss = lambda c: sum(np.sum(np.minimum(np.abs(sampson(F, f(tb + c), pb) / s), 3) * w) / np.sqrt(max(1, len(tb) / 30)) for _, tb, pb, f, s, w in P); cs = np.arange(-4, 4.01, .1); m = [miss(c) for c in cs]; c = float(cs[int(np.argmin(m))])
    print(C, 'clock %.1f; out by (px)' % c, ' '.join('%s %.1f' % (nm, np.median(np.abs(sampson(F, f(tb + c), pb)))) for nm, tb, pb, f, s, w in P)); return c, middle(Rot.from_matrix(R).as_rotvec(), t, fa, fc, c, P)
if __name__ == '__main__':
    for v in marks.VIEWS[1:]: two(marks.VIEWS[0], v)
