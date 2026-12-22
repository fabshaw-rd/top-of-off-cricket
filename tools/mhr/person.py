"""Step 4. Meta's people in our player's skin: Wear().points(surface) gives all our points (body and MakeHuman's helper points) for one of Meta's bodies standing in our pose.
   python3 person.py : writes /home/claude/model/mhr.npz, which cook/body.py puts on the player"""
import numpy as np, sys
from scipy.sparse import coo_matrix, diags, eye
from scipy.sparse.linalg import splu
from scipy.spatial import cKDTree
import mhr, shape as S
from fit import P as OLD, F, vnorm
B = S.B; NB = 13380
def ss(a, b, x): t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
class Wear:
    def __init__(s):
        r = np.load(B + 'reg.npz'); s.T3 = mhr.F[r['bf']]; s.w = r['bw']; s.sure = r['sure'].copy(); s.ball = r['ball']; s.sure[s.ball] = False; s.X = r['X']; s.eye = {1: (r['eye0'], r['eyeL']), -1: (r['eye0'] * [-1, 1, 1], r['eyeR'])}; s.k = float(r['eyeK'])
        e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(NB, NB)).tocsr(); A = ((A + A.T) > 0).astype(float); L = diags(1 / np.maximum(np.asarray(A.sum(1)).ravel(), 1)) @ A - eye(NB); Q = (L.T @ L).tocsr(); u = ~s.sure; s.Q = Q; s.lu = splu((Q[u][:, u] + 1e-9 * eye(u.sum())).tocsc()); s.Qus = Q[u][:, s.sure]
        s.foot = ss(.10, .19, OLD[:NB, 1]); s.R0 = s.X - s.sample(S.person(S.ID0))                                  # what is left over where the two were matched
        s.R0[~s.sure] = 0; X0 = OLD[:NB]; rest = np.arange(NB, len(OLD)); d, i = cKDTree(X0[s.sure]).query(OLD[rest], k=10); s.hi = np.where(s.sure)[0][i]; g = 1 / (d + .002) ** 2; s.hw = g / g.sum(1, keepdims=True); s.rest = rest
        import show; b = show.base; s.eyes = {sg: np.array(sorted({v for f, g_ in zip(b.faces, b.face_group) if g_ == 'helper-%s-eye' % c for v in f.tolist()} | {v for f, g_ in zip(b.faces, b.face_group) if g_ == 'joint-%s-eye' % c for v in f.tolist()})) for sg, c in ((1, 'l'), (-1, 'r'))}
        s.lidv = {sg: np.where(r['lid'] & s.sure & (X0[:, 0] * sg > 0))[0] for sg in (1, -1)}
    def sample(s, V): return np.einsum('ij,ijk->ik', s.w, V[s.T3])
    def fill(s, U): U = U.copy(); U[~s.sure] = s.lu.solve(-(s.Qus @ U[s.sure])); return U
    def moved(s, dV, base=None):
        """a change of Meta's surface, as a change of ours"""
        U = s.fill(s.sample(dV)) * s.foot[:, None]; H = (U[s.hi] * s.hw[..., None]).sum(1); O = np.vstack([U, H])
        for sg, v in s.eyes.items(): O[v] = U[s.lidv[sg]].mean(0)
        return O
    def points(s, V):
        T = s.sample(V) + s.R0; U = np.where(s.sure[:, None], T - s.X, 0); U = s.fill(U); X = s.X + U; D = (X - OLD[:NB]) * s.foot[:, None]; H = (D[s.hi] * s.hw[..., None]).sum(1); O = OLD + np.vstack([D, H])
        for sg, v in s.eyes.items(): a, b = s.eye[sg]; O[v] = b + U[s.lidv[sg]].mean(0) + (OLD[v] - a) * s.k
        return O

# who is who: numbers of heads picked by eye from a few hundred of Meta's people (tools/mhr/heads.py draws them); ten of South Asia, eight of Europe and its old colonies, six of Africa and the Caribbean
HEADS = [1002, 1043, 1029, 1052, 1019, 1060, 1058, 1022, 1051, 1066,  1031, 1001, 1040, 1021, 1050, 1012, 1064, 1023,  1006, 1057, 1042, 1013, 1077, 1033]
PLAYER = dict(chest=102, waist=83, belly=86, hips=99, neck=39.5, thigh=59, calf=39, arm=33.5, forearm=28.3, shoulders=57.5, kg=79)
BUILDS = dict(heavy=dict(chest=114, waist=106, belly=110, hips=111, neck=43.5, thigh=66, calf=42, arm=37, forearm=30.5, kg=101), lean=dict(chest=96, waist=77, belly=79, hips=94, neck=37.2, thigh=54, calf=36.5, arm=30.5, forearm=27, kg=69),
              muscular=dict(chest=109, waist=84, belly=86, hips=102, neck=42, thigh=62.5, calf=41, arm=38, forearm=31, shoulders=60, kg=88), slight=dict(chest=93, waist=77, belly=80, hips=93, neck=36.8, thigh=52.5, calf=35.8, arm=28.8, forearm=26, shoulders=55, kg=65),
              belly=dict(chest=103, waist=97, belly=104, hips=101, neck=39.5, thigh=59, calf=39, arm=33.5, forearm=28.3, shoulders=57.5), shoulders=dict(chest=105, waist=83, belly=86, hips=99, neck=40, thigh=59, calf=39, arm=34.5, forearm=28.6, shoulders=61.5))
def head(n, k=0.95): return np.random.default_rng(n).normal(0, 1, 20) * k
def fit_heads(W, x):
    """Meta's people are of every weight, and cheeks and jaw carry it. These men play for their country: each face is drawn in towards a sportsman's, by the smallest change that does it, and stays his own."""
    X = OLD[:NB]; ax, sg = np.abs(X[:, 0]), np.sign(X[:, 0]); box = lambda y0, y1, x0, z0, z1: np.where(W.sure & (X[:, 1] > y0) & (X[:, 1] < y1) & (ax > x0) & (X[:, 2] > z0) & (X[:, 2] < z1))[0]; jaw, bone = box(1.597, 1.640, .043, .045, .105), box(1.652, 1.672, .058, .055, .10)
    dB = np.stack([W.sample(S.BAS[20 + i]) for i in range(20)]); G = np.stack([(dB[:, v, 0] * sg[v]).mean(1) for v in (jaw, bone)]); out = []
    for n in HEADS:
        h = head(n); y = x.copy(); y[20:40] = h; P = W.sample(S.person(y)); j, c = [(P[v, 0] * sg[v]).mean() for v in (jaw, bone)]; c1 = .0735 + .5 * (c - .0735); j1 = c1 * (.890 + .45 * (j / c - .95)); out.append(h + G.T @ np.linalg.solve(G @ G.T + 1e-9 * np.eye(2), np.array([j1 - j, c1 - c])))
    return out
if __name__ == '__main__':
    W = Wear(); x = S.find(PLAYER, soft=1.3); base = S.person(x); P = W.points(base); t = S.tape(base); print('player', {k: round(float(v), 1) for k, v in t.items()}); out = dict(P=P, D=P - OLD, ident=x)
    for n, want in BUILDS.items():
        y = S.find(want, near=x, soft=0.8); V = S.person(y); t = S.tape(V); print('%-10s' % n, {k: (round(float(t[k]), 1), v) for k, v in want.items()}, 'reach %.1f' % np.abs(y - x).max()); out['b_' + n] = W.moved(V - base).astype(np.float32)
    from fit import J
    k = ss(J['Neck'][1] - .03, J['Neck'][1] + .05, OLD[:, 1])[:, None]                                      # a head only: nothing moves below the collar, and its place on the neck stays
    for i, h in enumerate(fit_heads(W, x)): y = x.copy(); y[20:40] = h; out['f_%d' % (i + 1)] = (W.moved(S.person(y) - base) * k).astype(np.float32)
    # a blink, made of Meta's own expressions: the upper lids come down to meet the lower
    m = mhr.Model(); E = np.stack([((S.K0[:, :, :3] @ m.S[45 + i].reshape(-1, 3)[:, :, None])[:, :, 0] / 100) for i in range(72)]); r = np.load(B + 'rim.npz'); rid = r['rid']; n = len(rid) // 2; A = np.stack([W.sample(e) for e in E]); rows, rhs = [], []
    X = P[:NB]
    for h, sg in ((0, 1), (n, -1)):
        l = rid[h:h + n]; a, b = l[:14], l[14:]; low = X[b]; xl = X[a][:, 0] * sg; o = np.argsort(low[:, 0] * sg); ty = np.interp(xl, (low[:, 0] * sg)[o], low[o, 1]); rows.append(A[:, a, 1].T * 30); rhs.append((ty - X[a][:, 1]) * 30); rows.append(A[:, b, 1].T * 12); rhs.append(np.zeros(len(b)))
    far = np.where(W.sure & (np.minimum(np.linalg.norm(OLD[:NB] - W.eye[1][0], axis=1), np.linalg.norm(OLD[:NB] - W.eye[-1][0], axis=1)) > .035) & (OLD[:NB, 1] > 1.5))[0][::4]; rows.append(A[:, far].reshape(72, -1).T * 1.0); rhs.append(np.zeros(len(far) * 3)); rows.append(np.eye(72) * .002); rhs.append(np.zeros(72))
    e = np.linalg.lstsq(np.vstack(rows), np.concatenate(rhs), rcond=None)[0]; dv = np.tensordot(e, E, 1); u = W.sample(dv); l = rid[:14]; print('blink: lid falls %.1f mm of %.1f; weights up to %.1f' % (-u[l, 1].min() * 1e3, (rhs[0].min() / -30) * 1e3, np.abs(e).max())); out['blink'] = W.moved(dv).astype(np.float32)
    # nobody stares: at rest the lids already hang a little
    rest_ = 0.17 * out['blink']; P = P + rest_; out['P'] = P; out['D'] = P - OLD; out['blink'] = out['blink'] - rest_
    # how the bones hold the skin: Meta's, learned from scans of moving people; hands and head stay as they were, the rest of the head and the gloves were fitted to those
    import joints as Q; from fit import order, z as OZ; W0 = OZ['W'][:, :]; m_ = Q.weights(W, order); WM = mhr.Model(corr=False).WM @ m_; N_ = np.einsum('ij,ijk->ik', W.w, WM[W.T3]); N_ = np.where(W.sure[:, None], N_, W0[:NB]); hd = W0[:NB, [i for i, n in enumerate(order) if 'Hand' in n]].sum(1); he = W0[:NB, order.index('Head')]
    k_ = np.maximum(np.maximum(ss(.35, .9, hd), ss(.55, .98, he)), 1 - W.foot)[:, None]; N_ = N_ * (1 - k_) + W0[:NB] * k_; N_ /= N_.sum(1, keepdims=True); H_ = (N_[W.hi] * W.hw[..., None]).sum(1); H_ = np.where(W0[NB:, order.index('Head')][:, None] > .9, W0[NB:], H_); out['W'] = np.vstack([N_, H_ / np.maximum(H_.sum(1, keepdims=True), 1e-9)]); out['order'] = np.array(order)
    # the arms hang lower here than in the pose the cook starts from: say the change in that pose
    import body as BD; t = BD.make(arms=26, base=__import__('show').base, plain=True)['turn']; c, s_ = np.cos(-t), np.sin(-t); D = P - OLD; out['D0'] = np.stack([D[:, 0] * c - D[:, 1] * s_, D[:, 0] * s_ + D[:, 1] * c, D[:, 2]], 1)
    np.savez('/home/claude/model/mhr.npz', **out)
