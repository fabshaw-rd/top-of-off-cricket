"""The creases that come and go. The clothes, cut much finer than for drape.py, are hung on him in a few of the moments a batsman is most often in; what they do there
that the game's light clothes cannot show is kept.   python3 creases.py shirt|pants out.npz [size of the weave, m] [moments]      then creases_bake.py"""
import sys, time; import numpy as np
import drape as D_; from drape import *
def moments(kind, n):
    bat = np.array([str(t).startswith('bat') for t in tags]) & (M[:, 0, 1, 1] > .5); R = lambda a, b: np.swapaxes(M[:, bi[a], :, :3], 1, 2) @ M[:, bi[b], :, :3]
    if kind == 'shirt': X = np.concatenate([(R('Spine2', s + 'Arm') @ (np.array(JJ[s + 'ForeArm']) - JJ[s + 'Arm']) / .28) for s in ('Left', 'Right')] + [Ro.from_matrix(R('Hips', 'Spine2')).as_rotvec() * 1.2], 1)
    else: X = np.concatenate([R('Hips', s + 'UpLeg')[:, :, 1] for s in ('Left', 'Right')] + [.8 * R(s + 'UpLeg', s + 'Leg')[:, 1:, 1] for s in ('Left', 'Right')], 1)
    ids = np.where(bat)[0]; X = X[ids]; rng = np.random.default_rng(2); C = X[rng.choice(len(X), n, False)]
    for _ in range(80): a = np.linalg.norm(X[:, None] - C[None], axis=2).argmin(1); C = np.array([X[a == k].mean(0) if (a == k).any() else C[k] for k in range(n)])
    o = np.argsort(-np.bincount(a, minlength=n)); return ids[[int(np.linalg.norm(X - C[k], axis=1).argmin()) for k in o]], np.bincount(a, minlength=n)[o] / len(X)
if __name__ == '__main__':
    kind, out = sys.argv[1:3]; d = float(sys.argv[3]) if len(sys.argv) > 3 else .0075; n = int(sys.argv[4]) if len(sys.argv) > 4 else 4; t0 = time.time()
    wear = PS.Wear(); fl = Q.Flesh(wear); CL = np.load('/home/claude/model/clothes.npz'); X0 = CL[kind + '_v'].astype(float); n0 = len(X0)
    import shirt as SH, trousers as TR, tailor as TA
    S, C, _, pn = (SH if kind == 'shirt' else TR).hang(d)[:4]; REST = C.x.copy().astype(float); F2 = FQ if kind == 'shirt' else FQ[(arm[FQ] < .3).all(1)]; C.bk = C.bk * .12; MORE = float(sys.argv[5]) if len(sys.argv) > 5 else 1.05; C.l0 = (C.l0 * MORE).astype(np.float32); C.bl = (C.bl * MORE).astype(np.float32)        # a real shirt is cut fuller than the pattern: what is over goes into creases
    flat, pid = CL[kind + '_flat'], CL[kind + '_pid']; tri = np.zeros(n0, int); bw = np.zeros((n0, 3))
    for p in range(len(pn)): tt = np.where(S['pid'][S['T'][:, 0]] == p)[0]; on = np.where(pid == p)[0]; w, k = TA.locate(S['flat'], S['T'][tt], flat[on]); bw[on] = w; tri[on] = tt[k]
    at_light = lambda x: (x[S['Tw'][tri]] * bw[..., None]).sum(1)
    from scipy.spatial import cKDTree
    see0 = np.where((arm < .3) if kind == 'pants' else np.ones(len(P), bool))[0]; dd, ii = cKDTree(P[see0]).query(REST, k=14); ii = see0[ii]; gw = 1 / (dd + .012) ** 2; gw /= gw.sum(1, keepdims=True); c0 = np.einsum('ij,ijk->ik', gw, P[ii]); q0 = P[ii] - c0[:, None]
    def carry(B): c1 = np.einsum('ij,ijk->ik', gw, B[ii]); H = np.einsum('ij,ijk,ijl->ikl', gw, B[ii] - c1[:, None], q0); U, s_, Vt = np.linalg.svd(H); dt = np.sign(np.linalg.det(U @ Vt)); U[:, :, 2] *= dt[:, None]; return np.einsum('ikl,il->ik', U @ Vt, REST - c0) + c1
    yy = P[:, 1]; tor = 1 - arm; nn = vnp(P, GA.tris(FQ)); PQ = P + nn * (.014 * np.clip((1.08 - yy) / .05, 0, 1) * np.clip(tor, 0, 1))[:, None] if kind == 'shirt' else P
    if kind == 'pants': gone = [i for i, nme in enumerate(order) if 'Foot' in nme or 'Toe' in nme]; PQ = P + nn * (.013 * np.clip(W0[:, gone].sum(1), 0, 1))[:, None]
    ids, share = moments(kind, n); print(kind, S['n'], 'points', round(time.time() - t0), 's; moments', ids, share.round(2), flush=True); goal, gk0 = C.goal, C.gk; HX, LX, BX = [REST], [at_light(REST)], [PQ]
    for i in ids:
        rv = local(M[i]); Xp, _ = Q.fit_pose(bones, M[i:i + 1]); Dd = np.zeros((13380, 3)); Dd[fl.idx] = fl(Xp)[0]; Dd = wear.fill(Dd); steps = 8; pts = [skin(PQ + Dd * t, WB, stand(rv, t))[0] for t in np.linspace(0, 1, steps + 1)]
        see = np.unique(F2); bx = np.concatenate([p[see][(np.abs(P[see, 0]) < .42) & (P[see, 1] > (.62 if kind == 'shirt' else -1)) & (P[see, 1] < (1.62 if kind == 'shirt' else 1.2))] for p in pts]); G_ = GA.Body(bx.min(0) - .05, bx.max(0) + .05, .009); C.x[:] = REST; C.v[:] = 0; a = G_.grid(pts[0], F2, .042); prev = carry(pts[0])
        for t in range(1, steps + 1):
            ms = stand(rv, t / steps); now = carry(pts[t]); C.x += (now - prev).astype(np.float32); prev = now; b = G_.grid(pts[t], F2, .042)
            if kind == 'pants': h = ms[0]; C.goal = np.ascontiguousarray((REST @ h[:, :3].T + h[:, 3]).astype(np.float32)); C.gk = gk0
            C.run(G_, b, b, .08, dt=1 / 800, damp=.975, selfr=0, mu=.5); a = b
        C.run(G_, a, a, .8, dt=1 / 800, damp=.99, selfr=d * .75, mu=.5); C.run(G_, a, a, .25, dt=1 / 800, damp=.94, mu=.6)
        HX.append(C.x.astype(float).copy()); LX.append(at_light(HX[-1])); BX.append(pts[-1]); l = np.linalg.norm(C.x[C.e[:, 0]] - C.x[C.e[:, 1]], axis=1) / C.l0; print(tags[i], 'stretch', np.percentile(l, [1, 50, 99]).round(2), round(time.time() - t0), 's', flush=True)
        np.savez(out, hx=np.array(HX), lx=np.array(LX), bx=np.array(BX), ids=ids, T=S['T'], Tw=S['Tw'], flat=S['flat'], pid=S['pid'], inv=S['inv'], F=F2)
