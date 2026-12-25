# from the side camera's frame to the pitch: +X the off side, +Y up, -Z towards the bowler, metres; the middle stump's foot at 0
import numpy as np
ki = {k: i for i, k in enumerate([0, 7, 8] + list(range(11, 33)))}
def world(z, scale=1.0):
    S = z['Xst'].reshape(3, 3, 3); X = z['X']                         # top, junction, foot  x  off, middle, leg
    up = np.sum(S[0] - S[2], 0); up /= np.linalg.norm(up); off = S[0, 0] - S[0, 2] + S[1, 0] - S[1, 2] + S[2, 0] - S[2, 2]; off -= up * np.dot(off, up); off /= np.linalg.norm(off); back = np.cross(off, up); R = np.stack([off, up, back])
    return R, S[2, 1], (X - S[2, 1]) @ R.T * scale, (S - S[2, 1]) @ R.T * scale
