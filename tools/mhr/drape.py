"""Step 6. How the clothes sit as he moves. The shirt and the trousers are put on the bent body, in the game's own recorded poses, and left to hang; what they do beyond
following the bones is written down for every point of the game's light clothes.   python3 drape.py shirt|pants out.npz first step count"""
import numpy as np, sys, time, os
sys.path.insert(0, '/home/claude/cricket/tools/cook'); sys.path.insert(0, '/home/claude/cricket/tools/mhr')
from scipy.spatial.transform import Rotation as Ro
import garment as GA, joints as Q, person as PS, glbread as GB
from fit import order, J as JJ, vnorm as vnp
PA = {}; import body as BD, mh
base = mh.Base(BD.DATA); MAN = BD.make(arms=26, base=base); PAR = MAN['parent']; P = MAN['P'][:13380]; FQ = base.faces[base.face_group == 'body']
bones, M, tags = Q.load(); bi = {b: i for i, b in enumerate(bones)}; nb = len(order)
JA = np.array([JJ[b] for b in order]); assert bones[:nb] == list(order), 'bone order'
TW = [(1, 'LeftArm', 'LeftForeArm', 0, nb), (1, 'LeftArm', 'LeftForeArm', .5, nb + 1), (2, 'LeftForeArm', 'LeftHand', 0, nb + 2), (2, 'LeftForeArm', 'LeftHand', .5, nb + 3), (2, 'LeftForeArm', 'LeftHand', 1, nb + 4), (1, 'RightArm', 'RightForeArm', 0, nb + 5), (1, 'RightArm', 'RightForeArm', .5, nb + 6), (2, 'RightForeArm', 'RightHand', 0, nb + 7), (2, 'RightForeArm', 'RightHand', .5, nb + 8), (2, 'RightForeArm', 'RightHand', 1, nb + 9)]
def twist(X, W):
    """share the arm bones' hold out along the arm, as the game does (addTwists in src/view/human.js)"""
    O = np.zeros((len(W), nb + 10)); O[:, :nb] = W
    for sd, o in (('Left', 0), ('Right', 5)):
        for a, b, hs, kind in (('Arm', 'ForeArm', (nb + o, nb + o + 1, bi[sd + 'Arm']), 0), ('ForeArm', 'Hand', (nb + o + 2, nb + o + 3, nb + o + 4), 1)):
            A, E = JJ[sd + a], JJ[sd + b]; d = E - A; t = np.clip((X - A) @ d / (d @ d), 0, 1); w = W[:, bi[sd + a]].copy(); O[:, bi[sd + a]] = 0; lo = t < .5; O[:, hs[0]] += np.where(lo, w * (1 - 2 * t), 0); O[:, hs[1]] += np.where(lo, w * 2 * t, w * (2 - 2 * t)); O[:, hs[2]] += np.where(lo, 0, w * (2 * t - 1))
    return O
def local(m):
    """a pose as turns of each bone in its parent, hips facing front"""
    R = m[:, :, :3]; L = []
    for i, b in enumerate(order): p = PAR[b]; L.append(R[i] if not p else R[bi[p]].T @ R[i])
    f = L[0] @ np.array([0, 0, 1.0]); yaw = np.arctan2(f[0], f[2]) if abs(f[1]) < .8 else 0; L[0] = Ro.from_rotvec([0, -yaw, 0]).as_matrix() @ L[0]; T = [R[bi[a]].T @ R[k] for _, a, _, _, k in TW]; return Ro.from_matrix(np.array(L + T)).as_rotvec()
def stand(rv, t):
    """part of the way into it"""
    L = Ro.from_rotvec(rv * t).as_matrix(); R = np.zeros((nb + 10, 3, 3)); T = np.zeros((nb + 10, 3)); G = {}
    for i, b in enumerate(order):
        p = PAR[b]
        if not p: R[i] = L[i]; G[b] = JA[i]
        else: q = bi[p]; R[i] = R[q] @ L[i]; G[b] = G[p] + R[q] @ (JA[i] - JA[q])
        T[i] = G[b] - R[i] @ JA[i]
    for n, (_, a, _, _, k) in enumerate(TW): R[k] = R[bi[a]] @ L[nb + n]; T[k] = G[a] - R[k] @ JA[bi[a]]
    return np.concatenate([R, T[..., None]], -1)
def skin(X, W, m): K = np.einsum('ij,jkl->ikl', W, m); return np.einsum('ikl,il->ik', K[:, :, :3], X) + K[:, :, 3], K
W0 = MAN['W'][:13380]; WB = twist(P, W0); arm = sum(W0[:, i] for i, n in enumerate(order) if 'Arm' in n or 'Hand' in n)
def choose(kind, n, seed=0):
    """poses far apart from one another, among those that really happen"""
    up = M[:, 0, 1, 1]; ok = np.where(up > .5)[0]; R = lambda a, b: np.swapaxes(M[:, bi[a], :, :3], 1, 2) @ M[:, bi[b], :, :3]
    if kind == 'shirt': X = np.concatenate([(R('Spine2', s + 'Arm') @ (np.array(JJ[s + 'ForeArm']) - JJ[s + 'Arm']) / .28) for s in ('Left', 'Right')] + [Ro.from_matrix(R('Hips', 'Spine2')).as_rotvec() * .9, .35 * (R('Hips', 'LeftUpLeg')[:, 1:, 1]), .35 * R('Hips', 'RightUpLeg')[:, 1:, 1]], 1)
    else: X = np.concatenate([R('Hips', s + 'UpLeg')[:, :, 1] for s in ('Left', 'Right')] + [.6 * R(s + 'UpLeg', s + 'Leg')[:, 1:, 1] for s in ('Left', 'Right')] + [.4 * Ro.from_matrix(R('Hips', 'Spine')).as_rotvec()], 1)
    X = X[ok]; pick = [int(np.argmin(np.linalg.norm(X - np.median(X, 0), axis=1)))]; d = np.linalg.norm(X - X[pick[0]], axis=1); rng = np.random.default_rng(seed)
    while len(pick) < n:                                                   # half the furthest, half as they fall
        k = int(np.argmax(d)) if len(pick) % 3 else int(rng.integers(len(X)))
        pick.append(k); d = np.minimum(d, np.linalg.norm(X - X[k], axis=1))
    return ok[pick]
if __name__ == '__main__':
    kind, out, first, step, count = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), int(sys.argv[5]); t0 = time.time()
    wear = PS.Wear(); fl = Q.Flesh(wear); CL = np.load('/home/claude/model/clothes.npz'); _, at, prim = GB.load('/home/claude/cricket/assets/player.glb'); s0 = prim[kind].min(); n0 = len(CL[kind + '_v']); X0 = CL[kind + '_v'].astype(float); assert np.abs(X0 - at['POSITION'][s0:s0 + n0]).max() < .02
    WL = np.zeros((n0, nb)); np.add.at(WL, (np.repeat(np.arange(n0), 4), at['JOINTS_0'][s0:s0 + n0].ravel().astype(int)), at['WEIGHTS_0'][s0:s0 + n0].ravel() / 255.0); WL = twist(X0, WL)
    import shirt as SH, trousers as TR; d = .0125 if kind == 'shirt' else .0135
    S, C, _, pn = (SH if kind == 'shirt' else TR).hang(d)[:4]; REST = C.x.copy().astype(float); F2 = FQ
    if kind == 'pants': F2 = FQ[(arm[FQ] < .3).all(1)]
    sys.path.insert(0, '/home/claude/cricket/tools/cook'); import tailor as TA
    flat, pid = CL[kind + '_flat'], CL[kind + '_pid']; tri = np.zeros(n0, int); bw = np.zeros((n0, 3))
    for p in range(len(pn)): tt = np.where(S['pid'][S['T'][:, 0]] == p)[0]; on = np.where(pid == p)[0]; w, k = TA.locate(S['flat'], S['T'][tt], flat[on]); bw[on] = w; tri[on] = tt[k]
    at_light = lambda x: (x[S['Tw'][tri]] * bw[..., None]).sum(1); RL = at_light(REST)
    # the hold of the light cloth, for carrying the fine cloth along
    # each point of the fine cloth goes with the patch of him it lies on (its turn and its shift), so cloth is never dragged through him
    from scipy.spatial import cKDTree
    see0 = np.where((arm < .3) if kind == 'pants' else np.ones(len(P), bool))[0]; dd, ii = cKDTree(P[see0]).query(REST, k=14); ii = see0[ii]; gw = 1 / (dd + .012) ** 2; gw /= gw.sum(1, keepdims=True); c0 = np.einsum('ij,ijk->ik', gw, P[ii]); q0 = P[ii] - c0[:, None]
    def carry(B): c1 = np.einsum('ij,ijk->ik', gw, B[ii]); H = np.einsum('ij,ijk,ijl->ikl', gw, B[ii] - c1[:, None], q0); U, s_, Vt = np.linalg.svd(H); dt = np.sign(np.linalg.det(U @ Vt)); U[:, :, 2] *= dt[:, None]; return np.einsum('ikl,il->ik', U @ Vt, REST - c0) + c1
    yy = P[:, 1]; tor = 1 - arm; nn = vnp(P, GA.tris(FQ)); PQ = P + nn * (.014 * np.clip((1.08 - yy) / .05, 0, 1) * np.clip(tor, 0, 1))[:, None] if kind == 'shirt' else P
    gone = [i for i, n in enumerate(order) if 'Foot' in n or 'Toe' in n]
    if kind == 'pants': PQ = P + nn * (.013 * np.clip(W0[:, gone].sum(1), 0, 1))[:, None]
    ids = choose(kind, count)[first::step]; res, done = [], []; print(kind, 'cloth', S['n'], 'points; ready', round(time.time() - t0), 's', flush=True); goal0, gk0 = C.goal, C.gk
    for c, i in enumerate(ids):
        rv = local(M[i]); m = stand(rv, 1.0); Xp, _ = Q.fit_pose(bones, M[i:i + 1]); D = np.zeros((13380, 3)); D[fl.idx] = fl(Xp)[0]; D = wear.fill(D); steps = 6; pts = [skin(PQ + D * t, WB, stand(rv, t))[0] for t in np.linspace(0, 1, steps + 1)]
        see = np.unique(F2); bx = np.concatenate([p[see][(np.abs(P[see, 0]) < .42) & (P[see, 1] > (.62 if kind == 'shirt' else -1)) & (P[see, 1] < (1.62 if kind == 'shirt' else 1.2))] for p in pts]); G_ = GA.Body(bx.min(0) - .05, bx.max(0) + .05, .011); C.x[:] = REST; C.v[:] = 0; a = G_.grid(pts[0], F2, .042); prev = carry(pts[0])
        for t in range(1, steps + 1):
            ms = stand(rv, t / steps); now = carry(pts[t]); C.x += (now - prev).astype(np.float32); prev = now; b = G_.grid(pts[t], F2, .042)
            if kind == 'pants': h = ms[0]; C.goal = np.ascontiguousarray(((REST) @ h[:, :3].T + h[:, 3]).astype(np.float32)); C.gk = gk0
            C.run(G_, b, b, .06, dt=1 / 500, damp=.97, selfr=0, mu=.6); a = b
        C.run(G_, a, a, .42, dt=1 / 500, damp=.985, selfr=.007, mu=.7); C.run(G_, a, a, .15, dt=1 / 500, damp=.94, mu=.7)
        x = at_light(C.x.astype(float)); _, K = skin(X0, WL, m); o = np.linalg.solve(K[:, :, :3], (x - K[:, :, 3])[..., None])[..., 0] - RL; l = np.linalg.norm(C.x[C.e[:, 0]] - C.x[C.e[:, 1]], axis=1) / C.l0; bad = (not np.isfinite(o).all()) or np.percentile(l, 99) > 1.75; res.append(o.astype(np.float32)); done.append((i, bad))
        if c < 3 or c % 10 == 0: print(c, tags[i], 'moved %.0f mm, most %.0f; stretch 99%% %.2f' % (np.median(np.linalg.norm(o, axis=1)) * 1e3, np.linalg.norm(o, axis=1).max() * 1e3, np.percentile(l, 99)), round(time.time() - t0), 's', flush=True)
        np.savez(out, o=np.array(res), i=np.array([q[0] for q in done]), bad=np.array([q[1] for q in done]), X0=X0, W=WL, start=s0)
