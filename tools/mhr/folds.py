"""Step 7. From many hung shirts (and trousers) to a small table the game can use: for each arm, the trunk and each leg, a dozen or so bends that matter,
and what the cloth does at each. The game mixes the few nearest to how he stands.   python3 folds.py tools/cooked/folds.json    (then assets/folds.bin is written from it, tools/cook/pack_bin.js)"""
import numpy as np, sys, json, base64, zlib
sys.path.insert(0, '/home/claude/cricket/tools/mhr')
import joints as Q
from fit import order, J as JJ
from scipy.spatial.transform import Rotation as Ro
bones, M, tags = Q.load(); bi = {b: i for i, b in enumerate(bones)}; un = lambda v: v / np.linalg.norm(v); up = lambda n: un(np.array(JJ[n[1]]) - JJ[n[0]])
rel = lambda M, a, b: np.swapaxes(M[:, bi[a], :, :3], 1, 2) @ M[:, bi[b], :, :3]
def feats(M):
    """how each part of him is bent: the same sums as folds() in src/view/human.js"""
    f = {}
    for s, k in (('Left', 'aL'), ('Right', 'aR')): f[k] = rel(M, 'Spine2', s + 'Arm') @ up((s + 'Arm', s + 'ForeArm'))
    for s, k in (('Left', 'lL'), ('Right', 'lR')): v_ = rel(M, s + 'UpLeg', s + 'Leg') @ up((s + 'Leg', s + 'Foot')); f[k] = np.concatenate([rel(M, 'Hips', s + 'UpLeg') @ up((s + 'UpLeg', s + 'Leg')), .55 * np.arctan2(-v_[:, 2:3], -v_[:, 1:2])], 1)
    f['t'] = np.concatenate([Ro.from_matrix(rel(M, 'Hips', 'Spine2')).as_rotvec(), .4 * f['lL'][:, 2:3], .4 * f['lR'][:, 2:3]], 1); return f
FA = feats(M); I0 = np.tile(np.eye(3, 4), (1, len(bones), 1, 1)); FR = feats(I0)
def centres(X, rest, n, seed=0):
    """spread over where he really goes: k-means on a thinned cloud, standing easy always one of them"""
    rng = np.random.default_rng(seed); C = [rest]; d = np.linalg.norm(X - rest, axis=1); keep = [0]
    P = X[rng.permutation(len(X))]; T = [P[0]]                         # thin: nothing nearer than a tenth to another
    for p in P:
        if np.min(np.linalg.norm(np.array(T) - p, axis=1)) > .10: T.append(p)
    T = np.array(T); C = np.vstack([rest[None], T[rng.choice(len(T), n - 1, False)]])
    for _ in range(60):
        a = np.linalg.norm(T[:, None] - C[None], axis=2).argmin(1)
        for k in range(1, n):
            if (a == k).any(): C[k] = T[a == k].mean(0)
    return C
NEAR = 4
def mix(X, C):
    """weights of the nearest few; the fifth nearest sets how far they reach, so nothing ever jumps"""
    d = np.linalg.norm(X[:, None] - C[None], axis=2); r = np.sort(d, 1)[:, NEAR:NEAR + 1]; w = np.maximum(0, 1 - (d / np.maximum(r, 1e-6)) ** 2) ** 2; return w / np.maximum(w.sum(1, keepdims=True), 1e-9)
SETS = dict(shirt=(('aL', 18), ('aR', 18), ('t', 14)), pants=(('lL', 18), ('lR', 18), ('t', 6)))
def fit(kind, files, lam=.35):
    Z = [np.load(f) for f in files]; O = np.concatenate([z['o'] for z in Z]).astype(float); ids = np.concatenate([z['i'] for z in Z]); bad = np.concatenate([z['bad'] for z in Z]); X0 = Z[0]['X0']; bad = bad if kind == 'shirt' else ~np.isfinite(O).all((1, 2)) | (np.median(np.linalg.norm(np.nan_to_num(O), axis=2), 1) > .10); ok = ~bad; O, ids = O[ok], ids[ok]; print(kind, 'poses', len(ids), 'thrown out', bad.sum())
    # a stray thread now and then ends up nowhere sensible: hold each point to what its neighbours do
    CL = np.load('/home/claude/model/clothes.npz'); T = CL[kind + '_t']; w_, inv_ = np.unique(np.round(X0 * 1e5).astype(np.int64), axis=0, return_inverse=True); inv_ = inv_.ravel(); nw = len(w_); from scipy.sparse import coo_matrix, diags; e = np.concatenate([inv_[T][:, [0, 1]], inv_[T][:, [1, 2]], inv_[T][:, [2, 0]]]); A_ = coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(nw, nw)).tocsr(); A_ = ((A_ + A_.T) > 0).astype(float); A_ = diags(1 / np.asarray(A_.sum(1)).ravel()) @ A_; first = np.zeros(nw, int); first[inv_] = np.arange(len(X0)); n_bad = 0
    for k in range(len(O)):
        o = O[k][first]; o[~np.isfinite(o)] = 0; l = np.linalg.norm(o, axis=1, keepdims=True); o = o * np.minimum(1, .28 / np.maximum(l, 1e-9))
        for it in range(6): m = A_ @ o; m = A_ @ m if it < 3 else m; far_ = np.linalg.norm(o - m, axis=1) > (.05 if it < 3 else .03); n_bad += far_.sum() if it == 0 else 0; o[far_] = m[far_]
        O[k] = (.6 * o + .4 * (A_ @ o))[inv_]                             # and take the tremble out
    print('  stray points', n_bad, 'of', nw * len(O))
    F_ = {k: v[ids] for k, v in FA.items()}; Cs = {k: centres(FA[k], FR[k][0], n) for k, n in SETS[kind]}; A = np.concatenate([mix(F_[k], Cs[k]) for k, _ in SETS[kind]], 1); A0 = np.concatenate([mix(FR[k], Cs[k]) for k, _ in SETS[kind]], 1); own = np.concatenate([[k] * n for k, n in SETS[kind]])
    x = X0[:, 0]; far = {'aL': np.clip((.10 - x) / .16, 0, 1), 'aR': np.clip((.10 + x) / .16, 0, 1), 'lL': np.clip((.03 - x) / .08, 0, 1), 'lR': np.clip((.03 + x) / .08, 0, 1), 't': np.zeros(len(x))}
    def solve(A, O):
        E = np.zeros((A.shape[1], len(X0), 3)); lev = np.stack([np.round(far[k] * 6).astype(int) for k, _ in SETS[kind]], 1); u, inv = np.unique(lev, axis=0, return_inverse=True)
        for g, l in enumerate(u):
            v = np.where(inv.ravel() == g)[0]; pen = np.concatenate([np.full(n, lam * (1 + (q / 6) ** 2 * 60)) for (k, n), q in zip(SETS[kind], l)]); B = np.vstack([A, A0 * 6]); H = B.T @ B + np.diag(pen); E[:, v] = np.linalg.solve(H, A.T @ O[:, v].reshape(len(O), -1)).reshape(A.shape[1], len(v), 3)
        return E
    rng = np.random.default_rng(1); f = rng.permutation(len(O)) % 5; err = np.zeros(len(O)); 
    for k in range(5): E = solve(A[f != k], O[f != k]); err[f == k] = np.sqrt(((np.einsum('nk,kvi->nvi', A[f == k], E) - O[f == k]) ** 2).sum(2).mean(1))
    e0 = np.sqrt((O ** 2).sum(2).mean(1)); print('  bones alone are %.0f mm out; with the table, on poses it never saw, %.0f mm; worst tenth %.0f -> %.0f' % (np.median(e0) * 1e3, np.median(err) * 1e3, np.percentile(e0, 90) * 1e3, np.percentile(err, 90) * 1e3))
    E = solve(A, O)
    for r in range(len(E)):                                                # where the cloth goes a long way (an armpit, with the arm up) the mixing leaves it crumpled: draw it smooth there
        e = E[r][first]
        for _ in range(8): m = np.linalg.norm(e, axis=1); m = A_ @ (A_ @ m); s_ = np.clip((m - .035) / .07, 0, 1)[:, None]; e = e * (1 - .7 * s_) + (A_ @ e) * .7 * s_
        E[r] = e[inv_]
    print('  on its own poses %.0f mm; standing easy %.1f mm' % (np.median(np.sqrt(((np.einsum('nk,kvi->nvi', A, E) - O) ** 2).sum(2).mean(1))) * 1e3, np.linalg.norm(np.einsum('nk,kvi->nvi', A0, E), axis=2).max() * 1e3)); import glbread as GB; _, at, prim = GB.load('/home/claude/cricket/assets/player.glb'); st = int(prim[kind].min()); assert np.abs(at['POSITION'][st:st + len(X0)] - X0).max() < .02; return Cs, E, X0, st
if __name__ == '__main__':
    import os; out = {}
    for kind, f in (('shirt', ['/home/claude/model/ds0.npz', '/home/claude/model/ds1.npz']), ('pants', ['/home/claude/model/dp0.npz', '/home/claude/model/dp1.npz'])):
        if not all(os.path.exists(q) for q in f): continue
        Cs, E, X0, st = fit(kind, f);
        num = None
        if kind == 'shirt':                                                 # the collar and the number go with the cloth they are sewn to
            from scipy.spatial import cKDTree
            import glbread as GB; CL = np.load('/home/claude/model/clothes.npz'); _, at, prim = GB.load('/home/claude/cricket/assets/player.glb'); n0 = prim['number'].min(); PN = at['POSITION'][n0:prim['number'].max() + 1]; more = [E]
            for V, k in ((CL['collar_v'], 6), (PN, 4)): d, i = cKDTree(X0).query(V, k=k); w = 1 / (d + .002) ** 2; w /= w.sum(1, keepdims=True); more.append(np.einsum('vk,rvki->rvi', w, E[:, i]))
            num = [int(n0), len(X0) + len(CL['collar_v'])]; E = np.concatenate(more, 1)
        unit = .0005; q = np.round(E / unit).astype('<i2'); out[kind] = dict(start=st, n=E.shape[1], rows=len(E), num=num, unit=unit, sets=[dict(key=k, c=np.round(Cs[k], 3).tolist()) for k, _ in SETS[kind]], mm=base64.b64encode(q.tobytes()).decode()); print('  table', E.shape, len(zlib.compress(q.tobytes(), 9)) // 1024, 'KB')
    json.dump(out, open(sys.argv[1], 'w'))
    import subprocess; subprocess.run(['node', '/home/claude/cricket/tools/cook/pack_bin.js', 'folds'], check=True)
