"""Pattern pieces, sewn and hung. A garment is panels cut flat (metres, y up) whose edges are sewn to each other: sewn points are one point."""
import numpy as np, ctypes, os, time
from scipy.spatial import Delaunay, cKDTree
import body as BD, mh
cr2 = lambda a, b: a[..., 0] * b[..., 1] - a[..., 1] * b[..., 0]
_h = os.path.dirname(os.path.abspath(__file__)); _so = '/tmp/toc_cloth.so'
if not os.path.exists(_so) or os.path.getmtime(_so) < os.path.getmtime(_h + '/cloth.c'): os.system(f'gcc -O3 -march=native -ffast-math -shared -fPIC -o {_so} {_h}/cloth.c -lm')
L = ctypes.CDLL(_so); fp = lambda a: a.ctypes.data_as(ctypes.POINTER(ctypes.c_float)); ip = lambda a: a.ctypes.data_as(ctypes.POINTER(ctypes.c_int)); cf = ctypes.c_float
def vnorm(P, T):
    n = np.zeros_like(P); a, b, c = P[T[:, 0]], P[T[:, 1]], P[T[:, 2]]; f = np.cross(b - a, c - a)
    for i in range(3): np.add.at(n, T[:, i], f)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
def tris(q): return np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]])
def bez(p, n):
    """a smooth line through control points (Catmull-Rom), n+1 points even in length"""
    p = np.asarray(p, float); 
    if len(p) == 2: return p[0] + (p[1] - p[0]) * np.linspace(0, 1, n + 1)[:, None]
    q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); o = []
    for i in range(1, len(q) - 2):
        t = np.linspace(0, 1, 60, endpoint=False)[:, None]; o.append(0.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t ** 2 + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t ** 3))
    o = np.vstack(o + [p[-1:]]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]; u = np.linspace(0, s[-1], n + 1); return np.stack([np.interp(u, s, o[:, k]) for k in (0, 1)], 1)
length = lambda p: np.linalg.norm(np.diff(p, axis=0), axis=1).sum()
class Panel:
    """edges: list of (name, control points) going round anticlockwise; each seam of the same name is given the same number of stitches"""
    def __init__(s, name, edges): s.name, s.edges = name, edges
def mesh(panels, d, hemrows=()):
    """Cut every panel into triangles of about size d. Returns verts per panel point: panel id, flat position, seam key"""
    out = []; count = {}
    for p in panels:
        for nm, c in p.edges:
            key = nm.split(':')[0]; count[key] = max(count.get(key, 0), max(2, int(round(length(bez(c, 200)) / d))))
    for pi, p in enumerate(panels):
        pts, keys = [], []
        for nm, c in p.edges:
            key = nm.split(':'); n = count[key[0]]; q = bez(c, n); rev = len(key) > 1 and key[1] == 'r'
            for i in range(n): pts.append(q[i]); keys.append((key[0], n - i if rev else i, n))
        pts = np.array(pts); nb = len(pts); lo, hi = pts.min(0), pts.max(0); xs = np.arange(lo[0], hi[0] + d, d); ys = np.arange(lo[1], hi[1] + d, d * 0.866); g = np.array([(x + (d / 2 if j % 2 else 0), y) for j, y in enumerate(ys) for x in xs])
        from matplotlib.path import Path
        pth = Path(np.vstack([pts, pts[:1]])); g = g[pth.contains_points(g)]; seg0, seg1 = pts, np.roll(pts, -1, 0)
        ab = seg1 - seg0; t = np.clip(((g[:, None] - seg0) * ab).sum(2) / (ab ** 2).sum(1), 0, 1); dist = np.linalg.norm(g[:, None] - (seg0 + t[..., None] * ab), axis=2).min(1); g = g[dist > 0.62 * d]
        A = np.vstack([pts, g]); T = Delaunay(A).simplices; c = A[T].mean(1); T = T[pth.contains_points(c)]; ar = cr2(A[T[:, 1]] - A[T[:, 0]], A[T[:, 2]] - A[T[:, 0]]); T = T[np.abs(ar) > 1e-9]; ar = ar[np.abs(ar) > 1e-9]; T[ar < 0] = T[ar < 0][:, [0, 2, 1]]
        out.append(dict(flat=A, tri=T, keys=keys, nb=nb))
    return out
def sew(parts, panels, stitched):
    """Give sewn points one number. stitched: set of seam names that join (others are raw edges)"""
    glob, idm, flat, pid, T = {}, [], [], [], []; n = 0; corner = {}
    for pi, m in enumerate(parts):
        loc = np.zeros(len(m['flat']), int) - 1
        for i in range(len(m['flat'])): loc[i] = n; n += 1
        idm.append(loc); flat.append(m['flat']); pid.append(np.full(len(m['flat']), pi)); T.append(loc[m['tri']])
    par = np.arange(n)
    def find(a):
        while par[a] != a: par[a] = par[par[a]]; a = par[a]
        return a
    # walk the edges: a stitched edge joins point k of one side to point k of the other
    where = {}
    for pi, (m, p) in enumerate(zip(parts, panels)):
        i = 0
        for nm, c in p.edges:
            key = nm.split(':'); cnt = m['keys'][i][2]; rev = len(key) > 1 and key[1] == 'r'; idx = [(i + k) % m['nb'] for k in range(cnt + 1)]; idx = idx[::-1] if rev else idx
            if key[0] in stitched: where.setdefault(key[0], []).append(idm[pi][idx])
            i += cnt
    for k, L_ in where.items():
        for b in L_[1:]:
            for u, w in zip(L_[0], b): par[find(w)] = find(u)
    root = np.array([find(i) for i in range(n)]); uq, inv = np.unique(root, return_inverse=True)
    return dict(inv=inv, n=len(uq), flat=np.vstack(flat), pid=np.concatenate(pid), T=np.vstack(T), Tw=inv[np.vstack(T)])
class Body:
    """the body at a pose, as a grid of distances"""
    def __init__(s, lo, hi, h=0.007): s.h = h; s.lo = np.array(lo, np.float32); s.n = (np.ceil((np.array(hi) - lo) / h)).astype(int) + 1
    def grid(s, P, F, band=0.035):
        T = tris(F).astype(np.int32); N = vnorm(P, T).astype(np.float32); PP = P.astype(np.float32); c = P[T]; keep = ((c.max(1) > s.lo - band) & (c.min(1) < s.lo + s.n * s.h + band)).all(1); T = np.ascontiguousarray(T[keep]); d = np.empty(int(np.prod(s.n)), np.float32); PP, N = np.ascontiguousarray(PP), np.ascontiguousarray(N)
        L.sdf_fill(fp(PP), fp(N), ip(T), len(T), int(s.n[0]), int(s.n[1]), int(s.n[2]), cf(s.h), cf(s.lo[0]), cf(s.lo[1]), cf(s.lo[2]), cf(band), fp(d)); return d
class Cloth:
    def __init__(s, S, x0, weight=None, stretch=2e-8, bend=4e-4, seams=None):
        s.S = S; n = S['n']; Tw, T, flat = S['Tw'], S['T'], S['flat']; s.x = np.ascontiguousarray(x0.astype(np.float32)); s.v = np.zeros_like(s.x); s.im = np.ones(n, np.float32) if weight is None else weight.astype(np.float32)
        E, R, B, BR = [], [], [], []; ed = {}
        for t, tw in zip(T, Tw):
            for k in range(3):
                a, b, c = t[k], t[(k + 1) % 3], t[(k + 2) % 3]; u, w = tw[k], tw[(k + 1) % 3]; key = (min(u, w), max(u, w)); ed.setdefault(key, []).append((a, b, c, tw[(k + 2) % 3]))
        for (u, w), l in ed.items():
            r = np.mean([np.linalg.norm(flat[a] - flat[b]) for a, b, c, _ in l]); E.append((u, w)); R.append(r)
            if len(l) == 2:
                # the two far corners, as far apart as when the cloth lies flat across this edge
                (a, b, c, o1), (a2, b2, c2, o2) = l; A, Bp = flat[a], flat[b]; e = (Bp - A) / r; h = lambda A, e, C: (np.dot(C - A, e), abs(cr2(e, C - A))); p1 = h(A, e, flat[c]); A2 = flat[b2] if True else flat[a2]; e2 = (flat[a2] - flat[b2]) / max(1e-9, np.linalg.norm(flat[a2] - flat[b2])); p2 = h(A2, e2, flat[c2])
                if o1 != o2: B.append((o1, o2)); BR.append(np.hypot(p1[0] - p2[0], p1[1] + p2[1]))
        s.e, s.l0 = np.array(E, np.int32), np.array(R, np.float32); s.b, s.bl = np.array(B, np.int32), np.array(BR, np.float32) * 0.995; s.k = np.full(len(s.e), stretch, np.float32); s.bk = np.full(len(s.b), bend, np.float32)
        # threads are worked through in a shuffled order so no direction is favoured
        rg = np.random.default_rng(1); o = rg.permutation(len(s.e)); s.e, s.l0, s.k = np.ascontiguousarray(s.e[o]), s.l0[o], s.k[o]; o = rg.permutation(len(s.b)); s.b, s.bl, s.bk = np.ascontiguousarray(s.b[o]), s.bl[o], s.bk[o]
        nb = [set() for _ in range(n)]
        for a, b in s.e: nb[a].add(int(b)); nb[b].add(int(a))
        two = [set().union(*(nb[j] for j in nb[i])) | nb[i] for i in range(n)]; s.adjs = np.r_[0, np.cumsum([len(q) for q in two])].astype(np.int32); s.adj = np.array([j for q in two for j in q], np.int32); s.goal = None; s.gk = None
    def run(s, body, d0, d1, seconds, dt=1 / 900, thick=0.004, mu=0.35, damp=0.999, grav=9.8, selfr=0.0065):
        L.sim(fp(s.x), fp(s.v), fp(s.im), len(s.x), ip(s.e), fp(s.l0), fp(s.k), len(s.e), ip(s.b), fp(s.bl), fp(s.bk), len(s.b), fp(d0), fp(d1), int(body.n[0]), int(body.n[1]), int(body.n[2]), cf(body.h), cf(body.lo[0]), cf(body.lo[1]), cf(body.lo[2]),
              max(1, int(seconds / dt)), cf(dt), cf(thick), cf(mu), cf(damp), cf(grav), cf(selfr), None if s.goal is None else fp(s.goal), None if s.gk is None else fp(s.gk), ip(s.adjs), ip(s.adj))
def take(S, X, hi):
    """Where the points of a coarser cut of the same pattern lie on the hung cloth."""
    pass
