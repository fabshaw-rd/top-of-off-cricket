"""Helmet, cap and sun hat, made round the player's own head (rest pose, metres)."""
import numpy as np
from sdf import *
TOP = 1.788
def helmet():
    c, r = (0, 1.694, 0.050), (0.106, 0.119, 0.136); ip = lambda p: np.interp(p[..., 2], [-0.10, -0.06, 0.0, 0.055, 0.082, 0.098, 0.115, 0.15, 0.2], [1.652, 1.640, 1.622, 1.618, 1.632, 1.668, 1.706, 1.720, 1.722])
    out = lambda p: smin(smin(ell(p, c, r), ell(p, (0, 1.697, 0.047), (0.034, 0.1215, 0.142)), 0.010), ell(p, (0, 1.655, 0.035), (0.1075, 0.060, 0.075)), 0.030); inn = lambda p: ell(p, c, (r[0] - 0.0075, r[1] - 0.0075, r[2] - 0.0075))
    # where the air gets in: slits that lie on the shell, dark. (They used to be cut out of it; thinned out for the game they became dents, and the shell looked like a cloth cap)
    def slits():
        o = []
        for s in (1, -1):
            for a, z0, z1 in ((0.58, 0.085, 0.140), (1.00, 0.070, 0.128), (0.60, -0.045, 0.018), (1.00, -0.038, 0.022)):
                z = np.linspace(z0, z1, 9); P = np.stack([s * np.sin(a) * r[0] * np.sqrt(np.maximum(0.05, 1 - ((z - c[2]) / r[2]) ** 2)), c[1] + np.cos(a) * r[1] * np.sqrt(np.maximum(0.05, 1 - ((z - c[2]) / r[2]) ** 2)), z], 1)
                for _ in range(8): P = P - grad(out, P) * out(P)[:, None]
                g = grad(out, P); o.append(sweep(P + g * 0.0001, 0, 4, flat=(0.0030, 0.0007), up=g))
        return o
    def shell(p):
        o = out(p); y = ip(p); lip = np.sqrt((o + 0.002) ** 2 + (p[..., 1] - y - 0.003) ** 2) - 0.0052; d = smax(np.maximum(o, -inn(p)), (y - p[..., 1]) * 0.85, 0.003); return smin(d, lip, 0.003)
    def peak(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]; yp = 1.7245 - (z - 0.17) * 0.26 - x * x * 1.35; edge = 0.238 - 1.9 * x * x - 60 * x ** 4; d = smax(np.abs(y - yp) - 0.0026 - 0.0012 * np.clip((0.2 - z) / 0.05, 0, 1), (z - edge) * 0.8, 0.003); d = smax(d, np.abs(x) - 0.101, 0.004); return smax(smax(d, 0.105 - z, 0.003), -(out(p) + 0.004), 0.002)
    body_ = lambda p: smin(shell(p), peak(p), 0.006); S = carve(body_, (-0.125, 1.60, -0.11), (0.125, 1.83, 0.25), 0.0024, 4400)
    lin = lambda p: smax(np.maximum(ell(p, c, (r[0] - 0.0085, r[1] - 0.0085, r[2] - 0.0085)), -ell(p, c, (r[0] - 0.021, r[1] - 0.021, r[2] - 0.021))), (ip(p) + 0.004 - p[..., 1]) * 0.85, 0.004); Ln = carve(lin, (-0.12, 1.61, -0.10), (0.12, 1.82, 0.20), 0.0035, 1300)
    # the grille: steel bars bent round the face, two uprights and the frame that carries them
    def arc(y, k, zc, w, th=78, m=19): t = np.radians(np.linspace(-th, th, m)); return np.stack([w * np.sin(t), y - 0.010 * np.abs(np.sin(t)) ** 3 * 0, zc + k * np.cos(t)], 1)
    rows = [(1.6590, 0.170, 0.048, 0.1115), (1.6370, 0.170, 0.047, 0.1110), (1.6140, 0.165, 0.045, 0.1070), (1.5910, 0.155, 0.043, 0.0990)]; bars = [sweep(arc(*q), 0.00235, 6) for q in rows]
    for th in (-26, 26, -58, 58): t = np.radians(th); bars.append(sweep([[q[3] * np.sin(t), q[0], q[2] + q[1] * np.cos(t)] for q in rows], 0.0021, 5, n=9, up=(0, 0, 1)))
    for s in (1, -1): bars.append(sweep([[s * 0.1085, 1.6720, 0.062], [s * 0.1100, 1.6590, 0.083], [s * 0.1085, 1.6370, 0.082], [s * 0.1045, 1.6140, 0.079], [s * 0.0968, 1.5910, 0.075]], 0.0028, 6, n=10, up=(0, 0, 1)))
    screws = [carve(lambda p, s=s: ell(p, (s * 0.1105, 1.670, 0.062), (0.005, 0.0075, 0.0075)), (s * 0.11 - 0.012, 1.655, 0.048), (s * 0.11 + 0.012, 1.685, 0.076), 0.0022, 90) for s in (1, -1)]
    strap = sweep([[0.086, 1.640, 0.068], [0.076, 1.606, 0.084], [0.050, 1.575, 0.108], [0.018, 1.562, 0.128], [-0.018, 1.562, 0.128], [-0.050, 1.575, 0.108], [-0.076, 1.606, 0.084], [-0.086, 1.640, 0.068]], 0, 4, flat=(0.0085, 0.0014), n=26, up=(0, 0.35, -1)); cupc = carve(lambda p: smax(box(p, (0, 1.5605, 0.131), (0.026, 0.0045, 0.013), 0.004), -9 + 0 * p[..., 0], 0.001), (-0.035, 1.55, 0.11), (0.035, 1.575, 0.15), 0.0028, 140)
    # the guard for his neck: two curved plates of foam hung from the back rim, ribbed across
    def nape(p, s):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]; an = np.arctan2(x, -(z - 0.040)); k = np.clip((1.652 - y) / 0.075, 0, 1); rx, rz = 0.100 - 0.012 * k, 0.122 - 0.010 * k; rr = np.sqrt((x / rx) ** 2 + ((z - 0.040) / rz) ** 2); d = np.abs((rr - 1) * 0.108) - 0.0040 - 0.0016 * np.abs(np.cos((y - 1.58) * np.pi / 0.0165)) ** 0.6
        t = s * an; lo = 1.584 + 0.030 * np.clip((t - 0.35) / 0.65, 0, 1) ** 2; return smax(smax(d, np.maximum(0.045 - t, t - 1.02) * 0.10, 0.003), np.maximum(lo - y, y - 1.655), 0.004)
    guard = [carve(lambda p, s=s: nape(p, s), (min(0, s * 0.115), 1.57, -0.10), (max(0, s * 0.115), 1.67, 0.03), 0.0026, 640) for s in (1, -1)]
    bd = badge(out, -0.0215, 0.0215, 1.742, 1.792)
    return {'badge': bd, 'shell': S, 'dark': join(Ln, strap, cupc, *guard, *slits()), 'steel': join(*bars, *screws)}
def crownpts(c, r, a, y0, n=11): t = np.linspace(0.03, 1, n); el = np.arccos(np.clip((y0 - c[1]) / r[1], -1, 1)); return np.stack([c[0] + r[0] * np.sin(t * el) * np.sin(a), c[1] + r[1] * np.cos(t * el), c[2] + r[2] * np.sin(t * el) * np.cos(a)], 1)
def cap_():
    c, r = (0, 1.7150, 0.0490), (0.0860, 0.0850, 0.1160); fr = lambda p: np.clip((p[..., 2] - 0.05) / 0.10, 0, 1); yl = lambda p: 1.7060 + 0.0150 * fr(p) - 2.4 * p[..., 0] ** 2 * fr(p)
    crown = lambda p: smin(ell(p, c, r), ell(p, (0, 1.7290, 0.0870), (0.0710, 0.0620, 0.0790)), 0.022)
    def shell(p): o = crown(p); d = np.maximum(o, -(o + 0.004)); d = smax(d, (yl(p) - p[..., 1]) * 0.9, 0.002); band = np.sqrt((o + 0.001) ** 2 + np.maximum(0, np.abs(p[..., 1] - yl(p) - 0.013) - 0.010) ** 2) - 0.0024; return smin(d, band, 0.002)
    def visor(p):
        x, y, z = p[..., 0], p[..., 1], p[..., 2]; yp = 1.7245 - 0.020 * ((z - 0.150) / 0.09) - x * x * (3.0 + 6 * np.clip(z - 0.15, 0, 1)); w = 0.0890; edge = 0.166 + 0.074 * np.sqrt(np.clip(1 - (np.abs(x) / w) ** 2.6, 0, 1)); d = smax(np.abs(y - yp) - 0.0023, (z - edge) * 0.75, 0.002); d = smax(d, np.abs(x) - w, 0.003); return smax(smax(d, 0.05 - z, 0.002), -(crown(p) + 0.007), 0.001)
    f = lambda p: smin(shell(p), visor(p), 0.0030); S = carve(f, (-0.10, 1.68, -0.08), (0.10, 1.83, 0.26), 0.0020, 5200); btn = carve(lambda p: ell(p, (0, 1.8015, 0.050), (0.0075, 0.0045, 0.0075)), (-0.012, 1.795, 0.038), (0.012, 1.81, 0.062), 0.002, 90)
    seams = []
    for k in range(6): a = k * np.pi / 3 + 0.0; P = crownpts(c, r, a, 1.727); g = grad(crown, P); P = P - g * crown(P)[:, None] + g * 0.0003; seams.append(sweep(P, 0, 4, flat=(0.0016, 0.0009), up=g))
    st = []                                                                                    # rows of stitching round the visor
    for q in (0.80, 0.62): w = 0.0890 * (0.97 if q > 0.7 else 0.90); x = np.linspace(-w, w, 27); z = 0.166 + 0.074 * q * np.sqrt(np.clip(1 - (np.abs(x) / (w + 1e-4)) ** 2.6, 0, 1)); y = 1.7245 - 0.020 * ((z - 0.150) / 0.09) - x * x * (3.0 + 6 * np.clip(z - 0.15, 0, 1)) + 0.0024; st.append(sweep(np.stack([x, y, z], 1), 0, 4, flat=(0.0007, 0.0004)))
    bd = badge(crown, -0.0235, 0.0235, 1.7375, 1.7915, 0.0024)
    return {'badge': bd, 'cloth': join(S, btn), 'seam': join(*seams, *st)}
def hat():
    c, r = (0, 1.7120, 0.0490), (0.0890, 0.0850, 0.1170); crown = lambda p: smax(ell(p, c, r), p[..., 1] - 1.7930 + 1.2 * p[..., 0] ** 2 + 0.8 * (p[..., 2] - 0.05) ** 2, 0.010)
    def f(p):
        o = crown(p); y0 = 1.7100; d = smax(np.maximum(o, -(o + 0.004)), y0 - p[..., 1], 0.002); x, y, z = p[..., 0], p[..., 1], p[..., 2]; rr = np.sqrt((x / 0.89) ** 2 + ((z - 0.049) / 1.17) ** 2); an = np.arctan2(x, z - 0.049); yb = y0 + 0.004 - 0.028 * np.clip((rr - 0.10) / 0.075, 0, 1.3) ** 1.3 + 0.0045 * np.sin(an * 3 + 0.6) * np.clip((rr - 0.10) / 0.07, 0, 1); b = smax(np.abs(y - yb) - 0.0020, (rr - 0.176), 0.002); b = smax(b, 0.094 - rr, 0.002); return smin(d, b, 0.006)
    S = carve(f, (-0.18, 1.65, -0.18), (0.18, 1.82, 0.28), 0.0030, 3400); t = np.linspace(0, 2 * np.pi, 41); R = np.stack([0.0885 * np.sin(t), 0 * t + 1.7235, 0.049 + 0.1165 * np.cos(t)], 1); g = grad(crown, R); R = R - g * crown(R)[:, None] + g * 0.001; band = sweep(R, 0, 4, flat=(0.0095, 0.0010), up=g); 
    t2 = []
    for q in (0.150, 0.163): P = np.stack([q * 0.89 * np.sin(t), 0 * t, 0.049 + q * 1.17 * np.cos(t)], 1); P[:, 1] = 1.714 - 0.028 * ((q - 0.10) / 0.075) ** 1.3 + 0.0045 * np.sin(t * 3 + 0.6) * min(1, (q - 0.10) / 0.07) + 0.0021; t2.append(sweep(P, 0, 4, flat=(0.0007, 0.0004)))
    return {'cloth': S, 'band': band, 'seam': join(*t2)}
def badge(f, x0, x1, y0, y1, lift=0.0011, n=7):
    """a patch lying on the front of something, for the side's badge"""
    U, V = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, n)); P = np.stack([x0 + (x1 - x0) * U, y0 + (y1 - y0) * V, 0 * U + 0.24], -1).reshape(-1, 3)
    for _ in range(60): P[:, 2] -= np.clip(f(P), -0.01, 0.01) * 0.9
    N = grad(f, P); F = []
    for i in range(n - 1):
        for j in range(n - 1): a = i * n + j; F += [[a, a + 1, a + n + 1], [a, a + n + 1, a + n]]
    return P + N * lift, N, np.array(F), np.stack([U, V], -1).reshape(-1, 2)
if __name__ == '__main__':
    import stage, time, sys; t0 = time.time(); H, C, Q = helmet(), cap_(), hat(); print({k: {m: len(p[2]) for m, p in g.items()} for k, g in (('helmet', H), ('cap', C), ('hat', Q))}, round(time.time() - t0, 1), 's')
    b = np.load('body.npz'); f = b['faces']; f = f[(b['P'][f][:, :, 1] > 1.45).all(1)]; man = dict(v=b['P'], f=f, color=(0.36, 0.19, 0.12), rough=0.5); MATS = dict(badge=((0.6, 0.7, 0.05), 0.6), shell=((0.01, 0.10, 0.05), 0.25), dark=((0.02, 0.02, 0.022), 0.9), steel=((0.35, 0.36, 0.38), 0.3), cloth=((0.02, 0.20, 0.09), 0.85), seam=((0.01, 0.09, 0.04), 0.9), band=((0.45, 0.6, 0.05), 0.8))
    from PIL import Image; ims = []
    for i, g in enumerate((H, C, Q)):
        stage.render(f'/tmp/h{i}.jpg', [man] + [dict(v=p[0], f=p[2], color=MATS[m][0], rough=MATS[m][1]) for m, p in g.items()], views='front,q,side,bq', w=420, h=420, spp=20, at=(0, 1.68, 0.06), size=0.40, ground=False); ims.append(Image.open(f'/tmp/h{i}.jpg'))
    o = Image.new('RGB', (ims[0].width, sum(i.height for i in ims))); y = 0
    for i in ims: o.paste(i, (0, y)); y += i.height
    o.save('v_head.jpg', quality=90)
