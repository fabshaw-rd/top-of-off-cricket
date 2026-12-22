"""Meta's MHR body (Apache 2.0, github.com/facebookresearch/MHR) in plain numpy: only what our cook needs.
A Model holds some of its points (all by default) and gives their places for a pose and a build."""
import numpy as np, os
D = os.environ.get('MHR', '/home/claude/scratch/bodies/assets')
Z = np.load(D + '/rig.npz'); L = np.load(D + '/lod1.npz')
names = [str(n) for n in Z['parameter_names']]; joints = [str(n) for n in Z['joint_names']]; T = Z['parameter_transform'].astype(float); nid = {n: i for i, n in enumerate(names)}; jid = {n: i for i, n in enumerate(joints)}
par = Z['joint_parents'].astype(int); off = Z['joint_offsets'].astype(float); pre = Z['joint_prerotations'].astype(float); ibp = Z['inverse_bind_pose'].astype(float)
lim = {names[i]: (float(a), float(b)) for i, a, b in zip(Z['limit_parameter_index'], Z['limit_min'], Z['limit_max'])}
F = L['faces'].astype(np.int64); NV = len(L['base_shape'])
def qm(a, b):
    x1, y1, z1, w1 = a[..., 0], a[..., 1], a[..., 2], a[..., 3]; x2, y2, z2, w2 = b[..., 0], b[..., 1], b[..., 2], b[..., 3]
    return np.stack((w1 * x2 + x1 * w2 + y1 * z2 - z1 * y2, w1 * y2 - x1 * z2 + y1 * w2 + z1 * x2, w1 * z2 + x1 * y2 - y1 * x2 + z1 * w2, w1 * w2 - x1 * x2 - y1 * y2 - z1 * z2), -1)
def mat(q):
    x, y, z, w = np.moveaxis(q, -1, 0); return np.stack([1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)], -1).reshape(q.shape[:-1] + (3, 3))
def eul(e):
    r, p, y = np.moveaxis(e, -1, 0) * 0.5; cy, sy, cp, sp, cr, sr = np.cos(y), np.sin(y), np.cos(p), np.sin(p), np.cos(r), np.sin(r)
    return np.stack((sr * cp * cy - cr * sp * sy, cr * sp * cy + sr * cp * sy, cr * cp * sy - sr * sp * cy, cr * cp * cy + sr * sp * sy), -1)
_pm, _pt = mat(pre), off
levels = []; _dep = np.zeros(127, int)
for i in range(127): _dep[i] = 0 if par[i] < 0 else _dep[par[i]] + 1
for d in range(_dep.max() + 1): levels.append(np.where(_dep == d)[0])
_ix, _wt = Z['0.sparse_indices'], Z['0.sparse_weight'].astype(float)
from scipy.sparse import csr_matrix
_net = csr_matrix((_wt, (_ix[0], _ix[1])), shape=(3000, 125 * 6)); IBM = mat(ibp[:, 3:7]); IBT = ibp[:, :3]; IBS = ibp[:, 7]
def fk(x):
    """x: (..., 249) pose and size numbers -> world (rotation * scale) and place of each joint, in centimetres, and the joint numbers"""
    x = np.asarray(x, float); sh = x.shape[:-1]; jp = (x @ T[:, :x.shape[-1]].T).reshape(sh + (127, 7)); t = jp[..., :3] + off; R = _pm @ mat(eul(jp[..., 3:6])); s = np.exp2(jp[..., 6])
    A = np.empty(sh + (127, 3, 3)); P = np.empty(sh + (127, 3)); loc = R * s[..., None, None]
    for l in levels:
        if par[l[0]] < 0: A[..., l, :, :] = loc[..., l, :, :]; P[..., l, :] = t[..., l, :]
        else: p = par[l]; A[..., l, :, :] = A[..., p, :, :] @ loc[..., l, :, :]; P[..., l, :] = P[..., p, :] + (A[..., p, :, :] @ t[..., l, :, None])[..., 0]
    return A, P, jp
def shapes_on(jp):
    e = jp[..., 2:, 3:6]; cx, sx, cy, sy, cz, sz = np.cos(e[..., 0]), np.sin(e[..., 0]), np.cos(e[..., 1]), np.sin(e[..., 1]), np.cos(e[..., 2]), np.sin(e[..., 2])
    f = np.stack([cy * cz - 1, sx * sy * cz - cx * sz, cx * sy * cz + sx * sz, cy * sz, sx * sy * sz + cx * cz - 1, cx * sy * sz - sx * cz], -1).reshape(jp.shape[:-2] + (750,)); return np.maximum(0, (_net @ f.reshape(-1, 750).T).T).reshape(jp.shape[:-2] + (3000,))
class Model:
    def __init__(s, idx=None, corr=True):
        idx = np.arange(NV) if idx is None else np.asarray(idx); s.idx = idx; n = len(idx); s.n = n; s.base = L['base_shape'][idx].astype(np.float32); s.S = L['shape_vectors'][:, idx].reshape(117, -1).astype(np.float32); s.I = L['skin_indices'][idx].astype(int); s.W = L['skin_weights'][idx].astype(np.float32)
        s.C = L['corrective_blendshapes'][:, idx].reshape(3000, -1).astype(np.float32) if corr else None
        s.WM = csr_matrix((s.W.ravel(), (np.repeat(np.arange(n), 8), s.I.ravel())), shape=(n, 127)).toarray().astype(np.float32)
    def rest(s, ident=None, expr=None):
        v = s.base.reshape(-1).copy()
        if ident is not None: v += np.asarray(ident, np.float32) @ s.S[:len(ident)]
        if expr is not None: v += np.asarray(expr, np.float32) @ s.S[45:45 + len(expr)]
        return v
    def __call__(s, x, ident=None, expr=None, corr=True, parts=False):
        """one pose -> points (metres), joints (metres)"""
        A, P, jp = fk(x); v = s.rest(ident, expr)
        if corr and s.C is not None: h = shapes_on(jp); on = h > 1e-7; v = v + h[on].astype(np.float32) @ s.C[on]
        B = A @ IBM * IBS[:, None, None]; b = P + (A @ IBT[..., None])[..., 0]; M = np.concatenate([B, b[..., None]], -1).reshape(127, 12).astype(np.float32); K = (s.WM @ M).reshape(s.n, 3, 4); v = v.reshape(-1, 3); o = (K[:, :, :3] @ v[:, :, None])[:, :, 0] + K[:, :, 3]
        return (o / 100, P / 100, K) if parts else (o / 100, P / 100)
def zero(): return np.zeros(249)
