"""The second half of check_film.js: what came out of the film, against what was done."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import pose_clip as C, mocap as M
d = sys.argv[1]; cut = float(sys.argv[2]) if len(sys.argv) > 2 else 7.0; T = np.array(json.load(open(os.path.join(d, 'truth.json')))); J = M.J; W = [J[s + n] for s in ('Left', 'Right') for n in ('Arm', 'ForeArm', 'Hand', 'UpLeg', 'Leg', 'Foot')]
ang = lambda P, a, b, c: np.degrees(np.arccos(np.clip(np.sum(C.unit(P[:, a] - P[:, b]) * C.unit(P[:, c] - P[:, b]), -1), -1, 1)))
for what, files in (('side camera alone', ['cam0.json']), ('front camera alone', ['cam1.json']), ('both together', ['cam0.json', 'cam1.json'])):
    P, R, rest, info = C.clip_of([os.path.join(d, f) for f in files], height=1.80, cut=cut, face=None, lens=C.LENS); P = P[:, W]; s = int(round(info['start'] * 30)); n = min(len(P), len(T) - s); P, t = P[:n], T[s:s + n]; mid = lambda Q: (Q[:, 3] + Q[:, 9])[:, None] / 2; p, q = P - mid(P), t - mid(t)
    rot, _ = Rot.align_vectors(q.reshape(-1, 3), p.reshape(-1, 3)); p = rot.apply(p.reshape(-1, 3)).reshape(p.shape); e = np.linalg.norm(p - q, axis=-1) * 100
    go = rot.apply(mid(P)[-1, 0] - mid(P)[0, 0]); real = mid(t)[-1, 0] - mid(t)[0, 0]; k = [np.abs(ang(P, *x) - ang(t, *x)) for x in ((3, 4, 5), (9, 10, 11), (0, 1, 2), (6, 7, 8))]
    print('%-20s joints out by %4.1f cm (nine in ten under %4.1f): hips and knees %4.1f, feet %4.1f, elbows %4.1f, hands %4.1f | knee bend out by %4.1f deg, elbow %4.1f | he covered %.2f m of %.2f'
          % (what, np.median(e), np.percentile(e, 90), np.median(e[:, [3, 4, 9, 10]]), np.median(e[:, [5, 11]]), np.median(e[:, [1, 7]]), np.median(e[:, [2, 8]]), np.median(np.concatenate(k[:2])), np.median(np.concatenate(k[2:])), np.hypot(go[0], go[2]), np.hypot(real[0], real[2])))
