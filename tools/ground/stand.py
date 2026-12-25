"""The stands: two decks of terraces with stairs, tunnels and boxes, a roof hung from lattice girders, and ends that show how it is all held up.
Where the seats are, how high they rise and where the roof begins is as src/view/stadium.js has it: the crowd sits there, and the roof's shadow falls from there."""
import math, numpy as np
from geo import *
LO = dict(d0=7.1, y0=1.95, d1=24.6, y1=12.25, rows=21); HI = dict(d0=25.6, y0=16.35, d1=42.6, y1=30.7, rows=20); LOWROWS = 11
BAY = TAU / 30; roof = lambda d: 42 - (d - 24) * 4.5 / 23                         # an aisle to each bay; the underside of the roof
CONC = STEEL = TRIM = PADT = (1, 1, 1)                                                 # what this ground is painted with (build)
def grid(t0, t1, n=6, extra=()):
    k = BAY / n; g = [t0, t1] + [i * k for i in range(int(math.ceil(t0 / k + 1e-6)), int(math.floor(t1 / k - 1e-6)) + 1)] + [e for e in extra if t0 < e < t1]; g = sorted(g); o = [g[0]]
    for x in g[1:]:
        if x - o[-1] > 0.0035 or x in extra or x == t1:
            if x - o[-1] < 0.0035 and o[-1] not in extra and len(o) > 1: o.pop()
            o.append(x)
    return np.array(o)
aisles = lambda t0, t1: [i for i in range(int(math.ceil(t0 / BAY - 1e-6)), int(math.floor(t1 / BAY + 1e-6)) + 1)]
def tang(th): t = np.array([-A * math.sin(th), 0, B * math.cos(th)]); return t / np.linalg.norm(t)
def out(th): v = np.array([math.cos(th), 0, math.sin(th)]); return v
pt = lambda th, d, y: P(np.array(th), np.array(d), np.array(y)).reshape(3)

def deck(M, T, t0, t1, rows, seat, seat2, tunnels, half):
    dd, dy = (T['d1'] - T['d0']) / T['rows'], (T['y1'] - T['y0']) / T['rows']; lev = lambda r: T['y0'] + dy * r - 0.32; ais = aisles(t0, t1); odd = [i for i in ais if tunnels and i % 2 and t0 + 0.03 < i * BAY < t1 - 0.03]; hw = 1.75 / 78
    plainth = grid(t0, t1); cut = grid(t0, t1, 6, [i * BAY + s * hw for i in odd for s in (-1, 1)])
    for r in range(rows):
        d, y = T['d0'] + dd * r, lev(r); runs = [plainth]
        if odd and 7 <= r < 13:
            m = (cut[1:] + cut[:-1]) / 2; keep = np.array([min(abs(x - i * BAY) for i in odd) > hw * 0.98 for x in m]); runs, k = [], 0
            while k < len(m):
                if keep[k]:
                    e = k
                    while e < len(m) and keep[e]: e += 1
                    runs.append(cut[k:e + 1]); k = e
                else: k += 1
        for th in runs:
            u = (th[0] % TAU) * 80
            M.band(th, d, y - dy, d, y, 'step', 0, 0.36, CONC, 'in', u); M.band(th, d, y, d + dd, y, 'step', 0.37, 1, CONC, 'up', u)
        # the seats, from one aisle to the next
        ed = sorted(set([t0, t1] + [i * BAY for i in ais])); 
        for a, b in zip(ed[:-1], ed[1:]):
            R = float(span((a + b) / 2, d)); a2, b2 = a + (0.72 / R if abs(a / BAY - round(a / BAY)) < 1e-6 else 0.1 / R), b - (0.72 / R if abs(b / BAY - round(b / BAY)) < 1e-6 else 0.1 / R)
            if odd and 7 <= r < 13:
                if round(a / BAY) in odd and abs(a / BAY - round(a / BAY)) < 1e-6: a2 = a + hw + 0.05 / R
                if round(b / BAY) in odd and abs(b / BAY - round(b / BAY)) < 1e-6: b2 = b - hw - 0.05 / R
            if b2 - a2 < 0.6 / R: continue
            blk = int(math.floor(((a + b) / 2 % TAU) / BAY)); n = max(1, round((b2 - a2) * R / 0.5236)); th = np.linspace(a2, b2, 5); L = (b2 - a2) * R
            seats(M, th, d + dd * 0.60, y + 0.05, d + dd * 0.72, y + 0.86, n, seat2 if blk % 5 == 2 else seat, r)
    # the stairs up each aisle: steps between the rows, a painted edge on each, and a rail up the middle
    for i in ais:
        th = i * BAY; w = 0.62; t = tang(th); st, no = [], []; k = 0
        if th < t0 + 0.004 or th > t1 - 0.004: continue
        for r in range(rows):
            if i in odd and 7 <= r < 13: continue
            d, y = T['d0'] + dd * r, lev(r)
            for h in range(0, half):
                yy, dn = y - dy * h / half, d - dd * h / half
                a, b = pt(th, dn, yy), pt(th, dn + dd / half, yy)
                if h: st += [[a - t * w, a + t * w, b + t * w, b - t * w], [a - t * w - [0, dy / half, 0], a + t * w - [0, dy / half, 0], a + t * w, a - t * w]]
                e = [0, 0.012, 0]; c = pt(th, dn + 0.07, yy); no.append([a - t * w + e, a + t * w + e, c + t * w + e, c - t * w + e])
        F = -out(th) + [0, 1.2, 0]; M.quads(st, [[0, 0.45], [1.25, 0.45], [1.25, 0.95], [0, 0.95]], 'step', lin('#efece2'), face=F); M.plain(no, 'yellow', face=[0, 1, 0], solid=0)
        for r0, r1 in ([(0, 7), (13, rows)] if i in odd else [(0, rows)]):
            if r1 > rows: continue
            top = [pt(th, T['d0'] + dd * (r + 0.5), lev(r) + 0.98) for r in (r0, r1 - 1)]; M.pipe(top[0], top[1], 0.03, 'steel', 4, solid=0)
            for r in range(r0, r1, 3): q = pt(th, T['d0'] + dd * (r + 0.5), lev(r)); M.pipe(q, q + [0, 0.98, 0], 0.025, 'steel', 3, solid=0)
    # the tunnels: a well in the seats with walls round it, and the way in under the row behind
    for i in odd:
        th = i * BAY; d0, d1, yf = T['d0'] + dd * 7, T['d0'] + dd * 13, lev(6) + 0.02; h = hw; W = CONC; top = lambda d: lev((d - T['d0']) / dd) + 1.0; ys, yh = yf + 2.35, lev(13) + 0.02
        for s in (-1, 1):
            q = [pt(th + s * h, d0 - 0.1, yf), pt(th + s * h, d1, yf), pt(th + s * h, d1, yh + 1.0), pt(th + s * h, d0 - 0.1, top(d0) - 0.35)]; M.wall(q, [[0, 0], [5.1, 0], [5.1, q[2][1] - yf], [0, q[3][1] - yf]], 'panel', W, face=-s * tang(th)); M.pipe(q[3] + [0, 0.05, 0], q[2] + [0, 0.05, 0], 0.045, 'steel', 4)
            M.wall([pt(th + s * h, d1, yf), pt(th + s * h, d1 + 3.6, yf), pt(th + s * h, d1 + 3.6, ys), pt(th + s * h, d1, ys)], [[0, 0], [3.6, 0], [3.6, 2.35], [0, 2.35]], 'panel', lin('#a9b2b8'), face=-s * tang(th))
        a = np.array([th - h, th, th + h]); M.band(a, d0 - 0.1, yf, d1 + 3.6, yf, 'panel', 0, 1, lin('#9a9a94'), 'up'); M.band(a, d1, ys, d1, yh + 1.0, 'clad', 0, 0.9, PADT, 'in'); M.band(a, d1, ys, d1 + 3.6, ys, 'soffit', 0, 1, W, 'down'); M.band(a, d1 + 3.6, yf, d1 + 3.6, ys, 'dark', face='in')
        M.band(np.array([th - 0.2 / 80, th + 0.2 / 80]), d1 + 0.8, ys - 0.02, d1 + 1.7, ys - 0.02, 'lamp', face='down', solid=0); M.band(np.array([th - h * 0.62, th + h * 0.62]), d1 - 0.05, ys + 0.12, d1 - 0.05, ys + 0.72, 'gold', face='in', solid=0)
        M.band(a, d1 - 0.12, yh + 0.98, d1 - 0.12, yh + 1.12, 'white', face='in'); M.band(a, d1 - 0.12, yh + 1.12, d1 + 0.15, yh + 1.12, 'white', face='up')
def seats(M, th, d0, y0, d1, y1, n, tint, r):                                    # whole seats only, however long the row is
    th = np.asarray(th); a, b = th[:-1], th[1:]; f = (th - th[0]) / (th[-1] - th[0]) * n * 0.5236 + 0.5236 * (r * 7 % 44); p = np.stack([P(a, d0, y0), P(b, d0, y0), P(b, d1, y1), P(a, d1, y1)], 1); m = (a + b) / 2
    st = np.stack([np.stack([f[:-1], 0 * a], -1), np.stack([f[1:], 0 * a], -1), np.stack([f[1:], 0 * a + 1], -1), np.stack([f[:-1], 0 * a + 1], -1)], 1); M.quads(p, st, 'seat', tint, face=np.stack([-np.cos(m), 0 * m, -np.sin(m)], -1), solid=2)

def girder(M, th):
    t = tang(th); n = 8; ds = np.linspace(24.7, 43.2, n + 1); deep = lambda d: 0.85 + 2.7 * max(0, (d - 24.7) / 18.5) ** 1.15; top = [[pt(th, d, roof(d) - 0.24) + s * t * 0.8 for d in ds] for s in (-1, 1)]; low = [pt(th, d, roof(d) - 0.24 - deep(d)) for d in ds]
    for L in top + [low]: M.pipe(L[0], L[n // 2], 0.10, 'white', 4, STEEL); M.pipe(L[n // 2], L[n], 0.10, 'white', 4, STEEL) if L is not low else [M.pipe(L[j], L[j + 1], 0.12, 'white', 4, STEEL) for j in range(n // 2, n)]
    for j in range(n + 1): M.pipe(top[0][j], top[1][j], 0.045, 'white', 3, STEEL)
    for j in range(n):
        for L in top: M.pipe(low[j], L[j + 1] if j % 2 else L[j], 0.055, 'white', 3, STEEL); M.pipe(low[j + 1], L[j + 1] if j % 2 else L[j], 0.055, 'white', 3, STEEL)
    b = pt(th, 43.3, 29.7); M.pipe(b, low[n], 0.30, 'white', 8, STEEL); M.pipe(pt(th, 43.1, 31.4), low[n - 2], 0.12, 'white', 5, STEEL)
    for s in (0, 1): M.pipe(low[n], top[s][n], 0.09, 'white', 4, STEEL)

def lamps(M, th, y=None):
    t = tang(th); o = out(th); c = pt(th, 24.15, (roof(24) if y is None else y) - 0.55); dn = -o * 0.82 - np.array([0, 0.57, 0]); up = np.cross(t, dn); up = up * np.sign(up[1])
    for s in (-1, 1): q = c + t * s * 0.55; M.box(q, t * 0.46, up * 0.26, dn * 0.16, 'black', solid=0); f = q + dn * 0.17; M.plain([[f - t * 0.40 - up * 0.21, f + t * 0.40 - up * 0.21, f + t * 0.40 + up * 0.21, f - t * 0.40 + up * 0.21]], 'lamp', face=dn, solid=0)
def rows(M, th, d, y0, y1, strip, tint, face='in', ref=15, solid=1):              # a wall round the ground, as many times up the strip as it is high
    n = max(1, round((y1 - y0) / HIGH[strip])) if y1 - y0 > HIGH[strip] * 1.3 else 1; h = (y1 - y0) / n
    for i in range(n): M.band(th, d, y0 + i * h, d, y0 + (i + 1) * h, strip, 0, min(1, h / HIGH[strip]), tint, face, solid=solid, ref=ref)

# ---- four ways to roof a stand. Each gives back how high the underside is along its front edge
def roof_flat(M, t0, t1, L):                                                      # metal behind, clear sheets in front, purlins across, and a deep edge that carries the lamps
    th = grid(t0, t1); strip, tint = L['deck'][0], lin(L['deck'][1]); r = 35
    if strip == 'soffit':
        for a, b in zip(np.arange(30.5, 46.9, 1.375)[:-1], np.arange(30.5, 46.9, 1.375)[1:]): M.band(th, a, roof(a), b, roof(b), 'soffit', 0, 1, tint, 'down', ref=r)
        M.band(th, 45.625, roof(45.625), 47, roof(47), 'soffit', 0, 1, tint, 'down', ref=r)
    else:
        for d0, d1 in zip(np.linspace(30.5, 47, 5)[:-1], np.linspace(30.5, 47, 5)[1:]): M.band(th, d0, roof(d0), d1, roof(d1), strip, 0, 1, tint, 'down', ref=r)
    for d0, d1 in ((24, 27.25), (27.25, 30.5)): M.band(th, d0, roof(d0), d1, roof(d1), 'deck', 0, 1, lin(L['clear']), 'down', solid=3, ref=r)
    M.band(th, 30.5, roof(30.5) + 0.4, 47, roof(47) + 0.4, 'clad', 0, 1, lin(L['skin']), 'up', ref=r); M.band(th, 24, roof(24) + 0.35, 30.5, roof(30.5) + 0.38, 'clad', 0, 1, lin('#eef7fb'), 'up', solid=3, ref=r)
    M.band(th, 23.92, 41.75, 23.92, 43.25, 'clad', 0.02, 0.5, TRIM); M.band(th, 23.92, 43.25, 24.5, 43.25, 'white', tint=TRIM, face='up'); M.band(th, 23.92, 41.75, 24.6, 41.8, 'white', tint=TRIM, face='down')
    if L['valance']: M.band(th, 23.90, 41.10, 23.90, 41.78, 'iron', 1, 0.42, TRIM, solid=0, ref=24)       # a fringe of ironwork under the edge
    for d in (27.2, 30.5, 34.6, 38.8, 42.9): y = roof(d) - 0.02; M.band(th, d - 0.06, y - 0.26, d - 0.06, y, 'steel', tint=STEEL, face='in'); M.band(th, d - 0.12, y - 0.26, d + 0.12, y - 0.26, 'steel', tint=STEEL, face='down')
    return lambda x: 42.0
bays = lambda t0, t1, w=BAY: np.linspace(t0, t1, max(1, round((t1 - t0) / w)) + 1)
def shell(M, U_, D_, th0, th1, y, strip, tint, face, st, solid=1, lift=0.0):         # a curved piece of roof between two bays: y(u, d), u from -1 to 1 across it
    P_ = np.array([[pt(th0 + (th1 - th0) * (u + 1) / 2, d, y(u, d) + lift) for d in D_] for u in U_]); q, s_ = [], []
    for i in range(len(U_) - 1):
        for j in range(len(D_) - 1): q.append([P_[i, j], P_[i + 1, j], P_[i + 1, j + 1], P_[i, j + 1]]); s_.append(st(U_[i], U_[i + 1], D_[j], D_[j + 1]))
    M.quads(q, s_, strip, tint, face=[0, face, 0], solid=solid)
def roof_vaults(M, t0, t1, L):                                                    # white shells side by side, lined with boards; each springs from the forks of two steel trees
    B_ = bays(t0, t1); e = 0.93; arc = lambda u: (math.sqrt(1 - (e * u) ** 2) - math.sqrt(1 - e * e)) / (1 - math.sqrt(1 - e * e)); rise = lambda d: 3.7 - 2.2 * (d - 24) / 23; y = lambda u, d: roof(d) - 0.75 + rise(d) * arc(max(-1, min(1, u))); U_ = np.sin(np.linspace(-1, 1, 13) * math.pi / 2 * 0.86) / math.sin(math.pi / 2 * 0.86); D_ = np.linspace(24, 47, 7); Dt = np.linspace(24, 47, 4)
    for a, b in zip(B_[:-1], B_[1:]):
        w = float(span((a + b) / 2, 35)) * (b - a) / 2; shell(M, U_, D_, a, b, y, L['deck'][0], lin(L['deck'][1]), -1, lambda u0, u1, d0, d1: [[d0, 0], [d0, 1], [d1, 1], [d1, 0]]); shell(M, U_, Dt, a, b, y, 'clad', lin(L['skin']), 1, lambda u0, u1, d0, d1: [[u0 * w, 0], [u1 * w, 0], [u1 * w, 1], [u0 * w, 1]], lift=0.75)
        f = lambda u, k: pt(a + (b - a) * (u + 1) / 2, 23.9, y(u, 24) + k); M.plain([[f(u0, -0.22), f(u1, -0.22), f(u1, 0.95), f(u0, 0.95)] for u0, u1 in zip(U_[:-1], U_[1:])], 'white', TRIM, face=-out((a + b) / 2)); g = lambda u, k, d: pt(a + (b - a) * (u + 1) / 2, d, y(u, 24) + k)
        M.plain([[g(u0, -0.22, 23.9), g(u1, -0.22, 23.9), g(u1, 0, 24.3), g(u0, 0, 24.3)] for u0, u1 in zip(U_[:-1], U_[1:])], 'white', TRIM, face=[0, -1, 0])
        for d in (30.0, 37.5): [M.plain([[pt(a + (b - a) * (u0 + 1) / 2, d - 0.14, y(u0, d) - 0.05), pt(a + (b - a) * (u1 + 1) / 2, d - 0.14, y(u1, d) - 0.05), pt(a + (b - a) * (u1 + 1) / 2, d + 0.14, y(u1, d) - 0.05), pt(a + (b - a) * (u0 + 1) / 2, d + 0.14, y(u0, d) - 0.05)]], 'white', STEEL, face=[0, -1, 0], solid=0) for u0, u1 in zip(U_[:-1], U_[1:])]
    for x in B_[1:-1]: tree(M, x)
    edge = lambda x: (lambda i: y(2 * (x - B_[i]) / (B_[i + 1] - B_[i]) - 1, 24))(min(max(int(np.searchsorted(B_, x)) - 1, 0), len(B_) - 2)); return edge
def tree(M, x, side=0, lo=0.75):
    c = lambda d, y_: pt(x, d, y_); k = c(40.6, 34.4); M.pipe(c(43.3, 29.7), k, 0.34, 'white', 7, STEEL, r2=0.28); M.pipe(k, c(37.8, roof(37.8) - lo - 0.05), 0.22, 'white', 6, STEEL, r2=0.14); M.pipe(k, c(31.5, roof(31.5) - lo - 0.05), 0.24, 'white', 6, STEEL, r2=0.13); M.pipe(k, c(25.6, roof(25.6) - lo - 0.05), 0.25, 'white', 6, STEEL, r2=0.12); M.pipe(c(24.0, roof(24) - lo - 0.02), c(46.8, roof(46.8) - lo - 0.02), 0.13, 'white', 5, STEEL)
    for d in (33.6, 28.6): v = (40.6 - d) / 15.0; p = c(d, 34.4 + (roof(25.6) - lo - 34.4) * v); [M.pipe(p, pt(x + s * 0.052, d - 1.4, roof(d - 1.4) - lo + 1.75), 0.07, 'white', 4, STEEL) for s in (-1, 1) if side in (0, s)]
def roof_tents(M, t0, t1, L):                                                     # stretched cloth: a peak to every bay, held up from inside by a mast that hangs in cables
    B_ = bays(t0, t1); dc, H = 34.0, 9.0; low = lambda d: roof(d) - 0.45
    def y(u, d): q = min(1, math.hypot(u, (d - dc) / (dc - 24 if d < dc else 47 - dc))); f = max(0, 1 - (d - 24) / 9) ** 2; return low(d) + H * (1 - q) ** 1.75 + 1.5 * (1 - u * u) * f
    U_ = np.array([-1, -0.78, -0.57, -0.38, -0.22, -0.09, 0, 0.09, 0.22, 0.38, 0.57, 0.78, 1]); D_ = np.array([24, 26, 28, 30, 31.7, 33.1, 34, 35.2, 37, 39.3, 41.8, 44.4, 47])
    def st(u0, u1, d0, d1):                                                       # the seams of the cloth run down from the peak
        f = lambda u, d: (u, (d - dc) / (dc - 24 if d < dc else 47 - dc)); m = f((u0 + u1) / 2, (d0 + d1) / 2); am = math.atan2(m[1], m[0]); r = []
        for u, d in ((u0, d0), (u1, d0), (u1, d1), (u0, d1)): x, z = f(u, d); a = math.atan2(z, x) if math.hypot(x, z) > 0.02 else am; a = am + ((a - am + math.pi) % TAU - math.pi); r.append([(a % TAU if False else a + math.pi) / TAU * 36, min(1, math.hypot(x, z)) * 0.98])
        return r
    for a, b in zip(B_[:-1], B_[1:]):
        shell(M, U_, D_, a, b, y, 'fabric', lin(L['deck'][1]), -1, st, solid=3); shell(M, U_, D_, a, b, y, 'fabric', lin(L['skin']), 1, st, solid=3, lift=0.05); m = (a + b) / 2; top = pt(m, dc, low(dc) + H); foot = pt(m, dc, 37.4)
        M.pipe(foot, top + [0, 0.8, 0], 0.16, 'white', 7, STEEL, r2=0.12); M.pipe(top - [0, 0.35, 0], top + [0, 0.12, 0], 0.55, 'steel', 9, STEEL, r2=0.35); M.box(foot, tang(m) * 0.28, [0, 0.12, 0], out(m) * 0.28, 'steel', STEEL)
        for x in (a, b): [M.pipe(foot, pt(x, d, low(d) - 0.12), 0.035, 'white', 3, STEEL, solid=0) for d in (28.5, 39.5)]
        f = lambda u, k, d=23.95: pt(a + (b - a) * (u + 1) / 2, d, y(u, 24) + k); M.plain([[f(u0, -0.16), f(u1, -0.16), f(u1, 0.28), f(u0, 0.28)] for u0, u1 in zip(U_[:-1], U_[1:])], 'white', TRIM, face=-out(m))
    for x in B_[1:-1] if gapped(L) else B_[:-1]: arm(M, x)
    return lambda x: (lambda i: y(2 * (x - B_[i]) / (B_[i + 1] - B_[i]) - 1, 24))(min(max(int(np.searchsorted(B_, x)) - 1, 0), len(B_) - 2))
def arm(M, x):                                                                    # a bent steel arm, from the top of the back wall out to the edge
    q = [(43.3, 29.7), (42.6, 34.2), (39.8, 37.0), (33.5, 39.35), (24.2, 41.35)]; r = [0.34, 0.33, 0.30, 0.24, 0.14]
    for (d0, y0), (d1, y1), r0, r1 in zip(q[:-1], q[1:], r[:-1], r[1:]): M.pipe(pt(x, d0, y0), pt(x, d1, y1), r0, 'white', 7, STEEL, r2=r1)
    M.pipe(pt(x, 43.0, 32.2), pt(x, 37.5, roof(37.5) - 0.6), 0.08, 'white', 4, STEEL)
gapped = lambda L: bool(L['gaps'])
def roof_masts(M, t0, t1, L):                                                     # the flat roof again, but it hangs: from a ring of masts that stand behind it
    e = roof_flat(M, t0, t1, L); g = TAU / 60
    for i in range(math.ceil((t0 + 0.012) / g - 0.5), math.floor((t1 - 0.012) / g - 0.5) + 1):
        x = (i + 0.5) * g; t = tang(x); ds = np.linspace(24.8, 43.2, 7); dp = lambda d: 0.30 + 0.75 * ((d - 24.8) / 18.4)
        for a, b in zip(ds[:-1], ds[1:]):                                          # a tapering beam to each bay
            f = lambda d, s, k: pt(x, d, roof(d) - 0.05 - k * dp(d)) + t * s * 0.17; M.plain([[f(a, s, 0), f(b, s, 0), f(b, s, 1), f(a, s, 1)] for s in (-1,)], 'white', STEEL, face=-t); M.plain([[f(a, 1, 0), f(b, 1, 0), f(b, 1, 1), f(a, 1, 1)]], 'white', STEEL, face=t); M.plain([[f(a, -1, 1), f(a, 1, 1), f(b, 1, 1), f(b, -1, 1)]], 'white', STEEL, face=[0, -1, 0])
        M.pipe(pt(x, 43.3, 29.7), pt(x, 43.3, roof(43.3) - 0.8), 0.28, 'white', 8, STEEL)
        if i % 2 == 0:
            top = pt(x, 49.5, 67.0); w = (1, 1, 1); [M.pipe(pt(x, 44.6, roof(44.6)) + t * s * 1.7, top + t * s * 0.12, 0.26, 'white', 6, w, r2=0.16) for s in (-1, 1)]; M.box(pt(x, 46.4, 48.9), t * 1.15, [0, 0.10, 0], out(x) * 0.10, 'white', w)
            for d in (26.0, 32.0, 38.0): M.pipe(top - [0, 0.6, 0], pt(x, d, roof(d) + 0.4), 0.055, 'white', 4, w, solid=0); M.box(pt(x, d, roof(d) + 0.5), t * 0.25, [0, 0.2, 0], out(x) * 0.25, 'white', w)
            [M.pipe(top - [0, 0.6, 0], pt(x + s * 0.03, 60, 0), 0.06, 'white', 4, w, solid=0) for s in (-1, 1)]; M.box(top + [0, 0.35, 0], t * 0.16, [0, 0.16, 0], out(x) * 0.16, 'warm', solid=0)
    return e
ROOFS = dict(lattice=roof_flat, vaults=roof_vaults, tents=roof_tents, masts=roof_masts)

def big(M, t0, t1, L):
    th = grid(t0, t1); seat, seat2 = lin(L['seat']), lin(L['seat2'])
    deck(M, LO, t0, t1, 21, seat, seat2, True, 2); deck(M, HI, t0, t1, 20, seat, seat2, False, 3)
    # behind the last row below: the boxes, each with its window, between white fins
    M.band(th, 24.6, 11.4, 24.6, 12.45, 'panel', 0.3, 0.55, CONC); M.band(th, 24.5, 12.42, 24.5, 12.64, 'white', tint=TRIM); M.band(th, 24.5, 12.64, 24.8, 12.64, 'white', tint=TRIM, face='up')
    k = BAY / 6; n0, n1 = math.ceil(t0 / k - 1e-6), math.floor(t1 / k + 1e-6); a = np.array([t0] + [i * k for i in range(n0, n1 + 1) if t0 + 0.004 < i * k < t1 - 0.004] + [t1]); q = np.stack([P(a[:-1], 24.8, 12.64), P(a[1:], 24.8, 12.64), P(a[1:], 24.8, 14.88), P(a[:-1], 24.8, 14.88)], 1); f = a / k * 3.2; z = 0 * f[:-1]
    M.quads(q, np.stack([np.stack([f[:-1], z], -1), np.stack([f[1:], z], -1), np.stack([f[1:], z + 0.94], -1), np.stack([f[:-1], z + 0.94], -1)], 1), 'box', face=np.stack([-np.cos(a[:-1]), 0 * a[:-1], -np.sin(a[:-1])], -1))
    for x in a[1:-1]: t = tang(x); M.box(pt(x, 24.62, 13.76), t * 0.045, [0, 1.12, 0], out(x) * 0.18, 'white', TRIM, skip='+y-y+z')
    M.band(th, 21.4, 14.84, 24.8, 14.88, 'soffit', 0, 1, lin('#cfd2d0'), 'down', ref=23)
    for x in a[1:-1]: M.box(pt(x, 23.2, 14.72), tang(x) * 0.11, [0, 0.13, 0], out(x) * 1.55, 'grey', skip='+y+z-z'); y = x + k / 2; M.plain([[pt(y - 0.0022, 22.4, 14.83), pt(y + 0.0022, 22.4, 14.83), pt(y + 0.0022, 22.8, 14.83), pt(y - 0.0022, 22.8, 14.83)]], 'warm', face=[0, -1, 0], solid=0)
    # the front of the upper deck (the lit ribbon hangs on it), with a rail along the top
    M.band(th, 21.34, 14.70, 21.34, 14.86, 'white', tint=TRIM); M.band(th, 21.34, 14.70, 21.9, 14.84, 'white', tint=TRIM, face='down'); M.band(th, 21.34, 16.05, 21.34, 16.30, 'white', tint=TRIM); M.band(th, 21.34, 16.30, 21.75, 16.30, 'white', tint=TRIM, face='up'); M.band(th, 21.75, 16.05, 21.75, 16.30, 'white', tint=TRIM, face='out'); M.band(th, 21.55, 16.30, 21.55, 17.32, L['rail'], 0, 1, TRIM if L['rail'] == 'iron' else (1, 1, 1), solid=0, ref=21.5)
    M.band(th, 21.75, 16.04, 25.6, 16.04, 'panel', 0, 0.8, CONC, 'up')
    # the wall behind the top row, with a door to each aisle, a panel for the name, and above it nothing but fins between the seats and the sky
    M.band(th, 42.6, 29.66, 43.0, 29.66, 'grey', face='up'); rows(M, th, 43.0, 29.6, 32.6, L['back'][0], lin(L['back'][1])); M.band(th, 42.92, 32.6, 42.92, 32.85, 'white', tint=TRIM); M.band(th, 42.92, 32.85, 43.3, 32.85, 'white', tint=TRIM, face='up')
    M.band(th, 43.1, 32.85, 43.1, roof(43.1) - 0.1, 'fins', 0, 1, STEEL, solid=0, ref=43)
    for i in aisles(t0 + 0.03, t1 - 0.03):
        x = i * BAY; M.band(np.array([x - 0.95 / 107, x + 0.95 / 107]), 42.95, 29.68, 42.95, 31.95, 'black'); M.band(np.array([x - 0.75 / 107, x + 0.75 / 107]), 42.93, 32.05, 42.93, 32.4, 'warm', solid=0)
        for s in (-1, 1): M.box(pt(x + s * 1.02 / 107, 42.9, 30.85), tang(x) * 0.07, [0, 1.2, 0], out(x) * 0.1, 'white', TRIM, skip='+y-y+z')
    M.band(th, 46.8, 0, 46.8, 4.8, 'panel', 0, 1, CONC, 'out', ref=46.8); M.band(th, 46.8, 4.8, 46.8, 32.85, 'clad', 0, 1, lin('#c4cbd1'), 'out', ref=46.8); M.band(th, 43.3, 32.85, 46.8, 32.85, 'grey', face='up'); M.band(th, 47, roof(47) - 0.3, 47, roof(47) + 0.5, 'white', tint=TRIM, face='out')
    edge = ROOFS[L['roof']](M, t0, t1, L); g = TAU / 60; m = L['ring']
    if L['roof'] == 'lattice': [girder(M, (i + 0.5) * g) for i in range(math.ceil((t0 + 0.012) / g - 0.5), math.floor((t1 - 0.012) / g - 0.5) + 1)]
    for i in range(math.ceil((t0 + 0.01) / g * m - 0.5), math.floor((t1 - 0.01) / g * m - 0.5) + 1): x = (i + 0.5) * g / m; lamps(M, x, edge(x))
    for i in aisles(t0 + 0.05, t1 - 0.05):                                        # flags along the edge of the roof, one side's and the other's
        if i % 2 == 0: flagpole(M, pt(i * BAY, 24.9, edge(i * BAY) + 1.2), 4.6, tang(i * BAY) + 0.25 * out(i * BAY), 6 if i % 4 == 0 else 8, 2.5, 1.5, 0.06)
    for i in aisles(t0 + 0.05, t1 - 0.05) if L['roof'] in ('lattice', 'masts') else []:     # loudspeakers, hung in a curve
        x = i * BAY; o, t = out(x), tang(x); c = pt(x, 29.6, roof(29.6) - 0.35); M.pipe(c + [0, 0.3, 0], c + [0, -0.2, 0], 0.03, 'dark', 3, solid=0)
        for j in range(6): an = 0.05 + 0.13 * j; dn = np.array([0, -math.cos(an), 0]) + -o * math.sin(an) * -1; fw = -o * math.cos(an) - np.array([0, math.sin(an), 0]); c = c + dn * 0.33; M.box(c, t * 0.42, np.cross(fw, t) * 0.15, fw * 0.30, 'black')

# where the big stand stops: the ends of the decks, the floors behind glass, the columns, and a stair tower with nothing to hide
def end(M, th, s, L):
    t = tang(th) * s; f = lambda d, y, o=0.0: pt(th, d, y) + t * o; W = CONC; dl = (LO['y1'] - LO['y0']) / (LO['d1'] - LO['d0']); dh = (HI['y1'] - HI['y0']) / (HI['d1'] - HI['d0'])
    lo = lambda d: LO['y0'] - 0.32 + (d - LO['d0']) * dl; hi = lambda d: HI['y0'] - 0.32 + (d - HI['d0']) * dh
    def slab(pts, strip, tint, o): c = [f(d, y, o) for d, y in pts]; M.wall(c, [[d, y] for d, y in pts], strip, tint, face=t)
    for (lv, a, b, dn) in ((lo, 6.5, 24.6, 1.1), (hi, 25.6, 42.6, 1.5)):          # the raking beams, with the parapet beside the steps
        ds = np.linspace(a, b, 7)
        for p, q in zip(ds[:-1], ds[1:]): slab([(p, max(0, lv(p) - dn)), (q, lv(q) - dn), (q, lv(q) + 1.0), (p, lv(p) + 1.0)], 'panel', W, 0.35); c = [f(p, lv(p) + 1.0, 0.42), f(q, lv(q) + 1.0, 0.42), f(q, lv(q) + 1.0, -0.12), f(p, lv(p) + 1.0, -0.12)]; M.plain([c], 'white', face=[0, 1, 0]); M.plain([[f(p, lv(p) - dn, 0.35), f(q, lv(q) - dn, 0.35), f(q, lv(q) - dn, -1.6), f(p, lv(p) - dn, -1.6)]], 'grey', face=[0, -1, 0])
    slab([(21.34, 14.7), (25.6, 14.7), (25.6, 17.3), (21.34, 17.3)], 'panel', W, 0.35); M.plain([[f(21.34, 14.7, 0.35), f(21.34, 17.3, 0.35), f(21.34, 17.3, -0.3), f(21.34, 14.7, -0.3)]], 'white', face=-out(th))
    lv = [0, 4.1, 8.2, 12.3, 16.3, 20.4, 24.5, 28.6, 32.7]; back = 39.6
    for j, (y0, y1) in enumerate(zip(lv[:-1], lv[1:])):
        edge = lambda y: (7.6 + max(0, (y + 1.1 - lo(7.1)) / dl)) if y < 12.0 else 24.9 if y < 16.2 else 26.0 + max(0, (y + 1.5 - hi(25.6)) / dh); a0, a1 = edge(y0), edge(y1 - 0.4 if y1 < 16 else y1)
        if a0 >= back - 0.5: continue
        a1 = min(a1, back); q = [(a0, y0), (back, y0), (back, y1), (a1, y1)]; o = -1.5
        if j == 0: slab(q, 'panel', lin('#b9bcbb'), o)
        else:                                                                     # a glazed floor, set back in the shade
            c = [f(d, y, o) for d, y in q]; M.quads([c], [[(d / 1.35, (y - y0) / (y1 - y0) * 0.94) for d, y in q]], 'box', face=t)
        if j: e = max(a0, 8); M.box((f(e, y0, 0) + f(back, y0, 0)) / 2 + t * -0.55, (f(back, y0) - f(e, y0)) / 2, [0, 0.19, 0], t * 0.98, 'white', skip='-z'); M.plain([[f(e + 0.4, y0 + 0.19, 0.38), f(back, y0 + 0.19, 0.38), f(back, y0 + 1.25, 0.38), f(e + 0.4, y0 + 1.25, 0.38)]], 'glass', face=t, solid=0); M.pipe(f(e + 0.4, y0 + 1.25, 0.38), f(back, y0 + 1.25, 0.38), 0.035, 'steel', 4)
    for d, top in ((13.2, lo(13.2) - 1.1), (19, lo(19) - 1.1), (25.2, 14.7), (32.2, hi(32.2) - 1.5), (39.2, hi(39.2) - 1.5)): c = f(d, top / 2, 0.05); M.box(c, out(th) * 0.34, [0, top / 2, 0], t * 0.34, 'cream', skip='+y-y')
    # the stair tower: a white frame, flights to and fro inside it, a warm wall behind
    d0, d1, w, H = 39.6, 46.9, 3.4, 33.6; F = lambda d, y, o: f(d, y, 0.4 + o); C = out(th)
    for d in np.linspace(d0, d1, 5): M.box(F(d, H / 2, w), C * 0.07, [0, H / 2, 0], t * 0.10, 'white', skip='+y-y')
    for o in (0, w / 2): M.box(F(d0, H / 2, o), C * 0.10, [0, H / 2, 0], t * 0.07, 'white', skip='+y-y')
    for y in np.arange(0.2, H + 0.1, 2.05): M.box((F(d0, y, w) + F(d1, y, w)) / 2, C * (d1 - d0) / 2, [0, 0.05, 0], t * 0.08, 'white', skip='+x-x'); M.box(F(d0, y, w / 2), C * 0.08, [0, 0.05, 0], t * w / 2, 'white', skip='+z-z')
    slab([(d0, 0), (d1, 0), (d1, H), (d0, H)], 'soffit', lin(L['tower']), 0.38); M.box((F(d0, H, w / 2) + F(d1, H, w / 2)) / 2, C * (d1 - d0 + 0.8) / 2, [0, 0.22, 0], t * (w / 2 + 0.3), 'white')
    n = int(H / 2.05) - 1
    for j in range(n):
        y = 0.2 + j * 2.05; a, b = (d0 + 1.3, d1 - 1.5) if j % 2 == 0 else (d1 - 1.5, d0 + 1.3); o = 0.95 if j % 2 == 0 else 2.35; p, q = F(a, y, o), F(b, y + 2.05, o); ax = (q - p) / 2; up = np.cross(ax, t); up /= np.linalg.norm(up); up *= np.sign(up[1]); M.box((p + q) / 2, ax, up * 0.11, t * 0.62, 'cream'); M.pipe(p + [0, 0.95, 0] + t * 0.6, q + [0, 0.95, 0] + t * 0.6, 0.03, 'steel', 3, solid=0)
        e = d1 - 0.8 if j % 2 == 0 else d0 + 0.65; M.box(F(e, y + 2.05, w / 2), C * 0.72, [0, 0.10, 0], t * w / 2 * 0.95, 'cream'); M.plain([[F(e - 0.11, y + 1.93, w / 2 - 0.11), F(e + 0.11, y + 1.93, w / 2 - 0.11), F(e + 0.11, y + 1.93, w / 2 + 0.11), F(e - 0.11, y + 1.93, w / 2 + 0.11)]], 'warm', face=[0, -1, 0], solid=0)
    ds = np.linspace(23.92, 47, 7)
    for p, q in zip(ds[:-1], ds[1:]): slab([(p, roof(p) - 0.35), (q, roof(q) - 0.35), (q, roof(q) + 1.0), (p, roof(p) + 1.0)], 'clad', TRIM, 0.3)
    M.plain([[f(23.92, roof(24) + 1.0, 0.3), f(47, roof(47) + 1.0, 0.3), f(47, roof(47) + 1.0, -0.3), f(23.92, roof(24) + 1.0, -0.3)]], 'white', face=[0, 1, 0]); tree(M, th - s * 0.004, -s) if L['roof'] == 'vaults' else dict(lattice=girder, tents=arm, masts=arm)[L['roof']](M, th - s * 0.004)
    for d in (31.5, 35.5, 39.5): M.pipe(f(d, hi(d) + 1.0, 0.1), f(d, roof(d) - 0.2, 0.1), 0.05, 'white', 4)
    for k in (0.4, 0.75): M.pipe(f(31.5, hi(31.5) + 1 + k * (roof(31.5) - hi(31.5) - 1), 0.1), f(43, hi(43) + 1 + k * (roof(43) - hi(43) - 1), 0.1), 0.035, 'white', 3)

def terrace(M, t0, t1, L):
    th = grid(t0, t1); deck(M, LO, t0, t1, LOWROWS, lin(L['seat']), lin(L['seat2']), False, 2); d = LO['d0'] + (LO['d1'] - LO['d0']) * LOWROWS / 21; y = LO['y0'] + (LO['y1'] - LO['y0']) * (LOWROWS - 1) / 21 - 0.32
    M.band(th, d, y, d + 3.4, y, 'panel', 0, 0.8, CONC, 'up'); M.band(th, d + 3.4, 0, d + 3.4, y, 'panel', 0, 1, CONC, 'out'); M.band(th, d + 3.3, y, d + 3.3, y + 1.1, L['rail'], 0, 1, TRIM if L['rail'] == 'iron' else (1, 1, 1), solid=0, ref=19)
def front(M, th, L):                                                                 # the padded wall between the seats and the grass, all the way round
    M.band(th, 4.75, 0.0, 6.5, 0.0, 'panel', 0, 0.36, lin('#9a9c96'), 'up'); M.band(th, 6.5, 0, 6.5, 1.5, 'clad', 0, 0.5, lin(L['pad']), ref=6.5); M.band(th, 6.42, 1.48, 6.42, 1.68, 'white', tint=TRIM); M.band(th, 6.42, 1.68, 7.1, 1.68, 'white', tint=TRIM, face='up'); M.band(th, 6.6, 1.68, 6.6, 2.55, L['rail'], 0, 1, TRIM if L['rail'] == 'iron' else (1, 1, 1), solid=0, ref=6.6)

# a dark board behind each stand's name (the letters are the game's own: they stand where src/view/stadium.js puts them)
def boards(M, L):
    ang = lambda a, b: abs((a - b + math.pi) % TAU - math.pi); shut = lambda a, m: any(ang(a, g[0]) < g[1] + m for g in L['gaps'])
    for a in (math.pi / 2, 0, -math.pi / 2, math.pi):
        for k in range(7):
            if not shut(a, 0.26): break
            a += (1 if k % 2 else -1) * 0.13 * (k + 1)
        if shut(a, 0.2): continue
        h = 15.9 / float(span(a, 42.8)); th = np.linspace(a - h, a + h, 9); y0, y1 = 32.05, 35.75; M.band(th, 42.86, y0, 42.86, y1, 'clad', 0.04, 0.98, lin(L['board'])); M.band(th, 42.86, y1, 43.1, y1, 'white', face='up'); M.band(th, 42.86, y0, 43.1, y0, 'dark', face='down')
        for y in (y0, y1 - 0.12): M.band(th, 42.84, y, 42.84, y + 0.12, 'white')
def build(L):
    global CONC, STEEL, TRIM, PADT
    CONC, STEEL, TRIM, PADT = lin(L['conc']), lin(L['steel']), lin(L['trim']), lin(L['back'][1] if L['back'][0] == 'clad' else L['pad']); M = Mesh(); gaps = sorted([((g[0] - g[1]) % TAU, (g[0] + g[1]) % TAU) for g in L['gaps']]); front(M, grid(0, TAU), L); boards(M, L)
    if not gaps: big(M, 0, TAU, L)
    for i, (a, b) in enumerate(gaps): terrace(M, a, b if b > a else b + TAU, L); nx = gaps[(i + 1) % len(gaps)][0]; e = b; big(M, e, nx if nx > e else nx + TAU, L); end(M, a, 1, L); end(M, e, -1, L)
    return M
if __name__ == '__main__':
    import sys, grounds; M = build(grounds.G[sys.argv[1] if len(sys.argv) > 1 else 'standard']).done(); print(len(M['P']), 'corners', len(M['I']) // 3, 'triangles', M['P'].min(0).round(1), M['P'].max(0).round(1))
