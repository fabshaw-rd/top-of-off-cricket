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
G = json.load(open(sys.argv[1]))
for k, g, o in (('shades', shades(EY - .001, .055, .0815, .1085, .10, EY + .004, .022), J['Head']), ('shadesUp', shades(1.7475, .049, .0935, .1275, .42, 1.742, .020), J['Head']), ('bandL', band('L'), J['LeftForeArm']), ('bandR', band('R'), J['RightForeArm'])): m = GE.put(g); m['c'][:, 0] = np.maximum(m['c'][:, 0], .8); G[k] = GE.pack(m, o); print(k, len(m['f']))
json.dump(G, open(sys.argv[1], 'w'))
