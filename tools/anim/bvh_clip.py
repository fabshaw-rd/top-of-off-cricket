#!/usr/bin/env python3
"""A BVH capture (Carnegie Mellon's library, free for commercial use: mocap.cs.cmu.edu, in Bruce Hahne's conversion) on the game's skeleton.
The first frame of those files is the rest pose. The bones are matched by name.
  python3 -I tools/anim/bvh_clip.py in.bvh name [from=0] [to=end] [cut=7] [side=1] [mirror=1] [at=frame,event ...] [out=clips.json]"""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import mocap as M

ALIAS = {'Spine': 'LowerBack', 'Spine1': 'Spine', 'Spine2': 'Spine1', 'Neck': 'Neck1'}      # theirs has a joint more at the bottom of the back
INCH = 0.0254 / 0.45                                         # what those files are measured in


def read(path):
    names, par, off, ch, stack, last, lines = [], [], [], [], [], -1, open(path).read().split('\n'); i = 0
    while True:
        w = lines[i].split(); i += 1
        if not w: continue
        if w[0] in ('ROOT', 'JOINT'): names.append(w[1]); par.append(stack[-1] if stack else -1); off.append(None); ch.append([]); last = len(names) - 1
        elif w[0] == 'End': last = -2
        elif w[0] == '{': stack.append(last)
        elif w[0] == '}': stack.pop()
        elif w[0] == 'OFFSET' and stack[-1] >= 0: off[stack[-1]] = [float(x) for x in w[1:4]]
        elif w[0] == 'CHANNELS': ch[stack[-1]] = w[2:]
        elif w[0] == 'MOTION': break
    n = int(lines[i].split()[1]); dt = float(lines[i + 1].split()[2]); D = np.array([[float(x) for x in l.split()] for l in lines[i + 2:i + 2 + n] if l.strip()])
    P, Q, c = np.zeros((len(D), len(names), 3)), [None] * len(names), 0
    for j in range(len(names)):
        pos = np.tile(np.array(off[j]), (len(D), 1)); rot = Rot.identity(len(D))
        for k in ch[j]:
            v = D[:, c]; c += 1
            if k.endswith('position'): pos[:, 'XYZ'.index(k[0])] = v
            else: rot = rot * Rot.from_euler(k[0].lower(), v[:, None], degrees=True)
        p = par[j]
        if p < 0: P[:, j], Q[j] = pos, rot
        else: P[:, j] = P[:, p] + Q[p].apply(pos); Q[j] = Q[p] * rot
    return names, P * INCH, np.stack([q.as_quat() for q in Q], 1), 1 / dt


def rest(path):
    """Where every joint is with nothing turned, in the file's own unit."""
    at, stack, last = [], [], -1
    for w in (l.split() for l in open(path)):
        if not w: continue
        if w[0] in ('ROOT', 'JOINT'): at.append(None); last = len(at) - 1
        elif w[0] == 'End': last = -2
        elif w[0] == '{': stack.append(last)
        elif w[0] == '}': stack.pop()
        elif w[0] == 'OFFSET' and stack[-1] >= 0: up = [s for s in stack[:-1] if s >= 0]; at[stack[-1]] = (at[up[-1]] if up else np.zeros(3)) + np.array([float(x) for x in w[1:4]])
        elif w[0] == 'MOTION': break
    return np.array(at)


def capture(path):
    """P, R, P0, fps for the joints the game wants, R being the turn from the rest pose."""
    names, P, Q, fps = read(path); pick = [names.index(ALIAS.get(n, n)) for n in M.JOINTS]; P, Q = P[:, pick], Q[:, pick]
    R = np.stack([(Rot.from_quat(Q[1:, j]) * Rot.from_quat(Q[0, j]).inv()).as_quat() for j in range(len(pick))], 1)
    return P[1:], R, P[0] - [P[0, 0, 0], 0, P[0, 0, 2]], fps


if __name__ == '__main__':
    src, name = sys.argv[1:3]; o = dict(a.split('=', 1) for a in sys.argv[3:]); P, R, P0, fps = capture(src); cut = float(o.get('cut', 7))
    a, b = int(float(o.get('from', 0)) * fps), int(float(o.get('to', 1e6)) * fps); P, R = P[a:b], R[a:b]
    P, R = M.low_pass(P, fps, cut), M.smooth_turns(R, fps, cut)
    if 'side' in o:                                          # a batsman: his front (left) foot towards the bowler, who is at -Z
        d = np.median(P[:, M.J['LeftFoot']] - P[:, M.J['RightFoot']], 0); P, R = M.turned(P, R, np.pi - np.arctan2(d[0], d[2]))
    P, R, slid = M.lock_feet(P, R, fps); P, R = M.at_rate(P, R, fps); P[:, :, [0, 2]] -= P[:1, :1, [0, 2]]
    if 'mirror' in o: P, R, P0 = M.mirrored(P, R, P0)
    ev = {k: int(v) for k, v in (x.split(':') for x in o.get('at', '').split(',') if x)}
    M.put(name, M.cooked(P, R, P0, rel=next(iter(ev.values()), 0), events=ev), o.get('out')); print(name, len(P), 'frames; the worst planted foot had been sliding', round(slid * 100, 1), 'cm; hips', P0[0, 1].round(3))
