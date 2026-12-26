"""Small things of a man's own: dark glasses, on his face or pushed up on his cap, and towelling bands round his wrists.   python3 gear_extra.py gear.json   (then cook_gear_lod.js)"""
import sys, json, numpy as np, gear_body as GB, gear_export as GE; from sdf import sweep, join
J = GB.J; EY = 1.6779
def sheet(fn, nu, nv):
    U, V = np.meshgrid(np.linspace(-1, 1, nu), np.linspace(0, 1, nv)); P = fn(U, V); e = 1e-3; N = np.cross(fn(U + e, V) - fn(U - e, V), fn(U, V + e) - fn(U, V - e)); N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-12); N *= np.sign((N * (P - [0, P[..., 1].mean(), .03])).sum(-1).mean()); F = []
    for i in range(nv - 1):
        for j in range(nu - 1): a = i * nu + j; F += [[a, a + 1, a + nu + 1], [a, a + nu + 1, a + nu]]
    F = np.array(F); v, n = P.reshape(-1, 3), N.reshape(-1, 3); fl = (np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]]) * n[F].mean(1)).sum(1) < 0; F[fl] = F[fl][:, [0, 2, 1]]; return v, n, F
def shades(cy, cz, rx, rz, lean, yh, zb):
    top = lambda a: cy + .0165 - .0030 * np.abs(a) ** 2; low = lambda a: cy - .0190 + .0135 * np.exp(-(a / .13) ** 2) + .0100 * np.abs(a) ** 3
    def lens(U, V): t = U * np.radians(68); y = low(U) + (top(U) - low(U)) * V; b = .0022 * np.sin(np.pi * np.clip(V, 0, 1)); return np.stack([(rx + b) * np.sin(t), y, cz + (rz + b) * np.cos(t) - lean * (y - cy)], -1)
    u = np.linspace(-1, 1, 27); bar = lens(u, np.ones(27)); edge = lens(u, np.zeros(27)); out = [sweep(bar, 0, 4, flat=(.0022, .0016), up=(0, 1, 0)), sweep(edge, .0008, 4)]
    for s in (1, -1): p = lens(np.array([s * 1.0]), np.array([.72]))[0]; out.append(sweep(np.array([p, [s * (rx + .001), (p[1] + yh) / 2, (p[2] + zb) / 2 + .01], [s * (rx - .003), yh, zb + .012], [s * (rx - .006), yh - .010, zb - .006]]), 0, 4, flat=(.0032, .0013), n=10, up=(s, 0, 0)))
    return {'steel': sheet(lens, 27, 7), 'dark': join(*out)}
def band(side):
    s = 1 if side == 'L' else -1; W, E = J['LeftHand'], J['LeftForeArm']; ax = (E - W) / np.linalg.norm(E - W); e = np.cross(ax, [0, 0, 1]); e /= np.linalg.norm(e); f = np.cross(ax, e); q = GB.BP - W; al = q @ ax; k = (al > .012) & (al < .125) & (np.linalg.norm(q - al[:, None] * ax, axis=1) < .07); a, b, l = q[k] @ e, q[k] @ f, al[k]; an, r = np.arctan2(a, b), np.hypot(a, b)
    B = lambda an, l: np.stack([1 + 0 * an, l, np.cos(an), np.sin(an), np.cos(2 * an), np.sin(2 * an), l * np.cos(an), l * np.sin(an)], -1); c = np.linalg.lstsq(B(an, l), r, rcond=None)[0]; print(side, 'fit', np.abs(B(an, l) @ c - r).max().round(4), k.sum())
    na, nl = 24, 9; A, L = np.meshgrid(np.linspace(0, 2 * np.pi, na + 1), np.linspace(0, 1, nl)); l = .036 + .058 * L; R = B(A, l) @ c + .0016 + .0052 * np.sqrt(np.clip(1 - (2 * L - 1) ** 6, 0, 1)); P = W + ax * l[..., None] + (e * np.sin(A)[..., None] + f * np.cos(A)[..., None]) * R[..., None]; N = e * np.sin(A)[..., None] + f * np.cos(A)[..., None] + ax * (((2 * L - 1) ** 5) * .9)[..., None]; N /= np.linalg.norm(N, axis=-1, keepdims=True); F = []
    for i in range(nl - 1):
        for j in range(na): a = i * (na + 1) + j; F += [[a, a + 1, a + na + 2], [a, a + na + 2, a + na + 1]]
    F = np.array(F); v, n = P.reshape(-1, 3) * [s, 1, 1], N.reshape(-1, 3) * [s, 1, 1]; fl = (np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]]) * n[F].mean(1)).sum(1) < 0; F[fl] = F[fl][:, [0, 2, 1]]; return {'accent': (v, n, F)}
def teeth(up):
    """a row of teeth on its arch, darker towards the back"""
    s = 1 if up else -1; tip = 1.6040 if up else 1.6005; z0, zf, rx = .108, .1475 if up else .1450, .0245 if up else .0232; edge = np.cumsum([0, .0086, .0066, .0074, .0070, .0070, .0095][:7]) if up else np.cumsum([0, .0054, .0058, .0068, .0070, .0070, .0100][:7])
    t = np.linspace(0, np.radians(100), 400); c = np.stack([rx * np.sin(t), z0 + (zf - z0) * np.cos(t)], 1); arc = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]; a = np.concatenate([np.linspace(edge[i], edge[i + 1], 5)[:-1] for i in range(6)] + [[edge[6]]]); a = np.minimum(a, arc[-1]); a = np.r_[-a[:0:-1], a]; q = np.interp(np.abs(a), arc, t) * np.sign(a)
    f = np.array([(abs(x) - edge[np.searchsorted(edge, abs(x), 'right') - 1]) / (np.diff(edge)[min(5, np.searchsorted(edge, abs(x), 'right') - 1)]) if abs(x) < edge[-1] else 0 for x in a]) % 1; gap = np.minimum(f, 1 - f); gap = np.where(gap < .02, 1, 0); V = np.array([0, .12, .5, 1.]); P, C = [], []
    for v in V: b = .0011 * np.sin(np.pi * min(1, .25 + v * .6)) - .0009 * gap; y = tip + s * (v * .0115 + (.0010 * gap if v == 0 else 0)); P.append(np.stack([(rx + b) * np.sin(q), np.full_like(q, 0) + y, z0 + (zf - z0 + b) * np.cos(q)], 1)); C.append(np.clip(np.cos(q) * .8 + .25, .12, 1) * (1 - .45 * gap) * (1 if v < .9 else .6))
    n = len(q); P = np.array(P).reshape(-1, 3); N = np.stack([np.sin(q), 0 * q, np.cos(q)], 1); N = np.tile(N, (4, 1)); F = np.array([x for i in range(3) for j in range(n - 1) for x in ([i * n + j, i * n + j + 1, (i + 1) * n + j + 1], [i * n + j, (i + 1) * n + j + 1, (i + 1) * n + j])]); fl = (np.cross(P[F[:, 1]] - P[F[:, 0]], P[F[:, 2]] - P[F[:, 0]]) * N[F].mean(1)).sum(1) < 0; F[fl] = F[fl][:, [0, 2, 1]]; return {'white': (P, N, F)}, np.concatenate(C)
G = json.load(open(sys.argv[1]))
for k, up in (('teethU', 1), ('teethL', 0)): g, c = teeth(up); m = GE.put(g); m['c'][:, 0] = c[:len(m['c'])] if len(c) == len(m['c']) else np.interp(np.abs(m['p'][:, 0]) if 'p' in m else 0, [0, .02, .025], [1, .7, .2]); G[k] = GE.pack(m, J['Head']); print(k, len(m['f']), len(c) == len(m['c']))
for k, g, o in (('shades', shades(EY - .001, .055, .0815, .1085, .10, EY + .004, .022), J['Head']), ('shadesUp', shades(1.7475, .049, .0935, .1275, .42, 1.742, .020), J['Head']), ('bandL', band('L'), J['LeftForeArm']), ('bandR', band('R'), J['RightForeArm'])): m = GE.put(g); m['c'][:, 0] = np.maximum(m['c'][:, 0], .8); G[k] = GE.pack(m, o); print(k, len(m['f']))
json.dump(G, open(sys.argv[1], 'w'))
