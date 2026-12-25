"""The pavilions. Each is built standing at nothing, looking down +z, and put in its gap afterwards. x across its front, y up from its own floor, metres.
brick: two tiers of iron balconies between a pair of towers, a gable with the clock, slates and chimneys above    terracotta: awnings, a pediment, copper domes
colonial: ochre arcades under a wide tiled roof, and a clock tower    cape: whitewash, curled gables, green shutters"""
import math, numpy as np
from geo import *
L0, L1, L2, EAVE, RIDGE = 0.0, 5.0, 9.5, 14.0, 18.9; CELL = 196 / SHEET * STRIP['door'][2]            # the floors; how wide one door is on the sheet
STONE, WHITE = lin('#ffffff'), lin('#f4f1e8')
WALL, TRIM = ['brick', (1, 1, 1)], ['cream', (1, 1, 1)]                                               # what the one being built is made of, and its edges
def made(wall, wt='#ffffff', trim='cream', tt='#ffffff'): WALL[:] = [wall, lin(wt)]; TRIM[:] = [trim, lin(tt)]
def rect(M, x0, x1, y0, y1, z, strip, tint=(1, 1, 1), f=1, n=(1, 1), solid=1, v=None):                # a wall looking down z (f: which way)
    xs, ys = np.linspace(x0, x1, n[0] + 1), np.linspace(y0, y1, n[1] + 1)
    for a, b in zip(xs[:-1], xs[1:]):
        for c, d in zip(ys[:-1], ys[1:]):
            if v is None: M.wall([(a, c, z), (b, c, z), (b, d, z), (a, d, z)], [(a, c), (b, c), (b, d), (a, d)], strip, tint, face=[0, 0, f], solid=solid)
            else: g = lambda y: v[0] + (v[1] - v[0]) * (y - y0) / (y1 - y0); M.quads([[(a, c, z), (b, c, z), (b, d, z), (a, d, z)]], [[a, g(c)], [b, g(c)], [b, g(d)], [a, g(d)]], strip, tint, face=[0, 0, f], solid=solid)
def side(M, x, z0, z1, y0, y1, strip, f, tint=(1, 1, 1), n=(1, 1)):
    zs, ys = np.linspace(z0, z1, n[0] + 1), np.linspace(y0, y1, n[1] + 1)
    for a, b in zip(zs[:-1], zs[1:]):
        for c, d in zip(ys[:-1], ys[1:]): M.wall([(x, c, a), (x, c, b), (x, d, b), (x, d, a)], [(a, c), (b, c), (b, d), (a, d)], strip, tint, face=[f, 0, 0])
def flat(M, x0, x1, z0, z1, y, col, f=1, tint=(1, 1, 1), nx=1, solid=1):
    xs = np.linspace(x0, x1, nx + 1); M.plain([[(a, y, z0), (b, y, z0), (b, y, z1), (a, y, z1)] for a, b in zip(xs[:-1], xs[1:])], col, tint, face=[0, f, 0], solid=solid)
def bx(M, x0, x1, y0, y1, z0, z1, col, tint=(1, 1, 1), skip='', solid=1): M.box([(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2], [(x1 - x0) / 2, 0, 0], [0, (y1 - y0) / 2, 0], [0, 0, (z1 - z0) / 2], col, tint, skip, solid)
def course(M, x0, x1, y, h, z, deep, nx=1):                                                           # a run of moulded stone: face, top and underside
    rect(M, x0, x1, y, y + h, z + deep, 'cornice', TRIM[1], n=(nx, 1), v=(0, 1), solid=0); flat(M, x0, x1, z, z + deep, y + h, TRIM[0], 1, TRIM[1], nx=nx, solid=0); flat(M, x0, x1, z, z + deep, y, TRIM[0], -1, TRIM[1], nx=nx, solid=0)      # (solid=0: what lies on a wall must not darken it: the light is measured a finger's breadth off the wall, and that is inside the trim)
# a stretch of wall with a round-headed opening in it, a ring of stone about it, and the door or window set back in the thickness of the wall
def arch(M, x0, x1, y0, y1, z, cx, a, spring, cell, sill=None, deep=0.30, n=10, ring=0.2):
    s = y0 if sill is None else sill; an = np.linspace(math.pi, 0, n + 1); ax, ay = cx + a * np.cos(an), spring + a * np.sin(an); w = lambda q: M.wall([(x, y, z) for x, y in q], q, WALL[0], WALL[1], face=[0, 0, 1])
    if s > y0 + 1e-6: w([(x0, y0), (x1, y0), (x1, s), (x0, s)])
    w([(x0, s), (cx - a, s), (cx - a, spring), (x0, spring)]); w([(cx + a, s), (x1, s), (x1, spring), (cx + a, spring)]); w([(x0, spring), (cx - a, spring), (cx - a, y1), (x0, y1)]); w([(cx + a, spring), (x1, spring), (x1, y1), (cx + a, y1)])
    for i in range(n): w([(ax[i], ay[i]), (ax[i + 1], ay[i + 1]), (ax[i + 1], y1), (ax[i], y1)])
    # stone: the ring, the jambs, and the thickness of the wall
    R = a + ring; bx_, by_ = cx + R * np.cos(an), spring + R * np.sin(an); zf = z + 0.06
    M.plain([[(ax[i], ay[i], zf), (ax[i + 1], ay[i + 1], zf), (bx_[i + 1], by_[i + 1], zf), (bx_[i], by_[i], zf)] for i in range(n)], *TRIM, face=[0, 0, 1]); M.plain([[(bx_[i], by_[i], z), (bx_[i + 1], by_[i + 1], z), (bx_[i + 1], by_[i + 1], zf), (bx_[i], by_[i], zf)] for i in range(n)], *TRIM, away=[cx, spring, z])
    M.plain([[(ax[i], ay[i], zf), (ax[i + 1], ay[i + 1], zf), (ax[i + 1], ay[i + 1], z - deep), (ax[i], ay[i], z - deep)] for i in range(n)], *TRIM, face=[[-(ax[i] + ax[i + 1] - 2 * cx), -(ay[i] + ay[i + 1] - 2 * spring), 0] for i in range(n)])
    for sg in (-1, 1): e = cx + sg * a; bx(M, min(e, e + sg * ring), max(e, e + sg * ring), s, spring, z, zf, *TRIM, skip='-z-y'); M.plain([[(e, s, zf), (e, spring, zf), (e, spring, z - deep), (e, s, z - deep)]], *TRIM, face=[-sg, 0, 0]); bx(M, min(e - sg * 0.04, e + sg * (ring + 0.06)), max(e - sg * 0.04, e + sg * (ring + 0.06)), spring - 0.09, spring + 0.09, z, z + 0.12, *TRIM, skip='-z')
    bx(M, cx - 0.13, cx + 0.13, spring + a - 0.03, spring + R + 0.10, z, z + 0.13, *TRIM, skip='-z')
    if sill is not None: bx(M, cx - a - 0.28, cx + a + 0.28, s - 0.16, s, z, z + 0.16, *TRIM, skip='-z')
    if cell is None: return                                                                           # (an arcade: nothing stands in it)
    # what stands in it: a door's worth of the sheet, whose own head is round (0.05 .. 0.95 of the cell)
    k = (2 * a) / (CELL * 0.955); top = spring + a - s; H = HIGH['door']; u0 = (cell + 0.5) * CELL; hv = min(1, top / (H * k)); M.quads([[(cx - a, s, z - deep), (cx + a, s, z - deep), (cx + a, spring + a, z - deep), (cx - a, spring + a, z - deep)]], [[u0 - a / k, 0.975 - 0.975 * hv], [u0 + a / k, 0.975 - 0.975 * hv], [u0 + a / k, 0.975], [u0 - a / k, 0.975]], 'door', face=[0, 0, 1])
def column(M, x, z, y0, y1, reach=(1, 1)):                                                            # cast iron, with curling brackets under the beam
    M.pipe([x, y0 + 0.45, z], [x, y1 - 0.35, z], 0.075, 'white', 6, r2=0.06); bx(M, x - 0.13, x + 0.13, y0, y0 + 0.45, z - 0.13, z + 0.13, 'white', skip='-y'); bx(M, x - 0.12, x + 0.12, y1 - 0.40, y1 - 0.28, z - 0.12, z + 0.12, 'white')
    for s, on in zip((-1, 1), reach):
        if not on: continue
        an = np.linspace(0, math.pi / 2, 5); q = [np.array([x + s * (0.06 + 0.85 * (1 - math.cos(t))), y1 - 0.95 + 0.85 * math.sin(t), z]) for t in an]
        for a, b in zip(q[:-1], q[1:]): M.pipe(a, b, 0.028, 'white', 4, solid=0)
        M.pipe([x, y1 - 0.42, z], q[2], 0.018, 'white', 3, solid=0)
def balcony(M, x0, x1, z0, z1, y, cols, top, people, rows=2, seed=1, seats='#2f5a44'):
    n = max(1, round((x1 - x0) / 1.75)); flat(M, x0, x1, z0, z1, y, 'wood', 1, lin('#b7ada0'), n); rect(M, x0, x1, y - 0.42, y, z1, 'cornice', STONE, n=(n, 1), v=(0, 1)); zs = np.linspace(z0, z1 - 0.02, 3); xs = np.linspace(x0, x1, n + 1)
    for za, zb in zip(zs[:-1], zs[1:]): M.quads([[(a, y - 0.42, za), (b, y - 0.42, za), (b, y - 0.42, zb), (a, y - 0.42, zb)] for a, b in zip(xs[:-1], xs[1:])], [[[a, 0], [b, 0], [b, 1], [a, 1]] for a, b in zip(xs[:-1], xs[1:])], 'soffit', WHITE, face=[0, -1, 0])
    rect(M, x0, x1, y, y + 1.06, z1 - 0.10, 'iron', WHITE, n=(n, 1), solid=0, v=(0, 1)); bx(M, x0, x1, y + 1.05, y + 1.13, z1 - 0.16, z1 - 0.03, 'wood', lin('#8a5a3c'), solid=0)
    for i, x in enumerate(cols): column(M, x, z1 - 0.18, y, top - 0.42 if top < EAVE - 0.5 else top - 0.12, (i > 0, i < len(cols) - 1))
    for a, b in zip(cols[:-1], cols[1:]): t = top - 0.42 if top < EAVE - 0.5 else top - 0.12; rect(M, a + 0.06, b - 0.06, t - 0.46, t, z1 - 0.18, 'iron', WHITE, solid=0, v=(1, 0.52)); bx(M, a, b, t - 0.08, t + 0.02, z1 - 0.25, z1 - 0.11, 'white', skip='+x-x'); c = (a + b) / 2; bx(M, c - 0.07, c + 0.07, t - 0.52, t - 0.34, z1 - 0.9, z1 - 0.76, 'warm', solid=0); M.pipe([c, t - 0.34, z1 - 0.83], [c, t, z1 - 0.83], 0.012, 'dark', 3, solid=0)
    r = np.random.RandomState(seed)
    for k in range(rows):
        z, h = z1 - 0.95 - k * 0.92, 0.30 * k
        if h: bx(M, x0 + 0.3, x1 - 0.3, y, y + h, z0 + 0.35, z + 0.42, 'wood', lin('#9c9184'), skip='-y')
        m = int((x1 - x0 - 0.8) / 0.56); x = x0 + 0.4
        for i in range(m):
            if abs((x - x0) % 3.5 - 1.75) < 0.42 and k == rows - 1: x += 0.56; continue                # (a way through to the door)
            if r.rand() < 0.80: people.append([x + 0.28, y + h, z + 0.05])
            x += 0.56
        f = 0.5236 / 0.56; M.quads([[(x0 + 0.4, y + h + 0.02, z - 0.18), (x0 + 0.4 + m * 0.56, y + h + 0.02, z - 0.18), (x0 + 0.4 + m * 0.56, y + h + 0.86, z - 0.26), (x0 + 0.4, y + h + 0.86, z - 0.26)]], [[0, 0], [m * 0.5236, 0], [m * 0.5236, 1], [0, 1]], 'seat', lin(seats), face=[0, 0, 1], solid=0)
def slope(M, p, st, tint=(1, 1, 1), n=1): M.wall(p, st, 'slate', tint, face=[0, 1, 0])
def quoins(M, x, z, sx, sz, y0, y1):                                                                  # long and short stones up a corner
    y, k = y0, 0
    while y < y1 - 0.2: a, b = (0.62, 0.34) if k % 2 else (0.34, 0.62); h = min(0.42, y1 - y); bx(M, min(x, x - sx * a) - (0.05 if sx < 0 else 0), max(x, x - sx * a) + (0.05 if sx > 0 else 0), y + 0.012, y + h - 0.012, min(z, z - sz * b) - (0.05 if sz < 0 else 0), max(z, z - sz * b) + (0.05 if sz > 0 else 0), *TRIM, skip='-y+y', solid=0); y += h; k += 1

def tower(M, cx, people, flag):
    a, z0, z1, top = 3.25, -9.0, 1.7, 15.4
    for y0, y1, spring, hw, cell in ((L0, L1, 3.0, 0.95, 4), (L1, L2, L1 + 2.5, 1.0, 5), (L2, top, L2 + 2.6, 1.0, 6)): arch(M, cx - a, cx + a, y0, y1, z1, cx, hw, spring, cell, sill=None if y0 == L0 else y0 + 0.75 if y0 == L1 else y0 + 0.75)
    for sx in (-1, 1): side(M, cx + sx * a, z0, z1, L0, top, 'brick', sx, n=(4, 6)); quoins(M, cx + sx * a, z1, sx, 1, L0, top - 0.6)
    rect(M, cx - a, cx + a, L0, top, z0, 'brick', f=-1, n=(3, 4))
    for y in (L1 - 0.05, L2 - 0.05): course(M, cx - a - 0.12, cx + a + 0.12, y, 0.34, z1, 0.14, 3); [M.box([cx + s * (a + 0.07), y + 0.17, (z0 + z1) / 2], [0.07, 0, 0], [0, 0.17, 0], [0, 0, (z1 - z0) / 2], 'cream', skip='', solid=0) for s in (-1, 1)]
    # the cornice, and a steep roof with a point to it
    b = a + 0.5; course(M, cx - b, cx + b, top - 0.5, 0.6, z1, 0.5, 3); [M.box([cx + s * (a + 0.25), top - 0.2, (z0 + z1) / 2], [0.25, 0, 0], [0, 0.3, 0], [0, 0, (z1 - z0) / 2 + 0.5], 'cream') for s in (-1, 1)]
    e, y, zc, ap = b + 0.1, top + 0.1, (z0 + z1) / 2, 21.6; zz0, zz1 = z0 - 0.6, z1 + 0.6; rid = 1.4; A_, B_ = [cx, ap, zc - rid], [cx, ap, zc + rid]; lf, ls = math.hypot(ap - y, zz1 - zc - rid), math.hypot(ap - y, e)
    for k in range(4):                                                                                 # (in steps, so that the light has somewhere to change)
        t0, t1 = k / 4, (k + 1) / 4; g = lambda p, q, t: np.asarray(p, float) * (1 - t) + np.asarray(q, float) * t
        for c0, c1, apx0, apx1, l, w0 in (([cx - e, y, zz1], [cx + e, y, zz1], B_, B_, lf, e), ([cx + e, y, zz0], [cx - e, y, zz0], A_, A_, lf, e)): p = [g(c0, apx0, t0), g(c1, apx1, t0), g(c1, apx1, t1), g(c0, apx0, t1)]; slope(M, p, [(-w0 * (1 - t0), l * t0), (w0 * (1 - t0), l * t0), (w0 * (1 - t1), l * t1), (-w0 * (1 - t1), l * t1)])
        for sx in (-1, 1): q0, q1 = [cx + sx * e, y, zz1], [cx + sx * e, y, zz0]; h0 = (zz1 - zz0) / 2; w = lambda t: h0 * (1 - t) + rid * t; p = [g(q0, B_, t0), g(q1, A_, t0), g(q1, A_, t1), g(q0, B_, t1)]; M.wall(p, [(-w(t0), ls * t0), (w(t0), ls * t0), (w(t1), ls * t1), (-w(t1), ls * t1)], 'slate', face=[sx, 0.6, 0])
    M.pipe([cx, ap - 0.05, zc - rid], [cx, ap - 0.05, zc + rid], 0.09, 'lead', 5); flagpole(M, [cx, ap, zc], 5.4, [1, 0, 0], flag)
    bx(M, cx - 1.5, cx + 1.5, L1 + 0.50, L1 + 0.62, z1, z1 + 0.5, 'cream', skip='-z')

def dormer(M, x, front):
    a, y0, y1 = 1.05, 15.35, 16.95; zf, slope_z = front, lambda y: 3.7 - (y - (EAVE - 0.35)) * (3.7 + 5.6) / (RIDGE - EAVE + 0.35)
    rect(M, x - a, x + a, y0, y1, zf, 'soffit', WHITE, v=(0, 1)); M.quads([[(x - 0.72, y0 + 0.18, zf + 0.03), (x + 0.72, y0 + 0.18, zf + 0.03), (x + 0.72, y1 - 0.10, zf + 0.03), (x - 0.72, y1 - 0.10, zf + 0.03)]], [[7.5 * CELL - 0.8, 0.40], [7.5 * CELL + 0.8, 0.40], [7.5 * CELL + 0.8, 0.95], [7.5 * CELL - 0.8, 0.95]], 'door', face=[0, 0, 1])
    M.plain([[(x - a - 0.15, y1, zf + 0.12), (x + a + 0.15, y1, zf + 0.12), (x, y1 + 1.0, zf + 0.12), (x, y1 + 1.0, zf + 0.12)]], 'white', face=[0, 0, 1])
    for s in (-1, 1): M.wall([(x + s * a, y0, zf), (x + s * a, y1, zf), (x + s * a, y1, slope_z(y1)), (x + s * a, y0, slope_z(y0))], [(0, 0), (0, 1.6), (4, 1.6), (4, 0)], 'soffit', WHITE, face=[s, 0, 0]); q = [(x + s * (a + 0.25), y1 - 0.08, zf + 0.25), (x, y1 + 1.05, zf + 0.25), (x, y1 + 1.05, slope_z(y1 + 1.05)), (x + s * (a + 0.25), y1 - 0.08, slope_z(y1 - 0.08))]; M.wall(q, [(0, 0), (0, 1.6), (3.5, 1.6), (3.5, 0)], 'slate', face=[s * 0.6, 1, 0])

def brick():
    made('brick')
    M, people = Mesh(), []; rng = np.random.RandomState(4); cell = lambda: int(rng.randint(0, 7))
    for s in (-1, 1):
        x0, x1 = (5.0, 22.5) if s > 0 else (-22.5, -5.0); bays = [(x0 + 3.5 * i, x0 + 3.5 * (i + 1)) for i in range(5)]; cols = [x0 + 3.5 * i for i in range(6)]
        for a, b in bays:
            for y0, y1 in ((L0, L1 - 0.42), (L1, L2 - 0.42), (L2, EAVE)): arch(M, a, b, y0, y1, 0, (a + b) / 2, 1.05, y0 + 2.42, cell())
            for y in (L1, L2): bx(M, a - 0.05, a + 0.05, y + 2.55, y + 3.0, 0.02, 0.32, 'black', solid=0); bx(M, a - 0.09, a + 0.09, y + 2.62, y + 2.92, 0.30, 0.44, 'warm', solid=0)
        balcony(M, x0, x1, 0, 3.3, L1, cols, L2, people, seed=5 + s); balcony(M, x0, x1, 0, 3.3, L2, cols, EAVE, people, seed=9 + s)
        rect(M, x0, x1, L0, EAVE, -12, 'brick', f=-1, n=(5, 4))
        for x, f in ((x0, -1), (x1, 1)): side(M, x, -12, -0.05, L0, EAVE, 'brick', f, n=(3, 3)); M.wall([(x, EAVE, -0.05), (x, EAVE, -12), (x, RIDGE - 0.15, -5.7)], [(-0.05, EAVE), (-12, EAVE), (-5.7, RIDGE - 0.15)], 'brick', face=[f, 0, 0])
        # the roof: out over the balcony in front, down to the gutter behind
        ye, zr = EAVE - 0.35, -5.6; lf, lb = math.hypot(3.7 - zr, RIDGE - ye), math.hypot(zr + 12.8, RIDGE - ye); X = np.linspace(x0 - (0.4 if s < 0 else 0), x1 + (0.4 if s > 0 else 0), 8)
        for a, b in zip(X[:-1], X[1:]):
            for k in range(5): t0, t1 = k / 5, (k + 1) / 5; g = lambda t: (ye + (RIDGE - ye) * t, 3.7 + (zr - 3.7) * t); (c, d), (e, f) = g(t0), g(t1); slope(M, [(a, c, d), (b, c, d), (b, e, f), (a, e, f)], [(a, lf * t0), (b, lf * t0), (b, lf * t1), (a, lf * t1)])
            for k in range(3): t0, t1 = k / 3, (k + 1) / 3; g = lambda t: (ye + (RIDGE - ye) * t, -12.8 + (zr + 12.8) * t); (c, d), (e, f) = g(t0), g(t1); slope(M, [(a, c, d), (b, c, d), (b, e, f), (a, e, f)], [(a, lb * t0), (b, lb * t0), (b, lb * t1), (a, lb * t1)])
            M.quads([[(a, ye - 0.05, 0), (b, ye - 0.05, 0), (b, ye - 0.05, 3.7), (a, ye - 0.05, 3.7)]], [[a, 0], [b, 0], [b, 1], [a, 1]], 'soffit', WHITE, face=[0, -1, 0])
        rect(M, x0, x1, ye - 0.25, ye + 0.08, 3.74, 'cornice', WHITE, n=(6, 1), v=(0, 1)); M.pipe([x0, ye + 0.06, 3.84], [x1, ye + 0.06, 3.84], 0.09, 'lead', 5); rect(M, x0, x1, RIDGE - 0.02, RIDGE + 0.42, zr, 'iron', lin('#4b5157'), solid=0, v=(0.3, 1), n=(4, 1)); M.pipe([x0, RIDGE, zr], [x1, RIDGE, zr], 0.11, 'lead', 5)
        for i in range(int((x1 - x0) / 0.62)): x = x0 + 0.3 + i * 0.62; bx(M, x - 0.05, x + 0.05, ye - 0.40, ye - 0.30, 3.70, 3.80, 'warm', solid=0)                    # a string of bulbs along the eaves
        for x in (x0 + 4.6, x1 - 4.6): dormer(M, x, 0.9)
        for x in (x0 + 1.3, x1 - 2.0): [rect(M, x - 0.8, x + 0.8, 15.5, 21.0, z, 'brick', f=f) for z, f in ((-6.0, 1), (-7.1, -1))]; [side(M, x + f * 0.8, -7.1, -6.0, 15.5, 21.0, 'brick', f) for f in (-1, 1)]; bx(M, x - 0.88, x + 0.88, 20.2, 20.36, -7.18, -5.92, 'cream'); bx(M, x - 0.95, x + 0.95, 21.0, 21.35, -7.25, -5.85, 'cream'); [M.pipe([x + d, 21.35, -6.55], [x + d, 22.1, -6.55], 0.16, 'red', 6, lin('#d9a48c'), r2=0.13) for d in (-0.5, 0, 0.5)]
    # the middle: three tall doors on each floor, a balcony further out than the others, and the gable with the clock
    a, zf = 5.0, 1.0; top = 15.1; cs = (-3.15, 0, 3.15)
    for y0, y1 in ((L0, L1 - 0.42), (L1, L2 - 0.42), (L2, top)):
        for i, c in enumerate(cs): arch(M, c - (1.85 if i == 0 else 1.575), c + (1.85 if i == 2 else 1.575), y0, y1, zf, c, 1.0, y0 + 2.6, 1 + i + (3 if y0 == L2 else 0))
    balcony(M, -a, a, zf, 4.3, L1, [-4.9, -1.65, 1.65, 4.9], L2, people, seed=2); balcony(M, -a, a, zf, 4.3, L2, [], EAVE, people, seed=3)
    for x in (-4.9, 4.9): bx(M, x - 0.16, x + 0.16, L2, L2 + 1.25, 3.95, 4.27, 'cream', skip='-y'); bx(M, x - 0.24, x + 0.24, L2 + 1.25, L2 + 1.38, 3.87, 4.35, 'cream'); bx(M, x - 0.16, x + 0.16, L2 + 1.38, L2 + 1.75, 3.95, 4.27, 'warm', solid=0)
    for s in (-1, 1): side(M, s * a, -9.5, zf, L0, top, 'brick', s, n=(3, 6)); quoins(M, s * a, zf, s, 1, L1, top - 0.1); side(M, s * a, zf, 4.28, L2 - 0.42, L2, 'cornice', s, STONE); M.quads([[(s * (a - 0.02), L2, zf), (s * (a - 0.02), L2, 4.2), (s * (a - 0.02), L2 + 1.06, 4.2), (s * (a - 0.02), L2 + 1.06, zf)]], [[0, 0], [3.2, 0], [3.2, 1], [0, 1]], 'iron', WHITE, face=[s, 0, 0], solid=0); M.quads([[(s * (a - 0.02), L1, zf), (s * (a - 0.02), L1, 4.2), (s * (a - 0.02), L1 + 1.06, 4.2), (s * (a - 0.02), L1 + 1.06, zf)]], [[0, 0], [3.2, 0], [3.2, 1], [0, 1]], 'iron', WHITE, face=[s, 0, 0], solid=0)
    course(M, -a - 0.2, a + 0.2, top - 0.1, 0.5, zf, 0.3, 4); g0, ap = top + 0.4, 21.3; hw = a + 0.1
    ys = np.linspace(g0, ap - 0.02, 6)
    for y0, y1 in zip(ys[:-1], ys[1:]): w = lambda y: hw * (ap - y) / (ap - g0); M.wall([(-w(y0), y0, zf), (w(y0), y0, zf), (w(y1), y1, zf), (-w(y1), y1, zf)], [(-w(y0), y0), (w(y0), y0), (w(y1), y1), (-w(y1), y1)], 'brick', face=[0, 0, 1])
    for s in (-1, 1):
        p, q = np.array([s * (hw + 0.35), g0 - 0.15, zf]), np.array([0, ap + 0.12, zf]); d = (q - p) / 2; up = np.cross(d, [0, 0, 1]) * s; up /= np.linalg.norm(up); up *= np.sign(up[1]); M.box((p + q) / 2 + [0, 0, 0.02], d, up * 0.17, [0, 0, 0.30], 'cream'); bx(M, s * hw - 0.42, s * hw + 0.42, g0 - 0.1, g0 + 0.75, zf - 0.4, zf + 0.42, 'cream'); M.pipe([s * hw, g0 + 0.75, zf], [s * hw, g0 + 1.35, zf], 0.17, 'cream', 6, r2=0.05)
        zs = np.linspace(-9.5, zf - 0.2, 4); l = math.hypot(hw, ap - g0)
        for a0, b0 in zip(zs[:-1], zs[1:]): M.wall([(s * (hw + 0.2), g0 - 0.2, a0), (s * (hw + 0.2), g0 - 0.2, b0), (0, ap, b0), (0, ap, a0)], [(a0, 0), (b0, 0), (b0, l), (a0, l)], 'slate', face=[s, 1, 0])
    M.pipe([0, ap + 0.1, zf], [0, ap + 1.0, zf], 0.16, 'cream', 6, r2=0.04); M.pipe([0, ap, -4], [0, ap + 6.2, -4], 0.06, 'white', 6, r2=0.035); bx(M, -0.09, 0.09, ap + 6.15, ap + 6.33, -4.09, -3.91, 'gold', solid=0); rect(M, -a, a, L0, g0, -9.5, 'brick', f=-1)
    # the clock: a stone ring, and its face off the end of the sheet's row of doors
    R, cy = 1.45, 17.35; an = np.linspace(0, TAU, 25); M.plain([[(R * math.cos(t), cy + R * math.sin(t), zf + 0.14), (R * math.cos(u), cy + R * math.sin(u), zf + 0.14), ((R + 0.28) * math.cos(u), cy + (R + 0.28) * math.sin(u), zf + 0.10), ((R + 0.28) * math.cos(t), cy + (R + 0.28) * math.sin(t), zf + 0.10)] for t, u in zip(an[:-1], an[1:])], 'cream', face=[0, 0, 1])
    M.plain([[((R + 0.28) * math.cos(t), cy + (R + 0.28) * math.sin(t), zf), ((R + 0.28) * math.cos(u), cy + (R + 0.28) * math.sin(u), zf), ((R + 0.28) * math.cos(u), cy + (R + 0.28) * math.sin(u), zf + 0.10), ((R + 0.28) * math.cos(t), cy + (R + 0.28) * math.sin(t), zf + 0.10)] for t, u in zip(an[:-1], an[1:])], 'cream', away=[0, cy, zf])
    cw = STRIP['door'][2] / SHEET; cx, cr = (8 * 196 + 160) * cw, 155 * cw; M.quads([[(R * math.cos(t0), cy + R * math.sin(t0), zf + 0.12), (R * math.cos(t1), cy + R * math.sin(t1), zf + 0.12), (R * math.cos(t2), cy + R * math.sin(t2), zf + 0.12), (0, cy, zf + 0.12)] for t0, t1, t2 in zip(an[:-1:2], an[1::2], an[2::2])],
        [[[cx + cr * math.cos(t0), 0.5 + 155 / 320 * math.sin(t0)], [cx + cr * math.cos(t1), 0.5 + 155 / 320 * math.sin(t1)], [cx + cr * math.cos(t2), 0.5 + 155 / 320 * math.sin(t2)], [cx, 0.5]] for t0, t1, t2 in zip(an[:-1:2], an[1::2], an[2::2])], 'door', face=[0, 0, 1])
    tower(M, -25.75, people, 6); tower(M, 25.75, people, 8)                                      # (they fly the colours of the two sides)
    bx(M, -29.5, 29.5, -4.2, 0.0, -12, 1.8, 'grey', skip='-y'); return M, np.array(people)
# ---- the other three
def seatrow(M, people, x0, x1, y, z, seed, seats='#3b3f45', fill=0.8, gaps=()):                      # a bench along a balcony, and who sits on it
    r = np.random.RandomState(seed); m = int((x1 - x0) / 0.56); f = 0.5236 / 0.56; M.quads([[(x0, y + 0.02, z - 0.18), (x0 + m * 0.56, y + 0.02, z - 0.18), (x0 + m * 0.56, y + 0.86, z - 0.26), (x0, y + 0.86, z - 0.26)]], [[0, 0], [m * 0.5236, 0], [m * 0.5236, 1], [0, 1]], 'seat', lin(seats), face=[0, 0, 1], solid=0)
    for i in range(m):
        x = x0 + (i + 0.5) * 0.56
        if r.rand() < fill and not any(abs(x - g) < 0.5 for g in gaps): people.append([x, y, z + 0.05])
# a stretch of wall with a square-headed window or door in it. shut: the colour of its shutters
def bay(M, x0, x1, y0, y1, z, cx, hw, h, cell, sill=None, deep=0.28, shut=None):
    s = y0 if sill is None else sill; t = s + h; w = lambda q: M.wall([(x, y, z) for x, y in q], q, WALL[0], WALL[1], face=[0, 0, 1])
    if s > y0 + 1e-6: w([(x0, y0), (x1, y0), (x1, s), (x0, s)])
    w([(x0, s), (cx - hw, s), (cx - hw, t), (x0, t)]); w([(cx + hw, s), (x1, s), (x1, t), (cx + hw, t)]); w([(x0, t), (x1, t), (x1, y1), (x0, y1)]); v0, v1 = (0.0 if sill is None else 0.255), 0.662; u0, k = (cell + 0.5) * CELL, CELL * 0.4775
    M.quads([[(cx - hw, s, z - deep), (cx + hw, s, z - deep), (cx + hw, t, z - deep), (cx - hw, t, z - deep)]], [[u0 - k, v0], [u0 + k, v0], [u0 + k, v1], [u0 - k, v1]], 'door', face=[0, 0, 1])
    for sg in (-1, 1): e = cx + sg * hw; M.plain([[(e, s, z), (e, t, z), (e, t, z - deep), (e, s, z - deep)]], *TRIM, face=[-sg, 0, 0]); bx(M, min(e, e + sg * 0.14), max(e, e + sg * 0.14), s, t, z, z + 0.05, *TRIM, skip='-z', solid=0)
    M.plain([[(cx - hw, t, z), (cx + hw, t, z), (cx + hw, t, z - deep), (cx - hw, t, z - deep)]], *TRIM, face=[0, -1, 0]); bx(M, cx - hw - 0.2, cx + hw + 0.2, t, t + 0.2, z, z + 0.09, *TRIM, skip='-z', solid=0)
    if sill is not None: bx(M, cx - hw - 0.2, cx + hw + 0.2, s - 0.13, s, z, z + 0.14, *TRIM, skip='-z', solid=0)
    if shut: [rect(M, min(a, b), max(a, b), s, t, z + 0.06, 'soffit', lin(shut), v=(0, 1), solid=0, n=(1, max(1, round(h / 1.25)))) for a, b in ((cx - hw - 0.12, cx - hw * 2 - 0.02), (cx + hw + 0.12, cx + hw * 2 + 0.02))]
def lathe(M, c, prof, what, tint=(1, 1, 1), n=14, solid=1):                                            # turned: [radius, height] from the bottom up
    an = np.linspace(0, TAU, n + 1); c = np.asarray(c, float); f = lambda r, y, t: c + [r * math.cos(t), y, r * math.sin(t)]
    for (r0, y0), (r1, y1) in zip(prof[:-1], prof[1:]):
        l = math.hypot(r1 - r0, y1 - y0); q = [[f(r0, y0, a), f(r0, y0, b), f(r1, y1, b), f(r1, y1, a)] for a, b in zip(an[:-1], an[1:])]; m = [(math.cos((a + b) / 2) * (y1 - y0), r0 - r1, math.sin((a + b) / 2) * (y1 - y0)) for a, b in zip(an[:-1], an[1:])]
        if what in PLAIN: M.plain(q, what, tint, face=m, solid=solid)
        else: R = max(r0, r1); v = min(1, l / HIGH[what]); M.quads(q, [[[a * R, 0], [b * R, 0], [b * R, v], [a * R, v]] for a, b in zip(an[:-1], an[1:])], what, tint, face=m, solid=solid)
def hip(M, x0, x1, z0, z1, y, h, inset, strip, tint=(1, 1, 1), n=4):                                    # a roof that slopes on all four sides, up to a ridge
    zc = (z0 + z1) / 2; C = [np.array(p, float) for p in ((x0, y, z1), (x1, y, z1), (x1, y, z0), (x0, y, z0))]; R0, R1 = np.array([x0 + inset, y + h, zc]), np.array([x1 - inset, y + h, zc]); g = lambda p, q, t: p * (1 - t) + q * t
    for a, b, ta, tb, f in ((C[0], C[1], R0, R1, [0, 1, 1]), (C[2], C[3], R1, R0, [0, 1, -1]), (C[1], C[2], R1, R1, [1, 1, 0]), (C[3], C[0], R0, R0, [-1, 1, 0])):
        d = (b - a) / np.linalg.norm(b - a); up = math.hypot(np.linalg.norm((ta - a) - d * ((ta - a) @ d)), 0); m = max(1, round(np.linalg.norm(b - a) / 8))
        for i in range(n):
            t0, t1 = i / n, (i + 1) / n
            for j in range(m): e = lambda t, k: g(g(a, ta, t), g(b, tb, t), k / m); p = [e(t0, j), e(t0, j + 1), e(t1, j + 1), e(t1, j)]; M.wall(p, [((q - a) @ d, t * up) for q, t in zip(p, (t0, t0, t1, t1))], strip, tint, face=f)
def plate(M, line, z, deep, y0, wall=None):                                                            # a gable cut out of a wall: its outline from the right foot over the top to the left foot
    wall = wall or WALL; c = (0.0, y0); p = np.array(line, float); d = np.gradient(p, axis=0); d /= np.maximum(np.linalg.norm(d, axis=1, keepdims=True), 1e-6); n = np.stack([d[:, 1], -d[:, 0]], 1); q = p - n * 0.24
    for i in range(len(p) - 1):
        (xa, ya), (xb, yb), m = p[i], p[i + 1], n[i] + n[i + 1]; M.wall([(c[0], c[1], z), (xa, ya, z), (xb, yb, z)], [c, (xa, ya), (xb, yb)], wall[0], wall[1], face=[0, 0, 1])
        M.plain([[(xa, ya, z + 0.10), (xb, yb, z + 0.10), (xb, yb, z - deep), (xa, ya, z - deep)]], *TRIM, face=[m[0], m[1], 0]); M.plain([[(xa, ya, z + 0.10), (xb, yb, z + 0.10), (q[i + 1][0], q[i + 1][1], z + 0.10), (q[i][0], q[i][1], z + 0.10)]], *TRIM, face=[0, 0, 1], solid=0); M.plain([[(q[i][0], q[i][1], z), (q[i + 1][0], q[i + 1][1], z), (q[i + 1][0], q[i + 1][1], z + 0.10), (q[i][0], q[i][1], z + 0.10)]], *TRIM, face=[-m[0], -m[1], 0], solid=0)
def clock(M, cy, z, R):                                                                                # its face is at the end of the sheet's row of doors
    an = np.linspace(0, TAU, 25); cw = STRIP['door'][2] / SHEET; cx, cr = (8 * 196 + 160) * cw, 155 * cw; o = (R + 0.2)
    M.quads([[(R * math.cos(t0), cy + R * math.sin(t0), z + 0.10), (R * math.cos(t1), cy + R * math.sin(t1), z + 0.10), (R * math.cos(t2), cy + R * math.sin(t2), z + 0.10), (0, cy, z + 0.10)] for t0, t1, t2 in zip(an[:-1:2], an[1::2], an[2::2])], [[[cx + cr * math.cos(t0), 0.5 + 155 / 320 * math.sin(t0)], [cx + cr * math.cos(t1), 0.5 + 155 / 320 * math.sin(t1)], [cx + cr * math.cos(t2), 0.5 + 155 / 320 * math.sin(t2)], [cx, 0.5]] for t0, t1, t2 in zip(an[:-1:2], an[1::2], an[2::2])], 'door', face=[0, 0, 1], solid=0)
    M.plain([[(R * math.cos(t), cy + R * math.sin(t), z + 0.12), (R * math.cos(u), cy + R * math.sin(u), z + 0.12), (o * math.cos(u), cy + o * math.sin(u), z + 0.08), (o * math.cos(t), cy + o * math.sin(t), z + 0.08)] for t, u in zip(an[:-1], an[1:])], *TRIM, face=[0, 0, 1], solid=0)
def post(M, x, z, y0, y1, r=0.24):                                                                     # a round column with a base and a head
    M.pipe([x, y0 + 0.3, z], [x, y1 - 0.35, z], r, TRIM[0], 9, TRIM[1], r2=r * 0.86); bx(M, x - r * 1.45, x + r * 1.45, y0, y0 + 0.3, z - r * 1.45, z + r * 1.45, *TRIM, skip='-y'); bx(M, x - r * 1.5, x + r * 1.5, y1 - 0.35, y1, z - r * 1.5, z + r * 1.5, *TRIM)
def shed(M, x0, x1, z0, z1): rect(M, x0, x1, -4.2, 0.02, z1, 'panel', lin('#c9c6bc'), n=(6, 1)); [side(M, x, z0, z1, -4.2, 0.02, 'panel', f, lin('#c9c6bc')) for x, f in ((x0, -1), (x1, 1))]          # what it stands on
lantern = lambda M, x, y, z: (bx(M, x - 0.05, x + 0.05, y - 0.1, y + 0.32, z, z + 0.26, 'black', solid=0), bx(M, x - 0.09, x + 0.09, y - 0.08, y + 0.2, z + 0.24, z + 0.38, 'warm', solid=0))

def terracotta():
    made('ashlar', '#d58f6e'); M, people = Mesh(), []; rng = np.random.RandomState(8); cell = lambda: int(rng.choice([0, 1, 2, 5, 6])); TOP, GREEN, COPPER = 14.2, '#2f6a4c', lin('#6fae98')
    for s in (-1, 1):
        x0, x1 = (6.5, 22.5) if s > 0 else (-22.5, -6.5); n = 5; w = (x1 - x0) / n; cols = [x0 + w * i for i in range(n + 1)]
        for i in range(n):
            a, b = cols[i], cols[i + 1]; c = (a + b) / 2; arch(M, a, b, L0, L1 - 0.42, 0, c, 0.95, L0 + 2.5, cell()); arch(M, a, b, L1, L2 - 0.42, 0, c, 1.0, L1 + 2.45, cell()); bay(M, a, b, L2, TOP, 0, c, 0.85, 2.7, cell()); [lantern(M, a, y + 2.6, 0.02) for y in (L1, L2)]
            for k in range(6): u0, u1 = a + w * k / 6, a + w * (k + 1) / 6; t = lin(GREEN if k % 2 else '#f3efe2'); M.quads([[(u0, 13.1, 0.05), (u1, 13.1, 0.05), (u1, 11.95, 3.55), (u0, 11.95, 3.55)]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], 'fabric', t, face=[0, 1, 0.3], solid=1); M.quads([[(u0, 13.08, 0.05), (u1, 13.08, 0.05), (u1, 11.93, 3.55), (u0, 11.93, 3.55)]], [[u0, 0], [u1, 0], [u1, 1], [u0, 1]], 'fabric', t, face=[0, -1, -0.3], solid=0); m = (u0 + u1) / 2; M.quads([[(u0, 11.95, 3.56), (u1, 11.95, 3.56), (m + (u1 - u0) * 0.28, 11.60, 3.57), (m - (u1 - u0) * 0.28, 11.60, 3.57)]], [[u0, 0.6], [u1, 0.6], [u1, 0.4], [u0, 0.4]], 'fabric', t, face=[0, 0, 1], solid=0)      # striped awnings over the upper balcony
        balcony(M, x0, x1, 0, 3.3, L1, cols, L2, people, seed=25 + s, seats='#7c2b2e'); balcony(M, x0, x1, 0, 3.3, L2, [], TOP, people, seed=29 + s, seats='#7c2b2e'); [M.pipe([x, L2 + 1.1, 3.2], [x, 11.9, 3.45], 0.035, 'white', 4, solid=0) for x in cols]
        rect(M, x0, x1, L0, TOP, -12, WALL[0], WALL[1], f=-1, n=(5, 4)); [side(M, x, -12, -0.05, L0, TOP + 0.4, WALL[0], f, WALL[1], (3, 3)) for x, f in ((x0, -1), (x1, 1))]
        course(M, x0, x1, TOP, 0.55, 0, 0.45, 5); rect(M, x0, x1, TOP + 0.55, TOP + 1.6, 0.25, 'iron', lin('#e6dcc4'), n=(5, 1), solid=0, v=(0, 1)); [bx(M, x - 0.24, x + 0.24, TOP + 0.5, TOP + 1.75, 0.02, 0.5, *TRIM) for x in cols]; [lathe(M, [x, TOP + 1.75, 0.26], [(0.10, 0), (0.24, 0.22), (0.20, 0.42), (0.05, 0.62), (0, 0.66)], *TRIM, n=8, solid=0) for x in cols]
        hip(M, x0 - 0.2, x1 + 0.2, -11.8, -0.6, TOP + 0.3, 3.4, 4.5, 'slate')
        for x in (x0 + 4.2, x1 - 4.2): [rect(M, x - 0.8, x + 0.8, 15.5, 20.2, z, *WALL, f=f) for z, f in ((-5.4, 1), (-6.5, -1))]; [side(M, x + f * 0.8, -6.5, -5.4, 15.5, 20.2, WALL[0], f, WALL[1]) for f in (-1, 1)]; bx(M, x - 0.95, x + 0.95, 20.2, 20.55, -6.65, -5.25, *TRIM); [M.pipe([x + d, 20.55, -5.95], [x + d, 21.2, -5.95], 0.15, 'red', 6, lin('#d9a48c'), r2=0.12) for d in (-0.45, 0.45)]
    # the middle: tall columns before three arches on each floor, and a pediment with the clock
    a, zf = 6.5, 1.4; cs = (-3.9, 0, 3.9)
    for y0, y1 in ((L0, L1 - 0.42), (L1, L2 - 0.2), (L2 - 0.2, TOP)):
        for i, c in enumerate(cs): arch(M, c - (2.6 if i == 0 else 1.95), c + (2.6 if i == 2 else 1.95), y0, y1, zf, c, 1.15, y0 + 2.5, [1, 5, 2][i])
    balcony(M, -a, a, zf, 4.6, L1, [], L2, people, seed=22, seats='#7c2b2e')
    for x in (-5.9, -1.95, 1.95, 5.9): post(M, x, 4.2, L1, TOP + 0.1, 0.40)
    for s in (-1, 1): side(M, s * a, -9.5, zf, L0, TOP, WALL[0], s, WALL[1], (3, 5))
    flat(M, -a - 0.2, a + 0.2, zf, 4.75, TOP + 0.1, TRIM[0], -1, TRIM[1], nx=4); rect(M, -a - 0.3, a + 0.3, TOP + 0.1, TOP + 0.85, 4.8, 'cornice', TRIM[1], n=(4, 1), v=(0, 1)); [side(M, s * (a + 0.3), -9.5, 4.8, TOP + 0.1, TOP + 0.85, 'cornice', s, TRIM[1], (3, 1)) for s in (-1, 1)]; flat(M, -a - 0.7, a + 0.7, 4.3, 5.2, TOP + 0.85, TRIM[0], 1, TRIM[1]); g0, ap = TOP + 0.95, TOP + 4.6
    M.wall([(-a - 0.2, g0, 4.7), (a + 0.2, g0, 4.7), (0, ap, 4.7)], [(-a - 0.2, g0), (a + 0.2, g0), (0, ap)], WALL[0], WALL[1], face=[0, 0, 1]); clock(M, g0 + 1.35, 4.72, 1.05); bx(M, -a - 0.75, a + 0.75, TOP + 0.78, TOP + 1.0, 4.6, 5.3, *TRIM)
    for s in (-1, 1): p, q = np.array([s * (a + 0.7), g0 - 0.02, 4.95]), np.array([0, ap + 0.18, 4.95]); d = (q - p) / 2; up = np.cross(d, [0, 0, 1]) * s; up /= np.linalg.norm(up); up *= np.sign(up[1]); M.box((p + q) / 2, d, up * 0.17, [0, 0, 0.34], *TRIM); l = math.hypot(a, ap - g0); [M.wall([(s * (a + 0.6), g0, z0), (s * (a + 0.6), g0, z1), (0, ap + 0.1, z1), (0, ap + 0.1, z0)], [(z0, 0), (z1, 0), (z1, l), (z0, l)], 'slate', face=[s, 1, 0]) for z0, z1 in ((-9.5, -4.5), (-4.5, 0.2), (0.2, 4.7))]
    rect(M, -a, a, L0, ap - 1, -9.5, *WALL, f=-1); flagpole(M, [0, ap, 4.0], 5.5, [1, 0, 0], 6)
    # the towers, each under a dome of green copper
    for cx, code in ((-25.75, 8), (25.75, 6)):
        r, z0, z1, top = 3.25, -9.0, 1.9, 15.2
        for y0, y1, sp, hw, cl in ((L0, L1, 3.0, 0.95, 4), (L1, L2, L1 + 2.5, 1.0, 2), (L2, top, L2 + 2.7, 1.05, 6)): arch(M, cx - r, cx + r, y0, y1, z1, cx, hw, sp, cl, sill=None if y0 == L0 else y0 + 0.75)
        for sx in (-1, 1): side(M, cx + sx * r, z0, z1, L0, top, WALL[0], sx, WALL[1], (4, 6)); quoins(M, cx + sx * r, z1, sx, 1, L0, top - 0.6)
        rect(M, cx - r, cx + r, L0, top, z0, *WALL, f=-1, n=(3, 4)); [course(M, cx - r - 0.12, cx + r + 0.12, y, 0.34, z1, 0.14, 3) for y in (L1 - 0.05, L2 - 0.05)]; b = r + 0.45; course(M, cx - b, cx + b, top - 0.45, 0.6, z1, 0.45, 3); [side(M, cx + sx * b, z0, z1 + 0.45, top - 0.45, top + 0.15, 'cornice', sx, TRIM[1], (3, 1)) for sx in (-1, 1)]; zc = z1 - 3.4; flat(M, cx - b, cx + b, z0, z1 + 0.45, top + 0.15, 'lead', 1)
        for sx in (-1, 1):
            for sz in (-1, 1): lathe(M, [cx + sx * 2.85, top + 0.15, zc + sz * 2.85], [(0.34, 0), (0.34, 1.2), (0.46, 1.25), (0.42, 1.45), (0.16, 1.9), (0.05, 2.5), (0, 2.55)], *TRIM, n=8)
        lathe(M, [cx, top + 0.15, zc], [(3.0, 0), (3.0, 1.5), (3.18, 1.55), (3.18, 1.8)], WALL[0], WALL[1], n=20); lathe(M, [cx, top + 1.95, zc], [(3.12, 0), (3.22, 0.7), (3.08, 1.5), (2.62, 2.5), (1.92, 3.4), (1.22, 4.1), (0.82, 4.6), (0.72, 5.0)], 'deck', COPPER, n=20)
        for k in range(6): t = (k + 0.5) / 6 * TAU; M.pipe([cx + 0.62 * math.cos(t), top + 6.95, zc + 0.62 * math.sin(t)], [cx + 0.62 * math.cos(t), top + 8.3, zc + 0.62 * math.sin(t)], 0.07, *TRIM[:1], 4, TRIM[1])
        bx(M, cx - 0.2, cx + 0.2, top + 7.0, top + 7.9, zc - 0.2, zc + 0.2, 'warm', solid=0); lathe(M, [cx, top + 8.3, zc], [(0.85, 0), (0.80, 0.25), (0.45, 0.8), (0.12, 1.3), (0.05, 1.6)], 'deck', COPPER, n=10); flagpole(M, [cx, top + 9.7, zc], 4.6, [1, 0, 0], code)
    shed(M, -29.5, 29.5, -12, 2.4); return M, np.array(people)

def colonial():
    made('plaster', '#efbf67', 'white', '#fbf4e2'); M, people = Mesh(), []; rng = np.random.RandomState(6); cell = lambda: int(rng.choice([0, 2, 5, 6])); F1, F2, EV, TILE, SH = 4.6, 9.3, 13.2, lin('#d9764c'), '#3f7566'
    for s in (-1, 1):
        x0, x1 = (3.4, 25.0) if s > 0 else (-25.0, -3.4); n = 6; w = (x1 - x0) / n; cols = [x0 + w * i for i in range(n + 1)]
        for i in range(n):
            a, b = cols[i], cols[i + 1]; c = (a + b) / 2; bay(M, a, b, 0, F1, 0, c, 0.8, 2.6, cell()); bay(M, a, b, F1, F2, 0, c, 0.85, 2.9, cell(), shut=SH); bay(M, a, b, F2, EV, 0, c, 0.8, 2.45, cell(), shut=SH)
            for y0, y1, r, sp in ((0, F1 - 0.05, 1.18, 2.5), (F1 + 0.35, F2 - 0.05, 1.22, F1 + 2.75)): arch(M, a, b, y0, y1, 3.4, c, r, sp, None, deep=0.45, ring=0.14)
            lantern(M, a, F1 + 2.4, 0.02); lantern(M, a, F2 + 2.1, 0.02); bx(M, c - 0.08, c + 0.08, F2 - 0.75, F2 - 0.55, 1.6, 1.76, 'warm', solid=0)
        for y in (F1, F2): flat(M, x0, x1, 0, 3.4, y, 'wood', 1, lin('#a88f78'), 6); [M.quads([[(a, y - 0.05, 0), (b, y - 0.05, 0), (b, y - 0.05, 3.4), (a, y - 0.05, 3.4)]], [[a, 0], [b, 0], [b, 1], [a, 1]], 'soffit', WHITE, face=[0, -1, 0]) for a, b in zip(cols[:-1], cols[1:])]; course(M, x0, x1, y - 0.05, 0.42, 3.4, 0.16, 6)
        rect(M, x0, x1, F1 + 0.37, F1 + 1.4, 3.30, 'iron', WHITE, n=(6, 1), solid=0, v=(0, 1)); rect(M, x0, x1, F2 + 0.37, F2 + 1.4, 3.42, 'iron', WHITE, n=(6, 1), solid=0, v=(0, 1)); bx(M, x0, x1, F2 + 1.38, F2 + 1.46, 3.36, 3.5, 'wood', lin('#7a5236'), solid=0); [post(M, x, 3.42, F2 + 0.3, EV - 0.1, 0.15) for x in cols]
        seatrow(M, people, x0 + 0.3, x1 - 0.3, F1, 2.2, 41 + s, '#8f4a24'); seatrow(M, people, x0 + 0.3, x1 - 0.3, F2, 2.5, 43 + s, '#8f4a24'); seatrow(M, people, x0 + 0.3, x1 - 0.3, F2 + 0.3, 1.6, 45 + s, '#8f4a24')
        rect(M, x0, x1, 0, EV, -11, *WALL, f=-1, n=(5, 4)); side(M, s * 25.0, -11, 0, 0, EV, WALL[0], s, WALL[1], (4, 4)); side(M, s * 25.0, 0, 3.4, 0, F2 - 0.05, WALL[0], s, WALL[1], (2, 3)); side(M, s * 24.97, 0, 3.4, 0, F2 - 0.05, WALL[0], -s, WALL[1], (2, 3)); [side(M, s * 25.0, 0, 3.4, y - 0.05, y + 0.37, 'cornice', s, TRIM[1]) for y in (F1, F2)]
    # wide eaves, a roof of round tiles in two steps with a row of small windows between them
    e = EV - 0.05; [M.quads([[(a, e - 0.02, -12.4), (b, e - 0.02, -12.4), (b, e - 0.02, 4.9), (a, e - 0.02, 4.9)]], [[a, 0], [b, 0], [b, 1], [a, 1]], 'soffit', WHITE, face=[0, -1, 0]) for a, b in zip(np.linspace(-26.6, 26.6, 13)[:-1], np.linspace(-26.6, 26.6, 13)[1:])]; rect(M, -26.6, 26.6, e - 0.05, e + 0.2, 4.92, 'cornice', TRIM[1], n=(8, 1), v=(0, 1)); [side(M, s * 26.6, -12.4, 4.92, e - 0.05, e + 0.2, 'cornice', s, TRIM[1], (3, 1)) for s in (-1, 1)]; hip(M, -26.7, 26.7, -12.5, 5.0, e + 0.15, 5.4, 9.0, 'tile', TILE, 5); lo, up = e + 2.95, 1.45
    rect(M, -19.0, 19.0, lo, lo + up, 0.9, *WALL, n=(10, 1)); rect(M, -19.0, 19.0, lo, lo + up, -8.4, *WALL, f=-1, n=(5, 1)); [side(M, s * 19.0, -8.4, 0.9, lo, lo + up, WALL[0], s, WALL[1], (2, 1)) for s in (-1, 1)]; [rect(M, x - 0.75, x + 0.75, lo + 0.45, lo + up - 0.25, 0.93, 'soffit', lin(SH), v=(0.1, 0.8), solid=0) for x in np.arange(-17.5, 18, 2.5) if abs(x) > 4]; hip(M, -20.0, 20.0, -9.4, 1.9, lo + up, 3.6, 5.6, 'tile', TILE, 4); rect(M, -20.0, 20.0, lo + up - 0.14, lo + up + 0.04, 1.92, 'cornice', TRIM[1], n=(6, 1), v=(0, 1))
    # the clock tower, standing forward of it all
    r, zf, zb, T1, T2 = 3.3, 5.6, -1.0, 19.4, 23.0
    for y0, y1, sp, hw in ((0, F1, 2.6, 1.1), (F1, F2, F1 + 2.7, 1.15), (F2, F2 + 4.9, F2 + 2.6, 1.1)): arch(M, -r, r, y0, y1, zf, 0, hw, sp, 4 if y0 == 0 else 5, sill=None if y0 == 0 else y0 + 0.6)
    rect(M, -r, r, F2 + 4.9, T1, zf, *WALL, n=(2, 2)); clock(M, 16.9, zf, 1.35)
    for s in (-1, 1): side(M, s * r, zb, zf, 0, T1, WALL[0], s, WALL[1], (3, 7)); quoins(M, s * r, zf, s, 1, 0, T1 - 0.2)
    rect(M, -r, r, EV, T1, zb, *WALL, f=-1, n=(2, 2)); [course(M, -r - 0.15, r + 0.15, y, 0.36, zf, 0.18, 2) for y in (F1 - 0.05, F2 - 0.05, F2 + 4.85)]; b = r + 0.4; zc = (zf + zb) / 2; course(M, -b, b, T1 - 0.1, 0.5, zf, 0.4, 2); [side(M, s * b, zb - 0.4, zf + 0.4, T1 - 0.1, T1 + 0.4, 'cornice', s, TRIM[1], (2, 1)) for s in (-1, 1)]; flat(M, -b, b, zb - 0.4, zf + 0.4, T1 + 0.4, 'grey', 1)
    for sx in (-1, 1):                                                                                 # the belfry: four corners, an arch on each side, a bell
        for sz in (-1, 1): bx(M, sx * 2.35 - 0.48, sx * 2.35 + 0.48, T1 + 0.4, T2, zc + sz * 2.35 - 0.48, zc + sz * 2.35 + 0.48, 'white', lin('#efbf67')); bx(M, sx * 2.35 - 0.6, sx * 2.35 + 0.6, T2 - 1.1, T2 - 0.95, zc + sz * 2.35 - 0.6, zc + sz * 2.35 + 0.6, *TRIM)
    an = np.linspace(math.pi, 0, 9)
    for f in range(4):
        c, sn = math.cos(f * math.pi / 2), math.sin(f * math.pi / 2); q = lambda x, y, z: (x * c + z * sn, y, zc - x * sn + z * c); [M.quads([[q(1.85 * math.cos(t), T2 - 0.95 + 1.35 * math.sin(t), 2.85), q(1.85 * math.cos(u), T2 - 0.95 + 1.35 * math.sin(u), 2.85), q(1.85 * math.cos(u), T2 + 0.9, 2.85), q(1.85 * math.cos(t), T2 + 0.9, 2.85)]], [[0, 0.2], [0.5, 0.2], [0.5, 0.6], [0, 0.6]], WALL[0], WALL[1], face=[sn, 0, c]) for t, u in zip(an[:-1], an[1:])]; [M.quads([[q(x0, T2 - 0.95, 2.85), q(x1, T2 - 0.95, 2.85), q(x1, T2 + 0.9, 2.85), q(x0, T2 + 0.9, 2.85)]], [[0, 0.2], [0.9, 0.2], [0.9, 0.6], [0, 0.6]], WALL[0], WALL[1], face=[sn, 0, c]) for x0, x1 in ((-2.85, -1.85), (1.85, 2.85))]
    lathe(M, [0, T1 + 1.5, zc], [(0.62, 0), (0.56, 0.2), (0.40, 0.75), (0.26, 1.05), (0, 1.12)], 'gold', lin('#b9893f'), n=10, solid=0); bx(M, -2.4, 2.4, T1 + 2.6, T1 + 2.8, zc - 0.1, zc + 0.1, 'wood', lin('#6b4a33')); bx(M, -0.3, 0.3, T2 + 0.55, T2 + 0.7, zc - 0.3, zc + 0.3, 'warm', solid=0); [M.box([s * 1.55, T2 + 1.1, zc] if k == 0 else [0, T2 + 1.1, zc + s * 1.55], [1.75, 0, 0] if k == 0 else [3.3, 0, 0], [0, 0.22, 0], [0, 0, 3.3] if k == 0 else [0, 0, 1.75], *TRIM) for k in (0,) for s in (-1, 1)]; hip(M, -3.5, 3.5, zc - 3.5, zc + 3.5, T2 + 1.3, 3.4, 3.49, 'tile', TILE, 4); flagpole(M, [0, T2 + 4.6, zc], 5.0, [1, 0, 0], 6)
    shed(M, -25.2, 25.2, -11, 3.6); return M, np.array(people)

def curl(w, h, foot):                                                                                  # the outline of a Cape gable, right foot over the top to the left foot: w half its width, h its height, above foot
    pt_ = []; arc_ = lambda cx, cy, rx, ry, a0, a1, n=7: [(cx + rx * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + ry * math.sin(math.radians(a0 + (a1 - a0) * i / n))) for i in range(n + 1)]
    pt_ += [(w, 0)]; pt_ += arc_(w - 0.16 * w, 0.10 * h, 0.16 * w, 0.17 * h, 0, 95); pt_ += arc_(w * 0.80, 0.54 * h, 0.22 * w, 0.26 * h, 270, 180); pt_ += arc_(w * 0.44, 0.56 * h, 0.17 * w, 0.14 * h, 15, 80); pt_ += [(0.42 * w, 0.74 * h)]; pt_ += arc_(0, 0.74 * h, 0.40 * w, 0.26 * h, 8, 90, 8)
    right = [(x, foot + y) for x, y in pt_]; return right + [(-x, y) for x, y in right[::-1][1:]]
def cape():
    made('plaster', '#ffffff', 'white'); M, people = Mesh(), []; rng = np.random.RandomState(3); cell = lambda: int(rng.choice([0, 1, 2, 5, 6])); F1, EV, RG, SH, GREEN = 4.8, 9.6, 15.6, '#2f6a50', lin('#6b9583'); zr = -5.4; n = 14; X = np.linspace(-27, 27, n + 1); cols = list(X)
    for i, (a, b) in enumerate(zip(X[:-1], X[1:])):
        c = (a + b) / 2; bay(M, a, b, 0, F1, 0, c, 0.8, 2.6, cell())
        if i in (6, 7): continue
        bay(M, a, b, F1, EV, 0, c, 0.82, 2.75, cell(), shut=SH); lantern(M, a, F1 + 2.5, 0.02)
    arch(M, -X[8], X[8], F1, EV, 0, 0, 1.35, F1 + 2.35, 4); [rect(M, *(sorted((s * (1.55 + 0.1), s * (1.55 + 1.35)))), F1, F1 + 2.4, 0.06, 'soffit', lin(SH), v=(0, 1), solid=0, n=(1, 2)) for s in (-1, 1)]
    # the stoep above the arches of the ground floor: a white parapet with round piers, and a pergola
    flat(M, -27, 27, 0, 3.8, F1, 'wood', 1, lin('#b59f88'), n); [arch(M, a, b, 0, F1 - 0.05, 3.8, (a + b) / 2, 1.3, 2.5, None, deep=0.45, ring=0.12) for a, b in zip(X[:-1], X[1:])]; course(M, -27, 27, F1 - 0.05, 0.3, 3.8, 0.14, n); rect(M, -27, 27, F1 + 0.25, F1 + 1.0, 3.8, *WALL, n=(n, 1)); rect(M, -27, 27, F1, F1 + 1.0, 3.5, *WALL, f=-1, n=(n, 1)); flat(M, -27, 27, 3.42, 3.9, F1 + 1.0, TRIM[0], 1, TRIM[1], n)
    for x in cols: post(M, x, 3.65, F1 + 1.0, EV - 0.9, 0.22); bx(M, x - 0.08, x + 0.08, EV - 0.9, EV - 0.66, -0.1, 4.5, 'wood', lin('#8b6a4c'), solid=0)
    bx(M, -27.3, 27.3, EV - 0.68, EV - 0.5, 3.55, 3.75, 'wood', lin('#8b6a4c'), solid=0); [bx(M, x - 0.04, x + 0.04, EV - 0.5, EV - 0.38, 0.1, 4.4, 'wood', lin('#8b6a4c'), solid=0) for x in np.arange(-26.8, 27, 0.9)]; r = np.random.RandomState(5)
    for k in range(150): x, z = r.uniform(-26.5, 26.5), r.uniform(1.5, 4.5); q = r.uniform(0.22, 0.5); M.box([x, EV - 0.34 - (0.35 if z > 4.1 else 0) * r.rand(), z], [q, 0.06 * r.randn(), 0.1], [0, 0.10 + 0.12 * r.rand(), 0], [0.1, 0, q * 0.8], 'white', lin(['#6d9040', '#5a7f38', '#83a04c'][k % 3]), solid=0)      # a vine
    seatrow(M, people, -26.6, 26.6, F1, 2.6, 51, '#5a4b86'); seatrow(M, people, -26.6, 26.6, F1 + 0.3, 1.7, 52, '#5a4b86', gaps=(0,)); rect(M, -27, 27, 0, EV, -10.8, *WALL, f=-1, n=(8, 3))
    # the roof, steep and green, between two gable ends
    ye, lf = EV - 0.1, math.hypot(0.5 - zr, RG - EV + 0.1); Xs = np.linspace(-27, 27, 10)
    for a, b in zip(Xs[:-1], Xs[1:]):
        for k in range(3): t0, t1 = k / 3, (k + 1) / 3; g = lambda t, z0: (ye + (RG - ye) * t, z0 + (zr - z0) * t); [M.quads([[(a, *g(t0, z0)), (b, *g(t0, z0)), (b, *g(t1, z0)), (a, *g(t1, z0))]], [[a, 0], [b, 0], [b, 0.72], [a, 0.72]], 'deck', GREEN, face=[0, 1, 0]) for z0 in (0.5, -11.3)]
    M.pipe([-27, RG, zr], [27, RG, zr], 0.14, 'lead', 5); bx(M, -27, 27, ye - 0.2, ye + 0.06, 0.32, 0.6, *TRIM); [M.wall([(s * 27, 0, -10.8), (s * 27, 0, 0), (s * 27, EV, 0), (s * 27, RG, zr), (s * 27, EV, -10.8)], [(-10.8, 0), (0, 0), (0, EV), (zr, RG), (-10.8, EV)], WALL[0], WALL[1], face=[s, 0, 0]) for s in (-1, 1)]
    for s in (-1, 1): p = [(0.9, EV - 0.4), (0.9, EV + 0.6), (zr + 1.1, RG + 0.5), (zr + 0.8, RG + 1.5), (zr - 0.8, RG + 1.5), (zr - 1.1, RG + 0.5), (-11.7, EV + 0.6), (-11.7, EV - 0.4)]; [M.plain([[(s * 27.0 - 0.3, y0, z0), (s * 27.0 + 0.3, y0, z0), (s * 27.0 + 0.3, y1, z1), (s * 27.0 - 0.3, y1, z1)]], *TRIM, face=[0, 1, 0.01]) for (z0, y0), (z1, y1) in zip(p[:-1], p[1:])]; [M.wall([(s * 27 + f * 0.3, EV - 0.4, z0), (s * 27 + f * 0.3, EV - 0.4, z1), (s * 27 + f * 0.3, y1, z1), (s * 27 + f * 0.3, y0, z0)], [(z0, EV - 0.4), (z1, EV - 0.4), (z1, y1), (z0, y0)], WALL[0], WALL[1], face=[f, 0, 0]) for f in (-1, 1) for (z0, y0), (z1, y1) in zip(p[1:-2], p[2:-1])]
    # three curled gables: the great one with the clock, one to either side with a window
    for gx, w, h, z in ((0, 5.6, 9.2, 0.25), (-17.4, 3.7, 6.6, 0.22), (17.4, 3.7, 6.6, 0.22)):
        k = len(M.P); foot = EV - 0.35; plate(M, curl(w, h, foot), z, 0.6, foot); [bx(M, sg * (w - 0.30) - 0.34, sg * (w - 0.30) + 0.34, foot - 0.4, foot + 0.35, z - 0.5, z + 0.22, *TRIM) for sg in (-1, 1)]; lathe(M, [0, foot + h, z - 0.25], [(0.16, 0), (0.30, 0.25), (0.26, 0.5), (0.08, 0.8), (0, 0.85)], *TRIM, n=8, solid=0)
        if gx == 0: clock(M, foot + 0.60 * h, z + 0.02, 1.15); c = foot + 0.6
        q = 0.75 if gx == 0 else 0.62; y0, y1 = (foot + 0.55, foot + 2.9) if gx == 0 else (foot + 0.9, foot + 3.1); M.quads([[(-q, y0, z + 0.03), (q, y0, z + 0.03), (q, y1, z + 0.03), (-q, y1, z + 0.03)]], [[2.5 * CELL - 1.05, 0.255], [2.5 * CELL + 1.05, 0.255], [2.5 * CELL + 1.05, 0.662], [2.5 * CELL - 1.05, 0.662]], 'door', face=[0, 0, 1], solid=0); [bx(M, *sorted((sg * q, sg * (q + 0.12))), y0 - 0.1, y1 + 0.12, z, z + 0.08, *TRIM, skip='-z', solid=0) for sg in (-1, 1)]; [rect(M, *sorted((sg * (q + 0.14), sg * (q * 2 + 0.1))), y0, y1, z + 0.07, 'soffit', lin(SH), v=(0, 1), solid=0, n=(1, 2)) for sg in (-1, 1)]; bx(M, -q - 0.2, q + 0.2, y1, y1 + 0.16, z, z + 0.12, *TRIM, skip='-z', solid=0); bx(M, -q - 0.2, q + 0.2, y0 - 0.14, y0, z, z + 0.14, *TRIM, skip='-z', solid=0)
        # the small roof that runs back from it to the great one
        rh = foot + h * 0.80; zb = min(0.0, 0.5 + (zr - 0.5) * (rh - ye) / (RG - ye)); hw = w * 0.80; [M.quads([[(sg * hw, foot + 0.3, 0.0), (sg * hw, foot + 0.3, -0.6), (0, rh, zb - 0.6), (0, rh, 0.0)]], [[0, 0], [1, 0], [5, 0.9], [0, 0.9]], 'deck', GREEN, face=[sg, 1, 0]) for sg in (-1, 1)]
        for j in range(k, len(M.P)): M.P[j] = M.P[j] + [gx, 0, 0]
    for x in (-9.6, 9.6, -24.2, 24.2): [rect(M, x - 0.7, x + 0.7, RG - 1.8, RG + 2.0, z, *WALL, f=f) for z, f in ((zr + 0.6, 1), (zr - 0.6, -1))]; [side(M, x + f * 0.7, zr - 0.6, zr + 0.6, RG - 1.8, RG + 2.0, WALL[0], f, WALL[1]) for f in (-1, 1)]; bx(M, x - 0.85, x + 0.85, RG + 2.0, RG + 2.25, zr - 0.75, zr + 0.75, *TRIM); M.pipe([x, RG + 2.25, zr], [x, RG + 2.8, zr], 0.2, 'red', 6, lin('#d9a48c'))
    flagpole(M, [-20.0, RG, zr], 7.0, [1, 0, 0], 6); flagpole(M, [20.0, RG, zr], 7.0, [1, 0, 0], 8); shed(M, -27.2, 27.2, -10.8, 4.0); return M, np.array(people)
HOUSES = dict(brick=brick, terracotta=terracotta, colonial=colonial, cape=cape)
def place(M, people, th, d, y):
    o = P(np.array(th), np.array(d), np.array(y)).reshape(3); z = -np.array([o[0], 0, o[2]]) / math.hypot(o[0], o[2]); x = np.cross([0, 1, 0], z); R = np.stack([x, [0, 1, 0], z]); M.P = [p @ R + o for p in M.P]; M.N = [n @ R for n in M.N]; return M, people @ R + o, math.atan2(z[0], z[2])
if __name__ == '__main__':
    import sys; M, pe = HOUSES[sys.argv[1] if len(sys.argv) > 1 else 'brick'](); m = M.done(); print(len(m['P']), 'corners', len(m['I']) // 3, 'triangles', m['P'].min(0).round(1), m['P'].max(0).round(1), len(pe), 'people')
