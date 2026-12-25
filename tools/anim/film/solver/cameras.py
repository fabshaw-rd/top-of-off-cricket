"""Two or more films of one ball -> where the cameras stood, how the films line up in time, and 25 points of the man and two of his bat in 3D sixty times a second.

    FILM_BALL=cover_drive_1 FILM_WORK=work python3 cameras.py [start.npz]     -> work/ba.npz.  start: an earlier answer to go on from

Everything at once (cameras, clocks, lens lengths, stumps, the lengths of his bones, every point at every tick) by least squares, with sightings that will not
agree counting for less and less."""
import json, sys, numpy as np, scipy.sparse as sp, scipy.sparse.linalg as sl
from functools import partial
import jax, jax.numpy as jnp
jax.config.update('jax_enable_x64', True)
KP = [0, 7, 8] + list(range(11, 33)); NB = len(KP); TOE, TOP = NB, NB + 1; NK = NB + 2; ki = {k: i for i, k in enumerate(KP)}
import marks; from marks import VIEWS, ST, NT, WORK, PX, believed, tick; NV = len(VIEWS)
W, H = 1280, 720
D = {v: json.load(open(WORK + '/%s.json' % v)) for v in VIEWS}
obs = []                                                      # view, frame, point, u, v, weight
for iv, v in enumerate(VIEWS):
    for n, f in zip(D[v]['names'], D[v]['frames']):
        if not f: continue
        for i, k in enumerate(KP): obs.append((iv, n, i, f['i'][k][0], f['i'][k][1], f['w'][k][3] * .16))                      # (its misses last for many pictures: they count for less than they seem to)
obs = [o for o in obs if believed(VIEWS[o[0]], tick(VIEWS[o[0]], o[1]), KP[o[2]])]
for iv, v in enumerate(VIEWS): obs += marks.sightings(v, iv, TOE, TOP) + [(iv, n, KP.index(k), *p[:2], 1.5 * (p[2:] or (1,))[0]) for k, d in marks.POINT[v].items() if k not in (17, 18) for n, p in d.items()]
obs = np.array(obs, float); print(len(obs), 'sightings')
GIVEN = marks.CAMS is not None; STILL = [] if GIVEN else marks.B.get('still', []); NS = 9 + len(STILL)                      # what stands still: nine points of the stumps, and whatever else
stobs = np.array([(VIEWS.index(v), j, *p, 1.0) for v in ST if not GIVEN for j, p in enumerate(ST[v]) if p] + [(VIEWS.index(v), 9 + j, *p[v], p.get('w', 1.0)) for j, p in enumerate(STILL) for v in VIEWS if v in p], float).reshape(-1, 5)
SAVE = WORK + '/ba.npz'
# what is known of the shape of what stands there (balls/*.json, square: [a, b, c, d] of the still points: a - b is square to c - d; flat: they lie in one plane; even: a, b, c in a row, b half way): it is this that gives the lenses
SQ, FLAT, EVEN = ([], [], []) if GIVEN else (marks.B.get('square', []), marks.B.get('flat', []), marks.B.get('even', []))
def shape(X):
    un = lambda v: v / jnp.linalg.norm(v); r = [jnp.dot(un(X[a] - X[b]), un(X[c] - X[d])) / .015 for a, b, c, d in SQ] + [jnp.dot(un(jnp.cross(X[FLAT[1]] - X[FLAT[0]], X[FLAT[2]] - X[FLAT[0]])), X[k] - X[FLAT[0]]) / .006 for k in FLAT[3:]]
    for a, b, c in EVEN: r += [(X[a] - 2 * X[b] + X[c])[q] / .008 for q in range(3)]
    return jnp.array(r) if r else jnp.zeros(1)
J_shape = jax.jit(jax.jacfwd(shape)); shape = jax.jit(shape)
def rodr(r):
    th = jnp.sqrt(jnp.sum(r * r) + 1e-16); k = r / th; K = jnp.array([[0, -k[2], k[1]], [k[2], 0, -k[0]], [-k[1], k[0], 0]]); return jnp.eye(3) + jnp.sin(th) * K + (1 - jnp.cos(th)) * K @ K
def proj(cam, X): Y = rodr(cam[:3]) @ X + cam[3:6]; f = 1000 * jnp.exp(cam[6]); return jnp.array([W / 2 + f * Y[0] / Y[2], H / 2 + f * Y[1] / Y[2]])
# one sighting: camera (7), its clock (1), the point at the four ticks round it (12)
def r_obs(cam, dt, X4, a, uv):
    t = a + dt; b = jnp.array([-0.5 * t**3 + t * t - 0.5 * t, 1.5 * t**3 - 2.5 * t * t + 1, -1.5 * t**3 + 2 * t * t + 0.5 * t, 0.5 * t**3 - 0.5 * t * t]); return proj(cam, b @ X4) - uv
J_obs = jax.jit(jax.vmap(jax.jacfwd(r_obs, argnums=(0, 1, 2)))); R_obs = jax.jit(jax.vmap(r_obs)); r_st = lambda cam, X, uv: proj(cam, X) - uv; J_st = jax.jit(jax.vmap(jax.jacfwd(r_st, argnums=(0, 1)))); R_st = jax.jit(jax.vmap(r_st))
BONES = [(11, 13), (12, 14), (13, 15), (14, 16), (23, 25), (24, 26), (25, 27), (26, 28), (23, 24), (11, 12), (27, 29), (28, 30), (29, 31), (30, 32), (27, 31), (28, 32), (7, 8), (0, 7), (0, 8), (15, 17), (16, 18), (15, 19), (16, 20)]
PAIR = [0, 0, 1, 1, 2, 2, 3, 3, 4, 5, 6, 6, 7, 7, 8, 8, 9, 10, 10, 11, 11, 12, 12]; NL = 14; Bi = np.array([(ki[a], ki[b]) for a, b in BONES] + [(TOE, TOP)]); PAIR.append(13)


def first_guess():
    """How the cameras stand to the first one (pair.py), and where he is then: every point where the first film has it, as deep as the two of them say his middle is."""
    import pair
    from scipy.ndimage import median_filter
    A = VIEWS[0]; cams = np.zeros((NV, 7)); clocks = np.zeros(NV); fa, deep, bat = [], [], {}
    for iv, v in enumerate(VIEWS[1:], 1):
        r, t, f0, f1, c, P = pair.two(A, v); X = pair.middle(r, t, f0, f1, c, P); bone = lambda a, b: np.median(np.linalg.norm(X[a][1] - np.stack([np.interp(X[a][0], X[b][0], X[b][1][:, k]) for k in range(3)], -1), axis=1)); leg = [bone(a, b) for a, b in ((23, 25), (25, 27), (24, 26), (26, 28)) if a in X and b in X]
        sc = .43 / np.median(leg); cams[iv] = [*r, *(t * sc), np.log(f1 / 1000)]; clocks[iv] = c; fa.append(f0); bat.update({k: (X[k][0] + c, X[k][1] * sc) for k in ('toe', 'top') if k in X and k not in bat}); hips = [X[k] for k in (23, 24) if k in X]; deep.append((np.concatenate([h[0] for h in hips]), np.concatenate([h[1][:, 2] for h in hips]) * sc)); print('   %.1f m from him, %.1f m apart' % (np.median(deep[-1][1]), sc))
    f0 = np.exp(np.mean(np.log(fa))); cams[0, 6] = np.log(f0 / 1000); tt = np.arange(NT); t, z = np.concatenate([d[0] for d in deep]), np.concatenate([d[1] for d in deep]); o = np.argsort(t); t, z = t[o], median_filter(z[o], 9, mode='nearest'); far = np.interp(tt, t, z)
    w = [(tick(A, n), np.array(f['w'])[KP, :3], np.array(f['i'])[KP]) for n, f in zip(D[A]['names'], D[A]['frames']) if f]; ts = np.array([x[0] for x in w]); X = np.zeros((NT, NK, 3))
    for k in range(NB): uv = np.stack([np.interp(tt, ts, median_filter(np.array([x[2][k][c] for x in w]), 5)) for c in (0, 1)], -1); dz = far + np.interp(tt, ts, median_filter(np.array([x[1][k][2] for x in w]), 5)); X[:, k] = np.stack([(uv[:, 0] - W / 2) / f0 * dz, (uv[:, 1] - H / 2) / f0 * dz, dz], -1)
    X[:, TOP] = X[:, ki[16]]; X[:, TOE] = X[:, ki[16]] + [0, -0.3, 0]
    if len(bat) == 2: X[:, TOE], X[:, TOP] = (np.stack([np.interp(tt, bat[k][0], bat[k][1][:, c]) for c in range(3)], -1) for k in ('toe', 'top'))
    return cams, X, clocks


def rough(cams):
    """For a ball that says where to begin looking for the cameras (start): the man as the first film alone has him, as far away as he must be to look that big."""
    v = VIEWS[0]; f0 = 1000 * np.exp(cams[0, 6]); F = [(tick(v, n), np.array(f['w'])[KP, :3], np.array(f['i'])[KP]) for n, f in zip(D[v]['names'], D[v]['frames']) if f]; ts = np.array([x[0] for x in F]); w, im = (np.array([x[i] for x in F]) for i in (1, 2))
    body = [ki[k] for k in (11, 12, 23, 24, 25, 26, 27, 28)]; m3, m2 = w[:, body, :2], im[:, body]; a3, a2 = m3.mean(1), m2.mean(1); s = np.median(np.sum((m3 - a3[:, None]) * (m2 - a2[:, None]), (1, 2)) / np.sum((m3 - a3[:, None]) ** 2, (1, 2)))
    P = w + np.c_[(a2 - [W / 2, H / 2]) / s - a3, np.full(len(F), f0 / s)][:, None]; tt = np.arange(NT); X = np.zeros((NT, NK, 3))
    for k in range(NB): X[:, k] = np.stack([np.interp(tt, ts, P[:, k, c]) for c in range(3)], -1)
    X[:, TOP] = X[:, ki[16]]; X[:, TOE] = X[:, ki[16]] + [0, -0.3, 0]; return X


def given():
    """The same, with the cameras known already (still.py): only the clocks are left, and where he is."""
    import pair
    from scipy.ndimage import median_filter
    A = VIEWS[0]; cams = np.array(marks.CAMS, float); clocks = np.zeros(NV); R0, t0, f0 = np.asarray(rodr(cams[0, :3])), cams[0, 3:6], 1000 * np.exp(cams[0, 6]); deep, bat = [], {}
    for iv, v in enumerate(VIEWS[1:], 1):
        R1, t1, f1 = np.asarray(rodr(cams[iv, :3])), cams[iv, 3:6], 1000 * np.exp(cams[iv, 6]); R = R1 @ R0.T; t = t1 - R @ t0; from scipy.spatial.transform import Rotation as Rot
        c, X = pair.clock(A, v, R, t, f0, f1); clocks[iv] = c; hips = [X[k] for k in (23, 24) if k in X]; deep.append((np.concatenate([h[0] for h in hips]), np.concatenate([h[1][:, 2] for h in hips]))); bat.update({k: (X[k][0] + c, X[k][1]) for k in ('toe', 'top') if k in X and k not in bat})
    tt = np.arange(NT); t, z = np.concatenate([d[0] for d in deep]), np.concatenate([d[1] for d in deep]); o = np.argsort(t); t, z = t[o], median_filter(z[o], 9, mode='nearest'); far = np.interp(tt, t, z); print('   he is %.1f m from %s' % (np.median(far), A)); back = lambda P: (P - t0) @ R0
    w = [(tick(A, n), np.array(f['w'])[KP, :3], np.array(f['i'])[KP]) for n, f in zip(D[A]['names'], D[A]['frames']) if f]; ts = np.array([x[0] for x in w]); X = np.zeros((NT, NK, 3))
    for k in range(NB): uv = np.stack([np.interp(tt, ts, median_filter(np.array([x[2][k][c] for x in w]), 5)) for c in (0, 1)], -1); dz = far + np.interp(tt, ts, median_filter(np.array([x[1][k][2] for x in w]), 5)); X[:, k] = np.stack([(uv[:, 0] - W / 2) / f0 * dz, (uv[:, 1] - H / 2) / f0 * dz, dz], -1)
    X[:, TOP] = X[:, ki[16]]; X[:, TOE] = X[:, ki[16]] + [0, 0.3, 0]
    if len(bat) == 2: X[:, TOE], X[:, TOP] = (np.stack([np.interp(tt, bat[k][0], bat[k][1][:, c]) for c in range(3)], -1) for k in ('toe', 'top'))
    return cams, back(X), clocks


def solve(cams, X, dts, L, Xst, its, c0, c1, sm=0.012, bl=0.02, clocks=True, focal=True, verbose=True, first=0):
    """Levenberg-Marquardt. c0 -> c1: how many pixels out a sighting may be before it is not believed any more."""
    nC, nX = 7 * NV, NT * NK * 3; o_dt = nC; o_L = o_dt + NV; o_st = o_L + NL; o_X = o_st + 3 * NS; N = o_X + nX; lam = 1e-2; iv = obs[:, 0].astype(int); ik = obs[:, 2].astype(int); base = np.array([tick(VIEWS[int(o[0])], o[1]) for o in obs])
    siv, sj = stobs[:, 0].astype(int), stobs[:, 1].astype(int); hist = []
    perm = np.concatenate([np.arange(o_X, N), np.arange(o_X)])
    def lin(A, b):                                            # the points first, in the order of time, and the cameras last: next to nothing to fill in
        lu = sl.splu(A[perm][:, perm].tocsc(), permc_spec='NATURAL', diag_pivot_thresh=0.0, options=dict(SymmetricMode=True)); x = np.empty(N); x[perm] = lu.solve(b[perm]); return x
    def seen(dts): t = base + dts[iv]; return (t > 0.0) & (t < NT - 2.0)
    def ev(cams, X, dts, L, Xst, c, jac, ok):
        t = base + dts[iv]; i0 = np.clip(np.floor(t).astype(int), 1, NT - 3); a = base - i0; X4 = np.stack([X[i0 - 1 + q, ik] for q in range(4)], 1)
        r = np.asarray(R_obs(cams[iv], dts[iv], X4, a, obs[:, 3:5])); e = np.linalg.norm(r, axis=1); w = np.sqrt(np.clip(obs[:, 5], 0.003, 6)) * ok * np.array([PX[v] for v in VIEWS])[iv]; g = w / (1 + (e / c) ** 2) / 3.0                  # Geman-McClure, as weights
        cost = np.sum((w * c / 3.0) ** 2 * (e / c) ** 2 / (1 + (e / c) ** 2)); rows, cols, vals, res = [], [], [], []; m = 0
        def add(Jb, cb, rr):
            nonlocal m
            n, q = rr.shape; rows.append(np.repeat(m + np.arange(n * q).reshape(n, q)[:, :, None], cb.shape[1], 2).ravel()); cols.append(np.repeat(cb[:, None], q, 1).ravel()); vals.append(Jb.ravel()); res.append(rr.ravel()); m += n * q
        if jac:
            Jc, Jd, JX = (np.asarray(x) for x in J_obs(cams[iv], dts[iv], X4, a, obs[:, 3:5])); Jc = Jc.copy(); Jd = Jd.copy()
            if not focal: Jc[:, :, 6] = 0
            if not clocks: Jd[:] = 0
            cb = np.concatenate([iv[:, None] * 7 + np.arange(7), o_dt + iv[:, None], (o_X + ((i0[:, None] - 1 + np.arange(4)) * NK + ik[:, None])[:, :, None] * 3 + np.arange(3)).reshape(len(obs), 12)], 1)
            add(np.concatenate([Jc, Jd[:, :, None], JX.reshape(len(obs), 2, 12)], 2) * g[:, None, None], cb, r * g[:, None])
        es = np.zeros(1)
        if len(stobs): rs = np.asarray(R_st(cams[siv], Xst[sj], stobs[:, 2:4])) / 1.0; es = np.linalg.norm(rs, axis=1); gs = 2.5 * stobs[:, 4] / (1 + (es / 6) ** 2); cost += np.sum(6.25 * stobs[:, 4] ** 2 * 36 * (es / 6) ** 2 / (1 + (es / 6) ** 2))
        if jac and len(stobs): Jc, Jx = (np.asarray(x) for x in J_st(cams[siv], Xst[sj], stobs[:, 2:4])); Jc = Jc.copy(); Jc[:, :, 6] *= focal; add(np.concatenate([Jc, Jx], 2) * gs[:, None, None], np.concatenate([siv[:, None] * 7 + np.arange(7), o_st + sj[:, None] * 3 + np.arange(3)], 1), rs * gs[:, None])
        sr = np.asarray(shape(Xst)); cost += np.sum(sr ** 2)
        if jac: add(np.asarray(J_shape(Xst)).reshape(len(sr), 1, -1), np.tile(o_st + np.arange(3 * NS), (len(sr), 1)), sr[:, None])
        # smooth: no point changes its speed by more than so much from one sixtieth to the next
        s = X[2:] - 2 * X[1:-1] + X[:-2]; SM = np.full(NK, sm); SM[[ki[k] for k in (15, 16, 17, 18, 19, 20, 21, 22)]] *= 3; SM[[ki[k] for k in (13, 14, 27, 28, 29, 30, 31, 32)]] *= 1.6; SM[TOE] = 0.10; SM[TOP] = 0.045; ws = 1 / SM[None, :, None]; cost += np.sum((s * ws) ** 2)
        if jac:
            n = (NT - 2) * NK * 3; q = np.arange(n); t_, k_, c_ = np.unravel_index(q, s.shape); w_ = 1 / SM[k_]; ix = lambda d: o_X + ((t_ + d) * NK + k_) * 3 + c_
            add(np.stack([w_, -2 * w_, w_], 1)[:, None], np.stack([ix(0), ix(1), ix(2)], 1), (s * ws).reshape(-1, 1))
        d = X[:, Bi[:, 0]] - X[:, Bi[:, 1]]; ln = np.linalg.norm(d, axis=-1); tgt = L[np.array(PAIR)]; rb = (ln - tgt) / bl; cost += np.sum(rb ** 2)
        if jac:
            u = d / ln[..., None] / bl; tt, bb = np.meshgrid(np.arange(NT), np.arange(len(Bi)), indexing='ij'); A = o_X + (tt * NK + Bi[bb, 0])[..., None] * 3 + np.arange(3); B = o_X + (tt * NK + Bi[bb, 1])[..., None] * 3 + np.arange(3)
            add(np.concatenate([u, -u, np.full(ln.shape + (1,), -1 / bl)], -1).reshape(-1, 1, 7), np.concatenate([A, B, (o_L + np.array(PAIR)[bb])[..., None]], -1).reshape(-1, 7), rb.reshape(-1, 1))
        # what nothing else settles: the first camera is where it is, the size of the man, lens lengths within reason
        pri = [(first * 7 + q, 1e4 * cams[first, q], 1e4) for q in range(6)] + [(q * 7 + 6, (cams[q, 6] - 0.1) / 0.5, 1 / 0.5) for q in range(NV)] if not GIVEN else [(q * 7 + j, 1e4 * (cams[q, j] - marks.CAMS[q][j]), 1e4) for q in range(NV) for j in range(7)]
        pri += [(o_dt + first, 1e4 * dts[first], 1e4)]; hs = .04 if GIVEN else .002; hgt = L[2] + L[3] - 0.86; cost += sum(p[1] ** 2 for p in pri) + (hgt / hs) ** 2
        if jac: add(np.array([p[2] for p in pri]).reshape(-1, 1, 1), np.array([p[0] for p in pri]).reshape(-1, 1), np.array([p[1] for p in pri]).reshape(-1, 1)); add(np.array([[[1 / hs, 1 / hs]]]), np.array([[o_L + 2, o_L + 3]]), np.array([[hgt / hs]]))
        info = dict(e=e, ok=ok, es=es)
        return (cost, info) if not jac else (cost, info, sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(m, N)), np.concatenate(res))
    for it in range(its):
        c = c0 * (c1 / c0) ** min(1, it / max(1, its * 0.6)); ok = seen(dts); cost, info, Jm, r = ev(cams, X, dts, L, Xst, c, True, ok); A = (Jm.T @ Jm).tocsc(); g = Jm.T @ r; dg = A.diagonal()
        for _ in range(6):
            step = -lin(A + sp.diags(lam * dg + 1e-9), g); c2 = cams + step[:nC].reshape(NV, 7); d2 = dts + step[o_dt:o_L]; L2 = L + step[o_L:o_st]; s2 = Xst + step[o_st:o_X].reshape(NS, 3); X2 = X + step[o_X:].reshape(X.shape); new = ev(c2, X2, d2, L2, s2, c, False, ok)[0]
            if new < cost: cams, X, dts, L, Xst = c2, X2, d2, L2, s2; lam = max(lam / 4, 1e-7); break
            lam *= 6
        if verbose and (it % 6 == 0 or it == its - 1): print('%3d c=%4.1f cost %.0f  out by (median px) %s  stumps %.2f px  clocks %s  lens %s' % (it, c, new, ' '.join('%s %.1f' % (v, np.median(info['e'][(iv == q) & info['ok']])) for q, v in enumerate(VIEWS)), np.median(info['es']), np.round(dts, 2), np.round(1000 * np.exp(cams[:, 6]))), flush=True)
    return cams, X, dts, L, Xst, info, cost


def stumps_near(cams, X):
    """Somewhere to begin with the stumps: where the first film that shows one has it, as far away as the man is."""
    deep = np.median(X[:, ki[27]], 0); out = np.tile(deep, (NS, 1)); at = lambda v, j: ST[v][j] if j < 9 else STILL[j - 9].get(v)
    for j in range(NS):
        for iv, v in enumerate(VIEWS):
            if at(v, j): R = np.asarray(rodr(cams[iv, :3])); f = 1000 * np.exp(cams[iv, 6]); d = np.array([(at(v, j)[0] - W / 2) / f, (at(v, j)[1] - H / 2) / f, 1.0]); z = (R @ deep + cams[iv, 3:6])[2]; out[j] = R.T @ (d * z - cams[iv, 3:6]); break
    return out


if __name__ == '__main__':
    ONCE = '--clock' in sys.argv; sys.argv = [a for a in sys.argv if a != '--clock']
    if len(sys.argv) > 1: old = np.load(sys.argv[1]); cams, X, L, Xst, clocks = old['cams'], old['X'], old['L'], old['Xst'], old['dts']
    else:
        cams, X, clocks = given() if GIVEN else first_guess() if not marks.START else (np.array([marks.START['cams'][v] for v in VIEWS]), None, np.zeros(NV)); L = np.array([0.2638, 0.2185, 0.4015, 0.4427, 0.2012, 0.3077, 0.0902, 0.2116, 0.1682, 0.0975, 0.0941, 0.0619, 0.0708, 0.4989])                # (a man's bones, to begin with)
        if marks.START: L = np.array(marks.START['L']); X = rough(cams)
        Xst = np.concatenate([marks.START['Xst'], np.zeros((NS - 9, 3))]) if marks.START else np.zeros((NS, 3)) if GIVEN else stumps_near(cams, X)
    best = None
    if np.abs(cams[0, :6]).max() > 0 and not GIVEN:                          # the first of them is the one that stays where it is
        from scipy.spatial.transform import Rotation as Rot
        R0 = np.asarray(rodr(cams[0, :3])); t0 = cams[0, 3:6].copy(); from_ = lambda P: P @ R0.T + t0; c2 = cams.copy()
        for q in range(NV): Rq = np.asarray(rodr(cams[q, :3])) @ R0.T; c2[q, :3] = Rot.from_matrix(Rq).as_rotvec(); c2[q, 3:6] = cams[q, 3:6] - Rq @ t0
        cams, X, Xst = c2, from_(X), from_(Xst); cams[0, :6] = 0
    iv = obs[:, 0].astype(int)
    for d in ([-1.2, 0.0, 1.2] if NV == 2 and not ONCE else [0.0]):
        dts = clocks.copy(); dts[-1] += d; r = solve(cams, X, dts, L, Xst, 25, 60, 20, verbose=False); r = solve(*r[:5], 30, 20, 10, verbose=False); e, ok = r[5]['e'], r[5]['ok']; print('clock from %.1f' % d, 'shape', np.round(np.asarray(shape(r[4])), 1).tolist() if SQ or FLAT or EVEN else '', 'cost %.0f' % r[6], 'px', ' '.join('%s %.1f' % (v, np.median(e[(iv == q) & ok])) for q, v in enumerate(VIEWS)), 'stumps %.2f' % np.median(r[5]['es']), 'lens', np.round(1000 * np.exp(r[0][:, 6])), 'clocks', np.round(r[2], 2), 'lengths', np.round(r[3][:7], 3), flush=True)
        if best is None or r[6] < best[6]: best = r
    r = best; np.savez(SAVE, cams=r[0], X=r[1], dts=r[2], L=r[3], Xst=r[4], e=r[5]['e'], ok=r[5]['ok'], obs=obs)
