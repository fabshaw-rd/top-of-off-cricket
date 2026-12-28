"""Batting gloves, made round the player's own hand (rest pose, metres): fat stitched rolls over the back of every finger, a quilted panel over the back of the hand, a guard on the thumb, soft
leather inside, a towelling cuff with a strap in the side's colour. Two versions, near and middling; from far off the old light one does. Left hand; the page mirrors it for the right.
   python3 gloves.py gear.json cloth.jpg : puts the glove into the first and its stitching into the free corners of the second (row 4, right)"""
import numpy as np, sys, json, base64, io
from scipy.ndimage import gaussian_filter as gf; from PIL import Image, ImageDraw, ImageFont
import gear_body as GB
nrm = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)
Wr, D, ACR, BACK, FA, CH = GB.Wr, GB.D, GB.ACR, GB.BACK, GB.FA, GB.CH; at = lambda a, b, c: Wr + a * D + b * ACR + c * BACK
LW, LH = 2048, 1024                                                                       # the picture's fourth row, in pixels
TILE = dict(roll=(1920, 680, 120, 60), quilt=(1920, 748, 120, 120), hide=(1920, 876, 120, 120), strap=(1030, 850, 252, 56), towel=(1030, 914, 252, 56))
NAMES = ['LeftForeArm', 'LeftHand'] + [f'LeftHand{f}{k}' for f in CH for k in (1, 2, 3)]; BI = {n: i for i, n in enumerate(NAMES)}
sm = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, float) - a) / (b - a), 0, 1))
WHITE, PALM, ACC, SEAM, ROLL, MARK = 0, 1, 3, 4, 5, 6

class Mesh:
    def __init__(s): s.V, s.N, s.F, s.L, s.K, s.U, s.W, s.n = [], [], [], [], [], [], [], 0
    def put(s, f, us, vs, kind, light, tile, hold, uv=None, out=None, closed=False):
        """f(u, v) -> points; the grid us x vs; light(u, v); hold(u, v) -> weights; out: a point (or function) the outside faces away from"""
        U, V = np.meshgrid(us, vs); e = 1e-3; P = f(U, V); a = f(U + e, V) - f(U - e, V); b = f(U, V + e) - f(U, V - e); N = nrm(np.cross(a, b)); c = out(U, V) if callable(out) else out; sg = np.sign((N * (P - c)).sum(-1)); sg = 1 if np.median(sg) >= 0 else -1; N = N * sg
        m, n = U.shape; F = []
        for i in range(m - 1):
            for j in range(n - 1): q = i * n + j; F += [[q, q + 1, q + n + 1], [q, q + n + 1, q + n]]
        F = np.array(F); p = P.reshape(-1, 3); nn = N.reshape(-1, 3); fl = (np.cross(p[F[:, 1]] - p[F[:, 0]], p[F[:, 2]] - p[F[:, 0]]) * nn[F].mean(1)).sum(1) < 0; F[fl] = F[fl][:, [0, 2, 1]]; F = F[np.linalg.norm(np.cross(p[F[:, 1]] - p[F[:, 0]], p[F[:, 2]] - p[F[:, 0]]), axis=1) > 1e-10]
        x, y, w, h = TILE[tile]; uu, vv = uv(U, V) if uv else (U, V); s.U.append(np.stack([(x + 1 + np.clip(uu, 0, 1) * (w - 2)) / LW, (y + 1 + np.clip(vv, 0, 1) * (h - 2)) / LH], -1).reshape(-1, 2))
        s.V.append(p); s.N.append(nn); s.F.append(F + s.n); s.L.append(np.broadcast_to(light(U, V), U.shape).reshape(-1)); s.K.append(np.full(len(p), kind)); w_ = hold(U, V); s.W.append(np.broadcast_to(w_, U.shape + (len(NAMES),)).reshape(-1, len(NAMES))); s.n += len(p)
    def done(s): return dict(v=np.vstack(s.V), n=np.vstack(s.N), f=np.vstack(s.F), l=np.concatenate(s.L), k=np.concatenate(s.K), u=np.vstack(s.U), w=np.vstack(s.W))

class Finger:
    """the line down the middle of a finger, smoothed at the joints, and what holds each point of it"""
    def __init__(s, f, reach=0.0):
        c = CH[f]; s.f = f; L = [np.linalg.norm(c[i + 1] - c[i]) for i in range(3)]; s.j = np.r_[0, np.cumsum(L)]; s.len = s.j[3] + 0.002; t = np.arange(-0.030, s.len + 0.004, 0.0005); d0, d3 = nrm(c[1] - c[0]), nrm(c[3] - c[2])
        if f != 'Thumb': d0 = nrm(d0 * 0.5 + D * 0.5)
        P = np.stack([np.interp(t, s.j, [q[k] for q in c]) for k in range(3)], 1); P[t < 0] = c[0] + t[t < 0][:, None] * d0; P[t > s.j[3]] = c[3] + (t[t > s.j[3]] - s.j[3])[:, None] * d3; P = gf(P, (9, 0), mode='nearest'); s.t, s.P = t, P; s.T = nrm(np.gradient(P, axis=0))
        up = BACK if f != 'Thumb' else nrm(BACK * 0.80 + ACR * 0.75); s.B = nrm(up - s.T * (s.T @ up)[:, None]); s.S = np.cross(s.T, s.B)
    def at(s, x): return [np.stack([np.interp(x, s.t, Q[:, k]) for k in range(3)], -1) for Q in (s.P, s.T, s.B, s.S)]
    def hold(s, x):
        x = np.asarray(x, float); w = np.zeros(x.shape + (len(NAMES),)); a = sm(-0.010, 0.010, x) if s.f != 'Thumb' else sm(-0.016, 0.012, x); b, c = sm(s.j[1] - 0.008, s.j[1] + 0.008, x), sm(s.j[2] - 0.007, s.j[2] + 0.007, x); w[..., BI['LeftHand']] = 1 - a
        for k, q in ((1, a * (1 - b)), (2, a * b * (1 - c)), (3, a * b * c)): w[..., BI[f'LeftHand{s.f}{k}']] = q
        return w

def glove(near=True):
    M = Mesh(); dg = np.radians
    for f in CH:
        F = Finger(f); th = f == 'Thumb'; r = dict(Thumb=0.0122, Index=0.0108, Middle=0.0110, Ring=0.0106, Pinky=0.0094)[f]; tip = F.len; s0 = -0.026 if th else -0.016
        # the finger itself: soft leather, rounder at the tip
        def body(u, v): s = s0 + (tip - s0) * v; P, T, B, S = F.at(np.minimum(s, tip)); a = (u - 0.5) * 2 * np.pi; k = r * np.sqrt(np.clip(1 - np.clip((s - (tip - r * 1.05)) / (r * 1.05), 0, 0.9999) ** 2, 0, 1)) * np.sqrt(np.clip(1 - np.clip((s0 + 0.010 - s) / 0.010, 0, 0.9999) ** 2, 0, 1)); return P + (S * np.sin(a)[..., None] + B * (np.cos(a) * 0.96)[..., None]) * k[..., None]
        js = [(x - s0) / (tip - s0) for x in F.j[1:3]]; vs = np.unique(np.r_[0, .0028 / (tip - s0), .010 / (tip - s0), [js[0] - .10, js[0], js[0] + .10, js[1] - .09, js[1], js[1] + .09], (tip - r - s0) / (tip - s0), (tip - r * .45 - s0) / (tip - s0), (tip - r * .12 - s0) / (tip - s0), 1] if near else np.r_[0, .006 / (tip - s0), js, (tip - r - s0) / (tip - s0), 1]); vs = vs[np.r_[True, np.diff(vs) > 0.015]]; vs[-1] = 1
        M.put(body, np.linspace(0, 1, 11 if near else 7), vs, PALM, lambda u, v: 0.80 - 0.22 * np.abs(np.sin((u - 0.5) * 2 * np.pi)) + 0.12 * v, 'hide', lambda u, v: F.hold(s0 + (tip - s0) * v), uv=lambda u, v: (u, v), out=lambda u, v: F.at(s0 + (tip - s0) * v)[0])
        # the rolls: sausages of foam sewn across it, one over each joint, the last one a cap for the tip
        a0, a1 = (0.012, tip - 0.0075) if th else (0.0095, tip - 0.0075); n = dict(Thumb=5, Index=5, Middle=6, Ring=5, Pinky=4)[f] if near else dict(Thumb=4, Index=4, Middle=4, Ring=4, Pinky=3)[f]; mid = np.linspace(a0, a1, n); half = (a1 - a0) / (n - 1) * 0.53; wide = (0.0136 if th else 0.0104 if f == 'Pinky' else 0.0120); high = 0.0168 if not th else 0.0176
        if not near:
            n = dict(Thumb=4, Index=4, Middle=5, Ring=4, Pinky=3)[f]; span = dg(135 if th else 105); b0, b1 = a0 - 0.006, tip + 0.0015
            def strip(u, v): s = b0 + (b1 - b0) * np.clip(v, 0, 1); a = (u - 0.5) * 2 * span; P, T, B, S = F.at(np.minimum(s, tip)); sw = 0.80 + 0.20 * np.abs(np.sin(np.pi * n * np.clip(v, 1e-6, 1))) ** 0.6; sw = sw * np.sqrt(np.clip(1 - np.clip((v - 0.93) / 0.07, 0, 1) ** 2 * 0.75, 0, 1)); return P + S * (np.sin(a) * wide * sw)[..., None] + B * (np.cos(a) * np.where(np.cos(a) > 0, high, high * 0.5) * sw)[..., None]
            M.put(strip, np.linspace(0, 1, 6), np.linspace(0, 1, 2 * n + 1), ROLL, lambda u, v: 0.45 + 0.55 * np.abs(np.sin(np.pi * n * v)) ** 0.6, 'roll', lambda u, v: F.hold(b0 + (b1 - b0) * v), uv=lambda u, v: (u, np.where((v * n * 2).round().astype(int) % 2 == 0, 0.02, 0.5)), out=lambda u, v: F.at(np.minimum(b0 + (b1 - b0) * v, tip))[0]); continue
        for i, c in enumerate(mid):
            last = i == n - 1; hw = half * (1.08 if last else 1); H = high * (0.93 if last else 1.0) * (0.92 if f == 'Pinky' else 1); span = dg(142 if th else 114)
            def roll(u, v, c=c, hw=hw, H=H, last=last):
                a = (u - 0.5) * 2 * span; q = (v - 0.5) * np.pi * 1.04; P, T, B, S = F.at(np.full(np.shape(u), c)); ends = np.sqrt(np.clip(1 - np.clip((np.abs(u - 0.5) * 2 - 0.68) / 0.32, 0, 1) ** 2.4, 0, 1)); h = 0.0062 * ends; base = 0.0100 * 0.94
                rx, ry = wide - 0.0052, H - 0.0062; cx = np.sin(a) * rx; cy = np.cos(a) * ry * np.where(np.cos(a) > 0, 1, 0.55); fat = h * np.maximum(np.cos(q), 0) ** 0.60; nx, ny = np.sin(a) / np.sqrt(np.sin(a) ** 2 + np.cos(a) ** 2), np.cos(a); al = hw * np.sin(q) * (0.70 + 0.30 * ends) * (1 + (0.30 if last else 0) * (v > 0.5)); shut = 1 - (0.85 if last else 0) * sm(0.5, 1, v); cx, cy = cx * shut, cy * shut
                return P + S * (cx + nx * fat)[..., None] + B * (cy + ny * fat)[..., None] + T * al[..., None]
            M.put(roll, np.linspace(0, 1, 9 if near else 5), np.array([0, .16, .5, .84, 1]), ROLL, lambda u, v: 0.30 + 0.70 * np.sin(np.clip(v, 0.0, 1.0) * np.pi) ** 0.55 * (1 - 0.35 * sm(0.72, 1, np.abs(u - .5) * 2)), 'roll', lambda u, v, c=c: F.hold(np.full(np.shape(u), c)), out=lambda u, v, c=c: F.at(np.full(np.shape(u), c))[0])
    # the hand: a flat box with round sides, as wide as the knuckles, its far end where each finger begins
    kn = [CH[f][0] for f in ('Pinky', 'Ring', 'Middle', 'Index')]; kb = np.array([(k - Wr) @ ACR for k in kn]); ka = np.array([(k - Wr) @ D for k in kn]); kc = np.array([(k - Wr) @ BACK for k in kn]); lo, hi = kb[0] - 0.0135, kb[-1] + 0.0125
    end = lambda b: np.interp(b, kb, ka); lift = lambda b: np.interp(b, kb, kc)
    def across(w, v): return lo * (0.72 + 0.28 * v) - 0.006 * (1 - v) + (w * 0.5 + 0.5) * ((hi - lo) - (1 - v) * 0.028)                      # w -1 (little finger) .. 1; v 0 wrist .. 1 knuckles
    thick = lambda v: 0.0165 + 0.0015 * np.sin(np.pi * np.clip(v, 0, 1)) - 0.0030 * sm(0.7, 1, v)
    def hand(u, v):
        a = (u - 0.5) * 2 * np.pi; w = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.62; q = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.62; shut = np.sqrt(np.clip(1 - np.clip((v - 0.90) / 0.10, 0, 0.9999) ** 2, 0, 1)); b = across(w, np.clip(v, 0, 1)); al = -0.012 + v * (end(b) + 0.012 + 0.004 - 0.010 * np.abs(w) ** 5); c = q * thick(v) * shut * np.where(q < 0, np.interp(v, [0, .12, .38, 1], [1.0, 0.92, 0.42, 0.40]), 0.86) + lift(b) * v; return at(0, 0, 0) + al[..., None] * D + b[..., None] * ACR + c[..., None] * BACK
    hold_hand = lambda al: (lambda t: np.stack([1 - t, t] + [0 * t] * (len(NAMES) - 2), -1))(sm(-0.016, 0.012, al))
    M.put(hand, np.linspace(0, 1, 17 if near else 11), np.array([0, .12, .35, .6, .8, .9, .96, 1.0]) if near else np.array([0, .3, .7, .92, 1.0]), PALM, lambda u, v: 0.86 - 0.16 * v, 'hide', lambda u, v: hold_hand(-0.012 + v * 0.12), out=lambda u, v: at(0, 0, 0) + (v * 0.105)[..., None] * D + (np.zeros_like(v) + (lo + hi) / 2)[..., None] * ACR)
    # over the back of it: a quilt, four across (one to a finger) and three down, the row at the knuckles the fattest
    cols, rows = 4, 3; cut = np.array([0, .16, .5, .84]); us = np.r_[np.concatenate([(i + cut) / cols for i in range(cols)]), 1] if near else np.array([0, .125, .375, .625, .875, 1]); vs = np.r_[np.concatenate([(i + cut) / rows for i in range(rows)]), .982, 1] if near else np.array([0, 1 / 6, .5, 5 / 6, 1])
    edges = np.array([0, .30, .62, 1.0])
    def quilt(u, v):
        fu, fv = np.clip(u, 0, 1) * cols % 1.0000001, np.clip(v, 0, 1) * rows % 1.0000001; row = np.minimum(np.floor(np.clip(v, 0, .99999) * rows), rows - 1); puff = (np.clip(1 - np.abs(2 * fu - 1) ** 3.2, 0, 1) * np.clip(1 - np.abs(2 * fv - 1) ** 2.8, 0, 1)) ** 0.5; vv = 0.06 + 0.95 * np.interp(v, np.linspace(0, 1, rows + 1), edges); w = (u - 0.5) * 2; b = across(w * 1.015, np.clip(vv, 0, 1))
        al = -0.004 + vv * (end(b) + 0.004 + 0.003) - 0.010 * np.abs(w) ** 5 * v; round_ = 0.0080 * np.abs(w) ** 3.2 + np.maximum(np.maximum(0.0115 * sm(0.90, 1, np.abs(w)), 0.017 * sm(0.965, 1, v) * (1 - 0.7 * np.abs(w) ** 4)), 0.006 * sm(0.05, 0, v)); c = thick(vv) * 0.93 + 0.0012 + puff * np.choose(row.astype(int), [0.0072, 0.0082, 0.0100]) - round_ + lift(b) * vv; return at(0, 0, 0) + al[..., None] * D + b[..., None] * ACR + c[..., None] * BACK
    M.put(quilt, us, vs, ROLL, lambda u, v: 0.42 + 0.58 * (np.clip(np.minimum(u * cols % 1, 1 - u * cols % 1), 0, .2) / .2 * np.clip(np.minimum(v * rows % 1, 1 - v * rows % 1), 0, .2) / .2) ** 0.5, 'quilt', lambda u, v: hold_hand(0.02 + 0 * v), uv=lambda u, v: (1 - np.abs(((u * cols) % 2) - 1), 1 - np.abs(((v * rows) % 2) - 1)), out=lambda u, v: at(0.06, 0.02, -0.05))
    # the cuff: towelling round the wrist and a hand's breadth up the arm, a strap over it, a rolled edge
    b_ = nrm(BACK - FA * (BACK @ FA)); s_ = np.cross(FA, b_); flat = 1.16
    def ring(rad, a, al): bend = sm(0.03, -0.012, al)[..., None]; c = Wr + al[..., None] * FA + bend * (D * 0 - FA * 0); return c + (s_ * (np.sin(a) * flat)[..., None] + b_ * np.cos(a)[..., None]) * rad[..., None]
    rad = lambda al: np.interp(al, [-0.022, 0.0, 0.02, 0.05, 0.080], [0.0275, 0.0325, 0.0345, 0.0375, 0.0405]); hc = lambda u, al: hold_hand(-al - 0.002)
    na = 17 if near else 9
    M.put(lambda u, v: ring(rad(-0.022 + v * 0.100), (u - .5) * 2 * np.pi, -0.022 + v * 0.100), np.linspace(0, 1, na), np.linspace(0, 1, 7 if near else 4), WHITE, lambda u, v: 0.70 + 0.25 * v, 'towel', lambda u, v: hc(u, -0.022 + v * 0.100), uv=lambda u, v: (u, v), out=lambda u, v: Wr + (-0.022 + v * 0.100)[..., None] * FA)
    M.put(lambda u, v: ring(rad(0.020 + v * 0.032) + 0.0030 * np.sin(np.clip(v, 0, 1) * np.pi) ** 0.35 + 0.0006, (u - .5) * 2 * np.pi, 0.020 + v * 0.032), np.linspace(0, 1, na), np.array([0, .10, .5, .90, 1]) if near else np.array([0, .5, 1]), MARK, lambda u, v: 0.95 + 0 * u, 'strap', lambda u, v: hc(u, 0.020 + v * 0.032), uv=lambda u, v: (u, 1 - v), out=lambda u, v: Wr + (0.020 + v * 0.032)[..., None] * FA)
    if near: M.put(lambda u, v: ring(rad(0.078 + 0 * v) + 0.0026 * np.cos((v - .5) * 2 * np.pi) - 0.0004, (u - .5) * 2 * np.pi, 0.078 + 0.0032 * np.sin((v - .5) * 2 * np.pi)), np.linspace(0, 1, na), np.linspace(0, 1, 6), ACC, lambda u, v: 0.9 + 0 * u, 'hide', lambda u, v: hc(u, 0.078 + 0 * v), out=lambda u, v: ring(rad(0.078 + 0 * v), (u - .5) * 2 * np.pi, 0.078 + 0 * v))
    return M.done()

# ---- the stitching: which way it leans (r, g) and how much light gets in (b)
def pictures():
    rng = np.random.default_rng(5); out = {}; noise = lambda h, w, a, b: (lambda q: q / q.std())(gf(rng.standard_normal((h, w)), (a, b), mode='reflect')); fr = lambda x: x - np.floor(x)
    def lean(h, amp, lit): gy, gx = np.gradient(gf(h, .6)); l = np.dstack([-gx * amp, gy * amp]); m = np.linalg.norm(l, axis=2, keepdims=True); l *= np.minimum(1, .8 / np.maximum(m, 1e-6)); return np.clip(np.dstack([l[..., 0] * .5 + .5, l[..., 1] * .5 + .5, lit]) * 255, 0, 255).astype(np.uint8)
    x, y, w, h = TILE['roll']; v, u = np.mgrid[0:h, 0:w]; u = (u + .5) / w; v = (v + .5) / h; e = np.minimum(v, 1 - v); puck = np.sin(u * 2 * np.pi * 15 + 1.9 * noise(h, w, 9, 6)) * np.exp(-((e - .10) / .11) ** 2); st = np.clip(np.sin(u * 2 * np.pi * 24) * 1.8 + .4, 0, 1); H = .55 * puck * (.75 + .25 * noise(h, w, 5, 9)) + .35 * noise(h, w, 2.2, 7) * np.exp(-((v - .5) / .4) ** 2) + .16 * noise(h, w, .9, .9) + 1.3 * st * np.exp(-((e - .035) / .022) ** 2); lit = 1 - .55 * np.exp(-(e / .035) ** 2) * (1 - .5 * st) - .10 * np.clip(-puck, 0, 1); out['roll'] = lean(H, .42, lit)
    x, y, w, h = TILE['quilt']; v, u = np.mgrid[0:h, 0:w]; u = (u + .5) / w; v = (v + .5) / h; eu, ev = 1 - u, 1 - v; e0 = np.minimum(np.minimum(u, 1 - u), np.minimum(v, 1 - v)); along = np.where(np.minimum(u, 1 - u) < np.minimum(v, 1 - v), v, u); puck = np.sin(along * 2 * np.pi * 9 + 1.6 * noise(h, w, 9, 9)) * np.exp(-((e0 - .055) / .05) ** 2); st = np.clip(np.sin(along * 2 * np.pi * 20) * 1.8 + .4, 0, 1); H = .8 * puck + .55 * noise(h, w, 5, 11) + .16 * noise(h, w, .9, .9) + 1.4 * st * np.exp(-((e0 - .018) / .011) ** 2); lit = 1 - .50 * np.exp(-(e0 / .020) ** 2) * (1 - .5 * st); out['quilt'] = lean(H, .42, lit)
    x, y, w, h = TILE['hide']; v, u = np.mgrid[0:h, 0:w]; u = (u + .5) / w; v = (v + .5) / h; H = .75 * noise(h, w, 2.0, 7) + .5 * noise(h, w, 9, 3) + .2 * noise(h, w, .9, .9); lit = np.ones((h, w))
    for a in (.25, .75): d = (u - a) * w; st = np.clip(np.sin(v * 2 * np.pi * 26) * 1.8 + .4, 0, 1); H += -1.6 * np.exp(-(d / 1.8) ** 2) + 1.2 * st * np.exp(-((np.abs(d) - 3.2) / 1.1) ** 2); lit -= .40 * np.exp(-(d / 1.9) ** 2)
    out['hide'] = lean(H, .42, lit)
    x, y, w, h = TILE['towel']; v, u = np.mgrid[0:h, 0:w]; u = (u + .5) / w; v = (v + .5) / h; H = 1.3 * np.sin(v * 2 * np.pi * 9) + .55 * noise(h, w, .8, .8); lit = .82 + .18 * np.sin(v * 2 * np.pi * 9); out['towel'] = lean(H, .34, lit)
    # the strap: here blue is not light but the maker's name, in white on the side's colour
    x, y, w, h = TILE['strap']; im = Image.new('L', (w * 4, h * 4)); f = ImageFont.truetype('/usr/share/fonts/truetype/google-fonts/ofl/firasans/FiraSans-BlackItalic.ttf', 96); dr = ImageDraw.Draw(im); dr.text((w * 2, h * 2 + 4), 'TOP OF OFF', 255, f, 'mm'); dr.rectangle((0, 26, w * 4, 34), 255); dr.rectangle((0, h * 4 - 34, w * 4, h * 4 - 26), 255); nm = np.asarray(im.resize((w, h), Image.LANCZOS), float) / 255
    v, u = np.mgrid[0:h, 0:w]; H = .5 * noise(h, w, .8, .8) + .7 * np.sin((u + v) * 1.05) * .4; l = lean(H, .30, nm); out['strap'] = l; return out

b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def pack(ms):
    V = np.vstack([m['v'] for m in ms]); s = np.abs(V).max() / 32767; J, W = [], []; C = np.vstack([np.stack([m['l'], m['k'] / 8], 1) for m in ms]); o = 0; I = []
    for m in ms:
        w = m['w']; k = np.argsort(-w, 1)[:, :4]; q = np.take_along_axis(w, k, 1); q = q / q.sum(1, keepdims=True); q8 = np.floor(q * 255).astype(int); q8[:, 0] += 255 - q8.sum(1); J.append(k); W.append(q8); I.append((m['f'] + o).astype(np.uint16)); o += len(w)
    return dict(n=int(o), s=float(s), names=NAMES, p=b64(np.round(V / s).astype(np.int16)), nr=b64(np.round(np.vstack([m['n'] for m in ms]) * 127).astype(np.int8)), c=b64(np.round(np.clip(C, 0, 1) * 255).astype(np.uint8)), uv2=b64(np.round(np.vstack([m['u'] for m in ms]) * 65535).astype(np.uint16)), j=b64(np.vstack(J).astype(np.uint8)), w=b64(np.vstack(W).astype(np.uint8)), i=b64(I[0]), l=[b64(i) for i in I[1:]])
if __name__ == '__main__':
    a, b = glove(True), glove(False); print('near', len(a['f']), 'triangles', len(a['v']), 'points; middling', len(b['f']), len(b['v'])); gear = json.load(open(sys.argv[1])); gear['glove'] = pack([a, b]); json.dump(gear, open(sys.argv[1], 'w')); print('the glove', len(json.dumps(gear['glove'])) // 1024, 'KB')
    im = Image.open(sys.argv[2]); qt, sub = im.quantization, 0; px = np.asarray(im).copy(); y0 = px.shape[0] * 3 // 4
    for k, t in pictures().items(): x, y, w, h = TILE[k]; p = np.pad(t, ((4, 4), (4, 4), (0, 0)), mode='edge'); px[y0 + y - 4:min(y0 + y + h + 4, px.shape[0]), x - 4:min(x + w + 4, px.shape[1])] = p[:min(h + 8, px.shape[0] - y0 - y + 4), :min(w + 8, px.shape[1] - x + 4)]
    Image.fromarray(px).save(sys.argv[2], 'JPEG', qtables=qt, subsampling=sub, optimize=True); import os; print('picture', os.path.getsize(sys.argv[2]) // 1024, 'KB')
