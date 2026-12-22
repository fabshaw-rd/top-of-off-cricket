"""Everything painted on a head: brows, cropped hair and beards drawn hair by hair, and the photographed faces cut out of the MakeHuman skins (CC0).
   python3 face.py paint out_a.jpg out_b.jpg | skins outdir name=png ... | (body.npz from TOC_BODY)
   The head's own patch of the skin picture runs over UV x .638-.997, y .146-.821 (v up) and is the same either side of v = .48317."""
import os, sys, numpy as np, cv2
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh
from PIL import Image
from scipy.spatial import cKDTree
DATA = os.environ.get('MPFB_DATA', '/home/claude/makehumancommunity/mpfb2/src/mpfb/data'); BODY = '/home/claude/model/body_plain.npz' if os.path.exists('/home/claude/model/body_plain.npz') else os.environ.get('TOC_BODY', '/home/claude/model/body.npz')          # faces are painted on the plain head: same points, same picture
U0, U1, V0, V1, VM = 0.638, 0.997, 0.146, 0.821, 0.483168
HS = 0.359                                                    # half pictures: u over .359, |v - VM| over .359 as well, so a hair is as wide as it is long
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))
base = mh.Base(DATA); Z = np.load(BODY); P = Z['P']; g = base.face_group == 'body'; F, U, VT = base.faces[g], base.face_uv[g], base.vt
c = VT[U].mean(1); HEAD = (c[:, 0] > 0.64) & (c[:, 1] > 0.146) & (P[F][:, :, 1].min(1) > 1.52)
FH, UH = F[HEAD], U[HEAD]; TRI = np.concatenate([FH[:, [0, 1, 2]], FH[:, [0, 2, 3]]]); TUV = np.concatenate([UH[:, [0, 1, 2]], UH[:, [0, 2, 3]]])
def mask(name):                                               # one of MPFB's own masks, looked up at each corner of each triangle
    im = np.asarray(Image.open(os.path.join(DATA, 'textures', name)).convert('L'), float) / 255; h, w = im.shape; uv = VT[TUV]; return im[np.clip(((1 - uv[..., 1]) * h).astype(int), 0, h - 1), np.clip((uv[..., 0] * w).astype(int), 0, w - 1)]
LIPS, EARS = mask('mpfb_lips.jpg'), mask('mpfb_ears.jpg'); ep = P[TRI][(EARS > 0.5) & (P[TRI][..., 0] > 0)]; EZ0, EZ1, EY0, EY1 = ep[:, 2].min(), ep[:, 2].max(), ep[:, 1].min(), ep[:, 1].max()
EYE = P[base.groups['helper-l-eye']].mean(0); lp = P[TRI][(LIPS > 0.5)]; MY0, MY1, MZ, MX = np.percentile(lp[:, 1], 3), np.percentile(lp[:, 1], 97), lp[:, 2].max(), np.percentile(np.abs(lp[:, 0]), 98)
VN = np.zeros_like(P); fn = np.cross(P[TRI[:, 1]] - P[TRI[:, 0]], P[TRI[:, 2]] - P[TRI[:, 0]]); [np.add.at(VN, TRI[:, i], fn) for i in range(3)]; VN /= np.maximum(np.linalg.norm(VN, axis=1, keepdims=True), 1e-12)
def raster(N):
    """for each point of the half picture: where on the head it is, which way it faces, and the two masks"""
    out = np.zeros((N, N, 8)); on = np.zeros((N, N), bool); uv = VT[TUV]; X = (uv[..., 0] - U0) / HS * N; Y = (VM - uv[..., 1]) / HS * N
    if P[TRI][..., 0][(Y > 5).all(1)].mean() < 0: Y = -Y
    at = np.concatenate([P[TRI], VN[TRI], LIPS[..., None], EARS[..., None]], -1)
    for t in np.where((Y > -3).all(1))[0]:
        x, y = X[t], Y[t]; x0, x1, y0, y1 = int(max(0, np.floor(x.min()))), int(min(N - 1, np.ceil(x.max()))), int(max(0, np.floor(y.min()))), int(min(N - 1, np.ceil(y.max())))
        if x1 < x0 or y1 < y0: continue
        gx, gy = np.meshgrid(np.arange(x0, x1 + 1) + 0.5, np.arange(y0, y1 + 1) + 0.5); d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
        if abs(d) < 1e-9: continue
        a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / d; b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / d; k = (a >= -0.02) & (b >= -0.02) & (a + b <= 1.02)
        q = a[..., None] * at[t, 0] + b[..., None] * at[t, 1] + (1 - a - b)[..., None] * at[t, 2]; out[y0:y1 + 1, x0:x1 + 1][k] = q[k]; on[y0:y1 + 1, x0:x1 + 1] |= k
    return out, on
def side_of(pts, z, y):
    """signed distance (metres) to a closed outline drawn on the side view (z forward, y up): + inside"""
    A = np.array(pts); B = np.roll(A, -1, 0); d = np.full(z.shape, 9.0); ins = np.zeros(z.shape, bool)
    for (az, ay), (bz, by) in zip(A, B):
        ez, ey = bz - az, by - ay; t = np.clip(((z - az) * ez + (y - ay) * ey) / (ez * ez + ey * ey + 1e-15), 0, 1); d = np.minimum(d, np.hypot(z - az - ez * t, y - ay - ey * t)); ins ^= ((ay > y) != (by > y)) & (z < (bz - az) * (y - ay) / (by - ay + 1e-15) + az)
    return np.where(ins, d, -d)
EX, EYY = EYE[0], EYE[1]
HAIRLINE = [(0.30, EYY + 0.066), (EZ1 + 0.072, EYY + 0.066), (EZ1 + 0.052, EYY + 0.0645), (EZ1 + 0.036, EYY + 0.054), (EZ1 + 0.026, EYY + 0.040), (EZ1 + 0.021, EYY + 0.020), (EZ1 + 0.0175, EYY + 0.002), (EZ1 + 0.015, EYY - 0.016), (EZ1 + 0.003, EYY - 0.018), (EZ1 + 0.001, EYY + 0.004), (EZ1 - 0.008, EY1 + 0.003), (EZ0 + 0.012, EY1 + 0.002), (EZ0 - 0.002, EYY + 0.004), (EZ0 - 0.006, EYY - 0.030), (EZ0 - 0.016, EYY - 0.058), (EZ0 - 0.034, EYY - 0.074), (EZ0 - 0.070, EYY - 0.078), (-0.30, EYY - 0.078), (-0.30, 2.2), (0.30, 2.2)]
def fields(M):
    x, y, z, nx, ny, nz, lip, ear = [M[..., i] for i in range(8)]; D = {}
    s = side_of(HAIRLINE, z, y) - 0.0075 * np.exp(-((x - 0.046) / 0.013) ** 2) * ss(0.075, 0.11, z) + 0.0015 * np.exp(-(x / 0.018) ** 2); D['edge'] = s; D['scalp'] = ss(-0.0025, 0.0065, s) * (1 - np.clip(ear * 2.5, 0, 1)) * (~((ear > 0.05)))
    # brows
    for k, (x0, x1, y_, arch, th, tail) in dict(brow1=(0.0125, 0.0500, EYY + 0.0138, 0.0036, 0.0036, 0.0012), brow2=(0.0095, 0.0510, EYY + 0.0126, 0.0032, 0.0047, 0.0016)).items():
        t = (x - x0) / (x1 - x0); mid = y_ + arch * np.interp(t, [0, 0.35, 0.66, 1.0], [-0.30, 0.62, 1.0, 0.0]); hw = np.interp(t, [0, 0.12, 0.5, 0.8, 1.0], [th * 0.72, th, th * 0.92, th * 0.55, tail]); D[k] = np.where((nz > 0.05), ss(1.25, 0.70, np.abs(y - mid) / hw) * ss(-0.05, 0.10, t) * ss(1.06, 0.94, t), 0); D[k + 't'] = t; D[k + 'm'] = (y - mid) / hw
    ho = seam()[2]; ho = ho[ho[:, 2] > EZ1 - 0.01]; thr = ss(0.0015, 0.013, cKDTree(np.abs(ho) * [1, 1, 1]).query(np.stack([np.abs(x), y, z], -1).reshape(-1, 3))[0].reshape(x.shape))        # it thins out before the throat, where the head's patch stops
    # beard: how thickly each part of the face grows one
    mc = (MY0 + MY1) / 2; near = np.sqrt((x / 1.35) ** 2 + ((y - mc) / 0.92) ** 2); cheek = [(EZ1 + 0.0175, EYY - 0.012), (EZ1 + 0.026, EYY - 0.034), (EZ1 + 0.042, EYY - 0.046), (MZ - 0.030, MY1 + 0.004), (MZ + 0.05, MY1 + 0.002), (MZ + 0.05, MY0 - 0.080), (EZ1 + 0.030, MY0 - 0.066), (EZ1 + 0.002, MY0 - 0.046), (EZ1 - 0.004, MY0 - 0.012), (EZ1 + 0.002, EYY - 0.030), (EZ1 + 0.003, EYY - 0.012)]
    full = ss(-0.003, 0.0085, side_of(cheek, z, y)); lipc = ss(0.08, 0.30, lip); mous = ss(0.0315, 0.0255, x) * ss(MY1 - 0.001, MY1 + 0.0025, y + 0.06 * x) * ss(MY1 + 0.0165, MY1 + 0.0105, y + 0.10 * x) * (z > MZ - 0.045)
    bare = ss(0.0075, 0.0035, np.abs(x - 0.017) + 1.2 * np.maximum(0, MY0 - 0.0005 - y)) * (y < MY0 + 0.002) * (y > MY0 - 0.009) * 0.75
    chin = ss(0.034, 0.024, x) * (y < MY0 + 0.001) * ss(MY0 - 0.066, MY0 - 0.046, y) * (z > MZ - 0.062); corner = ss(0.0085, 0.0045, np.hypot(x - 0.0275, (y - mc) * 0.42)) * (z > MZ - 0.045)
    D['full'] = np.clip(np.maximum(np.maximum(full, mous), corner) * (1 - lipc) - bare, 0, 1) * (1 - np.clip(ear * 3, 0, 1)) * thr; D['goatee'] = np.clip(np.maximum(np.maximum(mous, chin), corner) * (1 - lipc) - bare, 0, 1) * thr; D['blen'] = np.clip(0.42 + 0.58 * ss(0.045, 0.012, x) * ss(MY0 + 0.004, MY0 - 0.014, y) + 0.10 * ss(MY1 + 0.02, MY0 - 0.02, y), 0, 1) * (0.35 + 0.65 * ss(0.0, 0.010, side_of(cheek, z, y))) * np.where(mous > 0.3, 0.75, 1); D['mous'] = np.clip(np.maximum(mous, corner * (y > mc - 0.004)) * (1 - lipc), 0, 1); return D
def comb(kind, p, D=None):
    """which way the hair lies at points p"""
    x, y, z = p[:, 0], p[:, 1], p[:, 2]
    if kind == 'scalp': c_ = np.array([0.012, 1.80, -0.005]); d = p - c_; top = ss(EYY + 0.045, EYY + 0.085, y); return np.stack([d[:, 0] * 1.0 + 0.02 * top, d[:, 1] * 1.0 - 0.03 * (1 - top), d[:, 2] * 1.1 - 0.035 * (1 - top) + 0.02 * top], 1)
    if kind.startswith('brow'): t, m = D; return np.stack([0.35 + 0.65 * np.clip(t * 2.2, 0, 1), np.where(t < 0.22, 0.9, 0.35) - 0.55 * m - 0.45 * np.clip((t - 0.55) * 2, 0, 1), 0 * t - 0.2], 1)
    m = (y > MY0 - 0.002) & (x < 0.034); return np.where(m[:, None], np.stack([0.4 + x * 22, 0 * x - 0.75, 0 * x], 1), np.stack([-x * 1.2, 0 * x - 1, 0.25 * (z < MZ - 0.05) * -1.0], 1))
def draw(img, M, on, dens, kind, n, length, lo, hi, seed, extra=None, wide=1, taper=True):
    N = img.shape[0]; rng = np.random.default_rng(seed); ys, xs = np.where(on & (dens > 0.03)); w = dens[ys, xs]; k = rng.choice(len(ys), n, p=w / w.sum()); py, px = ys[k] + rng.random(n), xs[k] + rng.random(n)
    # how a step on the head moves over the picture
    pos = M[..., :3]; gx = np.gradient(cv2.GaussianBlur(pos, (0, 0), 2.0), axis=1); gy = np.gradient(cv2.GaussianBlur(pos, (0, 0), 2.0), axis=0); L = length * rng.uniform(0.65, 1.2, n); steps = 6; pts = [np.stack([px, py], 1)]; wob = rng.normal(0, 0.16, (n, 1))
    q = np.stack([px, py], 1); d = w[k]
    for s in range(steps):
        i, j = np.clip(q[:, 1].astype(int), 1, N - 2), np.clip(q[:, 0].astype(int), 1, N - 2); p = pos[i, j]; D = None if extra is None else [e[i, j] for e in extra]; v = comb(kind, p, D); nn = M[i, j, 3:6]; v = v - (v * nn).sum(1, keepdims=True) * nn; v /= np.maximum(np.linalg.norm(v, axis=1, keepdims=True), 1e-9); v = v + np.cross(nn, v) * wob
        a, b = gx[i, j], gy[i, j]; aa, bb, ab, va, vb = (a * a).sum(1), (b * b).sum(1), (a * b).sum(1), (v * a).sum(1), (v * b).sum(1); de = np.maximum(aa * bb - ab * ab, 1e-18); st = np.stack([(va * bb - vb * ab) / de, (vb * aa - va * ab) / de], 1) * (L / steps)[:, None]; st *= np.minimum(1, 14 / np.maximum(np.linalg.norm(st, axis=1), 1e-9))[:, None]; q = q + st; pts.append(q)
    T = np.stack(pts, 1); val = rng.uniform(lo, hi, n) * (0.45 + 0.55 * d); order = np.argsort(val)
    for r in order: cv2.polylines(img, [np.round(T[r] * 16).astype(np.int32)], False, int(val[r]), wide, cv2.LINE_AA, 4)
def paint(N=2048):
    M, on = raster(N); D = fields(M); ch = {}
    def one(name, n, length, lo, hi, kind, under, seed, extra=None, wide=1):
        im = (cv2.GaussianBlur(D[name].astype(np.float32), (0, 0), N / 1024 * 1.5) * under * 255).astype(np.uint8); draw(im, M, on, D[name], kind, n, length, lo, hi, seed, extra, wide); return im
    k = (N / 1024) ** 2
    ch['a'] = [one('brow1', 430, 0.0065, 70, 235, 'brow', 0.22, 1, (D['brow1t'], D['brow1m']), 2), one('brow2', 760, 0.0075, 80, 245, 'brow', 0.30, 2, (D['brow2t'], D['brow2m']), 2), one('scalp', int(30000 * k / 2), 0.010, 110, 255, 'scalp', 0.55, 3)]
    ch['b'] = [one('full', int(15000 * k / 2), 0.0060, 90, 255, 'beard', 0.34, 4), one('goatee', int(6000 * k / 2), 0.0065, 90, 255, 'beard', 0.36, 5), one('mous', int(2600 * k / 2), 0.0070, 90, 255, 'beard', 0.36, 6)]
    # spread a little past the edge of the patch, so the seam down the middle and the border do not show
    out = []
    for key in 'ab':
        im = np.stack(ch[key], -1); im = cv2.resize(im, (1024, 1024), interpolation=cv2.INTER_AREA); out.append(im)
    return out, M, on, D
def tone(path, size=2048):
    im = np.asarray(Image.open(path).convert('RGB').resize((size, size), Image.LANCZOS), float) / 255; lin = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4); ref = lin[int(size * 0.08):int(size * 0.40), int(size * 0.18):int(size * 0.52)].reshape(-1, 3); return lin / np.median(ref, axis=0)
def srgb(r): r = np.clip(r * 0.5, 0, 1); return np.round(np.where(r <= 0.0031308, r * 12.92, 1.055 * r ** (1 / 2.4) - 0.055) * 255).astype(np.uint8)
def seam():
    """the points where the head's patch meets the neck's, in both patches"""
    hv = {}; bv = {}
    for f, u in zip(FH, UH):
        for a, b in zip(f, u): hv.setdefault(a, VT[b])
    for f, u in zip(F[~HEAD], U[~HEAD]):
        for a, b in zip(f, u):
            if VT[b][0] < 0.753 and VT[b][1] > 0.137 and 0.16 < VT[b][0]: bv.setdefault(a, VT[b])
    k = [a for a in hv if a in bv]; return np.array([hv[a] for a in k]), np.array([bv[a] for a in k]), P[k]
def at(img, uv, r=5): h, w = img.shape[:2]; b = cv2.blur(img.astype(np.float32), (2 * r + 1, 2 * r + 1)); return b[np.clip(((1 - uv[:, 1]) * h).astype(int), 0, h - 1), np.clip((uv[:, 0] * w).astype(int), 0, w - 1)]
def skins(outdir, heads, bodies, S=2048, q=82):
    hs, bs, _ = seam(); print('seam', len(hs)); B = {k: tone(p, S) for k, p in bodies.items()}; x0, x1, y0, y1 = int(U0 * S), int(round(U1 * S)), int(round((1 - V1) * S)), int(round((1 - V0) * S)); tot = 0
    for name, (path, body) in heads.items():
        H = tone(path, S)
        # (a corner of the picture's own patch only is trusted: both edges are read a few points inside)
        inH = hs + (np.array([0.80, VM]) - hs) * 0.02; inB = bs + (np.array([0.38, 0.75]) - bs) * 0.02; g_ = np.log(np.maximum(at(B[body], inB), 1e-3) / np.maximum(at(H, inH), 1e-3)); mean = np.median(g_, 0); crop = H[y0:y1, x0:x1]; h, w = crop.shape[:2]
        gy, gx = np.mgrid[0:h:8, 0:w:8]; px = np.stack([(gx.ravel() + x0) / S, 1 - (gy.ravel() + y0) / S], 1); t = cKDTree(hs); d, i = t.query(px, k=12); wt = 1 / (d + 0.004) ** 2; loc = np.einsum('ij,ijk->ik', wt / wt.sum(1, keepdims=True), np.clip(g_[i] - mean, -0.35, 0.35)); G = mean + loc * np.exp(-(d[:, :1] / 0.035) ** 2); G = cv2.resize(np.exp(G).reshape(gy.shape + (3,)).astype(np.float32), (w, h), interpolation=cv2.INTER_CUBIC)
        f = os.path.join(outdir, 'face_%s.jpg' % name); Image.fromarray(srgb(crop * G)).save(f, quality=q, subsampling=1); tot += os.path.getsize(f); print(name, (w, h), os.path.getsize(f) // 1024, 'KB', 'gain', np.round(np.exp(mean), 2))
    for k, b in B.items():
        out = srgb(b); out[int((1 - 0.822) * S):int((1 - 0.200) * S), int(0.70 * S):] = 188; f = os.path.join(outdir, 'skin_%s.jpg' % k); Image.fromarray(out).save(f, quality=76, subsampling=2); tot += os.path.getsize(f); print('body', k, os.path.getsize(f) // 1024, 'KB')
    print('altogether', tot // 1024, 'KB')
def peek(tex, views=((0, 0), (0.6, 0), (1.57, 0), (2.6, 0.1)), W=520, sz=0.30, at_=(0, 1.665, 0.05)):
    """a plain look at a picture on the head: tex(u_half, v_half) -> colour"""
    pv = P[TRI]; uv = VT[TUV]; hu = np.stack([(uv[..., 0] - U0) / HS, np.abs(uv[..., 1] - VM) / HS], -1); ims = []
    for az, el in views:
        f = np.array([np.sin(az) * np.cos(el), np.sin(el), np.cos(az) * np.cos(el)]); r = np.array([np.cos(az), 0, -np.sin(az)]); u = np.cross(f, r); q = pv - np.array(at_); X, Y, Zd = (q @ r) / sz * W + W / 2, W / 2 - (q @ u) / sz * W, q @ f; zb = np.full((W, W), -9.0); im = np.full((W, W, 3), 60.0); N_ = VN[TRI]
        for t in np.where((fn @ f) > 0)[0]:
            x, y = X[t], Y[t]; a0, a1, b0, b1 = max(0, int(x.min())), min(W - 1, int(x.max()) + 1), max(0, int(y.min())), min(W - 1, int(y.max()) + 1)
            if a1 < a0 or b1 < b0: continue
            gx, gy = np.meshgrid(np.arange(a0, a1 + 1) + 0.5, np.arange(b0, b1 + 1) + 0.5); d = (y[1] - y[2]) * (x[0] - x[2]) + (x[2] - x[1]) * (y[0] - y[2])
            if abs(d) < 1e-9: continue
            a = ((y[1] - y[2]) * (gx - x[2]) + (x[2] - x[1]) * (gy - y[2])) / d; b = ((y[2] - y[0]) * (gx - x[2]) + (x[0] - x[2]) * (gy - y[2])) / d; c_ = 1 - a - b; zz = a * Zd[t, 0] + b * Zd[t, 1] + c_ * Zd[t, 2]; k = (a >= -1e-3) & (b >= -1e-3) & (c_ >= -1e-3) & (zz > zb[b0:b1 + 1, a0:a1 + 1])
            if not k.any(): continue
            h = a[..., None] * hu[t, 0] + b[..., None] * hu[t, 1] + c_[..., None] * hu[t, 2]; n = a[..., None] * N_[t, 0] + b[..., None] * N_[t, 1] + c_[..., None] * N_[t, 2]; sh = 0.45 + 0.6 * np.clip(n @ (f * 0.6 + r * 0.45 + u * 0.6), 0, 1); im[b0:b1 + 1, a0:a1 + 1][k] = (tex(h[k]) * sh[k][:, None]); zb[b0:b1 + 1, a0:a1 + 1][k] = zz[k]
        ims.append(im)
    return np.clip(np.hstack(ims), 0, 255).astype(np.uint8)
if __name__ == '__main__':
    if sys.argv[1] == 'paint':
        (a, b), M, on, D = paint()
        for im, f in ((a, sys.argv[2]), (b, sys.argv[3])): Image.fromarray(im).save(f, quality=84, subsampling=0); print(f, os.path.getsize(f) // 1024, 'KB')
    else:
        K = '/home/claude/assets/mhpacks/makehuman_system_assets_cc0/skins/'; X = lambda d, f: K + d + '/' + f + '.png'
        skins(sys.argv[2], dict(ya=(X('young_african_male', 'young_darkskinned_male_diffuse'), 'dark'), ma=(X('middleage_african_male', 'middleage_darkskinned_male_diffuse'), 'dark'), ys=(X('young_asian_male', 'young_lightskinned_male_diffuse3'), 'light'), ms=(X('middleage_asian_male', 'middleage_lightskinned_male_diffuse2'), 'light'), yc=(X('young_caucasian_male', 'young_lightskinned_male_diffuse'), 'light'), yd=(X('young_caucasian_male2', 'young_lightskinned_male_diffuse2'), 'light'), mc=(X('middleage_caucasian_male', 'middleage_lightskinned_male_diffuse'), 'light'), oc=(X('old_caucasian_male', 'old_lightskinned_male_diffuse'), 'light')), dict(light=X('young_caucasian_male', 'young_lightskinned_male_diffuse'), dark=X('young_african_male', 'young_darkskinned_male_diffuse')))
