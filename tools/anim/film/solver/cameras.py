"""Two or more films of one ball -> where the cameras stood, how the films line up in time, and 25 points of the man and two of his bat in 3D sixty times a second.

    FILM_WORK=work python3 cameras.py S,F work/baA.npz [start.npz]     start: an earlier answer to go on from; without one, from marks.START

Everything at once (cameras, clocks, lens lengths, stumps, the lengths of his bones, every point at every tick) by least squares, with sightings that will not
agree counting for less and less."""
import json, sys, numpy as np, scipy.sparse as sp, scipy.sparse.linalg as sl
from functools import partial
import jax, jax.numpy as jnp
jax.config.update('jax_enable_x64', True)
KP = [0, 7, 8] + list(range(11, 33)); NB = len(KP); TOE, TOP = NB, NB + 1; NK = NB + 2; ki = {k: i for i, k in enumerate(KP)}
import marks; from marks import VIEWS, RATE, T0, ST, NT, WORK, believed                # RATE: ticks of 1/60 s for each frame
W, H = 1280, 720
D = {v: json.load(open(WORK + '/%s.json' % v)) for v in VIEWS}
obs = []                                                      # view, frame, point, u, v, weight
for iv, v in enumerate(VIEWS):
    for n, f in zip(D[v]['names'], D[v]['frames']):
        if not f: continue
        for i, k in enumerate(KP): obs.append((iv, n, i, f['i'][k][0], f['i'][k][1], f['w'][k][3]))
obs = [o for o in obs if believed(VIEWS[o[0]], (o[1] - T0[VIEWS[o[0]]]) * RATE[VIEWS[o[0]]], KP[o[2]])]
for iv, v in enumerate(VIEWS): obs += marks.sightings(v, iv, TOE, TOP)
obs = np.array(obs, float); print(len(obs), 'sightings')
stobs = np.array([(VIEWS.index(v), j, *p) for v in ST for j, p in enumerate(ST[v]) if p], float)
USE = (sys.argv[1] if len(sys.argv) > 1 and ',' in sys.argv[1] else 'S,F,B,Q').split(','); SAVE = sys.argv[2] if len(sys.argv) > 2 else WORK + '/ba.npz'
obs = obs[np.isin(obs[:, 0], [VIEWS.index(v) for v in USE])]; stobs = stobs[np.isin(stobs[:, 0], [VIEWS.index(v) for v in USE])]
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
    """Each film on its own gives a rough man seen from its camera: turn them until they agree."""
    out, cams = {}, np.zeros((4, 7)); f0 = 1100.0
    for v in VIEWS:
        w = np.array([[p[:3] for p in np.array(f['w'])[KP]] for f in D[v]['frames']]); im = np.array([np.array(f['i'])[KP] for f in D[v]['frames']]); vis = np.array([np.array(f['w'])[KP, 3] for f in D[v]['frames']])
        body = [ki[k] for k in (11, 12, 23, 24, 25, 26, 27, 28)]; m3 = w[:, body, :2]; m2 = im[:, body]; a3, a2 = m3.mean(1, keepdims=True), m2.mean(1, keepdims=True); s = np.sum((m3 - a3) * (m2 - a2), (1, 2)) / np.sum((m3 - a3) ** 2, (1, 2)); s = np.median(s) + 0 * s
        Z = f0 / s; root = np.stack([(a2[:, 0, 0] - W / 2) / s - a3[:, 0, 0], (a2[:, 0, 1] - H / 2) / s - a3[:, 0, 1], Z], 1); out[v] = dict(w=w, root=root, vis=vis, t=(np.array(D[v]['names']) - T0[v]) * RATE[v])
    S = out['S']; X = np.zeros((NT, NK, 3)); tt = np.arange(NT); P = S['w'] + S['root'][:, None]
    for k in range(NB):
        for c in range(3): X[:, k, c] = np.interp(tt, S['t'], P[:, k, c])
    X[:, TOP] = X[:, ki[16]]; X[:, TOE] = X[:, ki[16]] + [0, -0.3, 0]
    cams[:, 6] = np.log(f0 / 1000)
    from scipy.spatial.transform import Rotation as Rot
    for iv, v in enumerate(VIEWS[1:], 1):
        O = out[v]; i = np.clip(np.round(O['t']).astype(int), 0, NT - 1); ok = (O['t'] >= 0) & (O['t'] <= S['t'][-1]); A = O['w'][ok]; ws = np.array([[np.interp(t, S['t'], S['w'][:, k, c]) for c in range(3)] for t in O['t'][ok] for k in range(NB)]).reshape(-1, NB, 3)
        R, rs = Rot.align_vectors(A.reshape(-1, 3), ws.reshape(-1, 3), weights=(O['vis'][ok]).ravel() ** 2); cams[iv, :3] = R.as_rotvec(); rt = np.array([[np.interp(t, S['t'], S['root'][:, c]) for c in range(3)] for t in O['t'][ok]]); cams[iv, 3:6] = np.median(O['root'][ok] - R.apply(rt), 0)
        print(v, 'seen from', np.round(np.degrees(R.magnitude())), 'deg round; rough men agree to %.0f cm' % (100 * np.median(np.linalg.norm(A - R.apply(ws.reshape(-1, 3)).reshape(A.shape), axis=-1))))
    return cams, X


def solve(cams, X, dts, L, Xst, its, c0, c1, sm=0.012, bl=0.02, clocks=True, focal=True, verbose=True, first=0):
    """Levenberg-Marquardt. c0 -> c1: how many pixels out a sighting may be before it is not believed any more."""
    nC, nX = 28, NT * NK * 3; o_dt, o_L, o_st, o_X = 28, 32, 32 + NL, 32 + NL + 27; N = o_X + nX; lam = 1e-2; iv = obs[:, 0].astype(int); ik = obs[:, 2].astype(int); base = (obs[:, 1] - np.array([T0[v] for v in VIEWS])[iv]) * np.array([RATE[v] for v in VIEWS])[iv]
    siv, sj = stobs[:, 0].astype(int), stobs[:, 1].astype(int); hist = []
    perm = np.concatenate([np.arange(o_X, N), np.arange(o_X)])
    def lin(A, b):                                            # the points first, in the order of time, and the cameras last: next to nothing to fill in
        lu = sl.splu(A[perm][:, perm].tocsc(), permc_spec='NATURAL', diag_pivot_thresh=0.0, options=dict(SymmetricMode=True)); x = np.empty(N); x[perm] = lu.solve(b[perm]); return x
    def seen(dts): t = base + dts[iv]; return (t > 0.0) & (t < NT - 2.0)
    def ev(cams, X, dts, L, Xst, c, jac, ok):
        t = base + dts[iv]; i0 = np.clip(np.floor(t).astype(int), 1, NT - 3); a = base - i0; X4 = np.stack([X[i0 - 1 + q, ik] for q in range(4)], 1)
        r = np.asarray(R_obs(cams[iv], dts[iv], X4, a, obs[:, 3:5])); e = np.linalg.norm(r, axis=1); w = np.sqrt(np.clip(obs[:, 5], 0.02, 6)) * ok * np.array([0.72, 1.0, 1.0, 1.0])[iv]; g = w / (1 + (e / c) ** 2) / 3.0                  # Geman-McClure, as weights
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
        rs = np.asarray(R_st(cams[siv], Xst[sj], stobs[:, 2:4])) / 1.0; es = np.linalg.norm(rs, axis=1); gs = 1 / (1 + (es / 6) ** 2); cost += np.sum(36 * (es / 6) ** 2 / (1 + (es / 6) ** 2))
        if jac: Jc, Jx = (np.asarray(x) for x in J_st(cams[siv], Xst[sj], stobs[:, 2:4])); Jc = Jc.copy(); Jc[:, :, 6] *= focal; add(np.concatenate([Jc, Jx], 2) * gs[:, None, None], np.concatenate([siv[:, None] * 7 + np.arange(7), o_st + sj[:, None] * 3 + np.arange(3)], 1), rs * gs[:, None])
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
        pri = [(first * 7 + q, 1e4 * cams[first, q], 1e4) for q in range(6)] + [(o_dt + first, 1e4 * dts[first], 1e4)] + [(q * 7 + j, 0.0, 1e2) for q in range(4) if VIEWS[q] not in USE for j in range(6)] + [(o_dt + q, 0.0, 1e2) for q in range(4) if VIEWS[q] not in USE] + [(q * 7 + 6, (cams[q, 6] - 0.1) / 0.5, 1 / 0.5) for q in range(4)]; hgt = L[2] + L[3] - 0.86; cost += sum(p[1] ** 2 for p in pri) + (hgt / 0.002) ** 2
        if jac: add(np.array([p[2] for p in pri]).reshape(-1, 1, 1), np.array([p[0] for p in pri]).reshape(-1, 1), np.array([p[1] for p in pri]).reshape(-1, 1)); add(np.array([[[500.0, 500.0]]]), np.array([[o_L + 2, o_L + 3]]), np.array([[hgt * 500]]))
        info = dict(e=e, ok=ok, es=es)
        return (cost, info) if not jac else (cost, info, sp.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(m, N)), np.concatenate(res))
    for it in range(its):
        c = c0 * (c1 / c0) ** min(1, it / max(1, its * 0.6)); ok = seen(dts); cost, info, Jm, r = ev(cams, X, dts, L, Xst, c, True, ok); A = (Jm.T @ Jm).tocsc(); g = Jm.T @ r; dg = A.diagonal()
        for _ in range(6):
            step = -lin(A + sp.diags(lam * dg + 1e-9), g); c2 = cams + step[:28].reshape(4, 7); d2 = dts + step[28:32]; L2 = L + step[32:32 + NL]; s2 = Xst + step[o_st:o_st + 27].reshape(9, 3); X2 = X + step[o_X:].reshape(X.shape); new = ev(c2, X2, d2, L2, s2, c, False, ok)[0]
            if new < cost: cams, X, dts, L, Xst = c2, X2, d2, L2, s2; lam = max(lam / 4, 1e-7); break
            lam *= 6
        if verbose and (it % 6 == 0 or it == its - 1): print('%3d c=%4.1f cost %.0f  out by (median px) %s  stumps %.2f px  clocks %s  lens %s' % (it, c, new, ' '.join('%s %.1f' % (v, np.median(info['e'][(iv == q) & info['ok']])) for q, v in enumerate(VIEWS)), np.median(info['es']), np.round(dts, 2), np.round(1000 * np.exp(cams[:, 6]))), flush=True)
    return cams, X, dts, L, Xst, info, cost


if __name__ == '__main__':
    if len(sys.argv) > 3: old = np.load(sys.argv[3]); cams, X, L, Xst = old['cams'], old['X'], old['L'], old['Xst']
    else: _, X = first_guess(); cams, L, Xst = (np.array(marks.START[k]) for k in ('cams', 'L', 'Xst'))             # (the man as the first film alone has him: rough, but in the right place)
    first = VIEWS.index(USE[0]); best = None
    if first:                                                 # the first of them is the one that stays where it is
        R0 = np.asarray(rodr(cams[first, :3])); t0 = cams[first, 3:6]; from_ = lambda P: P @ R0.T + t0; from scipy.spatial.transform import Rotation as Rot
        c2 = cams.copy()
        for q in range(4): Rq = np.asarray(rodr(cams[q, :3])) @ R0.T; c2[q, :3] = Rot.from_matrix(Rq).as_rotvec(); c2[q, 3:6] = cams[q, 3:6] - Rq @ t0
        cams, X, Xst = c2, from_(X), from_(Xst); cams[first, :6] = 0
    for d in ([-1.5, -.5, .5, 1.5] if len(USE) == 2 else [0.0]):
        dts = np.zeros(4); dts[VIEWS.index(USE[-1])] = d; r = solve(cams, X, dts, L, Xst, 25, 60, 20, verbose=False, first=first); r = solve(*r[:5], 30, 20, 10, verbose=False, first=first); e, ok = r[5]['e'], r[5]['ok']; iv = obs[:, 0].astype(int); print('clock from %.1f' % d, 'cost %.0f' % r[6], 'px', ' '.join('%s %.1f' % (v, np.median(e[(iv == VIEWS.index(v)) & ok])) for v in USE), 'stumps %.2f' % np.median(r[5]['es']), 'lens', np.round(1000 * np.exp(r[0][:, 6])), 'clocks', np.round(r[2], 2), 'lengths', np.round(r[3][[0, 1, 2, 3, 4, 5, 13]], 3), flush=True)
        if best is None or r[6] < best[6]: best = r
    r = best; np.savez(SAVE, cams=r[0], X=r[1], dts=r[2], L=r[3], Xst=r[4], e=r[5]['e'], ok=r[5]['ok'], obs=obs)
