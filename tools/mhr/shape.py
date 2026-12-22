"""Step 3. Choose people. A build is asked for in tape-measure numbers (centimetres); Meta's body then finds the likeliest man who has them."""
import numpy as np, sys
import mhr
from scipy.spatial import ConvexHull
import os; B = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data') + '/'; f = np.load(B + 'fit.npz'); X0 = f['x']; ID0 = f['ident']; m = mhr.Model(); J = {n: f['j'][i] for i, n in enumerate(mhr.joints)}
Wj = m.WM; pick = lambda *k: Wj[:, [i for i, n in enumerate(mhr.joints) if any(s in n for s in k)]].sum(1)
arm = pick('uparm', 'lowarm', 'wrist', 'thumb', 'index', 'middle', 'ring', 'pinky'); armL = pick('l_uparm', 'l_lowarm', 'l_wrist'); legL = pick('l_upleg', 'l_lowleg', 'l_foot'); legR = pick('r_upleg', 'r_lowleg'); FA = mhr.F
_, _, K0 = m(X0, ID0, parts=True)                                     # the pose never changes here: how each point is carried by the bones, and what the bend of the joints adds
_, _, jp = mhr.fk(X0); h = mhr.shapes_on(jp); CORR = (h.astype(np.float32) @ m.C).reshape(-1, 3)
def body(ident):
    v = m.rest(ident).reshape(-1, 3) + CORR; return ((K0[:, :, :3] @ v[:, :, None])[:, :, 0] + K0[:, :, 3]) / 100
BAS = np.stack([((K0[:, :, :3] @ (m.S[i].reshape(-1, 3))[:, :, None])[:, :, 0] / 100) for i in range(45)]); V00 = body(np.zeros(45)); m.C = None        # it is linear in the build
def person(ident): return V00 + np.tensordot(np.asarray(ident, float), BAS[:len(ident)], 1)
edges = np.unique(np.sort(np.concatenate([FA[:, [0, 1]], FA[:, [1, 2]], FA[:, [2, 0]]]), 1), axis=0)
def cut(o, n, keep):
    d = (V00 - o) @ n; a, b = d[edges[:, 0]], d[edges[:, 1]]; k = (a * b < 0) & keep[edges[:, 0]] & keep[edges[:, 1]]; e = edges[k]; t = a[k] / (a[k] - b[k]); u = np.cross(n, [0, 0, 1.0]) if abs(n[2]) < .9 else np.array([1.0, 0, 0]); u /= np.linalg.norm(u); return e, t, u, np.cross(n, u), o, n
Y = np.array([0, 1.0, 0]); un = lambda a: a / np.linalg.norm(a); up = lambda a, b, t: a + (b - a) * t
tor = (arm < .35); q = {}
q['chest'] = cut(np.array([0, 1.315, 0]), Y, tor); q['waist'] = cut(np.array([0, 1.13, 0]), Y, tor); q['belly'] = cut(np.array([0, 1.07, 0]), Y, tor); q['hips'] = cut(np.array([0, .925, 0]), Y, tor); q['neck'] = cut(np.array([0, 1.553, 0.03]), un(np.array([0, 1.0, .35])), tor & (np.abs(V00[:, 0]) < .10))
q['thigh'] = cut(up(J['l_upleg'], J['l_lowleg'], .28), un(J['l_lowleg'] - J['l_upleg']), legL > .5); q['knee'] = cut(up(J['l_upleg'], J['l_lowleg'], .97), un(J['l_lowleg'] - J['l_upleg']), legL > .5); q['calf'] = cut(up(J['l_lowleg'], J['l_foot'], .30), un(J['l_foot'] - J['l_lowleg']), legL > .5); q['ankle'] = cut(up(J['l_lowleg'], J['l_foot'], .88), un(J['l_foot'] - J['l_lowleg']), legL > .5)
q['arm'] = cut(up(J['l_uparm'], J['l_lowarm'], .55), un(J['l_lowarm'] - J['l_uparm']), armL > .6); q['forearm'] = cut(up(J['l_lowarm'], J['l_wrist'], .22), un(J['l_wrist'] - J['l_lowarm']), armL > .6); q['wrist'] = cut(up(J['l_lowarm'], J['l_wrist'], .97), un(J['l_wrist'] - J['l_lowarm']), armL > .6)
def girth(V, c):
    e, t, u, w, o, n = c; p = V[e[:, 0]] * (1 - t)[:, None] + V[e[:, 1]] * t[:, None] - o; a = np.stack([p @ u, p @ w], 1); h = ConvexHull(a); return h.area * 100
sh = np.where((np.abs(V00[:, 1] - 1.40) < .05))[0]
def tape(V):
    r = {k: girth(V, c) for k, c in q.items()}; r['shoulders'] = (V[sh, 0].max() - V[sh, 0].min()) * 100; a, b, c = V[FA[:, 0]], V[FA[:, 1]], V[FA[:, 2]]; r['kg'] = (a * np.cross(b, c)).sum() / 6 * 1010; return r
def find(want, head=None, soft=1.0, n=20, w={}, near=None):
    """the likeliest build (first 20 numbers) with these measurements"""
    x = np.zeros(45); x[20:] = 0 if head is None else head; c = np.zeros(45) if near is None else near.copy(); x = c.copy() if near is not None else x; ks = list(want)
    g = lambda x: np.array([(t[k] - want[k]) * w.get(k, 1.0) / (0.8 if k != 'kg' else 1.5) for t in [tape(person(x))] for k in ks])
    for _ in range(8):
        r = g(x); A = np.stack([(g(x + np.eye(45)[i] * .05) - r) / .05 for i in range(n)], 1); dx = np.linalg.lstsq(np.vstack([A, np.eye(n) * soft]), np.r_[-r, -soft * (x - c)[:n]], rcond=None)[0]; x[:n] += dx
    return x
if __name__ == '__main__':
    old = np.load('/home/claude/model/body.npz')['P']; print('Meta average', {k: round(v, 1) for k, v in tape(person(np.zeros(45))).items()}); 
    WANT = dict(chest=102, waist=83, belly=86, hips=99, neck=39.5, thigh=59, calf=39, arm=33.5, forearm=28.3, shoulders=57.5, kg=79)
    x = find(WANT, soft=float(sys.argv[1]) if len(sys.argv) > 1 else 1.0); t = tape(person(x)); print('player', {k: (round(t[k], 1), v) for k, v in WANT.items()}, 'size of build', np.sqrt((x[:20] ** 2).mean()).round(2), np.abs(x[:20]).max().round(2)); np.save(B + 'player_id.npy', x)
