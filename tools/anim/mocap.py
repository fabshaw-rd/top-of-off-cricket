"""What every way of getting movement into the game has in common (bvh_clip.py, pose_clip.py): smoothing that does not shift anything in
time, feet that stay where they are put, and the form the game's clips are kept in (tools/cooked/clips.json).

A capture here is   P  frames x joints x 3   where each joint is (metres, Y up)
                    R  frames x joints x 4   how far each bone has turned from its rest pose, in the world (x y z w)
for the joints in JOINTS, and P0, where they are in the rest pose (arms out, facing +Z)."""
import json, base64, os
import numpy as np
from scipy.signal import butter, filtfilt
from scipy.spatial.transform import Rotation as Rot, Slerp

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
COOKED = os.path.join(ROOT, 'tools/cooked/clips.json')
JOINTS = ['Hips', 'Spine', 'Spine1', 'Spine2', 'Neck', 'Head', 'LeftShoulder', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightShoulder', 'RightArm', 'RightForeArm', 'RightHand',
          'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase', 'RightUpLeg', 'RightLeg', 'RightFoot', 'RightToeBase']
J = {n: i for i, n in enumerate(JOINTS)}
PARENT = [-1, 0, 1, 2, 3, 4, 3, 6, 7, 8, 3, 10, 11, 12, 0, 14, 15, 16, 0, 18, 19, 20]
FPS = 30


def low_pass(x, fps, cut=7.0, order=4):
    """Zero-phase Butterworth over the first axis: takes the shake out and leaves every peak at the moment it happened."""
    if cut >= fps / 2 or len(x) < 16: return x.copy()
    b, a = butter(order // 2, cut / (fps / 2)); n = min(len(x) - 1, 3 * int(fps / cut))
    return filtfilt(b, a, x, axis=0, padtype='odd', padlen=n)


def even(q):
    """Quaternions that never change sign from one frame to the next (q and -q are the same turn, and a filter does not know it)."""
    q = q.copy()
    for f in range(1, len(q)):
        s = np.sum(q[f] * q[f - 1], axis=-1) < 0; q[f][s] *= -1
    return q


def smooth_turns(R, fps, cut):
    q = low_pass(even(R), fps, cut); return q / np.linalg.norm(q, axis=-1, keepdims=True)


def at_rate(P, R, fps, to=FPS, start=0.0, end=None):
    """The same movement at another number of frames a second, from `start` to `end` seconds."""
    n = len(P); end = (n - 1) / fps if end is None else end; t = np.arange(start, end + 1e-6, 1 / to) * fps; i = np.clip(np.floor(t).astype(int), 0, n - 2); u = (t - i)[:, None, None]
    p = P[i] * (1 - u) + P[i + 1] * u; q = even(R); q = q[i] * (1 - u) + q[i + 1] * u
    return p, q / np.linalg.norm(q, axis=-1, keepdims=True)


def turned(P, R, yaw):
    """The whole thing turned on the spot: yaw radians about Y. (The rest pose goes on facing +Z.)"""
    q = Rot.from_euler('y', yaw); s = P.shape; P2 = q.apply(P.reshape(-1, 3)).reshape(s)
    r = Rot.from_quat(R.reshape(-1, 4)); return P2, (q * r).as_quat().reshape(R.shape)


def mirrored(P, R, P0):
    """Left for right."""
    swap = [J[n.replace('Left', '~').replace('Right', 'Left').replace('~', 'Right')] for n in JOINTS]
    m = np.array([-1.0, 1, 1]); return P[:, swap] * m, R[:, swap] * np.array([1.0, -1, -1, 1]), P0[swap] * m


# ---- feet that stay where they are put
def planted(P, fps, high=0.055, fast=0.45):
    """For each foot and frame, whether it is standing on the ground: low, and hardly moving. Gaps and blips under 0.07 s are ignored."""
    out = {}
    for s in ('Left', 'Right'):
        t = P[:, J[s + 'ToeBase']]; v = np.linalg.norm(np.gradient(t[:, [0, 2]], 1 / fps, axis=0), axis=1); y = t[:, 1] - np.percentile(t[:, 1], 4)
        on = (y < high) & (v < fast); k = max(1, int(0.07 * fps))
        for want in (False, True):                       # close the short gaps, then drop the short blips
            f = 0
            while f < len(on):
                if on[f] == want: f += 1; continue
                g = f
                while g < len(on) and on[g] != want: g += 1
                if g - f <= k and f > 0 and g < len(on): on[f:g] = want
                f = g
        out[s] = on
    return out


def two_bone(a, b, c, to):
    """Where the knee goes when the ankle has to be at `to`: the leg keeps its lengths and bends in the plane it was bending in."""
    l1, l2 = np.linalg.norm(b - a), np.linalg.norm(c - b); d = to - a; n = np.linalg.norm(d); d = d / n; n = min(n, 0.9995 * (l1 + l2))
    x = (l1 * l1 - l2 * l2 + n * n) / (2 * n); h = np.sqrt(max(0.0, l1 * l1 - x * x)); k = (b - a) - np.dot(b - a, d) * d; m = np.linalg.norm(k)
    return a + d * x + (k / m if m > 1e-6 else np.array([0.0, 0, 1])) * h, a + d * n


def lock_feet(P, R, fps, on=None, ease=0.08):
    """While a foot is planted it does not slide or sink: the ball of the foot is held at one place on the ground, and the leg follows.
    It is let go of over `ease` seconds, so nothing jumps. Returns how far (metres) the worst planted foot had been sliding."""
    on = on or planted(P, fps); P, R = P.copy(), R.copy(); worst = 0.0; e = max(1, int(ease * fps)); floor = np.percentile(np.minimum(P[:, J['LeftToeBase'], 1], P[:, J['RightToeBase'], 1]), 4)
    for s in ('Left', 'Right'):
        hip, knee, ank, toe = (J[s + n] for n in ('UpLeg', 'Leg', 'Foot', 'ToeBase')); off = np.zeros((len(P), 3)); wt = np.zeros(len(P)); f = 0
        while f < len(P):
            if not on[s][f]: f += 1; continue
            g = f
            while g < len(P) and on[s][g]: g += 1
            at = np.median(P[f:g, toe], axis=0); at[1] = floor; worst = max(worst, np.linalg.norm(P[f:g, toe][:, [0, 2]] - at[[0, 2]], axis=1).max())
            for k in range(max(0, f - e), min(len(P), g + e)):
                w = 1.0 if f <= k < g else 0.5 + 0.5 * np.cos(np.pi * ((f - k) if k < f else (k - g + 1)) / (e + 1))
                if w > wt[k]: near = min(max(k, f), g - 1); off[k] = (at - P[near, toe]) * w; wt[k] = w
            f = g
        for k in range(len(P)):
            if wt[k] <= 0: continue
            a, b, c = P[k, hip], P[k, knee], P[k, ank]; b2, c2 = two_bone(a, b, c, c + off[k])
            for i, (u0, u1) in ((hip, (b - a, b2 - a)), (knee, (c - b, c2 - b2))):
                R[k, i] = (between(u0, u1) * Rot.from_quat(R[k, i])).as_quat()
            P[k, toe] += c2 - c; P[k, knee], P[k, ank] = b2, c2
    return P, R, worst


def between(a, b):
    a, b = a / np.linalg.norm(a), b / np.linalg.norm(b); c = np.cross(a, b); w = 1 + np.dot(a, b); q = np.append(c, w); return Rot.from_quat(q / np.linalg.norm(q))


# ---- into the game's own form
FINGERS = [s + 'Hand' + f + str(k) for s in ('Left', 'Right') for f in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky') for k in (1, 2, 3)]


def lies(P0, bones, F0=None):
    """How the arms, legs and hands lie in the rest pose, along each and across it, which is what the game squares its own man by (square.js, which
    says why). F0: { finger joint: place }, with the tips as ...4, of a capture that has fingers. In one that has none a hand lies along its
    forearm with the thumb in front. Nothing for a bone that needs none."""
    along, side = [], []; nxt = {'Arm': 'ForeArm', 'ForeArm': 'Hand', 'UpLeg': 'Leg', 'Leg': 'Foot'}; F0 = F0 or {}
    for b in bones:
        s = 'Left' if b.startswith('Left') else 'Right' if b.startswith('Right') else ''; k = b[len(s):]; v = w = np.zeros(3); f = 'ForeArm' if k == 'Hand' else k; on = b[:-1] + str(int(b[-1]) + 1) if b in FINGERS else ''
        if k == 'Hand' and s + 'HandMiddle1' in F0: v = F0[s + 'HandMiddle1'] - P0[J[b]]; w = F0[s + 'HandIndex1'] - F0[s + 'HandPinky1']
        elif on and b in F0 and on in F0:                    # out of the palm: across the knuckles, from the index finger's side, and along the hand
            m = F0[s + 'HandMiddle1'] - P0[J[s + 'Hand']]; v = F0[on] - F0[b]; w = np.cross(m, F0[s + 'HandIndex1'] - F0[s + 'HandPinky1']) * (1 if s == 'Left' else -1)
        elif s and f in nxt: v = P0[J[s + nxt[f]]] - P0[J[s + f]]; w = np.array([1.0, 0, 0]) if 'Leg' in k else np.array([0, 0, 1.0]) if k == 'Hand' else np.cross(v / np.linalg.norm(v), [0, 0, 1])
        if np.linalg.norm(v) > 1e-6: v = v / np.linalg.norm(v); w = w - v * np.dot(v, w); w = w / np.linalg.norm(w)
        along += [round(float(x), 4) + 0.0 for x in v]; side += [round(float(x), 4) + 0.0 for x in w]
    return along, side


def cooked(P, R, P0, loop=False, rel=0, events=None, fingers=None):
    """One entry of tools/cooked/clips.json. The bones are those of the captures already there. fingers: (turns, frames x 30 x 4 in the order of
    FINGERS, and where they are in the rest pose); without them they follow the hand."""
    ref = json.load(open(COOKED)); like = ref['clips']['jog']; bones = like['bones']; n = len(P); name = lambda b: b.replace('mixamorig', '')
    def source(b):
        b = name(b)
        for s in ('Left', 'Right'):
            if b.startswith(s + 'Hand'): return s + 'Hand'
            if b.startswith(s + 'Toe'): return s + 'ToeBase'
        return b
    src = [J[source(b)] for b in bones]; q = R[:, src].copy()
    if fingers: put_in = [bones.index('mixamorig' + f) for f in FINGERS]; q[:, put_in] = fingers[0]
    q = even(q); q = np.where(q[:1, :, 3:] < 0, -q, q); feet = min(P0[J['LeftToeBase'], 1], P0[J['RightToeBase'], 1], P0[J['LeftFoot'], 1], P0[J['RightFoot'], 1])
    along, side = lies(P0, [name(b) for b in bones], fingers and fingers[1])
    b64 = lambda a: base64.b64encode(a.tobytes()).decode(); hips = P[:, 0] - [0, feet if feet > 0 else 0, 0]
    return dict(frames=n, rel=rel, restDir=along, side=side, hipsH=round(float(P0[0, 1] - feet), 4), bones=bones, loop=loop, events=events or {},
                q=b64(np.round(q * 32767).astype('<i2')), hips=b64(hips.astype('<f4')), hand=b64(P[:, J['RightHand']].astype('<f4')))


def put(name, clip, out=None):
    out = out or COOKED; j = json.load(open(out)) if os.path.exists(out) else {'fps': FPS, 'clips': {}}; j['clips'][name] = clip; json.dump(j, open(out, 'w'), separators=(',', ':'))
