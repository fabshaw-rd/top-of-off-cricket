"""Sculpting with distances: shapes are functions that say how far a point is from their surface; they are blended, cut and hollowed,
then turned into a light mesh whose shading comes from the true shape and not from the facets."""
import numpy as np
from skimage.measure import marching_cubes
import fast_simplification as fs
A = lambda *v: np.array(v, float)
def ell(p, c, r): q = p - A(*c); r = A(*r); k0 = np.linalg.norm(q / r, axis=-1); k1 = np.linalg.norm(q / (r * r), axis=-1); return k0 * (k0 - 1) / np.maximum(k1, 1e-9)
def cap(p, a, b, ra, rb=None):
    a, b = np.asarray(a, float), np.asarray(b, float); rb = ra if rb is None else rb; ab = b - a; t = np.clip(((p - a) @ ab) / max(ab @ ab, 1e-12), 0, 1); return np.linalg.norm(p - a - t[..., None] * ab, axis=-1) - (ra + (rb - ra) * t)
def box(p, c, h, r=0.0, R=None):
    q = p - np.asarray(c, float); q = q if R is None else q @ R; q = np.abs(q) - (A(*h) - r); return np.linalg.norm(np.maximum(q, 0), axis=-1) + np.minimum(q.max(-1), 0) - r
def smin(a, b, k): h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1); return b + (a - b) * h - k * h * (1 - h)
def smax(a, b, k): return -smin(-a, -b, k)
def many(ds, k):
    o = ds[0]
    for d in ds[1:]: o = smin(o, d, k)
    return o
def path(p, pts, r):
    pts = np.asarray(pts, float); r = np.broadcast_to(r, len(pts)); return np.min([cap(p, pts[i], pts[i + 1], r[i], r[i + 1]) for i in range(len(pts) - 1)], axis=0)
def grad(f, v, e=6e-4):
    g = np.stack([f(v + d) - f(v - d) for d in np.eye(3) * e], -1); return g / np.maximum(np.linalg.norm(g, axis=-1, keepdims=True), 1e-12)
def carve(f, lo, hi, res, tris, agg=5, polish=2):
    """f: distance function. -> points, normals, triangles"""
    lo, hi = np.asarray(lo, float), np.asarray(hi, float); ax = [np.arange(l, h + res, res) for l, h in zip(lo, hi)]; vol = np.empty([len(a) for a in ax], np.float32); Y, Z = np.meshgrid(ax[1], ax[2], indexing='ij')
    for i, x in enumerate(ax[0]): vol[i] = f(np.stack([np.full(Y.shape, x), Y, Z], -1).reshape(-1, 3)).reshape(Y.shape)
    v, t, _, _ = marching_cubes(vol, 0.0, spacing=(res,) * 3); v = v + lo; t = t[:, ::-1] if ((np.cross(v[t[:, 1]] - v[t[:, 0]], v[t[:, 2]] - v[t[:, 0]]) * grad(f, v[t].mean(1))).sum(1).mean() < 0) else t; n0 = len(t)
    if tris and n0 > tris: v, t = fs.simplify(v.astype(np.float32), t.astype(np.int32), target_count=int(tris), agg=agg); v = v.astype(float)
    for _ in range(polish): g = grad(f, v); d = f(v); v = v - g * np.clip(d, -0.002, 0.002)[:, None]
    return v, grad(f, v), t
def sweep(pts, r, sides=6, closed=False, up=(0, 1, 0), flat=None, n=None):
    """a tube (or, with flat=(w, h), a strap) along a line"""
    p = np.asarray(pts, float)
    if n: 
        s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; q = np.vstack([2 * p[0] - p[1], p, 2 * p[-1] - p[-2]]); o = []
        for i in range(1, len(q) - 2): t = np.linspace(0, 1, 24, endpoint=False)[:, None]; o.append(0.5 * (2 * q[i] + (q[i + 1] - q[i - 1]) * t + (2 * q[i - 1] - 5 * q[i] + 4 * q[i + 1] - q[i + 2]) * t ** 2 + (3 * q[i] - q[i - 1] - 3 * q[i + 1] + q[i + 2]) * t ** 3))
        o = np.vstack(o + [p[-1:]]); s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(o, axis=0), axis=1))]; u = np.linspace(0, s[-1], n); p = np.stack([np.interp(u, s, o[:, k]) for k in range(3)], 1)
    m = len(p); T = np.gradient(p, axis=0); T /= np.linalg.norm(T, axis=1, keepdims=True); up = np.asarray(up, float); up = np.broadcast_to(up, p.shape); B = np.cross(T, up); B /= np.maximum(np.linalg.norm(B, axis=1, keepdims=True), 1e-9); U = np.cross(B, T); an = np.arange(sides) / sides * 2 * np.pi + (np.pi / sides if flat else 0); w, h = flat if flat else (r, r); k = np.sqrt(2) if flat and sides == 4 else 1
    c, s = np.cos(an), np.sin(an); V = (p[:, None] + B[:, None] * (c * w * k)[None, :, None] + U[:, None] * (s * h * k)[None, :, None]).reshape(-1, 3); N = (B[:, None] * (c / max(w, 1e-6))[None, :, None] + U[:, None] * (s / max(h, 1e-6))[None, :, None]).reshape(-1, 3); N /= np.linalg.norm(N, axis=1, keepdims=True); F = []
    for i in range(m - 1):
        for j in range(sides): a, b = i * sides + j, i * sides + (j + 1) % sides; F += [[a, b, b + sides], [a, b + sides, a + sides]]
    e0, e1 = len(V), len(V) + 1; V = np.vstack([V, p[:1], p[-1:]]); N = np.vstack([N, -T[:1], T[-1:]])
    for j in range(sides): F += [[e0, (j + 1) % sides, j], [e1, (m - 1) * sides + j, (m - 1) * sides + (j + 1) % sides]]
    F = np.array(F); fn = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); flip = (fn * N[F].mean(1)).sum(1) < 0; F[flip] = F[flip][:, [0, 2, 1]]; return V, N, F
def join(*ps):
    V, N, F, o = [], [], [], 0
    for v, n, f in ps: V.append(v); N.append(n); F.append(np.asarray(f) + o); o += len(v)
    return np.vstack(V), np.vstack(N), np.vstack(F)
def mirror(p): v, n, f = p; return v * [-1, 1, 1], n * [-1, 1, 1], np.asarray(f)[:, [0, 2, 1]]
