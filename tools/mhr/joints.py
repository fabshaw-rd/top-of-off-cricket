"""Step 5. How a real body changes shape as its joints bend. Takes the game's own recorded poses, puts Meta's body through each, and says what must be added
to our resting skin so that, carried by our bones, it looks the same."""
import numpy as np, json, base64
import mhr, shape as S, person as PS
from fit import order, F, J as JJ, vnorm
NB = 13380
def load(fn='/home/claude/model/poses.json'):
    d = json.load(open(fn)); M = np.frombuffer(base64.b64decode(d['m']), np.float32).reshape(d['n'], len(d['bones']), 3, 4).astype(np.float64); return [b.replace('mixamorig', '').replace(':', '') for b in d['bones']], M, np.array(d['tags'])
MAP = dict(root='Hips', c_spine0='Spine', c_spine1='Spine1', c_spine2='Spine2', c_spine3='Spine2', c_neck='Neck', c_head='Head')
for a, b in (('l', 'Left'), ('r', 'Right')): MAP.update({a + '_clavicle': b + 'Shoulder', a + '_uparm': b + 'Arm', a + '_lowarm': b + 'ForeArm', a + '_wrist': b + 'Hand', a + '_upleg': b + 'UpLeg', a + '_lowleg': b + 'Leg', a + '_foot': b + 'Foot', a + '_ball': b + 'ToeBase'})
JO = [j for j in mhr.joints if j in MAP]; A0, P0, _ = mhr.fk(S.X0); s0 = np.cbrt(np.linalg.det(A0)); G0 = A0 / s0[:, None, None]
def euler(R): return np.stack([np.arctan2(R[..., 2, 1], R[..., 2, 2]), -np.arcsin(np.clip(R[..., 2, 0], -1, 1)), np.arctan2(R[..., 1, 0], R[..., 0, 0])], -1)
def fit_pose(bones, M):
    """our bones -> Meta's pose numbers"""
    N = len(M); bi = {b: i for i, b in enumerate(bones)}; X = np.tile(S.X0, (N, 1)); G = np.tile(G0, (N, 1, 1, 1)); want = []; rows = []
    full = lambda j: mhr.jid[j]; pose = [i for i, n in enumerate(mhr.names[:136]) if not n.startswith('root_t') and not any(k in n for k in ('thumb', 'index', 'middle', 'ring', 'pinky', 'flexible'))]
    for j in range(127):
        p = mhr.par[j]; n = mhr.joints[j]
        if n in MAP: R = M[:, bi[MAP[n]], :, :3]; G[:, j] = R @ G0[j]; e = euler(np.swapaxes(G[:, p] @ mhr._pm[j], -1, -2) @ G[:, j]) if p >= 0 else None; 
        elif p >= 0: G[:, j] = G[:, p] @ (G0[p].T @ G0[j]); continue
        else: continue
        if e is not None:
            for k in range(3): rows.append(j * 7 + 3 + k); want.append(e[:, k])
    want = np.stack(want, 1); rows = np.array(rows); r0 = (S.X0 @ mhr.T[rows, :249].T); wr = np.array([(rows // 7 == mhr.jid[a + '_wrist']) for a in 'lr'])
    T = mhr.T[rows][:, pose].copy(); W = np.ones(len(rows)); row = lambda n: np.where(rows == mhr.jid[n] * 7 + 3)[0][0]
    for a in 'lr':                                                       # the turn of a forearm: ours has some in the forearm bone and some in the hand, theirs all between elbow and wrist. The same for a shin.
        for up, lo, tw in (('_lowarm', '_wrist', '_lowarm_twist'), ('_lowleg', '_foot', '_lowleg_twist')): want[:, row(a + lo)] += want[:, row(a + up)]; W[row(a + up)] = 0; T[row(a + lo)] = 0; T[row(a + lo), pose.index(mhr.nid[a + tw])] = 1
    b = want - r0; b = (b + np.pi) % (2 * np.pi) - np.pi; dx = np.linalg.lstsq(np.vstack([T * W[:, None], np.eye(len(pose)) * .06]), np.vstack([(b * W).T, np.zeros((len(pose), N))]), rcond=None)[0].T; X[:, pose] += dx
    for i, k in enumerate(pose):                                          # nobody's joints go further than people's do
        if mhr.names[k] in mhr.lim: lo, hi = mhr.lim[mhr.names[k]]; X[:, k] = np.clip(X[:, k], lo - .1, hi + .1)
    return X, G
_, _, jp0 = mhr.fk(S.X0); H0 = mhr.shapes_on(jp0)
class Flesh:
    """what bending adds to the resting surface, for some of our points"""
    def __init__(s, wear, idx=None):
        from scipy.sparse import csr_matrix, save_npz, load_npz, hstack
        import os
        s.idx = np.where(wear.sure)[0]; T3, w = wear.T3[s.idx], wear.w[s.idx].astype(np.float32); fn = '/home/claude/model/flesh.npz'
        if not os.path.exists(fn) or os.path.getmtime(fn) < os.path.getmtime(PS.B + 'reg.npz'):
            C = mhr.L['corrective_blendshapes']; out = []
            for k in range(0, len(s.idx), 600): q = np.einsum('ij,kijc->kic', w[k:k + 600], C[:, T3[k:k + 600]]).reshape(3000, -1); q[np.abs(q) < 2e-3] = 0; out.append(csr_matrix(q))         # a fiftieth of a millimetre is nothing
            save_npz(fn, hstack(out).tocsr()); del C
        s.C = load_npz(fn).tocsr(); s.K = np.einsum('ij,ijkl->ikl', w, S.K0[T3][..., :3]) / 100; s.foot = wear.foot[s.idx]
    def __call__(s, X):
        """(poses, points, 3): metres, in our standing pose"""
        _, _, jp = mhr.fk(X); h = (mhr.shapes_on(jp) - H0).astype(np.float32); D = np.asarray((s.C.T @ h.T).T).reshape(len(X), -1, 3); return np.einsum('ikl,nil->nik', s.K, D) * s.foot[None, :, None]
def weights(wear, bones):
    """Meta's hold of bone on skin, for our bones and helpers. Points it does not know keep ours."""
    bi = {b: i for i, b in enumerate(bones)}; m = np.zeros((127, len(bones))); 
    fam = {'c_spine0': 'Spine', 'c_spine1': 'Spine1', 'c_spine2': 'Spine2', 'c_spine3': 'Spine2', 'root': 'Hips', 'body_world': 'Hips'}
    for i, n in enumerate(mhr.joints):
        j = i
        while mhr.joints[j] not in MAP and mhr.joints[j] not in fam and mhr.par[j] >= 0: j = mhr.par[j]
        t = MAP.get(mhr.joints[j]) or fam[mhr.joints[j]]
        if n[2:5] in ('thu', 'ind', 'mid', 'rin', 'pin'): 
            f = n[2:].rstrip('0123456789').replace('_null', ''); d = ''.join(c for c in n[2:] if c.isdigit()); sd = 'Left' if n[0] == 'l' else 'Right'; d = d or '3'; t = sd + 'Hand' + ('' if d == '0' else f.capitalize() + d); t = t if t in bi else sd + 'Hand'
        m[i, bi[t]] = 1
    return m
