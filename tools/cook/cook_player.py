"""Cooks the game's player model from the open MakeHuman body data and its CC0 system assets.

    python3 -I cook_player.py <mpfb2 data dir> <out.glb> assets=<makehuman_system_assets_cc0> [morphs=morphs.json] clothes=<clothes.npz from tailor.py> worn=<worn.npz from gear_export.py>

The body is MakeHuman's (body.py); the shirt and trousers are our own, cut from patterns, sewn and hung on it by a cloth
simulation (tailor.py); the gloves and spikes are modelled
round his hands and feet (gear_body.py); hair, brows, lashes and eyes are MakeHuman's parts. Everything hangs from body vertices, so
a different build carries his clothes and hair with him.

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
MUSCLE, PROP, WEIGHT = float(OPT.get('muscle', 0.62)), float(OPT.get('prop', 0.62)), float(OPT.get('weight', 0.46))
AS = OPT['assets']

def norm(v):
    v = np.asarray(v, dtype=np.float64)
    return v / max(1e-12, np.linalg.norm(v))

def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)

# ------------------------------------------------------------------ body, skeleton, weights (see body.py)
import body as BD
MAN = BD.make(muscle=MUSCLE, weight=WEIGHT, prop=PROP, arms=26, base=mh.Base(DATA))
base, P, J, TAIL, W, order, parent, bi, S, TURN = (MAN[k] for k in ('base', 'P', 'J', 'T', 'W', 'order', 'parent', 'bi', 'S', 'turn'))
bones, wjson = base.rig('mixamo'); NB = len(order); REAL = np.load(BD.REAL) if os.path.exists(BD.REAL) else None
short = lambda n: n.replace('mixamorig:', '')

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

# ---- the clothes: cut, sewn and hung by tailor.py on this very body
CLO = np.load(OPT['clothes']); assert np.abs(CLO['P'] - P).max() < 1e-6, 'the clothes were hung on another body'
class G: pass
def weld(v):
    u, inv = np.unique(np.round(v * 1e5).astype(np.int64), axis=0, return_inverse=True); return inv.ravel(), len(u)
def edges_t(t):
    e = np.sort(np.concatenate([t[:, [0, 1]], t[:, [1, 2]], t[:, [2, 0]]]), axis=1); return np.unique(e, axis=0, return_counts=True)
def geod(pos, t, start):
    from scipy.sparse.csgraph import dijkstra
    e, _ = edges_t(t); w = np.linalg.norm(pos[e[:, 0]] - pos[e[:, 1]], axis=1) + 1e-9; M_ = sparse.coo_matrix((w, (e[:, 0], e[:, 1])), shape=(len(pos), len(pos))).tocsr()
    return dijkstra(M_, directed=False, indices=np.where(start)[0], min_only=True)
_bt = cKDTree(P[:B])
def hold(v, inv, n, t, rounds, still=()):
    """How cloth is held by the bones: as the body near it is, evened out along the cloth"""
    d, i = _bt.query(v, k=8); k = 1 / (d + 0.004) ** 2; k /= k.sum(1, keepdims=True); w = np.einsum('ij,ijk->ik', k, W[i]); a = np.zeros((n, NB)); c = np.zeros(n); np.add.at(a, inv, w); np.add.at(c, inv, 1); a /= c[:, None]
    e, _ = edges_t(inv[t]); e = e[e[:, 0] != e[:, 1]]; A = sparse.coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)).tocsr(); A = A + A.T; dg = np.maximum(np.asarray(A.sum(1)).ravel(), 1)[:, None]
    for fr, to, share in still: mv = a[:, bi[fr]] * share; a[:, bi[fr]] -= mv; a[:, bi[to]] += mv
    for _ in range(rounds): a = 0.45 * a + 0.55 * (A @ a) / dg
    return a[inv], d[:, 0]
def bind3(v): d, i = _bt.query(v, k=3); k = 1 / (d + 0.003) ** 2; return i, k / k.sum(1, keepdims=True)
shirt = G(); sv0, st0, cv, ct = CLO['shirt_v'], CLO['shirt_t'], CLO['collar_v'], CLO['collar_t']; inv_, n_ = weld(sv0)
shirt.pos, shirt.t, shirt.nrm, shirt.uv = np.concatenate([sv0, cv]), np.concatenate([st0, ct + len(sv0)]), np.concatenate([CLO['shirt_n'], CLO['collar_n']]), np.concatenate([CLO['shirt_uv'], CLO['collar_uv']])
w1, gap = hold(sv0, inv_, n_, st0, 9, [(s_ + 'UpLeg', 'Hips', 0.6) for s_ in ('Left', 'Right')]); w2, _ = hold(cv, np.arange(len(cv)), len(cv), ct, 6, [('Head', 'Neck', 1.0), ('Neck', 'Spine2', 0.75)]); shirt.w = np.concatenate([w1, w2])
_wt = inv_[st0]; _wp = np.zeros((n_, 3)); _wp[inv_] = sv0; e_, c_ = edges_t(_wt); raw = np.zeros(n_, bool); raw[e_[c_ == 1].ravel()] = True; rim_ = geod(_wp, _wt, raw); hemd = geod(_wp, _wt, raw & (_wp[:, 1] < 1.0)); shirt.rim = rim_[inv_]
# how free each point of it is to move: far from the body and near the hem (red), and whether it is collar (green)
shirt.col = np.concatenate([np.stack([np.clip(gap / 0.05, 0, 1) * np.clip(1 - hemd[inv_] / 0.45, 0, 1), 0 * gap, 0 * gap + 1], 1), np.tile([0.0, 1, 1], (len(cv), 1))])
pants = G(); pants.pos, pants.t, pants.nrm, pants.uv = CLO['pants_v'], CLO['pants_t'], CLO['pants_n'], CLO['pants_uv']; pi_, pn_ = weld(pants.pos); pants.w, pgap = hold(pants.pos, pi_, pn_, pants.t, 5)
pants.pos = pants.pos - pants.nrm * (0.013 * smoothstep(0.955, 1.015, pants.pos[:, 1]) - 0.007 * smoothstep(0.22, 0.13, pants.pos[:, 1]))[:, None]                 # the waistband lies close, well under the hem of the shirt; the bottoms clear his shoes
_pt = pi_[pants.t]; _pp = np.zeros((pn_, 3)); _pp[pi_] = pants.pos; e_, c_ = edges_t(_pt); raw = np.zeros(pn_, bool); raw[e_[c_ == 1].ravel()] = True; pants.rim = geod(_pp, _pt, raw & (_pp[:, 1] < 0.4))[pi_]
pants.col = np.stack([np.clip(pgap / 0.05, 0, 1) * np.clip(1 - pants.rim / 0.45, 0, 1), 0 * pgap, 0 * pgap + 1], 1)
NECK_Z = (P[:B][np.abs(P[:B, 0]) < 0.008][:, 2].max() + P[:B][np.abs(P[:B, 0]) < 0.008][:, 2].min()) / 2
# the body under the clothes is never seen
gone = np.zeros(len(P), bool); gone[:B] = wsum('LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase')[:B] > 0.35      # his feet are in his spikes, his ankles in socks
gone[:B] |= P[:B, 1] < 0.200
_ct = cKDTree(np.concatenate([sv0, pants.pos])); _cn = np.concatenate([CLO['shirt_n'], pants.nrm]); _cr = np.concatenate([shirt.rim, pants.rim]); _d, _k = _ct.query(P[:B]); _cp = np.concatenate([sv0, pants.pos])
_in = ((P[:B] - _cp[_k]) * _cn[_k]).sum(1); hidden_v = gone.copy(); hidden_v[:B] |= (_d < 0.09) & (_in < 0.004) & (_cr[_k] > np.where((P[:B, 1] > J['LeftArm'][1] - 0.01) & (np.abs(P[:B, 0]) < 0.14), 0.062, 0.032))
if REAL is not None: hidden_v[:B] |= (~is_arm[:B]) & (P[:B, 1] < 1.32)                        # the clothes move about on him now: no skin at his waist to show through them
exposed = bodyv & ~hidden_v
skin_mask = neighbours(exposed)[body_faces].any(axis=1)
skin_faces = body_faces[skin_mask]
UNDER = smoothstep(0.012, 0.034, _cr[_k]) * (_d < 0.06) * (np.abs(P[:B, 0]) > 0.12) * (w_head[:B] < 0.3)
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
shirt_n = shirt.nrm
st = shirt.t[shirt.t[:, 0] < len(sv0)]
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
PAN_TOP = J['Neck'][1] - 0.112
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
        pan_w.append(shirt.w[ids[0]] * b0 + shirt.w[ids[1]] * b1 + shirt.w[ids[2]] * b2)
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

# ---- gloves and spikes: modelled round these very hands and feet (gear_body.py), left ones; the right are their mirror images
WORN = np.load(OPT['worn'])
def worn(key, bones):
    """both sides of it: points, normals, colour channels (light, what it is made of), texture, faces, hold on the bones"""
    v, n, f, c, u = (WORN[key + '_' + q] for q in ('v', 'n', 'f', 'c', 'uv')); on = np.where(sum(W[:B, bi[b]] for b in bones) > 0.55)[0]; d, i = cKDTree(P[on]).query(v, k=6); k = 1 / (d + 0.002) ** 2; k /= k.sum(1, keepdims=True); keep = np.zeros(NB, bool); keep[[bi[b] for b in bones]] = True
    w = np.einsum('ij,ijk->ik', k, W[on[i]] * keep); w /= np.maximum(w.sum(1, keepdims=True), 1e-9)
    if key == 'shoe': z = (v - J['LeftToeBase']) @ norm((TAIL['LeftToeBase'] - J['LeftToeBase']) * [1, 0, 1]); t = smoothstep(-0.022, 0.022, z); w[:] = 0; w[:, bi['LeftToeBase']] = t; w[:, bi['LeftFoot']] = 1 - t; so = np.where(np.abs(c[:, 1] * 8 - 5) < 0.2)[0]; w[so] = W[cKDTree(P[:B]).query(v[so])[1]]      # (his sock goes with the ankle)
    w2 = np.zeros_like(w); o = len(v)
    for b in order:
        if b.startswith('Left'): w2[:, bi['Right' + b[4:]]] = w[:, bi[b]]
    src, sw = bind3(v); src2, sw2 = bind3(v * [-1, 1, 1])
    return dict(v=np.vstack([v, v * [-1, 1, 1]]), n=np.vstack([n, n * [-1, 1, 1]]), f=np.vstack([f, f[:, [0, 2, 1]] + o]), c=np.vstack([np.concatenate([c, 0 * c[:, :1]], 1)] * 2), u=np.vstack([u, u]), w=np.vstack([w, w2]), src=np.vstack([src, src2]), sw=np.vstack([sw, sw2]))
HANDS_ = ['LeftForeArm'] + [n for n in order if n.startswith('LeftHand')]
GLOVES, KGLOVES, SHOES = worn('bat', HANDS_), worn('keep', HANDS_), worn('shoe', ['LeftFoot', 'LeftToeBase'])
def wear(part, g): emit(g['v'], g['n'], g['c'], g['w'], {part: g['f']}, uvs=g['u'], bary=(g['src'], g['sw']), cav=False)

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
import face as FC, scipy.sparse.csgraph
INFO = dict(eye=[round(float(x), 4) for x in eye_c], neck=[round(float(NECK_Z), 3), round(float(NECK_R), 3)], collar_y=round(float(C0[1]), 3))
skin.col = col

# ------------------------------------------------------------------ assemble
FACES = [[100, [0.62, 0.28, 0.1]], [101, [0.72, 0.18, 0.1]], [103, [0.66, 0.3, 0.04]], [105, [0.72, 0.18, 0.1]], [106, [0.55, 0.3, 0.15]], [200, [1.0, 0.0, 0.0]], [202, [0.95, 0.0, 0.05]], [203, [1.0, 0.0, 0.0]], [205, [0.95, 0.0, 0.05]], [208, [0.95, 0.0, 0.05]], [300, [0.12, 0.0, 0.88]], [301, [0.25, 0.0, 0.75]], [303, [0.12, 0.0, 0.88]], [305, [0.1, 0.05, 0.85]]]        # five of South Asia, five of Europe and its old colonies, four of Africa and the Caribbean
HAIR_N, BEARD_N = 8, 6                                         # how many layers of cropped hair, and of beard
PRIMS = ['skin', 'shirt', 'sleeve', 'pants', 'shoes', 'gloves', 'gloves2', 'eyes', 'number', 'lashes', 'hair', 'beard']
MATS = {'skin': [0.78, 0.57, 0.44], 'shirt': [0.05, 0.36, 0.2], 'trim': [0.79, 0.92, 0.42], 'sleeve': [0.05, 0.36, 0.2], 'pants': [0.05, 0.33, 0.18],
        'shoes': [0.95, 0.95, 0.93], 'gloves': [0.94, 0.93, 0.89], 'gloves2': [0.94, 0.93, 0.89], 'eyes': [1, 1, 1], 'number': [0.79, 0.92, 0.42], 'lashes': [0.05, 0.04, 0.04], 'hair': [0.1, 0.08, 0.07], 'beard': [0.1, 0.08, 0.07]}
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
            tris[prim].append((q if q.shape[1] == 3 else tri(q, pos)) + cursor)
    cursor += len(pos)

# the skin carries the body's own texture coordinates, so a vertex on a seam of the unwrap becomes two
sk_col = skin.col * cavity(skin.pos, skin_n, {'skin': skin.q})[:, None] ** 0.5
sk_uv_i = base.face_uv[base.face_group == 'body'][skin_mask]
pairs, inv = np.unique(np.stack([skin.q.ravel(), sk_uv_i.ravel()], axis=1), axis=0, return_inverse=True)
sv = pairs[:, 0]
sk_uv = base.vt[pairs[:, 1]].copy(); sk_uv[:, 1] = 1 - sk_uv[:, 1]
N_SKIN = len(sv); sk_f = inv.reshape(-1, 4)
_so = skin.src; _cov = ((_d[_so] < 0.09) & (_in[_so] < 0.006) & (w_head[_so] < 0.5)) * smoothstep(0.003, 0.022, _cr[_k[_so]])       # skin that runs on under the clothes lies a little lower there, so it cannot show through them
skin.pos = skin.pos - skin_n * (0.014 * _cov)[:, None]
is_head = (sk_uv[:, 0] > 0.64) & (sk_uv[:, 1] < 0.854) & (skin.pos[sv][:, 1] > 1.52)            # which picture it wears: his face, or his body
sk_col = np.stack([sk_col[sv][:, 0], is_head * 1.0, 0 * is_head], 1)
emit(skin.pos[sv], skin_n[sv], sk_col, W[skin.src][sv], {'skin': inv.reshape(-1, 4)}, uvs=sk_uv, src=skin.src[sv], cav=False)
def put(part, fit, pos, faces, nrm, colr=None, wts=None):
    vi, q, uv = fit.split(faces)
    emit(pos[vi], nrm[vi], np.ones((len(vi), 3)) if colr is None else colr[vi], (fit.w if wts is None else wts)[vi], {part: q}, uvs=uv, bary=(fit.I[vi], fit.W3[vi]), cav=False)
def dress(part, g): emit(g.pos, g.nrm, g.col, g.w, {part: g.t}, uvs=g.uv, bary=bind3(g.pos), cav=False)
dress('shirt', shirt)
emit(sleeve.pos, sleeve.normals(soften=2), sleeve.col, W[sleeve.src], {'sleeve': sleeve.q}, src=sleeve.src)
dress('pants', pants)
wear('shoes', SHOES); wear('gloves', GLOVES); wear('gloves2', KGLOVES)
HEADW = np.zeros((1, NB)); HEADW[0, bi['Head']] = 1
def headfit(part, folder, soften=0):
    f = Fit(folder); uvm = f.vt[f.fuv].mean(1); keep = ~((uvm[:, 0] > 0.86) & (uvm[:, 1] < 0.14)) if part == 'eyes' else np.ones(len(f.q), bool)       # the clear front of the eye is left off
    if part == 'eyes' and REAL is not None:                               # the ball is a real eye's size now (it was a third too big): its iris a touch larger to match
        fq = f.fuv.ravel(); vq = f.q.ravel()
        for sg in (1, -1):
            on = f.pos[:, 0] * sg > 0; pt = f.pos[on]; c3 = (pt.min(0) + pt.max(0)) / 2; dd = f.pos - c3; th = np.degrees(np.arccos(np.clip(dd[:, 2] / np.maximum(np.linalg.norm(dd, axis=1), 1e-9), -1, 1))); m_ = on[vq]; cu = f.vt[fq[m_][np.argsort(th[vq[m_]])[:4]]].mean(0); tv = np.full(len(f.vt), 180.0); tv[fq[m_]] = th[vq[m_]]; k = 0.88 + 0.12 * smoothstep(34, 75, tv); on_ = tv < 179; f.vt[on_] = cu + (f.vt[on_] - cu) * k[on_][:, None]
    put(part, f, f.pos, np.where(keep)[0], f.normals(), wts=np.repeat(HEADW, len(f.pos), 0)); return f
eyes_f = headfit('eyes', 'eyes/low-poly' if OPT.get('eyes') == 'low' else 'eyes/high-poly')
emit(pan_pos, pan_nrm, np.ones((len(pan_pos), 3)), pan_w, {'number': pan_quads}, uvs=pan_uv)
# lashes: single hairs along the lids, laid on the surface of MakeHuman's own lash model
_l = Fit('eyelashes/eyelashes01'); _e = np.concatenate([_l.q[:, [i, (i + 1) % 4]] for i in range(4)]); _es = np.sort(_e, 1); _ue, _uc = np.unique(_es, axis=0, return_counts=True); _nb = {}
for a, b in _ue[_uc == 1]: _nb.setdefault(a, []).append(b); _nb.setdefault(b, []).append(a)
_cn = np.bincount(_l.q.ravel(), minlength=len(_l.pos)); lv, lt, rngl, _seen = [], [], np.random.default_rng(3), set()
for st in [v for v in _nb if _cn[v] == 1]:
    for nx in _nb[st]:                                                    # walk each long side of each strip, corner to corner
        ch = [st, nx]
        while _cn[ch[-1]] != 1: ch.append([q for q in _nb[ch[-1]] if q != ch[-2]][0])
        if len(ch) > 7 and frozenset(ch) not in _seen: _seen.add(frozenset(ch))
_ch, _lab = [], []; _lc = sparse.csgraph.connected_components(sparse.coo_matrix((np.ones(len(_ue)), (_ue[:, 0], _ue[:, 1])), shape=(len(_l.pos),) * 2), directed=False)[1]
for fs in _seen:
    st = [v for v in fs if _cn[v] == 1][0]; c_ = [st]
    while len(c_) < len(fs): c_.append([q for q in _nb[c_[-1]] if q in fs and q not in c_][0])
    p_ = _l.pos[c_]; _ch.append(p_ if abs(p_[0][0]) < abs(p_[-1][0]) else p_[::-1]); _lab.append(_lc[c_[0]])
along = lambda c, t: (lambda s: np.stack([np.interp(t * s[-1], s, c[:, k]) for k in range(3)], -1))(np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(c, axis=0), axis=1))]))
for k_, c_ in enumerate(_ch):
    ey = eye_c * [np.sign(c_[0][0]), 1, 1]; m_ = [o for i, o in enumerate(_ch) if i != k_ and _lab[i] == _lab[k_]][0]
    if np.linalg.norm(c_ - ey, axis=1).mean() > np.linalg.norm(m_ - ey, axis=1).mean(): continue                      # the side by the lid carries the roots
    up = c_.mean(0)[1] > ey[1] - 0.001
    for t in np.linspace(0.03, 0.97, 40 if up else 22): r_, e_ = along(c_, t + 0.01 * rngl.normal()), along(m_, t + 0.02 * rngl.normal()); L = (0.70 if up else 0.42) * rngl.uniform(0.75, 1.1); d_ = (e_ - r_) * L; o = len(lv); w = 0.00020; ax = np.array([1.0, 0, 0]); md = r_ + d_ * 0.5 - np.array([0, 0.10 if up else -0.10, 0]) * np.linalg.norm(d_); lv += [r_ - ax * w, r_ + ax * w, md - ax * w * 0.7, md + ax * w * 0.7, r_ + d_]; lt += [[o, o + 1, o + 3], [o, o + 3, o + 2], [o + 2, o + 3, o + 4]]
lv = np.array(lv); emit(lv, np.tile([0, 0.4, 0.9], (len(lv), 1)), np.ones((len(lv), 3)), np.repeat(HEADW, len(lv), 0), {'lashes': np.array(lt)}, cav=False)
# cropped hair and beard: the scalp and the jaw over again, layer on layer. Colour: how thickly hair grows there, how long, which layer. The game lifts each layer off the skin.
hp, hn = skin.pos[sv], skin_n[sv]; fp_, fn_ = hp, hn
if REAL is not None: _pl = BD.make(muscle=MUSCLE, weight=WEIGHT, prop=PROP, arms=26, base=base, plain=True)['P']; fp_, fn_ = _pl[skin.src][sv], vertex_normals(_pl, body_faces, len(_pl))[skin.src][sv]          # where hair grows was drawn on the plain head, whose points are these same points
FD = FC.fields(np.concatenate([np.abs(fp_[:, :1]), fp_[:, 1:], fn_, lips[sv][:, None], (mask('mpfb_ears.jpg') * headv)[sv][:, None]], 1))
ALIAS = []
def shells(part, dens, length, n):
    keep = (is_head[sk_f].all(1)) & (dens[sk_f].max(1) > 0.04); q = sk_f[keep]; ids, qi = np.unique(q, return_inverse=True); qi = qi.reshape(q.shape); ALIAS.append(dict(start=int(cursor), n=n, ids=ids))
    for l in range(1, n + 1): emit(hp[ids], hn[ids], np.stack([dens[ids], length[ids], np.full(len(ids), l / n)], 1), W[skin.src][sv][ids], {part: qi}, uvs=sk_uv[ids], src=skin.src[sv][ids], cav=False)
    print('verts', part, n, 'x', len(ids), 'faces', len(q) * 2)
shells('hair', FD['scalp'], smoothstep(-0.002, 0.030, FD['edge']) * 0.85 + 0.15, HAIR_N)
shells('beard', FD['full'], FD['blen'], BEARD_N)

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
ALPHA = np.ones(len(COL))
COLB = np.concatenate([np.clip(np.round(COL * 255), 0, 255), np.round(ALPHA * 255)[:, None]], axis=1).astype(np.uint8)

# ------------------------------------------------------------------ write
g = glbmod.Glb()
a_pos = g.accessor(POS, glbmod.FLOAT, 'VEC3', target=34962, minmax=True)
a_nrm = g.accessor(np.round(NRM / np.maximum(np.linalg.norm(NRM, axis=1, keepdims=True), 1e-9) * 127), glbmod.BYTE, 'VEC3', normalized=True, target=34962)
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
              'copyright': 'Built from the MakeHuman base mesh, rig and weights (MPFB2 data, CC0) and body shapes from Meta\'s MHR (Apache 2.0).'},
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
    def hang_arms(d):                                       # the arms of the game's man hang lower than the source's: turn what is done to them too
        c, s_ = np.cos(TURN), np.sin(TURN); return np.stack([d[:, 0] * c - d[:, 1] * s_, d[:, 0] * s_ + d[:, 1] * c, d[:, 2]], 1)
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
    # whole faces: a heritage, a head shape, and a handful of features that go with nobody else's
    # a grown sportsman, not a boy: heavier brow and jaw, a fuller nose, narrower eyes
    MAN = {'head/head-age': 0.42, 'head/head-fat': -0.12, 'chin/chin-bones': 0.40, 'chin/chin-width': 0.18, 'chin/chin-prominent': 0.18, 'chin/chin-height': 0.12, 'eyebrows/eyebrows-trans': -0.42, 'eyebrows/eyebrows-angle': -0.22, 'eyes/eye-scale': -0.22, 'eyes/eye-height2': -0.22, 'nose/nose-scale-vert': 0.22, 'nose/nose-scale-depth': 0.22, 'nose/nose-hump': 0.15, 'mouth/mouth-scale-horiz': 0.18, 'mouth/mouth-upperlip-volume': -0.20, 'mouth/mouth-lowerlip-volume': -0.10, 'cheek/cheek-bones': 0.20, 'cheek/cheek-volume': -0.22, 'ears/ear-scale': 0.10}
    def arche(seed, race, **fix):
        r = np.random.default_rng(seed); L = []
        def pm(name, a, up='incr', dn='decr', p=0.75):                      # a feature one way or the other
            w = fix.get(name, MAN.get(name, 0) + (r.normal(0, a * 0.62) if r.random() < p else 0)); w = float(np.clip(w, -1.2 * a, 1.2 * a + MAN.get(name, 0))) if name not in fix else w; L.append((name + '-' + (up if w > 0 else dn), abs(w)))
        def one(name, a, p=0.5): w = fix.get(name, a * r.random() if r.random() < p else 0); L.append((name, w))
        def two(name, a, up='incr', dn='decr', p=0.6):
            w = fix.get(name, MAN.get(name, 0) + (r.normal(0, a * 0.62) if r.random() < p else 0))
            for q in 'lr': L.append((name.replace('/', '/' + q + '-') + '-' + (up if w > 0 else dn), abs(w)))
        sh = fix.get('shape', ['head/head-round', 'head/head-oval', 'head/head-square', 'head/head-rectangular', 'head/head-triangular', 'head/head-diamond', 'head/head-invertedtriangular'][r.integers(7)]); L.append((sh, fix.get('shapeK', 0.25 + 0.45 * r.random())))
        for n, a in (('head/head-scale-horiz', 0.35), ('head/head-scale-vert', 0.30), ('head/head-fat', 0.40), ('head/head-age', 0.45), ('forehead/forehead-scale-vert', 0.45), ('forehead/forehead-nubian', 0.35), ('forehead/forehead-temple', 0.4), ('nose/nose-scale-horiz', 0.55), ('nose/nose-scale-vert', 0.45), ('nose/nose-hump', 0.55), ('nose/nose-volume', 0.35), ('nose/nose-width1', 0.5), ('nose/nose-width2', 0.5), ('nose/nose-point-width', 0.6), ('nose/nose-scale-depth', 0.35), ('nose/nose-nostrils-width', 0.45),
                     ('mouth/mouth-scale-horiz', 0.45), ('mouth/mouth-lowerlip-volume', 0.55), ('mouth/mouth-upperlip-volume', 0.55), ('mouth/mouth-scale-vert', 0.3), ('mouth/mouth-cupidsbow', 0.4), ('chin/chin-width', 0.55), ('chin/chin-height', 0.40), ('chin/chin-prominent', 0.45), ('chin/chin-jaw-drop', 0.35), ('chin/chin-bones', 0.5)): pm(n, a)
        pm('nose/nose-point', 0.5, 'up', 'down'); pm('nose/nose-base', 0.4, 'up', 'down'); pm('mouth/mouth-trans', 0.3, 'up', 'down'); pm('mouth/mouth-angles', 0.35, 'up', 'down'); pm('eyebrows/eyebrows-angle', 0.45, 'up', 'down'); pm('eyebrows/eyebrows-trans', 0.40, 'up', 'down'); one('chin/chin-cleft-incr', 0.8, 0.3); one('eyebrows/eyebrows-trans-forward', 0.6, 0.6); one('mouth/mouth-laugh-lines-in', 0.6, 0.4)
        two('cheek/cheek-volume', 0.5); two('cheek/cheek-bones', 0.55); two('eyes/eye-scale', 0.35); two('eyes/eye-height2', 0.35); two('eyes/eye-corner1', 0.4, 'up', 'down'); two('eyes/eye-corner2', 0.4, 'up', 'down'); two('eyes/eye-trans', 0.3, 'in', 'out'); two('eyes/eye-bag', 0.45); two('eyes/eye-eyefold', 0.45, 'up', 'down'); two('ears/ear-scale', 0.45); two('ears/ear-wing', 0.5)
        return head_only(macro(race=race) + local(*[(n, w) for n, w in L if w > 0.02]))
    ARCHE = json.loads(OPT['arche']) if 'arche' in OPT else FACES
    MORPHS = [
        ('heavy', macro(weight=1.0) * 1.5 + local(('stomach/stomach-pregnant-incr', 0.35), ('torso/torso-scale-depth-incr', 0.4))),
        ('lean', macro(weight=0.0) * 1.3),
        ('muscular', macro(muscle=1.0) * 1.6 + local(('torso/torso-muscle-pectoral-incr', 0.6), ('neck/neck-scale-horiz-incr', 0.5))),
        ('slight', macro(muscle=0.0) * 1.2),
        ('belly', local(('stomach/stomach-pregnant-incr', 0.6))),
        ('shoulders', local(('torso/torso-vshape-incr', 1.2), ('torso/torso-muscle-dorsi-incr', 0.5))),
                        ('faceFull', local(('head/head-fat-incr', 1))),
        ('noseWide', local(('nose/nose-scale-horiz-incr', 1), ('nose/nose-flaring-incr', 0.6))), ('noseLong', local(('nose/nose-scale-vert-incr', 1))),
                ('jawWide', local(('chin/chin-width-incr', 1), ('chin/chin-bones-incr', 0.6))),
                ('lipsFull', local(('mouth/mouth-lowerlip-volume-incr', 1), ('mouth/mouth-upperlip-volume-incr', 1))),
                ('blink', local(('expression/units/caucasian/eye-left-closure', 1), ('expression/units/caucasian/eye-right-closure', 1))),
        ('smile', local(('expression/units/caucasian/mouth-corner-puller', 0.8), ('expression/units/caucasian/cheek-up' if False else 'expression/units/caucasian/mouth-elevation', 0.15))),
        ('shout', local(('expression/units/caucasian/mouth-open', 1.0), ('expression/units/caucasian/mouth-corner-puller', 0.35))),
        ('earsBig', local(('ears/r-ear-scale-incr', 1), ('ears/l-ear-scale-incr', 1))),
    ]
    if REAL is None: MORPHS += [('f%d' % (i + 1), arche(sd, tuple(rc), **(fx[0] if fx else {}))) for i, (sd, rc, *fx) in enumerate(ARCHE)]
    else: MORPHS += [('f%d' % (i + 1), None) for i in range(sum(k.startswith('f_') for k in REAL.files))]                     # heads, builds and the blink are Meta's real people (tools/mhr/person.py)
    own = lambda n: None if REAL is None else REAL[{'blink': 'blink'}.get(n, ('f_' + n[1:]) if n[0] == 'f' and n[1:].isdigit() else 'b_' + n)] if {'blink': 'blink'}.get(n, ('f_' + n[1:]) if n[0] == 'f' and n[1:].isdigit() else 'b_' + n) in REAL.files else None
    out = {'verts': int(len(POS)), 'alias': [dict(start=a['start'], n=a['n'], ids=base64.b64encode(a['ids'].astype(np.uint16).tobytes()).decode()) for a in ALIAS], 'morphs': []}
    real = np.ones(len(POS), bool)
    for a in ALIAS: real[a['start']:a['start'] + a['n'] * len(a['ids'])] = False                     # the layers of hair move with the skin they stand on
    for name, d in MORPHS:
        o_ = own(name); d = o_.astype(float) if o_ is not None else hang_arms(d) * 0.1 * S
        dv = np.einsum('ij,ijk->ik', SRCW, d[SRC])                                  # decimetres to metres, and the game's scale
        mag = np.abs(dv).max(axis=1)
        idx = np.where((mag > 0.0003) & real)[0]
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

