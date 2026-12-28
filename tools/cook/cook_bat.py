"""Makes the game's cricket bat from its measurements. Nothing is read in: the shape is worked out here, from the sizes
the Laws allow (Law 5 and its appendix) and the way a bat is made - a cane handle under a rubber grip, rounded shoulders,
a face that is very slightly round from edge to edge and bowed from splice to toe, thick edges, and a back that is hollowed
out on either side of a spine which swells at the middle of the blade.

    python3 -I cook_bat.py <out.glb>

Frame: origin at the middle of the handle, +Y towards the toe, +Z the face. Three levels of detail, as three primitives.
Skin (painted by the game, view/human.js): the left half of the picture is the face, the right half the back; the knob is at the top.
"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glb as glbmod

OUT = sys.argv[1]
KNOB, SHOULDER, TOE = -0.140, 0.143, 0.730      # metres along the bat: 87 cm over all, 58.7 cm of it blade
WIDE = 0.1070 / 2                               # half the width of the blade
LAW = {'length': 0.965, 'width': 0.108, 'depth': 0.067, 'edge': 0.040}


def curve(y, pts):
    """a smooth line through (y, value) pairs (monotone, so that it never overshoots)"""
    xs, vs = np.array([p[0] for p in pts], float), np.array([p[1] for p in pts], float)
    h, d = np.diff(xs), np.diff(vs) / np.diff(xs)
    m = np.zeros(len(xs)); m[0], m[-1] = d[0], d[-1]
    for i in range(1, len(xs) - 1):
        m[i] = 0 if d[i - 1] * d[i] <= 0 else 2 * d[i - 1] * d[i] / (d[i - 1] + d[i])
    y = np.clip(y, xs[0], xs[-1]); i = int(np.clip(np.searchsorted(xs, y) - 1, 0, len(h) - 1)); t = (y - xs[i]) / h[i]
    return ((2 * t**3 - 3 * t**2 + 1) * vs[i] + (t**3 - 2 * t**2 + t) * h[i] * m[i] + (-2 * t**3 + 3 * t**2) * vs[i + 1] + (t**3 - t**2) * h[i] * m[i + 1])


def half_width(y):
    if y > TOE - 0.028:                          # the toe is rounded off at the corners
        t = min(1.0, (y - (TOE - 0.028)) / 0.028); return WIDE - 0.022 * (1 - np.sqrt(max(0.0, 1 - t**2.4)))
    return curve(y, [(SHOULDER - 0.012, 0.0175), (SHOULDER + 0.004, 0.0300), (SHOULDER + 0.020, 0.0465), (SHOULDER + 0.042, WIDE - 0.0012), (SHOULDER + 0.075, WIDE), (TOE, WIDE)])


def edge(y): return curve(y, [(SHOULDER, 0.0180), (0.24, 0.0245), (0.40, 0.0335), (0.53, 0.0378), (0.62, 0.0365), (0.70, 0.0270), (TOE, 0.0200)])
def depth(y): return curve(y, [(SHOULDER, 0.0345), (0.22, 0.0400), (0.38, 0.0540), (0.52, 0.0635), (0.60, 0.0620), (0.69, 0.0400), (TOE, 0.0240)])
def bow(y): return curve(y, [(SHOULDER, 0.0170), (0.30, 0.0140), (0.48, 0.0130), (0.62, 0.0155), (TOE, 0.0205)])       # where the face lies


def section(y, a):
    """the point at a (0..1) round the bat at height y: 0 is the middle of the left edge, 0.25 the middle of the face,
    0.5 the middle of the right edge and 0.75 the spine"""
    def handle():
        rx = curve(y, [(KNOB, 0.0165), (KNOB + 0.010, 0.0190), (KNOB + 0.026, 0.0180), (-0.02, 0.0168), (0.09, 0.0174), (SHOULDER, 0.0185)])
        rz = curve(y, [(KNOB, 0.0165), (KNOB + 0.010, 0.0190), (KNOB + 0.026, 0.0176), (-0.02, 0.0160), (0.09, 0.0158), (SHOULDER, 0.0168)])
        t = np.pi - a * 2 * np.pi; return np.array([rx * np.cos(t), rz * np.sin(t)])

    def blade():
        w, e, d, f, r = half_width(y), edge(y), depth(y), bow(y), 0.0058
        e = min(e, d * 0.94)
        if a <= 0.5:                             # left edge, over the face, to the right edge
            s = a / 0.5 * 2 - 1; k = abs(s); q = 0.80
            if k <= q: x = s / q * (w - r); return np.array([x, f + 0.0016 * (1 - (x / w)**2)])
            t = (k - q) / (1 - q); c = min(1.0, t / 0.55) * np.pi / 2
            x, z = w - r + r * np.sin(c), f - r + r * np.cos(c)
            if t > 0.55: z -= (t - 0.55) / 0.45 * max(0.0, e / 2 - r)
            return np.array([np.sign(s) * x, z])
        s = 1 - (a - 0.5) / 0.5 * 2; k = abs(s); q = 0.80   # and back round behind
        if k <= q:
            u = k / q; hump = np.sqrt(u * u + 0.0045) - np.sqrt(0.0045); hump /= np.sqrt(1.0045) - np.sqrt(0.0045)
            return np.array([np.sign(s) * u * (w - r), f - e - (d - e) * (1 - hump)**1.55])
        t = 1 - (k - q) / (1 - q); c = min(1.0, t / 0.55) * np.pi / 2; c = np.pi / 2 - c if t <= 0.55 else 0.0
        t = (k - q) / (1 - q); c = min(1.0, t / 0.55) * np.pi / 2
        x, z = w - r + r * np.sin(c), f - e + r - r * np.cos(c)
        if t > 0.55: z += (t - 0.55) / 0.45 * max(0.0, e / 2 - r)
        return np.array([np.sign(s) * x, z])
    if y <= SHOULDER - 0.012: return handle()
    if y >= SHOULDER + 0.030: return blade()
    t = (y - (SHOULDER - 0.012)) / 0.042; t = t * t * (3 - 2 * t); return handle() * (1 - t) + blade() * t


# where the points go round the bat and along it, by level: more of them at the corners
ROUND = [([0, .055, .10, .175, .25, .325, .40, .445, .5], [.5, .555, .60, .665, .725, .75, .775, .835, .90, .945, 1]),
         ([0, .10, .25, .40, .5], [.5, .60, .69, .75, .81, .90, 1]), ([0, .10, .40, .5], [.5, .60, .75, .90, 1])]
ALONG = [[KNOB + .002, KNOB + .010, KNOB + .020, KNOB + .032, -.03, .07, SHOULDER - .012, SHOULDER + .002, SHOULDER + .014, SHOULDER + .030, SHOULDER + .050, .25, .34, .43, .52, .60, .66, .70, TOE - .017, TOE - .007, TOE - .0015],
         [KNOB + .004, KNOB + .022, .07, SHOULDER - .006, SHOULDER + .018, SHOULDER + .050, .36, .52, .63, TOE - .015, TOE - .002],
         [KNOB + .006, .10, SHOULDER + .035, .52, TOE - .003]]
pos, nrm, uv, prims = [], [], [], []


def normal(y, a):
    e, f = 1e-3, 1e-4; y0, y1 = max(KNOB + 1e-4, y - f), min(TOE - 1e-4, y + f)
    p = lambda yy, aa: np.array([section(yy, aa % 1.0)[0], yy, section(yy, aa % 1.0)[1]])
    n = np.cross(p(y, a + e) - p(y, a - e), p(y1, a) - p(y0, a)); return n / max(1e-15, np.linalg.norm(n))


def skin(x, y, back):
    c = 0.5 + x / (2.2 * WIDE) if back else 0.5 - x / (2.2 * WIDE)
    return [(0.5 if back else 0.0) + 0.5 * float(np.clip(c, 0.02, 0.98)), (y - KNOB) / (TOE - KNOB)]


for (front, rear), ys in zip(ROUND, ALONG):
    tri = []
    for back, ring in ((False, front), (True, rear)):
        base, n = len(pos), len(ring)
        for y in ys:
            for a in ring:
                q = section(y, a % 1.0); pos.append([q[0], y, q[1]]); nrm.append(normal(y, a)); uv.append(skin(q[0], y, back))
        for j in range(len(ys) - 1):
            for i in range(n - 1):
                p = base + j * n + i; tri += [[p, p + n, p + 1], [p + 1, p + n, p + n + 1]]
        for j, y, out in ((0, KNOB, -1), (len(ys) - 1, TOE, 1)):     # the two ends, very slightly domed
            c = len(pos); mid = np.mean([section(ys[j], a % 1.0) for a in front + rear], axis=0); pos.append([mid[0], y, mid[1]]); nrm.append([0, out, 0]); uv.append(skin(mid[0], y, back)); ends = len(pos)
            for a in ring:
                q = section(ys[j], a % 1.0); pos.append([q[0], ys[j], q[1]]); m = normal(ys[j], a) * 0.35 + np.array([0, out, 0]); nrm.append(m / np.linalg.norm(m)); uv.append(skin(q[0], ys[j], back))
            for i in range(n - 1): tri.append([c, ends + i, ends + i + 1])
    prims.append(np.array(tri))

pos, nrm, uv = np.array(pos), np.array(nrm), np.array(uv)
for k, t in enumerate(prims):                    # every triangle the right way out
    a, b, c = pos[t[:, 0]], pos[t[:, 1]], pos[t[:, 2]]; f = np.cross(b - a, c - a); area = np.linalg.norm(f, axis=1); wrong = (f * (nrm[t[:, 0]] + nrm[t[:, 1]] + nrm[t[:, 2]])).sum(axis=1) < 0
    t[wrong] = t[wrong][:, [0, 2, 1]]; prims[k] = t[area > 1e-10]

# is it a legal bat?
ys = np.linspace(SHOULDER, TOE - 0.002, 300); size = {'length': TOE - KNOB, 'width': 2 * max(half_width(y) for y in ys), 'depth': max(bow(y) + 0.0016 - (bow(y) - depth(y)) for y in ys), 'edge': max(edge(y) for y in ys)}
for k in LAW: assert size[k] <= LAW[k], (k, size[k])
bad = [np.max(np.abs(np.linalg.norm(nrm, axis=1) - 1))]; assert bad[0] < 1e-6
for t in prims: assert np.einsum('ij,ij->', pos[t[:, 0]], np.cross(pos[t[:, 1]], pos[t[:, 2]])) / 6 > 0, 'inside out'       # (it was, for a while: one looked through the face at the back of the bat, its lettering the wrong way round)

g = glbmod.Glb()
at = {'POSITION': g.accessor(pos, glbmod.FLOAT, 'VEC3', target=34962, minmax=True), 'NORMAL': g.accessor(nrm, glbmod.FLOAT, 'VEC3', target=34962), 'TEXCOORD_0': g.accessor(uv, glbmod.FLOAT, 'VEC2', target=34962)}
doc = {'asset': {'version': '2.0', 'generator': 'Top of Off Cricket: tools/cook/cook_bat.py'}, 'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'Bat', 'mesh': 0}],
       'meshes': [{'name': 'Bat', 'primitives': [{'attributes': at, 'indices': g.accessor(t.reshape(-1), glbmod.USHORT, 'SCALAR', target=34963), 'material': 0, 'mode': 4} for t in prims]}],
       'materials': [{'name': 'bat', 'pbrMetallicRoughness': {'baseColorFactor': [0.9, 0.82, 0.62, 1], 'metallicFactor': 0, 'roughnessFactor': 0.7}}]}
n = g.write(OUT, doc)
print('triangles', ' > '.join(str(len(t)) for t in prims), '| points', len(pos), '|', n, 'bytes |', ', '.join('%s %.1f mm (Law: %d)' % (k, size[k] * 1000, round(LAW[k] * 1000)) for k in LAW))
