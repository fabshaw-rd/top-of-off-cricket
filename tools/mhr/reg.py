"""Step 2. Lay our player's own mesh on Meta's body, so that every point of ours has a place on it. Writes for each of our points: triangle, place in it, and how sure we are."""
import numpy as np, time
from scipy.spatial import cKDTree
from scipy.sparse import coo_matrix, diags, eye, vstack as sv
from scipy.sparse.linalg import splu
import mhr
from fit import P, F, vnorm, B, trif, q
f = np.load(B + 'fit.npz'); V = f['v']; MF = mhr.F; NB = 13380; X0 = P[:NB]
def closest(p, V, F, tree, n, want, k=24):
    """nearest place on the surface among faces that look the same way: face, place, distance"""
    _, c = tree.query(p, k=k); best = np.full(len(p), 9.0); bf = np.zeros(len(p), int); bw = np.zeros((len(p), 3)); 
    for j in range(k):
        t = c[:, j]; a, b, d = V[F[t, 0]], V[F[t, 1]], V[F[t, 2]]; w = bary_clamp(p, a, b, d); x = w[:, :1] * a + w[:, 1:2] * b + w[:, 2:] * d; r = np.linalg.norm(x - p, axis=1); al = (n[t] * want).sum(1); r = np.where(al > 0.3, r * (1 + 0.6 * (1 - al)), 9); up = r < best; best[up] = r[up]; bf[up] = t[up]; bw[up] = w[up]
    return bf, bw, best
def bary_clamp(p, a, b, c):
    ab, ac, ap = b - a, c - a, p - a; d1, d2 = (ab * ap).sum(1), (ac * ap).sum(1); bp = p - b; d3, d4 = (ab * bp).sum(1), (ac * bp).sum(1); cp = p - c; d5, d6 = (ab * cp).sum(1), (ac * cp).sum(1); va, vb, vc = d3 * d6 - d5 * d4, d5 * d2 - d1 * d6, d1 * d4 - d3 * d2; s = np.where(np.abs(va + vb + vc) < 1e-20, 1, va + vb + vc); v, w = vb / s, vc / s; o = np.stack([1 - v - w, v, w], 1)
    def put(m, u): o[m] = u[m]
    e = np.clip((d4 - d3) / np.where((d4 - d3) + (d5 - d6) == 0, 1, (d4 - d3) + (d5 - d6)), 0, 1); put((va <= 0) & (d4 - d3 >= 0) & (d5 - d6 >= 0), np.stack([0 * e, 1 - e, e], 1)); e = np.clip(d2 / np.where(d2 - d6 == 0, 1, d2 - d6), 0, 1); put((vb <= 0) & (d2 >= 0) & (d6 <= 0), np.stack([1 - e, 0 * e, e], 1)); e = np.clip(d1 / np.where(d1 - d3 == 0, 1, d1 - d3), 0, 1); put((vc <= 0) & (d1 >= 0) & (d3 <= 0), np.stack([1 - e, e, 0 * e], 1))
    put((d6 >= 0) & (d5 <= d6), np.tile([0, 0, 1.0], (len(p), 1))); put((d3 >= 0) & (d4 <= d3), np.tile([0, 1.0, 0], (len(p), 1))); put((d1 <= 0) & (d2 <= 0), np.tile([1.0, 0, 0], (len(p), 1))); return o
def loops(edges, V, sg):
    """edges -> the longest closed loop, split at the inner and outer corners of the eye: (upper points, lower points), each from the nose outwards"""
    nb = {}
    for a, b in edges: nb.setdefault(a, []).append(b); nb.setdefault(b, []).append(a)
    best = []; seen = set()
    for s in nb:
        if s in seen or len(nb[s]) != 2: continue
        l = [s]; seen.add(s); p, c = s, nb[s][0]
        while c != s and c not in seen and len(nb[c]) == 2: l.append(c); seen.add(c); n = nb[c][0] if nb[c][0] != p else nb[c][1]; p, c = c, n
        if len(l) > len(best): best = l
    l = np.array(best); x = V[l][:, 0] * sg; i, o = x.argmin(), x.argmax(); r = np.roll(l, -i); o = (o - i) % len(l); a, b = r[:o + 1], np.r_[r[:1], r[o:][::-1]]; return (a, b) if V[a][:, 1].mean() > V[b][:, 1].mean() else (b, a)
def along(X, l, u):
    p = X[l]; s = np.r_[0, np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))]; s /= s[-1]; return s if u is None else np.stack([np.interp(u, s, p[:, k]) for k in range(3)], 1)
if __name__ == '__main__':
    t0 = time.time(); e = np.concatenate([F[:, [0, 1]], F[:, [1, 2]], F[:, [2, 0]]]); A = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(NB, NB)).tocsr(); A = ((A + A.T) > 0).astype(float); deg = np.asarray(A.sum(1)).ravel(); Lp = diags(1 / np.maximum(deg, 1)) @ A - eye(NB)
    fn = np.cross(V[MF[:, 1]] - V[MF[:, 0]], V[MF[:, 2]] - V[MF[:, 0]]); fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-12); vn = vnorm(V, MF); tree = cKDTree(V[MF].mean(1))
    # Meta's eye openings are closed with a flat sheet: that is not skin. The eyeball sits just behind its rim.
    EO = np.array([.0299, 1.6779, .1289]); RO, RN = .0154, .0133; sheet = np.zeros(len(MF), bool); eyes = {}; rims = {}
    for sd, sg in (('l', 1), ('r', -1)):
        c = f['j'][mhr.jid[sd + '_eye']]; p = V[MF] - c; ext = p[:, :, 1].max(1) - p[:, :, 1].min(1); m = (np.linalg.norm(p, axis=2).max(1) < .0225) & (p[:, :, 2].min(1) > 0); up = p[:, :, 1].max(1) - (-0.0035); 
        rimy = ext > .0022; k = m & rimy & (np.abs(fn[:, 1]) < 0.5) & (p[:, :, 1].min(1) > -.0085) & (p[:, :, 1].max(1) < .003)
        sheet |= k; rim = np.unique(MF[k]); r = V[rim]; x = c + [0, -.002, 0]
        for _ in range(50): d = r - x; l = np.linalg.norm(d, axis=1); g = np.linalg.lstsq(np.vstack([-d / l[:, None], np.eye(3) * [[.4], [.15], [.02]]]), np.r_[RN + .0003 - l, (c + [0, -.002, 0] - x) * [.4, .15, .02]], rcond=None)[0]; x = x + g
        # its rim, as a loop: corner to corner, over the top and under the bottom
        bd = {}; 
        for t in MF[k]:
            for a, b in ((t[0], t[1]), (t[1], t[2]), (t[2], t[0])): bd[(min(a, b), max(a, b))] = bd.get((min(a, b), max(a, b)), 0) + 1
        rims[sd] = loops([e_ for e_, n_ in bd.items() if n_ == 1], V, sg); eyes[sd] = x; d = np.linalg.norm(r - x, axis=1); print(sd, 'eye sheet faces', k.sum(), 'rim points', len(rim), 'eyeball at', (x - c).round(4), 'rim gap mm', np.percentile((d - RN) * 1e3, [0, 25, 50, 75, 100]).round(1))
    tree = cKDTree(np.where(sheet[:, None], 9.0, V[MF].mean(1)))
    mk = dict(np.load(B + 'marks.npz')); o3 = np.einsum('ij,ijk->ik', mk['fw'], X0[F[mk['ft']]]); far = (np.linalg.norm(o3 - EO, axis=1) > .023) & (np.linalg.norm(o3 - EO * [-1, 1, 1], axis=1) > .023); mk = {k: v[far] for k, v in mk.items()}; print('face points kept', far.sum()); mp = np.einsum('ij,ijk->ik', mk['mw'], V[MF[mk['mt']]]); M = coo_matrix((mk['fw'].ravel(), (np.repeat(np.arange(len(mp)), 3), F[mk['ft']].ravel())), shape=(len(mp), NB)).tocsr()
    # points the outside can see: from the skin of the back of the mouth, the sockets and the nostrils no straight line leads out
    nv = vnorm(X0, F); X = X0.copy(); hidden = np.zeros(NB, bool)
    import bpy
    from mathutils.bvhtree import BVHTree
    from mathutils import Vector
    bv = BVHTree.FromPolygons([Vector(p) for p in X0], F.tolist()); rng = np.random.default_rng(0); D_ = rng.normal(size=(40, 3)); D_ /= np.linalg.norm(D_, axis=1, keepdims=True); cnt = np.zeros(NB); hv = np.where(X0[:, 1] > 1.5)[0]
    for i in hv:
        free = 0; tot = 0
        for d in D_:
            if d @ nv[i] > 0.15: tot += 1; free += bv.ray_cast(Vector(X0[i] + nv[i] * 4e-4), Vector(d))[0] is None
        cnt[i] = free / max(tot, 1)
    hidden[hv] = cnt[hv] < 0.12
    import show; fu = show.base.vt[show.uq][:, :, 0].mean(1); inner = (fu < 0.62) & (X0[show.q].mean(1)[:, 1] > 1.56) & (np.abs(X0[show.q].mean(1)[:, 0]) < 0.06) & (X0[show.q].mean(1)[:, 2] > 0.05); outq = np.zeros(NB, bool); outq[show.q[~inner].ravel()] = True; hidden |= ~outq; print('inside of mouth and sockets', (~outq).sum())
    print('hidden', hidden.sum(), round(time.time() - t0)); 
    ball = np.zeros(NB, bool); XB = X0.copy(); lid = np.zeros(NB, bool)
    for sd, sg in (('l', 1), ('r', -1)): c0 = EO * [sg, 1, 1]; d = np.linalg.norm(X0 - c0, axis=1); k = (~outq) & (d < .03); ball |= k; XB[k] = eyes[sd] + (X0[k] - c0) * RN / RO; lid |= (d < .0215) & outq
    rid, rto = [], []
    for sd, sg in (('l', 1), ('r', -1)):
        bd = {}; c0 = EO * [sg, 1, 1]
        for t, inn in zip(show.q, inner):
            if np.linalg.norm(X0[t].mean(0) - c0) < .03:
                for a, b in zip(t, np.roll(t, -1)): bd.setdefault((min(a, b), max(a, b)), []).append(inn)
        ours = loops([k_ for k_, v_ in bd.items() if len(v_) == 2 and v_[0] != v_[1]], X0, sg); print(sd, 'our rim', [len(a) for a in ours], 'theirs', [len(a) for a in rims[sd]])
        # that seam lies behind the front of the eyeball; walk outwards, ring by ring, to the edge of the lid that rests on it
        ring = {v for l_ in ours for v in l_}; seenv = set(ring); deep = set(); bl = c0 + [0, 0, .0004]; quads = show.q[~inner]; quads = quads[np.linalg.norm(X0[quads].mean(1) - c0, axis=1) < .03]
        for lv in range(8):
            rd = np.linalg.norm(X0[list(ring)] - bl, axis=1); print('  ring', lv, len(ring), 'from the eye %.1f mm (%.1f..%.1f)' % (rd.mean() * 1e3, rd.min() * 1e3, rd.max() * 1e3))
            if lv == 2: break
            deep |= ring; nx_ = {int(v) for t in quads if ring & set(t.tolist()) for v in t} - seenv; seenv |= nx_; ring = nx_
        ed_ = [(int(a), int(b)) for t in quads for a, b in zip(t, np.roll(t, -1)) if a in ring and b in ring]; ours = loops(sorted({(min(e_), max(e_)) for e_ in ed_}), X0, sg); print(sd, 'lid edge', [len(a) for a in ours]); o_ = np.r_[ours[0], ours[1]]; n_ = np.vstack([along(V, b, along(X0, a, None)) for a, b in zip(ours, rims[sd])])
        AF = np.linalg.lstsq(np.c_[X0[o_], np.ones(len(o_))], n_, rcond=None)[0]; dd_ = np.array(sorted(deep)); isl = np.where((~outq) & (np.linalg.norm(X0 - c0, axis=1) < .03))[0]
        for set_, cap in ((isl, .955), (dd_, .985)): p = np.c_[X0[set_], np.ones(len(set_))] @ AF - eyes[sd]; l_ = np.linalg.norm(p, axis=1); XB[set_] = eyes[sd] + p * np.minimum(1, cap * RN / l_)[:, None]; ball[set_] = True; hidden[set_] = True; lid[set_] = False
        for a, b in zip(ours, rims[sd]): rid += list(a); rto += list(along(V, b, along(X0, a, None)))
    RM = coo_matrix((np.ones(len(rid)), (np.arange(len(rid)), rid)), shape=(len(rid), NB)).tocsr(); rto = np.array(rto)
    print('socket points', ball.sum(), 'lid points', lid.sum()); head = X0[:, 1] > 1.53; hand = np.abs(X0[:, 0]) > 0.40
    for lam, wl, dmax, it in ((30, 3, .05, 5), (8, 2, .03, 5), (2.0, 1, .02, 6), (0.6, .6, .015, 6), (0.2, .4, .012, 6)):
        for k in range(it):
            nx = vnorm(X, F); bf, bw, r = closest(X, V, MF, tree, fn, nx); T = np.einsum('ij,ijk->ik', bw, V[MF[bf]]); ok = (r < dmax) & ~hidden; w = np.where(ok, np.where(lid, 0.0 if lam > 1 else np.where(r < .0022, .25, 0), 1.0), 0); T = np.where(ball[:, None], XB, T); w[ball] = 1.0
            KR = 6.0; H = KR * (RM.T @ RM) + lam * lam * (Lp.T @ Lp) + diags(w + 1e-6) + (M.T @ diags(np.full(len(mp), wl)) @ M); b = w[:, None] * (T - X0) + wl * (M.T @ (mp - M @ X0)) + KR * (RM.T @ (rto - RM @ X0)); U = splu(H.tocsc()).solve(b); X = X0 + U
        d = np.linalg.norm(T - X, axis=1); print('lam', lam, 'moved %.1f mm' % (np.linalg.norm(U, axis=1).mean() * 1e3), 'left %.2f mm (95%% %.2f)' % (np.median(d[ok]) * 1e3, np.percentile(d[ok], 95) * 1e3), 'matched', ok.sum(), 'marks %.1f' % (np.linalg.norm(M @ X - mp, axis=1).mean() * 1e3), round(time.time() - t0), flush=True)
    bf, bw, r = closest(X, V, MF, tree, fn, vnorm(X, F)); T = np.einsum('ij,ijk->ik', bw, V[MF[bf]]); sure = ~hidden & (r < 0.006); print('sure', sure.sum(), 'of', NB, 'unsure outside', (~sure & ~hidden).sum())
    np.savez(B + 'rim.npz', rid=rid, rto=rto, sheet=sheet); np.savez(B + 'reg.npz', X=X, bf=bf, bw=bw, sure=sure, hidden=hidden, T=T, ball=ball, lid=lid, eyeL=eyes['l'], eyeR=eyes['r'], eye0=EO, eyeK=RN / RO)
