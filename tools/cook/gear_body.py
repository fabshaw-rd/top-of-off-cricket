"""Batting gloves, keeper's gloves, pads and spikes, made round the player's own hands, shins and feet (rest pose, metres). Left side; the right is its mirror image."""
import numpy as np
from sdf import *
nrm = lambda v: v / np.linalg.norm(v)
BODY = __import__('os').environ.get('TOC_BODY', '/home/claude/model/body.npz'); B_ = np.load(BODY); O = list(B_['order']); J, T = dict(zip(O, B_['J'])), dict(zip(O, B_['T'])); BP, BW = B_['P'][:13380], B_['W'][:13380]
Wr, M1, I1, P1, R1 = (J['LeftHand' + k] for k in ('', 'Middle1', 'Index1', 'Pinky1', 'Ring1')); D = nrm(M1 - Wr); PALM = nrm(np.cross(D, nrm(I1 - P1))); BACK = -PALM; ACR = nrm(I1 - P1); FA = nrm(J['LeftForeArm'] - Wr)
CH = {f: [J['LeftHand' + f + '1'], J['LeftHand' + f + '2'], J['LeftHand' + f + '3'], T['LeftHand' + f + '3']] for f in ('Thumb', 'Index', 'Middle', 'Ring', 'Pinky')}
HLO, HHI = BP[BW[:, [i for i, n in enumerate(O) if n.startswith('LeftHand')]].sum(1) > 0.3].min(0) - 0.05, BP[BW[:, [i for i, n in enumerate(O) if n.startswith('LeftHand')]].sum(1) > 0.3].max(0) + 0.05
def back_of(f, a, b):
    ax = nrm(b - a); u = BACK if f != 'Thumb' else nrm(BACK * 0.75 + ACR * 0.85); return nrm(u - ax * (u @ ax)), ax
def hand(p, r, k=0.006, palm=0.0155):
    ds = []
    for f, c in CH.items(): q = r * (0.90 if f == 'Pinky' else 1.10 if f == 'Thumb' else 1); ds.append(path(p, c[:3] + [c[3] - nrm(c[3] - c[2]) * r * 0.55], [q * 1.06, q * 1.02, q, q * 0.93]))
    fingers = ds[1]
    for d in ds[2:]: fingers = np.minimum(fingers, d)
    pl = many([cap(p, Wr + D * 0.004 + ACR * a, CH[f][0] - D * 0.004, palm * 1.02, palm * 0.96) for f, a in (('Index', 0.012), ('Middle', 0.004), ('Ring', -0.005), ('Pinky', -0.014))], 0.014); th = cap(p, Wr + ACR * 0.012 + D * 0.012, CH['Thumb'][1], palm * 1.02, r * 1.15); return smin(smin(smin(fingers, pl, k), smin(ds[0], th, 0.010), 0.008), 9 + 0 * pl, 0.001)
def cuff(p, r0, r1, l0, l1, flat=1.25):
    """a sleeve round the wrist, a little flatter than round; returns outer distance and how far along the forearm"""
    q = p - Wr; al = q @ FA; w = q - al[..., None] * FA; b = nrm(BACK - FA * (BACK @ FA)); s = np.cross(FA, b); x, y = w @ s, w @ b; rr = np.sqrt((x / flat) ** 2 + (y * 1.0) ** 2); r = np.interp(al, [l0, l1], [r0, r1]); return rr - r, al
def batting():
    r = 0.0116; inner = lambda p: hand(p, r, 0.006, 0.0178)
    co = lambda p: cuff(p, 0.0300, 0.0345, 0.0, 0.075)
    def glove(p): d, al = co(p); ring = smax(np.maximum(d, np.where(al > 0.012, -(d + 0.0045), -9)), np.maximum(-0.012 - al, al - 0.070), 0.003); return smin(inner(p), ring, 0.006)
    G = carve(glove, HLO - A(0, 0, 0.09), HHI + A(0, 0.09, 0.02), 0.0023, 3300)
    # the padding: fat rolls across the back of every finger, three rows over the back of the hand, a guard on the thumb
    rolls = []
    for f, c in CH.items():
        w = 0.0066 if f != 'Pinky' else 0.0054
        for i, spots in enumerate(((0.34, 0.80), (0.30, 0.78), (0.35,)) if f != 'Thumb' else ((0.7,), (0.3, 0.75), (0.45,))):
            a, b = c[i], c[i + 1]; up, ax = back_of(f, a, b); sd = np.cross(ax, up); L = np.linalg.norm(b - a)
            for t in spots: m = a + (b - a) * t + up * (r * 0.62 + 0.0012); rolls.append((m - sd * w, m + sd * w, 0.0100 if f != 'Pinky' else 0.0088))
        a, b = c[2], c[3]; up, ax = back_of(f, a, b); rolls.append((b - ax * 0.012 + up * 0.0050, b - ax * 0.008 + up * 0.0030, 0.0104))
    for t, k in ((0.20, 0.0100), (0.46, 0.0108), (0.73, 0.0108)):
        a, b = Wr + (P1 - Wr) * t, Wr + (I1 - Wr) * t; m = (a + b) / 2; w = np.linalg.norm(a - b) / 2 + 0.008; rolls.append((m - ACR * (w - 0.002) + BACK * 0.0150, m + ACR * (w - 0.004) + BACK * 0.0165, k))
    pad = lambda p: many([cap(p, a, b, q) for a, b, q in rolls], 0.0030); R = carve(pad, HLO, HHI, 0.0023, 3800)
    # the strap round the wrist, in the side's colour, with its tab
    def strap(p): d, al = co(p); return smax(np.maximum(d - 0.0024, -(d + 0.001)), np.abs(al - 0.030) - 0.0125, 0.002)
    S = carve(strap, Wr - 0.075, Wr + 0.085, 0.0026, 620)
    def piping(p): d, al = co(p); return smax(np.maximum(d - 0.0016, -(d + 0.001)), np.abs(al - 0.0655) - 0.0045, 0.0015)
    return {'white': G, 'roll': R, 'accent': join(S, carve(piping, Wr - 0.09, Wr + 0.10, 0.0026, 420))}
def keeping():
    r = 0.0142; co = lambda p: cuff(p, 0.0350, 0.0465, 0.0, 0.130, 1.18)
    def web(p):                                                              # the catching web between thumb and first finger
        a, b, c = CH['Thumb'][3], CH['Index'][2], (CH['Thumb'][0] + CH['Index'][0]) / 2; n = nrm(np.cross(b - a, c - a)); d = np.abs((p - a) @ n) - 0.0032; m = (a + b + c) / 3; R_ = max(np.linalg.norm(x - m) for x in (a, b, c)); return smax(smax(d, np.linalg.norm(p - m, axis=-1) - R_ * 0.98, 0.003), np.max([(p - x) @ nrm(np.cross(n, y - x)) * np.sign(-((m - x) @ np.cross(n, y - x))) for x, y in ((a, b), (b, c), (c, a))], axis=0) - 0.004, 0.003)
    def glove(p): d, al = co(p); ring = smax(np.maximum(d, np.where(al > 0.012, -(d + 0.0055), -9)), np.maximum(-0.014 - al, al - 0.122), 0.003); return smin(smin(hand(p, r, 0.007, 0.0190), web(p), 0.004), ring, 0.010)
    G = carve(glove, HLO - A(0.02, 0.01, 0.12), HHI + A(0.02, 0.14, 0.03), 0.0027, 4200)
    palm = lambda p: smax(np.maximum(glove(p) - 0.0030, -(glove(p) + 0.001)), 0.004 - ((p - (Wr + M1) / 2) @ PALM), 0.002); Pm = carve(lambda p: smax(palm(p), (p - Wr) @ FA - 0.004, 0.002), HLO - 0.01, HHI + 0.01, 0.0026, 2300)
    dp = np.minimum((G[0] - (Wr + M1) / 2) @ PALM - 0.009, -0.004 - (G[0] - Wr) @ FA) > 0; ff = np.asarray(G[2]); G = (G[0], G[1], ff[~dp[ff].all(1)])       # nothing under the palm to show through it
    ribs = []
    for t in (0.35, 0.62, 0.86): a, b = Wr + (P1 - Wr) * t, Wr + (I1 - Wr) * t; ribs.append((a - ACR * 0.004 + BACK * 0.0185, b + ACR * 0.004 + BACK * 0.0185, 0.0062))
    def edge(p): d, al = co(p); return smax(np.maximum(d - 0.0024, -(d + 0.0028)), np.minimum(np.abs(al - 0.115) - 0.006, np.abs(al - 0.030) - 0.010), 0.0012)
    return {'accent': G, 'palm': Pm, 'white': join(carve(lambda p: np.min([cap(p, *q) for q in ribs], axis=0), HLO, HHI, 0.0028, 420), carve(edge, Wr - 0.15, Wr + 0.17, 0.0021, 1100))}
PLAIN = True
def pads(keeper=False):
    """One pad: a shield round the front of the shin, canes down it, three rolls at the knee, a flared top, wings, straps. Origin the knee, y up the thigh, z the front."""
    top = 0.150 if keeper else 0.205; bot = -0.408; w0 = 1.0
    leg = lambda y: np.interp(y, [bot, -0.33, -0.18, 0.0, 0.08, 0.21], [0.060, 0.060, 0.074, 0.078, 0.084, 0.096]); half = lambda y: np.radians(np.interp(y, [bot, -0.36, -0.2, -0.02, 0.05, 0.21], [62, 84, 92, 96, 98, 90]))
    def h(th, y):                                                            # how proud the outside stands
        cane = np.abs(np.cos(th * 3.6)) ** 0.42; sh = np.clip((-0.055 - y) / 0.02, 0, 1) * np.clip((y - bot) / 0.03, 0, 1) ** 0.5; body_ = 0.015 + 0.0150 * cane * sh * np.clip(1.5 - np.abs(th), 0, 1)
        kn = np.zeros_like(y)
        for y0, q in ((-0.034, 0.021), (0.010, 0.026), (0.054, 0.021)): kn = np.maximum(kn, q * np.sqrt(np.clip(1 - ((y - y0) / 0.0245) ** 2, 0, 1)))
        body_ = body_ + kn * np.clip(1.75 - np.abs(th), 0, 1) ** 0.4 * (np.abs(y - 0.01) < 0.075); t = np.clip((y - 0.080) / 0.03, 0, 1); body_ += t * 0.0085 * np.abs(np.cos(th * 2.6)) ** 0.5; edge = np.clip((half(y) - np.abs(th)) / 0.10, 0, 1); return body_ * np.sqrt(1 - (1 - edge) ** 2 + 1e-6)
    def surf(u, v, out=True):
        y = bot + (top - bot) * v; th = (u * 2 - 1) * half(y); r = leg(y); R = r + (h(th, y) if out else 0); lip = 0.014 * np.abs(np.sin(th)) ** 2; yy = y + (0.030 * np.cos(th * 1.05) * np.clip((v - 0.80) / 0.2, 0, 1) ** 1.5) - (0.018 * np.cos(th) - 0.010) * np.clip((0.10 - v) / 0.1, 0, 1); return np.stack([R * np.sin(th) * (1.02), yy, R * np.cos(th) * 1.0 + 0.004 - lip * 0], -1)
    nu = 52; us = np.linspace(0, 1, nu); FULL = 0.205 - bot; ks = np.unique(np.round(np.unique(np.concatenate([np.linspace(0, 0.56, 15), np.linspace(0.56, 0.80, 25), np.linspace(0.80, 1, 16)])) * (top - bot) / FULL * 255)) / 255; ks = np.minimum(ks * FULL / (top - bot), 1);      # (on the steps the page keeps, for the picture on it: gear_paint.py)
    nv = len(ks); U, V = np.meshgrid(us, ks); P = surf(U, V); e = 1e-3; tu = surf(np.clip(U + e, 0, 1), V) - surf(np.clip(U - e, 0, 1), V); tv = surf(U, np.clip(V + e, 0, 1)) - surf(U, np.clip(V - e, 0, 1)); N = np.cross(tu, tv); N /= np.maximum(np.linalg.norm(N, axis=-1, keepdims=True), 1e-12); N *= np.sign((N * (P * [1, 0, 1])).sum(-1, keepdims=True).mean() + 1e-9)
    def grid(P, N, flip=False):
        m, n = P.shape[:2]; F = []
        for i in range(m - 1):
            for j in range(n - 1): a = i * n + j; F += [[a, a + 1, a + n + 1], [a, a + n + 1, a + n]]
        F = np.array(F); v = P.reshape(-1, 3); nn = N.reshape(-1, 3); fl = (np.cross(v[F[:, 1]] - v[F[:, 0]], v[F[:, 2]] - v[F[:, 0]]) * nn[F].mean(1)).sum(1) < 0; F[fl] = F[fl][:, [0, 2, 1]]; return v, nn, F
    front = grid(P, N) + (np.stack([U, V * (top - bot) / FULL], -1).reshape(-1, 2),); ui, vi = np.linspace(0, 1, 13), np.linspace(0, 1, 13); Ui, Vi = np.meshgrid(ui, vi); Q = surf(Ui, Vi, False); Ni = -np.stack([Q[..., 0], 0 * Q[..., 0], Q[..., 2]], -1); Ni /= np.linalg.norm(Ni, axis=-1, keepdims=True); inside = grid(Q, Ni)
    # rolled binding round the whole edge
    ring = np.vstack([surf(np.linspace(0, 1, 15), 0 * np.linspace(0, 1, 15)), surf(0 * np.linspace(0, 1, 24) + 1, np.linspace(0, 1, 24))[1:], surf(np.linspace(1, 0, 19), 0 * np.linspace(0, 1, 19) + 1)[1:], surf(0 * np.linspace(1, 0, 24), np.linspace(1, 0, 24))[1:]]); bind = sweep(ring, 0.0042, 5, up=(0.01, 0.02, 1))
    straps = []
    for y, w in ((-0.335, 0.0120), (-0.215, 0.0135), (-0.100, 0.0135)) if not keeper else ((-0.335, 0.012), (-0.20, 0.0135)):
        a0 = half(np.array(y)) - 0.06; an = np.linspace(a0, 2 * np.pi - a0, 15); r = np.interp(np.abs(an - np.pi), [0, np.pi - a0], [0.070 if y > -0.3 else 0.052, leg(y) + 0.004]); straps.append(sweep(np.stack([r * np.sin(an), 0 * an + y, r * np.cos(an) * np.where(np.cos(an) < 0, 1.0, 1.0)], 1), 0, 4, flat=(w, 0.0016), up=np.stack([np.sin(an), 0 * an, np.cos(an)], 1)))
    if PLAIN: return {'white': front, 'roll': bind, 'dark': inside, 'accent': join(*straps)}         # the rest is painted on
    # a stripe down each side and the maker's flash: thin panels lying on the face
    def patch(u0, u1, v0, v1, n=6, m=14, lift=0.0010, skew=0.0): Uu, Vv = np.meshgrid(np.linspace(0, 1, n), np.linspace(0, 1, m)); uu = u0 + (u1 - u0) * Uu + skew * (Vv - 0.5); vv = v0 + (v1 - v0) * Vv; Pp = surf(uu, vv); e = 1e-3; a = surf(uu + e, vv) - surf(uu - e, vv); b = surf(uu, vv + e) - surf(uu, vv - e); Nn = np.cross(a, b); Nn /= np.linalg.norm(Nn, axis=-1, keepdims=True); Nn *= np.sign((Nn * (Pp * [1, 0, 1])).sum(-1, keepdims=True).mean()); return grid(Pp + Nn * lift, Nn)
    acc = [patch(0.055, 0.115, 0.05, 0.54, 4, 16), patch(0.885, 0.945, 0.05, 0.54, 4, 16)] + ([patch(0.10, 0.90, 0.905, 0.945, 26, 3)] if not keeper else [])
    m = patch(0.30, 0.70, 0.835, 0.892, 12, 4) if not keeper else patch(0.32, 0.68, 0.885, 0.950, 12, 4); gu = np.stack(np.meshgrid(np.linspace(0, 1, 12), np.linspace(0, 1, 4)), -1).reshape(-1, 2)
    return {'white': join(front, bind), 'dark': inside, 'accent': join(*acc, *straps), 'mark': (*m, gu)}
def shoe():
    ax = nrm((J['LeftToeBase'] - J['LeftFoot']) * [1, 0, 1]); hd = np.arctan2(ax[0], ax[2]) + 0.05; c, s = np.cos(hd), np.sin(hd); R = np.array([[c, 0, s], [0, 1, 0], [-s, 0, c]]); O_ = np.array([J['LeftFoot'][0], 0, J['LeftFoot'][2]])       # shoe frame: z along the foot, x out
    to = lambda p: (p - O_) @ R; fro = lambda v: v @ R.T + O_
    ZH, ZT = -0.078, 0.222; hw = lambda z: np.interp(z, [ZH, -0.066, -0.045, -0.01, 0.05, 0.10, 0.150, 0.185, 0.208, ZT], [0.006, 0.0245, 0.0345, 0.0370, 0.0365, 0.0430, 0.0500, 0.0475, 0.0375, 0.010]); mid = lambda z: np.interp(z, [ZH, 0.0, 0.08, 0.15, ZT], [0.000, 0.000, 0.0, 0.004, 0.000]); toe = lambda z: 0.016 * np.clip((z - 0.150) / 0.07, 0, 1) ** 2 + 0.005 * np.clip((-0.045 - z) / 0.03, 0, 1) ** 2
    hgt = lambda z: np.interp(z, [ZH, -0.060, -0.02, 0.03, 0.065, 0.11, 0.16, 0.20, ZT], [0.062, 0.100, 0.112, 0.110, 0.096, 0.079, 0.066, 0.056, 0.040])
    def upper(q): x, y, z = q[..., 0] - mid(q[..., 2]), q[..., 1] - 0.010, q[..., 2]; w, H = hw(z) - 0.0025, hgt(z); k = np.sqrt((np.abs(x) / np.maximum(w * np.where(y > 0, 1 - np.interp(z, [-0.02, 0.05], [0.06, 0.30]) * np.clip(y / H, 0, 1) ** 1.6, 1), 1e-4)) ** 2.5 + (np.clip(y, 0, None) / np.maximum(H, 1e-4)) ** 2.5 + 1e-9); d = (k ** 0.8 - 1) * np.minimum(w, H * 0.6); d = np.maximum(d, np.maximum(ZH + 0.004 - z, z - ZT + 0.004)); return smax(d, -y, 0.002)
    collar_ = lambda q: ell(q, (0, 0.130, -0.014), (0.0345, 0.036, 0.052))
    up_ = lambda p: smax(upper(to(p)), -collar_(to(p)), 0.005); LO, HI = fro(np.array([[-0.07, 0, -0.10], [0.07, 0.13, 0.24], [-0.07, 0.13, 0.24], [0.07, 0, -0.10]])).min(0), fro(np.array([[-0.07, 0, -0.10], [0.07, 0.13, 0.24], [-0.07, 0.13, 0.24], [0.07, 0, -0.10]])).max(0); LO[1] = -0.02
    U_ = carve(up_, LO, HI, 0.0026, 1500)
    rim = carve(lambda p: smax(np.sqrt(up_(p) ** 2 + collar_(to(p)) ** 2) - 0.0052, 0.060 - to(p)[..., 1], 0.002), LO, HI + A(0, 0.03, 0), 0.0026, 520)                  # the padded top line
    tongue = carve(lambda p: ell(to(p) @ np.array([[1, 0, 0], [0, 0.80, 0.60], [0, -0.60, 0.80]]).T, (0, 0.80 * 0.106 - 0.60 * 0.044, 0.60 * 0.106 + 0.80 * 0.044), (0.0205, 0.0330, 0.0050)), LO, HI + A(0, 0.03, 0), 0.0026, 260)
    def last(p, lo, hi, out): q = to(p); x, y, z = q[..., 0] - mid(q[..., 2]), q[..., 1], q[..., 2]; w = hw(z) + out; b = toe(z); d = np.maximum(np.maximum(np.abs(x) - w, np.maximum(ZH - out - z, z - ZT - out)), np.maximum(b + lo - y, y - b - hi(z))); return d
    S = carve(lambda p: smax(last(p, 0.0, lambda z: 0 * z + 0.0095, 0.0042), -9 + 0 * p[..., 0], 0.001), LO, HI, 0.0026, 700)
    guard = carve(lambda p: smax(smax(np.maximum(up_(p) - 0.0034, -(up_(p) + 0.001)), to(p)[..., 1] - (0.026 + 0.022 * np.clip((to(p)[..., 2] - 0.176) / 0.030, 0, 1) ** 0.7), 0.0015), 0.160 - to(p)[..., 2], 0.002), LO, HI, 0.0024, 560)       # the rubber over his toes
    M_ = carve(lambda p: last(p, 0.0085, lambda z: np.interp(z, [ZH, -0.03, 0.05, 0.12, ZT], [0.030, 0.027, 0.024, 0.021, 0.021]), 0.0034), LO, HI, 0.0026, 800)
    def flash(p): q = to(p); x, y, z = q[..., 0], q[..., 1], q[..., 2]; d = np.maximum(up_(p) - 0.0030, -(up_(p) + 0.001)); s1 = np.abs((z - 0.050) + (y - 0.05) * 0.85) - 0.0080; s2 = np.abs((z - 0.078) + (y - 0.05) * 0.85) - 0.0080; side = np.maximum(np.minimum(s1, s2), 0.016 - np.abs(x)); heel = np.maximum(z + 0.052, np.maximum(0.045 - y, np.abs(x) - 0.017)); return np.maximum(np.maximum(d, np.minimum(side, heel)), np.maximum(y - 0.082, 0.030 - y))
    Fl = carve(flash, LO, HI, 0.0020, 1000)
    # his sock: the ankle itself, a few millimetres prouder
    F4 = B_['faces']; k = (BP[F4 % len(BP)][:, :, 0] > 0).all(1) & (BP[F4 % len(BP)][:, :, 1] < 0.215).all(1) & (BP[F4 % len(BP)][:, :, 1] > 0.066).all(1) & (F4 < len(BP)).all(1); F4 = F4[k]; F4 = F4[(to(BP)[F4][:, :, 2] < 0.055).all(1)]; F3 = np.concatenate([F4[:, [0, 1, 2]], F4[:, [0, 2, 3]]]); ids, fi = np.unique(F3, return_inverse=True); fi = fi.reshape(F3.shape); v = BP[ids]; n = np.zeros_like(v); fn = np.cross(v[fi[:, 1]] - v[fi[:, 0]], v[fi[:, 2]] - v[fi[:, 0]])
    for i in range(3): np.add.at(n, fi[:, i], fn)
    n /= np.linalg.norm(n, axis=1, keepdims=True); v = v + n * 0.0032; q = to(v); q0 = np.array([0, 0, -0.014]); t = np.clip((0.122 - q[:, 1]) / 0.022, 0, 1)[:, None] * 0.30; q[:, [0, 2]] += (q0[[0, 2]] - q[:, [0, 2]]) * t; sock = (fro(q), n, fi)
    lace = []
    for i, z in enumerate(np.linspace(0.066, 0.122, 5)):
        for sg in (1, -1): P = np.stack([np.linspace(-0.017, 0.017, 7) * sg, np.zeros(7), z + np.linspace(-0.006, 0.006, 7)], 1); P[:, 1] = 0.12; 
        q = fro(P)
        for _ in range(30): q = q - np.array([0, 1.0, 0]) * np.clip(up_(q), -0.004, 0.004)[:, None]
        lace.append(sweep(q + np.array([0, 0.0016, 0]), 0, 4, flat=(0.0026, 0.0014)))
    studs = [sweep(fro(np.array([[x, 0.006 + toe(np.array(z)), z], [x, -0.0045 + toe(np.array(z)), z]])), 0.0042, 5, up=(1, 0, 0)) for x, z in ((0.022, 0.13), (-0.022, 0.125), (0.026, 0.165), (-0.018, 0.165), (0.004, 0.192), (0.017, -0.045), (-0.017, -0.045))]
    return {'white': join(U_, rim, tongue, M_, *lace), 'sole': join(S, guard), 'accent': Fl, 'steel': join(*studs), 'roll': sock}
if __name__ == '__main__':
    import stage, time; from PIL import Image; t0 = time.time(); X = dict(batting=batting(), keeping=keeping(), pads=pads(), shoe=shoe()); print({k: {m: len(p[2]) for m, p in g.items()} for k, g in X.items()}, round(time.time() - t0, 1), 's')
    C = dict(mark=((0.05, 0.3, 0.2), 0.5), white=((0.78, 0.77, 0.73), 0.6), roll=((0.82, 0.81, 0.77), 0.6), accent=((0.02, 0.22, 0.10), 0.6), palm=((0.75, 0.32, 0.05), 0.7), dark=((0.05, 0.05, 0.055), 0.9), sole=((0.16, 0.18, 0.21), 0.6), steel=((0.5, 0.5, 0.52), 0.3)); f = B_['faces']; ims = []
    hc = (Wr + M1) / 2; q = f[(B_['P'][f][:, :, 0] > 0.28).all(1) & (B_['P'][f][:, :, 1] < 1.25).all(1) & (B_['P'][f][:, :, 1] > 0.85).all(1)]; arm = dict(v=B_['P'], f=q, color=(0.36, 0.19, 0.12), rough=0.5)
    for k, at, sz, extra in (('batting', hc, 0.30, [arm]), ('keeping', hc, 0.36, [arm]), ('pads', (0, -0.09, 0.03), 0.70, []), ('shoe', (0.20, 0.06, 0.09), 0.36, [])):
        stage.render(f'/tmp/g{k}.jpg', extra + [dict(v=p[0], f=p[2], color=C[m][0], rough=C[m][1]) for m, p in X[k].items()], views='front,side,back,bq' if k != 'shoe' else 'q,side,l,bq', w=420, h=420, spp=20, at=tuple(at), size=sz, ground=False); ims.append(Image.open(f'/tmp/g{k}.jpg'))
    o = Image.new('RGB', (ims[0].width, sum(i.height for i in ims))); y = 0
    for i in ims: o.paste(i, (0, y)); y += i.height
    o.save('v_gear.jpg', quality=90)
