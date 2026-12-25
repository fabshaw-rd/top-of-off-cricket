"""What stands about in the gaps between the stands: palms, a lighthouse and boats on the water, the walls of an old fort, a bell arch."""
import math, numpy as np
from geo import *; import pavilion as V; from stand import pt, tang, out, grid
paintc = lambda h: lin(h)                                                         # (over the white patch: any colour at all)
def frame(th, d, y=0.0): o = pt(th, d, y); z = -np.array([o[0], 0, o[2]]) / math.hypot(o[0], o[2]); return o, np.cross([0, 1, 0], z), z          # where, to its right, towards the middle
def onto(M, k, th, d, y):                                                         # moves all that was drawn since k from nothing to its place, looking at the middle
    o, x, z = frame(th, d, y); R = np.stack([x, [0, 1, 0], z])
    for j in range(k, len(M.P)): M.P[j] = M.P[j] @ R + o; M.N[j] = M.N[j] @ R
def palm(M, p, h, r):
    lean = r.uniform(0, TAU); q, d = np.asarray(p, float), np.array([math.cos(lean), 0, math.sin(lean)]); bend = r.uniform(0.6, 2.2); at = lambda t: q + [0, h * t, 0] + d * bend * t * t; T = [0, 0.3, 0.6, 0.85, 1.0]
    for a, b in zip(T[:-1], T[1:]): M.pipe(at(a), at(b), 0.27 - 0.11 * a, 'white', 6, paintc('#8d7a62'), r2=0.27 - 0.11 * b)
    top = at(1.0); green = ['#6f9440', '#5d8438', '#7fa04a', '#557a35']; n = 15
    for i in range(n):
        az = i / n * TAU + r.uniform(-0.15, 0.15); u = np.array([math.cos(az), 0, math.sin(az)]); s = np.array([-u[2], 0, u[0]]); el = r.uniform(0.15, 1.0); L_ = r.uniform(3.4, 4.6); c = paintc(green[i % 4]); a = top.copy(); W = [0.16, 0.62, 0.58, 0.40, 0.05]
        for k in range(4):
            e = el - 0.62 * k * (1.0 - 0.2 * el); b = a + (u * math.cos(e) + np.array([0, math.sin(e), 0])) * L_ / 4; up = np.cross(s, b - a); up = up / np.linalg.norm(up) * -1; up = up * (1 if up[1] > 0 or k == 3 else -1)
            for sg in (-1, 1): F = [a, b, b + s * sg * W[k + 1] - up * 0.16 * W[k + 1] * 2, a + s * sg * W[k] - up * 0.16 * W[k] * 2]; [M.plain([F], 'white', c, face=up * f, solid=1 if f > 0 else 0) for f in (1, -1)]
            a = b
    for i in range(5): t = i * 1.3; M.box(top + [0.28 * math.cos(t), -0.18, 0.28 * math.sin(t)], [0.13, 0, 0], [0, 0.15, 0], [0, 0, 0.13], 'white', paintc('#8a6a3a'), solid=0)
def palms(M, L):
    r = np.random.RandomState(12)
    for i, g in enumerate(L['gaps']):
        n = max(5, round(g[1] * 22))
        for k in range(n):
            th = g[0] + g[1] * 0.94 * (-1 + 2 * (k + r.uniform(0.2, 0.8)) / n); d = r.uniform(21.5, 31); x = (th - g[0]) * 86
            if L['pav'] and i == L['pav'][1]:
                if abs(x) < 29.5: d = r.uniform(37, 48)
                elif abs(x) > 33: continue
            palm(M, pt(th, d, 0), r.uniform(13.5, 19.5) + (d > 36) * 5, r)
def lighthouse(M, L):
    g = L['gaps'][0]; k = len(M.P); red = paintc('#c23a2e'); C = [0, 0, 0]
    V.lathe(M, C, [(11.0, -0.2), (9.6, 1.2), (8.4, 1.6), (7.6, 2.8), (6.0, 3.0), (0, 3.05)], 'ashlar', paintc('#8f8a80'), n=11); R = lambda y: 3.5 - 1.25 * y / 25
    for i in range(5): y0, y1 = 3 + 5 * i, 8 + 5 * i; V.lathe(M, C, [(R(y0 - 3), y0), (R(y0 - 0.5), y0 + 2.5), (R(y1 - 3), y1)], 'white', red if i % 2 == 0 else (1, 1, 1), n=18)
    [M.box([0, y, R(y - 3) - 0.02], [0.32, 0, 0], [0, 0.55, 0], [0, 0, 0.06], 'dark', solid=0) for y in (7, 12.4, 17.6, 23)]; M.box([0, 4.2, R(1)], [0.65, 0, 0], [0, 1.2, 0], [0, 0, 0.1], 'white', paintc('#2c5a6a'), solid=0)
    V.lathe(M, C, [(2.3, 28), (3.3, 28.5), (3.3, 28.8), (0, 28.82)], 'white', n=18); an = np.linspace(0, TAU, 19); [M.quads([[(3.15 * math.cos(a), 28.8, 3.15 * math.sin(a)), (3.15 * math.cos(b), 28.8, 3.15 * math.sin(b)), (3.15 * math.cos(b), 29.9, 3.15 * math.sin(b)), (3.15 * math.cos(a), 29.9, 3.15 * math.sin(a))]], [[a * 3.1, 0], [b * 3.1, 0], [b * 3.1, 1], [a * 3.1, 1]], 'iron', face=[math.cos((a + b) / 2), 0, math.sin((a + b) / 2)], solid=0) for a, b in zip(an[:-1], an[1:])]
    [M.pipe([1.75 * math.cos(a), 28.8, 1.75 * math.sin(a)], [1.75 * math.cos(a), 32.0, 1.75 * math.sin(a)], 0.06, 'white', 4, red) for a in np.linspace(0, TAU, 11)[:-1]]; M.box([0, 30.4, 0], [0.75, 0, 0], [0, 1.1, 0], [0, 0, 0.75], 'lamp', solid=0); V.lathe(M, C, [(2.15, 32.0), (2.0, 32.4), (1.2, 33.5), (0.3, 34.2), (0.12, 35.4), (0, 35.5)], 'white', red, n=14)
    V.made('plaster', '#ffffff', 'white'); V.rect(M, -14.5, -6.5, 1.4, 5.0, 3.0, *V.WALL); V.rect(M, -14.5, -6.5, 1.4, 5.0, -3.0, *V.WALL, f=-1); [V.side(M, x, -3, 3, 1.4, 5.0, V.WALL[0], f, V.WALL[1]) for x, f in ((-14.5, -1), (-6.5, 1))]; V.hip(M, -15.1, -5.9, -3.6, 3.6, 4.9, 2.6, 2.6, 'tile', lin('#d9694a'), 2); [M.box([x, 3.3, 3.02], [0.45, 0, 0], [0, 0.6, 0], [0, 0, 0.03], 'dark', solid=0) for x in (-13, -10.5, -8)]; M.box([-9, 0.6, 0], [7.5, 0, 0], [0, 0.85, 0], [0, 0, 4.6], 'grey', solid=1)
    onto(M, k, g[0] - 0.16, 38, 0)
def boats(M, L):
    r = np.random.RandomState(4)
    for g in L['gaps']:
        for i in range(7):
            k = len(M.P); h = r.uniform(13, 20); c = paintc(['#f7f5ee', '#f0e2c0', '#e8eef0', '#d9603f', '#f7f5ee'][i % 5]); hull = paintc(['#23405e', '#7a2f2a', '#f2f0ea', '#2f5a4a'][i % 4]); l = h * 0.34; w = l * 0.27
            for sg in (-1, 1): M.plain([[(-l, 1.5, w * 0.8 * sg), (l * 0.45, 1.4, w * sg), (l * 0.45, 0, w * 0.7 * sg), (-l, 0, w * 0.5 * sg)], [(l * 0.45, 1.4, w * sg), (l * 1.15, 1.8, 0), (l * 0.95, 0, 0), (l * 0.45, 0, w * 0.7 * sg)]], 'white', hull, face=[0.2, 0, sg])
            M.plain([[(-l, 1.5, -w * 0.8), (l * 0.45, 1.4, -w), (l * 0.45, 1.4, w), (-l, 1.5, w * 0.8)], [(l * 0.45, 1.4, -w), (l * 1.15, 1.8, 0), (l * 1.15, 1.8, 0.01), (l * 0.45, 1.4, w)]], 'wood', face=[0, 1, 0]); M.plain([[(-l, 0, -w * 0.5), (-l, 1.5, -w * 0.8), (-l, 1.5, w * 0.8), (-l, 0, w * 0.5)]], 'white', hull, face=[-1, 0, 0]); M.pipe([0.1 * l, 1.4, 0], [0.1 * l, h, 0], 0.12, 'white', 5, paintc('#c9b48c'), r2=0.05)
            for f in (1, -1): M.plain([[(0.07 * l, 2.6, 0), (-0.95 * l, 2.9, 0.8), (-0.42 * l, 2.6 + (h - 3) * 0.52, 0.65), (0.07 * l, h - 0.4, 0)]], 'white', c, face=[0, 0, f]); M.plain([[(0.16 * l, 2.4, 0), (1.08 * l, 2.0, 0), (0.55 * l, 2 + (h - 3) * 0.46, 0.35), (0.14 * l, h * 0.86, 0)]], 'white', c, face=[0, 0, f])
            th = g[0] + g[1] * r.uniform(-0.85, 0.85); d = r.uniform(62, 160); o, x, z = frame(th, d); a = r.uniform(-0.6, 0.6); ca, sa = math.cos(a), math.sin(a); R = np.stack([x * ca + z * sa, [0, 1, 0], z * ca - x * sa])
            for j in range(k, len(M.P)): M.P[j] = M.P[j] @ R + o; M.N[j] = M.N[j] @ R
def ramparts(M, L):
    g = L['gaps'][L['pav'][1]]; tint = lin('#e6c794'); S = 'ashlar'; k = len(M.P); hp = 27.0
    def wall(x0, x1, z, y1, deep):                                                # a wall that leans back a little, with teeth along its top
        n = max(1, round((x1 - x0) / 4)); M.wall([(x0, 0, z + 0.9), (x1, 0, z + 0.9), (x1, y1, z), (x0, y1, z)], [(x0, 0), (x1, 0), (x1, y1), (x0, y1)], S, tint, face=[0, 0, 1]); M.wall([(x0, 0, z - deep), (x1, 0, z - deep), (x1, y1, z - deep), (x0, y1, z - deep)], [(x0, 0), (x1, 0), (x1, y1), (x0, y1)], S, tint, face=[0, 0, -1]); V.flat(M, x0, x1, z - deep, z, y1, 'white', 1, tint, n); V.rect(M, x0, x1, y1 - 0.55, y1 - 0.25, z + 0.10, 'cornice', tint, n=(n, 1), v=(0, 1), solid=0); m = int((x1 - x0) / 2.1)
        for i in range(m): c = x0 + (i + 0.5) * (x1 - x0) / m; V.bx(M, c - 0.62, c + 0.62, y1, y1 + 1.25, z - 0.75, z, 'white', tuple(np.array(tint) * 0.62), skip='-y'); V.rect(M, c - 0.62, c + 0.62, y1, y1 + 1.25, z + 0.01, S, tint)
    for s in (-1, 1): wall(*sorted((s * hp, s * 41)), -1.0, 12.2, 2.2)
    wall(-27, 27, -14.5, 9.0, 2.0)
    for s in (-1, 1):                                                             # a bastion on either side
        c = [s * 33.5, 0, 0.6]; an = np.linspace(0, TAU, 25); V.lathe(M, c, [(5.3, 0), (5.02, 3.2), (4.8, 6.4), (4.65, 9.6), (4.55, 12.6)], S, tint, n=24); V.lathe(M, c, [(4.55, 12.6), (4.95, 12.85), (4.95, 13.4)], 'white', tuple(np.array(tint) * 0.66), n=24); V.lathe(M, c, [(4.95, 13.4), (4.95, 14.5)], S, tint, n=24); V.lathe(M, c, [(4.35, 14.5), (4.35, 13.0), (0, 13.0)], 'white', tuple(np.array(tint) * 0.6), n=24)
        for i in range(12): t = (i + 0.5) / 12 * TAU; u = np.array([math.cos(t), 0, math.sin(t)]); q = np.array([-u[2], 0, u[0]]); M.box(np.array(c) + u * 4.65 + [0, 15.1, 0], q * 0.68, [0, 0.65, 0], u * 0.32, 'white', tuple(np.array(tint) * 0.62), skip='-y')
        for y in (5.0, 10.2): M.box([c[0], y, c[2] + (4.78 if y > 8 else 4.95)], [0.16, 0, 0], [0, 0.8, 0], [0, 0, 0.1], 'black', solid=0); [M.box([c[0] + d * 2.4, y, c[2] + (4.78 if y > 8 else 4.95) * 0.86], [0.14, 0, 0], [0, 0.8, 0], [0, 0, 0.15], 'black', solid=0) for d in (-1, 1)]
        flagpole(M, [c[0], 13.0, c[2]], 7.5, [1, 0, 0], 8 if s < 0 else 6, 2.6, 1.6)
    onto(M, k, g[0], 21.5, 0)
def bellarch(M, L):
    g = L['gaps'][1]; k = len(M.P); V.made('plaster', '#ffffff', 'white'); top = 12.0
    for s in (-1, 1): V.rect(M, *sorted((s * 1.9, s * 4.4)), 0, top, 0, *V.WALL, n=(1, 3)); V.rect(M, *sorted((s * 1.9, s * 4.4)), 0, top, -1.6, *V.WALL, f=-1); [V.side(M, s * x, -1.6, 0, 0, top, V.WALL[0], s * f, V.WALL[1], (1, 3)) for x, f in ((1.9, -1), (4.4, 1))]; V.bx(M, *sorted((s * 1.7, s * 4.6)), top - 0.2, top + 0.15, -1.75, 0.15, *V.TRIM)
    an = np.linspace(math.pi, 0, 11); q = [(1.9 * math.cos(t), top + 0.1 + 1.55 * math.sin(t)) for t in an]
    for (xa, ya), (xb, yb) in zip(q[:-1], q[1:]): [M.wall([(xa, ya, z), (xb, yb, z), (xb, top + 1.9, z), (xa, top + 1.9, z)], [(xa, ya), (xb, yb), (xb, top + 1.9), (xa, top + 1.9)], *V.WALL, face=[0, 0, f]) for z, f in ((0, 1), (-1.6, -1))]; M.plain([[(xa, ya, 0), (xb, yb, 0), (xb, yb, -1.6), (xa, ya, -1.6)]], *V.TRIM, face=[-(xa + xb), -(ya + yb - 2 * top), 0])
    for s in (-1, 1): [V.rect(M, *sorted((s * 1.9, s * 4.4)), top + 0.1, top + 1.9, z, *V.WALL, f=f) for z, f in ((0, 1), (-1.6, -1))]; V.side(M, s * 4.4, -1.6, 0, top + 0.1, top + 1.9, V.WALL[0], s, V.WALL[1])
    V.bx(M, -4.7, 4.7, top + 1.85, top + 2.1, -1.8, 0.2, *V.TRIM); line = V.curl(4.3, 5.6, top + 2.1); V.plate(M, line, 0, 1.6, top + 2.1); [M.wall([(0, top + 2.1, -1.6), (xa, ya, -1.6), (xb, yb, -1.6)], [(0, top + 2.1), (xa, ya), (xb, yb)], *V.WALL, face=[0, 0, -1]) for (xa, ya), (xb, yb) in zip(line[:-1], line[1:])]
    y = top + 3.4; M.plain([[(-0.85, y, 0.04), (0.85, y, 0.04), (0.85, y + 1.5, 0.04), (-0.85, y + 1.5, 0.04)], [(-0.85, y + 1.5, 0.04), (0.85, y + 1.5, 0.04), (0.45, y + 2.15, 0.04), (-0.45, y + 2.15, 0.04)]], 'dark', face=[0, 0, 1], solid=0); V.lathe(M, [0, y + 0.35, 0.35], [(0.55, 0), (0.50, 0.18), (0.34, 0.75), (0.20, 1.0), (0, 1.08)], 'gold', n=12, solid=0)
    for s in (-1, 1):                                                             # low waving walls to either side
        for i in range(27): x0, x1 = 4.4 + i * 0.8, 4.4 + (i + 1) * 0.8; f = lambda x: 9.0 + 1.1 * abs(math.cos((x - 4.4) / 5.4 * math.pi)) ** 0.8 * (1 - (x - 4.4) / 40); a, b = s * x0, s * x1; [M.wall([(a, 0, z), (b, 0, z), (b, f(x1), z), (a, f(x0), z)], [(a, 0), (b, 0), (b, f(x1)), (a, f(x0))], *V.WALL, face=[0, 0, fz]) for z, fz in ((-0.4, 1), (-1.1, -1))]; M.plain([[(a, f(x0), -0.3), (b, f(x1), -0.3), (b, f(x1), -1.2), (a, f(x0), -1.2)]], *V.TRIM, face=[0, 1, 0])
        V.bx(M, *sorted((s * 25.6, s * 27.2)), 0, 11.0, -1.5, 0.0, *V.TRIM); V.lathe(M, [s * 26.4, 11.0, -0.75], [(0.9, 0), (0.9, 0.2), (0.55, 0.35), (0.62, 0.9), (0.3, 1.5), (0, 1.6)], *V.TRIM, n=10)
    onto(M, k, g[0], 23.5, 0)
def hut(M, L):                                                                    # the scorers' hut: white boards, a tiled roof, a clock and a weathercock
    g = L['gaps'][1]; k = len(M.P); V.made('soffit', '#ffffff', 'white'); y0, y1 = 4.6, 11.2; X = np.linspace(-8, 8, 6)
    for i, (a, b) in enumerate(zip(X[:-1], X[1:])):
        c = (a + b) / 2
        if i == 2: V.rect(M, a, b, y0, y1, 0, 'soffit', n=(1, 5), v=(0, 1)); continue
        V.rect(M, a, b, y0, 7.2, 0, 'soffit', n=(1, 2), v=(0, 1)); V.rect(M, a, b, 9.4, y1, 0, 'soffit', n=(1, 2), v=(0, 1)); [V.rect(M, *q, 7.2, 9.4, 0, 'soffit', n=(1, 2), v=(0, 1)) for q in ((a, c - 1.1), (c + 1.1, b))]; M.quads([[(c - 1.1, 7.2, -0.2), (c + 1.1, 7.2, -0.2), (c + 1.1, 9.4, -0.2), (c - 1.1, 9.4, -0.2)]], [[2.5 * V.CELL - 1.05, 0.255], [2.5 * V.CELL + 1.05, 0.255], [2.5 * V.CELL + 1.05, 0.662], [2.5 * V.CELL - 1.05, 0.662]], 'door', face=[0, 0, 1])
        [V.bx(M, *sorted((c + s * 1.1, c + s * 1.22)), 7.1, 9.5, -0.2, 0.06, *V.TRIM, skip='-z', solid=0) for s in (-1, 1)]; V.bx(M, c - 1.3, c + 1.3, 7.05, 7.2, -0.2, 0.16, *V.TRIM, solid=0); V.bx(M, c - 1.3, c + 1.3, 9.4, 9.55, -0.2, 0.1, *V.TRIM, solid=0); M.box([c, 9.75, 0.55], [1.2, 0, 0], [0, 0.10, -0.62], [0, 0.02, 0.003], 'white', paintc('#2f5a44'))      # (its flap propped open)
    [V.side(M, s * 8, -6, 0, y0, y1, 'soffit', s, n=(2, 5)) for s in (-1, 1)]; V.rect(M, -8, 8, y0, y1, -6, 'soffit', f=-1, n=(4, 5), v=(0, 1)); V.rect(M, -8, 8, 0, y0, 0, 'brick'); [V.side(M, s * 8, -6, 0, 0, y0, 'brick', s) for s in (-1, 1)]; V.clock(M, 9.0, 0.02, 1.2)
    V.hip(M, -8.9, 8.9, -6.9, 0.9, y1 - 0.05, 3.9, 3.6, 'tile', lin('#c4573a'), 3); V.rect(M, -8.9, 8.9, y1 - 0.25, y1 + 0.02, 0.9, 'cornice', n=(3, 1), v=(0, 1)); V.bx(M, -1.1, 1.1, 14.6, 16.6, -4.1, -1.9, 'white'); [V.rect(M, -0.75, 0.75, 15.1, 16.3, z, 'soffit', lin('#7d8a80'), f=f, v=(0, 1), solid=0) for z, f in ((-1.88, 1),)]; V.hip(M, -1.4, 1.4, -4.4, -1.6, 16.6, 1.9, 1.39, 'tile', lin('#c4573a'), 2); M.pipe([0, 18.4, -3], [0, 20.6, -3], 0.05, 'dark', 4); [M.box([0, 19.4, -3], [0.7, 0, 0], [0, 0.03, 0], [0, 0, 0.03], 'dark', solid=0)]; M.box([0.1, 20.5, -3], [0.55, 0, 0], [0, 0.22, 0], [0, 0, 0.03], 'gold', solid=0)
    onto(M, k, g[0] + 0.22, 25, 0)
def add(M, L): [globals()[n](M, L) for n in L['more']]
