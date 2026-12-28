"""Strokes there is no film of, set out by hand on the movement of those there is: the cut, the pull and the hook, the slog, the sweeps, the glance.

    python3 -I tools/anim/film/made.py [bat_cutB ...]          every one, or those, into tools/cooked/clips.json (OUT: another file; SHOW=out.png: drawn as sticks as well)
and then as for the filmed ones (to_clip.py): build, arms.js, pack_bin.js, build.

Nobody makes up how he waits for the ball and how he goes to it: up to `until` seconds from contact he is the man on film (base), with his stride and his backlift.
All strokes off the same foot therefore begin alike, as a batsman's do, and he can make up his mind late. From there on it is set out at a few instants, in the order a
stroke is made: the boots, the hips over them (where they are, which way they face, how they lean), the chest after the hips, the hands after the chest, and the bat after the
hands. Where one of them is and how fast it goes was read off men who did it: the pull and the slog turn as a baseball batter does (Carnegie Mellon 124_07, hit at 2.80 s and
8.48 s), the cut and the glance stand on the back foot as the man in the back-foot punch does.

In the man's own axes: +x to the bowler, +y up, +z the off side, metres for the game's man. Seconds from contact.
  hips   where the middle between his hip joints is           pelvis, chest   (which way it faces: 0 the off side, 90 the bowler, 180 the leg side; how far the top of it leans up the pitch, and to the off side)
  boots  L, R: [from, to, x, z of the ball of the foot, which way it points] for every place he stands on; between two of them it goes through the air (up: how high)       heel   how far the heel is off the ground (degrees)
  grip   the middle of the handle, from half way between his shoulders;     or ahead: the same as he feels it, (to his left, up, out in front of his chest)
  bat    for a level bat (round, up, open): which way the blade points, 0 back to the keeper, 90 the off side, 180 the bowler, 270 the leg side; how far above level; how far its face is laid back. For a straight one ('s', down, out, open):
         how far it has come from pointing up over his head (90: back to the keeper, 180: at the ground), how far its toe is out to the off side, how far its face is turned to the off side. One laid
         down in front of him ('r', towards, down, turned): which way it falls over (0 to the bowler, 90 to the off side), how far, and how far its face is turned from looking up. Or the two
         directions themselves: down the blade, out of the face"""
import sys, json, os, base64, numpy as np
HERE = os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0, HERE); sys.path.insert(0, os.path.join(HERE, '..'))
from scipy.spatial.transform import Rotation as Rot, RotationSpline
from scipy.interpolate import Akima1DInterpolator
import mocap as M, to_clip as TC
P0, unit, smooth, between, J = TC.P0, TC.unit, TC.smooth, TC.between, M.J
FPS = 60; HIGH = P0['LeftFoot'][1]; l1, l2 = np.linalg.norm(P0['LeftLeg'] - P0['LeftUpLeg']), np.linalg.norm(P0['LeftFoot'] - P0['LeftLeg']); ARM = [np.linalg.norm(P0['LeftForeArm'] - P0['LeftArm']), np.linalg.norm(P0['LeftHand'] - P0['LeftForeArm'])]; REACH = sum(ARM)
HIPMID = (P0['LeftUpLeg'] + P0['RightUpLeg']) / 2 - P0['Hips']; SIDES = (('L', 'Left'), ('R', 'Right'))


# ---- the film it begins as
class Film:
    def __init__(self, name):
        c = json.load(open(M.COOKED))['clips'][name]; n = c['frames']; un = lambda k, t: np.frombuffer(base64.b64decode(c[k]), t); q = un('q', '<i2').reshape(n, len(c['bones']), 4) / 32767.0; self.t = (np.arange(n) - c['rel']) / c['events'].get('fps', 30); self.ev = c['events']; self.rel = c['rel']
        R = {b.replace('mixamorig', ''): Rot.from_quat(q[:, k]) for k, b in enumerate(c['bones']) if np.abs(q[:, k]).sum() > 1}; self.R = R; self.H = un('hips', '<f4').reshape(n, 3).astype(float) + [0, HIGH, 0]; self.G = un('hand', '<f4').reshape(n, 3) * REACH; self.B = R['Bat']; self.mid = self.H + R['Hips'].apply(HIPMID)
        self.toe, self.pole = {}, {}
        for s, E in SIDES:
            h = self.H + R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips']); k = h + R[E + 'UpLeg'].apply([0, -l1, 0]); a = k + R[E + 'Leg'].apply([0, -l2, 0]); self.toe[s] = a + R[E + 'Foot'].apply(P0[E + 'ToeBase'] - P0[E + 'Foot']); d = unit(a - h); v = k - h; self.pole[s] = unit(v - d * np.sum(v * d, 1, keepdims=True))


def body_turn(yaw, lx, lz):
    y = np.radians(yaw); u = np.array([lx, np.sqrt(max(.05, 1 - lx * lx - lz * lz)), lz]); f = np.array([np.sin(y), -(u[0] * np.sin(y) + u[2] * np.cos(y)) / u[1], np.cos(y)]); f = unit(f); return Rot.from_matrix(np.c_[np.cross(u, f), u, f])


def bat_turn(k):
    if len(k) == 2: b, n = (np.array(v, float) for v in k)
    elif k[0] == 'r': z, a, o = np.radians(k[1:]); h = np.array([np.cos(z), 0, np.sin(z)]); u = np.array([0, 1.0, 0]); b = u * np.cos(a) + h * np.sin(a); n = u * np.sin(a) - h * np.cos(a); n = n * np.cos(o) + np.cross(b, n) * np.sin(o)
    elif len(k) == 4: a, l, o = np.radians(k[1:]); b = np.array([-np.sin(a) * np.cos(l), np.cos(a) * np.cos(l), np.sin(l)]); n = np.array([-np.cos(a), -np.sin(a), 0]); n = n * np.cos(o) + np.cross(b, n) * np.sin(o)
    else:
        a, e, o = np.radians(k); b = np.array([-np.cos(a) * np.cos(e), np.sin(e), np.sin(a) * np.cos(e)]); n = np.array([np.sin(a), 0, np.cos(a)]); n = n * np.cos(o) + np.cross(b, n) * np.sin(o)
    b = unit(b); n = unit(n - b * np.dot(n, b)); return Rot.from_matrix(np.c_[np.cross(b, n), b, n])


# (through the film's own frames, and from there through what is set out)
def places(film, X, until, keys, tt):
    m = film.t <= until + 1e-6; t = list(film.t[m]) + [k for k in sorted(keys) if k > until + .012]; v = list(X[m]) + [np.array(keys[k], float) for k in sorted(keys) if k > until + .012]; return Akima1DInterpolator(np.array(t), np.array(v), method='makima')(np.clip(tt, t[0], t[-1]))


def turns(film, R, until, keys, tt):
    m = np.where(film.t <= until + 1e-6)[0][::2]; ks = [k for k in sorted(keys) if k > film.t[m[-1]] + .02]; t = np.r_[film.t[m], ks]; q = np.r_[R[m].as_quat(), [keys[k].as_quat() for k in ks]]
    for i in range(1, len(q)): q[i] *= 1 if np.dot(q[i], q[i - 1]) >= 0 else -1
    return RotationSpline(t, Rot.from_quat(q))(np.clip(tt, t[0], t[-1]))


def boot(film, s, places_, heel, up, until, tt):
    """The ball of a foot, and how the boot is turned."""
    E = dict(SIDES)[s]; n = len(tt); toe = np.zeros((n, 3)); yaw = np.zeros(n); fw = film.R[E + 'Foot'].apply([0, 0, 1.0]); fy = np.unwrap(np.arctan2(fw[:, 0], fw[:, 2])); fp = -np.degrees(np.arcsin(np.clip(fw[:, 1], -1, 1))); x = lambda a: np.interp(tt, film.t, a); X = np.c_[tuple(x(film.toe[s][:, k]) for k in range(3))]; X[:, 1] -= P0[E + 'ToeBase'][1]; Y = x(fy)
    if not places_: return X + [0, P0[E + 'ToeBase'][1], 0], Rot.from_euler('YX', np.c_[Y, np.radians(np.maximum(0, x(fp)))])
    for i, t in enumerate(tt):
        k = max([j for j, p in enumerate(places_) if t >= p[0]] or [-1])
        if k < 0: toe[i], yaw[i] = X[i], Y[i]; continue                                          # (still as in the film)
        a = places_[k]; b = places_[k + 1] if k + 1 < len(places_) else None; toe[i] = [a[2], 0, a[3]]; yaw[i] = np.radians(a[4])
        if b and t > a[1]: u = (t - a[1]) / (b[0] - a[1]); w = u ** 3 * (10 - 15 * u + 6 * u * u); toe[i] = [a[2] + (b[2] - a[2]) * w, up * np.sin(np.pi * u) ** 1.0 * min(1, np.hypot(b[2] - a[2], b[3] - a[3]) / .3), a[3] + (b[3] - a[3]) * w]; yaw[i] = np.radians(a[4] + (b[4] - a[4]) * w)
    first = places_[0][0]; w = smooth((tt - (first - .05)) / .05); j = np.argmax(tt >= first); toe[:j] = X[:j] * (1 - w[:j, None]) + (np.array([places_[0][2], 0, places_[0][3]]) - 0 * X[:j]) * w[:j, None] if first > film.t[0] + .06 else toe[:j]
    if first > film.t[0] + .06: yaw[:j] = Y[:j] * (1 - w[:j]) + np.radians(places_[0][4]) * w[:j]
    turn = [(t, a) for t, a in sorted(heel.get(s + 'yaw', {}).items())]                             # (he pivots on it)
    if turn: yaw = yaw + np.radians(np.interp(tt, *zip(*turn)))
    ks = sorted(heel.get(s, {}).items()); lift = np.interp(tt, *zip(*ks)) if ks else np.zeros(n); lift = M.low_pass(np.where(tt < until, np.maximum(0, x(fp)), lift)[:, None], FPS, 9)[:, 0]
    return toe + [0, P0[E + 'ToeBase'][1], 0], Rot.from_euler('YX', np.c_[M.low_pass(yaw[:, None], FPS, 10)[:, 0], np.radians(np.maximum(0, lift))])


def make(S, show=None):
    film = Film(S['base']); a, b = S['span']; rel = int(round(-a * FPS)); tt = (np.arange(int(round((b - a) * FPS)) + 1) - rel) / FPS; until = S['until']; n = len(tt); R = {}
    mid = M.low_pass(places(film, film.mid, until, S['hips'], tt), FPS, 11); R['Hips'] = turns(film, film.R['Hips'], until, {k: body_turn(*v) for k, v in S['pelvis'].items()}, tt); R['Spine2'] = turns(film, film.R['Spine2'], until, {k: body_turn(*v) for k, v in S['chest'].items()}, tt)
    bend = (R['Hips'].inv() * R['Spine2']).as_rotvec(); R['Spine'], R['Spine1'] = (R['Hips'] * Rot.from_rotvec(bend * k) for k in (.30, .64))
    H = mid - R['Hips'].apply(HIPMID); at = {'Hips': H}; prev = 'Hips'
    for k in ('Spine', 'Spine1', 'Spine2', 'Neck'): at[k] = at[prev] + R[prev].apply(P0[k] - P0[prev]); prev = k
    # legs: the boots where they are put, the knees between where the hips and the toes point
    worst = 0; feet = {}
    for s, E in SIDES:
        toe, qf = boot(film, s, S['boots'].get(s), S.get('heel', {}), S.get('up', .09), until, tt); feet[s] = (toe, qf); ank = toe - qf.apply(P0[E + 'ToeBase'] - P0[E + 'Foot'])
        hip = H + R['Hips'].apply(P0[E + 'UpLeg'] - P0['Hips']); d = ank - hip; L = np.linalg.norm(d, axis=1); worst = max(worst, (L - .998 * (l1 + l2)).max()); L = np.minimum(L, .998 * (l1 + l2)); d = unit(d)
        f = unit(R['Hips'].apply([0, 0, 1.0]) * [1, 0, 1]) * .45 + unit(qf.apply([0, 0, 1.0]) * [1, 0, 1]) * .55; f = f + np.array(S.get('knee', {}).get(s, (0, 0, 0))); x = np.c_[tuple(np.interp(tt, film.t, film.pole[s][:, k]) for k in range(3))]; w = smooth((tt - until + .02) / .14)[:, None]; pole = unit(x) * (1 - w) + unit(f) * w; pole = unit(pole - d * np.sum(pole * d, 1, keepdims=True))
        x = (l1 * l1 - l2 * l2 + L * L) / (2 * L); knee = hip + d * x[:, None] + pole * np.sqrt(np.maximum(0, l1 * l1 - x * x))[:, None]; at[E + 'Leg'], at[E + 'Foot'], at[E + 'UpLeg'], at[E + 'ToeBase'] = knee, hip + d * L[:, None], hip, toe
        for q, v in ((E + 'UpLeg', knee - hip), (E + 'Leg', hip + d * L[:, None] - knee)):       # (the front of the leg faces where the knee points)
            y = -unit(v); z = unit(pole - y * np.sum(pole * y, 1, keepdims=True)); R[q] = Rot.from_matrix(np.stack([np.cross(y, z), y, z], -1))
        R[E + 'Foot'] = qf; fw = qf.apply([0, 0, 1.0]); up = np.clip(np.arcsin(np.clip(-fw[:, 1], -1, 1)), 0, np.radians(55)) * (1 - smooth((toe[:, 1] - P0[E + 'ToeBase'][1]) / .06)); R[E + 'ToeBase'] = Rot.from_rotvec(-unit(np.cross([0, 1.0, 0], fw)) * up[:, None]) * qf
    # the bat, and the arms on to it. How a shoulder goes with its arm is as in the films (SHRUG)
    sh0 = at['Spine2'] + R['Spine2'].apply((P0['LeftArm'] + P0['RightArm']) / 2 - P0['Spine2']); G = R['Spine2'].apply(places(film, film.R['Spine2'].inv().apply(film.G), until, S['ahead'], tt)) if 'ahead' in S else places(film, film.G, until, S['grip'], tt); G = M.low_pass(G, FPS, 13); B = turns(film, film.B, until, {k: bat_turn(v) for k, v in S['bat'].items()}, tt); grip = sh0 + G; elbows = {}
    for (s, E), l, o in zip(SIDES, (-.07, .06), (1, -1)):
        W = grip + B.apply([0, 1.0, 0]) * l; c = R['Spine2']; s0 = at['Spine2'] + c.apply(P0[E + 'Arm'] - P0['Spine2']); to = c.inv().apply(W - s0) / REACH; R[E + 'Shoulder'] = c * Rot.from_rotvec(np.c_[np.ones(n), to * [o, 1, 1]] @ SHRUG * [1, o, o]); j = at['Spine2'] + c.apply(P0[E + 'Shoulder'] - P0['Spine2']); p = j + R[E + 'Shoulder'].apply(P0[E + 'Arm'] - P0[E + 'Shoulder'])
        d = W - p; far = np.linalg.norm(d, axis=1); d = d / far[:, None]; L = np.minimum(np.maximum(.10, far - .06), .995 * REACH); pole = c.apply(np.array(S.get('elbow', {}).get(s, (.35 * o, -1, -.25)), float)); pole = unit(pole - d * np.sum(pole * d, 1, keepdims=True)); x = (ARM[0] ** 2 - ARM[1] ** 2 + L * L) / (2 * L); e = p + d * x[:, None] + pole * np.sqrt(np.maximum(0, ARM[0] ** 2 - x * x))[:, None]; h = p + d * L[:, None]
        for q, v in ((E + 'Arm', e - p), (E + 'ForeArm', h - e)): r0 = c * Rot.identity(); R[q] = between(r0.apply([float(o), 0, 0]), v) * r0
        R[E + 'Hand'] = R[E + 'ForeArm']; at[E + 'Arm'], at[E + 'ForeArm'], at[E + 'Hand'] = p, e, h; elbows[s] = (far - .06 - REACH)
    # his head: on the ball, up the pitch until he hits it and then the way it goes, as far as a neck turns
    hp = grip + B.apply([0, 1.0, 0]) * .55; P = hp[rel]; N = B[rel].apply([0, 0, 1.0]); eye = at['Neck'] + R['Spine2'].apply([0, .16, .06]); v_in, v_out = np.array([-27.0, -1.5, 0]), np.array(S.get('goes', N * 22), float); ball = np.where(tt[:, None] < 0, P + v_in * tt[:, None], P + v_out * np.minimum(tt, .5)[:, None]); look = unit(ball - eye); c = R['Spine2']; l = c.inv().apply(look); yaw = np.clip(np.arctan2(l[:, 0], l[:, 2]), -1.25, 1.25); pit = np.clip(-np.arcsin(np.clip(l[:, 1], -1, 1)), -.75, .75)
    yaw, pit = M.low_pass(np.c_[yaw, pit], FPS, 4).T; head = Rot.from_euler('YX', np.c_[yaw, pit]).as_rotvec(); level = head.copy(); R['Neck'] = c * Rot.from_rotvec(.4 * level); R['Head'] = c * Rot.from_rotvec(level)
    w = smooth((tt - until + .06) / .16)
    for k in ('Neck', 'Head'):                              # (out of how the man on film held it)
        x = np.interp(tt, film.t, np.arange(len(film.t))); i = np.clip(np.floor(x).astype(int), 0, len(film.t) - 2); fq = (film.R['Spine2'].inv() * film.R[k]); q0 = fq[i]; mine = c.inv() * R[k]; R[k] = c * q0 * Rot.from_rotvec((q0.inv() * mine).as_rotvec() * w[:, None])
    T0 = np.zeros((len(M.JOINTS), 3)); T0[J['Hips']] = [0, P0['Hips'][1], 0]
    for s, x in (('Left', 1), ('Right', -1)):
        for k, v in (('Shoulder', (.05, 1.5, 0)), ('Arm', (.18, 1.5, 0)), ('ForeArm', (.45, 1.5, 0)), ('Hand', (.72, 1.5, 0)), ('UpLeg', (.1, .96, 0)), ('Leg', (.1, .5, 0)), ('Foot', (.1, HIGH, 0)), ('ToeBase', (.1, HIGH, .14))): T0[J[s + k]] = np.array(v) * [x, 1, 1]
    R2 = np.stack([R[k].as_quat() for k in M.JOINTS], 1); fr = lambda t: int(np.clip(round(rel + t * FPS), 0, n - 1)); ev = dict(impactFrame=rel, fps=FPS, hold=[fr(x) for x in S.get('hold', (film.t[film.ev['hold'][0]], film.t[film.ev['hold'][1]]))], **{k: fr(S[k]) for k in ('lift', 'land', 'lift2', 'land2', 'hang') if k in S}, **{k: S[k] for k in ('back', 'cross', 'knee_down') if k in S})
    c = M.cooked(np.repeat(H[:, None], len(M.JOINTS), 1), R2, T0, rel=rel, events=ev); b64 = lambda x: base64.b64encode(x.tobytes()).decode(); c['hipsH'] = round(float(P0['Hips'][1] - HIGH), 4); c['hips'] = b64((H - [0, HIGH, 0]).astype('<f4'))
    bones = list(c['bones']); k = bones.index('mixamorigLeftHandThumb3'); q = np.frombuffer(base64.b64decode(c['q']), '<i2').reshape(n, len(bones), 4).copy(); q[:, k] = np.round(M.even(B.as_quat()[:, None])[:, 0] * 32767); bones[k] = 'Bat'; c['bones'] = bones; c['q'] = b64(q)
    c['hand'] = b64(((grip - (at['LeftArm'] + at['RightArm']) / 2) / REACH).astype('<f4')); f = lambda x: ' '.join('%.2f' % v for v in x); speed = lambda X: np.linalg.norm(np.gradient(X, 1 / FPS, axis=0), axis=1); tip = grip + B.apply([0, 1.0, 0]) * .73
    print(S['name'], n, 'frames | met at', f(P), 'face', f(N), 'blade', f(B[rel].apply([0, 1.0, 0])), '| a foot out of reach by %.1f cm' % (100 * max(0, worst)), '| arms over by L %.1f R %.1f cm (at contact %.1f %.1f)' % tuple(100 * x for x in (elbows['L'].max(), elbows['R'].max(), elbows['L'][rel], elbows['R'][rel])), '| hands %.1f m/s, toe of the bat %.1f, hips turn %.0f deg/s, chest %.0f' % (speed(grip).max(), speed(tip).max(), np.degrees(np.linalg.norm((R['Hips'][:-1].inv() * R['Hips'][1:]).as_rotvec(), axis=1).max() * FPS), np.degrees(np.linalg.norm((R['Spine2'][:-1].inv() * R['Spine2'][1:]).as_rotvec(), axis=1).max() * FPS)))
    return c, dict(t=tt, at=at, head=eye, grip=grip, tip=tip, B=B)


# How a collar bone goes with its arm: up as the hand goes up and out, forward as it reaches forward or across (in the chest's axes: where the hand is from the shoulder,
# in lengths of the arm, after a constant -> the turn, radians; for the left)
SHRUG = np.array([[0, 0, .05], [0, .10, .14], [0, 0, .24], [0, -.22, 0]])


def sticks(D, times=(-.4, -.24, -.18, -.12, -.09, -.06, -.03, 0, .03, .06, .1, .15, .2, .3, .45, .7), h=230, w=170):
    import cv2; rows = []; col = dict(L=(90, 90, 255), R=(255, 170, 60)); at = D['at']; P = D['grip'] + D['B'].apply([0, 1.0, 0]) * .55; hit = P[np.argmin(np.abs(D['t']))]
    # from the off side; from the bowler's end; from above
    for v in range(3):
        im = np.zeros((h, w * len(times), 3), np.uint8) + 28; k = h / 2.25
        X = lambda p, c: (int(c * w + w / 2 + (p[0] * k if v == 0 else (p[2] - .15) * k if v == 1 else p[0] * k)), int(h - 12 - p[1] * k) if v < 2 else int(h / 2 + (p[2] - .1) * k))
        for c, t in enumerate(times):
            i = int(np.argmin(np.abs(D['t'] - t))); g = lambda n: at[n][i]; ln = lambda a, b, q, m=2: cv2.line(im, X(a, c), X(b, c), q, m, cv2.LINE_AA)
            if v < 2: cv2.line(im, (c * w, h - 12), (c * w + w, h - 12), (60, 60, 60), 1)
            for s, E in SIDES:
                for a, b in (('UpLeg', 'Leg'), ('Leg', 'Foot'), ('Foot', 'ToeBase'), ('Arm', 'ForeArm'), ('ForeArm', 'Hand')): ln(g(E + a), g(E + b), col[s])
            ln(g('LeftUpLeg'), g('RightUpLeg'), (200, 200, 200)); ln(g('LeftArm'), g('RightArm'), (200, 200, 200)); ln((g('LeftUpLeg') + g('RightUpLeg')) / 2, g('Neck'), (230, 230, 230)); cv2.circle(im, X(D['head'][i], c), 8, (230, 230, 230), 1, cv2.LINE_AA); b = D['B'][i].apply([0, 1.0, 0]); ln(D['grip'][i] - .12 * b, D['tip'][i], (90, 220, 220), 3)
            cv2.circle(im, X(hit, c), 3, (60, 60, 255), -1); cv2.putText(im, '%d' % round(t * 1000), (c * w + 4, 12), 0, .4, (150, 150, 150), 1)
        rows.append(im)
    return cv2.vconcat(rows)


BACK_FOOT = dict(base='bat_punchB', back=1, until=-.235, span=(-.733, .95), lift=-.383, land=-.183, hang=-.20)
STROKES = [
    # The cut. He stays side on, his front shoulder turned in, the weight on a bent back leg; the arms are thrown out at it nearly straight, from high to low, the blade behind his
    # hands as it meets the ball under his eyes; then the wrists go over, and the chest comes round after them
    dict(BACK_FOOT, name='bat_cutB', cross=1, lift2=-.14, land2=.05, up=.05,
         hips={-.18: (.045, .795, .005), -.12: (.03, .81, .035), -.06: (.015, .825, .06), 0: (0, .84, .075), .08: (-.03, .865, .08), .2: (-.06, .89, .08), .4: (-.075, .905, .08), .9: (-.075, .91, .08)},
         pelvis={-.18: (14, .16, .30), -.12: (8, .12, .27), -.06: (8, .08, .23), 0: (14, .04, .18), .08: (26, 0, .12), .2: (38, -.05, .06), .4: (44, -.07, .04), .9: (45, -.07, .04)},
         chest={-.18: (10, .45, .58), -.12: (-2, .36, .64), -.06: (3, .26, .66), 0: (22, .16, .63), .05: (37, .10, .57), .10: (50, .05, .50), .2: (65, -.02, .38), .4: (72, -.08, .30), .9: (72, -.10, .27)},
         boots=dict(R=[(-.183, 9, -.30, .30, 6)], L=[(-9, -.14, .56, .09, 50), (.05, 9, .40, .10, 40)]), heel=dict(R={0: 0, .15: 6, .4: 8}, L={-.14: 0, -.08: 16, .05: 20, .2: 14, .4: 10}),
         grip={-.18: (-.29, -.15, .05), -.13: (-.29, -.11, .04), -.095: (-.22, -.15, .10), -.06: (-.07, -.24, .20), -.03: (.09, -.35, .27), 0: (.23, -.41, .28), .03: (.33, -.40, .21), .065: (.37, -.32, .10), .11: (.385, -.17, .02), .17: (.385, -.02, -.01), .26: (.40, .06, -.03), .4: (.40, .06, -.075), .9: (.39, .02, -.07)},
         bat={-.18: (0, 75, 0), -.13: (4, 62, 0), -.095: (1, 50, 0), -.06: (5, 30, 0), -.03: (18, 8, -2), 0: (35, -11, -6), .03: (60, -17, -12), .065: (98, -14, -25), .11: (142, 0, -46), .17: (184, 22, -74), .26: (214, 45, -104), .4: (229, 60, -118), .9: (230, 60, -118)}),
    # The pull. Back and inside the line of it, the front leg swung away to the leg side, the hips and then the chest opened to the bowler; the bat comes round level at the length of his
    # arms, well out in front of him, goes on round and ends over his front shoulder, and he turns on the ball of his back foot with it
    dict(BACK_FOOT, name='bat_pullB', cross=1, lift2=-.15, land2=.07, up=.10,
         hips={-.18: (.015, .80, .01), -.12: (-.07, .84, .04), -.06: (-.15, .87, .06), 0: (-.21, .89, .06), .08: (-.23, .90, .05), .2: (-.21, .91, .03), .4: (-.17, .92, .01), .9: (-.17, .92, 0)},
         pelvis={-.18: (26, .12, .28), -.12: (44, .08, .20), -.06: (64, .02, .12), 0: (80, -.05, .07), .06: (90, -.08, .05), .15: (101, -.08, .03), .3: (112, -.05, 0), .5: (116, -.03, -.02), .9: (114, -.02, -.02)},
         chest={-.18: (16, .40, .55), -.12: (28, .24, .52), -.06: (52, .10, .48), 0: (78, -.02, .42), .05: (96, -.06, .38), .10: (114, -.07, .33), .17: (134, -.05, .24), .28: (150, -.02, .12), .45: (155, 0, .05), .9: (150, .02, .03)},
         boots=dict(R=[(-.183, 9, -.30, .29, 9)], L=[(-9, -.15, .56, .09, 50), (.07, 9, .18, -.24, 88)]), heel=dict(R={-.12: 0, 0: 18, .1: 30, .3: 32, .9: 28}, Ryaw={-.12: 0, 0: 38, .1: 62, .3: 75, .9: 75}, L={-.15: 0, -.08: 20, .07: 4, .15: 0}),
         grip={-.18: (-.29, -.17, .08), -.14: (-.24, -.17, .15), -.10: (-.10, -.22, .24), -.07: (.04, -.26, .28), -.04: (.22, -.27, .24), 0: (.40, -.22, .06), .03: (.47, -.14, -.08), .06: (.46, -.04, -.22), .1: (.34, .05, -.36), .14: (.20, .11, -.42), .19: (.115, .15, -.43), .26: (.07, .16, -.405), .4: (.035, .15, -.395), .9: (.06, .11, -.39)},
         bat={-.18: (0, 72, 0), -.14: (-6, 52, 0), -.10: (5, 30, 0), -.07: (28, 12, 0), -.04: (68, 0, 0), -.02: (97, -3, 0), 0: (127, -4, -3), .02: (155, -4, -16), .04: (182, -2, -42), .07: (218, 4, -82), .1: (246, 12, -108), .14: (272, 25, -121), .19: (293, 40, -123), .26: (311, 53, -122), .4: (321, 60, -120), .9: (321, 60, -118)}),
    # The glance off his hip: behind the line of it, up on his toes, the blade hanging down in front of his front hip, toe forward, and the wrists turning its face to the leg side as the ball comes on to it
    dict(BACK_FOOT, name='bat_glanceB', elbow=dict(R=(-.50, -.85, .10)), lift2=-.12, land2=.06, up=.06,
         hips={-.18: (.04, .80, .02), -.12: (-.02, .85, .08), -.06: (-.07, .89, .13), 0: (-.11, .92, .16), .08: (-.13, .935, .17), .25: (-.13, .94, .16), .9: (-.12, .94, .15)},
         pelvis={-.18: (22, .14, .27), -.12: (42, .09, .20), -.06: (68, .05, .13), 0: (88, .02, .09), .08: (98, 0, .07), .25: (104, 0, .05), .9: (104, 0, .05)},
         chest={-.18: (26, .42, .55), -.12: (50, .32, .46), -.06: (84, .24, .34), 0: (114, .16, .22), .06: (127, .13, .16), .15: (137, .10, .10), .3: (140, .08, .08), .9: (138, .08, .08)},
         boots=dict(R=[(-.183, 9, -.30, .29, 9)], L=[(-9, -.12, .56, .09, 50), (.06, 9, .10, .06, 72)]), heel=dict(R={-.12: 0, 0: 16, .15: 14, .4: 6, .9: 4}, Ryaw={-.12: 0, 0: 15, .15: 25, .9: 25}, L={-.12: 0, -.02: 20, .06: 12, .3: 4}),
         ahead={-.18: (-.23, -.23, .15), -.13: (-.23, -.22, .18), -.09: (-.17, -.22, .25), -.05: (-.05, -.26, .33), 0: (.12, -.31, .39), .04: (.16, -.30, .39), .09: (.16, -.26, .41), .16: (.14, -.23, .42), .3: (.13, -.22, .42), .9: (.13, -.24, .40)},
         bat={-.18: ('s', 9, 0, 92), -.13: ('s', 40, 4, 70), -.095: ('s', 78, 9, 40), -.06: ('s', 126, 15, 2), -.03: ('s', 170, 20, -42), 0: ('s', 208, 22, -83), .04: ('s', 226, 19, -92), .09: ('s', 234, 15, -98), .16: ('s', 238, 13, -101), .3: ('s', 239, 12, -102), .9: ('s', 238, 12, -100)}),
    # The leg glance: forward to it as if to defend, and the wrists turn the face at the last
    dict(base='bat_defendF', name='bat_glanceF', elbow=dict(R=(-.50, -.85, .10)), until=-.115, span=(-.85, .95), lift=-.233, land=-.02, hang=-.235, up=.08,
         hips={-.06: (.40, .79, -.03), 0: (.50, .785, -.05), .08: (.55, .79, -.06), .25: (.57, .80, -.06), .9: (.57, .81, -.06)},
         pelvis={-.06: (66, .32, .28), 0: (84, .28, .20), .1: (94, .26, .15), .3: (98, .26, .13), .9: (98, .25, .12)},
         chest={-.06: (108, .48, .37), 0: (128, .44, .24), .08: (140, .42, .16), .2: (146, .40, .10), .9: (144, .38, .10)},
         boots=dict(L=[(-9, -.233, .62, .03, 56), (-.02, 9, .90, .04, 66)], R=[(-9, 9, -.12, .16, 4)]), heel=dict(R={-.1: 0, 0: 24, .1: 40, .9: 40}, Ryaw={-.1: 0, .1: 18, .9: 22}),
         ahead={-.07: (-.08, -.20, .31), -.035: (.02, -.29, .38), 0: (.12, -.34, .41), .04: (.16, -.33, .41), .1: (.18, -.31, .38), .2: (.18, -.30, .36), .9: (.17, -.31, .35)},
         bat={-.085: ('s', 108, 19, 36), -.055: ('s', 136, 19, 8), -.027: ('s', 164, 19, -35), 0: ('s', 190, 18.5, -76), .04: ('s', 206, 16, -87), .09: ('s', 214, 13, -94), .16: ('s', 218, 11, -98), .3: ('s', 219, 10, -99), .9: ('s', 218, 10, -98)}),
    # The slog. The front leg goes down the pitch and out of the way, to the leg side; low, his weight comes on to it and stops there, and everything turns against it: hips, chest, and the bat
    # up through the ball and right round over his shoulder
    dict(base='bat_driveF', name='bat_slogF', cross=1, until=-.30, span=(-.87, .95), lift=-.30, land=-.04, hang=-.20, up=.10,
         hips={-.22: (.21, .77, -.03), -.14: (.27, .735, -.06), -.07: (.34, .70, -.095), 0: (.40, .685, -.125), .07: (.44, .70, -.135), .16: (.46, .73, -.135), .3: (.46, .76, -.12), .9: (.45, .78, -.11)},
         pelvis={-.22: (22, .16, .50), -.14: (34, .06, .40), -.07: (56, -.02, .28), 0: (76, -.08, .18), .07: (88, -.10, .10), .16: (100, -.10, .04), .3: (110, -.08, 0), .9: (110, -.06, 0)},
         chest={-.22: (4, .34, .64), -.14: (14, .18, .62), -.07: (42, 0, .56), 0: (72, -.12, .46), .05: (92, -.17, .40), .10: (110, -.20, .32), .17: (130, -.18, .22), .28: (147, -.14, .12), .45: (152, -.12, .08), .9: (150, -.10, .08)},
         boots=dict(L=[(-9, -.30, .53, .21, 21), (-.04, 9, .80, -.12, 62)], R=[(-9, 9, -.15, .15, -14)]), heel=dict(R={-.12: 0, 0: 34, .1: 54, .3: 56, .9: 52}, Ryaw={-.12: 0, 0: 40, .1: 65, .3: 80, .9: 80}),
         grip={-.24: (-.33, -.14, 0), -.18: (-.31, -.12, .04), -.13: (-.22, -.18, .14), -.09: (-.06, -.28, .22), -.05: (.16, -.38, .22), 0: (.40, -.40, .08), .035: (.47, -.30, -.06), .07: (.45, -.14, -.20), .11: (.31, .05, -.35), .16: (.155, .17, -.425), .22: (.115, .20, -.413), .3: (.075, .19, -.40), .45: (.05, .17, -.39), .9: (.05, .13, -.39)},
         bat={-.24: ((-.25, .95, .15), (.10, -.12, .98)), -.18: (0, 60, 0), -.13: (4, 38, 0), -.09: (22, 14, 4), -.055: (60, -14, 10), -.025: (98, -32, 16), 0: (132, -38, 20), .025: (165, -34, 0), .05: (198, -20, -42), .08: (230, -2, -90), .115: (258, 18, -120), .16: (282, 38, -128), .22: (302, 52, -125), .3: (314, 60, -122), .45: (320, 63, -120), .9: (320, 63, -120)}),
    # The sweep. Down on his back knee behind a long stride, his head low over the front one, the arms out in front of it: the bat comes round flat along the ground and on round him
    dict(base='bat_defendF', name='bat_sweepF', cross=1, until=-.30, span=(-.85, .95), lift=-.28, land=-.06, hang=-.20, up=.09,
         hips={-.24: (.26, .77, -.04), -.17: (.32, .68, -.02), -.09: (.37, .57, 0), 0: (.41, .50, .01), .08: (.43, .47, .02), .2: (.44, .46, .02), .5: (.43, .46, .02), .9: (.42, .47, .02)},
         pelvis={-.24: (50, .34, .34), -.17: (52, .30, .30), -.09: (60, .24, .22), 0: (74, .18, .14), .08: (84, .16, .08), .2: (92, .15, .04), .5: (94, .14, .02), .9: (93, .14, .02)},
         chest={-.24: (58, .44, .56), -.17: (52, .50, .52), -.09: (58, .50, .46), 0: (82, .46, .36), .06: (102, .42, .28), .12: (118, .36, .20), .2: (132, .30, .12), .32: (138, .28, .08), .6: (136, .27, .08), .9: (132, .26, .08)},
         boots=dict(L=[(-9, -.28, .62, .03, 56), (-.06, 9, .86, .14, 62)], R=[(-9, 9, -.12, .16, 4)]), heel=dict(R={-.2: 0, -.1: 30, 0: 50, .1: 60, .9: 60}, Ryaw={-.2: 0, 0: 25, .1: 35, .9: 35}),
         ahead={-.24: (-.22, -.14, .10), -.18: (-.29, -.05, .13), -.13: (-.27, -.07, .18), -.09: (-.18, -.15, .27), -.05: (-.02, -.24, .33), 0: (.22, -.24, .32), .04: (.31, -.16, .35), .08: (.34, -.07, .36), .13: (.32, .02, .36), .19: (.26, .08, .37), .28: (.20, .10, .38), .5: (.18, .09, .38), .9: (.17, .06, .38)},
         bat={-.24: ((-.35, .92, .12), (.10, -.10, .98)), -.18: (2, 52, 0), -.13: (10, 30, 0), -.09: (32, 10, 0), -.055: (70, -4, -2), -.025: (106, -10, -4), 0: (139, -12, -6), .025: (172, -10, -22), .05: (203, -4, -54), .08: (234, 6, -88), .115: (262, 18, -110), .16: (286, 32, -120), .22: (304, 44, -122), .3: (314, 52, -121), .5: (320, 56, -120), .9: (320, 56, -120)}),
    # The slog sweep: from the same knee, but he sits up and swings through it, high over the leg side
    dict(base='bat_defendF', name='bat_slogsweepF', cross=1, until=-.30, span=(-.85, .95), lift=-.28, land=-.06, hang=-.20, up=.09,
         hips={-.24: (.26, .77, -.05), -.17: (.32, .68, -.05), -.09: (.38, .58, -.055), 0: (.42, .53, -.06), .1: (.44, .505, -.06), .3: (.45, .51, -.05), .9: (.43, .52, -.04)},
         pelvis={-.24: (50, .34, .34), -.17: (52, .28, .30), -.09: (62, .18, .20), 0: (80, .08, .10), .08: (92, .04, .04), .2: (104, .02, 0), .9: (106, .02, 0)},
         chest={-.24: (58, .44, .56), -.17: (48, .42, .54), -.09: (54, .34, .50), 0: (84, .18, .38), .06: (106, .08, .30), .12: (126, 0, .22), .2: (142, -.04, .12), .35: (150, -.05, .06), .9: (148, -.04, .06)},
         boots=dict(L=[(-9, -.28, .62, .03, 56), (-.06, 9, .86, .02, 66)], R=[(-9, 9, -.12, .16, 4)]), heel=dict(R={-.2: 0, -.1: 28, 0: 46, .1: 58, .9: 58}, Ryaw={-.2: 0, 0: 32, .1: 45, .9: 45}),
         ahead={-.24: (-.22, -.14, .10), -.18: (-.30, -.03, .12), -.13: (-.28, -.02, .18), -.09: (-.21, -.09, .27), -.05: (-.08, -.15, .35), 0: (.16, -.22, .37), .035: (.27, -.15, .41), .07: (.33, -.02, .40), .11: (.31, .11, .38), .16: (.25, .18, .38), .22: (.18, .20, .38), .3: (.15, .19, .38), .5: (.13, .17, .37), .9: (.13, .13, .37)},
         bat={-.24: ((-.35, .92, .12), (.10, -.10, .98)), -.18: (2, 56, 0), -.13: (8, 36, 0), -.09: (26, 12, 3), -.055: (58, -6, 8), -.025: (92, -14, 14), 0: (121, -16, 18), .025: (150, -12, 0), .05: (180, -2, -34), .08: (212, 12, -78), .115: (244, 28, -108), .16: (272, 43, -120), .22: (296, 54, -122), .3: (312, 60, -121), .5: (320, 63, -120), .9: (320, 63, -120)}),
    # The reverse sweep: on the same knee, the bat laid over to the leg side first, with his wrists turned, and swept the other way
    dict(base='bat_defendF', name='bat_reverseF', cross=1, until=-.30, span=(-.85, .95), lift=-.28, land=-.06, hang=-.24, up=.09,
         hips={-.24: (.26, .77, -.04), -.17: (.32, .68, -.01), -.09: (.38, .57, .03), 0: (.42, .50, .06), .08: (.43, .475, .07), .2: (.43, .465, .07), .5: (.42, .465, .07), .9: (.42, .47, .07)},
         pelvis={-.24: (50, .34, .34), -.17: (54, .30, .30), -.09: (60, .24, .22), 0: (62, .16, .20), .1: (54, .14, .20), .3: (48, .12, .20), .9: (48, .12, .20)},
         chest={-.24: (62, .42, .56), -.17: (72, .46, .46), -.09: (82, .46, .38), -.04: (64, .44, .43), 0: (44, .42, .46), .06: (24, .38, .50), .14: (8, .32, .50), .25: (0, .28, .48), .5: (-4, .26, .46), .9: (0, .26, .44)},
         boots=dict(L=[(-9, -.28, .62, .03, 56), (-.06, 9, .86, .10, 58)], R=[(-9, 9, -.12, .16, 4)]), heel=dict(R={-.2: 0, -.1: 30, 0: 50, .1: 60, .9: 60}, Ryaw={-.2: 0, 0: 20, .1: 22, .9: 22}),
         ahead={-.24: (-.10, -.10, .14), -.17: (.10, 0, .18), -.11: (.20, -.01, .30), -.07: (.15, -.05, .39), -.035: (.07, -.06, .44), 0: (-.02, -.06, .46), .035: (-.12, -.05, .46), .07: (-.20, 0, .44), .12: (-.25, .07, .42), .18: (-.26, .13, .40), .3: (-.24, .16, .39), .9: (-.22, .12, .38)},
         bat={-.24: ((-.10, .96, .20), (.25, -.20, .95)), -.17: ((.20, .84, -.50), (.70, .30, .60)), -.12: (258, 26, 180), -.08: (250, 6, 180), -.045: (236, -6, 184), -.02: (224, -10, 186), 0: (213, -10, 186), .025: (192, -9, 190), .05: (165, -5, 195), .08: (132, 3, 206), .12: (100, 14, 224), .18: (80, 31, 252), .3: (72, 46, 272), .9: (72, 49, 275)}),
    # The scoop: he sits back under it with the blade laid out flat in front of him, its face to the sky, and helps it on over his own head
    dict(base='bat_defendF', name='bat_scoopF', until=-.30, span=(-.85, .95), lift=-.28, land=-.08, hang=-.24, up=.06,
         hips={-.2: (.12, .74, -.04), -.1: (0, .67, -.02), 0: (-.07, .64, 0), .1: (-.09, .65, 0), .3: (-.08, .72, 0), .9: (-.05, .80, 0)},
         pelvis={-.2: (56, .28, .28), -.1: (70, .18, .14), 0: (80, .10, .06), .1: (84, .04, .02), .3: (84, -.04, 0), .9: (82, -.02, 0)},
         chest={-.2: (68, .42, .44), -.1: (80, .40, .28), 0: (86, .30, .16), .1: (88, .14, .10), .2: (88, 0, .06), .3: (88, -.08, .04), .9: (86, -.04, .04)},
         boots=dict(L=[(-9, -.28, .62, .03, 56), (-.08, 9, .60, -.02, 72)], R=[(-9, 9, -.12, .16, 4)]), heel=dict(R={-.2: 0, 0: 8, .9: 6}, Ryaw={-.2: 0, 0: 25, .9: 30}),
         ahead={-.23: (-.16, -.20, .19), -.17: (-.04, -.12, .30), -.12: (.14, -.09, .37), -.08: (.26, -.11, .35), -.04: (.28, -.14, .32), 0: (.25, -.17, .31), .05: (.28, -.08, .33), .1: (.27, .03, .35), .17: (.13, .15, .40), .3: (.05, .18, .41), .9: (.07, .13, .39)},
         bat={-.22: ('r', 40, -2, 118), -.17: ('r', 38, 28, 152), -.12: ('r', 34, 64, 215), -.08: ('r', 29, 92, 262), -.04: ('r', 26, 108, 312), 0: ('r', 24, 116, 360), .04: ('r', 20, 104, 330), .08: ('r', 15, 78, 276), .12: ('r', 10, 50, 232), .17: ('r', 0, 26, 188), .26: ('r', -20, 12, 166), .9: ('r', -20, 12, 166)}),
]

if __name__ == '__main__':
    drawn = []
    for S in STROKES:
        if len(sys.argv) > 1 and S['name'] not in sys.argv[1:]: continue
        c, D = make(S)
        if os.environ.get('OUT') != 'none': M.put(S['name'], c, os.environ.get('OUT', M.COOKED))
        drawn.append(sticks(D))
    if os.environ.get('SHOW'): import cv2; cv2.imwrite(os.environ['SHOW'], cv2.vconcat(drawn))
