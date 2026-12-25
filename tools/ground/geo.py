"""Shapes for the ground, in the game's own space (x across, y up, z down the pitch, metres). A Mesh is a pile of flat faces: each has its place on the
picture sheet (sheet.py), a tint, and what the light needs to know of it: how bright its paint is, whether it keeps light out, whether it gives any."""
import math, numpy as np
A, B, TAU = 62.0, 66.0, 2 * math.pi
SHEET, TALL = 2048, 2560                                                          # the picture sheet, across and down
# the picture sheet: name: [from the top, height, how many metres its 2048 pixels are across, mean colour (linear), light it gives at night]
_rows = [('brick', 192, 25.6), ('slate', 192, 34.133), ('cornice', 48, 25.6), ('panel', 192, 51.2), ('step', 64, 42.667), ('deck', 128, 64.0), ('clad', 96, 64.0),
         ('seat', 80, 23.04), ('iron', 96, 23.52), ('rail', 64, 36.0), ('box', 224, 22.4), ('door', 320, 23.0), ('fins', 64, 64.0), ('soffit', 64, 40.0), ('plain', 32, 2048 / 64.0),
         ('ashlar', 128, 25.6), ('plaster', 96, 51.2), ('tile', 128, 25.6), ('fabric', 96, 48.0)]
GUT = 6                                                                           # spare pixels above and below each, painted like its edge, so that the smaller copies of the picture do not run into one another
STRIP, _y = {}, GUT
for n, h, w in _rows: STRIP[n] = (_y, h, w); _y += h + 2 * GUT
assert _y - GUT <= TALL, _y
CUT = ('seat', 'iron', 'rail', 'fins')                                            # the ones with holes in them
HIGH = {n: STRIP[n][1] * STRIP[n][2] / SHEET for n in STRIP}                      # how many metres high each one is
PLAIN = ['white', 'steel', 'grey', 'dark', 'black', 'navy', 'gold', 'wood', 'lead', 'green', 'red', 'cream', 'yellow', 'glass', 'warm', 'lamp']
lin = lambda h: tuple(((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4) for c in (int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)))
P = lambda th, d, y: np.stack(np.broadcast_arrays((A + d) * np.cos(th), y, (B + d) * np.sin(th)), -1).astype(float)
span = lambda th, d: np.hypot((A + d) * np.sin(th), (B + d) * np.cos(th))         # metres to a radian there

class Mesh:
    def __init__(s): s.P, s.N, s.U, s.T, s.K, s.C, s.I, s.n, s.code = [], [], [], [], [], [], [], 0, 0      # (code: marks what is drawn from now on, for pack.py)
    def raw(s, p, n, uv, tint, k, idx):
        m = len(p); s.P.append(np.asarray(p, float)); s.N.append(np.broadcast_to(np.asarray(n, float), (m, 3))); s.U.append(np.asarray(uv, float)); s.T.append(np.broadcast_to(np.asarray(tint, float), (m, 3))); s.K.append(np.full(m, k, np.int32)); s.C.append(np.full(m, s.code, np.uint8)); s.I.append(np.asarray(idx, np.int64) + s.n); s.n += m
    # many quads at once: p [n,4,3] going round, st [n,4,2]: metres along the strip, and how far up it (0..1). face: a point or direction they are to look towards
    def quads(s, p, st, strip, tint=(1, 1, 1), face=None, away=None, solid=1):
        p = np.asarray(p, float).reshape(-1, 4, 3); st = np.broadcast_to(np.asarray(st, float), (len(p), 4, 2)); n = np.cross(p[:, 2] - p[:, 0], p[:, 3] - p[:, 1]); l = np.linalg.norm(n, axis=1, keepdims=True); ok = l[:, 0] > 1e-9; p, st, n = p[ok], st[ok], n[ok] / l[ok]
        if not len(p): return
        t = np.broadcast_to(np.asarray(tint, float), (len(ok), 3))[ok]; c = p.mean(1); want = np.asarray(face, float) if face is not None else c - np.asarray(away, float) if away is not None else None
        turn = np.zeros(len(p), bool) if want is None else (n * np.broadcast_to(want, n.shape)).sum(1) < 0; n = np.where(turn[:, None], -n, n)
        y, h, w = STRIP[strip]; uv = np.stack([st[..., 0] / w, 1 - (y + 0.6 + (h - 1.2) * (1 - st[..., 1])) / TALL], -1); m = len(p); base = np.arange(m)[:, None] * 4; idx = np.where(turn[:, None], base + [[0, 2, 1, 0, 3, 2]], base + [[0, 1, 2, 0, 2, 3]])
        s.raw(p.reshape(-1, 3), np.repeat(n, 4, 0), uv.reshape(-1, 2), np.repeat(t, 4, 0), KIND[strip] * 4 + solid, idx.reshape(-1))
    # one plain colour: its name on the last strip
    def plain(s, p, col, tint=(1, 1, 1), face=None, away=None, solid=1): i = PLAIN.index(col); s.quads(p, [[2 * i + 0.6, 0.5], [2 * i + 1.4, 0.5], [2 * i + 1.4, 0.5], [2 * i + 0.6, 0.5]], 'plain', tint, face, away, solid)
    # a flat wall of any outline (convex), measured in metres: it goes up the strip as often as it is high
    def wall(s, p, st, strip, tint=(1, 1, 1), face=None, solid=1):
        p, st = [np.asarray(x, float) for x in p], [np.asarray(x, float) for x in st]; H = HIGH[strip]; lo, hi = min(q[1] for q in st), max(q[1] for q in st)
        for k in range(int(math.floor(lo / H + 1e-6)), int(math.ceil(hi / H - 1e-6))):
            poly = list(zip(p, st))
            for lim, sg in ((k * H, 1), ((k + 1) * H, -1)):
                out = []
                for i in range(len(poly)):
                    (a, sa), (b, sb) = poly[i], poly[(i + 1) % len(poly)]; da, db = sg * (sa[1] - lim), sg * (sb[1] - lim)
                    if da >= -1e-9: out.append((a, sa))
                    if (da > 1e-9 and db < -1e-9) or (da < -1e-9 and db > 1e-9): f = da / (da - db); out.append((a + (b - a) * f, sa + (sb - sa) * f))
                poly = out
                if len(poly) < 3: break
            if len(poly) < 3: continue
            q = np.array([a for a, _ in poly]); t = np.array([[a[0], (a[1] - k * H) / H] for _, a in poly]); n = sum((np.cross(q[i] - q[0], q[i + 1] - q[0]) for i in range(1, len(q) - 1)), np.zeros(3)); l = np.linalg.norm(n)
            if l < 1e-9: continue
            n /= l; turn = face is not None and float(n @ np.asarray(face, float)) < 0; n = -n if turn else n; y, h, w = STRIP[strip]; uv = np.stack([t[:, 0] / w, 1 - (y + 0.6 + (h - 1.2) * (1 - t[:, 1])) / TALL], -1)
            idx = [j for i in range(1, len(q) - 1) for j in ((0, i + 1, i) if turn else (0, i, i + 1))]; s.raw(q, n, uv, tint, KIND[strip] * 4 + solid, idx)
    # a box: middle, three half sides (vectors), and what it is painted with
    def box(s, c, ax, ay, az, col, tint=(1, 1, 1), skip='', solid=1):
        c, ax, ay, az = (np.asarray(v, float) for v in (c, ax, ay, az)); F = []
        for nm, n, u, v in (('+x', ax, ay, az), ('-x', -ax, ay, az), ('+y', ay, ax, az), ('-y', -ay, ax, az), ('+z', az, ax, ay), ('-z', -az, ax, ay)):
            if nm in skip: continue
            F.append([c + n - u - v, c + n + u - v, c + n + u + v, c + n - u + v])
        s.plain(F, col, tint, away=c, solid=solid)
    # a pipe from a to b with so many sides; r: thickness at either end
    def pipe(s, a, b, r, col, sides=4, tint=(1, 1, 1), solid=1, r2=None):
        a, b = np.asarray(a, float), np.asarray(b, float); d = b - a; l = np.linalg.norm(d)
        if l < 1e-6: return
        d /= l; up = np.array([0, 1, 0]) if abs(d[1]) < 0.9 else np.array([1, 0, 0]); u = np.cross(d, up); u /= np.linalg.norm(u); v = np.cross(d, u); an = (np.arange(sides + 1) + 0.5) / sides * TAU; ring = np.cos(an)[:, None] * u + np.sin(an)[:, None] * v; r2 = r if r2 is None else r2
        s.plain([[a + ring[i] * r, a + ring[i + 1] * r, b + ring[i + 1] * r2, b + ring[i] * r2] for i in range(sides)], col, tint, away=(a + b) / 2, solid=solid)
    # a band round the ground between two angles' lists: from (d0, y0) to (d1, y1)
    def band(s, th, d0, y0, d1, y1, strip, v0=0, v1=1, tint=(1, 1, 1), face='in', u0=0, solid=1, ref=15):
        th = np.asarray(th, float); m = (th[1:] + th[:-1]) / 2; run = u0 + np.concatenate([[0], np.cumsum(span(m, ref) * np.diff(th))]); a, b = th[:-1], th[1:]; p = np.stack([P(a, d0, y0), P(b, d0, y0), P(b, d1, y1), P(a, d1, y1)], 1)
        st = np.stack([np.stack([run[:-1], np.full(len(a), v0)], -1), np.stack([run[1:], np.full(len(a), v0)], -1), np.stack([run[1:], np.full(len(a), v1)], -1), np.stack([run[:-1], np.full(len(a), v1)], -1)], 1)
        out = np.stack([np.cos(m), 0 * m, np.sin(m)], -1); dd, dy = d1 - d0, y1 - y0; l = math.hypot(dd, dy); f = {'in': -1, 'out': 1}[face] if face in ('in', 'out') else None
        want = np.array([0, 1.0, 0]) if face == 'up' else np.array([0, -1.0, 0]) if face == 'down' else out * f
        if strip in PLAIN: s.plain(p, strip, tint, face=want, solid=solid)
        else: s.quads(p, st, strip, tint, face=want, solid=solid)
    def done(s): return dict(P=np.concatenate(s.P), N=np.concatenate(s.N), U=np.concatenate(s.U), T=np.concatenate(s.T), K=np.concatenate(s.K), C=np.concatenate(s.C), I=np.concatenate(s.I))
KIND = {n: i for i, n in enumerate(STRIP)}
# a flag on its pole. code: 6 the first side's, 8 the second's (and one more for the stripe nearest the pole). It waves in the game: a corner says how far from the pole it is, in place of its colour
def flagpole(M, p, h, along, code, l=2.3, w=1.3, r=0.05, r2=0.03):
    p, u = np.asarray(p, float), np.asarray(along, float) / np.linalg.norm(along); side = np.cross(u, [0, 1, 0]); M.pipe(p, p + [0, h, 0], r, 'white', 5, r2=r2, solid=0); M.box(p + [0, h + 0.03, 0], [0.07, 0, 0], [0, 0.08, 0], [0, 0, 0.07], 'gold', solid=0); n = 7; at = lambda t, dy: p + u * (0.06 + l * t) + [0, h - 0.2 - 0.17 * w * t * t - dy, 0] + side * 0.16 * math.sin(t * 6.5) * t
    for i in range(n):
        t, q = i / n, (i + 1) / n; M.code = code + (1 if i / n < 0.36 else 0)
        for f in (1, -1): M.plain([[at(t, w), at(q, w), at(q, 0), at(t, 0)]], 'white', face=side * f, solid=0); M.T[-1] = np.array([[t] * 3, [q] * 3, [q] * 3, [t] * 3])
    M.code = 0
# how bright each strip's paint is on the whole (linear), and the plain colours: for working out the light, which bounces off all of it
PAINT = dict(white='#f3f1ea', steel='#c9ced2', grey='#a3a5a2', dark='#2b3036', black='#0d0f12', navy='#16263c', gold='#d8a93a', wood='#b98d5f', lead='#5b6268', green='#1f5a3c', red='#8f3b2a', cream='#e3d8bd', yellow='#e0b72e', glass='#5f7480', warm='#ffe2b0', lamp='#eef4ff')
MEAN = dict(brick=(0.33, 0.135, 0.085), slate=(0.075, 0.085, 0.10), cornice=(0.60, 0.53, 0.41), panel=(0.45, 0.44, 0.41), step=(0.38, 0.37, 0.34), deck=(0.55, 0.57, 0.58), clad=(0.60, 0.61, 0.62), seat=(0.62, 0.62, 0.62), iron=(0.75, 0.74, 0.70), rail=(0.6, 0.6, 0.6), box=(0.09, 0.10, 0.11), door=(0.13, 0.09, 0.06), fins=(0.5, 0.52, 0.54), soffit=(0.62, 0.60, 0.55), ashlar=(0.62, 0.58, 0.50), plaster=(0.74, 0.73, 0.69), tile=(0.55, 0.53, 0.50), fabric=(0.80, 0.80, 0.78))
def paint(m):                                                                     # the colour of every corner, near enough
    kind = m['K'] // 4; c = np.array([MEAN.get(n, (0, 0, 0)) for n in STRIP])[kind].copy(); i = kind == KIND['plain']; c[i] = np.array([lin(PAINT[p]) for p in PLAIN])[np.clip((m['U'][i, 0] * 16).astype(int), 0, 15)]; return np.clip(c * m['T'], 0, 1)
