#!/usr/bin/env python3
"""The eight batting clips: how a real man's hips, trunk, legs and feet go through a swing. Written into tools/cooked/clips.json.

Nobody has let us film a batsman yet, and film of one that belongs to somebody else would leave the game with a licence to clear. So these come
from the nearest things in Carnegie Mellon's motion library (mocap.cs.cmu.edu), which may be used in games that are sold: two baseball swings
(cross-batted strokes are the same movement: stride, plant, hips, shoulders, round on the back toe), two golf swings (a straight, vertical
swing with the weight going through on to the front leg), and a swordsman pressing forward on to his front leg and coming back off it.
None of them holds a cricket bat, so their hands are not used: the bat and the arms are the game's own (strokes.js, arms.js), and what is
used is the body under them (bodies.js). Each clip has one marked frame, impactFrame, which the game lays on the moment bat meets ball.

A capture of a batsman takes the place of any of these by being written in under the same name, with its own impactFrame: see pose_clip.py.

  python3 -I tools/anim/make_batting.py <folder of .bvh files>      64_01 64_03 124_07 02_09    then: node tools/cook/pack_bin.js clips"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import mocap as M
import bvh_clip as B

J = M.J; TRUNK = [J[n] for n in ('Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'RightShoulder')]
#            what it is taken from, the second of it in which the hands go through the ball, how much of its turning after and before that
#            is kept (a cut turns him half as far as a pull), how far his hips travel, how fast it runs, and its start and end, in seconds from impact
CLIPS = {
    'bat_front_drive': dict(src='64_01', hit=2.73, turn=0.38, go=0.75, pace=1.0, span=(-0.5, 0.95)),
    'bat_loft_slog':   dict(src='124_07', hit=2.80, turn=0.85, go=1.0, pace=1.0, span=(-0.55, 1.1)),
    'bat_pull':        dict(src='124_07', hit=8.50, turn=0.90, go=1.0, pace=1.0, span=(-0.5, 1.1)),
    'bat_cut':         dict(src='124_07', hit=8.50, turn=0.42, go=0.6, pace=1.0, span=(-0.5, 1.0)),
    'bat_back_punch':  dict(src='64_03', hit=2.42, turn=0.30, go=0.45, pace=1.0, span=(-0.5, 0.95)),
    'bat_sweep':       dict(src='124_07', hit=2.80, turn=0.55, go=0.35, pace=1.0, span=(-0.5, 1.0), flat=True),       # (on one knee he turns, and does not tip)
    'bat_block':       dict(src='02_09', hit=5.95, turn=0.45, go=0.35, pace=1.15, span=(-0.5, 0.85)),
}
IDLE = dict(src='124_07', a=6.05, b=7.75, turn=1.0)          # waiting for the next one: small shifts of weight, nothing repeated exactly


def about(R0, R, k):
    """Every turn, k times as far from R0 as it was."""
    d = Rot.from_quat(R) * Rot.from_quat(np.broadcast_to(R0, R.shape)).inv(); return (Rot.from_rotvec(d.as_rotvec() * k) * Rot.from_quat(np.broadcast_to(R0, R.shape))).as_quat()


def level(R0, R):
    """Only the part of every turn away from R0 that is round the upright."""
    d = (Rot.from_quat(R) * Rot.from_quat(np.broadcast_to(R0, R.shape)).inv()).as_quat(); d[:, [0, 2]] = 0; d /= np.linalg.norm(d, axis=1, keepdims=True); return (Rot.from_quat(d) * Rot.from_quat(np.broadcast_to(R0, R.shape))).as_quat()


def facing(P, R, a, b):
    """Turned so that the bowler is at -Z: along the line from his back foot to his front one while he waits."""
    d = np.median(P[a:b, J['LeftFoot']] - P[a:b, J['RightFoot']], 0); return M.turned(P, R, np.pi - np.arctan2(d[0], d[2]))


def main(folder, out=None):
    got = {}
    def load(n):
        if n not in got:
            P, R, P0, fps = B.capture(os.path.join(folder, n + '.bvh')); P, R = M.low_pass(P, fps, 8), M.smooth_turns(R, fps, 8); P, R, slid = M.lock_feet(P, R, fps); got[n] = (P, R, P0, fps); print(n, 'read; feet held still that had slid', round(slid * 100, 1), 'cm')
        return got[n]
    for name, c in CLIPS.items():
        P, R, P0, fps = load(c['src']); hit = int(round(c['hit'] * fps)); P, R = facing(P, R, max(0, hit - int(0.9 * fps)), hit - int(0.45 * fps))
        t = np.arange(round(c['span'][0] * M.FPS), round(c['span'][1] * M.FPS) + 1) / M.FPS; at = c['hit'] + t * c['pace']; full = lambda A: np.stack([np.interp(at * fps, np.arange(len(A)), A[:, j, k]) for j in range(A.shape[1]) for k in range(A.shape[2])], 1).reshape(len(at), *A.shape[1:])
        p, q = full(P), full(M.even(R)); q /= np.linalg.norm(q, axis=-1, keepdims=True); i = int(np.argmin(np.abs(t)))
        for j in TRUNK: q[:, j] = about(q[i, j], level(q[i, j], q[:, j]) if c.get('flat') else q[:, j], c['turn'])
        for s in ('Left', 'Right'):
            for n in ('Foot', 'ToeBase'): q[:, J[s + n]] = about(q[i, J[s + n]], q[:, J[s + n]], max(0.6, c['turn']))
        h = p[:, 0].copy(); p = p - h[:, None] + (h[i] + (h - h[i]) * c['go'])[:, None]; p[:, :, [0, 2]] -= p[i, 0, [0, 2]]
        M.put(name, M.cooked(p, q, P0, rel=i, events={'impactFrame': i}), out); print(name, len(t), 'frames, impact at', i)
    P, R, P0, fps = load(IDLE['src']); a, b = int(IDLE['a'] * fps), int(IDLE['b'] * fps); P, R = facing(P, R, a, b); p, q = M.at_rate(P[a:b], R[a:b], fps); n = len(p); w = int(0.4 * M.FPS)
    for k in range(w):                                       # the end runs into the beginning
        u = 0.5 - 0.5 * np.cos(np.pi * (k + 1) / (w + 1)); f = n - w + k; p[f] = p[f] * (1 - u) + p[k] * u; s = np.where(np.sum(q[f] * q[k], -1, keepdims=True) < 0, -1, 1); q[f] = q[f] * (1 - u) + q[k] * s * u
    p, q = np.concatenate([p[w:], p[w:w + 1]]), np.concatenate([q[w:], q[w:w + 1]]); q /= np.linalg.norm(q, axis=-1, keepdims=True); p[:, :, [0, 2]] -= p[:, 0, [0, 2]].mean(0)
    M.put('bat_idle_stance', M.cooked(p, q, P0, loop=True), out); print('bat_idle_stance', len(p), 'frames, round and round')


if __name__ == '__main__': main(sys.argv[1], sys.argv[2] if len(sys.argv) > 2 else None)
