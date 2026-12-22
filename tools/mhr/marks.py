"""The 478 face points (found on pictures of both heads by MediaPipe) put back on the two surfaces: triangle and place in it."""
import numpy as np, json, base64, sys
import os; B = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data') + '/'; lm = np.load(B + 'lm.npz'); ms = json.load(open('/home/claude/scratch/bodies/meshes.json'))          # the two heads as they were photographed; tall, D, N = 0.36, 7.0, 1024
def get(n): return np.frombuffer(base64.b64decode(ms[n][0]), np.float32).reshape(-1, 3).astype(float), np.frombuffer(base64.b64decode(ms[n][1]), np.uint32).reshape(-1, 3).astype(int)
def cast(V, F, o, d):
    a, b, c = V[F[:, 0]], V[F[:, 1]], V[F[:, 2]]; e1, e2 = b - a, c - a; h = np.cross(d, e2); det = (e1 * h).sum(1); ok = np.abs(det) > 1e-14; f = np.where(ok, 1 / np.where(ok, det, 1), 0); s = o - a; u = f * (s * h).sum(1); q = np.cross(s, e1); v = f * (q * d).sum(1); t = f * (e2 * q).sum(1)
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0) & (det > 0)                          # front faces only
    if not hit.any(): return None
    k = np.where(hit)[0]; k = k[np.argmin(t[k])]; n = np.cross(e1[k], e2[k]); return k, np.array([1 - u[k] - v[k], u[k], v[k]]), -(n @ d) / np.linalg.norm(n)
out = {}
for n, cy in (('ours', 1.665), ('mhr_', 1.61)):
    V, F = get(n + '_easy') if n == 'ours' else get('mhr_easy'); keep = (V[F][:, :, 1] > cy - 0.25).all(1); Fk = F[keep]; kid = np.where(keep)[0]; R = {}
    for y in (0, -0.45, 0.45, -0.9, 0.9):
        p = lm['lm_%s_%s.png' % (n, y)]; c, s = np.cos(y), np.sin(y); Vr = V @ np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]).T
        for i in range(478):
            px = ((p[i, 0] / N) - 0.5) * tall / D, (0.5 - p[i, 1] / N) * tall / D; d = np.array([px[0], px[1], -1.0]); d /= np.linalg.norm(d); r = cast(Vr, Fk, np.array([0, cy, D]), d)
            if r: R[(y, i)] = (kid[r[0]], r[1], r[2])
    out[n] = R
pick = []
for i in range(468):
    best = None
    for y in (0, -0.45, 0.45, -0.9, 0.9):
        if (y, i) in out['ours'] and (y, i) in out['mhr_']:
            q = min(out['ours'][(y, i)][2], out['mhr_'][(y, i)][2]) + (0.12 if y == 0 else 0)
            if best is None or q > best[0]: best = (q, y)
    if best and best[0] > 0.45: a, b = out['ours'][(best[1], i)], out['mhr_'][(best[1], i)]; pick.append((i, a[0], a[1], b[0], b[1], best[0]))
np.savez(B + 'marks.npz', id=[p[0] for p in pick], ft=[p[1] for p in pick], fw=[p[2] for p in pick], mt=[p[3] for p in pick], mw=[p[4] for p in pick], q=[p[5] for p in pick]); print(len(pick), 'of 468')
