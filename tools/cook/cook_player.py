"""Cooks the game's player model from the open MakeHuman body data.

    python3 -I cook_player.py <mpfb2 data dir> <out.glb>

Output: one skinned mesh on a Mixamo-named skeleton, split into parts the game can
colour per team: skin, shirt, trim, sleeve (long-sleeve extension), pants, shoes,
gloves, eyes. Everything it is built from is CC0.
"""
import os, sys, json
import numpy as np
from scipy import sparse
from scipy.spatial import cKDTree
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import mh, glb as glbmod

DATA, OUT = sys.argv[1], sys.argv[2]
OPT = dict(a.split('=') for a in sys.argv[3:] if '=' in a)
LEG = float(OPT.get('leg', 0.875))       # thigh + shin, to match the game's motion targets
SOLE = 0.022                              # shoe sole under the bare foot
MUSCLE, PROP = float(OPT.get('muscle', 0.68)), float(OPT.get('prop', 0.75))

def norm(v):
    v = np.asarray(v, dtype=np.float64)
    return v / max(1e-12, np.linalg.norm(v))

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ body, skeleton, weights
base = mh.Base(DATA)
P = base.morph(mh.macro_recipe(muscle=MUSCLE, proportions=PROP)) * 0.1
P[:, 1] -= P[:mh.N_BODY, 1].min()
bones, wjson = base.rig('mixamo')
short = lambda n: n.replace('mixamorig:', '')
head0 = {short(n): base.joint_pos(b['head'], P) for n, b in bones.items()}
S = LEG / (np.linalg.norm(head0['LeftUpLeg'] - head0['LeftLeg']) + np.linalg.norm(head0['LeftLeg'] - head0['LeftFoot']))
P *= S
P[:, 1] += SOLE
J = {short(n): base.joint_pos(b['head'], P) for n, b in bones.items()}
TAIL = {short(n): base.joint_pos(b['tail'], P) for n, b in bones.items()}
parent = {short(n): short(b['parent']) for n, b in bones.items()}
# symmetrise the skeleton (the source rig is a hair off centre)
for n in list(J):
    if n.startswith('Left'):
        r = 'Right' + n[4:]
        for D in (J, TAIL):
            m = (D[n] + D[r] * np.array([-1, 1, 1])) / 2
            D[n] = m; D[r] = m * np.array([-1, 1, 1])
    elif not n.startswith('Right'):
        J[n][0] = 0; TAIL[n][0] = 0
order = []
def visit(n):
    order.append(n)
    for c in sorted(k for k, p in parent.items() if p == n):
        visit(c)
visit('Hips')
bi = {n: i for i, n in enumerate(order)}
NB = len(order)
W = np.zeros((len(P), NB), dtype=np.float64)
for n, lst in wjson.items():
    if lst:
        a = np.array(lst)
        W[a[:, 0].astype(int), bi[short(n)]] = a[:, 1]
W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-9)

B = mh.N_BODY
body_faces = base.faces[base.face_group == 'body']
y = P[:, 1]

def vertex_normals(pos, quads, n_verts=None):
    n = np.zeros((n_verts or len(pos), 3))
    a, b, c, d = (pos[quads[:, i]] for i in range(4))
    fn = np.cross(c - a, d - b)
    for i in range(4):
        np.add.at(n, quads[:, i], fn)
    l = np.linalg.norm(n, axis=1, keepdims=True); l[l < 1e-12] = 1
    return n / l

N = vertex_normals(P, body_faces, len(P))

def wsum(*names):
    return sum(W[:, bi[n]] for n in names)

w_head = wsum('Head')
w_arm, u_arm, w_hand, t_farm, w_leg, w_foot = {}, {}, {}, {}, {}, {}
for side in ('Left', 'Right'):
    Sh, El, Wr = J[side + 'Arm'], J[side + 'ForeArm'], J[side + 'Hand']
    ua, fa = W[:, bi[side + 'Arm']], W[:, bi[side + 'ForeArm']]
    hd = sum(W[:, bi[n]] for n in order if n.startswith(side + 'Hand'))
    tu = ((P - Sh) @ (El - Sh)) / np.dot(El - Sh, El - Sh)
    tf = ((P - El) @ (Wr - El)) / np.dot(Wr - El, Wr - El)
    w_arm[side] = ua + fa + hd
    w_hand[side] = hd
    t_farm[side] = tf
    u_arm[side] = np.where((fa + hd) > ua, 1 + np.clip(tf, 0, 1.6), np.clip(tu, -0.6, 1))
    w_leg[side] = wsum(side + 'UpLeg', side + 'Leg', side + 'Foot', side + 'ToeBase')
    w_foot[side] = wsum(side + 'Foot', side + 'ToeBase')
is_arm = (w_arm['Left'] > 0.5) | (w_arm['Right'] > 0.5)
any_leg = w_leg['Left'] + w_leg['Right']
ANK = J['LeftFoot']
Y_WAIST = J['Hips'][1] + 0.055
Y_SHIRT_HEM = Y_WAIST - 0.125
Y_PANT_HEM = ANK[1] + 0.014
U_SS, U_LS = 0.62, 1.90                    # short-sleeve hem, long-sleeve cuff (1 = elbow, 2 = wrist)

# neckline: a tilted plane through the base of the neck, inside a radius around the neck's own axis
mid = np.abs(P[:B, 0]) < 0.008
def z_span(yy):
    m = mid & (np.abs(P[:B, 1] - yy) < 0.008)
    return P[:B][m][:, 2].max(), P[:B][m][:, 2].min()
zf, zb = z_span(J['Neck'][1] - 0.035)
NECK_Z, NECK_R = (zf + zb) / 2, (zf - zb) / 2
C0 = np.array([0, J['Neck'][1] - 0.052 + 0.22 * zf, 0.0])     # the plane passes just above the notch at the front
CN = norm([0, 1, 0.22])
above_collar = (P - C0) @ CN
neck_r = np.hypot(P[:, 0], P[:, 2] - NECK_Z)
skin_top = (w_head > 0.5) | ((above_collar > 0) & (neck_r < NECK_R + 0.016))

idx = np.arange(len(P))
bodyv = idx < B
shirt_v = bodyv & (((~is_arm) & (~skin_top) & (y > Y_SHIRT_HEM)) | (is_arm & (np.where(w_arm['Left'] > 0.5, u_arm['Left'], u_arm['Right']) < U_SS)))
u_any = np.where(w_arm['Left'] > 0.5, u_arm['Left'], u_arm['Right'])
sleeve_v = bodyv & is_arm & (u_any > U_SS - 0.16) & (u_any < U_LS)
pants_v = bodyv & (~is_arm) & (y < Y_WAIST) & (y > Y_PANT_HEM)
sock_v = bodyv & (any_leg > 0.5) & (y < Y_PANT_HEM + 0.06) & (y > ANK[1] - 0.03)
feet_v = bodyv & (any_leg > 0.5) & (y < Y_PANT_HEM + 0.03)
glove_v = bodyv & (((w_hand['Left'] > 0.3) | (w_hand['Right'] > 0.3)) | (is_arm & (u_any > 1.80)))

def faces_in(mask):
    return body_faces[mask[body_faces].all(axis=1)]

def neighbours(mask, quads=body_faces, n=len(P)):
    out = mask.copy()
    hit = mask[quads].any(axis=1)
    out[quads[hit].ravel()] = True
    return out

exposed = bodyv & ~shirt_v & ~pants_v & ~feet_v
skin_mask = neighbours(exposed)[body_faces].any(axis=1)
skin_faces = body_faces[skin_mask]

# ------------------------------------------------------------------ cloth layers
class Layer:
    """A displaced copy of part of the body surface."""
    def __init__(self, name, quads):
        self.name = name
        self.src = np.unique(quads)
        remap = -np.ones(len(P), dtype=np.int64); remap[self.src] = np.arange(len(self.src))
        self.q = remap[quads]
        self.pos = P[self.src].copy()
        self.col = np.ones((len(self.src), 3))
        n = len(self.src)
        e = np.concatenate([self.q[:, [0, 1]], self.q[:, [1, 2]], self.q[:, [2, 3]], self.q[:, [3, 0]]])
        e = e[e[:, 0] != e[:, 1]]
        key = np.sort(e, axis=1)
        uniq, cnt = np.unique(key, axis=0, return_counts=True)
        self.edges = uniq
        A = sparse.coo_matrix((np.ones(len(uniq)), (uniq[:, 0], uniq[:, 1])), shape=(n, n)).tocsr()
        self.A = A + A.T
        bnd = uniq[cnt == 1]
        self.is_bnd = np.zeros(n, dtype=bool); self.is_bnd[bnd.ravel()] = True
        Bm = sparse.coo_matrix((np.ones(len(bnd)), (bnd[:, 0], bnd[:, 1])), shape=(n, n)).tocsr()
        self.Bm = Bm + Bm.T

    def _step(self, lam, rim):
        avg = (self.A @ self.pos) / self._deg[:, None]
        inner = ~self.is_bnd
        self.pos[inner] += lam * (avg[inner] - self.pos[inner])
        if rim:
            bavg = (self.Bm @ self.pos) / self._bdeg[:, None]
            self.pos[self.is_bnd] += lam * (bavg[self.is_bnd] - self.pos[self.is_bnd])

    def smooth(self, iters, lam=0.5, rim_iters=0, mu=None):
        """Laplacian smoothing; with mu (negative) it is Taubin smoothing, which does not shrink the shape.
        Open edges (hems) are only ever smoothed along themselves."""
        deg = np.asarray(self.A.sum(axis=1)).ravel(); deg[deg == 0] = 1
        bdeg = np.asarray(self.Bm.sum(axis=1)).ravel(); bdeg[bdeg == 0] = 1
        self._deg, self._bdeg = deg, bdeg
        for i in range(iters):
            self._step(lam, i < rim_iters)
            if mu is not None:
                self._step(mu, i < rim_iters)

    def keep_outside(self, dmin):
        d = ((self.pos - P[self.src]) * N[self.src]).sum(axis=1)
        push = np.maximum(0, dmin - d)
        self.pos += N[self.src] * push[:, None]

    def normals(self, soften=0):
        """Vertex normals; `soften` averages them with their neighbours that many times. The body has
        patches of very small faces (chest, navel) whose normals are noisy once cloth is built on them."""
        n = vertex_normals(self.pos, self.q, len(self.src))
        deg = np.asarray(self.A.sum(axis=1)).ravel(); deg[deg == 0] = 1
        for _ in range(soften):
            n = 0.5 * n + 0.5 * (self.A @ n) / deg[:, None]
            n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
        return n

    def blur(self, mask, sigma, iters=1):
        """Average positions over a physical radius (not over mesh neighbours), so patches of very dense
        mesh are smoothed as hard as everything else. Only surfaces facing the same way are mixed."""
        ids = np.where(mask & ~self.is_bnd)[0]
        for _ in range(iters):
            n = self.normals(soften=2)
            tree = cKDTree(self.pos)
            near = tree.query_ball_point(self.pos[ids], 2.5 * sigma)
            out = self.pos.copy()
            for i, nb in zip(ids, near):
                nb = np.array(nb)
                w = np.exp(-((self.pos[nb] - self.pos[i]) ** 2).sum(axis=1) / (2 * sigma * sigma)) * np.clip(n[nb] @ n[i], 0, 1) ** 2
                out[i] = (self.pos[nb] * w[:, None]).sum(axis=0) / w.sum()
            self.pos = out

    def wide_normals(self, mask, sigma):
        """Normals averaged over a physical radius where `mask` is set (see blur)."""
        n = self.normals(soften=4)
        ids = np.where(mask)[0]
        tree = cKDTree(self.pos)
        near = tree.query_ball_point(self.pos[ids], 2.5 * sigma)
        out = n.copy()
        for i, nb in zip(ids, near):
            nb = np.array(nb)
            w = np.exp(-((self.pos[nb] - self.pos[i]) ** 2).sum(axis=1) / (2 * sigma * sigma)) * np.clip(n[nb] @ n[i], 0, 1) ** 2
            v = (n[nb] * w[:, None]).sum(axis=0)
            out[i] = v / max(1e-9, np.linalg.norm(v))
        return out

    def dist_from(self, mask):
        """Distance along the surface from the masked vertices."""
        from scipy.sparse.csgraph import dijkstra
        e = self.edges
        w = np.linalg.norm(self.pos[e[:, 0]] - self.pos[e[:, 1]], axis=1)
        G = sparse.coo_matrix((w, (e[:, 0], e[:, 1])), shape=(len(self.src), len(self.src))).tocsr()
        src = np.where(mask)[0]
        if not len(src):
            return np.full(len(self.src), 1e9)
        return dijkstra(G, directed=False, indices=src, min_only=True)


def radial(pos, A, Bp):
    """Closest point on segment AB, the radial unit vector and the radius for each position."""
    ab = Bp - A
    t = np.clip(((pos - A) @ ab) / np.dot(ab, ab), 0, 1)
    c = A + t[:, None] * ab
    r = pos - c
    r -= np.outer(r @ norm(ab), norm(ab))
    l = np.linalg.norm(r, axis=1)
    return t, r / np.maximum(l, 1e-9)[:, None], l

# ---- shirt (with its trim faces)
shirt = Layer('shirt', faces_in(shirt_v))
sv = shirt.src
off = np.where(P[sv, 1] < Y_WAIST + 0.03, 0.019, 0.012)
# the cloth is built on a smoothed copy of the body, so chest and stomach detail does not print through
shirt.smooth(80, 0.6, rim_iters=80, mu=-0.62)
ref_s, refn_s = shirt.pos.copy(), shirt.normals(soften=10)
shirt.pos = ref_s + refn_s * off[:, None]
# drape: below the chest the cloth hangs from the widest point above it
torso_part = ~is_arm[sv]
zc = P[sv][torso_part][:, 2].mean()
Y_CHEST = J['LeftArm'][1] - 0.04
NTH, DY = 64, 0.012
ys = np.arange(Y_SHIRT_HEM - 0.03, Y_CHEST + DY, DY)
grid = np.zeros((len(ys), NTH))
th = np.arctan2(shirt.pos[:, 2] - zc, shirt.pos[:, 0])
rr = np.hypot(shirt.pos[:, 0], shirt.pos[:, 2] - zc)
ti = np.floor((th + np.pi) / (2 * np.pi) * NTH).astype(int) % NTH
yi = np.clip(np.round((shirt.pos[:, 1] - ys[0]) / DY).astype(int), 0, len(ys) - 1)
sel = torso_part & (shirt.pos[:, 1] < Y_CHEST + DY)
np.maximum.at(grid, (yi[sel], ti[sel]), rr[sel])
for k in range(len(ys)):                                      # fill empty cells around the ring
    row = grid[k]
    if (row > 0).any():
        good = np.where(row > 0)[0]
        grid[k] = np.interp(np.arange(NTH), np.concatenate([good - NTH, good, good + NTH]), np.tile(row[good], 3))
    elif k > 0:
        grid[k] = grid[k - 1]
TAPER = 0.22                                                  # how fast the cloth may come back in below a bulge
hang = grid.copy()
for k in range(len(ys) - 2, -1, -1):
    hang[k] = np.maximum(grid[k], hang[k + 1] - TAPER * DY)
for _ in range(6):                                            # a smooth surface, not a staircase of cells
    hang = (np.roll(hang, 1, axis=1) + 2 * hang + np.roll(hang, -1, axis=1)) / 4
    hang[1:-1] = (hang[:-2] + 2 * hang[1:-1] + hang[2:]) / 4
fy = np.clip((shirt.pos[:, 1] - ys[0]) / DY, 0, len(ys) - 1.001)
k0 = np.floor(fy).astype(int); fk = fy - k0
ft = (th + np.pi) / (2 * np.pi) * NTH - 0.5
t0 = np.floor(ft).astype(int); ftt = ft - t0
g = lambda k, t: hang[k, t % NTH]
target = (g(k0, t0) * (1 - ftt) + g(k0, t0 + 1) * ftt) * (1 - fk) + (g(k0 + 1, t0) * (1 - ftt) + g(k0 + 1, t0 + 1) * ftt) * fk
gain = 0.95 * smoothstep(Y_CHEST + DY, Y_CHEST - 0.05, shirt.pos[:, 1]) * torso_part
grow = np.maximum(0, target - rr) * gain
shirt.pos[:, 0] += grow * np.cos(th); shirt.pos[:, 2] += grow * np.sin(th)
# sleeves open out towards the hem
for side in ('Left', 'Right'):
    t, rd, r = radial(shirt.pos, J[side + 'Arm'], J[side + 'ForeArm'])
    u = u_arm[side][sv]
    want = np.maximum(r, 0.060 * S * smoothstep(0.12, 0.6, u) + r * (1 - smoothstep(0.12, 0.6, u)))
    blend = np.clip((w_arm[side][sv] - 0.3) / 0.4, 0, 1)
    shirt.pos += rd * ((want - r) * blend)[:, None]
# settle: smooth, then push back out, a few times; over the trousers the shirt stays further out
min_off = 0.008 + 0.011 * smoothstep(Y_WAIST + 0.07, Y_WAIST + 0.01, P[sv, 1]) * (~is_arm[sv])
for _ in range(8):
    shirt.smooth(5, 0.5, rim_iters=5)
    d = ((shirt.pos - ref_s) * refn_s).sum(axis=1)
    shirt.pos += refn_s * np.maximum(0, min_off - d)[:, None]
shirt.blur(~is_arm[sv], 0.013, iters=2)
# trim: a band around the neck opening and around each sleeve hem
rim = shirt.is_bnd
_neck_rim = rim & (neck_r[sv] < 0.13) & (P[sv, 1] > J['Neck'][1] - 0.12) & ~is_arm[sv]
_bd = np.asarray(shirt.Bm.sum(axis=1)).ravel(); _bd[_bd == 0] = 1
for _ in range(14):
    bavg = (shirt.Bm @ shirt.pos) / _bd[:, None]
    shirt.pos[_neck_rim] += 0.5 * (bavg[_neck_rim] - shirt.pos[_neck_rim])
shirt.smooth(3, 0.5)
d = ((shirt.pos - ref_s) * refn_s).sum(axis=1)
shirt.pos += refn_s * np.maximum(0, min_off - d)[:, None]
collar_rim = rim & (neck_r[sv] < 0.13) & (P[sv, 1] > J['Neck'][1] - 0.12) & ~is_arm[sv]
cuff_rim = rim & is_arm[sv]
shirt_trim = cuff_rim[shirt.q].any(axis=1)
# a low stand-up collar: a strip rising from the neck opening, with an inside face so it is not paper thin
col_pos, col_src, col_quads = [], [], []
cmap = {}
nrm_s = shirt.normals()
def cvert(i):
    if i not in cmap:
        up = norm([0, 1, 0.12])
        out_ = norm([shirt.pos[i][0], 0, shirt.pos[i][2] - NECK_Z])
        cmap[i] = len(col_pos)
        # a ribbed crew neck: it leans in to lie against the neck instead of standing away from it
        col_pos.append(shirt.pos[i] + up * 0.017 - out_ * 0.013); col_src.append(shirt.src[i])
        cmap[(i, 'b')] = len(col_pos)
        col_pos.append(shirt.pos[i] - out_ * 0.001); col_src.append(shirt.src[i])
    return cmap[i], cmap[(i, 'b')]
rim_set = set(np.where(collar_rim)[0])
for q in shirt.q:
    for k in range(4):
        a_, b_ = q[k], q[(k + 1) % 4]
        if a_ in rim_set and b_ in rim_set and a_ != b_ and shirt.Bm[a_, b_] > 0:
            ta, ba = cvert(a_); tb, bb = cvert(b_)
            col_quads.append([bb, ba, ta, tb])            # outside
            col_quads.append([ba, bb, tb, ta])            # inside
col_pos = np.array(col_pos); col_src = np.array(col_src); col_quads = np.array(col_quads)
# even out the top edge of the collar along its loop
rim_ids = [i for i in cmap if not isinstance(i, tuple)]
tops = np.array([cmap[i] for i in rim_ids])
nb_ = [[cmap[j] for j in shirt.Bm[i].indices if j in cmap] for i in rim_ids]
for _ in range(10):
    newp = col_pos.copy()
    for t, nbs in zip(tops, nb_):
        if len(nbs) >= 2:
            newp[t] = 0.5 * col_pos[t] + 0.5 * np.mean(col_pos[nbs], axis=0)
    col_pos = newp

def tri(q, pos):
    """Quads to triangles along the shorter diagonal."""
    a, b, c, d = q[:, 0], q[:, 1], q[:, 2], q[:, 3]
    d1 = np.linalg.norm(pos[a] - pos[c], axis=1); d2 = np.linalg.norm(pos[b] - pos[d], axis=1)
    t1 = np.where((d1 <= d2)[:, None], np.stack([a, b, c], 1), np.stack([a, b, d], 1))
    t2 = np.where((d1 <= d2)[:, None], np.stack([a, c, d], 1), np.stack([b, c, d], 1))
    t = np.concatenate([t1, t2])
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]

# ---- name and number panel: a small grid laid on the back of the shirt and skinned like the cloth under it
shirt_n = shirt.wide_normals(~is_arm[sv] & ~shirt.is_bnd, 0.009)
st = tri(shirt.q, shirt.pos)
sp0, sp1, sp2 = shirt.pos[st[:, 0]], shirt.pos[st[:, 1]], shirt.pos[st[:, 2]]
def hit_back(x, yy):
    """First point of the shirt met by a ray travelling forwards from behind the player."""
    o = np.array([x, yy, -1.0]); dv = np.array([0, 0, 1.0])
    e1, e2 = sp1 - sp0, sp2 - sp0
    pvec = np.cross(dv, e2); det = (e1 * pvec).sum(axis=1)
    ok = np.abs(det) > 1e-12
    inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
    tv = o - sp0; u = (tv * pvec).sum(axis=1) * inv
    qv = np.cross(tv, e1); v = (qv @ dv) * inv
    t = (e2 * qv).sum(axis=1) * inv
    h = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)
    k = np.where(h)[0][np.argmin(t[h])]
    return k, 1 - u[k] - v[k], u[k], v[k]
PN_X, PN_Y = 9, 11
PAN_TOP = J['Neck'][1] - 0.085
px_ = np.linspace(0.122, -0.122, PN_X)                       # seen from behind, his left is on the left
py_ = np.linspace(PAN_TOP, PAN_TOP - 0.25, PN_Y)
pan_pos, pan_nrm, pan_w, pan_uv, pan_quads = [], [], [], [], []
for j, yy in enumerate(py_):
    for i, xx in enumerate(px_):
        k, b0, b1, b2 = hit_back(xx, yy)
        ids = st[k]
        n = norm(shirt_n[ids[0]] * b0 + shirt_n[ids[1]] * b1 + shirt_n[ids[2]] * b2)
        pan_pos.append(shirt.pos[ids[0]] * b0 + shirt.pos[ids[1]] * b1 + shirt.pos[ids[2]] * b2 + n * 0.0025)
        pan_nrm.append(n)
        pan_w.append(W[shirt.src[ids[0]]] * b0 + W[shirt.src[ids[1]]] * b1 + W[shirt.src[ids[2]]] * b2)
        pan_uv.append((i / (PN_X - 1), j / (PN_Y - 1)))        # glTF: v runs down the image
for j in range(PN_Y - 1):
    for i in range(PN_X - 1):
        a_ = j * PN_X + i
        pan_quads.append([a_, a_ + 1, a_ + PN_X + 1, a_ + PN_X])
pan_pos = np.array(pan_pos); pan_nrm = np.array(pan_nrm); pan_w = np.array(pan_w); pan_uv = np.array(pan_uv); pan_quads = np.array(pan_quads)
if (vertex_normals(pan_pos, pan_quads) * pan_nrm).sum() < 0:
    pan_quads = pan_quads[:, ::-1]

# ---- long-sleeve extension (a tighter layer that runs down to the wrist)
sleeve = Layer('sleeve', faces_in(sleeve_v))
sleeve.smooth(8, 0.5, rim_iters=8, mu=-0.53)
sleeve.pos = sleeve.pos + sleeve.normals(soften=6) * 0.005
sleeve.keep_outside(0.003)

# ---- trousers
pants = Layer('pants', faces_in(pants_v))
pv = pants.src
pants.smooth(60, 0.6, rim_iters=60, mu=-0.62)
ref_p, refn_p = pants.pos.copy(), pants.normals(soften=10)
pants.pos = ref_p + refn_p * 0.010
prof_s = np.array([0.0, 0.10, 0.30, 0.50, 0.75, 1.0])
prof_r = np.array([0.0, 0.097, 0.093, 0.083, 0.076, 0.071]) * S
for side in ('Left', 'Right'):
    H, K, A = J[side + 'UpLeg'], J[side + 'Leg'], J[side + 'Foot']
    lower = W[pv, bi[side + 'Leg']] + w_foot[side][pv] > W[pv, bi[side + 'UpLeg']]
    for seg_lower, (a, b) in ((False, (H, K)), (True, (K, A))):
        m = (lower == seg_lower) & (w_leg[side][pv] > 0.5)
        t, rd, r = radial(pants.pos[m], a, b)
        s = (0.5 if seg_lower else 0.0) + 0.5 * t
        want = np.maximum(r, np.interp(s, prof_s, prof_r))
        pants.pos[m] += rd * (want - r)[:, None]
for _ in range(4):
    pants.smooth(3, 0.5, rim_iters=3, mu=-0.53)
    d = ((pants.pos - ref_p) * refn_p).sum(axis=1)
    pants.pos += refn_p * np.maximum(0, 0.007 - d)[:, None]

pants.blur(P[pv, 1] > J['LeftUpLeg'][1] - 0.16, 0.012, iters=2)

# ---- socks (hidden under the trouser hem) and procedural shoes
sock = Layer('sock', faces_in(sock_v))
sock.pos = P[sock.src] + N[sock.src] * 0.003

shoe_pos, shoe_col, shoe_w, shoe_quads = [], [], [], []
for side in ('Left', 'Right'):
    A, Tb = J[side + 'Foot'], J[side + 'ToeBase']
    fv = np.where(bodyv & (w_leg[side] > 0.5) & (y < A[1] + 0.012))[0]
    O = np.array([A[0], 0, A[2]])
    toe = TAIL[side + 'ToeBase']
    f = norm([toe[0] - A[0], 0, toe[2] - A[2]])
    sdir = np.array([f[2], 0, -f[0]])
    a = (P[fv] - O) @ f; b = (P[fv] - O) @ sdir; hgt = P[fv, 1]
    a0, a1 = a.min() - 0.010, a.max() + 0.014
    NS, M = 18, 16
    st = np.linspace(a0, a1, NS)
    sec = []
    for ai in st:
        win = np.abs(a - np.clip(ai, a.min() + 0.012, a.max() - 0.012)) < 0.016
        lo, hi = b[win].min() - 0.007, b[win].max() + 0.007
        top = min(hgt[win].max() + 0.008, A[1] + 0.016)
        sec.append((lo, hi, top))
    sec = np.array(sec)
    for k in range(2):                                        # smooth the outline along the foot
        sec[1:-1] = (sec[:-2] + 2 * sec[1:-1] + sec[2:]) / 4
    ball_a = (Tb - O) @ f
    ring = []
    shrink = np.ones(NS); shrink[0] = 0.55; shrink[1] = 0.86; shrink[-1] = 0.5; shrink[-2] = 0.84
    for k, ai in enumerate(st):
        lo, hi, top = sec[k]
        cb, hw, hh = (lo + hi) / 2, (hi - lo) / 2 * shrink[k], top / 2
        row = []
        for j in range(M):
            ph = 2 * np.pi * j / M
            cs, sn = np.cos(ph), np.sin(ph)
            ex = 2 / (2.4 if sn > 0 else 6.0)
            bb = cb + hw * np.sign(cs) * abs(cs) ** ex
            yy = hh + hh * (1 if sn > 0 else 1) * np.sign(sn) * abs(sn) ** ex
            if k in (0, NS - 1):
                yy = hh + (yy - hh) * 0.72
            row.append(len(shoe_pos))
            shoe_pos.append(O + f * ai + sdir * bb + np.array([0, yy, 0]))
            shoe_col.append((0.30, 0.30, 0.31) if yy < 0.016 else (1, 1, 1))
            wt = np.zeros(NB); k_toe = np.clip((ai - (ball_a - 0.02)) / 0.04, 0, 1)
            wt[bi[side + 'Foot']] = 1 - k_toe; wt[bi[side + 'ToeBase']] = k_toe
            shoe_w.append(wt)
        ring.append(row)
    flip = side == 'Right'
    for k in range(NS - 1):
        for j in range(M):
            q = [ring[k][j], ring[k + 1][j], ring[k + 1][(j + 1) % M], ring[k][(j + 1) % M]]
            shoe_quads.append(q[::-1] if flip else q)
    for k, sgn in ((0, 1), (NS - 1, -1)):                    # close the heel and the toe
        c = len(shoe_pos)
        shoe_pos.append(np.mean([shoe_pos[i] for i in ring[k]], axis=0) + f * (-0.004 if k == 0 else 0.004))
        shoe_col.append((1, 1, 1)); shoe_w.append(shoe_w[ring[k][0]])
        for j in range(M):
            q = [c, ring[k][j], ring[k][(j + 1) % M], c] if sgn > 0 else [c, ring[k][(j + 1) % M], ring[k][j], c]
            shoe_quads.append(q[::-1] if flip else q)
shoe_pos = np.array(shoe_pos); shoe_col = np.array(shoe_col); shoe_w = np.array(shoe_w); shoe_quads = np.array(shoe_quads)
# make sure the shoe faces point outwards
sn_ = vertex_normals(shoe_pos, shoe_quads)
cen = shoe_pos.mean(axis=0)
half = len(shoe_pos) // 2
for sl in (slice(0, half), slice(half, None)):
    c = shoe_pos[sl].mean(axis=0)
    if ((shoe_pos[sl] - c) * sn_[sl]).sum() < 0:
        m = (shoe_quads < half).all(axis=1) if sl.start == 0 else (shoe_quads >= half).all(axis=1)
        shoe_quads[m] = shoe_quads[m][:, ::-1]

# ---- gloves: the hands again, padded on the back
glove = Layer('gloves', faces_in(glove_v))
gv = glove.src
goff = np.full(len(gv), 0.004)
for side, sg in (('Left', 1.0), ('Right', -1.0)):
    Wr, M1 = J[side + 'Hand'], J[side + 'HandMiddle1']
    I1, P1 = J[side + 'HandIndex1'], J[side + 'HandPinky1']
    palm = sg * np.cross(norm(M1 - Wr), norm(I1 - P1))
    m = w_arm[side][gv] > 0.5
    back = np.clip(-(N[gv] @ palm), 0, 1)
    goff[m] = 0.0035 + 0.0065 * back[m]
glove.pos = P[gv] + N[gv] * goff[:, None]
for side in ('Left', 'Right'):                                # a cuff around the wrist
    m = (w_arm[side][gv] > 0.5) & (u_arm[side][gv] > 1.78) & (w_hand[side][gv] < 0.5)
    t, rd, r = radial(glove.pos[m], J[side + 'ForeArm'], J[side + 'Hand'])
    glove.pos[m] += rd * np.maximum(0, 0.040 * S - r)[:, None]
glove.smooth(2, 0.35)
glove.keep_outside(0.003)

# ------------------------------------------------------------------ skin colours: hair, brows, lips
skin = Layer('skin', skin_faces)
kv = skin.src
skin_n = N[kv]
col = np.ones((len(kv), 3))
headv = w_head[kv] > 0.5
eye_c = P[base.groups['helper-l-eye']].mean(axis=0)
EYE_Y = eye_c[1]
uv = np.zeros((len(P), 2))
bf_uv = base.face_uv[base.face_group == 'body']
uv[body_faces.ravel()] = base.vt[bf_uv.ravel()]
def mask(name):
    im = np.asarray(Image.open(os.path.join(DATA, 'textures', name)).convert('L'), dtype=np.float64) / 255
    h, w = im.shape
    px = np.clip((uv[kv, 0] * w).astype(int), 0, w - 1); py = np.clip(((1 - uv[kv, 1]) * h).astype(int), 0, h - 1)
    return im[py, px]
lips = mask('mpfb_lips.jpg') * headv
ears = mask('mpfb_ears.jpg') * headv
earv = P[kv][(ears > 0.5) & (P[kv, 0] > 0)]
EAR_Z0, EAR_Z1, EAR_TOP = earv[:, 2].min(), earv[:, 2].max(), earv[:, 1].max()
# hairline: a height that depends on how far back on the head we are
kz = np.array([EAR_Z0 - 0.045, EAR_Z0 - 0.004, EAR_Z0, EAR_Z1 + 0.004, EAR_Z1 + 0.022, EAR_Z1 + 0.042, 9.0])
ky = np.array([EYE_Y - 0.098, EYE_Y - 0.035, EAR_TOP + 0.004, EAR_TOP + 0.004, EYE_Y + 0.030, EYE_Y + 0.066, EYE_Y + 0.066])
hx, hy_, hz = P[kv, 0], P[kv, 1], P[kv, 2]
line = np.interp(hz, kz, ky)
hair_f = smoothstep(-0.005, 0.005, hy_ - line) * ((w_head[kv] + W[kv, bi['Neck']]) > 0.5) * (1 - np.clip(ears * 2, 0, 1))
# brows: a soft arc on the ridge above each eye
ax_ = np.abs(hx)
arc = EYE_Y + 0.0195 + 0.004 * (1 - ((ax_ - 0.034) / 0.024) ** 2)
brow = (1 - smoothstep(0.0030, 0.0075, np.abs(hy_ - arc))) * (ax_ > 0.008) * (ax_ < 0.058) * (hz > eye_c[2] - 0.01) * headv
lids = mask('mpfb_eyelids.jpg') * headv
INFO = dict(hair=int((hair_f > 0.5).sum()), lips=int((lips > 0.5).sum()), brow=int((brow > 0.5).sum()), eye=[round(float(x), 3) for x in eye_c],
            neck=[round(float(NECK_Z), 3), round(float(NECK_R), 3)], collar_y=round(float(C0[1]), 3))
HAIR, LIPS, BROW, LIDS = np.array([0.15, 0.12, 0.11]), np.array([0.82, 0.58, 0.56]), np.array([0.32, 0.26, 0.23]), np.array([0.86, 0.80, 0.78])
# living skin is not one colour: blood shows in the cheeks, nose, ears and knuckles, the eye sockets sit darker
def blob(cx, cy, cz, sig):
    d2 = (np.abs(hx) - cx) ** 2 + (hy_ - cy) ** 2 + ((hz - cz) * 0.6) ** 2
    return np.exp(-d2 / (2 * sig * sig))
face_z = P[kv][headv][:, 2].max()
mouth0 = P[kv][lips > 0.5].mean(axis=0)
flush = np.clip(0.9 * blob(0.046, EYE_Y - 0.038, face_z - 0.03, 0.019) + 0.8 * blob(0.0, EYE_Y - 0.034, face_z, 0.013) + 0.75 * ears
                + 0.35 * blob(0.0, mouth0[1] - 0.035, face_z - 0.02, 0.016), 0, 1) * headv
hand_w = wsum('LeftHand', 'RightHand')[kv] if False else np.zeros(len(kv))
for side in ('Left', 'Right'):
    for n in order:
        if n.startswith(side + 'Hand'):
            hand_w = hand_w + W[kv, bi[n]]
flush = np.maximum(flush, 0.35 * np.clip(hand_w, 0, 1))
socket = blob(eye_c[0], EYE_Y - 0.004, eye_c[2], 0.014) * headv
nails = mask('mpfb_fingernails.jpg')
PHOTO = OPT.get('photo', '1') == '1'                          # the skin photograph already has lips, brows and colour in the cheeks
if PHOTO:
    hk = 0.62 * hair_f[:, None]
    col = col * (1 - hk) + (col * np.array([0.42, 0.38, 0.36])) * hk         # cropped hair, a shade darker than the photograph's
    col = col * (1 - 0.35 * brow[:, None]) + (col * BROW) * 0.35 * brow[:, None]
else:
    col = col * (1 - flush[:, None] * np.array([0.0, 0.10, 0.11]))
    col = col * (1 - socket[:, None] * np.array([0.13, 0.15, 0.14]))
    col = col * (1 - nails[:, None]) + (col * np.array([1.0, 0.93, 0.90])) * nails[:, None]
    col = col * (1 - hair_f[:, None]) + HAIR * hair_f[:, None]
    col = col * (1 - lips[:, None]) + (col * LIPS) * lips[:, None]
    col = col * (1 - lids[:, None]) + (col * LIDS) * lids[:, None]
    col = col * (1 - brow[:, None]) + (col * BROW) * brow[:, None]
skin.col = col
# beard: how readily each part of the face grows one (1 = moustache and chin, lower = jaw, cheeks, sideburns, throat).
# The game shows everything above a per-player level, so one map gives clean-shaven, goatee, short and full beards.
mouth = P[kv][lips > 0.5].mean(axis=0)
dy = hy_ - mouth[1]
front = (hz > EAR_Z1 - 0.012) & ((w_head[kv] + W[kv, bi['Neck']]) > 0.5) & (lips < 0.3)
beard = np.zeros(len(kv))
side = np.clip(0.78 - 0.38 * smoothstep(-0.03, 0.03, dy), 0, 1) * (dy < 0.034) * (dy > -0.075)
beard = np.maximum(beard, side)
burn = (hz < EAR_Z1 + 0.025) & (hy_ < EYE_Y - 0.012) & (dy >= 0.0)
beard = np.maximum(beard, 0.42 * burn)
throat = 0.55 * (1 - smoothstep(-0.115, -0.075, -dy * -1 if False else dy) * 0) * (dy <= -0.075) * (1 - smoothstep(0.075, 0.12, -dy))
beard = np.maximum(beard, throat)
mous = (dy > 0.005) & (dy < 0.021) & (np.abs(hx) < 0.029)
chin = (dy < -0.006) & (dy > -0.07) & (np.abs(hx) < 0.022)
beard = np.where(mous, 1.0, beard); beard = np.where(chin, np.maximum(beard, 0.95), beard)
beard *= front * (1 - hair_f) * (1 - smoothstep(0.3, 0.6, lips))
INFO['beard'] = int((beard > 0.3).sum())

# ---- eyes
eye_layers = []
for gname in ('helper-l-eye', 'helper-r-eye'):
    q = base.faces[base.face_group == gname]
    L = Layer(gname, q)
    c = L.pos.mean(axis=0)
    dirs = (L.pos - c); dirs /= np.linalg.norm(dirs, axis=1, keepdims=True)
    ang = np.degrees(np.arccos(np.clip(dirs[:, 2], -1, 1)))
    L.col = np.where(ang[:, None] < 13, [[0.03, 0.03, 0.03]], np.where(ang[:, None] < 30, [[0.22, 0.13, 0.07]], [[0.93, 0.92, 0.90]]))
    L.head_only = True
    eye_layers.append(L)

# ------------------------------------------------------------------ assemble
PRIMS = ['skin', 'shirt', 'trim', 'sleeve', 'pants', 'shoes', 'gloves', 'eyes', 'number']
MATS = {'skin': [0.78, 0.57, 0.44], 'shirt': [0.05, 0.36, 0.2], 'trim': [0.79, 0.92, 0.42], 'sleeve': [0.05, 0.36, 0.2], 'pants': [0.05, 0.33, 0.18],
        'shoes': [0.95, 0.95, 0.93], 'gloves': [0.94, 0.93, 0.89], 'eyes': [1, 1, 1], 'number': [0.79, 0.92, 0.42]}
pos_all, nrm_all, col_all, w_all, uv_all, src_all = [], [], [], [], [], []
tris = {p: [] for p in PRIMS}
cursor = 0

def cavity(pos, nrm, quads_by_prim):
    """Light does not get into folds and creases: darken each vertex by how far it sits below its neighbours."""
    qs = [q for q in quads_by_prim.values() if len(q)]
    n = len(pos)
    if not qs or 'eyes' in quads_by_prim or 'number' in quads_by_prim:
        return np.ones(n)
    q = np.concatenate(qs)
    e = np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]])
    e = e[e[:, 0] != e[:, 1]]
    e = np.concatenate([e, e[:, ::-1]])
    A = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr()
    A.data[:] = 1
    deg = np.asarray(A.sum(axis=1)).ravel(); deg[deg == 0] = 1
    out = np.zeros(n)
    cur = pos
    for ring, wgt in ((1, 0.5), (2, 0.3), (4, 0.2)):              # a few scales: creases, then broader hollows
        m = pos
        for _ in range(ring):
            m = (A @ m) / deg[:, None]
        L = np.linalg.norm(m - pos, axis=1).mean() + 1e-9
        out += wgt * np.clip(((m - pos) * nrm).sum(axis=1) / (2.2 * L), 0, 1)
    out = (A @ out) / deg * 0.5 + out * 0.5
    return 1 - 0.42 * smoothstep(0.06, 0.8, out)

def emit(pos, nrm, colr, wts, quads_by_prim, uvs=None, src=None, cav=True):
    global cursor
    if src is None:                                           # no body vertex of its own: follow the nearest one
        src = cKDTree(P[:B]).query(pos)[1]
    src_all.append(np.asarray(src, dtype=np.int64))
    if cav:
        colr = np.asarray(colr, dtype=np.float64) * cavity(pos, nrm, quads_by_prim)[:, None]
    pos_all.append(pos); nrm_all.append(nrm); col_all.append(colr); w_all.append(wts)
    uv_all.append(uvs if uvs is not None else np.zeros((len(pos), 2)))
    for prim, q in quads_by_prim.items():
        if len(q):
            tris[prim].append(tri(q, pos) + cursor)
    cursor += len(pos)

# the skin carries the body's own texture coordinates, so a vertex on a seam of the unwrap becomes two
sk_col = skin.col * cavity(skin.pos, skin_n, {'skin': skin.q})[:, None]
sk_uv_i = base.face_uv[base.face_group == 'body'][skin_mask]
pairs, inv = np.unique(np.stack([skin.q.ravel(), sk_uv_i.ravel()], axis=1), axis=0, return_inverse=True)
sv = pairs[:, 0]
sk_uv = base.vt[pairs[:, 1]].copy(); sk_uv[:, 1] = 1 - sk_uv[:, 1]
beard = beard[sv]
N_SKIN = len(sv)
emit(skin.pos[sv], skin_n[sv], sk_col[sv], W[skin.src][sv], {'skin': inv.reshape(-1, 4)}, uvs=sk_uv, src=skin.src[sv], cav=False)
emit(shirt.pos, shirt_n, shirt.col, W[shirt.src], {'shirt': shirt.q[~shirt_trim], 'trim': shirt.q[shirt_trim]}, src=shirt.src)
if len(col_quads):
    # two sets of vertices so the outside and the inside get their own normals
    n_out = vertex_normals(col_pos, col_quads[0::2]); n_in = vertex_normals(col_pos, col_quads[1::2])
    emit(col_pos, n_out, np.ones((len(col_pos), 3)), W[col_src], {'trim': col_quads[0::2]}, src=col_src)
    emit(col_pos, n_in, np.full((len(col_pos), 3), 0.8), W[col_src], {'trim': col_quads[1::2]}, src=col_src)
emit(sleeve.pos, sleeve.normals(soften=2), sleeve.col, W[sleeve.src], {'sleeve': sleeve.q}, src=sleeve.src)
emit(pants.pos, pants.wide_normals((P[pv, 1] > J['LeftUpLeg'][1] - 0.16) & ~pants.is_bnd, 0.009), pants.col, W[pants.src], {'pants': pants.q}, src=pants.src)
emit(sock.pos, sock.normals(), sock.col, W[sock.src], {'shoes': sock.q}, src=sock.src)
emit(shoe_pos, vertex_normals(shoe_pos, shoe_quads), shoe_col, shoe_w, {'shoes': shoe_quads})
emit(glove.pos, glove.normals(), glove.col, W[glove.src], {'gloves': glove.q}, src=glove.src)
for L in eye_layers:
    wts = np.zeros((len(L.src), NB)); wts[:, bi['Head']] = 1
    emit(L.pos, L.normals(), L.col, wts, {'eyes': L.q}, src=L.src)
emit(pan_pos, pan_nrm, np.ones((len(pan_pos), 3)), pan_w, {'number': pan_quads}, uvs=pan_uv)

SRC = np.concatenate(src_all)
POS = np.concatenate(pos_all); NRM = np.concatenate(nrm_all); COL = np.concatenate(col_all); WT = np.concatenate(w_all)
UVS = np.round(np.clip(np.concatenate(uv_all), 0, 1) * 65535).astype(np.uint16)
bad = np.linalg.norm(NRM, axis=1) < 0.5
NRM[bad] = [0, 1, 0]
# four strongest influences per vertex, as bytes that add up to exactly 255
top = np.argsort(-WT, axis=1)[:, :4]
tw = np.take_along_axis(WT, top, axis=1)
tw /= tw.sum(axis=1, keepdims=True)
wb = np.floor(tw * 255).astype(np.int64)
wb[:, 0] += 255 - wb.sum(axis=1)
top[wb == 0] = 0
JN = top.astype(np.uint8); WB = wb.astype(np.uint8)
ALPHA = np.ones(len(COL)); ALPHA[:N_SKIN] = 1 - 0.9 * beard      # the beard map rides in the colour's alpha
COLB = np.concatenate([np.clip(np.round(COL * 255), 0, 255), np.round(ALPHA * 255)[:, None]], axis=1).astype(np.uint8)

# ------------------------------------------------------------------ write
g = glbmod.Glb()
a_pos = g.accessor(POS, glbmod.FLOAT, 'VEC3', target=34962, minmax=True)
a_nrm = g.accessor(NRM, glbmod.FLOAT, 'VEC3', target=34962)
a_col = g.accessor(COLB, glbmod.UBYTE, 'VEC4', normalized=True, target=34962)
a_jnt = g.accessor(JN, glbmod.UBYTE, 'VEC4', target=34962)
a_wgt = g.accessor(WB, glbmod.UBYTE, 'VEC4', normalized=True, target=34962)
a_uv = g.accessor(UVS, glbmod.USHORT, 'VEC2', normalized=True, target=34962)
big = len(POS) > 65535
prims, mats = [], []
for p in PRIMS:
    if not tris[p]:
        continue
    t = np.concatenate(tris[p]).ravel()
    a_idx = g.accessor(t, glbmod.UINT if big else glbmod.USHORT, 'SCALAR', target=34963)
    mats.append({'name': p, 'pbrMetallicRoughness': {'baseColorFactor': MATS[p] + [1], 'metallicFactor': 0, 'roughnessFactor': 0.6 if p in ('skin', 'eyes') else 0.9}})
    prims.append({'attributes': {'POSITION': a_pos, 'NORMAL': a_nrm, 'TEXCOORD_0': a_uv, 'COLOR_0': a_col, 'JOINTS_0': a_jnt, 'WEIGHTS_0': a_wgt}, 'indices': a_idx, 'material': len(mats) - 1, 'mode': 4})

END_NAMES = {'Head': 'HeadTop_End', 'LeftToeBase': 'LeftToe_End', 'RightToeBase': 'RightToe_End'}
nodes = [{'name': 'Armature', 'children': [1]}]
node_of = {}
for n in order:
    node_of[n] = len(nodes)
    par = parent[n]
    tr = J[n] - (J[par] if par else 0)
    nodes.append({'name': 'mixamorig' + n, 'translation': [float(x) for x in tr]})
for n in order:
    kids = [node_of[c] for c in order if parent[c] == n]
    if not kids:                                              # a tip marker, as Mixamo skeletons have
        end = END_NAMES.get(n) or (n[:-1] + '4' if n[-1] == '3' else n + '_End')
        nodes.append({'name': 'mixamorig' + end, 'translation': [float(x) for x in (TAIL[n] - J[n])]})
        kids = [len(nodes) - 1]
    nodes[node_of[n]]['children'] = kids
ibm = np.tile(np.eye(4), (NB, 1, 1))
for n in order:
    ibm[bi[n], 3, :3] = -J[n]                                 # column-major: translation in the last column
a_ibm = g.accessor(ibm.reshape(NB, 16), glbmod.FLOAT, 'MAT4')
nodes.append({'name': 'Body', 'mesh': 0, 'skin': 0})
doc = {
    'asset': {'version': '2.0', 'generator': 'Top of Off Cricket character cook',
              'copyright': 'CC0 1.0. Built from the MakeHuman base mesh, targets, rig and weights (MPFB2 data, CC0).'},
    'scene': 0, 'scenes': [{'name': 'Player', 'nodes': [0, len(nodes) - 1]}],
    'nodes': nodes,
    'meshes': [{'name': 'Body', 'primitives': prims}],
    'materials': mats,
    'skins': [{'name': 'Player', 'joints': [node_of[n] for n in order], 'skeleton': node_of['Hips'], 'inverseBindMatrices': a_ibm}],
}
size = g.write(OUT, doc)
ntri = {p: int(sum(len(t) for t in tris[p])) for p in PRIMS}
print(json.dumps(dict(scale=round(S, 4), height=round(float(P[:B, 1].max()), 3), verts=len(POS), tris=ntri, total_tris=sum(ntri.values()),
                      bytes=size, waist=round(Y_WAIST, 3), shirt_hem=round(Y_SHIRT_HEM, 3), info=INFO,
                      joints={k: [round(float(x), 3) for x in J[k]] for k in ('Hips', 'Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'LeftToeBase')})))

# ------------------------------------------------------------------ shape keys: builds and faces
# Each is the change one MakeHuman target (or a different macro setting) makes to the body, carried onto every
# layer through the body vertex it was made from. The game mixes them per player.
if OPT.get('morphs'):
    import base64
    recipe0 = mh.macro_recipe(muscle=MUSCLE, proportions=PROP)
    base0 = base.morph(recipe0)
    def macro(**kw):
        a = dict(muscle=MUSCLE, proportions=PROP); a.update(kw)
        return base.morph(mh.macro_recipe(**a)) - base0
    def local(*pairs):
        d = np.zeros_like(base0)
        for rel, w in pairs:
            idx, off = base.target(rel)
            d[idx] += off * w
        return d
    # the face part of a whole-body change (the skeleton is fixed, so nothing below the neck may move)
    yy = base0[:, 1] * 0.1 * S                                 # rough heights are enough for a mask
    yy = yy - yy[:B].min() + SOLE
    def head_only(d):
        k = smoothstep(J['Neck'][1] - 0.02, J['Neck'][1] + 0.05, yy)[:, None]
        hv = (k[:, 0] > 0.99) & (np.arange(len(d)) < B)
        d = d - d[hv].mean(axis=0)                             # the shape of the head, not where the whole head went
        return d * k
    MORPHS = [
        ('heavy', macro(weight=1.0) * 1.5 + local(('stomach/stomach-pregnant-incr', 0.35), ('torso/torso-scale-depth-incr', 0.4))),
        ('lean', macro(weight=0.0) * 1.3),
        ('muscular', macro(muscle=1.0) * 1.6 + local(('torso/torso-muscle-pectoral-incr', 0.6), ('neck/neck-scale-horiz-incr', 0.5))),
        ('slight', macro(muscle=0.0) * 1.2),
        ('belly', local(('stomach/stomach-pregnant-incr', 0.6))),
        ('shoulders', local(('torso/torso-vshape-incr', 1.2), ('torso/torso-muscle-dorsi-incr', 0.5))),
        ('herA', head_only(macro(race=(1, 0, 0)))), ('herB', head_only(macro(race=(0, 1, 0)))), ('herC', head_only(macro(race=(0, 0, 1)))),
        ('headRound', local(('head/head-round', 1))), ('headSquare', local(('head/head-square', 1))), ('headOval', local(('head/head-oval', 1))),
        ('faceFull', local(('head/head-fat-incr', 1))),
        ('noseWide', local(('nose/nose-scale-horiz-incr', 1), ('nose/nose-flaring-incr', 0.6))), ('noseLong', local(('nose/nose-scale-vert-incr', 1))),
        ('noseHump', local(('nose/nose-hump-incr', 1))), ('noseSmall', local(('nose/nose-volume-decr', 1))),
        ('jawWide', local(('chin/chin-width-incr', 1), ('chin/chin-bones-incr', 0.6))), ('chinOut', local(('chin/chin-prominent-incr', 1))),
        ('cheekbones', local(('cheek/l-cheek-bones-incr', 1), ('cheek/r-cheek-bones-incr', 1))),
        ('lipsFull', local(('mouth/mouth-lowerlip-volume-incr', 1), ('mouth/mouth-upperlip-volume-incr', 1))),
        ('browLow', local(('eyebrows/eyebrows-angle-down', 0.7), ('eyebrows/eyebrows-trans-down', 0.5))),
        ('earsBig', local(('ears/r-ear-scale-incr', 1), ('ears/l-ear-scale-incr', 1))),
    ]
    out = {'verts': int(len(POS)), 'morphs': []}
    for name, d in MORPHS:
        dv = d[SRC] * 0.1 * S                                  # decimetres to metres, and the game's scale
        mag = np.abs(dv).max(axis=1)
        idx = np.where(mag > 0.0003)[0]
        if not len(idx):
            print('morph', name, 'is empty'); continue
        sc = float(np.abs(dv[idx]).max()) / 32767
        q = np.round(dv[idx] / sc).astype(np.int16)
        out['morphs'].append({'name': name, 'scale': sc, 'n': int(len(idx)),
                              'idx': base64.b64encode(idx.astype(np.uint16 if len(POS) < 65536 else np.uint32).tobytes()).decode(),
                              'd': base64.b64encode(q.tobytes()).decode()})
        print('morph %-11s verts %6d  max %.1f mm' % (name, len(idx), sc * 32767 * 1000))
    json.dump(out, open(OPT['morphs'], 'w'))
    print('morphs written', OPT['morphs'], os.path.getsize(OPT['morphs']) // 1024, 'KB')

if OPT.get('debug'):
    deg = np.asarray(shirt.A.sum(axis=1)).ravel(); deg[deg == 0] = 1
    def lap(pos):
        return np.linalg.norm((shirt.A @ pos) / deg[:, None] - pos, axis=1)
    for nm, arr in (('final', shirt.pos), ('ref', ref_s)):
        l = lap(arr); top = np.argsort(-l)[:8]
        print(nm, 'lap mean %.4f' % l.mean(), [(round(float(arr[i][0]), 3), round(float(arr[i][1]), 3), round(float(arr[i][2]), 3), round(float(l[i]) * 1000, 1), bool(shirt.is_bnd[i]), int(deg[i])) for i in top])
    front = (np.abs(shirt.pos[:, 0]) < 0.14) & (shirt.pos[:, 2] > 0.05) & (shirt.pos[:, 1] > 1.05) & (shirt.pos[:, 1] < 1.40)
    l = lap(shirt.pos); idx_ = np.where(front)[0]; top = idx_[np.argsort(-l[idx_])[:10]]
    print('front', [(round(float(shirt.pos[i][0]), 3), round(float(shirt.pos[i][1]), 3), round(float(shirt.pos[i][2]), 3), round(float(l[i]) * 1000, 1), int(deg[i])) for i in top])
    d = ((shirt.pos - ref_s) * refn_s).sum(axis=1)
    print('offset from ref on the front: min %.4f max %.4f' % (d[front].min(), d[front].max()))
