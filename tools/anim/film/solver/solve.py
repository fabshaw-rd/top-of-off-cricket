"""A man of bones with a bat in his hands, fitted to the films of one ball: NT moments, 1/60 s apart.

    FILM_BALL=cover_drive_1 FILM_WORK=work python3 solve.py [steps]     reads work/ba.npz (cameras.py), writes work/fit.npz (what tools/anim/film/takes has, and show.py draws)

Unlike the loose points of cameras.py he cannot come apart: bones of one length all through, elbows and knees that are hinges, both hands on one handle, boots that
do not slide while they are down. What it minimises is in loss(), a line for each of those."""
import os, sys, json, numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..'))
import jax, jax.numpy as jnp, marks, world as WO
from marks import VIEWS, KNEE, ST, TRUST, WORK, LEVEL, believed, tick
from scipy.spatial.transform import Rotation as Rot
USE = VIEWS; NV = len(VIEWS); OUT = WORK + '/fit.npz'; STEPS = int(sys.argv[1]) if len(sys.argv) > 1 else 6000; BOOTS = marks.B['boots']; HELD = marks.B.get('held')
z = np.load(WORK + '/ba.npz'); GIVEN = marks.CAMS is not None; SC = 1.0 if GIVEN else 1.012; RW, o0, XW, _ = WO.world(z, SC); cams = z['cams']; dts = z['dts']; NT = XW.shape[0]
KP = [0, 7, 8] + list(range(11, 33)); ki = {k: i for i, k in enumerate(KP)}
Rc = np.stack([Rot.from_rotvec(c[:3]).as_matrix() for c in cams]); CR = jnp.array(Rc @ RW.T); CT = jnp.array(np.stack([r @ o0 + c[3:6] for r, c in zip(Rc, cams)]) * SC); CF = jnp.array(1000 * np.exp(cams[:, 6]))          # the cameras, on the pitch
GROUND = float(np.median(XW[:, [ki[31], ki[32]], 1])); print('ground at', round(GROUND, 3))
D = {v: json.load(open(WORK + '/%s.json' % v)) for v in VIEWS}; rows = []                       # view, tick, point, u, v, weight
for iv, v in enumerate(VIEWS):
    if v not in USE: continue
    tk = lambda n: tick(v, n)
    for n, f in zip(D[v]['names'], D[v]['frames']):
        t = tk(n)
        if not f or not 1.5 <= t <= NT - 3: continue
        for i, k in enumerate(KP):
            if k in (17, 18, 19, 20, 21, 22) or not believed(v, tick(v, n), k): continue
            w = np.clip(f['w'][k][3], 0.02, 1) * TRUST[v] * (0.05 if k in (25, 26) else 0.5 if k in (23, 24) else 1); rows.append((iv, t, i, *f['i'][k], w))
    for n, q in KNEE[v].items():
        for j, k in ((0, 25), (2, 26)):
            if q[j] is not None: rows.append((iv, tk(n), ki[k], q[j], q[j + 1], 6.0 * (q[4] if len(q) > 4 else 1)))
    for k, d in marks.POINT[v].items(): rows += [(iv, tk(n), ki[k], *p[:2], (p[2:] or (1,))[0] * (3.0 if k in (17, 18) else 6.0)) for n, p in d.items() if 1.5 <= tk(n) <= NT - 3]
    for (_, n, i, u, w_, wt) in marks.sightings(v, iv, len(KP), len(KP) + 1):
        if 1.5 <= tk(n) <= NT - 3: rows.append((iv, tk(n), i, u, w_, wt * 1.5))
O = np.array(rows, float); print(len(O), 'sightings'); oV = jnp.array(O[:, 0].astype(int)); oB = jnp.array(O[:, 1]); oK = jnp.array(O[:, 2].astype(int)); oU = jnp.array(O[:, 3:5]); oW = jnp.array(O[:, 5])


def ex(v):
    th2 = jnp.sum(v * v, -1, keepdims=True) + 1e-12; th = jnp.sqrt(th2); a = (jnp.sin(th) / th)[..., None]; b = ((1 - jnp.cos(th)) / th2)[..., None]; x, y, zz = v[..., 0], v[..., 1], v[..., 2]; o = jnp.zeros_like(x)
    K = jnp.stack([jnp.stack([o, -zz, y], -1), jnp.stack([zz, o, -x], -1), jnp.stack([-y, x, o], -1)], -2); return jnp.eye(3) + a * K + b * (K @ K)
mv = lambda R, v: jnp.einsum('...ij,...j->...i', R, jnp.broadcast_to(jnp.asarray(v, dtype=R.dtype), R.shape[:-1]) if jnp.ndim(v) == 1 else v)
LEN0 = dict(uarm=.300, farm=.262, thigh=.432, shin=.435, trunk=.50, sw=.180, hw=.092, foot=.155, blade=.525)
LEN0.update(marks.B.get('len', {}))
LS = dict(uarm=.010, farm=.008, thigh=.010, shin=.010, trunk=.02, sw=.012, hw=.008, foot=.012, blade=.012)
def fk(q, g):
    L = g['len']; Rh = ex(q['rh']); rs = q['rs']; c = Rh @ ex(rs); P = {}; F = {'Hips': Rh, 'Spine': Rh @ ex(.3 * rs), 'Spine1': Rh @ ex(.65 * rs), 'Spine2': c}
    e3 = lambda a, b, d: jnp.stack([jnp.asarray(a) * 1.0, jnp.asarray(b) * 1.0, jnp.asarray(d) * 1.0]); t = L['trunk']; nk = q['p'] + mv(Rh @ ex(.17 * rs), e3(0, .33 * t, 0)) + mv(Rh @ ex(.5 * rs), e3(0, .33 * t, 0)) + mv(Rh @ ex(.85 * rs), e3(0, .34 * t, 0)); P['neck'] = nk
    F['Neck'] = c @ ex(.4 * q['hd']); hd = F['Head'] = c @ ex(q['hd']); hc = nk + mv(F['Neck'], jnp.array([0, .115, .015])); P['head'] = hc; P['nose'] = hc + mv(hd, g['nose']); P['earL'] = hc + mv(hd, g['ear']); P['earR'] = hc + mv(hd, g['ear'] * jnp.array([-1., 1, 1]))
    for s, S, m in ((0, 'L', 1.0), (1, 'R', -1.0)):
        cl = q['cl'][:, s]; o = jnp.zeros_like(cl[:, 0]); Rq = c @ ex(jnp.stack([o, -m * cl[:, 1], m * cl[:, 0]], -1)); F['Sh' + S] = Rq; a = nk + mv(c, jnp.array([m * .02, -.03, 0])) + mv(Rq, e3(m * (L['sw'] - .02), -.02, 0)); P['sho' + S] = a
        Ra = c @ ex(q['ra'][:, s]); F['Arm' + S] = Ra; b = a + mv(Ra, e3(m * L['uarm'], 0, 0)); P['elb' + S] = b; Rf = Ra @ ex(jnp.stack([o, -m * q['el'][:, s], o], -1)); F['Fore' + S] = Rf; P['wri' + S] = b + mv(Rf, e3(m * L['farm'], 0, 0)); P['cuf' + S] = b + mv(Rf, e3(m * L['farm'] * .78, 0, 0))
        h = q['p'] + mv(Rh, e3(m * L['hw'], 0, 0)); P['hip' + S] = h; Rt = Rh @ ex(q['rl'][:, s]); F['Up' + S] = Rt; k = h + mv(Rt, e3(0, -L['thigh'], 0)); P['kne' + S] = k; Rk = Rt @ ex(jnp.stack([q['kn'][:, s], o, o], -1)); F['Leg' + S] = Rk; n = k + mv(Rk, e3(0, -L['shin'], 0)); P['ank' + S] = n
        Rn = Rk @ ex(q['an'][:, s]); F['Foot' + S] = Rn; P['hee' + S] = n + mv(Rn, jnp.array([0, -.075, -.055])); P['toe' + S] = n + mv(Rn, e3(0, -.080, L['foot'])); P['tip' + S] = n + mv(Rn, e3(0, -.085, L['foot'] + .03))
    Rb = ex(q['rb']); F['Bat'] = Rb; P['top'] = q['g']; P['btoe'] = q['g'] + mv(Rb, e3(0, L['blade'], 0)); return P, F                   # the bat's own Y runs from the hands to the toe, its Z out of the face
ORDER = ['nose', 'earL', 'earR', 'shoL', 'shoR', 'elbL', 'elbR', 'wriL', 'wriR', 'cufL', 'cufR', None, None, None, None, 'hipL', 'hipR', 'kneL', 'kneR', 'ankL', 'ankR', 'heeL', 'heeR', 'toeL', 'toeR', 'btoe', 'top']
OFF = {k: i for i, k in enumerate(ORDER) if k}
def points(P): zero = jnp.zeros_like(P['nose']); return jnp.stack([P[k] if k else zero for k in ORDER], 1)
def project(g, iv, X): Y = jnp.einsum('nij,nj->ni', (ex(g['cr']) @ CR)[iv], X - CC) + (jnp.einsum('vij,j->vi', CR, CC) + CT + g['ct'])[iv]; f = (CF * jnp.exp(g['cf']))[iv]; return jnp.stack([640 + f * Y[:, 0] / Y[:, 2], 360 + f * Y[:, 1] / Y[:, 2]], -1)
def when(g, iv, base): t = base + g['dt'][iv]; i = jnp.clip(jnp.floor(t), 0, NT - 2).astype(int); return i, t - i
def posts(g): x = g['gap'] * jnp.array([1., 0, -1, 1, 0, -1, 1, 0, -1]); y = jnp.concatenate([jnp.full(3, g['high']), g['white'], jnp.zeros(3)]); return jnp.stack([x, y, jnp.zeros(9)], -1)
CC = jnp.array(np.median(XW[:, [ki[23], ki[24]]], (0, 1)))                     # (each camera is turned about him, not about the stumps)
stO = np.array([(VIEWS.index(v), j, *p) for v in ST if v in USE for j, p in enumerate(ST[v]) if p], float).reshape(-1, 4); XST = (z['Xst'] - o0) @ RW.T * SC
SM = dict(p=.0035, rh=.014, rs=.014, hd=.014, cl=.012, ra=.050, el=.045, rl=.024, kn=.028, an=.035, g=.030, rb=.090); SM.update(marks.B.get('loosen', {}))
CORN = marks.EDGES
cV, cT, cY, cU, cW = (jnp.array(np.array(x)) for x in zip(*[(VIEWS.index(r[0]), tick(r[0], r[1]), float(r[2]), (r[3], r[4]), r[5]) for r in CORN if r[0] in USE])) if CORN else (None,) * 5
LOOSE = jnp.array([marks.V[v].get('slack', [.004, .01, .01] if GIVEN else [*marks.B['loose'], .10]) for v in VIEWS]); WHOLE = all(any(ST[v][j] for v in VIEWS) for j in range(9)); STILL = [] if GIVEN else marks.B.get('still', []) + ([] if WHOLE else [{v: ST[v][j] for v in VIEWS if ST[v][j]} for j in range(9)]); sO = np.array([(VIEWS.index(v), j, *p[v], p.get('w', 1.0)) for j, p in enumerate(STILL) for v in VIEWS if v in p], float).reshape(-1, 5); LV = [(VIEWS.index(v), *LEVEL[v]) for v in VIEWS if LEVEL[v] and not GIVEN and sum(bool(p.get('ground')) for p in STILL) < 4]
spans = lambda L: jnp.array([1.0 if any(a <= t <= b for a, b in L) else 0.0 for t in range(NT)])
gm = lambda e2, c: e2 / (1 + e2 / (c * c))
def loss(par, c, parts=False):
    q, g = par['q'], par['g']; P, F = fk(q, g); X = points(P); oT, oA = when(g, oV, oB); A = X[oT, oK]; B = X[oT + 1, oK]; b = jnp.concatenate([g['b'], jnp.zeros((NV, 2, 2))], 1)[oV, oK]; r = project(g, oV, A + (B - A) * oA[:, None]) - oU
    E = dict(seen=jnp.sum(oW * gm(jnp.sum((r - b) ** 2, -1) / 16.0, jnp.where(oK >= len(KP), 100.0, c / 4.0))), bias=jnp.sum((g['b'] / 5.0) ** 2))
    if CORN:
        tt, a = when(g, cV, cT); a = a[:, None]; pos = lambda f: f[tt] + (f[tt + 1] - f[tt]) * a; Rb = F['Bat']; w = pos(P['top'] + mv(Rb, jnp.array([.054, 0., 0]))) * (1 - cY[:, None]) + pos(P['btoe'] + mv(Rb, jnp.array([.054, 0., 0]))) * cY[:, None]; w2 = pos(P['top'] - mv(Rb, jnp.array([.054, 0., 0]))) * (1 - cY[:, None]) + pos(P['btoe'] - mv(Rb, jnp.array([.054, 0., 0]))) * cY[:, None]
        E['edge'] = jnp.sum(cW * jnp.sum((project(g, cV, w) - project(g, cV, w2) - cU) ** 2, -1) / 9.0)
    E['cam'] = jnp.sum((g['cr'] / LOOSE[:, :1]) ** 2) + jnp.sum((g['ct'] / LOOSE[:, 1:2]) ** 2) + jnp.sum((g['cf'] / LOOSE[:, 2]) ** 2) + jnp.sum(((g['dt'] - jnp.array(dts)) / jnp.array([.001] + [1.5] * (NV - 1))) ** 2); E['stumps'] = (WHOLE and not GIVEN) * jnp.sum((project(g, jnp.array(stO[:, 0].astype(int)), posts(g)[jnp.array(stO[:, 1].astype(int))]) - jnp.array(stO[:, 2:4])) ** 2) / 2.25 if len(stO) else 0.0
    for iv, x1, y1, x2, y2 in LV:                          # a crease: as far in front of the stumps as it is, but as straight as they are
        a, b = project(g, jnp.array([iv, iv]), jnp.stack([jnp.array([1.5, 0., 0.]), jnp.array([-1.5, 0., 0.])]) - jnp.array([0., 0., 1.0]) * g['cz']); n_ = jnp.array([a[1] - b[1], b[0] - a[0]]); n_ = n_ / jnp.linalg.norm(n_); E['level%d' % iv] = ((jnp.dot(n_, jnp.array([x1, y1]) - a) / 1.5) ** 2 + (jnp.dot(n_, jnp.array([x2, y2]) - a) / 1.5) ** 2 + ((g['cz'] - 1.22) / .15) ** 2) * 4
    if STILL: E['still'] = jnp.sum(jnp.array(sO[:, 4:]) ** 2 * gm(((project(g, jnp.array(sO[:, 0].astype(int)), g['st'][jnp.array(sO[:, 1].astype(int))]) - jnp.array(sO[:, 2:4])) / 1.5) ** 2, 4.0)) + sum((g['st'][j, 1] / .008) ** 2 for j, p in enumerate(STILL) if p.get('ground'))
    for k, s in SM.items(): d = q[k][2:] - 2 * q[k][1:-1] + q[k][:-2]; E['sm_' + k] = jnp.sum((d / s) ** 2) * .5
    late = jnp.where(jnp.arange(NT - 1) > (HELD or 9e9), 1.0, 0.0)[:, None]; E['held'] = jnp.sum(late * ((q['rb'][1:] - q['rb'][:-1]) / .012) ** 2) + jnp.sum(late * ((q['g'][1:] - q['g'][:-1]) / .006) ** 2)
    # what a body does not like: a twisted spine, shrugged shoulders, an elbow or a knee past straight
    E['ease'] = .10 * (jnp.sum((q['rs'] / .5) ** 2) + jnp.sum((q['hd'] / .7) ** 2) + jnp.sum((q['cl'] / .25) ** 2) * 2 + jnp.sum((q['an'] / jnp.array([.6, .25, .25])) ** 2)); past = lambda x, lo, hi: jnp.sum(jnp.maximum(0, lo - x) ** 2 + jnp.maximum(0, x - hi) ** 2)
    E['stops'] = 400 * (past(q['el'], .08, 2.5) + past(q['kn'], .06, 2.4))
    # both hands are on the handle: the joint of each wrist about 8 cm off it
    B_ = F['Bat'][:, :, 1]; hl, hr = q['g'] - .205 * B_, q['g'] - .085 * B_; E['grip'] = jnp.sum(((jnp.linalg.norm(P['wriL'] - hl, axis=-1) - .080) / .012) ** 2 + ((jnp.linalg.norm(P['wriR'] - hr, axis=-1) - .080) / .012) ** 2)
    # boots: each one stands still on the ground when it does (marks.py, boots)
    down = lambda X_, on, s: jnp.sum(on[1:, None] * ((X_[1:] - X_[:-1]) / s) ** 2); E['plant'] = 0; E['floor'] = 0
    for S in ('L', 'R'):
        ball, heel = spans(BOOTS[S]['down']), spans(BOOTS[S]['heel']); E['plant'] += down(P['toe' + S], ball, .0021) + down(P['hee' + S], heel, .0025); lo = [P[k + S][:, 1] - g['gnd'] for k in ('toe', 'hee', 'tip')]; E['floor'] += sum(jnp.sum(jnp.minimum(0, x) ** 2) for x in lo) / .004 ** 2 + jnp.sum(ball * (lo[0] / .009) ** 2) + jnp.sum(heel * (lo[1] / .008) ** 2)
    size = lambda k: 1.0 if k == 'blade' else g['size']; E['len'] = sum(((g['len'][k] / size(k) - LEN0[k]) / LS[k]) ** 2 for k in LEN0) * 20 + ((g['size'] - 1) / .02) ** 2 * GIVEN + ((g['size'] - 1) / .0001) ** 2 * (not GIVEN) + ((g['gnd'] - .03) / .004) ** 2 * 20 * GIVEN + 20 * jnp.sum(((g['nose'] - jnp.array([0, .02, .11])) / .015) ** 2) + 20 * jnp.sum(((g['ear'] - jnp.array([.075, .02, .0])) / .015) ** 2)
    return E if parts else sum(E.values())


def rolled(y, z0, T, G):
    """How the bat is turned about its own length to begin with. What was seen across the blade says it for some pictures, two ways round as often as not; the way through all
    of them that turns it the least is taken (dynamic programming), for the fit cannot get from one of those to the other by itself."""
    n = len(y); e = np.zeros((n, 3)); e[0] = z0[0]
    for t in range(1, n): v = Rot.from_rotvec(np.cross(y[t - 1], y[t])).apply(e[t - 1]); v -= y[t] * np.dot(v, y[t]); e[t] = v / np.linalg.norm(v)
    f = np.cross(y, e); M = 72; th = np.arange(M) * 2 * np.pi / M; C = np.zeros((n, M)); C[0] = .02 * (1 - np.cos(th)); X = lambda t: np.cos(th)[:, None] * np.cross(y[t], e[t]) + np.sin(th)[:, None] * np.cross(y[t], f[t]); cr, ct, cf = np.asarray(CR), np.asarray(CT), np.asarray(CF)
    def px(iv, P): Y = P @ cr[iv].T + ct[iv]; return cf[iv] * Y[..., :2] / Y[..., 2:]
    for v, k, a, dx, dy, w in marks.EDGES:
        iv = VIEWS.index(v); tt = tick(v, k) + dts[iv]; t = int(np.clip(round(tt), 0, n - 1)); mid = G[t] * (1 - a) + T[t] * a; d = X(t) * .054; C[t] += w * np.minimum(16, np.sum((px(iv, mid + d) - px(iv, mid - d) - [dx, dy]) ** 2, -1) / 36)
    J = np.arange(-9, 10); B = C[0].copy(); frm = np.zeros((n, M), int)
    for t in range(1, n): A = np.stack([np.roll(B, j) + .035 * j * j for j in J]); k = A.argmin(0); frm[t] = (np.arange(M) - J[k]) % M; B = A.min(0) + C[t]
    k = int(B.argmin()); way = [k]
    for t in range(n - 1, 0, -1): k = frm[t][k]; way.append(k)
    from scipy.ndimage import gaussian_filter1d
    a = gaussian_filter1d(np.unwrap(th[np.array(way[::-1])]), 1.2, mode='nearest'); zz = np.cos(a)[:, None] * e + np.sin(a)[:, None] * f; return np.stack([np.cross(y, zz), y, zz], -1)


def start():
    import pose_clip as PC, mocap as M
    X = np.zeros((NT, 33, 3)); X[:] = XW[:, ki[0]][:, None]
    for k in KP: X[:, k] = XW[:, ki[k]]
    T, G = XW[:, len(KP)], XW[:, len(KP) + 1]; y = (T - G) / np.linalg.norm(T - G, axis=-1, keepdims=True); X[:, 15], X[:, 16] = G - .205 * y, G - .085 * y                       # (the hands are where the bat is)
    X = M.low_pass(X, 60, 6); P = np.zeros((NT, PC.N, 3)); mid = lambda a, b: (X[:, a] + X[:, b]) / 2; J = PC.J; P[:, J['Hips']] = mid(23, 24); P[:, J['Neck']] = mid(11, 12)
    for S, o in (('Left', 0), ('Right', 1)):
        for n, k in (('Arm', 11), ('ForeArm', 13), ('Hand', 15), ('UpLeg', 23), ('Leg', 25), ('Foot', 27), ('ToeBase', 31)): P[:, J[S + n]] = X[:, k + o]
    R = Rot.from_quat(PC.turns(P, X, 60, 6).reshape(-1, 4)).as_matrix().reshape(NT, PC.N, 3, 3); W = {n: R[:, J[n]] for n in J}; rel = lambda A, B: np.einsum('nji,njk->nik', A, B)
    def rv(M_, near=None):
        v = Rot.from_matrix(M_).as_rotvec()
        for i in range(1, len(v)):                         # the same turn, written the way that follows on from the one before
            n = np.linalg.norm(v[i]); 
            if n > 1e-6: alt = v[i] * (1 - 2 * np.pi / n); v[i] = alt if np.linalg.norm(alt - v[i - 1]) < np.linalg.norm(v[i] - v[i - 1]) else v[i]
        return v
    def calm(M_):                                          # a leg that is all but straight does not say which way its knee faces: what it says before and after does
        from scipy.ndimage import median_filter
        Q = Rot.from_matrix(M_).as_quat(); tw = np.unwrap(2 * np.arctan2(Q[:, 1], Q[:, 3]), period=2 * np.pi); tw = (tw + np.pi) % (2 * np.pi) - np.pi; good = np.abs(tw) < 1.4; tw = np.interp(np.arange(len(tw)), np.where(good)[0], tw[good]) if good.sum() > 5 else tw * 0; new = median_filter(tw, 31, mode='nearest'); return (Rot.from_matrix(M_) * Rot.from_rotvec(np.stack([tw * 0, new - 2 * np.arctan2(Q[:, 1], Q[:, 3]), tw * 0], -1))).as_matrix()
    ang = lambda a, b, c: np.arccos(np.clip(np.sum((b - a) * (c - b), -1) / np.linalg.norm(b - a, axis=-1) / np.linalg.norm(c - b, axis=-1), -1, 1)); q = dict(p=P[:, 0], rh=rv(W['Hips']), rs=rv(rel(W['Hips'], W['Spine2'])), hd=rv(rel(W['Spine2'], W['Head'])), cl=np.zeros((NT, 2, 2)))
    q['ra'] = np.stack([rv(rel(W['Spine2'], W[S + 'Arm'])) for S in ('Left', 'Right')], 1); q['el'] = np.stack([ang(X[:, 11 + o], X[:, 13 + o], X[:, 15 + o]) for o in (0, 1)], 1); q['rl'] = np.stack([rv(calm(rel(W['Hips'], W[S + 'UpLeg']))) for S in ('Left', 'Right')], 1); q['kn'] = np.stack([ang(X[:, 23 + o], X[:, 25 + o], X[:, 27 + o]) for o in (0, 1)], 1); q['an'] = np.zeros((NT, 2, 3))              # (the finder's toes are not to be begun with)
    T, G = XW[:, len(KP)], XW[:, len(KP) + 1]; y = (T - G) / np.linalg.norm(T - G, axis=-1, keepdims=True); zz = np.tile([1.0, 0, 0], (NT, 1)); zz = zz - y * np.sum(y * zz, -1, keepdims=True); zz /= np.linalg.norm(zz, axis=-1, keepdims=True); q['g'] = G; q['rb'] = rv(rolled(y, zz, T, G) if os.environ.get('ROLL') != '0' else np.stack([np.cross(y, zz), y, zz], -1))
    g = dict(len={k: float(v) for k, v in LEN0.items()}, b=np.zeros((NV, len(KP), 2)), nose=np.array([0, .02, .11]), ear=np.array([.075, .02, .0]), cr=np.zeros((NV, 3)), ct=np.zeros((NV, 3)), cf=np.zeros(NV), dt=np.array(dts), gap=np.float32(.11), high=np.float32(.70), white=np.array([.12] * 3, np.float32), gnd=np.float32(GROUND), cz=np.float32(1.22), size=np.float32(1.0), st=np.concatenate([XST[9:]] + ([] if WHOLE else [XST[:9]])).astype(np.float32).reshape(-1, 3)); return dict(q={k: np.array(v, np.float32) for k, v in q.items()}, g=g)


def run(par, steps, c0=40.0, c1=11.0, lr=.012):
    par = jax.tree_util.tree_map(lambda x: jnp.asarray(x, jnp.float32), par); m = jax.tree_util.tree_map(jnp.zeros_like, par); v = jax.tree_util.tree_map(jnp.zeros_like, par); G = jax.value_and_grad(loss)
    @jax.jit
    def chunk(par, m, v, i0):
        def one(s, i):
            par, m, v = s; f = i / steps; c = c0 * (c1 / c0) ** jnp.minimum(1.0, f / .5); r = lr * jnp.minimum(1.0, (i + 1) / 80) * (.02 + .98 * .5 * (1 + jnp.cos(jnp.pi * f))); l, d = G(par, c); m = jax.tree_util.tree_map(lambda a, b: .9 * a + .1 * b, m, d); v = jax.tree_util.tree_map(lambda a, b: .999 * a + .001 * b * b, v, d); k1, k2 = 1 - .9 ** (i + 1), 1 - .999 ** (i + 1)
            sc = dict(q={k: (.35 if k in ('p', 'g') else 1.0) for k in par['q']}, g=dict(len={k: .15 for k in par['g']['len']}, b=60.0, nose=.1, ear=.1, cr=.12, ct=.4, cf=.12, dt=4.0, gap=.1, high=.2, white=.2, gnd=.1, cz=.2, st=.2, size=.1)); par = jax.tree_util.tree_map(lambda p, a, b, s_: p - r * s_ * (a / k1) / (jnp.sqrt(b / k2) + 1e-8), par, m, v, sc); return (par, m, v), l
        return jax.lax.scan(one, (par, m, v), i0 + jnp.arange(250.0))
    for i in range(0, steps, 250):
        (par, m, v), l = chunk(par, m, v, float(i))
        if i % 1500 == 0 or i + 250 >= steps: print('%5d  %.0f' % (i, l[-1]), flush=True)
    return par


if __name__ == '__main__':
    par = run(start(), STEPS); E = loss(par, 11.0, True); print({k: round(float(v)) for k, v in E.items()}); q, g = par['q'], par['g']; P, F = fk(q, g); print('bones', {k: round(float(v), 3) for k, v in g['len'].items()})
    X = points(P); oT, oA = when(g, oV, oB); A = X[oT, oK]; r = np.asarray(project(g, oV, A + (X[oT + 1, oK] - A) * oA[:, None]) - oU); e = np.linalg.norm(r, axis=1); v_, k_ = np.asarray(oV), np.asarray(oK); print('size %.3f' % float(g['size']), 'ground', round(float(g['gnd']), 3), 'stumps', round(float(g['high']), 3), 'gap', round(float(g['gap']), 3), 'clocks', np.round(np.asarray(g['dt']), 2), 'cameras turned (deg)', np.round(np.degrees(np.asarray(g['cr'])), 1).tolist(), 'moved', np.round(np.asarray(g['ct']), 2).tolist(), 'lens', np.round(np.asarray(jnp.exp(g['cf'])), 3)); print('miss, median px:'); print('        ' + '  '.join('%5s' % n for n in ORDER if n))
    for v in USE: iv = VIEWS.index(v); print('  %s     ' % v + '  '.join('%5.1f' % np.median(e[(v_ == iv) & (k_ == i)]) if ((v_ == iv) & (k_ == i)).any() else '    -' for i, n in enumerate(ORDER) if n))
    np.savez(OUT, **{'q_' + k: np.asarray(v) for k, v in q.items()}, **{'P_' + k: np.asarray(v) for k, v in P.items()}, **{'F_' + k: np.asarray(v) for k, v in F.items()}, **{'len_' + k: np.asarray(v) for k, v in g['len'].items()}, b=np.asarray(g['b']), nose=np.asarray(g['nose']), ear=np.asarray(g['ear']), CR=np.asarray(ex(g['cr']) @ CR), CT=np.asarray(jnp.einsum('vij,j->vi', CR, CC) + CT + g['ct'] - jnp.einsum('vij,j->vi', ex(g['cr']) @ CR, CC)), CF=np.asarray(CF * jnp.exp(g['cf'])), dts=np.asarray(g['dt']), ground=float(g['gnd']))
