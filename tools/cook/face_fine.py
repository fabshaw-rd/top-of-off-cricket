"""The fine relief of a face, for half a head (the other half is its mirror image): pores, furrows, the folds beside the mouth, the creases of lips and neck. Red and green which way the skin leans,
blue how much light gets in. It goes in the free corner of the player's cloth sheet (tools/mhr/cloth_sheet.py).   TOC_BODY=... python3 face_fine.py out.png"""
import sys, numpy as np, cv2; from scipy.ndimage import gaussian_filter as gf
import face as F, gear_export as GE
N = 2048; M, on = F.raster(N); x, y, z, nx, ny, nz, lip, ear = [M[..., i] for i in range(8)]; rng = np.random.default_rng(3); ss = F.ss; EX, EY = F.EX, F.EYY; mc = (F.MY0 + F.MY1) / 2
def n(a, b=None): q = gf(rng.standard_normal((N, N)).astype(np.float32), (a, b or a), mode='wrap'); return q / q.std()
front = ss(.0, .35, nz) * on; wob = n(40) * .0011; h = np.zeros((N, N), np.float32)
def crease(d, deep, wide, k): global h; h -= deep * k * (np.exp(-(d / wide) ** 2) - .40 * np.exp(-((np.abs(d) - 2.0 * wide) / (1.3 * wide)) ** 2))
def curve(pts, deep, wide, taper=.25):
    """a furrow along a line on the front of the face, thinning at both ends"""
    p = np.array(pts, float); t = np.linspace(0, 1, 60); s = np.r_[0, np.cumsum(np.hypot(*np.diff(p, axis=0).T))]; s /= s[-1]; from_ = np.stack([np.interp(t, s, p[:, 0]), np.interp(t, s, p[:, 1])], 1); from_[:, 0] = gf(from_[:, 0], 4, mode='nearest'); from_[:, 1] = gf(from_[:, 1], 4, mode='nearest')
    d = np.full((N, N), 9., np.float32); at = np.zeros((N, N), np.float32); X, Y = x + wob, y + wob * .8
    for i, (a, b) in enumerate(from_): q = np.hypot(X - a, Y - b); m = q < d; d[m] = q[m]; at[m] = t[i]
    crease(d, deep, wide, ss(0, taper, at) * ss(1, 1 - taper, at) * front)
# pores: small pits, deepest on the nose and cheeks; lines between them
p1 = n(1.5); pits = np.clip(p1 - .9, 0, 2); nose = np.exp(-(x / .022) ** 2) * ss(EY + .012, EY - .010, y) * ss(F.MY1 + .002, F.MY1 + .012, y); cheek = np.exp(-((np.hypot(x - .038, y - EY + .034)) / .024) ** 2) * front
skin = np.clip(1 - 2.2 * lip, 0, 1) * np.clip(1 - 2 * ear, 0, 1); h += -.000075 * pits * (.45 + 1.0 * nose + .8 * cheek) * skin + .000028 * n(2.4) * skin + .00003 * n(16) * skin
# lips: upright creases, and the line where they meet
lx = np.interp(x, [0, .05], [0, 1]); q = np.sin(x * 2 * np.pi / .0021 + 2.2 * n(18)) * .5 + .5; h += -.00016 * q ** 3 * np.clip(lip * 1.6, 0, 1) + .00006 * n(3, 9) * lip
# brow, between the brows, beside the eyes and under them, beside the nose, under the lip, the neck
for dy, k in ((.037, .8), (.0475, 1.0), (.0585, .75)): crease(y - (EY + dy + .0035 * np.cos(x / .021)) + wob * 1.6, .00022, .0015, k * ss(.052, .030, x) * front * (.7 + .3 * np.clip(n(50), -1, 1)))
curve([(.0078, EY + .010), (.0070, EY + .018), (.0082, EY + .028)], .00012, .0018)
for a, l in ((.35, .015), (.02, .018), (-.34, .016)): curve([(.0515, EY - .001 + .006 * a), (.0515 + l * np.cos(a), EY - .001 + .006 * a + l * np.sin(a))], .00020, .0012, .5)
curve([(.0150, EY - .0085), (.024, EY - .0145), (.034, EY - .0155), (.043, EY - .0115)], .00026, .0012); curve([(.017, EY - .013), (.026, EY - .0205), (.036, EY - .0215)], .00016, .0014)
curve([(.0185, F.MY1 + .034), (.0235, F.MY1 + .022), (.0305, F.MY1 + .008), (.0345, F.MY0 - .002), (.0350, F.MY0 - .012)], .00046, .0034, .45)
curve([(0, F.MY0 - .0085), (.010, F.MY0 - .0085), (.018, F.MY0 - .0055)], .00030, .0030)
for yy in (1.527, 1.512): crease(y - yy - .010 * (z - .06) + wob * 2, .00030, .0011, ss(1.552, 1.538, y) * on * .9)
# leaning: the slope along the picture's own two directions, by how far a point of it really is from the next
P3 = cv2.GaussianBlur(M[..., :3].astype(np.float32), (0, 0), 3); pu = np.linalg.norm(np.gradient(P3, axis=1), axis=2); pv = np.linalg.norm(np.gradient(P3, axis=0), axis=2); pu, pv = np.clip(pu, 8e-5, 1e-3), np.clip(pv, 8e-5, 1e-3)
gy, gx = np.gradient(gf(h, .8)); in_ = gf(on.astype(np.float32), 6) > .97; lean = np.dstack([-gx / pu, gy / pv]) * in_[..., None]; l = np.linalg.norm(lean, axis=2, keepdims=True); lean *= np.minimum(1, .7 / np.maximum(l, 1e-6)); print('lean', np.percentile(l[on], [50, 90, 99]).round(3))
# light: what the head keeps from itself (Blender), and the bottoms of the creases
A = GE.light([(F.P, np.concatenate([F.F[:, [0, 1, 2]], F.F[:, [0, 2, 3]]]))])[0]; ao = np.zeros((N, N), np.float32); uv = F.VT[F.TUV]; X, Y = (uv[..., 0] - F.U0) / F.HS * N, (F.VM - uv[..., 1]) / F.HS * N
for t in np.where((Y > -3).all(1))[0]:
    a, b = X[t], Y[t]; x0, x1, y0, y1 = max(0, int(a.min())), min(N - 1, int(a.max()) + 1), max(0, int(b.min())), min(N - 1, int(b.max()) + 1)
    if x1 < x0 or y1 < y0: continue
    gx_, gy_ = np.meshgrid(np.arange(x0, x1 + 1) + .5, np.arange(y0, y1 + 1) + .5); d = (b[1] - b[2]) * (a[0] - a[2]) + (a[2] - a[1]) * (b[0] - b[2])
    if abs(d) < 1e-9: continue
    w0 = ((b[1] - b[2]) * (gx_ - a[2]) + (a[2] - a[1]) * (gy_ - b[2])) / d; w1 = ((b[2] - b[0]) * (gx_ - a[2]) + (a[0] - a[2]) * (gy_ - b[2])) / d; k = (w0 >= -.02) & (w1 >= -.02) & (w0 + w1 <= 1.02); v = w0 * A[F.TRI[t, 0]] + w1 * A[F.TRI[t, 1]] + (1 - w0 - w1) * A[F.TRI[t, 2]]; ao[y0:y1 + 1, x0:x1 + 1][k] = v[k]
w = gf(on.astype(np.float32), 5); ao = gf(np.where(on, ao, 0), 5) / np.maximum(w, .02); ao = np.where(w > .05, ao, 1); cav = np.clip(1 + (gf(h, 1) - gf(h, 14)) / .00045, .45, 1.0); light = np.clip(ao, 0, 1) * cav; print('light', np.percentile(light[on], [2, 10, 50, 90]).round(2))
o = np.dstack([lean[..., 0] * .5 + .5, lean[..., 1] * .5 + .5, np.where(w > .05, light, 1)]); o = cv2.resize(np.clip(o * 255, 0, 255).astype(np.uint8), (1024, 1024), interpolation=cv2.INTER_AREA); cv2.imwrite(sys.argv[1], o[..., ::-1])
