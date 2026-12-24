#!/usr/bin/env python3
"""Film to clip: what watch.js found in one film, or in two of the same action from different sides, made into one of the game's captures.

  python3 -I tools/anim/pose_clip.py track.json[,other_side.json] name [height=1.80] [cut=7] [at=impactFrame:1.42] [from=] [to=] [loop=1] [face=bowler] [moving=1] [lens=0.75] [out=clips.json]
  node tools/cook/pack_bin.js clips

height: his, in metres. at: the second (of the film, slow motion taken out) at which bat meets ball, ball leaves hand or ball reaches hands; the
game lays that frame on its own clock. face=bowler: a batsman, turned so that his front foot points down the pitch. moving=1: the (first) camera was not on a stand.
With two films, give the one from the side first: it is the one that says how far he runs.

What it does: 1 the shake is taken out (zero-phase Butterworth, 7 Hz unless told otherwise); 2 with two films, the second is lined up with the first
in time (by how the hands and feet move) and in space (by turning it until the two agree), and each is believed least in the direction it cannot
see, straight away from its lens; 3 his bones are given one length each for the whole film; 4 he is put on the ground: a camera that stands still says
where he goes and when he is off the ground, and with one that does not he is moved by the foot he is standing on; 5 feet that are down are held where they are."""
import sys, os, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np
from scipy.spatial.transform import Rotation as Rot
import mocap as M

LENS = 0.75; J = M.J; N = len(M.JOINTS); UP = np.array([0.0, 1, 0]); unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
NOSE, EARS, SHO, ELB, WRI, PIN, IND, HIP, KNE, ANK, HEE, TOE = 0, (7, 8), (11, 12), (13, 14), (15, 16), (17, 18), (19, 20), (23, 24), (25, 26), (27, 28), (29, 30), (31, 32)
# the man the turns are measured from: arms out, facing +Z, 1.75 m tall. Left is +X
REST = {'Hips': (0, .95, 0), 'Spine': (0, 1.05, 0), 'Spine1': (0, 1.17, 0), 'Spine2': (0, 1.29, 0), 'Neck': (0, 1.47, 0), 'Head': (0, 1.57, .02), 'LeftShoulder': (.05, 1.42, 0), 'LeftArm': (.18, 1.42, 0), 'LeftForeArm': (.46, 1.42, 0),
        'LeftHand': (.71, 1.42, 0), 'LeftUpLeg': (.095, .92, 0), 'LeftLeg': (.095, .50, 0), 'LeftFoot': (.095, .08, 0), 'LeftToeBase': (.095, .02, .13)}
P0 = np.array([REST[n] if n in REST else np.array(REST[n.replace('Right', 'Left')]) * [-1, 1, 1] for n in M.JOINTS], float)


def frames_of(d, n):
    """A frame from two directions: the first kept exactly, the second as near as it can be."""
    d = unit(d); n = n - np.sum(n * d, -1, keepdims=True) * d; bad = np.linalg.norm(n, axis=-1) < 1e-5; n[bad] = np.cross(d[bad], [0.3, 0.1, 0.9]); n = unit(n); return np.stack([np.cross(d, n), d, n], -1)


def turn(d, n, d0, n0):
    """The turn that takes a bone lying along d0 with its hinge facing n0 to one along d facing n."""
    A = frames_of(np.array(d, float), np.array(n, float)); B = frames_of(np.array([d0], float), np.array([n0], float))[0]; return Rot.from_matrix(A @ B.T).as_quat()


def track(path):
    j = json.load(open(path)); fr = j['frames']; ok = np.array([f is not None for f in fr]); first, last = np.argmax(ok), len(ok) - np.argmax(ok[::-1]); fr = fr[first:last]; ok = ok[first:last]
    if ok.sum() < 8: raise SystemExit(path + ': he was found in too few frames')
    k = np.arange(len(fr)); W = np.array([f['w'] if f else np.zeros((33, 4)) for f in fr], float); I = np.array([f['i'] if f else np.zeros((33, 2)) for f in fr], float)
    for a in (W, I):
        for x in np.ndindex(a.shape[1:]): a[(slice(None),) + x] = np.interp(k, k[ok], a[(slice(None),) + x][ok])
    return dict(X=W[:, :, :3] * [1, -1, -1], see=np.clip(W[:, :, 3], 0.05, 1), I=I, fps=j['fps'], start=first / j['fps'], size=next(f['size'] for f in fr if f))


def fuse(a, b):
    """Two films of one action: the second moved in time and turned in space to agree with the first, and the two believed according to what each can see."""
    say = lambda T: M.low_pass(T['X'][:, list(WRI + ANK), 1], T['fps'], 5)
    ya, yb = say(a), say(b); t = lambda y: (y - y.mean(0)) / (y.std(0) + 1e-6); ya, yb = t(ya), t(yb); best = (-9, 0)
    for s in range(-len(yb) + 10, len(ya) - 10):
        i0, i1 = max(0, s), min(len(ya), s + len(yb)); m = i1 - i0
        if m < min(len(ya), len(yb)) * 0.5: continue
        c = float(np.mean(ya[i0:i1] * yb[i0 - s:i1 - s])); best = max(best, (c, s))
    def agree(s):
        i0, i1 = max(0, s), min(len(ya), s + len(yb)); A, B = a['X'][i0:i1], b['X'][i0 - s:i1 - s]; sa, sb = a['see'][i0:i1], b['see'][i0 - s:i1 - s]; R, _ = Rot.align_vectors(A.reshape(-1, 3), B.reshape(-1, 3), weights=(sa * sb).ravel()); B2 = R.apply(B.reshape(-1, 3)).reshape(B.shape)
        return np.median(np.linalg.norm(A - B2, axis=-1)[:, 11:]), R, A, B2, sa, sb, i0, i1
    s = min((x for x in range(best[1] - 7, best[1] + 8) if min(len(ya), x + len(yb)) - max(0, x) >= min(len(ya), len(yb)) * 0.5), key=lambda x: agree(x)[0]); _, R, A, B2, sa, sb, i0, i1 = agree(s)        # and then to the frame: whichever makes the two the same man
    # each camera is sure across its picture and vague along its line of sight (Z of its own frame)
    za, zb = np.array([0.0, 0, 1]), R.apply([0, 0, 1]); cov = lambda z: np.eye(3) + 11 * np.outer(z, z); Pa, Pb = np.linalg.inv(cov(za)), np.linalg.inv(cov(zb)); X = np.zeros_like(A)
    for f in np.ndindex(A.shape[:2]): U, V = Pa * sa[f] ** 2, Pb * sb[f] ** 2; X[f] = np.linalg.solve(U + V, U @ A[f] + V @ B2[f])
    print('two films: the second starts %.2f s %s, seen from %.0f degrees round; they agree to %.1f cm' % (abs(s) / a['fps'], 'later' if s > 0 else 'earlier', np.degrees(R.magnitude()), 100 * np.median(np.linalg.norm(A - B2, axis=-1))))
    return dict(a, X=X, see=np.maximum(sa, sb), I=a['I'][i0:i1], start=a['start'] + i0 / a['fps'])


def skeleton(T, height, cut):
    """33 points to the game's joints, each bone one length throughout."""
    X = M.low_pass(T['X'], T['fps'], cut); n = len(X); mid = lambda p: (X[:, p[0]] + X[:, p[1]]) / 2; med = lambda v: float(np.median(np.linalg.norm(v, axis=-1)))
    tall = med(mid(EARS) - mid(SHO)) + med(mid(SHO) - mid(HIP)) + sum(med(np.concatenate([X[:, p[s]] - X[:, q[s]] for s in (0, 1)])) for p, q in ((HIP, KNE), (KNE, ANK))) + 0.08 + 0.11; X = X * (height / tall)
    P = np.zeros((n, N, 3)); hips, neck = mid(HIP), mid(SHO); up = unit(neck - hips)
    both = lambda p, q: float(np.median(np.concatenate([np.linalg.norm(X[:, p[s]] - X[:, q[s]], axis=-1) for s in (0, 1)])))
    la, lf, lt, ls = both(SHO, ELB), both(ELB, WRI), both(HIP, KNE), both(KNE, ANK); trunk = med(neck - hips); wide = med(X[:, HIP[0]] - X[:, HIP[1]]) / 2; across = med(X[:, SHO[0]] - X[:, SHO[1]]) / 2; foot = both(ANK, TOE)
    hl, sl = unit(X[:, HIP[0]] - X[:, HIP[1]]), unit(X[:, SHO[0]] - X[:, SHO[1]])
    P[:, J['Hips']] = hips + up * 0.03
    for k, a in (('Spine', .20), ('Spine1', .43), ('Spine2', .67), ('Neck', 1.0)): P[:, J[k]] = hips + up * trunk * a
    P[:, J['Head']] = P[:, J['Neck']] + unit(mid(EARS) - neck) * 0.11
    for s, S in enumerate(('Left', 'Right')):
        g = 1 - 2 * s; q = lambda p: X[:, p[s]]; P[:, J[S + 'Shoulder']] = neck - up * 0.04 + sl * g * 0.05; a = P[:, J[S + 'Arm']] = neck + sl * g * across; b = P[:, J[S + 'ForeArm']] = a + unit(q(ELB) - q(SHO)) * la; P[:, J[S + 'Hand']] = b + unit(q(WRI) - q(ELB)) * lf
        a = P[:, J[S + 'UpLeg']] = hips + hl * g * wide; b = P[:, J[S + 'Leg']] = a + unit(q(KNE) - q(HIP)) * lt; c = P[:, J[S + 'Foot']] = b + unit(q(ANK) - q(KNE)) * ls; P[:, J[S + 'ToeBase']] = c + unit(q(TOE) - q(ANK)) * foot * 0.80
    return P, X, dict(thigh=lt, shin=ls, uarm=la, farm=lf, trunk=trunk)


def turns(P, X, fps, cut):
    """How far every bone has turned from rest. A straight limb does not say which way its hinge faces: then it keeps what it last said."""
    n = len(P); R = np.zeros((n, N, 4)); mid = lambda p: (X[:, p[0]] + X[:, p[1]]) / 2; up = unit(P[:, J['Neck']] - P[:, J['Hips']]); hl, sl = unit(X[:, HIP[0]] - X[:, HIP[1]]), unit(X[:, SHO[0]] - X[:, SHO[1]])
    pel = turn(up, np.cross(hl, up), UP, [0, 0, 1]); ch = turn(up, np.cross(sl, up), UP, [0, 0, 1]); a, b = Rot.from_quat(pel), Rot.from_quat(ch); d = (b * a.inv()).as_rotvec()
    for k, u in (('Hips', 0), ('Spine', .3), ('Spine1', .65), ('Spine2', 1), ('LeftShoulder', 1), ('RightShoulder', 1)): R[:, J[k]] = (Rot.from_rotvec(d * u) * a).as_quat()
    face = X[:, NOSE] - mid(EARS); el = unit(X[:, EARS[0]] - X[:, EARS[1]]); hu = unit(np.cross(face, el)); hd = turn(hu, np.cross(el, hu), UP, [0, 0, 1]); R[:, J['Head']] = hd; R[:, J['Neck']] = (Rot.from_rotvec((Rot.from_quat(hd) * b.inv()).as_rotvec() * 0.4) * b).as_quat()
    def hinge(u, v, other, least):
        """The axis the joint folds about, from the two bones when it is bent, from `other` when it is not."""
        c = np.cross(u, v); s = np.linalg.norm(c, axis=-1, keepdims=True); w = np.clip((s - least) / least, 0, 1); o = other - np.sum(other * u, -1, keepdims=True) * u; h = unit(unit(c) * w + unit(o) * (1 - w)); return unit(M.low_pass(h, fps, cut))
    for s, S in enumerate(('Left', 'Right')):
        g = 1 - 2 * s; q = lambda k: P[:, J[S + k]]
        u, v = unit(q('Leg') - q('UpLeg')), unit(q('Foot') - q('Leg')); f = unit(X[:, TOE[s]] - X[:, HEE[s]]); ax = hinge(u, v, np.cross(v, f), 0.18)            # a knee folds backwards, about the axis the foot points across
        R[:, J[S + 'UpLeg']] = turn(u, ax, -UP, [1, 0, 0]); R[:, J[S + 'Leg']] = turn(v, ax, -UP, [1, 0, 0])
        t0 = P0[J[S + 'ToeBase']] - P0[J[S + 'Foot']]; td = unit(q('ToeBase') - q('Foot')); fx = unit(np.cross(X[:, KNE[s]] - X[:, ANK[s]], f)); R[:, J[S + 'Foot']] = turn(td, fx, t0, [1, 0, 0]); R[:, J[S + 'ToeBase']] = R[:, J[S + 'Foot']]
        u, v = unit(q('ForeArm') - q('Arm')), unit(q('Hand') - q('ForeArm')); palm = unit(np.cross(X[:, IND[s]] - X[:, WRI[s]], X[:, PIN[s]] - X[:, WRI[s]])) * g                                       # out of the back of the hand
        knuck = unit(X[:, IND[s]] - X[:, PIN[s]]); ax = hinge(u, v, np.cross(u, np.tile(-UP, (n, 1)) + np.cross(sl, up) * 0.5), 0.22)           # at rest, arms out and palms down, an elbow folds the hand forwards: about +Y for the left arm, -Y for the right
        R[:, J[S + 'Arm']] = turn(u, ax, [g, 0, 0], [0, -g, 0]); R[:, J[S + 'ForeArm']] = turn(v, knuck, [g, 0, 0], [0, 0, 1]); hv = unit((X[:, IND[s]] + X[:, PIN[s]]) / 2 - X[:, WRI[s]]); R[:, J[S + 'Hand']] = turn(hv, knuck, [g, 0, 0], [0, 0, 1])
    return M.smooth_turns(R, fps, cut)


def travel(X, I, size, fps, lens):
    """Where he is, from a camera that is standing still: how big he is in the picture says how far off he is, where he is in it says the rest. X: his 33 points
    about his hips, in metres; lens: how many times as long as the picture is wide the lens is (a phone held sideways: about 0.75)."""
    n = len(X); s, at = np.zeros(n), np.zeros((n, 3)); pts = [11, 12, 23, 24, 25, 26, 27, 28]
    for f in range(n):
        x, y = X[f, pts][:, [0, 1]] * [1, -1], I[f, pts]; mx, my = x.mean(0), y.mean(0); s[f] = np.sum((x - mx) * (y - my)) / np.sum((x - mx) ** 2); at[f, :2] = (my - s[f] * mx - np.array(size) / 2) / s[f]
    s = 1 / M.low_pass(1 / s, fps, 1.5); hip = (I[:, 23] + I[:, 24]) / 2 - np.array(size) / 2; at[:, 0] = hip[:, 0] / s; at[:, 1] = -hip[:, 1] / s; at[:, 2] = -lens * max(size) / s; return M.low_pass(at, fps, 6)


def ground(P, X, I, size, fps, still, lens):
    """From 'about his hips' to 'on the grass'. The lowest boot is on the ground unless the picture shows that it is not: then he is as far off it as he looks."""
    n = len(P); feet = np.stack([np.minimum(P[:, J[s + 'ToeBase'], 1], P[:, J[s + 'Foot'], 1] - 0.05) for s in ('Left', 'Right')], 1); low = feet.min(1)
    if still:
        at = travel(X, I, size, fps, lens); y = at[:, 1] + low; q = np.stack([np.ones(n), at[:, 0], at[:, 2]], 1)[:, :3 if np.ptp(at[:, 2]) > 1.5 else 2 if np.ptp(at[:, 0]) > 1.0 else 1]; w = np.ones(n)
        for _ in range(12): g = q @ np.linalg.lstsq(q * w[:, None], y * w, rcond=None)[0]; w = np.where(y > g + 0.02, 0.15, 1.0)
        lift = np.clip(y - g - 0.03, 0, 0.7)
    else:                                                    # the camera moves with him: all there is to go by is that the boot he stands on does not slide
        rel = P[:, [J['LeftToeBase'], J['RightToeBase']]]; v = np.gradient(rel, 1 / fps, axis=0); w = np.exp(-((feet - low[:, None]) / 0.03) ** 2); w /= w.sum(1, keepdims=True); hv = M.low_pass(-np.sum(v * w[:, :, None], 1), fps, 4); at = np.cumsum(hv, 0) / fps; lift = np.zeros(n)
    at = at - at[0]; at[:, 1] = M.low_pass(-low + M.low_pass(lift, fps, 6).clip(0), fps, 7); return P + at[:, None], lift < 0.05


def clip_of(tracks, height=1.80, cut=7.0, a=None, b=None, face=None, still=True, lens=0.75):
    T = track(tracks[0]) if isinstance(tracks[0], str) else tracks[0]
    for other in tracks[1:]: T = fuse(T, track(other) if isinstance(other, str) else other)
    fps = T['fps']; P, X, L = skeleton(T, height, cut); R = turns(P, X, fps, cut); P, down = ground(P, X, T['I'], T['size'], fps, still, lens); on = M.planted(P, fps, fast=1.0); on = {s: on[s] & down for s in on}; P, R, slid = M.lock_feet(P, R, fps, on)
    if face == 'bowler': d = np.median(P[:max(3, int(0.3 * fps)), J['LeftFoot']] - P[:max(3, int(0.3 * fps)), J['RightFoot']], 0); P, R = M.turned(P, R, np.pi - np.arctan2(d[0], d[2]))
    elif face == 'along': d = P[-1, 0] - P[0, 0]; P, R = M.turned(P, R, -np.arctan2(d[0], d[2]))
    t0 = T['start']; P, R = M.at_rate(P, R, fps, start=max(0, (a or 0) - t0), end=min((len(P) - 1) / fps, (b if b is not None else 1e9) - t0)); P[:, :, [0, 2]] -= P[:1, :1, [0, 2]]
    k = height / 1.75; return P, R, P0 * k, dict(start=max(t0, a or 0), slid=slid, bones=L)


if __name__ == '__main__':
    src, name = sys.argv[1:3]; o = dict(x.split('=', 1) for x in sys.argv[3:]); num = lambda k: float(o[k]) if k in o else None
    P, R, rest, info = clip_of(src.split(','), num('height') or 1.80, num('cut') or 7.0, num('from'), num('to'), o.get('face', 'along'), 'moving' not in o, num('lens') or 0.75)
    ev = {k: int(round((float(v) - info['start']) * M.FPS)) for k, v in (x.split(':') for x in o.get('at', '').split(',') if x)}
    bad = [k for k, v in ev.items() if not 0 <= v < len(P)]
    if bad: raise SystemExit('outside the clip: ' + ', '.join(bad))
    M.put(name, M.cooked(P, R, rest, loop='loop' in o, rel=next(iter(ev.values()), 0), events=ev), o.get('out')); print(name, len(P), 'frames', ev or '', '; planted feet had slid', round(info['slid'] * 100, 1), 'cm; bones', {k: round(v, 3) for k, v in info['bones'].items()})
