"""From creases.py to three pictures (standing, waiting for the ball, driving): red and green which way the cloth leans off the game's light clothes, blue how much light gets in. Seams, hems and
the placket are pressed into every one of them.   python3 creases_bake.py cs.npz cp.npz assetsdir"""
import sys, json, numpy as np, cv2; sys.path.insert(0, '../cook')
import tailor as TA, shirt as SH, trousers as TR; from garment import vnorm
from scipy.ndimage import distance_transform_edt, gaussian_filter
N, M_ = 1024, 1.16; PX = M_ / N; CL = np.load('/home/claude/model/clothes.npz'); rng = np.random.default_rng(4)
def noise(s): a = gaussian_filter(rng.standard_normal((N, N)), s, mode='wrap'); return a / a.std()
def sewn(kind, cov, uvl, pid, flat):
    """heights, in metres, of what the tailor adds: every edge of a piece is folded under and stitched down"""
    d = distance_transform_edt(np.pad(cov, 1))[1:-1, 1:-1] * PX; h = np.zeros((N, N)); pucker = .5 + .5 * np.tanh(noise(3.2)); near = np.exp(-(d / .0035) ** 2)
    h += -.0011 * np.exp(-(d / .0016) ** 2) + .0007 * np.exp(-((d - .0052) / .0022) ** 2) - .0005 * np.exp(-((d - .0078) / .0010) ** 2) + .0011 * (pucker - .5) * np.exp(-((d - .006) / .011) ** 2)
    yy, xx = np.mgrid[0:N, 0:N] * PX
    def on(name, fn, at=TA.ATS): x0, y0 = at[name]; fn(xx - x0, y0 - yy)
    if kind == 'shirt':
        def hem(y0, w=.30):
            def f(x, y): m = np.abs(x) < w; t = (y - y0); h[m] += (.0006 / (1 + np.exp(t / .0006)) - .0006 * np.exp(-(t / .0010) ** 2) + .0010 * (pucker - .5) * np.exp(-((t) / .010) ** 2))[m] * (np.abs(t) < .04)[m]
            return f
        half = xx < .5735; low = yy < .744
        for nme, y0, box in (('front', -.698, half & low), ('back', -.709, ~half & low), ('sleeveL', -.227, ~low & (xx < .458)), ('sleeveR', -.227, ~low & (xx >= .458))):
            k = h.copy(); on(nme, hem(y0)); h[~box] = k[~box]
        def placket(x, y):
            m = half & low & (y > -.215); e = np.minimum(.0165 - np.abs(x), y + .205); up = .0013 / (1 + np.exp(-e / .0006)) - .0006 * np.exp(-((e - .003) / .0009) ** 2); h[m] += up[m]
            for by in (-.122, -.172): r = np.hypot(x, y - by); b = .0016 / (1 + np.exp((r - .0054) / .0004)) - .0007 * np.exp(-(r / .0028) ** 4); h[m] += b[m]
        on('front', placket)
    else: k = np.clip((yy - .27) / .09, 0, 1); k = np.maximum(k, np.clip((.05 - yy) / .02, 0, 1)); h *= .55 * k; d = d + (1 - k) * .02            # the pieces of the trousers run into one another at the hip
    return h, d
def still(g, a, cov):
    """where his arm or the back of his knee pressed into the cloth the folds jump: single specks go, and what no light reaches is smoothed"""
    o = np.zeros_like(g); w = gaussian_filter(cov.astype(float), 3) + 1e-6; dark = np.clip((.42 - gaussian_filter(np.where(cov, a, 1), 3)) / .25, 0, 1)
    for c in range(2): q = np.where(cov, g[..., c], 0).astype(np.float32); m = cv2.medianBlur(q, 5); q = np.where(np.abs(q - m) > .16, m, q); o[..., c] = q * (1 - dark) + dark * gaussian_filter(q, 3) / w * .6
    return o
def run(files, out):
    pics = [np.zeros((N, 2 * N, 3)) for _ in range(3)]
    for k, (kind, f, mod, at, pick, gain) in enumerate((('shirt', files[0], SH, TA.ATS, (2, 1, 3), 1.1), ('pants', files[1], TR, TA.ATP, (3, 1, 2), 1.2))):
        z = np.load(f); pn = mod.pattern()[0] if kind == 'shirt' else mod.pattern(); names = [p.name for p in pn]; ul = CL[kind + '_uv']; flo, pl = CL[kind + '_flat'], CL[kind + '_pid']; uh = np.zeros((len(z['flat']), 2))
        for i, nm in enumerate(names): on = z['pid'] == i; a = pl == i; lo = None if kind == 'shirt' else [flo[a][:, 0] - (ul[a][:, 0] * M_ - at[nm][0]), 0]; uh[on] = TA.uvof(nm, z['flat'][on], at, None if lo is None else [float(np.median(lo[0])), 0])
        hS = dict(T=z['T'], inv=z['inv']); lT = CL[kind + '_t']; sew = None
        for j, p in enumerate(pick):
            hx, lx = z['hx'][p], z['lx'][p].copy(); hn = vnorm(hx, z['Tw']); inv = CL[kind + '_inv']; m = inv.max() + 1; w = np.zeros((m, 3)); c = np.zeros(m); np.add.at(w, inv, lx); np.add.at(c, inv, 1); w /= c[:, None]
            Tw = inv[lT]; e = np.concatenate([Tw[:, [0, 1]], Tw[:, [1, 2]], Tw[:, [2, 0]]]); 
            for _ in range(2): s = np.zeros((m, 3)); q = np.zeros(m); np.add.at(s, e[:, 0], w[e[:, 1]]); np.add.at(q, e[:, 0], 1); np.add.at(s, e[:, 1], w[e[:, 0]]); np.add.at(q, e[:, 1], 1); w = .45 * w + .55 * s / q[:, None]      # the game's mixture of many moments is this much smoother
            lx = w[inv]; ln = vnorm(w, Tw)[inv]; ao = TA.light(hx, z['Tw']); im, cov = TA.bake((hS, hx, hn, ao), (dict(T=lT), lx, ln), uh, ul)
            if sew is None: sew, d = sewn(kind, cov, ul, pl, flo)
            g = im[..., :2].copy(); g = still(g, im[..., 2], cov); l = np.linalg.norm(g, axis=2, keepdims=True); g *= np.minimum(1, .75 / np.maximum(l, 1e-6)); g[~cov] = 0
            for c_ in range(2): g[..., c_] = gaussian_filter(g[..., c_], .8)
            g *= gain; gy, gx = np.gradient(sew, PX); g[..., 0] -= gx; g[..., 1] += gy; a = np.clip(im[..., 2], 0, 1) ; a = np.where(cov, .30 + .70 * a, 1)
            a = a * (1 - .30 * np.exp(-(d / .0022) ** 2)); o = np.dstack([g, a]); o[~cov] = 0; o = TA.bleed(o, cov, 12); o[~o.any(2)] = [0, 0, 1]; pics[j][:, k * N:(k + 1) * N] = o; print(kind, j, 'lean', np.percentile(l[cov], [50, 90, 99]).round(2), 'light', np.percentile(a[cov], [1, 10, 50]).round(2), flush=True)
    import os
    for j, p in enumerate(pics): im = np.clip(np.dstack([p[..., 0] * .5 + .5, p[..., 1] * .5 + .5, p[..., 2]]) * 255, 0, 255).astype(np.uint8); fn = f'{out}/crease_{"abc"[j]}.png'; cv2.imwrite(fn, im[..., ::-1]); print(fn, os.path.getsize(fn) // 1024, 'KB')
    import folds as FO, drape as D_                                              # how he stands in each, by the same sums as the folds
    ff = FO.feats(D_.M); ids = [np.load(f)['ids'] for f in files]; c = dict(shirt=[np.concatenate([ff['aL'][i], ff['aR'][i], ff['t'][i]]).round(3).tolist() for i in (ids[0][p - 1] for p in (2, 1, 3))], pants=[np.concatenate([ff['lL'][i], ff['lR'][i]]).round(3).tolist() for i in (ids[1][p - 1] for p in (3, 1, 2))]); print(json.dumps(c)); json.dump(c, open(f'{out}/creases.json', 'w'))
run(sys.argv[1:3], sys.argv[3])
