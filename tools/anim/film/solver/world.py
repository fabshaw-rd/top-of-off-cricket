# from the first camera's frame to the pitch: +X the off side, +Y up, -Z towards the bowler, metres; the middle stump's foot at 0
import numpy as np, marks
ki = {k: i for i, k in enumerate([0, 7, 8] + list(range(11, 33)))}
def turn(r):
    th = np.sqrt(np.sum(r * r) + 1e-16); k = r / th; K = np.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); return np.eye(3) + np.sin(th) * K + (1 - np.cos(th)) * K @ K
def world(z, scale=1.0):
    if marks.CAMS is not None: return np.eye(3), np.zeros(3), z['X'], z['Xst']
    S = z['Xst'][:9].reshape(3, 3, 3); X = z['X']; seen = np.array([sum(bool(marks.ST[v][j]) for v in marks.VIEWS) >= 2 for j in range(9)]).reshape(3, 3); mean = lambda A, w: np.sum(A * w[..., None], tuple(range(A.ndim - 1))) / w.sum()               # top, junction, foot  x  off, middle, leg
    still = marks.B.get('still', []); low = [z['Xst'][9 + j] for j, p in enumerate(still) if p.get('ground') and sum(v in p for v in marks.VIEWS) >= 2]
    if seen.all(): up = np.sum(S[0] - S[2], 0); off = S[0, 0] - S[0, 2] + S[1, 0] - S[1, 2] + S[2, 0] - S[2, 2]; mid = S[2, 1]
    else:                                                     # stumps are upright and stand in a row; the ground is where the things on it are
        lo = 2 if seen[2].any() else 1; both = seen[0] & seen[lo]; up = mean(S[0] - S[lo], both * 1.0); up /= np.linalg.norm(up); rows = [r for r in range(3) if seen[r, 0] and seen[r, 2]]
        if rows: off = sum(S[r, 0] - S[r, 2] for r in rows)
        else: v = next(v for v in marks.VIEWS if marks.LEVEL[v]); c = z['cams'][marks.VIEWS.index(v)]; R0 = turn(c[:3]); f = 1000 * np.exp(c[6]); eye = -R0.T @ c[3:6]; foot = S[lo][both][0]; hit = lambda p: (lambda d: eye + d * np.dot(foot - eye, up) / np.dot(d, up))(R0.T @ np.array([(p[0] - 640) / f, (p[1] - 360) / f, 1.0])); off = hit(marks.LEVEL[v][0]) - hit(marks.LEVEL[v][1])
        if len(low) >= 4: G = np.array(low); n = np.linalg.svd(G - G.mean(0))[2][2]; n = n * np.sign(np.dot(n, up)); print('the wicket leans %.1f deg from the ground\'s upright' % np.degrees(np.arccos(min(1, np.dot(n, up))))); up = n                       # the ground itself, where enough of it is known
        off -= up * np.dot(off, up); off /= np.linalg.norm(off); one = mean(np.stack([S[lo, j] + off * .114 * (j - 1) for j in range(3)]), both * 1.0); mid = one + up * (np.median([np.dot(p - one, up) for p in low]) if low else 0.0)
    up = up / np.linalg.norm(up); off = off - up * np.dot(off, up); off /= np.linalg.norm(off); R = np.stack([off, up, np.cross(off, up)]); return R, mid, (X - mid) @ R.T * scale, (z['Xst'] - mid) @ R.T * scale
if __name__ == '__main__':
    import sys
    z = np.load(marks.WORK + '/ba.npz'); R, mid, X, S = world(z, 1.012); print('stumps (m; the off side, up, away from the bowler)'); print(np.round(S[:9], 3)); print('still'); print(np.round(S[9:], 3)); t = [10, 40, 70, 90, 110, 140]; print('ticks', t); [print(k, np.round(X[t][:, ki[k]], 2).tolist()) for k in (31, 32, 29, 30, 23, 24, 11, 12, 0)]
