#!/usr/bin/env python3
"""A whole man out of a piece of film, hands and all, as a clip of the game's.

The film goes through NVIDIA's GEM-X, which finds the body and both hands in every frame and may be used for things that are sold (its code is under
the Apache licence, its weights under NVIDIA's open model licence); that needs a graphics card, or patience, and is done elsewhere. What comes back is
a BVH file, and that is what this reads. Any other BVH of a whole man does as well, if its joints have names this knows (SOMA's, Mixamo's or Carnegie
Mellon's), and he is standing straight with his arms out in its rest pose, or in its first frame.

  python3 -I tools/anim/take.py in.bvh name [from=0] [to=end] [slow=1] [bat=1 | face=along] [at=2.31] [event=impactFrame] [before=0.6] [after=1.0] [cut=8] [mirror=1] [out=clips.json]
     slow   film slowed so many times: 4 for a shot at 120 frames a second played at 30
     bat    a batsman: turned so that his front foot points at the bowler. Otherwise he is turned to go ahead (face=along) or left as he is
     at     the second of the film in which it happens: bat on ball, ball out of the hand, ball in the hand. The clip is cut round it
then: node tools/cook/pack_bin.js clips, and node tools/truth.js"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import mocap as M
import bvh_clip as B

J = M.J
# the game's names (Mixamo's) for the joints of others. SOMA calls a thigh a Leg, and its fingers begin with a bone inside the palm
SOMA = dict({'Spine': 'Spine1', 'Spine1': 'Spine2', 'Spine2': 'Chest', 'Neck': 'Neck1'}, **{s + a: s + b for s in ('Left', 'Right') for a, b in (('UpLeg', 'Leg'), ('Leg', 'Shin'))},
            **{s + 'Hand' + f + str(k): s + 'Hand' + f + (str(k + 1) if k < 4 else 'End') for s in ('Left', 'Right') for f in ('Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3, 4)}, **{s + 'HandThumb4': s + 'HandThumbEnd' for s in ('Left', 'Right')})
plain = lambda n: n.split(':')[-1].replace('mixamorig', '')


def read(path):
    """P, R, P0, fps for the joints the game wants, R the turns from the rest pose; and the fingers the same way, if it has any: (turns, places at rest)."""
    names, P, Q, fps = B.read(path); names = [plain(n) for n in names]; P = P / B.INCH                    # (that reader gives metres for files in one odd unit)
    soma = 'LeftShin' in names; cmu = 'LowerBack' in names; at = lambda n: names.index(SOMA.get(n, n) if soma else B.ALIAS.get(n, n) if cmu else n)
    pick = [at(n) for n in M.JOINTS]; rest = B.rest(path) if hasattr(B, 'rest') else None
    straight = lambda X: (lambda up, l, r: up[1] > 0.95 * np.linalg.norm(up) and l[0] > 0.85 * np.linalg.norm(l) and -r[0] > 0.85 * np.linalg.norm(r))(X[at('Head')] - X[at('Hips')], X[at('LeftHand')] - X[at('LeftArm')], X[at('RightHand')] - X[at('RightArm')])
    if straight(rest): P0, Q0, a = rest, np.tile([0.0, 0, 0, 1], (len(names), 1)), 0
    elif straight(P[0]): P0, Q0, a = P[0], Q[0], 1
    else: raise SystemExit('he is not standing straight with his arms out, neither in the rest pose of this file nor in its first frame')
    size = 0.92 / (P0[at('Hips'), 1] - min(P0[at('LeftToeBase'), 1], P0[at('RightToeBase'), 1])); size = min((1.0, 0.01, 0.0254, B.INCH), key=lambda u: abs(np.log(u / size)))                  # metres, centimetres, inches or that odd unit
    R = np.stack([(Rot.from_quat(Q[a:, j]) * Rot.from_quat(Q0[j]).inv()).as_quat() for j in range(len(names))], 1); P, P0 = P[a:] * size, P0 * size; P0 = P0 - [P0[at('Hips'), 0], 0, P0[at('Hips'), 2]]
    has = all((SOMA.get(f, f) if soma else f) in names for f in M.FINGERS); fing = None
    if has: ends = [f[:-1] + '4' for f in M.FINGERS[2::3]]; fing = (R[:, [at(f) for f in M.FINGERS]], {f: P0[at(f)] for f in M.FINGERS + [e for e in ends if (SOMA.get(e, e) if soma else e) in names]})
    return P[:, pick], R[:, pick], P0[pick], fps, fing


def main(src, name, **o):
    P, R, P0, fps, fing = read(src); num = lambda k, d=None: float(o[k]) if k in o else d; slow = num('slow', 1); fps *= slow; cut = num('cut', 8)
    R = np.concatenate([R, fing[0]], 1) if fing else R; at = num('at'); at = None if at is None else at / slow
    P, R = M.low_pass(P, fps, cut), M.smooth_turns(R, fps, cut); f = lambda s: int(round(s * fps))
    a, b = f(num('from', 0) / slow), min(len(P) - 1, f(num('to', 1e6) / slow))
    if at is not None: a, b = max(a, f(at - num('before', 0.6))), min(b, f(at + num('after', 1.0)))
    n = len(M.JOINTS); w = slice(a, max(a + 2, f(at) if at is not None else b)); d = np.median(P[w, J['LeftFoot']] - P[w, J['RightFoot']], 0) if 'bat' in o else P[b, 0] - P[a, 0]
    yaw = np.pi - np.arctan2(d[0], d[2]) if 'bat' in o else -np.arctan2(d[0], d[2]) if o.get('face') == 'along' else 0.0; P, R = M.turned(P, R, yaw)
    B_, F_ = R[:, :n], R[:, n:]; P, B_, slid = M.lock_feet(P, B_, fps); floor = np.percentile(np.minimum(P[:, J['LeftToeBase'], 1], P[:, J['RightToeBase'], 1]), 4) - min(P0[J['LeftToeBase'], 1], P0[J['RightToeBase'], 1]); P[:, :, 1] -= floor
    t0, t1 = a / fps, b / fps; p, q = M.at_rate(P, np.concatenate([B_, F_], 1), fps, start=t0, end=t1); p[:, :, [0, 2]] -= p[:1, :1, [0, 2]]; q, qf = q[:, :n], q[:, n:]
    if 'mirror' in o:
        p, q, P0 = M.mirrored(p, q, P0)
        if fing: sw = lambda x: x.replace('Left', '~').replace('Right', 'Left').replace('~', 'Right'); qf = qf[:, [M.FINGERS.index(sw(x)) for x in M.FINGERS]] * np.array([1.0, -1, -1, 1]); fing = (None, {sw(k): v * [-1, 1, 1] for k, v in fing[1].items()})
    ev = {} if at is None else {o.get('event', 'impactFrame' if 'bat' in o else 'releaseFrame'): round((at - t0) * M.FPS, 1)}
    ease = lambda s: (Rot.from_quat(q[:, J['Spine2']]).inv() * Rot.from_quat(q[:, J[s + 'Shoulder']])).as_rotvec().mean(0)
    M.put(name, M.cooked(p, q, P0, rel=int(round(next(iter(ev.values()), 0))), events=ev, fingers=(qf, fing[1]) if fing else None), o.get('out'))
    print(name, len(p), 'frames,', 'with' if fing else 'without', 'fingers;', ev or 'nothing marked', '; the worst planted foot had slid %.1f cm; hips at %.2f m; shoulders carried at %s' % (slid * 100, P0[0, 1], np.round(np.degrees(ease('Left')), 0)))


if __name__ == '__main__': main(*sys.argv[1:3], **dict(a.split('=', 1) for a in sys.argv[3:]))
