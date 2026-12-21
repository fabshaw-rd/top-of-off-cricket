"""Cooks the game's player model from the open MakeHuman body data and its CC0 system assets.

    python3 -I cook_player.py <mpfb2 data dir> <out.glb> assets=<makehuman_system_assets_cc0> [morphs=morphs.json] [maps=<dir>]

The body is MakeHuman's; the shirt, trousers, trainers, hair, brows, lashes and eyes are its modelled garments and parts,
fitted to this body the way MakeHuman fits them (every garment vertex hangs from three body vertices), so a different build
carries his clothes and hair with him.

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
MUSCLE, PROP, WEIGHT = float(OPT.get('muscle', 0.56)), float(OPT.get('prop', 0.54)), float(OPT.get('weight', 0.50))
AS = OPT['assets']

def norm(v):
    v = np.asarray(v, dtype=np.float64)
    return v / max(1e-12, np.linalg.norm(v))

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ body, skeleton, weights
base = mh.Base(DATA)
P = base.morph(mh.macro_recipe(muscle=MUSCLE, proportions=PROP, weight=WEIGHT)) * 0.1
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


# ------------------------------------------------------------------ modelled garments and parts
import glob
class Fit:
    """One of MakeHuman's clothes, hair or eye models, hung on this body."""
    def __init__(self, folder):
        d = os.path.join(AS, folder)
        clo = glob.glob(os.path.join(d, '*.mhclo'))[0]
        obj = glob.glob(os.path.join(d, '*.obj'))[0]
        self.v0, self.vt, self.q, self.fuv, _ = mh.Base._read_obj(obj)
        I, Wt, Of, self.gone, mode = [], [], [], [], None
        sc = [None, None, None]
        for ln in open(clo, errors='ignore'):
            t = ln.split()
            if not t or t[0].startswith('#'): continue
            if t[0] in ('x_scale', 'y_scale', 'z_scale'): sc['xyz'.index(t[0][0])] = (int(t[1]), int(t[2]), float(t[3])); continue
            if t[0] == 'verts': mode = 'v'; continue
            if t[0] == 'delete_verts': mode = 'd'; continue
            if mode == 'v' and t[0].lstrip('-').isdigit():
                if len(t) == 1: I.append([int(t[0])] * 3); Wt.append([1, 0, 0]); Of.append([0, 0, 0])
                else: I.append([int(x) for x in t[:3]]); Wt.append([float(x) for x in t[3:6]]); Of.append([float(x) for x in t[6:9]] if len(t) >= 9 else [0, 0, 0])
            elif mode == 'd':
                s = ln.replace('-', ' - ').split(); k = 0
                while k < len(s):
                    if k + 2 < len(s) and s[k + 1] == '-': self.gone += range(int(s[k]), int(s[k + 2]) + 1); k += 3
                    else: self.gone.append(int(s[k])); k += 1
            # (other settings may be mixed in with the list)
        n = len(self.v0)
        self.I, self.W3, self.O = np.array(I[:n]), np.array(Wt[:n], dtype=float), np.array(Of[:n], dtype=float)
        assert len(self.I) == n, (folder, len(self.I), n)
        self.sc = sc
        self.pos = self.place(P)
        w = np.einsum('ij,ijk->ik', np.clip(self.W3, 0, None), W[self.I]); self.w = w / np.maximum(w.sum(axis=1, keepdims=True), 1e-9)
    def place(self, V):
        s = np.array([abs(V[c[0]][a] - V[c[1]][a]) / c[2] if c else 0.1 * S for a, c in enumerate(self.sc)])
        return np.einsum('ij,ijk->ik', self.W3, V[self.I]) + self.O * s
    def split(self, faces):
        """The vertices and faces of part of it, with a vertex for every different texture corner."""
        q, uvq = self.q[faces], self.fuv[faces]
        pr, inv = np.unique(np.stack([q.ravel(), uvq.ravel()], 1), axis=0, return_inverse=True)
        uv = self.vt[pr[:, 1]].copy(); uv[:, 1] = 1 - uv[:, 1]
        return pr[:, 0], inv.reshape(-1, 4), uv
    def normals(self, soften=0):
        n = vertex_normals(self.pos, self.q, len(self.pos))
        return n

suit, trainers = Fit('clothes/male_casualsuit06'), Fit('clothes/shoes05')
uv_y = np.array([self_uv[:, 1].mean() for self_uv in suit.vt[suit.fuv]])
is_shirt_f = uv_y > 0.585
SH, PA = np.where(is_shirt_f)[0], np.where(~is_shirt_f)[0]
print('shirt faces', len(SH), 'trouser faces', len(PA))

def edges_of(q):
    e = np.concatenate([q[:, [0, 1]], q[:, [1, 2]], q[:, [2, 3]], q[:, [3, 0]]]); e = np.sort(e[e[:, 0] != e[:, 1]], axis=1)
    return np.unique(e, axis=0, return_counts=True)
def surf_dist(pos, q, start):
    from scipy.sparse.csgraph import dijkstra
    e, _ = edges_of(q); w = np.linalg.norm(pos[e[:, 0]] - pos[e[:, 1]], axis=1)
    G = sparse.coo_matrix((w, (e[:, 0], e[:, 1])), shape=(len(pos), len(pos))).tocsr()
    return dijkstra(G, directed=False, indices=np.where(start)[0], min_only=True) if start.any() else np.full(len(pos), 9.0)
def relax(pos, q, sel, it, lam=0.5):
    """Even a stretch of cloth out along itself."""
    e, _ = edges_of(q); n = len(pos); A = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr(); A = A + A.T
    dg = np.maximum(np.asarray(A.sum(axis=1)).ravel(), 1)
    for _ in range(it):
        av = (A @ pos) / dg[:, None]; pos = np.where(sel[:, None], pos + lam * (av - pos), pos)
    return pos

# ---- the shirt: cut a little longer in the body and the sleeve than a T-shirt, and hanging straight
NECK_Z = (P[:B][np.abs(P[:B, 0]) < 0.008][:, 2].max() + P[:B][np.abs(P[:B, 0]) < 0.008][:, 2].min()) / 2
class G: pass
shirt = G(); shirt.q = suit.q[SH]; shirt.fit = suit; shirt.pos = suit.pos.copy()
svq = np.unique(shirt.q)
e_, c_ = edges_of(shirt.q); bnd = np.zeros(len(shirt.pos), bool); bnd[e_[c_ == 1].ravel()] = True
arm_s = (suit.w[:, bi['LeftArm']] + suit.w[:, bi['LeftForeArm']] + suit.w[:, bi['RightArm']] + suit.w[:, bi['RightForeArm']])
ys_ = shirt.pos[:, 1]
neck_rim = bnd & (ys_ > J['Neck'][1] - 0.13) & (np.abs(shirt.pos[:, 0]) < 0.14)
cuff = bnd & ~neck_rim & (np.abs(shirt.pos[:, 0]) > 0.24)
hem = bnd & ~neck_rim & ~cuff
print('neck rim', neck_rim.sum(), 'cuffs', cuff.sum(), 'hem', hem.sum(), 'shirt y', round(ys_[svq].min(), 3), round(ys_[svq].max(), 3))
for side in ('Left', 'Right'):
    A_, E_ = J[side + 'Arm'], J[side + 'ForeArm']; ax = norm(E_ - A_); LU = np.linalg.norm(E_ - A_)
    sel = (np.sign(shirt.pos[:, 0]) == np.sign(A_[0])) & np.isin(np.arange(len(shirt.pos)), svq)
    al = (shirt.pos - A_) @ ax; far = smoothstep(0.02, 0.17, al) * sel
    top = al[sel & cuff].mean() if (sel & cuff).any() else 0.2
    shirt.pos += np.outer(far * (LU * 0.80 - top), ax)                    # sleeves to just above the elbow
    c = A_ + np.outer(np.clip((shirt.pos - A_) @ ax, 0, None), ax); r = shirt.pos - c
    shirt.pos += r * (0.13 * far)[:, None]
drop = smoothstep(J['Hips'][1] + 0.26, J['Hips'][1] - 0.02, shirt.pos[:, 1]) * (np.abs(shirt.pos[:, 0]) < 0.26)
shirt.pos[:, 1] -= 0.012 * drop
shirt.pos[:, 0] *= 1 + 0.03 * drop; shirt.pos[:, 2] = NECK_Z + (shirt.pos[:, 2] - NECK_Z) * (1 + 0.03 * drop)
shirt.src = np.arange(len(shirt.pos)); shirt.q0 = shirt.q
shirt.d_neck, shirt.d_cuff, shirt.d_hem = surf_dist(shirt.pos, shirt.q, neck_rim), surf_dist(shirt.pos, shirt.q, cuff), surf_dist(shirt.pos, shirt.q, hem)
# cloth does not follow the body bone for bone: the shirt's hold is evened out, and its skirt hangs from the hips more than the thighs
Wsuit = suit.w.copy()
_e, _ = edges_of(shirt.q); _n = len(shirt.pos); _A = sparse.coo_matrix((np.ones(len(_e)), (_e[:, 0], _e[:, 1])), shape=(_n, _n)).tocsr(); _A = _A + _A.T; _dg = np.maximum(np.asarray(_A.sum(axis=1)).ravel(), 1)[:, None]
_on = np.zeros(_n, bool); _on[svq] = True
for side in ('Left', 'Right'):
    k_ = bi[side + 'UpLeg']; mv = Wsuit[:, k_] * 0.55 * _on; Wsuit[:, k_] -= mv; Wsuit[:, bi['Hips']] += mv
for _ in range(14): Wsuit = np.where(_on[:, None], 0.45 * Wsuit + 0.55 * (_A @ Wsuit) / _dg, Wsuit)

pants = G(); pants.q = suit.q[PA]; pants.pos = suit.pos.copy()
pvq = np.unique(pants.q)
for side in ('Left', 'Right'):                                            # cut a touch fuller than denim, straight to the shoe
    K_, A_ = J[side + 'Leg'], J[side + 'Foot']; sel = np.zeros(len(pants.pos), bool); sel[pvq] = True; sel &= np.sign(pants.pos[:, 0]) == np.sign(K_[0])
    yy = pants.pos[:, 1]; k = smoothstep(J[side + 'UpLeg'][1] - 0.12, K_[1], yy) * sel
    cx = np.interp(yy, [A_[1], K_[1], J[side + 'UpLeg'][1]], [A_[0], K_[0], J[side + 'UpLeg'][0]]); cz = np.interp(yy, [A_[1], K_[1], J[side + 'UpLeg'][1]], [A_[2], K_[2], J[side + 'UpLeg'][2]])
    pants.pos[:, 0] += (pants.pos[:, 0] - cx) * 0.06 * k; pants.pos[:, 2] += (pants.pos[:, 2] - cz) * 0.05 * k
print('trouser y', round(pants.pos[pvq, 1].min(), 3), 'ankle', round(ANK[1], 3))

# tucked well in where the shirt hangs over them
pants.pos = pants.pos - vertex_normals(pants.pos, pants.q, len(pants.pos)) * (0.017 * smoothstep(J['Hips'][1] - 0.075, J['Hips'][1] - 0.02, pants.pos[:, 1]))[:, None]

# the body under the clothes is never seen
gone = np.zeros(len(P), bool); gone[[i for i in suit.gone + trainers.gone if i < len(P)]] = True
sleeve_reach = is_arm & (u_any < U_SS - 0.02)
hidden_v = gone | sleeve_reach
exposed = bodyv & ~hidden_v & ((w_head > 0.02) | (W[:, bi['Neck']] > 0.02) | is_arm | (y > J['Neck'][1] - 0.13))
skin_mask = neighbours(exposed)[body_faces].any(axis=1)
skin_faces = body_faces[skin_mask]
# what little skin runs on under the collar and the cuffs lies well in, so the shirt can never cut through it
_t = cKDTree(shirt.pos[svq]); _d, _k = _t.query(P[:B]); _rim = np.minimum(shirt.d_neck, shirt.d_cuff)[svq][_k]
_in = ((P[:B] - shirt.pos[svq][_k]) * vertex_normals(shirt.pos, shirt.q, len(shirt.pos))[svq][_k]).sum(1)
UNDER = smoothstep(0.004, 0.022, _rim) * (_d < 0.05) * (w_head[:B] < 0.3)
print('skin faces', len(skin_faces))

def tri(q, pos):
    """Quads to triangles along the shorter diagonal."""
    a, b, c, d = q[:, 0], q[:, 1], q[:, 2], q[:, 3]
    d1 = np.linalg.norm(pos[a] - pos[c], axis=1); d2 = np.linalg.norm(pos[b] - pos[d], axis=1)
    t1 = np.where((d1 <= d2)[:, None], np.stack([a, b, c], 1), np.stack([a, b, d], 1))
    t2 = np.where((d1 <= d2)[:, None], np.stack([a, c, d], 1), np.stack([b, c, d], 1))
    t = np.concatenate([t1, t2])
    return t[(t[:, 0] != t[:, 1]) & (t[:, 1] != t[:, 2]) & (t[:, 0] != t[:, 2])]

# ---- name and number panel: a small grid laid on the back of the shirt and skinned like the cloth under it
shirt_n = vertex_normals(shirt.pos, shirt.q, len(shirt.pos))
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
        pan_pos.append(shirt.pos[ids[0]] * b0 + shirt.pos[ids[1]] * b1 + shirt.pos[ids[2]] * b2 + n * 0.0035)
        pan_nrm.append(n)
        pan_w.append(Wsuit[ids[0]] * b0 + Wsuit[ids[1]] * b1 + Wsuit[ids[2]] * b2)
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
sleeve.pos = sleeve.pos + sleeve.normals(soften=6) * 0.0045
sleeve.keep_outside(0.003)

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
# a batting glove: rolls of padding along the back of every finger and the thumb, and a thick back to the hand
for side, sg in (('Left', 1.0), ('Right', -1.0)):
    Wr, M1, I1, P1 = J[side + 'Hand'], J[side + 'HandMiddle1'], J[side + 'HandIndex1'], J[side + 'HandPinky1']
    palm = sg * np.cross(norm(M1 - Wr), norm(I1 - P1)); m = w_arm[side][gv] > 0.5
    back = np.clip(-(N[gv] @ palm) * 1.25 + 0.05, 0, 1)
    for fg in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky'):
        a, b_ = J[side + 'Hand' + fg + '1'], TAIL[side + 'Hand' + fg + '3']; ax_ = norm(b_ - a); LF = np.linalg.norm(b_ - a)
        wf = sum(W[gv, bi[side + 'Hand' + fg + k]] for k in '123')
        t_ = (P[gv] - a) @ ax_ / LF; roll = np.abs(np.sin(np.pi * (t_ * 3.0 + 0.5))) ** 0.6
        bk = np.clip(N[gv] @ (-palm if fg != 'Thumb' else norm(-palm + 0.9 * norm(I1 - P1) * 1.0)), 0, 1)
        glove.pos += N[gv] * (np.clip(wf * 1.3, 0, 1) * bk ** 0.7 * (0.004 + 0.0085 * roll) * m)[:, None]
    hb = np.clip(W[gv, bi[side + 'Hand']], 0, 1); glove.pos += N[gv] * (hb * back * 0.006 * m)[:, None]
for side in ('Left', 'Right'):                                # a cuff around the wrist
    m = (w_arm[side][gv] > 0.5) & (u_arm[side][gv] > 1.78) & (w_hand[side][gv] < 0.5)
    t, rd, r = radial(glove.pos[m], J[side + 'ForeArm'], J[side + 'Hand'])
    glove.pos[m] += rd * np.maximum(0, 0.040 * S - r)[:, None]
glove.smooth(2, 0.35)
glove.keep_outside(0.003)

# ------------------------------------------------------------------ skin colours: hair, brows, lips
skin = Layer('skin', skin_faces)
SKIN_IN = UNDER[skin.src]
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
    hk = 0.0 * hair_f[:, None]
    col = col * (1 - hk) + (col * np.array([0.42, 0.38, 0.36])) * hk         # cropped hair, a shade darker than the photograph's
    pass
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
_e, _ = edges_of(skin.q); _A = sparse.coo_matrix((np.ones(len(_e)), (_e[:, 0], _e[:, 1])), shape=(len(kv), len(kv))).tocsr(); _A = _A + _A.T; _dg = np.maximum(np.asarray(_A.sum(axis=1)).ravel(), 1)
for _ in range(7): beard = 0.4 * beard + 0.6 * (_A @ beard) / _dg            # it thins out towards its edges
beard = np.clip(beard * 1.12, 0, 1) * (1 - smoothstep(0.35, 0.75, lips))
INFO['beard'] = int((beard > 0.3).sum())

# ------------------------------------------------------------------ assemble
HAIRS = ['short02', 'short04', 'short01', 'short03', 'afro01']
PRIMS = ['skin', 'shirt', 'sleeve', 'pants', 'shoes', 'gloves', 'eyes', 'number', 'brows', 'brows1', 'lashes'] + ['hair%d' % i for i in range(len(HAIRS))]
MATS = {'skin': [0.78, 0.57, 0.44], 'shirt': [0.05, 0.36, 0.2], 'trim': [0.79, 0.92, 0.42], 'sleeve': [0.05, 0.36, 0.2], 'pants': [0.05, 0.33, 0.18],
        'shoes': [0.95, 0.95, 0.93], 'gloves': [0.94, 0.93, 0.89], 'eyes': [1, 1, 1], 'number': [0.79, 0.92, 0.42], 'brows': [0.1, 0.08, 0.07], 'brows1': [0.1, 0.08, 0.07], 'lashes': [0.05, 0.04, 0.04]}
for i in range(len(HAIRS)): MATS['hair%d' % i] = [0.1, 0.08, 0.07]
src_w = []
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

def emit(pos, nrm, colr, wts, quads_by_prim, uvs=None, src=None, cav=True, bary=None):
    global cursor
    if bary is not None: src, sw = bary
    else:
        if src is None: src = cKDTree(P[:B]).query(pos)[1]     # no body vertex of its own: follow the nearest one
        src = np.repeat(np.asarray(src, dtype=np.int64)[:, None], 3, 1); sw = np.tile([1.0, 0, 0], (len(src), 1))
    src_all.append(np.asarray(src, dtype=np.int64)); src_w.append(np.asarray(sw, dtype=float))
    if cav:
        colr = np.asarray(colr, dtype=np.float64) * cavity(pos, nrm, quads_by_prim)[:, None]
    pos_all.append(pos); nrm_all.append(nrm); col_all.append(colr); w_all.append(wts)
    uv_all.append(uvs if uvs is not None else np.zeros((len(pos), 2)))
    for prim, q in quads_by_prim.items():
        if len(q):
            tris[prim].append(tri(q, pos) + cursor)
    cursor += len(pos)

# the skin carries the body's own texture coordinates, so a vertex on a seam of the unwrap becomes two
sk_col = skin.col * cavity(skin.pos, skin_n, {'skin': skin.q})[:, None] ** 0.5
sk_uv_i = base.face_uv[base.face_group == 'body'][skin_mask]
pairs, inv = np.unique(np.stack([skin.q.ravel(), sk_uv_i.ravel()], axis=1), axis=0, return_inverse=True)
sv = pairs[:, 0]
sk_uv = base.vt[pairs[:, 1]].copy(); sk_uv[:, 1] = 1 - sk_uv[:, 1]
beard = beard[sv]
N_SKIN = len(sv)
skin.pos = skin.pos - skin_n * (0.012 * SKIN_IN)[:, None]
emit(skin.pos[sv], skin_n[sv], sk_col[sv], W[skin.src][sv], {'skin': inv.reshape(-1, 4)}, uvs=sk_uv, src=skin.src[sv], cav=False)
def put(part, fit, pos, faces, nrm, colr=None, wts=None):
    vi, q, uv = fit.split(faces)
    emit(pos[vi], nrm[vi], np.ones((len(vi), 3)) if colr is None else colr[vi], (fit.w if wts is None else wts)[vi], {part: q}, uvs=uv, bary=(fit.I[vi], fit.W3[vi]), cav=False)
# shirt colours are not colours: r = distance from the neck, g = from the cuff, b = from the hem (0..6 cm), so the trim can be drawn to a clean line
D6 = lambda d: np.clip(d / 0.06, 0, 1)
put('shirt', suit, shirt.pos, SH, vertex_normals(shirt.pos, shirt.q, len(shirt.pos)), np.stack([D6(shirt.d_neck), D6(shirt.d_cuff), D6(shirt.d_hem)], 1), wts=Wsuit)
emit(sleeve.pos, sleeve.normals(soften=2), sleeve.col, W[sleeve.src], {'sleeve': sleeve.q}, src=sleeve.src)
put('pants', suit, pants.pos, PA, vertex_normals(pants.pos, pants.q, len(pants.pos)))
put('shoes', trainers, trainers.pos, np.arange(len(trainers.q)), trainers.normals())
emit(glove.pos, glove.normals(), glove.col, W[glove.src], {'gloves': glove.q}, src=glove.src)
HEADW = np.zeros((1, NB)); HEADW[0, bi['Head']] = 1
def headfit(part, folder, soften=0):
    f = Fit(folder); uvm = f.vt[f.fuv].mean(1); keep = ~((uvm[:, 0] > 0.86) & (uvm[:, 1] < 0.14)) if part == 'eyes' else np.ones(len(f.q), bool)       # the clear front of the eye is left off
    put(part, f, f.pos, np.where(keep)[0], f.normals(), wts=np.repeat(HEADW, len(f.pos), 0)); return f
eyes_f = headfit('eyes', 'eyes/low-poly' if OPT.get('eyes') == 'low' else 'eyes/high-poly')
emit(pan_pos, pan_nrm, np.ones((len(pan_pos), 3)), pan_w, {'number': pan_quads}, uvs=pan_uv)
headfit('brows', 'eyebrows/eyebrow009'); headfit('brows1', 'eyebrows/eyebrow012'); headfit('lashes', 'eyelashes/eyelashes01')
for i, h in enumerate(HAIRS): headfit('hair%d' % i, 'hair/' + h)

SRC = np.concatenate(src_all); SRCW = np.concatenate(src_w)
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
    recipe0 = mh.macro_recipe(muscle=MUSCLE, proportions=PROP, weight=WEIGHT)
    base0 = base.morph(recipe0)
    def macro(**kw):
        a = dict(muscle=MUSCLE, proportions=PROP, weight=WEIGHT); a.update(kw)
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
        ('blink', local(('expression/units/caucasian/eye-left-closure', 1), ('expression/units/caucasian/eye-right-closure', 1))),
        ('smile', local(('expression/units/caucasian/mouth-corner-puller', 0.8), ('expression/units/caucasian/cheek-up' if False else 'expression/units/caucasian/mouth-elevation', 0.15))),
        ('shout', local(('expression/units/caucasian/mouth-open', 1.0), ('expression/units/caucasian/mouth-corner-puller', 0.35))),
        ('earsBig', local(('ears/r-ear-scale-incr', 1), ('ears/l-ear-scale-incr', 1))),
    ]
    out = {'verts': int(len(POS)), 'morphs': []}
    for name, d in MORPHS:
        dv = np.einsum('ij,ijk->ik', SRCW, d[SRC]) * 0.1 * S                                  # decimetres to metres, and the game's scale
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

