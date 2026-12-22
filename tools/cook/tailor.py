"""Makes everything the players wear out of the hung cloth: a light mesh for the game, and the folds baked into a picture.
   python3 tailor.py clothes.npz cloth_new.jpg"""
import numpy as np, sys, time
from garment import *
import shirt as SH, trousers as TR
from PIL import Image, ImageFilter
OPT = dict(a.split('=') for a in sys.argv[3:] if '=' in a)
N = 1024; M = 1.16                                                   # pixels, and metres of cloth across the picture
# where each piece lies on the picture: (left edge, top edge) in metres; the flat piece's own (0,0) goes there
ATS = {'front': (0.285, 0.006), 'back': (0.862, 0.006), 'sleeveL': (0.225, 0.745), 'sleeveR': (0.690, 0.745), 'collar': (0.02, 1.02)}
ATP = {'LF': (0.006, 0.02), 'LB': (0.272, 0.02), 'RF': (0.572, 0.02), 'RB': (0.838, 0.02)}
def uvof(name, flat, at, lo=None): x0, y0 = at[name]; return np.stack([(flat[:, 0] - (lo[0] if lo is not None else 0) + x0) / M, (y0 - flat[:, 1]) / M], 1)
def low(hi_S, hi_x, hi_n, panels, d, stitched):
    """the same pattern cut coarser, laid on the hung cloth"""
    parts = mesh(panels, d); S = sew(parts, panels, stitched); X = np.zeros((len(S['flat']), 3)); Nn = np.zeros((len(S['flat']), 3)); T, flat, pid, inv = hi_S['T'], hi_S['flat'], hi_S['pid'], hi_S['inv']
    from matplotlib.tri import Triangulation
    for p in range(len(panels)):
        tt = T[pid[T[:, 0]] == p]; on = np.where(S['pid'] == p)[0]; q = S['flat'][on]; w, k = locate(flat, tt, q); X[on] = (hi_x[inv[tt[k]]] * w[..., None]).sum(1); Nn[on] = (hi_n[inv[tt[k]]] * w[..., None]).sum(1)
    # sewn points agree
    for A in (X, Nn):
        a = np.zeros((S['n'], 3)); c = np.zeros(S['n']); np.add.at(a, S['inv'], A); np.add.at(c, S['inv'], 1); A[:] = (a / c[:, None])[S['inv']]
    return S, X, Nn / np.maximum(np.linalg.norm(Nn, axis=1, keepdims=True), 1e-9)
def locate(flat, tt, q):
    """which triangle of the flat piece each point is in, and where in it (nearest if just outside)"""
    A, B, C = flat[tt[:, 0]], flat[tt[:, 1]], flat[tt[:, 2]]; tr = cKDTree((A + B + C) / 3); _, cand = tr.query(q, k=min(24, len(tt))); den = cr2(B - A, C - A); best = np.full(len(q), -9.0); bk = np.zeros(len(q), int); bw = np.zeros((len(q), 3))
    for j in range(cand.shape[1]):
        k = cand[:, j]; w1 = cr2(q - A[k], C[k] - A[k]) / den[k]; w2 = cr2(B[k] - A[k], q - A[k]) / den[k]; w = np.stack([1 - w1 - w2, w1, w2], 1); m = w.min(1); up = m > best; best[up] = m[up]; bk[up] = k[up]; bw[up] = w[up]
    bw = np.clip(bw, 0, 1); return bw / bw.sum(1, keepdims=True), bk
def raster(uv, tri, attrs, size):
    """paint per-point values into the picture. attrs: (n, c)"""
    img = np.zeros((size, size, attrs.shape[1])); cov = np.zeros((size, size), bool); P = uv * size - 0.5
    for t in tri:
        a, b, c = P[t]; lo = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0); hi = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), size - 1); 
        if (hi < lo).any(): continue
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1)); den = cr2(b - a, c - a)
        if abs(den) < 1e-9: continue
        q = np.stack([xs, ys], -1) - a; w1 = cr2(q, c - a) / den; w2 = cr2(b - a, q) / den; w0 = 1 - w1 - w2; m = (w0 >= -0.02) & (w1 >= -0.02) & (w2 >= -0.02)
        if m.any(): img[ys[m], xs[m]] = w0[m][:, None] * attrs[t[0]] + w1[m][:, None] * attrs[t[1]] + w2[m][:, None] * attrs[t[2]]; cov[ys[m], xs[m]] = True
    return img, cov
def bleed(img, cov, n=10):
    for _ in range(n):
        acc = np.zeros_like(img); c = np.zeros(cov.shape)
        for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0), (1, 1), (-1, -1), (1, -1), (-1, 1)): s = np.roll(cov, (dy, dx), (0, 1)); acc += np.roll(img, (dy, dx), (0, 1)) * s[..., None]; c += s
        new = ~cov & (c > 0); img[new] = acc[new] / c[new][:, None]; cov = cov | new
    return img
def bake(hi, lo, uvh, uvl, size=N):
    """the hung cloth's own surface, as seen from the light mesh: normals in each point's own frame, r towards +u, g towards the top of the picture"""
    hS, hx, hn, hao = hi; lS, lx, ln = lo; attr = np.concatenate([hn[hS['inv']], hao[hS['inv']][:, None]], 1); H, ch = raster(uvh, hS['T'], attr, size); Lw, cl = raster(uvl, lS['T'], np.concatenate([ln], 1), size)
    # the light mesh's frame: how its surface runs as u and v grow
    T = lS['T']; e1, e2 = lx[T[:, 1]] - lx[T[:, 0]], lx[T[:, 2]] - lx[T[:, 0]]; d1, d2 = uvl[T[:, 1]] - uvl[T[:, 0]], uvl[T[:, 2]] - uvl[T[:, 0]]; r = 1 / cr2(d1, d2); tu = (e1 * d2[:, 1:2] - e2 * d1[:, 1:2]) * r[:, None]; tan = np.zeros_like(lx); 
    for i in range(3): np.add.at(tan, T[:, i], tu / np.linalg.norm(tu, axis=1, keepdims=True))
    Tm, _ = raster(uvl, T, tan, size); n = Lw / np.maximum(np.linalg.norm(Lw, axis=2, keepdims=True), 1e-9); t = Tm - n * (Tm * n).sum(2, keepdims=True); t /= np.maximum(np.linalg.norm(t, axis=2, keepdims=True), 1e-9); b = np.cross(n, t); h = H[..., :3] / np.maximum(np.linalg.norm(H[..., :3], axis=2, keepdims=True), 1e-9)
    out = np.stack([(h * t).sum(2), (h * b).sum(2), H[..., 3]], 2); return out, ch & cl
def light(x, T, extra=None):
    """how much of the sky each point of the cloth can see (Blender works it out)"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 48; w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = 0.16
    me = bpy.data.meshes.new('m'); me.from_pydata(np.stack([x[:, 0], -x[:, 2], x[:, 1]], 1).tolist(), [], T.tolist()); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); ob = bpy.data.objects.new('o', me); sc.collection.objects.link(ob); ca = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = ca
    me.materials.append(bpy.data.materials.new('m')); bpy.context.view_layer.objects.active = ob; ob.select_set(True); sc.render.bake.target = 'VERTEX_COLORS'; bpy.ops.object.bake(type='AO'); c = np.zeros(len(x) * 4, np.float32); me.color_attributes['ao'].data.foreach_get('color', c); return c.reshape(-1, 4)[:, 0]
def collar(S, x, nrm, body_, name='collar', segs=44):
    """A polo collar: a band that stands round the neck, folds, and falls to two points at the front"""
    # the neckline as one ring, from the middle of the front round his left side to the back and on
    flat, pid, inv = S['flat'], S['pid'], S['inv']; ring = []
    f = pid == 0; b = pid == 1; nk = 0.0665
    fr = np.where(f & (flat[:, 1] > -0.0645) & (np.abs(flat[:, 0]) <= nk + 1e-6))[0]; bk_ = np.where(b & (flat[:, 1] > -0.0265) & (np.abs(flat[:, 0]) <= nk + 1e-6))[0]
    # raw edge points only: those on the outline
    e = np.sort(np.concatenate([S['T'][:, [0, 1]], S['T'][:, [1, 2]], S['T'][:, [2, 0]]]), 1); u, c = np.unique(e, axis=0, return_counts=True); edge = np.zeros(len(flat), bool); edge[u[c == 1].ravel()] = True
    fr = fr[edge[fr] & (np.abs(flat[fr, 0]) / nk + flat[fr, 1] / -0.0645 > 0.9)]; bk_ = bk_[edge[bk_] & (np.abs(flat[bk_, 0]) / nk + flat[bk_, 1] / -0.0265 > 0.85)]
    L_ = fr[flat[fr, 0] >= -1e-6]; L_ = L_[np.argsort(flat[L_, 0])]; R_ = fr[flat[fr, 0] <= 1e-6]; R_ = R_[np.argsort(flat[R_, 0])]; Bk = bk_[np.argsort(flat[bk_, 0])]          # back piece: its -x is his left
    ids = np.concatenate([inv[L_], inv[Bk], inv[R_]]); keep = np.r_[True, np.diff(ids) != 0]; P = x[ids[keep]]; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))]; print('neckline', round(s[-1], 3), 'm', len(P), 'points')
    t = np.linspace(0, 1, segs + 1); q = np.stack([np.interp(t * s[-1], s, P[:, k]) for k in range(3)], 1)
    for _ in range(3): q[1:-1] = 0.25 * q[:-2] + 0.5 * q[1:-1] + 0.25 * q[2:]
    c = np.array([0, 0, 0.012]); out = q - c; out[:, 1] = 0; out /= np.linalg.norm(out, axis=1, keepdims=True); F = np.abs(t - 0.5) * 2                                # 0 at the back, 1 at the front
    stand = 0.028 - 0.010 * F ** 2; fall = 0.040 + 0.024 * np.clip((F - 0.45) / 0.55, 0, 1) ** 1.4; up = np.array([0, 1.0, 0]); tr = cKDTree(x); rows = []; vs = []
    side = np.gradient(q, axis=0); side /= np.linalg.norm(side, axis=1, keepdims=True)
    lean = -0.10 + 0.05 * F
    prof = [(0, -0.004, 0.001), (0.45, 0.002, 0.0), (0.9, 0.0035, 0.0), (1.03, 0.007, 0.0), (0.95, 0.0125, 0.0)]
    for a, o, _ in prof: rows.append(q + up * (stand * a)[:, None] + out * (o + stand * a * lean)[:, None])
    top = rows[-1]; K = 5
    for k in range(1, K + 1):
        g = k / K; p = top + up * (-(fall * g * 0.80))[:, None] + out * (0.004 + fall * g * 0.55)[:, None]
        # the front edges lean away from the opening, down to the points
        sp = np.clip((F - 0.80) / 0.20, 0, 1); p = p + side * (np.where(t < 0.5, 1, -1) * sp * g * 0.018)[:, None]
        for _ in range(3):                                       # lie on the shirt, not in it
            d, i = tr.query(p); h = ((p - x[i]) * nrm[i]).sum(1); need = 0.0055 + 0.003 * (1 - g); p = p + nrm[i] * np.clip(need - h, 0, 0.05)[:, None]; p[:, 1] -= 0  
        rows.append(p)
    # thickness at the edge
    rows.append(rows[-1] + (np.array([nrm[i] for i in tr.query(rows[-1])[1]]) * -0.0035) + up * 0.004)
    R = np.array(rows); nr, nc = R.shape[:2]; V = R.reshape(-1, 3); quad = [[r * nc + i, r * nc + i + 1, (r + 1) * nc + i + 1, (r + 1) * nc + i] for r in range(nr - 1) for i in range(nc - 1)]; quad = np.array(quad)
    for _ in range(2):
        A = V.reshape(nr, nc, 3); B = A.copy(); B[1:-2, 1:-1] = 0.6 * A[1:-2, 1:-1] + 0.1 * (A[1:-2, :-2] + A[1:-2, 2:] + A[:-3, 1:-1] + A[2:-1, 1:-1]); V = B.reshape(-1, 3)
    Tt = tris(quad); n = vnorm(V, Tt); mid = V.reshape(nr, nc, 3)[1]; 
    if ((n.reshape(nr, nc, 3)[7] * out).sum() < 0): Tt = Tt[:, [0, 2, 1]]; n = -n
    dl = np.r_[0, np.cumsum(np.linalg.norm(np.diff(R.mean(1), axis=0), axis=1))]; vv = np.interp(np.arange(nr), [0, 4, 9, 10], [0.0, 0.028, 0.092, 0.098]); uv = np.stack([(ATS['collar'][0] + np.tile(t, nr) * 0.42) / M, (ATS['collar'][1] + np.repeat(vv, nc)) / M], 1)
    return V, Tt, n, uv
if __name__ == '__main__':
    t0 = time.time(); D = 0.0075
    sS, sC, b, spn, _ = SH.hang(D); hS = sS; hx = sC.x.astype(float); hn = vnorm(hx, hS['Tw'])
    tS, tC, _, tpn, F = TR.hang(0.0085); tx = tC.x.astype(float); tn = vnorm(tx, tS['Tw']); print('hung', round(time.time() - t0))
    sao, tao = light(hx, hS['Tw']), light(tx, tS['Tw']); print('light', sao.min(), sao.mean(), round(time.time() - t0))
    def uvs(S, pn, at):
        uv = np.zeros((len(S['flat']), 2))
        for i, p in enumerate(pn): on = S['pid'] == i; lo = None if at is ATS else [S['flat'][on][:, 0].min(), 0]; lo = LOW.setdefault((id(at), i), lo) if at is ATP else None; uv[on] = uvof(p.name, S['flat'][on], at, lo)
        return uv
    LOW = {}; res = {}; pic = np.zeros((N, 2 * N, 3)); pic[..., 2] = 1
    for nm, S, x, n, ao, pn, st, at, d, k in (('shirt', hS, hx, hn, sao, spn, SH.STITCH, ATS, float(OPT.get('ds', 0.0180)), 0), ('pants', tS, tx, tn, tao, tpn, TR.STITCH, ATP, float(OPT.get('dp', 0.0225)), 1)):
        uh = uvs(S, pn, at); lS, lx, ln = low(S, x, n, pn, d, st); ln = vnorm_sewn(lx, lS) if False else ln; ul = uvs(lS, pn, at); im, cov = bake((S, x, n, ao), (lS, lx, ln), uh, ul); im = bleed(im, cov, 12); ok = np.abs(im[..., :2]).max(2) < 0.98; pic[:, k * N:(k + 1) * N] = np.where((im.any(2) & ok)[..., None], im, [0, 0, 1])
        res.update({nm + '_v': lx, nm + '_n': ln, nm + '_uv': ul, nm + '_t': lS['T'], nm + '_flat': lS['flat'], nm + '_pid': lS['pid'], nm + '_inv': lS['inv']}); print(nm, len(lx), 'points', len(lS['T']), 'triangles; uv', ul.min(0).round(3), ul.max(0).round(3), 'covered', round(cov.mean(), 2))
    V, T, n, uv = collar(hS, hx, hn, b); res.update(collar_v=V, collar_t=T, collar_n=n, collar_uv=uv); print('collar', len(T))
    np.savez(sys.argv[1], P=b['P'], faces=F, hx=hx, hT=hS['Tw'], tx=tx, tT=tS['Tw'], **res)
    im = np.clip(np.dstack([pic[..., 0] * 0.5 + 0.5, pic[..., 1] * 0.5 + 0.5, pic[..., 2]]) * 255, 0, 255).astype(np.uint8); Image.fromarray(im).save(sys.argv[2], quality=88, subsampling=0); import os; print('picture', im.shape, os.path.getsize(sys.argv[2]) // 1024, 'KB', round(time.time() - t0), 's')
