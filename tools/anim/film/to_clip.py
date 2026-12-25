"""A movement solved from film (takes/*.npz) -> one of the game's clips, for the game's own man (man.json), sixty frames a second.

    python3 -I tools/anim/film/to_clip.py [bat_punchB ...]     every take in TAKES, or those, into tools/cooked/clips.json (OUT: another file)
    node tools/build.js && node tools/anim/film/arms.js         how his arms go with it (needs a build with the clips in it)
    node tools/cook/pack_bin.js clips && node tools/build.js

What it does: puts him in the game's man's axes and to his size (by the length of the leg); stands his boots still where they stand still, flat on
the ground when they are on it, and lets the game's man's own legs reach them; and keeps the bat, which goes into the clip as a bone of its own
(`Bat`: +Y down the blade, +Z out of the face) with the middle of its grip in the clip's `hand` track (from half way between his shoulders, in
lengths of his arm). Events: hold (from and to which frame he is only waiting), lift and land (the boot he steps to the ball with: the front one, or
for a stroke off the back foot (back: 1) the back one, and then lift2 and land2 for the front one, which he draws back after it), hang (the top of the
backlift, where he can wait for the ball), impactFrame."""
import sys, json, os, base64, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..')); from scipy.spatial.transform import Rotation as Rot, Slerp
from scipy.signal import savgol_filter
import mocap as M
# clip: the take, the instant bat meets ball (ticks of 1/60 s, read off the films from the ball either side of it), from which tick to which, when he was last standing still, and when the boot he steps with leaves the ground and comes down
# (stand: from when to when the boot he turns about stands still. hang: the top of the backlift. stops: he walks off after it, and from that tick goes only so much of the way.
# plants: for a boot that swings about in the air, where it is on the ground: from, to, measured from, to, and 1 if it is flat on it there)
TAKES = {'bat_driveF': dict(take='cover_drive_1', hit=69.2, span=(14, 133), still=(24, 45), lift=47, land=67, last=128),
         'bat_driveF_2': dict(take='cover_drive_2', hit=70.1, span=(14, 126), still=(24, 45), lift=47, land=67, last=128),
         'bat_punchB': dict(take='back_foot_punch_1', back=1, hit=90.3, span=(46, 138), still=(50, 64), lift=67.5, land=79, lift2=84.5, land2=98, hang=78.5, last=136),
         'bat_squareF': dict(take='square_drive_1', hit=71.6, span=(10, 141), still=(16, 44), stand=(10, 60), lift=48, land=63, hang=62, last=137),
         'bat_driveF_3': dict(take='straight_drive_1', hit=73.0, span=(24, 135), still=(38, 54), stand=(28, 66), lift=57, land=65, hang=60, last=132, checked=1),
         'bat_defendF': dict(take='forward_defence_1', hit=76.4, span=(24, 137), still=(40, 58), stand=(28, 72), lift=62, land=75, hang=62, last=134),
         'bat_flickF': dict(take='flick_1', hit=72.6, span=(12, 107), still=(36, 54), stand=(20, 60), lift=57.5, land=66, hang=60, last=106, stops=(84, .3), plants=dict(L=((0, 26, 14, 26, 1), (33, 57, 36, 56, 1), (66, 82, 68, 90, 1), (82, 999, 70, 78, 0)), R=((0, 66, 20, 60, 1), (103.5, 999, 104, 107, 1))))}
LEVEL = 25.0                                     # the tip of a nose is lower than the holes of the ears: a level head has the line between them this far down (degrees; from his helmet, seen from the side)
BACK = (0.0, 0.10)                               # where his back ankle stands, from the middle of a batsman's stance (off side, towards the stumps)
FRONT = (0.0, -0.43)                             # and his front one, when he goes back: it is still standing there as he goes. (A little nearer the leg side, and nearer the stumps, than in the drives: he opens up as he sees that it is short)
J = M.J; N = len(M.JOINTS); Q = Rot.from_euler('y', -90, degrees=True)            # from the pitch (+x off, -z the bowler) to the man (his left towards the bowler, +z the off side)
P0 = {k: np.array(v) for k, v in json.load(open(os.path.join(HERE, 'man.json'))).items()}
smooth = lambda x: (lambda t: t * t * (3 - 2 * t))(np.clip(x, 0, 1))
unit = lambda v: v / np.linalg.norm(v, axis=-1, keepdims=True)


def load(take):
    f = np.load(os.path.join(HERE, 'takes', take + '.npz')); P = {k[2:]: f[k].astype(float) for k in f.files if k.startswith('P_')}; F = {k[2:]: f[k].astype(float) for k in f.files if k.startswith('F_')}; L = {k[4:]: float(f[k]) for k in f.files if k.startswith('len_')}
    c = Rot.from_matrix(F['Spine2']); h = c.inv() * Rot.from_matrix(F['Head']) * Rot.from_euler('x', -LEVEL, degrees=True); F['Head'] = (c * h).as_matrix(); F['Neck'] = (c * Rot.from_rotvec(.4 * h.as_rotvec())).as_matrix(); return f, P, F, L


def between(a, b):
    a, b = unit(a), unit(b); q = np.concatenate([np.cross(a, b), 1 + np.sum(a * b, -1, keepdims=True)], -1); return Rot.from_quat(unit(q))


def boots(P, F, g, S, org, tt, at, quat, T):
    """Where the balls of his feet are and how the feet are turned, in the man's own axes: standing still where he stands still, flat on the ground when they are on it."""
    out = {}; up_, down = T['lift'], T['land']; early = T['still'][0]; back = T.get('back')          # (still from, to; from when to when its place is measured; flat on the ground, or on the ball of it)
    plants = T.get('plants') or dict(L=((0, up_ - .5, early + 6, up_ - 1, 1), (down, 999, down + 5, T['last'], 1)), R=((0, down - 9, early + 1, down - 9, 1),)) if not back else dict(L=((0, T['lift2'] - .5, early, T['lift2'] - 1, 1), (T['land2'], 999, T['land2'] + 2, T['last'], 0)), R=((0, up_ - .5, early, up_ - 1, 1), (down, 999, down + 2, T['last'], 1)))
    for s, still in plants.items():
        toe = Q.apply(at(P['toe' + s]) - org) * S; toe[:, 1] = np.maximum(0, at(P['toe' + s])[:, 1] - g) * S; q = Q * quat(F['Foot' + s]); fw = q.apply([0, 0, 1.0]); yaw = np.unwrap(np.arctan2(fw[:, 0], fw[:, 2]))
        drag = s == 'R' and not back and 'plants' not in T
        if drag:                                           # the ball of the back foot is dragged a little way after him: evenly, and it never leaves the ground
            toe[:, [0, 2]] = savgol_filter(toe[:, [0, 2]], 25, 2, axis=0); toe[:, 1] = 0
        flat = np.zeros(len(tt))
        for a, b, m0, m1, sole in still:
            w = smooth((tt - (a - 4)) / 4) * (1 - smooth((tt - b) / 4)); m = (tt >= m0) & (tt <= m1)
            c = toe[m].mean(0); y = yaw[m].mean(); toe = toe * (1 - w[:, None]) + np.array([c[0], 0, c[2]]) * w[:, None]; yaw = yaw * (1 - w) + y * w; flat = np.maximum(flat, w * sole)
        rest = Rot.from_rotvec(np.outer(yaw, [0, 1.0, 0])); up = rest.inv() * q; fw = up.apply([0, 0, 1.0]); pitch = np.arcsin(np.clip(fw[:, 1], -1, 1)); side = up.apply([1.0, 0, 0]); roll = np.arcsin(np.clip(side[:, 1], -1, 1))
        if drag: pitch = savgol_filter(np.minimum(0, pitch + np.radians(2) * (tt < down - 5)), 9, 2)
        elif back or 'plants' in T: pitch = savgol_filter(np.minimum(np.radians(12), pitch), 9, 2)
        out[s] = (toe, rest * Rot.from_euler('YXZ', np.c_[0 * yaw, -pitch * (1 - flat), roll * (1 - flat) * .6]))
        if 'plants' in T:                                  # a boot that swings up behind him points straight down on its way: no telling there which way its toe is turned. So as it was, and laid flat where it is
            fl = np.zeros(len(tt)); base = np.zeros(len(tt)); raw = np.unwrap(np.arctan2(q.apply([0, 0, 1.0])[:, 0], q.apply([0, 0, 1.0])[:, 2]))
            for a, b, m0, m1, sole in still:
                if sole: w = smooth((tt - (a - 4)) / 4) * (1 - smooth((tt - b) / 6)); k = (tt >= m0) & (tt <= m1); y = np.arctan2(np.sin(raw[k]).mean(), np.cos(raw[k]).mean()); base = np.where(w > fl, y, base); fl = np.maximum(fl, w)
            out[s] = (toe, q * Rot.from_rotvec((q.inv() * Rot.from_rotvec(np.outer(base, [0, 1.0, 0]))).as_rotvec() * fl[:, None]))
    return out


def clip(T, fps=60):
    f, P, F, L = load(T['take']); hit = T['hit']
    if 'stops' in T:                                       # he walks off after it in the film. Here he stays: from that tick on he goes only so much of the way
        a, k = T['stops']; z = savgol_filter((P['hipL'] + P['hipR'])[:, 2] / 2, 15, 2); d = (1 - k) * np.where(np.arange(len(z)) > a, z - z[a], 0); P = {n: (v - np.c_[0 * d, 0 * d, d] if v.shape == (len(z), 3) else v) for n, v in P.items()}
    back = T.get('back'); a, b = T['span']; g = float(f['ground']); n0 = int(np.floor((hit - a) * fps / 60)); n1 = int(np.floor((b - hit) * fps / 60)); tt = hit + np.arange(-n0, n1 + 1) * 60.0 / fps; NT = len(P['nose']); tt = tt[tt < NT - 1]
    i = np.floor(tt).astype(int); u = (tt - i)[:, None]; at = lambda X: X[i] * (1 - u) + X[i + 1] * u; quat = lambda R: Slerp(np.arange(NT), Rot.from_matrix(R))(tt)
    l1, l2 = np.linalg.norm(P0['LeftLeg'] - P0['LeftUpLeg']), np.linalg.norm(P0['LeftFoot'] - P0['LeftLeg']); S = (l1 + l2) / (L['thigh'] + L['shin']); high, his = P0['LeftFoot'][1], np.median(P['ankR' if back else 'ankL'][int(T['land']) + 8:T['last'], 1]) - g         # his legs and ours; how high an ankle is when the foot is flat
    o = P['ankL'][T['still'][0]:T['still'][1]].mean(0) if back else P['ankR'][slice(*T.get('stand', (35, 55)))].mean(0); at_ = FRONT if back else BACK; org = np.array([o[0] - at_[0] / S, 0, o[2] - at_[1] / S]); pl = lambda X: Q.apply(at(X) - org) * S
    R = {k: Q * quat(F[v]) for k, v in dict(Hips='Hips', Spine='Spine', Spine1='Spine1', Spine2='Spine2', Neck='Neck', Head='Head', LeftShoulder='ShL', LeftArm='ArmL', LeftForeArm='ForeL', LeftHand='ForeL', LeftUpLeg='UpL', LeftLeg='LegL', RightShoulder='ShR', RightArm='ArmR', RightForeArm='ForeR', RightHand='ForeR', RightUpLeg='UpR', RightLeg='LegR').items()}
    mid = pl((P['hipL'] + P['hipR']) / 2); mid[:, 1] = high + S * ((at(P['hipL'])[:, 1] + at(P['hipR'])[:, 1]) / 2 - g - his); H = mid - R['Hips'].apply((P0['LeftUpLeg'] + P0['RightUpLeg']) / 2 - P0['Hips'])
    ft = boots(P, F, g, S, org, tt, at, quat, T); worst = 0; land = {}; free = 'plants' in T
    if free:                                               # where a leg would not reach the boot that is down, his hips come down a little
        drop = np.zeros(len(tt))
        for s, E in (('L', 'Left'), ('R', 'Right')):
            toe, qf = ft[s]; ank = toe + [0, P0[E + 'ToeBase'][1], 0] - qf.apply(P0[E + 'ToeBase'] - P0[E + 'Foot']); d = H + R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips']) - ank; most = .994 * (l1 + l2); drop = np.maximum(drop, np.where(toe[:, 1] < .005, d[:, 1] - np.sqrt(np.maximum(.01, most ** 2 - d[:, 0] ** 2 - d[:, 2] ** 2)), 0))
        H[:, 1] -= np.maximum(drop, savgol_filter(np.maximum(0, drop), 11, 2))
    for s, E in (('L', 'Left'), ('R', 'Right')):
        toe, qf = ft[s]; toe = toe + [0, P0[E + 'ToeBase'][1], 0]; ank = toe - qf.apply(P0[E + 'ToeBase'] - P0[E + 'Foot']); hip = H + R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips'])
        d = ank - hip; n = np.linalg.norm(d, axis=1); short = np.maximum(0, n - .998 * (l1 + l2)); worst = max(worst, short.max())
        n = np.minimum(n, .998 * (l1 + l2)); d = unit(d); kn = pl(P['kne' + s]) - pl(P['hip' + s]); al = unit(pl(P['ank' + s]) - pl(P['hip' + s])); pole = kn - al * np.sum(kn * al, 1, keepdims=True); pole = unit(pole - d * np.sum(pole * d, 1, keepdims=True)); x = (l1 * l1 - l2 * l2 + n * n) / (2 * n); knee = hip + d * x[:, None] + pole * np.sqrt(np.maximum(0, l1 * l1 - x * x))[:, None]
        for q, v in ((E + 'UpLeg', knee - hip), (E + 'Leg', hip + d * n[:, None] - knee)): R[q] = between(R[q].apply([0, -1.0, 0]), v) * R[q]
        R[E + 'Foot'] = qf; fw = qf.apply([0, 0, 1.0]); bend = np.clip(-np.arcsin(np.clip(fw[:, 1], -1, 1)), 0, np.radians(55)) if s == 'R' or back or free else np.zeros(len(tt)); bend = bend * (1 - smooth(toe[:, 1] / .10 - .8)) if free else bend; side = unit(np.cross([0, 1.0, 0], fw)); R[E + 'ToeBase'] = Rot.from_rotvec(-side * bend[:, None]) * qf       # up on the ball of a foot the toes stay flat on the ground
        land[E] = hip + d * n[:, None]
    R2 = np.stack([R[n].as_quat() for n in M.JOINTS], 1); T0 = np.zeros((N, 3)); T0[J['Hips']] = [0, P0['Hips'][1], 0]          # (the pose the turns are counted from: arms straight out, legs straight down)
    for s, x in (('Left', 1), ('Right', -1)):
        for k, v in (('Shoulder', (.05, 1.5, 0)), ('Arm', (.18, 1.5, 0)), ('ForeArm', (.45, 1.5, 0)), ('Hand', (.72, 1.5, 0)), ('UpLeg', (.1, .96, 0)), ('Leg', (.1, .5, 0)), ('Foot', (.1, high, 0)), ('ToeBase', (.1, high, .14))): T0[J[s + k]] = np.array(v) * [x, 1, 1]
    fr = lambda t: max(0, int(round(n0 + (t - hit) * fps / 60)))
    c = M.cooked(np.repeat(H[:, None], N, 1), R2, T0, rel=n0, events=dict(impactFrame=n0, fps=fps, hold=[fr(T['still'][0]), fr(T['still'][1])], lift=fr(T['lift']), land=fr(T['land']), **({k: fr(T[k]) for k in ('lift2', 'land2', 'hang') if k in T}), **({'back': 1} if back else {}), **({'checked': 1} if 'checked' in T else {}))); c['hipsH'] = round(float(P0['Hips'][1] - high), 4); b64 = lambda x: base64.b64encode(x.tobytes()).decode(); c['hips'] = b64((H - [0, high, 0]).astype('<f4'))
    # the bat goes where a finger would (these clips have none of their own)
    bones = list(c['bones']); k = bones.index('mixamorigLeftHandThumb3'); q = np.frombuffer(base64.b64decode(c['q']), '<i2').reshape(len(tt), len(bones), 4).copy(); q[:, k] = np.round(M.even((Q * quat(F['Bat'])).as_quat()[:, None])[:, 0] * 32767); bones[k] = 'Bat'; c['bones'] = bones; c['q'] = b64(q)
    arm = L['uarm'] + L['farm']; G = P['top'] - .145 * F['Bat'][:, :, 1]; c['hand'] = b64((Q.apply(at(G) - (at(P['shoL']) + at(P['shoR'])) / 2) / arm).astype('<f4'))          # the middle of the grip
    print(T['take'], len(tt), 'frames, contact at', n0, '| our legs %.3f of his | a foot out of reach by %.1f cm at most' % (S, 100 * worst), '| ankles (up the pitch, high, off side): front from', np.round(land['Left'][fr(T['still'][1])], 2), 'to', np.round(land['Left'][n0 + 10], 2), 'back from', np.round(land['Right'][fr(T['still'][1])], 2), 'to', np.round(land['Right'][n0 + 10], 2))
    return c


if __name__ == '__main__':
    for name, T in TAKES.items():
        if len(sys.argv) < 2 or name in sys.argv[1:]: M.put(name, clip(T), os.environ.get('OUT', M.COOKED))
