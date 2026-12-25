"""Where every camera of a net stood, from what stands still in its pictures and what is known of its shape: a wicket on its base, a crease. All the films taken in
one net at once, whatever ball they show: two cameras alone cannot tell their lenses from how deep things are, four with a wicket and a crease can.

    FILM_BALL=back_foot_punch python3 still.py            reads balls/<name>.json, net -> prints the cameras, and writes them beside the ball (cams)
    FILM_BALL=flick,defence,straight python3 still.py     several balls filmed by the same cameras: the bat of every one of them helps to say where they stood. (moved: how far
                                                          a ball's picture has slipped against the net's, in pixels: somebody has touched the tripod)

The pitch: x to the off side, y up, z away from the bowler, metres, from the foot of the middle stump."""
import json, os, sys, numpy as np
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Rot
sampson = lambda F, a, b: (lambda a, b: (lambda Fa, Fb: np.sum(b * Fa, 1) / np.sqrt(Fa[:, 0] ** 2 + Fa[:, 1] ** 2 + Fb[:, 0] ** 2 + Fb[:, 1] ** 2))(a @ F.T, b @ F))(np.c_[a, np.ones(len(a))], np.c_[b, np.ones(len(b))])
HERE = os.path.dirname(os.path.abspath(__file__))
# the things, and what is known of them: name -> (x, y, z), each with how far out it may be
def things(p, N):
    """the wicket and the crease from a few numbers"""
    s, H, J, D, xo, xl, a, b1, b2, h = p[:10]; e = p[10:].reshape(-1, 3); base = dict(offTop=(s, H, 0), midTop=(0, H, 0), legTop=(-s, H, 0), offJ=(s, J, 0), midJ=(0, J, 0), legJ=(-s, J, 0), offFootB=(s + a, 0, -b1), offFootK=(s + a, 0, b2), legFootB=(-s - a, 0, -b1), legFootK=(-s - a, 0, b2), offFootBt=(s + a, h, -b1), offFootKt=(s + a, h, b2), legFootBt=(-s - a, h, -b1), legFootKt=(-s - a, h, b2), creaseOff=(xo, 0, -D), creaseLeg=(xl, 0, -D)); return {k: np.array(base[k]) + e[i] for i, k in enumerate(N)}
FREE = dict(offTop=(.014, .004, .014), midTop=(.018, .004, .014), legTop=(.014, .004, .014), offJ=(.004, .004, .004), midJ=(.004, .004, .004), legJ=(.004, .004, .004), offFootB=(.006, .003, .006), offFootK=(.006, .003, .006), legFootB=(.006, .003, .006), legFootK=(.006, .003, .006), offFootBt=(.006, .003, .006), offFootKt=(.006, .003, .006), legFootBt=(.006, .003, .006), legFootKt=(.006, .003, .006), creaseOff=(.0001, .008, .015), creaseLeg=(.0001, .008, .015))
P0 = np.array([.0993, .776, .06, 1.25, .6, -.6, .01, .18, .20, .03]); S0 = np.array([.004, .001, .02, .2, .5, .5, .03, .08, .08, .01])      # (the scale is the wicket's height: 71.1 cm and its base)


FLIP = np.diag([1.0, -1.0, -1.0])
def cam(c): R = FLIP @ Rot.from_euler('yxz', c[3:6]).as_matrix(); return R, c[:3], 1000 * np.exp(c[6])          # R: the pitch -> the camera (x right, y down, z ahead); turned about the upright, then nodded, then rolled
def look(eye, at): z = np.array(at) - eye; z /= np.linalg.norm(z); x = np.cross(z, [0, 1, 0]); x /= np.linalg.norm(x); y = np.cross(z, x); return np.stack([x, y, z])
def project(c, X): R, o, f = cam(c); Y = (np.atleast_2d(X) - o) @ R.T; return np.stack([640 + f * Y[:, 0] / Y[:, 2], 360 + f * Y[:, 1] / Y[:, 2]], -1)


def bats(ball, name=''):
    """The two ends of the bat, wherever two films of one ball both show it: they reach where nothing stands still, up by his head."""
    from scipy.interpolate import CubicSpline
    vs = list(ball['views']); out = []
    def track(v, end): q = ball['views'][v]; r = np.array([((int(n) - q['t0']) * q['rate'], *(np.array(p[2 * end:2 * end + 2]) - q.get('moved', (0, 0)))) for n, p in sorted(q['bat'].items(), key=lambda x: int(x[0])) if (p[4:] or [1, 1])[end] >= .7]).reshape(-1, 3); return r[:, 0], r[:, 1:]
    for v in vs[1:]:
        for end in (0, 1):
            ta, pa = track(vs[0], end); tb, pb = track(v, end)
            if len(ta) < 5 or len(tb) < 5: continue
            gap = np.array([np.min(np.abs(ta - t)) + np.diff(ta)[min(np.searchsorted(ta, t), len(ta) - 2)] * .25 for t in tb]); m = (tb > ta[0] + 2) & (tb < ta[-1] - 2) & (gap < 6); out.append((vs[0], v, CubicSpline(ta, pa), tb[m], pb[m], name + v))
    return out


def calibrate(net, talk=True, moving=()):
    V = list(net); N = sorted({k for v in V for k in net[v]['see'] if k in FREE}); sg = np.array([FREE[k] for k in N]).ravel(); x0 = [P0, np.zeros(len(N) * 3)]
    for v in V: c = net[v]; R = look(np.array(c['at'], float), c.get('looks', (0.2, .8, -1.2))); x0.append(np.r_[c['at'], Rot.from_matrix(FLIP @ R).as_euler('yxz'), np.log(c['lens'] / 1000)])
    nP = 10 + len(N) * 3; other = sorted({b[5] for b in moving}); x0 = np.concatenate(x0 + [np.zeros(len(other))]); nC = nP + 7 * len(V); uv = {v: (list(k for k in net[v]['see'] if k in FREE), np.array([net[v]['see'][k][:2] for k in net[v]['see'] if k in FREE], float), np.array([(net[v]['see'][k] + [1])[2] for k in net[v]['see'] if k in FREE], float)) for v in V}
    def res(x, parts=False):
        T = things(x[:nP], N); out = [(x[:10] - P0) / S0, x[10:nP] / sg]
        for i, v in enumerate(V):
            c = x[nP + 7 * i:nP + 7 * i + 7]; ks, p, w = uv[v]; r = (project(c, np.array([T[k] for k in ks])) - p) * w[:, None] / .8; out.append(r.ravel())
            for (a, b, px) in net[v].get('lines', []): q = project(c, np.stack([T[a], T[b]])); d = q[1] - q[0]; n = np.array([-d[1], d[0]]) / np.linalg.norm(d); out.append([n @ (np.array(px) - q[0]) / 1.0])
            for x1, y1, x2, y2 in net[v].get('upright', []): R, o, f = cam(c); u = R @ np.array([0, 1.0, 0]); d = np.array([f * u[0] + (640 - x1) * u[2], f * u[1] + (360 - y1) * u[2]]); d /= np.linalg.norm(d); out.append([(d[0] * (y2 - y1) - d[1] * (x2 - x1)) / 2.0])                      # (a post, anywhere: its picture runs to where all uprights meet)
            out.append([(c[6] - np.log(net[v]['lens'] / 1000)) / net[v].get('sure', .5), c[5] / np.radians(2), (c[1] - 1.2) / .6])                       # (a tripod: about level, about so high)
        for A, C_, f, tb, pb, ck in moving:                       # (Sampson's distance, as in pair.py)
            (Ra, oa, fa), (Rc, oc, fc) = (cam(x[nP + 7 * V.index(v):nP + 7 * V.index(v) + 7]) for v in (A, C_)); R = Rc @ Ra.T; t = Rc @ (oa - oc); t = t / np.linalg.norm(t); E = np.array([[0, -t[2], t[1]], [t[2], 0, -t[0]], [-t[1], t[0], 0]]) @ R; Ka, Kc = (np.array([[1 / q, 0, -640 / q], [0, 1 / q, -360 / q], [0, 0, 1]]) for q in (fa, fc)); out.append(sampson(Kc.T @ E @ Ka, f(tb + x[nC + other.index(ck)]), pb) / 1.5)
        out.append(x[nC:] / 1.0)
        return (T, out) if parts else np.concatenate([np.ravel(o) for o in out])
    best = None; rng = np.random.default_rng(1)
    for t in range(12):
        x = x0.copy()
        if t: x[nP:nC] += np.tile([.5, .2, .5, .05, .05, .01, .15], len(V)) * rng.normal(size=7 * len(V))
        try: r = least_squares(res, x, loss='soft_l1', f_scale=2.0, max_nfev=400, x_scale='jac')
        except Exception: continue
        if best is None or r.cost < best.cost: best = r
    x = best.x; T, out = res(x, True); C = {v: x[nP + 7 * i:nP + 7 * i + 7] for i, v in enumerate(V)}
    if talk:
        print('cost %.1f' % best.cost, dict(zip(('half the row', 'height', 'bar', 'crease', 'its off end', 'its leg end', 'foot out', 'front', 'back', 'high'), np.round(x[:10], 3))))
        for v in V: ks, p, w = uv[v]; e = project(C[v], np.array([T[k] for k in ks])) - p; print(v, 'at', np.round(C[v][:3], 2), 'lens %.0f' % (1000 * np.exp(C[v][6])), 'nod %.1f roll %.1f' % (np.degrees(C[v][4]), np.degrees(C[v][5])), 'out by', {k: np.round(q, 1).tolist() for k, q in zip(ks, e)})
        print({k: np.round(q, 3).tolist() for k, q in T.items()})
        if moving: print('bat: out by (px)', [(b[5], np.round(np.median(np.abs(o)) * 1.5, 2), np.round(np.abs(o).max() * 1.5, 1)) for b, o in zip(moving, out[-1 - len(moving):-1])], 'clocks', dict(zip(other, np.round(x[nC:], 2))))
    return C, T
def turned(c, v, ball):
    """That camera for a ball whose picture has slipped: turned by as much as it takes."""
    R, o, f = cam(c); dx, dy = ball['views'].get(v, {}).get('moved', (0, 0)); return Rot.from_rotvec([-dy / f, dx / f, 0]).as_matrix() @ R, o, f


if __name__ == '__main__':
    fs = [os.path.join(HERE, 'balls', b + '.json') for b in os.environ.get('FILM_BALL', '').split(',')]; Bs = [json.load(open(f)) for f in fs]; C, T = calibrate(Bs[0]['net'], moving=sum([bats(B, '%d ' % i if len(Bs) > 1 else '') for i, B in enumerate(Bs)], []) if '--still' not in sys.argv else ())
    for f, B in zip(fs, Bs):
        B['cams'] = {v: (lambda R, o, l: [*Rot.from_matrix(R).as_rotvec(), *(-R @ o), float(np.log(l / 1000))])(*turned(c, v, B)) for v, c in C.items()}; B['things'] = {k: q.tolist() for k, q in T.items()}
        if '--look' not in sys.argv: json.dump(B, open(f, 'w'))
