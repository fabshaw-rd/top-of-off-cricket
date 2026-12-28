"""The back boot of the filmed front-foot strokes, kept where he stands on it.

    python3 -I tools/anim/film/pins.py          into tools/cooked/clips.json, after to_clip.py and before arms.js (run twice it changes nothing more)

In the films it is dragged along the ground after him, or taken a step forward without the films showing that it leaves the ground. Seen close to, that is a boot that
skates. Here it stays put on the ball of the foot, and the heel comes up as far as it has to for the leg to reach; and where he does take a step with it, it goes through the air."""
import sys, json, os, base64, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..'))
from scipy.spatial.transform import Rotation as Rot
import mocap as M, to_clip as TC, made as K
P0, unit, smooth = TC.P0, TC.unit, TC.smooth
# from: the last moment (seconds from contact) at which it still is as in the film. steps: when he takes one with it, from and to, and he stands where the film has him at the end of it
PINS = {'bat_driveF': dict(at=-.15), 'bat_driveF_2': dict(at=-.15), 'bat_defendF': dict(at=-.15), 'bat_driveF_3': dict(at=-.15, step=(.15, .42), up=.045)}


def pin(name, S):
    j = json.load(open(M.COOKED)); c = j['clips'][name]; f = K.Film(name); t = f.t; E = 'Right'; n = len(t); l1, l2 = K.l1, K.l2; i0 = int(np.argmin(np.abs(t - S['at']))); toe = f.toe['R'].copy(); q = f.R[E + 'Foot']; fw = q.apply([0, 0, 1.0]); yaw = np.unwrap(np.arctan2(fw[:, 0], fw[:, 2])); pit = np.maximum(0, -np.arcsin(np.clip(fw[:, 1], -1, 1)))
    a = np.array([toe[i0, 0], P0[E + 'ToeBase'][1], toe[i0, 2]]); new = toe.copy(); new[i0:] = a
    if 'step' in S:
        s0, s1 = S['step']; i1 = int(np.argmin(np.abs(t - s1))); b = np.median(toe[i1:], axis=0); b[1] = a[1]; u = np.clip((t - s0) / (s1 - s0), 0, 1); w = (u ** 3 * (10 - 15 * u + 6 * u * u))[:, None]; new[i0:] = (a + (b - a) * w + np.array([0, 1.0, 0]) * (S['up'] * np.sin(np.pi * u))[:, None])[i0:]
    w = smooth((t - t[i0] + .06) / .06)[:, None]; new = toe * (1 - w) + new * w; hip = f.H + f.R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips']); off = P0[E + 'ToeBase'] - P0[E + 'Foot']; need = pit.copy()
    yw = M.low_pass(np.where(t < t[i0], yaw, yaw[i0] + np.clip(yaw - yaw[i0], -.5, .9))[:, None], K.FPS, 6)[:, 0]
    for i in range(i0, n):
        while need[i] < np.radians(64) and np.linalg.norm(new[i] - Rot.from_euler('YX', [yw[i], need[i]]).apply(off) - hip[i]) > .985 * (l1 + l2): need[i] += np.radians(1)
    need = np.maximum(M.low_pass(need[:, None], K.FPS, 5)[:, 0], 0); qf = Rot.from_euler('YX', np.c_[yw, need]); mix = w[:, 0]; d = (q.inv() * qf).as_rotvec(); qf = q * Rot.from_rotvec(d * mix[:, None])
    # (on the tip of his toes, and still too far: then it does come after him, by so much)
    for i in range(i0, n):
        for _ in range(12):
            v = new[i] - qf[i].apply(off) - hip[i]; m = np.linalg.norm(v) - .985 * (l1 + l2)
            if m <= 0: break
            h = -v * [1, 0, 1]; new[i] += h / np.linalg.norm(h) * m * 1.2
    new[i0:] = np.where(new[i0:, 1:2] < P0[E + 'ToeBase'][1] + .001, np.c_[M.low_pass(new[:, [0]], K.FPS, 5), new[:, 1], M.low_pass(new[:, [2]], K.FPS, 5)][i0:], new[i0:])
    ank = new - qf.apply(off); d = ank - hip; L = np.linalg.norm(d, axis=1); over = max(0, (L - .998 * (l1 + l2)).max()); L = np.minimum(L, .998 * (l1 + l2)); d = unit(d); pole = f.pole['R']; pole = unit(pole - d * np.sum(pole * d, 1, keepdims=True)); x = (l1 * l1 - l2 * l2 + L * L) / (2 * L); knee = hip + d * x[:, None] + pole * np.sqrt(np.maximum(0, l1 * l1 - x * x))[:, None]
    R = {}
    for k, v in ((E + 'UpLeg', knee - hip), (E + 'Leg', hip + d * L[:, None] - knee)): R[k] = TC.between(f.R[k].apply([0, -1.0, 0]), v) * f.R[k]
    R[E + 'Foot'] = qf; fw = qf.apply([0, 0, 1.0]); up = np.clip(-np.arcsin(np.clip(fw[:, 1], -1, 1)), 0, np.radians(55)) * (1 - smooth((new[:, 1] - P0[E + 'ToeBase'][1]) / .06)); R[E + 'ToeBase'] = Rot.from_rotvec(-unit(np.cross([0, 1.0, 0], fw)) * up[:, None]) * qf
    Q = np.frombuffer(base64.b64decode(c['q']), '<i2').reshape(n, len(c['bones']), 4).copy()
    for k, v in R.items():
        b = c['bones'].index('mixamorig' + k); old = Q[:, b] / 32767.0; nq = v.as_quat(); nq *= np.sign(np.sum(nq * old, 1, keepdims=True)) + (np.sum(nq * old, 1, keepdims=True) == 0); m = t >= t[i0] - .07; Q[m, b] = np.round(M.even(nq[:, None])[:, 0][m] * 32767)
    c['q'] = base64.b64encode(Q.tobytes()).decode(); json.dump(j, open(M.COOKED, 'w'), separators=(',', ':')); print(name, 'stands at', np.round(a[[0, 2]], 2), '| it had gone %.0f cm' % (100 * np.linalg.norm(toe[i0:, [0, 2]] - a[[0, 2]], axis=1).max()), '| it goes %.0f cm now | heel up to %.0f degrees, out of reach by %.1f cm at most' % (100 * np.linalg.norm(new[i0:, [0, 2]] - a[[0, 2]], axis=1).max(), np.degrees(need.max()), 100 * over))


if __name__ == '__main__':
    for name, S in PINS.items():
        if len(sys.argv) < 2 or name in sys.argv[1:]: pin(name, S)
