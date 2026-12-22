"""Step 1. Stand Meta's body exactly where our player stands and give it his limb lengths and, as nearly as its people allow, his build.
   Left and right are held the same. python3 fit.py"""
import numpy as np, sys, time
from scipy.spatial import cKDTree
from scipy.optimize import lsq_linear
import mhr
import os; B = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'data') + '/'
z = np.load('/home/claude/model/body_plain.npz', allow_pickle=True); P = z['P'].astype(float); order = list(z['order']); J = {n: z['J'][i] for i, n in enumerate(order)}; TT = {n: z['T'][i] for i, n in enumerate(order)}; q = z['faces']
def trif(q): f = np.concatenate([q[:, [0, 1, 2]], q[:, [0, 2, 3]]]); return f[(f[:, 0] != f[:, 1]) & (f[:, 1] != f[:, 2]) & (f[:, 0] != f[:, 2])]
F = trif(q)
def vnorm(V, F): n = np.zeros_like(V); f = np.cross(V[F[:, 1]] - V[F[:, 0]], V[F[:, 2]] - V[F[:, 0]]); [np.add.at(n, F[:, i], f) for i in range(3)]; return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)
if __name__ == '__main__':
    n0 = vnorm(P, F); cen = P[F].mean(1); fn = np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12); used = np.unique(F); QP = np.vstack([P[used], cen]); QN = np.vstack([n0[used], fn])
    # inside of the mouth and the sockets are not surface: leave out points that others cover closely in front
    tree = cKDTree(QP)
    BOTH = [n[2:] for n in mhr.names[:136] if n.startswith('l_')]; MID = ['root_ty', 'root_tz', 'root_rx', 'spine_bend0', 'spine_bend1', 'neck_bend', 'head_bend']; SC = [n for n in mhr.names if n.startswith('scale_') and not n.startswith('scale_r_') and not n.startswith('scale_l_') and 'eye' not in n and 'knock' not in n and 'ankle' not in n] + [n[8:] for n in mhr.names if n.startswith('scale_l_')]
    par = []                                                                     # each: (name, which numbers it moves, how freely)
    for n in MID: par.append((n, [mhr.nid[n]], (100 if n in ('root_ty', 'root_tz') else 0.6)))
    for n in BOTH: par.append((n, [mhr.nid['l_' + n], mhr.nid['r_' + n]], 0.7 if not any(k in n for k in ('thumb', 'index', 'middle', 'ring', 'pinky')) else 0.45))
    for n in SC: par.append((n, [mhr.nid[n]] if n in mhr.nid else [mhr.nid['scale_l_' + n], mhr.nid['scale_r_' + n]], 0.5))
    par += [('hip_width_f', [mhr.nid['hip_width_flexible']], 0.5), ('spine_f', [mhr.nid['spine_length_flexible']], 0.5), ('neck_f', [mhr.nid['neck_length_flexible']], 0.5), ('sh_f', [mhr.nid['shoulder_width_flexible']], 0.5)]
    NP = len(par); NI = 45; x = np.zeros(NP + NI); sig = np.r_[[p[2] for p in par], np.full(NI, 1.3)]
    def full(x):
        X = np.zeros(249)
        for (n, ids, _), v in zip(par, x): X[ids] = v
        return X
    V0, _ = mhr.Model(corr=False)(mhr.zero()); left = np.where(V0[:, 0] > -0.004)[0]; mk = np.load(B + 'marks.npz'); mv = mhr.F[mk['mt']]; mp = np.einsum('ij,ijk->ik', mk['fw'], P[F[mk['ft']]]); mside = V0[mv].mean(1)[:, 0] > -0.002; mv, mw, mp = mv[mside], mk['mw'][mside], mp[mside]
    rng = np.random.default_rng(1); head = V0[:, 1] > 1.50; hand = V0[:, 0] > 0.55; foot = V0[:, 1] < 0.10
    sub = np.unique(np.concatenate([rng.choice(left[head[left]], 900, False), rng.choice(left[hand[left]], 700, False), rng.choice(left[foot[left]], 250, False), rng.choice(left[~(head | hand | foot)[left]], 1500, False), mv.ravel()])); pos = np.full(mhr.NV, -1); pos[sub] = np.arange(len(sub)); m = mhr.Model(sub); mvi = pos[mv]
    pair = {'l_uparm': 'LeftArm', 'l_lowarm': 'LeftForeArm', 'l_wrist': 'LeftHand', 'l_upleg': 'LeftUpLeg', 'l_lowleg': 'LeftLeg', 'l_foot': 'LeftFoot', 'c_head': 'Head'}
    for f, g in (('thumb', 'Thumb'), ('index', 'Index'), ('middle', 'Middle'), ('ring', 'Ring'), ('pinky', 'Pinky')):
        for k in (1, 2, 3): pair['l_%s%d' % (f, k)] = 'LeftHand%s%d' % (g, k)
        pair['l_%s_null' % f] = ('T', 'LeftHand%s3' % g)
    jn = list(pair); ji = [mhr.jid[a] for a in jn]; jt = np.array([TT[b[1]] if isinstance(b, tuple) else J[b] for b in pair.values()]); 
    def run(x, wj, ws, wm, wreg, it, dist, scale_free=True):
        for k in range(it):
            v, j = m(full(x), x[NP:]); n = None
            f0 = v; d, i = tree.query(v, k=12); nv = normals_of(x)
            good = (QN[i] * nv[:, None]).sum(2) > 0.35; dd = np.where(good, d, 9); b = dd.argmin(1); r = np.arange(len(v)); dm = dd[r, b]; ii = i[r, b]; w = np.where(dm < dist, 1 / (1 + (dm / (0.35 * dist)) ** 2), 0) * ws
            def res(v, j): return np.concatenate([((v - QP[ii]) * QN[ii]).sum(1) * w * 1.0, ((v - QP[ii]) * (w * 0.15)[:, None]).ravel(), ((j[ji] - jt) * wjv[:, None] * wj).ravel(), ((np.einsum('ij,ijk->ik', mw, v[mvi]) - mp) * wm).ravel()])
            wjv = np.array([0.35 if a in ('l_uparm', 'l_upleg', 'c_head', 'l_foot') else (1.0 if a in ('l_lowarm', 'l_wrist', 'l_lowleg') else 0.8) for a in jn]); r0 = res(v, j); A = np.empty((len(r0), len(x)), np.float32)
            for a in range(len(x)): h = 1e-3 * max(1, sig[a]); y = x.copy(); y[a] += h; A[:, a] = (res(*m(full(y), y[NP:])) - r0) / h
            A2 = np.vstack([A, np.diag(wreg / sig)]); b2 = np.r_[-r0, -wreg * x / sig]; dx = np.linalg.lstsq(A2, b2, rcond=None)[0]; mx = np.abs(dx / sig).max(); x = x + dx * min(1, 1.2 / mx)
        print('fit: surface %.1f mm (95%% %.1f)  joints %.1f mm  face points %.1f mm  build %.2f' % (np.median(dm[dm < 9]) * 1e3, np.percentile(dm[dm < 9], 95) * 1e3, np.linalg.norm(j[ji] - jt, axis=1).mean() * 1e3, np.linalg.norm(np.einsum('ij,ijk->ik', mw, v[mvi]) - mp, axis=1).mean() * 1e3, np.sqrt((x[NP:] ** 2).mean())), flush=True); return x
    full_m = mhr.Model()
    def normals_of(x): v, _ = full_m(full(x), x[NP:]); return vnorm(v, mhr.F)[sub]
    t = time.time(); x[par.index(next(p for p in par if p[0] == 'root_ty'))] = 8
    x = run(x, 1.0, 0.0, 1.0, 0.02, 12, 0.2); x = run(x, 0.6, 0.06, 0.4, 0.02, 6, 0.06); x = run(x, 0.3, 0.12, 0.3, 0.015, 8, 0.03); x = run(x, 0.2, 0.15, 0.25, 0.012, 6, 0.02); print(round(time.time() - t), 's')
    v, j = full_m(full(x), x[NP:]); np.savez(B + 'fit.npz', x=full(x), ident=x[NP:], v=v, j=j); print({a: ((j[k] - t_) * 1e3).round(0).tolist() for a, k, t_ in zip(jn, ji, jt)}); print({p[0]: round(float(v_), 2) for p, v_ in zip(par, x) if p[0].startswith('scale')})
