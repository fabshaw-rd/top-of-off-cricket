"""A movement solved from film (takes/*.npz) -> one of the game's clips, for the game's own man (man.json), sixty frames a second.

    python3 -I tools/anim/film/to_clip.py                      every take in TAKES, into tools/cooked/clips.json
    node tools/build.js && node tools/anim/film/arms.js         how his arms go with it (needs a build with the clips in it)
    node tools/cook/pack_bin.js clips && node tools/build.js

What it does: puts him in the game's man's axes and to his size (by the length of the leg); stands his boots still where they stand still, flat on
the ground when they are on it, and lets the game's man's own legs reach them; and keeps the bat, which goes into the clip as a bone of its own
(`Bat`: +Y down the blade, +Z out of the face) with the middle of its grip in the clip's `hand` track (from half way between his shoulders, in
lengths of his arm). Events: hold (from and to which frame he is only waiting), lift and land (his front boot), impactFrame."""
import sys, json, os, base64, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, os.path.join(HERE, '..')); from scipy.spatial.transform import Rotation as Rot, Slerp
from scipy.signal import savgol_filter
import mocap as M
# clip: the take, the instant bat meets ball (ticks of 1/60 s, read off the films from the ball either side of it), from which tick to which, and when his front boot leaves the ground, comes down, and he was last standing still
TAKES = {'bat_driveF': dict(take='cover_drive_1', hit=69.2, span=(14, 133), still=(24, 45), lift=47, land=67, last=128),
         'bat_driveF_2': dict(take='cover_drive_2', hit=70.1, span=(14, 126), still=(24, 45), lift=47, land=67, last=128)}
LEVEL = 25.0                                     # the tip of a nose is lower than the holes of the ears: a level head has the line between them this far down (degrees; from his helmet, seen from the side)
BACK = (0.0, 0.10)                               # where his back ankle stands, from the middle of a batsman's stance (off side, towards the stumps)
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
    out = {}; up_, down = T['lift'], T['land']; early = T['still'][0]
    for s, still in (('L', ((0, up_ - .5, early + 6, up_ - 1), (down, 999, down + 5, T['last']))), ('R', ((0, down - 9, early + 1, down - 9),))):
        toe = Q.apply(at(P['toe' + s]) - org) * S; toe[:, 1] = np.maximum(0, at(P['toe' + s])[:, 1] - g) * S; q = Q * quat(F['Foot' + s]); fw = q.apply([0, 0, 1.0]); yaw = np.unwrap(np.arctan2(fw[:, 0], fw[:, 2]))
        if s == 'R':                                       # the ball of the back foot is dragged a little way after him: evenly, and it never leaves the ground
            toe[:, [0, 2]] = savgol_filter(toe[:, [0, 2]], 25, 2, axis=0); toe[:, 1] = 0
        flat = np.zeros(len(tt))
        for a, b, m0, m1 in still:
            w = smooth((tt - (a - 4)) / 4) * (1 - smooth((tt - b) / 4)); m = (tt >= m0) & (tt <= m1)
            c = toe[m].mean(0); y = yaw[m].mean(); toe = toe * (1 - w[:, None]) + np.array([c[0], 0, c[2]]) * w[:, None]; yaw = yaw * (1 - w) + y * w; flat = np.maximum(flat, w)
        rest = Rot.from_rotvec(np.outer(yaw, [0, 1.0, 0])); up = rest.inv() * q; fw = up.apply([0, 0, 1.0]); pitch = np.arcsin(np.clip(fw[:, 1], -1, 1)); side = up.apply([1.0, 0, 0]); roll = np.arcsin(np.clip(side[:, 1], -1, 1))
        if s == 'R': pitch = savgol_filter(np.minimum(0, pitch + np.radians(2) * (tt < down - 5)), 9, 2)
        out[s] = (toe, rest * Rot.from_euler('YXZ', np.c_[0 * yaw, -pitch * (1 - flat), roll * (1 - flat) * .6]))
    return out


def clip(T, fps=60):
    f, P, F, L = load(T['take']); hit = T['hit']; a, b = T['span']; g = float(f['ground']); n0 = int(np.floor((hit - a) * fps / 60)); n1 = int(np.floor((b - hit) * fps / 60)); tt = hit + np.arange(-n0, n1 + 1) * 60.0 / fps; NT = len(P['nose']); tt = tt[tt < NT - 1]
    i = np.floor(tt).astype(int); u = (tt - i)[:, None]; at = lambda X: X[i] * (1 - u) + X[i + 1] * u; quat = lambda R: Slerp(np.arange(NT), Rot.from_matrix(R))(tt)
    l1, l2 = np.linalg.norm(P0['LeftLeg'] - P0['LeftUpLeg']), np.linalg.norm(P0['LeftFoot'] - P0['LeftLeg']); S = (l1 + l2) / (L['thigh'] + L['shin']); high, his = P0['LeftFoot'][1], np.median(P['ankL'][T['land'] + 8:T['last'], 1]) - g         # his legs and ours; how high an ankle is when the foot is flat
    o = P['ankR'][35:55].mean(0); org = np.array([o[0] - BACK[0] / S, 0, o[2] - BACK[1] / S]); pl = lambda X: Q.apply(at(X) - org) * S
    R = {k: Q * quat(F[v]) for k, v in dict(Hips='Hips', Spine='Spine', Spine1='Spine1', Spine2='Spine2', Neck='Neck', Head='Head', LeftShoulder='ShL', LeftArm='ArmL', LeftForeArm='ForeL', LeftHand='ForeL', LeftUpLeg='UpL', LeftLeg='LegL', RightShoulder='ShR', RightArm='ArmR', RightForeArm='ForeR', RightHand='ForeR', RightUpLeg='UpR', RightLeg='LegR').items()}
    mid = pl((P['hipL'] + P['hipR']) / 2); mid[:, 1] = high + S * ((at(P['hipL'])[:, 1] + at(P['hipR'])[:, 1]) / 2 - g - his); H = mid - R['Hips'].apply((P0['LeftUpLeg'] + P0['RightUpLeg']) / 2 - P0['Hips'])
    ft = boots(P, F, g, S, org, tt, at, quat, T); worst = 0; land = {}
    for s, E in (('L', 'Left'), ('R', 'Right')):
        toe, qf = ft[s]; toe = toe + [0, P0[E + 'ToeBase'][1], 0]; ank = toe - qf.apply(P0[E + 'ToeBase'] - P0[E + 'Foot']); hip = H + R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips'])
        d = ank - hip; n = np.linalg.norm(d, axis=1); short = np.maximum(0, n - .998 * (l1 + l2)); worst = max(worst, short.max())
        n = np.minimum(n, .998 * (l1 + l2)); d = unit(d); kn = pl(P['kne' + s]) - pl(P['hip' + s]); al = unit(pl(P['ank' + s]) - pl(P['hip' + s])); pole = kn - al * np.sum(kn * al, 1, keepdims=True); pole = unit(pole - d * np.sum(pole * d, 1, keepdims=True)); x = (l1 * l1 - l2 * l2 + n * n) / (2 * n); knee = hip + d * x[:, None] + pole * np.sqrt(np.maximum(0, l1 * l1 - x * x))[:, None]
        for q, v in ((E + 'UpLeg', knee - hip), (E + 'Leg', hip + d * n[:, None] - knee)): R[q] = between(R[q].apply([0, -1.0, 0]), v) * R[q]
        R[E + 'Foot'] = qf; fw = qf.apply([0, 0, 1.0]); bend = np.clip(-np.arcsin(np.clip(fw[:, 1], -1, 1)), 0, np.radians(55)) if s == 'R' else np.zeros(len(tt)); side = unit(np.cross([0, 1.0, 0], fw)); R[E + 'ToeBase'] = Rot.from_rotvec(-side * bend[:, None]) * qf       # up on the ball of a foot the toes stay flat on the ground
        land[E] = hip + d * n[:, None]
    R2 = np.stack([R[n].as_quat() for n in M.JOINTS], 1); T0 = np.zeros((N, 3)); T0[J['Hips']] = [0, P0['Hips'][1], 0]          # (the pose the turns are counted from: arms straight out, legs straight down)
    for s, x in (('Left', 1), ('Right', -1)):
        for k, v in (('Shoulder', (.05, 1.5, 0)), ('Arm', (.18, 1.5, 0)), ('ForeArm', (.45, 1.5, 0)), ('Hand', (.72, 1.5, 0)), ('UpLeg', (.1, .96, 0)), ('Leg', (.1, .5, 0)), ('Foot', (.1, high, 0)), ('ToeBase', (.1, high, .14))): T0[J[s + k]] = np.array(v) * [x, 1, 1]
    fr = lambda t: max(0, int(round(n0 + (t - hit) * fps / 60)))
    c = M.cooked(np.repeat(H[:, None], N, 1), R2, T0, rel=n0, events=dict(impactFrame=n0, fps=fps, hold=[fr(T['still'][0]), fr(T['still'][1])], lift=fr(T['lift']), land=fr(T['land']))); c['hipsH'] = round(float(P0['Hips'][1] - high), 4); b64 = lambda x: base64.b64encode(x.tobytes()).decode(); c['hips'] = b64((H - [0, high, 0]).astype('<f4'))
    # the bat goes where a finger would (these clips have none of their own)
    bones = list(c['bones']); k = bones.index('mixamorigLeftHandThumb3'); q = np.frombuffer(base64.b64decode(c['q']), '<i2').reshape(len(tt), len(bones), 4).copy(); q[:, k] = np.round(M.even((Q * quat(F['Bat'])).as_quat()[:, None])[:, 0] * 32767); bones[k] = 'Bat'; c['bones'] = bones; c['q'] = b64(q)
    arm = L['uarm'] + L['farm']; G = P['top'] - .145 * F['Bat'][:, :, 1]; c['hand'] = b64((Q.apply(at(G) - (at(P['shoL']) + at(P['shoR'])) / 2) / arm).astype('<f4'))          # the middle of the grip
    print(T['take'], len(tt), 'frames, contact at', n0, '| our legs %.3f of his | a foot out of reach by %.1f cm at most' % (S, 100 * worst), '| front ankle from', np.round(land['Left'][fr(T['still'][1])], 2), 'to', np.round(land['Left'][n0 + 10], 2))
    return c


if __name__ == '__main__':
    out = sys.argv[1] if len(sys.argv) > 1 else M.COOKED
    for name, T in TAKES.items(): M.put(name, clip(T), out)
