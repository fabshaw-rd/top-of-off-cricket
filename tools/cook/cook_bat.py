"""Cooks a cricket bat mesh (an OBJ file) into the game's bat: origin at the middle of the handle,
+Y towards the toe, +Z the face, real size. Only the shape is used; the game paints its own
wood, grip and sticker, so no maker's branding from the source texture is carried over.

    python3 -I cook_bat.py <bat.obj> <out.glb>
"""
import os, sys
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import glb as glbmod

SRC, OUT = sys.argv[1], sys.argv[2]
LENGTH = 0.87                                   # knob to toe, metres
v, vn, corners, part = [], [], [], []
group = ''
with open(SRC) as f:
    for line in f:
        p = line.split()
        if not p:
            continue
        if p[0] == 'v':
            v.append([float(x) for x in p[1:4]])
        elif p[0] == 'vn':
            vn.append([float(x) for x in p[1:4]])
        elif p[0] == 'g':
            group = ' '.join(p[1:]).lower()
        elif p[0] == 'f':
            idx = []
            for c in p[1:]:
                a = c.split('/')
                idx.append((int(a[0]) - 1, int(a[2]) - 1 if len(a) > 2 and a[2] else -1))
            for k in range(1, len(idx) - 1):                  # fan-triangulate
                corners.append([idx[0], idx[k], idx[k + 1]])
                part.append(1 if 'handle' in group else 0)
v = np.array(v); vn = np.array(vn); part = np.array(part)
tri_v = np.array([[c[0] for c in t] for t in corners]); tri_n = np.array([[c[1] for c in t] for t in corners])
handle_ids = np.unique(tri_v[part == 1]); blade_ids = np.unique(tri_v[part == 0])
long_axis = int(np.argmax(v.max(axis=0) - v.min(axis=0)))
assert long_axis == 1, 'expected the bat to stand along Y'
s = LENGTH / (v[:, 1].max() - v[:, 1].min())
hc = v[handle_ids].mean(axis=0)
knob_up = v[handle_ids][:, 1].mean() > v[blade_ids][:, 1].mean()
def place(p, is_dir=False):
    q = np.array(p, dtype=np.float64)
    if not is_dir:
        q = (q - hc) * s
    if knob_up:                                               # turn it over so +Y runs to the toe
        q = q * np.array([-1, -1, 1])
    return q
P = place(v); Nn = place(vn, True) if len(vn) else None
# lay the blade along +Y: the toe's centre goes onto the axis
toe = P[blade_ids][P[blade_ids][:, 1] > P[:, 1].max() - 0.03].mean(axis=0)
ang = np.arctan2(toe[2], toe[1])
c, sn = np.cos(-ang), np.sin(-ang)
R = np.array([[1, 0, 0], [0, c, -sn], [0, sn, c]])
P = P @ R.T
if Nn is not None:
    Nn = Nn @ R.T
# the face is the flat side; it has to look along +Z
mid = P[blade_ids][(P[blade_ids][:, 1] > 0.25) & (P[blade_ids][:, 1] < 0.62)]
front, back = mid[mid[:, 2] > np.median(mid[:, 2])], mid[mid[:, 2] <= np.median(mid[:, 2])]
if front[:, 2].std() > back[:, 2].std():                      # the bulging side is in front: turn about Y
    P = P * np.array([-1, 1, -1])
    if Nn is not None:
        Nn = Nn * np.array([-1, 1, -1])
half_w = np.abs(P[blade_ids][:, 0]).max()
y0, y1 = P[:, 1].min(), P[:, 1].max()
pos, nrm, uv = [], [], []
for t in range(len(tri_v)):
    a, b, cc = P[tri_v[t]]
    fn = np.cross(b - a, cc - a); fn /= max(1e-12, np.linalg.norm(fn))
    for k in range(3):
        p = P[tri_v[t][k]]
        n = Nn[tri_n[t][k]] if Nn is not None and tri_n[t][k] >= 0 else fn
        n = n / max(1e-12, np.linalg.norm(n))
        pos.append(p); nrm.append(n)
        # the painted skin: left half of the image is the face, right half the back; top is the knob
        # (the face is mirrored so that lettering reads the right way round when the bat is held handle up)
        if fn[2] >= -0.15:
            u = 0.5 * np.clip(0.5 - p[0] / (2.2 * half_w), 0.02, 0.98)
        else:
            u = 0.5 + 0.5 * np.clip(0.5 + p[0] / (2.2 * half_w), 0.02, 0.98)
        uv.append([u, (p[1] - y0) / (y1 - y0)])
pos = np.array(pos); nrm = np.array(nrm); uv = np.array(uv)
g = glbmod.Glb()
a_pos = g.accessor(pos, glbmod.FLOAT, 'VEC3', target=34962, minmax=True)
a_nrm = g.accessor(nrm, glbmod.FLOAT, 'VEC3', target=34962)
a_uv = g.accessor(uv, glbmod.FLOAT, 'VEC2', target=34962)
a_idx = g.accessor(np.arange(len(pos)), glbmod.USHORT, 'SCALAR', target=34963)
doc = {'asset': {'version': '2.0', 'generator': 'Top of Off Cricket prop cook'}, 'scene': 0, 'scenes': [{'nodes': [0]}],
       'nodes': [{'name': 'Bat', 'mesh': 0}],
       'meshes': [{'name': 'Bat', 'primitives': [{'attributes': {'POSITION': a_pos, 'NORMAL': a_nrm, 'TEXCOORD_0': a_uv}, 'indices': a_idx, 'material': 0, 'mode': 4}]}],
       'materials': [{'name': 'bat', 'pbrMetallicRoughness': {'baseColorFactor': [0.9, 0.82, 0.62, 1], 'metallicFactor': 0, 'roughnessFactor': 0.7}}]}
size = g.write(OUT, doc)
blade = P[blade_ids]
print('tris', len(tri_v), 'bytes', size, 'length', round(y1 - y0, 3), 'knob y', round(y0, 3), 'toe y', round(y1, 3), 'blade width', round(2 * half_w, 3),
      'blade from y', round(blade[:, 1].min(), 3), 'z range', round(P[:, 2].min(), 3), round(P[:, 2].max(), 3),
      'face z mid-blade', round(mid[:, 2].max() if front[:, 2].std() <= back[:, 2].std() else -mid[:, 2].min(), 3))
