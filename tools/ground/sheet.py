"""The picture sheet: every surface of the stands and the pavilion, modelled small (bricks, slates, seats, whole rooms behind glass), looked at straight on by
Blender under an even sky, and laid out in strips that join up with themselves left and right. Two pictures: how it looks by day, and what shines at night
(for the strips with holes in them the second one says where the holes are).   python3 sheet.py outdir [strip,strip]"""
import math, os, sys, numpy as np, bpy, cv2
from geo import *; import bl
SKY = 1.0
class Pile:                                                                       # a heap of small things, each its own colour and its own glow
    def __init__(s): s.P, s.C, s.G, s.I, s.n = [], [], [], [], 0
    def add(s, p, col, glow=None, idx=None):
        p = np.asarray(p, float).reshape(-1, 3); m = len(p); s.P.append(p); s.C.append(np.broadcast_to(np.asarray(col, float), (m, 3))); s.G.append(np.broadcast_to(np.asarray((0, 0, 0) if glow is None else glow, float), (m, 3)))
        idx = np.arange(m).reshape(-1, 4)[:, [0, 1, 2, 0, 2, 3]].reshape(-1) if idx is None else np.asarray(idx); s.I.append(idx + s.n); s.n += m
    # many boxes at once: [n,3] middles, [n,3] or [3] half sizes, colours [n,3]
    def boxes(s, c, h, col, glow=None):
        c = np.asarray(c, float).reshape(-1, 3); n = len(c); h = np.broadcast_to(np.asarray(h, float), (n, 3)); col = np.broadcast_to(np.asarray(col, float), (n, 3)); g = None if glow is None else np.repeat(np.broadcast_to(np.asarray(glow, float), (n, 3)), 24, 0)
        F = np.array([[[-1, -1, 1], [1, -1, 1], [1, 1, 1], [-1, 1, 1]], [[1, -1, -1], [-1, -1, -1], [-1, 1, -1], [1, 1, -1]], [[1, -1, 1], [1, -1, -1], [1, 1, -1], [1, 1, 1]], [[-1, -1, -1], [-1, -1, 1], [-1, 1, 1], [-1, 1, -1]], [[-1, 1, 1], [1, 1, 1], [1, 1, -1], [-1, 1, -1]], [[-1, -1, -1], [1, -1, -1], [1, -1, 1], [-1, -1, 1]]], float).reshape(24, 3)
        s.add((c[:, None] + F[None] * h[:, None]).reshape(-1, 3), np.repeat(col, 24, 0), g)
    def box(s, x0, x1, y0, y1, z0, z1, col, glow=None): s.boxes([[(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2]], [(x1 - x0) / 2, (y1 - y0) / 2, (z1 - z0) / 2], col, glow)
    def quad(s, p, col, glow=None): s.add(p, col, glow)
    def disc(s, x, y, z, r, col, glow=None, n=24, ry=None, a0=0, a1=TAU):
        an = np.linspace(a0, a1, n + 1); p = [[x, y, z]] + [[x + r * math.cos(t), y + (ry or r) * math.sin(t), z] for t in an]; s.add(p, col, glow, [j for i in range(n) for j in (0, i + 1, i + 2)])
    def ring(s, x, y, z, r0, r1, col, glow=None, n=24, a0=0, a1=TAU, deep=0.0):
        an = np.linspace(a0, a1, n + 1); f = lambda r, t, d=0: [x + r * math.cos(t), y + r * math.sin(t), z - d]; q = [[f(r0, a), f(r1, a), f(r1, b), f(r0, b)] for a, b in zip(an[:-1], an[1:])]
        if deep: q += [[f(r1, a), f(r1, a, deep), f(r1, b, deep), f(r1, b)] for a, b in zip(an[:-1], an[1:])] + [[f(r0, a), f(r0, a, deep), f(r0, b, deep), f(r0, b)] for a, b in zip(an[:-1], an[1:])]
        s.add(np.array(q).reshape(-1, 3), col, glow)
    def bar(s, a, b, w, z, col, deep=0.03): a, b = np.array(a, float), np.array(b, float); d = b - a; d = d / np.linalg.norm(d); n = np.array([-d[1], d[0]]) * w / 2; q = lambda zz: [[*(a - n), zz], [*(b - n), zz], [*(b + n), zz], [*(a + n), zz]]; f, r = q(z), q(z - deep); s.add([f, [f[0], f[1], r[1], r[0]], [f[2], f[3], r[3], r[2]]], col)
    def done(s): return tuple(np.concatenate(v) for v in (s.P, s.C, s.G, s.I))
L = lambda h: np.array(lin(h))
def pick(r, n, cols, w=None, spread=0.10): c = np.array([L(x) for x in cols])[r.choice(len(cols), n, p=None if w is None else np.array(w) / sum(w))]; return np.clip(c * (1 + r.normal(0, spread, (n, 1))), 0.004, 1)

def brick(W, H, r):
    s = Pile(); s.box(-1, W + 1, -0.3, H + 0.3, -0.05, 0, L('#b9ad99')); n = 76; k = W / n; c, h = [], []
    for j in range(-2, 34):
        for i in range(-3, n + 3):
            x = (i + (j % 2) * 0.5) * k; y = (j + 0.5) * 0.075; c += [[x + 0.1075, y, 0.0], [x + 0.2235 + 0.0513, y, 0.0]]; h += [[0.1075 - 0.0055, 0.032, 0.009], [0.0513 - 0.0055, 0.032, 0.009]]
    m = len(c); key = [(round((a[0] % W) * 200), round(a[1] * 200)) for a in c]; o = {}; col = pick(r, m, ['#9f5540', '#90493a', '#ad6349', '#834034', '#633529', '#b87358'], [6, 6, 4, 4, 1.2, 1.5], 0.12)
    for i, q in enumerate(key): col[i] = o.setdefault(q, col[i])                   # (the same brick on either side of the join)
    s.boxes(c, h, col); return s, dict(grain=0.22, streak=0.16)
def slate(W, H, r):
    s = Pile(); n = 114; k = W / n; s.box(-1, W + 1, -0.5, H + 0.5, -0.06, -0.03, L('#14171b')); q, col, o = [], [], {}
    for j in range(-2, 19):
        for i in range(-3, n + 3):
            x, y = (i + (j % 2) * 0.5) * k, j * 0.2; e = k / 2 - 0.004; key = (i % n, j); cc, d = o.setdefault(key, (pick(r, 1, ['#4c545c', '#565f68', '#434a52', '#5d6468', '#4f5660', '#57605a', '#3a4047'], [5, 5, 4, 3, 4, 1.5, 1.5], 0.10)[0], r.normal(0, 0.004, 2))); z = 0.022
            q += [[x - e, y + d[0], z], [x + e, y + d[1], z], [x + e, y + 0.42, 0], [x - e, y + 0.42, 0], [x - e, y + d[0], 0], [x + e, y + d[1], 0], [x + e, y + d[1], z], [x - e, y + d[0], z]]; col += [cc] * 8
    s.add(q, col); return s, dict(grain=0.16, streak=0.20)
def cornice(W, H, r):
    s = Pile(); st = L('#d9cbaa'); pr = [(0, 0.02), (0.07, 0.02), (0.09, 0.05), (0.13, 0.05), (0.14, 0.03), (0.25, 0.03), (0.27, 0.10), (0.33, 0.13), (0.35, 0.18), (0.45, 0.18), (0.455, 0.20), (0.49, 0.20), (0.53, 0.25), (0.565, 0.26), (0.60, 0.26)]
    for j in range(-1, 33):
        x0, x1 = j * W / 32, (j + 1) * W / 32 - 0.006; t = st * (1 + r.normal(0, 0.05))
        for (y0, z0), (y1, z1) in zip(pr[:-1], pr[1:]): s.quad([[x0, y0, z0], [x1, y0, z0], [x1, y1, z1], [x0, y1, z1]], t)
    n = 200; k = W / n; s.boxes([[(i + 0.5) * k, 0.195, 0.05] for i in range(-3, n + 3)], [0.034, 0.045, 0.05], st * 1.04); s.box(-1, W + 1, -0.2, 0, -0.1, 0.0, st); s.box(-1, W + 1, 0.6, 0.9, 0.1, 0.26, st); s.box(-1, W + 1, -0.2, 0.9, -0.2, 0.012, st * 0.25); return s, dict(grain=0.08, streak=0.16)
def panel(W, H, r):
    s = Pile(); s.box(-1, W + 1, -1, H + 1, -0.1, -0.02, L('#4f5150')); n = 16; k = W / n; o = {}
    for j in range(-1, 3):
        for i in range(-1, n + 1): x0, y0 = i * k, j * 2.4; c = o.setdefault((i % n, j % 2), L('#b9b8b0') * (1 + r.normal(0, 0.07))); s.box(x0 + 0.011, x0 + k - 0.011, y0 + 0.011, y0 + 2.4 - 0.011, -0.05, 0, c); [s.disc(x0 + k * a, y0 + 2.4 * b, 0.001, 0.028, L('#5d5e5b'), n=10) for a in (0.15, 0.85) for b in (0.2, 0.8)]
    return s, dict(grain=0.13, streak=0.30)
def step(W, H, r):                                                                # the rise below, the flat above it
    s = Pile(); a = 0.36 * H; b = 0.37 * H; n = 7; k = W / n; c = L('#aeada5')
    for i in range(-1, n + 1): t = c * (1 + np.random.RandomState(i % n).normal(0, 0.06)); s.box(i * k + 0.008, (i + 1) * k - 0.008, -0.3, a, -0.1, 0, t * 0.92); s.box(i * k + 0.008, (i + 1) * k - 0.008, b, H + 0.3, -0.1, 0, t)
    s.box(-1, W + 1, -0.3, H + 0.3, -0.12, -0.06, L('#4b4c4a')); s.box(-1, W + 1, a - 0.05, a, 0, 0.004, L('#c9c7bd')); s.box(-1, W + 1, b, b + 0.045, 0, 0.004, L('#cfcdc3'))
    for i in range(170): x, y = r.rand() * W, b + 0.1 + r.rand() * 0.7; s.disc(x, y, 0.002, 0.012 + r.rand() * 0.03, c * (0.55 + r.rand() * 0.3), n=8, ry=0.01 + r.rand() * 0.02)
    return s, dict(grain=0.16, streak=0.24, dark=(b, H))
def deckk(W, H, r):                                                               # ribbed metal, seen from below
    s = Pile(); n = 192; k = W / n; c = L('#dfe3e4'); z = 0.075; X = []
    for i in range(-3, n + 3): x = i * k; X += [(x, 0), (x + k * 0.52, 0), (x + k * 0.62, -z), (x + k * 0.90, -z)]
    for (x0, z0), (x1, z1) in zip(X[:-1], X[1:]): s.quad([[x0, -0.2, z0], [x1, -0.2, z1], [x1, H + 0.2, z1], [x0, H + 0.2, z0]], c * (1 + 0.03 * math.sin(math.floor(((x0 + x1) / 2 % W) / (k * 3)) * 12.9)))
    s.box(-1, W + 1, H * 0.5 - 0.01, H * 0.5 + 0.01, -0.09, 0.004, c * 0.8); s.boxes([[(i + 0.26) * k, y, 0.003] for i in range(0, n, 1) for y in (0.35, H * 0.5 + 0.12, H - 0.35)], [0.022, 0.022, 0.004], c * 0.55); return s, dict(grain=0.05, streak=0.14)
def clad(W, H, r):
    s = Pile(); s.box(-1, W + 1, -1, H + 1, -0.08, -0.03, L('#6d7274')); n = 32; k = W / n; o = {}
    for j in range(-1, 4):
        for i in range(-1, n + 1): t = L('#dfe1e2') * (1 + o.setdefault((i % n, j), r.normal(0, 0.03))); s.box(i * k + 0.012, (i + 1) * k - 0.012, j + 0.012, j + 0.988, -0.04, 0, t); s.box(i * k + 0.05, (i + 1) * k - 0.05, j + 0.05, j + 0.95, 0, 0.006, t * 1.02)
    return s, dict(grain=0.04, streak=0.16)
def seat(W, H, r):                                                                # 44 tip-up seats: back, tipped-up pan in front of it, number
    s = Pile(); k = W / 44; w = L('#f2f2f2')
    for i in range(-1, 45):
        x = (i + 0.5) * k; t = w * (1 + 0.05 * math.sin(i % 44 * 7.7)); hw = 0.236; y0, y1, rr = 0.34, 0.87, 0.10; an = np.linspace(0, math.pi / 2, 6); q = [(x + hw - rr + rr * math.cos(a), y1 - rr + rr * math.sin(a)) for a in an] + [(x - hw + rr - rr * math.sin(a), y1 - rr + rr * math.cos(a)) for a in an]; q = [(x - hw * 0.93, y0), (x + hw * 0.93, y0)] + q; m = len(q)
        s.add([[a, b, 0.02 + 0.03 * ((a - x) / hw) ** 2] for a, b in q], t * 0.96, None, [j for e in range(1, m - 1) for j in (0, e, e + 1)]); s.quad([[x - 0.10, 0.76, 0.055], [x + 0.10, 0.76, 0.055], [x + 0.10, 0.80, 0.055], [x - 0.10, 0.80, 0.055]], t * 0.30)
        s.box(x - 0.205, x + 0.205, 0.10, 0.50, 0.12, 0.19, t); s.box(x - 0.17, x + 0.17, 0.14, 0.46, 0.19, 0.194, t * 1.03); s.quad([[x - 0.035, 0.80, 0.056], [x + 0.035, 0.80, 0.056], [x + 0.035, 0.835, 0.056], [x - 0.035, 0.835, 0.056]], [0.9, 0.9, 0.9])
        for sx in (-1, 1): s.box(x + sx * 0.225 - 0.018, x + sx * 0.225 + 0.018, 0.0, 0.42, 0.03, 0.07, L('#3c4146'))
    return s, dict(grain=0.03, streak=0.05)
def iron(W, H, r):                                                                # cast iron: bars below, rings above, and a pattern in the middle of every bay
    s = Pile(); w = L('#efece2'); k = W / 192
    for y, t in ((0.09, 0.035), (0.80, 0.028), (1.02, 0.05)): s.box(-1, W + 1, y - t / 2, y + t / 2, -0.01, 0.025, w)
    for i in range(-1, 193): x = (i + 0.5) * k; s.ring(x, 0.90, 0.01, 0.032, 0.052, w, n=12, deep=0.012); (i % 16 in (5, 6, 7, 8, 9, 10)) or s.box(x - 0.009, x + 0.009, 0.09, 0.80, 0, 0.018, w)
    for j in range(-1, 13):
        x0 = j * W / 12; x = x0 + W / 24; s.box(x0 - 0.03, x0 + 0.03, 0.0, 1.05, -0.01, 0.045, w); s.ring(x, 0.445, 0.012, 0.155, 0.185, w, n=22, deep=0.015); s.ring(x, 0.445, 0.014, 0.055, 0.08, w, n=16, deep=0.015)
        for a in range(4): t = a * math.pi / 2 + math.pi / 4; s.bar((x + 0.08 * math.cos(t), 0.445 + 0.08 * math.sin(t)), (x + 0.155 * math.cos(t), 0.445 + 0.155 * math.sin(t)), 0.022, 0.014, w, 0.015)
        for sx in (-1, 1): s.box(x + sx * 0.36 - 0.009, x + sx * 0.36 + 0.009, 0.09, 0.80, 0, 0.018, w); s.bar((x + sx * 0.185, 0.445), (x + sx * 0.36, 0.445), 0.02, 0.012, w, 0.012); [s.ring(x + sx * 0.265, y, 0.012, 0.055, 0.078, w, n=14, deep=0.012) for y in (0.27, 0.62)]; [s.bar((x + sx * 0.13, 0.445 + d * 0.13), (x + sx * 0.21, 0.445 + d * 0.17), 0.018, 0.012, w, 0.012) for d in (-1, 1)]
        for y0, y1 in ((0.09, 0.26), (0.63, 0.80)): s.box(x - 0.01, x + 0.01, y0, y1, 0, 0.018, w)
    return s, dict(grain=0.03, streak=0.04)
def rail(W, H, r):                                                                # steel posts and a handrail, glass between
    s = Pile(); w = L('#c5cbd0'); s.box(-1, W + 1, 1.03, 1.09, 0, 0.05, L('#e6eaec')); s.box(-1, W + 1, 0.04, 0.09, 0, 0.04, w); n = 24; k = W / n
    for i in range(-1, n + 1): x = i * k; s.box(x - 0.028, x + 0.028, 0, 1.05, 0, 0.05, w)
    return s, dict(grain=0.02, streak=0.03, pane=(0.10, 1.02, 0.26, (0.62, 0.74, 0.80)))
PEOPLE = ['#20283a', '#3a3f48', '#e4e0d6', '#6d2a28', '#2f4a3a', '#8c7a5a', '#c9ced6', '#51386b', '#27435f']; SKIN = ['#8a5a3c', '#a9724c', '#5b3a28', '#c99a76', '#b98560']
def person(s, x, y, z, h, r, sit=False):
    c, k = L(PEOPLE[r.randint(len(PEOPLE))]), L(SKIN[r.randint(len(SKIN))]); w = 0.20 + 0.03 * r.rand(); top = y + h
    s.box(x - w, x + w, y + h * (0.40 if not sit else 0.30), top - 0.27, z - 0.10, z + 0.10, c); s.box(x - w * 0.62, x + w * 0.62, y, y + h * 0.42, z - 0.08, z + 0.08, c * 0.6 if not sit else c * 0.7); s.disc(x, top - 0.12, z + 0.09, 0.088, k, n=14, ry=0.115); s.disc(x, top - 0.065, z + 0.095, 0.092, L('#1d1512'), n=12, ry=0.07); s.box(x - 0.04, x + 0.04, top - 0.30, top - 0.2, z - 0.05, z + 0.05, k)
    for sx in (-1, 1): s.bar((x + sx * w * 1.05, top - 0.32), (x + sx * (w * 1.25), y + h * 0.45), 0.09, z + 0.09, c * 0.9, 0.08)
def box(W, H, r):                                                                 # seven rooms, 3.2 m each
    s = Pile(); k = W / 7; walls = ['#8a6b4a', '#2c3b52', '#cfc6b2', '#5c6a5e', '#a08a6c', '#7a2f2c', '#d8d4c8']; warm = [(1.0, 0.72, 0.42), (1.0, 0.80, 0.55), (1.0, 0.68, 0.36), (0.95, 0.88, 0.78), (1.0, 0.74, 0.45), (1.0, 0.64, 0.34), (0.98, 0.84, 0.64)]; power = [1.0, 0.85, 1.1, 0.75, 1.0, 0.9, 0.95]
    for i in range(-1, 8):
        j = i % 7; q = np.random.RandomState(40 + j); x0, x1 = i * k + 0.05, (i + 1) * k - 0.05; w = L(walls[j]); Z = -3.0; gl = np.array(warm[j]) * power[j]
        s.quad([[x0, 0, Z], [x1, 0, Z], [x1, H, Z], [x0, H, Z]], w); s.quad([[x0, 0, 0], [x0, 0, Z], [x0, H, Z], [x0, H, 0]], w * 0.8); s.quad([[x1, 0, 0], [x1, 0, Z], [x1, H, Z], [x1, H, 0]], w * 0.8); s.quad([[x0, 0, 0], [x1, 0, 0], [x1, 0, Z], [x0, 0, Z]], L('#4a3a30')); s.quad([[x0, H, 0], [x1, H, 0], [x1, H, Z], [x0, H, Z]], L('#d8d6cf'))
        for a in (0.2, 0.5, 0.8): s.box(x0 + (x1 - x0) * a - 0.13, x0 + (x1 - x0) * a + 0.13, H - 0.05, H - 0.03, -1.6, -1.3, [1, 1, 1], gl * 60)
        # the back of the room: a picture or a television, a sideboard, a door
        if j % 3 == 0: s.box(x0 + 0.9, x0 + 2.0, 1.25, 1.9, Z, Z + 0.06, L('#101418'), np.array([0.25, 0.55, 0.30]) * 1.3)
        elif j % 3 == 1: s.box(x0 + 0.5, x0 + 1.2, 1.2, 1.8, Z, Z + 0.04, L('#c9a24a')); s.box(x0 + 0.56, x0 + 1.14, 1.26, 1.74, Z + 0.04, Z + 0.05, L('#5a7a8c')); s.box(x0 + 1.7, x0 + 2.3, 1.2, 1.8, Z, Z + 0.04, L('#c9a24a')); s.box(x0 + 1.76, x0 + 2.24, 1.26, 1.74, Z + 0.04, Z + 0.05, L('#8c6a5a'))
        else: s.box(x1 - 1.1, x1 - 0.25, 0, 2.05, Z, Z + 0.05, L('#4b3222'))
        s.box(x0 + 0.3, x0 + 1.7, 0, 0.85, Z + 0.05, Z + 0.55, L('#5d4330')); [s.box(x0 + 0.4 + a * 0.17, x0 + 0.46 + a * 0.17, 0.85, 1.05 + 0.08 * (a % 3), Z + 0.2, Z + 0.26, L(['#3f7a4a', '#b0402f', '#d8d4c0', '#c98a2a'][a % 4])) for a in range(7)]
        for a in range(q.randint(3, 6)): person(s, x0 + 0.35 + q.rand() * (x1 - x0 - 0.7), 0.0, -0.7 - q.rand() * 1.5, 1.62 + q.rand() * 0.22, q)
        if q.rand() < 0.7: x = x0 + 0.6 + q.rand() * 1.7; s.disc(x, 0.76, -0.5, 0.42, L('#efeae0'), n=20, ry=0.02); s.box(x - 0.4, x + 0.4, 0.3, 0.75, -0.55, -0.5, L('#e8e2d6'))
        # the glazing: posts, a rail to lean on, sliding doors
        f = L('#e9ecee'); s.box(i * k - 0.05, i * k + 0.05, 0, H, -0.05, 0.06, f)
        for a in (1, 2, 3): s.box(i * k + a * k / 4 - 0.022, i * k + a * k / 4 + 0.022, 0, H, -0.03, 0.02, f * 0.8)
        s.box(i * k, (i + 1) * k, 0, 0.09, -0.04, 0.05, f * 0.9); s.box(i * k, (i + 1) * k, H - 0.12, H, -0.04, 0.05, f * 0.9); s.box(i * k, (i + 1) * k, 0.98, 1.03, -0.02, 0.05, f * 0.85)
        if j in (2, 5): s.quad([[x0, 0.09, -0.04], [x0 + 0.7, 0.09, -0.04], [x0 + 0.7, H - 0.12, -0.04], [x0, H - 0.12, -0.04]], L('#c8bfae'))   # (a curtain)
    return s, dict(grain=0, streak=0, glow=1.0)
def door(W, H, r):                                                                # seven tall round-headed doors and windows, one square one, the clock
    s = Pile(); cw = 196 / SHEET * W; a = cw * 0.4775; top = 0.975 * H; yc = top - a; paint = L('#efeade'); timber = L('#6b4327'); wallc = ['#7a4a2c', '#8a5a38', '#5e3524', '#6f5a3e', '#7d3f2a', '#84603c', '#5a4632']; warm = np.array([1.0, 0.70, 0.38])
    for i in range(8):
        cx = (i + 0.5) * cw; q = np.random.RandomState(70 + i); fr = paint if i not in (3, 4) else L('#1f4a35'); Z = -2.6; g = warm * (0.8 + 0.4 * q.rand())
        # the wall round the opening (never seen: the shape stops short of it), and the room
        s.quad([[cx - cw / 2, 0, Z], [cx + cw / 2, 0, Z], [cx + cw / 2, H, Z], [cx - cw / 2, H, Z]], L(wallc[i % 7])); s.quad([[cx - cw / 2, 0, 0], [cx - cw / 2, 0, Z], [cx - cw / 2, H, Z], [cx - cw / 2, H, 0]], L(wallc[i % 7]) * 0.7); s.quad([[cx + cw / 2, 0, 0], [cx + cw / 2, 0, Z], [cx + cw / 2, H, Z], [cx + cw / 2, H, 0]], L(wallc[i % 7]) * 0.7); s.quad([[cx - cw / 2, 0, 0], [cx + cw / 2, 0, 0], [cx + cw / 2, 0, Z], [cx - cw / 2, 0, Z]], L('#5a2d25')); s.quad([[cx - cw / 2, H, 0], [cx + cw / 2, H, 0], [cx + cw / 2, H, Z], [cx - cw / 2, H, Z]], L('#d6cdb8'))
        s.box(cx - cw / 2, cx + cw / 2, 0, 1.0, Z, Z + 0.04, L(wallc[i % 7]) * 0.55); s.box(cx - cw / 2, cx + cw / 2, 1.0, 1.06, Z, Z + 0.07, L('#c9a878'))
        for x in (-0.55, 0.5): e = 0.28 + 0.08 * q.rand(); s.box(cx + x - e, cx + x + e, 1.45, 2.2, Z, Z + 0.05, L('#b8913f')); s.box(cx + x - e + 0.05, cx + x + e - 0.05, 1.5, 2.15, Z + 0.05, Z + 0.06, L(['#6a8a9a', '#7a8a5a', '#a08a6a', '#4a5a6a'][q.randint(4)]))
        s.box(cx - 0.012, cx + 0.012, 2.5, H, -1.4, -1.38, L('#c9a24a')); [s.disc(cx + 0.26 * math.cos(t), 2.52 + 0.05 * math.sin(t), -1.3, 0.05, [1, 1, 1], g * 40, n=10) for t in np.linspace(0, TAU, 9)[:-1]]; s.box(cx - 0.3, cx + 0.3, 2.44, 2.47, -1.36, -1.33, L('#c9a24a')); s.box(cx - 0.6, cx + 0.6, H - 0.04, H - 0.02, -1.9, -0.8, [1, 1, 1], g * 12)
        for b in range(q.randint(0, 3)): person(s, cx - 0.6 + q.rand() * 1.2, 0, -0.9 - q.rand(), 1.66 + 0.15 * q.rand(), q)
        # its frame: the round head with bars like a fan, a transom, doors with panes and a panel at the foot
        z = 0.0; s.ring(cx, yc, z, a - 0.09, a + 0.05, fr, n=36, a0=0, a1=math.pi, deep=0.08); [s.box(cx + sx * (a - 0.045) - 0.045, cx + sx * (a - 0.045) + 0.045 + (0.05 if sx > 0 else 0), 0, yc, z - 0.08, z, fr) for sx in (-1, 1)]; s.box(cx - a, cx + a, yc - 0.06, yc + 0.05, z - 0.08, z + 0.02, fr); s.ring(cx, yc, z - 0.02, 0.36, 0.40, fr, n=24, a0=0, a1=math.pi, deep=0.03)
        for t in np.linspace(0, math.pi, 7)[1:-1]: s.bar((cx + 0.40 * math.cos(t), yc + 0.40 * math.sin(t)), (cx + (a - 0.08) * math.cos(t), yc + (a - 0.08) * math.sin(t)), 0.032, z - 0.02, fr, 0.03)
        for sx in (-1, 1):
            x0, x1 = sorted((cx + sx * 0.012, cx + sx * (a - 0.09))); [s.box(u, v, 0, yc - 0.06, z - 0.07, z - 0.02, fr) for u, v in ((x0, x0 + 0.075), (x1 - 0.075, x1))]
            for y0, y1 in ((0, 0.16), (0.78, 0.90), (yc - 0.17, yc - 0.06)): s.box(x0 + 0.073, x1 - 0.073, y0, y1, z - 0.069, z - 0.022, fr)
            s.box(x0 + 0.074, x1 - 0.074, 0.10, 0.80, z - 0.065, z - 0.045, fr * 0.93); s.box(x0 + 0.13, x1 - 0.13, 0.24, 0.70, z - 0.045, z - 0.03, fr); s.box((x0 + x1) / 2 - 0.014, (x0 + x1) / 2 + 0.014, 0.9, yc - 0.1, z - 0.06, z - 0.03, fr)
            for y in np.linspace(0.90, yc - 0.17, 4)[1:-1]: s.box(x0, x1, y - 0.014, y + 0.014, z - 0.06, z - 0.03, fr)
        s.box(cx + 0.05, cx + 0.08, 0.95, 1.18, z - 0.02, z + 0.02, L('#c9a24a'))
        if i in (1, 4, 6): [s.quad([[cx + sx * (a - 0.10), 0.9, z - 0.10], [cx + sx * (a - 0.42), 0.9, z - 0.10], [cx + sx * (a - 0.22), yc - 0.2, z - 0.10], [cx + sx * (a - 0.10), yc - 0.1, z - 0.10]], L('#8c2f2a' if i != 6 else '#c9b68a')) for sx in (-1, 1)]
    cx, cy, R = (8 * 196 + 160) / SHEET * W, H / 2, 155 / SHEET * W; ink = L('#15181c'); lit = np.array([1.0, 0.93, 0.78]) * 1.6; s.disc(cx, cy, 0, R, L('#f5f1e4'), lit, n=64); s.ring(cx, cy, 0.02, R * 0.94, R * 1.02, ink, n=64); s.ring(cx, cy, 0.02, R * 0.655, R * 0.67, ink, n=48)
    for h in range(60): t = h * TAU / 60; m = h % 5 == 0; s.bar((cx + R * (0.69 if m else 0.86) * math.sin(t), cy + R * (0.69 if m else 0.86) * math.cos(t)), (cx + R * 0.90 * math.sin(t), cy + R * 0.90 * math.cos(t)), R * (0.075 if h % 15 == 0 else 0.055 if m else 0.018), 0.02, ink)
    for t, l, w in ((TAU * (3 + 0.55) / 12, 0.52, 0.075), (TAU * 0.55, 0.82, 0.05)): s.bar((cx - R * 0.16 * math.sin(t), cy - R * 0.16 * math.cos(t)), (cx + R * l * math.sin(t), cy + R * l * math.cos(t)), R * w, 0.05, ink)
    s.disc(cx, cy, 0.06, R * 0.07, ink); return s, dict(grain=0, streak=0, glow=1.0)
def fins(W, H, r):
    s = Pile(); n = 128; k = W / n
    for i in range(-1, n + 1): x = (i + 0.5) * k; s.quad([[x - 0.085, -0.2, 0.05], [x + 0.085, -0.2, -0.05], [x + 0.085, H + 0.2, -0.05], [x - 0.085, H + 0.2, 0.05]], L('#c3c9cd'))
    return s, dict(grain=0.03, streak=0.06)
def soffit(W, H, r):
    s = Pile(); s.box(-1, W + 1, -0.3, H + 0.3, -0.05, -0.02, L('#6e6a60'))
    for j in range(-1, 11): s.box(-1, W + 1, j * 0.125 + 0.005, (j + 1) * 0.125 - 0.005, -0.03, 0, L('#dcd8cc') * (1 + r.normal(0, 0.03)))
    for i in range(8): x = (i + 0.5) * W / 8; s.box(x - 0.012, x + 0.012, -0.3, H + 0.3, -0.02, 0.004, L('#b9b5a9'))
    return s, dict(grain=0.05, streak=0.05)
def plain(W, H, r):
    s = Pile()
    for i, n in enumerate(PLAIN): s.quad([[i * 2, -0.3, 0], [i * 2 + 2, -0.3, 0], [i * 2 + 2, H + 0.3, 0], [i * 2, H + 0.3, 0]], L(PAINT[n]), np.array(dict(warm=(1.0, 0.70, 0.38), lamp=(0.93, 0.97, 1.0)).get(n, (0, 0, 0))) * 1.0)
    return s, dict(grain=0, streak=0, glow=1.0, flat=True)
def ashlar(W, H, r):                                                              # squared stone, light: it is tinted where it is used
    s = Pile(); s.box(-1, W + 1, -0.5, H + 0.5, -0.05, -0.012, L('#8f8a7e')); n = 32; k = W / n; o = {}
    for j in range(-1, 5):
        for i in range(-1, n + 1): x = (i + (j % 2) * 0.5) * k; c = o.setdefault((i % n, j % 4), L('#d3cdc0') * (1 + r.normal(0, 0.075))); s.box(x + 0.007, x + k - 0.007, j * 0.4 + 0.007, j * 0.4 + 0.393, -0.04, 0, c); s.box(x + 0.03, x + k - 0.03, j * 0.4 + 0.03, j * 0.4 + 0.37, 0, 0.008, c * 1.03)
    return s, dict(grain=0.17, streak=0.22)
def plaster(W, H, r): s = Pile(); s.box(-1, W + 1, -0.5, H + 0.5, -0.05, 0, L('#e1dfd9')); return s, dict(grain=0.07, streak=0.17)
def tile(W, H, r):                                                                # round tiles, light as well
    s = Pile(); n = 128; k = W / n; c = 5; h = H / c; an = np.linspace(0, math.pi, 6); o = {}; s.box(-1, W + 1, -0.5, H + 0.5, -0.05, -0.02, L('#5f5b55'))
    for j in range(-1, c + 1):
        for i in range(-2, n + 2):
            x = (i + 0.5) * k; t = o.setdefault((i % n, j % c), L('#cbc6bd') * (1 + r.normal(0, 0.10))); y0, y1 = j * h, (j + 1) * h + 0.03
            for a, b in zip(an[:-1], an[1:]): f = lambda t_, y, z: [x - 0.075 * math.cos(t_), y, z + 0.075 * math.sin(t_)]; s.quad([f(a, y0, 0.030), f(b, y0, 0.030), f(b, y1, 0.0), f(a, y1, 0.0)], t); s.quad([f(a, y0, -0.02), f(b, y0, -0.02), f(b, y0, 0.030), f(a, y0, 0.030)], t * 0.8)
            s.quad([[x + 0.06, y0, 0.012], [x + k - 0.06, y0, 0.012], [x + k - 0.06, y1, -0.01], [x + 0.06, y1, -0.01]], t * 0.9)
    return s, dict(grain=0.12, streak=0.20)
def fabric(W, H, r):                                                              # stretched cloth, welded every metre and a half
    s = Pile(); n = 32; k = W / n; c = L('#e9e9e6')
    for i in range(-1, n + 1): s.box(i * k + 0.03, (i + 1) * k - 0.03, -0.5, H + 0.5, -0.02, 0, c * (1 + 0.012 * math.sin(i % n * 5.3))); s.box(i * k - 0.03, i * k + 0.03, -0.5, H + 0.5, -0.02, 0.002, c * 0.80)
    return s, dict(grain=0.02, streak=0.06)
MAKE = dict(ashlar=ashlar, plaster=plaster, tile=tile, fabric=fabric, brick=brick, slate=slate, cornice=cornice, panel=panel, step=step, deck=deckk, clad=clad, seat=seat, iron=iron, rail=rail, box=box, door=door, fins=fins, soffit=soffit, plain=plain)

def matter():
    m = bpy.data.materials.new('m'); m.use_nodes = True; nt = m.node_tree; N, K = nt.nodes, nt.links; N.clear(); out = N.new('ShaderNodeOutputMaterial'); d = N.new('ShaderNodeBsdfDiffuse'); a = N.new('ShaderNodeAttribute'); a.attribute_name = 'alb'; K.new(a.outputs[0], d.inputs[0]); e = N.new('ShaderNodeEmission'); g = N.new('ShaderNodeAttribute'); g.attribute_name = 'glow'; K.new(g.outputs[0], e.inputs[0]); s = N.new('ShaderNodeAddShader'); K.new(d.outputs[0], s.inputs[0]); K.new(e.outputs[0], s.inputs[1]); K.new(s.outputs[0], out.inputs[0]); return m, e
def cloudy(r, h, nx, ny, oct=3):                                                  # noise that joins up with itself left and right, around 0
    a = np.zeros((h, SHEET), np.float32); k = 1.0
    for _ in range(oct):
        ny1 = max(2, int(ny)); g = r.rand(ny1 + 4, nx).astype(np.float32); g = np.concatenate([g[:, -4:], g, g[:, :4]], 1); sx = SHEET / nx; sy = h / ny1; M = np.array([[1 / sx, 0, 4 - 0.5], [0, 1 / sy, 1.5]], np.float32); a += k * (cv2.warpAffine(g, M, (SHEET, h), flags=cv2.INTER_CUBIC | cv2.WARP_INVERSE_MAP, borderMode=cv2.BORDER_REPLICATE) - 0.5); k *= 0.55; nx *= 2; ny = ny1 * 2
    return a
def dirt(o, h, W, H):                                                             # what weather does to a wall: a grain, streaks where the rain runs, larger patches
    r = np.random.RandomState(9); return ((1 + 1.5 * o['grain'] * cloudy(r, h, int(W * 9), H * 9)) * (1 + 1.5 * o['streak'] * cloudy(r, h, int(W * 3.5), max(1, H * 0.4))) * (1 + 1.0 * o['streak'] * cloudy(r, h, int(W * 0.35), 2)))[..., None]
def sky(sc, on):                                                                  # an even sky, a little brighter from above
    nt = sc.world.node_tree; N, K = nt.nodes, nt.links; N.clear(); o = N.new('ShaderNodeOutputWorld'); b = N.new('ShaderNodeBackground'); g = N.new('ShaderNodeTexCoord'); s = N.new('ShaderNodeSeparateXYZ'); K.new(g.outputs['Generated'], s.inputs[0]); m = N.new('ShaderNodeMapRange'); m.inputs[1].default_value, m.inputs[2].default_value, m.inputs[3].default_value, m.inputs[4].default_value = -1, 1, 0.62 * on, 1.38 * on; K.new(s.outputs[2], m.inputs[0]); K.new(m.outputs[0], b.inputs[1]); b.inputs[0].default_value = (1, 1, 1, 1); K.new(b.outputs[0], o.inputs[0])
def shot(name, spp, lamp=False):
    top, h, W = STRIP[name]; H = HIGH[name]; r = np.random.RandomState(sum(map(ord, name))); s, o = MAKE[name](W, H, r); P, C, G, I = s.done(); sc = bl.fresh(spp); sc.cycles.use_denoising = True; sc.cycles.max_bounces = 4 if lamp else 2; sc.render.film_transparent = name in CUT; ob = bl.mesh(name, P, I.reshape(-1, 3), cols=dict(alb=C, glow=G)); mat, em = matter(); ob.data.materials.append(mat)
    pad = GUT; c = bpy.data.cameras.new('c'); cam = bpy.data.objects.new('c', c); sc.collection.objects.link(cam); sc.camera = cam; c.type = 'ORTHO'; c.sensor_fit = 'HORIZONTAL'; c.ortho_scale = W; c.clip_end = 100; cam.location = (W / 2, -20, H / 2); cam.rotation_euler = (math.pi / 2, 0, 0); sc.render.resolution_x, sc.render.resolution_y, sc.render.resolution_percentage = SHEET, h + 2 * pad, 100; sc.render.filter_size = 1.2
    sky(sc, 0.0 if lamp else 1.0); em.inputs[1].default_value = 1.0 if lamp else 0.0
    if o.get('flat'): mat.node_tree.nodes['Diffuse BSDF'].inputs[0].default_value = (0, 0, 0, 1)
    sc.render.image_settings.file_format = 'OPEN_EXR'; sc.render.image_settings.color_mode = 'RGBA'; sc.render.filepath = '/tmp/strip.exr'; bpy.ops.render.render(write_still=True); im = bpy.data.images.load('/tmp/strip.exr', check_existing=False); im.colorspace_settings.name = 'Non-Color'; a = np.empty(SHEET * (h + 2 * pad) * 4, np.float32); im.pixels.foreach_get(a); a = a.reshape(h + 2 * pad, SHEET, 4)[::-1].copy()
    return a, o
code = lambda x: np.where(x <= 0.0031308, x * 12.92, 1.055 * np.clip(x, 0.0031308, None) ** (1 / 2.4) - 0.055)
if __name__ == '__main__':
    out = sys.argv[1]; os.makedirs(out, exist_ok=True); names = sys.argv[2].split(',') if len(sys.argv) > 2 else list(STRIP); day = cv2.imread(out + '/day.png'); glow = cv2.imread(out + '/glow.png'); day = np.zeros((TALL, SHEET, 3), np.uint8) if day is None else day; glow = np.zeros_like(day) if glow is None else glow
    if len(day) < TALL: day, glow = (np.vstack([q, np.zeros((TALL - len(q), SHEET, 3), np.uint8)]) for q in (day, glow))
    for n in names:
        top, h, W = STRIP[n]; a, o = shot(n, 16); al = np.clip(a[..., 3:], 0, 1); c = a[..., :3]; c = c * dirt(o, len(c), W, HIGH[n]) if o['grain'] else c
        if n in CUT:
            hole = al[..., 0] < 0.02; sm = lambda x, k: cv2.blur(np.concatenate([x[:, -32:], x, x[:, :32]], 1), (k, k))[:, 32:-32]; near = [(sm(c, k), sm(al[..., 0], k)[..., None]) for k in (3, 9, 31)]; mean = c.sum((0, 1)) / max(al.sum(), 1); f = np.broadcast_to(mean, c.shape).copy(); [f.__setitem__(w[..., 0] > 0.03, (q / np.maximum(w, 1e-3))[w[..., 0] > 0.03]) for q, w in near[::-1]]; c = np.where(al > 0.6, c / np.maximum(al, 1e-3), f)
            if 'pane' in o: y0, y1, k, g = o['pane']; H = HIGH[n]; yy = (GUT + h - 0.5 - np.arange(len(a)) + 0) / h * H; m = (hole | (al[..., 0] < 0.5)) & ((yy > y0) & (yy < y1))[:, None]; c[m] = g; al[m] = np.maximum(al[m], k)
        if o.get('flat'):
            for i, p in enumerate(PLAIN): c[:, i * 128:(i + 1) * 128] = lin(PAINT[p])
        b = np.clip(code(np.clip(c, 0, 1)) * 255 + 0.5, 0, 255).astype(np.uint8)[..., ::-1]; day[top - GUT:top + h + GUT] = b
        if n in CUT: g = np.repeat(np.clip(al * 255 + 0.5, 0, 255).astype(np.uint8), 3, 2)
        elif o.get('glow'):
            if o.get('flat'): g = np.zeros_like(b); [g.__setitem__((slice(None), slice(i * 128, (i + 1) * 128)), np.array(code(np.array(v)) * 255, np.uint8)[::-1]) for i, v in ((PLAIN.index('warm'), (1.0, 0.70, 0.38)), (PLAIN.index('lamp'), (0.93, 0.97, 1.0)))]
            else: e, _ = shot(n, 48, True); g = np.clip(code(np.clip(e[..., :3] / (1 + 0.18 * e[..., :3]), 0, 1)) * 255 + 0.5, 0, 255).astype(np.uint8)[..., ::-1]
        else: g = np.zeros_like(b)
        glow[top - GUT:top + h + GUT] = g; m = c[al[..., 0] > 0.5].mean(0) if n in CUT else c.mean((0, 1)); print(n, 'mean colour', m.round(3), 'solid', round(float(al.mean()), 2), flush=True); cv2.imwrite(out + '/day.png', day); cv2.imwrite(out + '/glow.png', glow)
