"""The cricket shirt: cut, sewn, hung. python3 shirt.py out.npz [d=0.0085]"""
import numpy as np, sys, time
from garment import *
OPT = dict(a.split('=') for a in sys.argv[2:] if '=' in a)
CW, HW, SL, CAP, CUF, LEN = 0.268, 0.264, 0.255, 0.128, 0.168, 0.720        # half chest, half hem, sleeve, height of the sleeve head, half the cuff, length
def pattern(ch=CW, hw=HW):
    A0, SH = -0.250, (0.212, -0.043)
    armF = [(ch, A0), (ch - 0.052, A0 + 0.022), (0.196, -0.145), SH]; armB = [(ch, A0), (ch - 0.046, A0 + 0.022), (0.203, -0.140), SH]
    side = [(hw, -LEN), (ch - 0.010, -0.46), (ch, A0)]; nk = 0.0665
    m = lambda p: [(-x, y) for x, y in p]; r = lambda p: p[::-1]
    front = Panel('front', [('hemF', [(-hw, -LEN), (hw, -LEN)]), ('sideL', side), ('armFL', armF), ('shL', [SH, (nk, 0)]), ('neckF', [(nk, 0), (nk * 0.86, -0.039), (0, -0.064), (-nk * 0.86, -0.039), (-nk, 0)]), ('shR', [(-nk, 0), m([SH])[0]]), ('armFR:r', r(m(armF))), ('sideR', r(m(side)))])
    back = Panel('back', [('hemB', [(-hw, -LEN - 0.012), (hw, -LEN - 0.012)]), ('sideR:r', side), ('armBR', armB), ('shR:r', [SH, (nk, 0)]), ('neckB', [(nk, 0), (nk * 0.7, -0.018), (0, -0.026), (-nk * 0.7, -0.018), (-nk, 0)]), ('shL:r', [(-nk, 0), m([SH])[0]]), ('armBL:r', r(m(armB))), ('sideL:r', r(m(side)))])
    lf, lb = length(bez(armF, 200)), length(bez(armB, 200))
    def cap(w, s): return [(w, -CAP), (w * 0.72, -CAP * 0.72), (w * 0.38, -CAP * 0.20), (0, 0)]
    def fit(l):
        a, b = 0.05, 0.40
        for _ in range(40):
            w = (a + b) / 2
            if length(bez(cap(w, 1), 200)) < l * 1.015: a = w
            else: b = w
        return w
    wf, wb = fit(lf), fit(lb); print('sleeve half widths', round(wf, 3), round(wb, 3), 'armhole', round(lf + lb, 3))
    capF, capB = cap(wf, 1), cap(wb, 1); u = lambda w: [(CUF, -SL), (w, -CAP)]
    wm = (wf + wb) / 2
    sl = Panel('sleeveL', [('cuffL', [(-CUF, -SL), (CUF, -SL)]), ('undL', u(wb)), ('armBL', capB), ('armFL:r', r(m(capF))), ('undL:r', r(m(u(wf))))])
    sr = Panel('sleeveR', [('cuffR', [(-CUF, -SL), (CUF, -SL)]), ('undR', u(wf)), ('armFR', capF), ('armBR:r', r(m(capB))), ('undR:r', r(m(u(wb))))])
    return [front, back, sl, sr], wm
STITCH = {'sideL', 'sideR', 'shL', 'shR', 'armFL', 'armFR', 'armBL', 'armBR', 'undL', 'undR'}
def wrap(S, J, wm, Y0=1.553):
    f, pid = S['flat'], S['pid']; X = np.zeros((len(f), 3)); x, y = f[:, 0], f[:, 1]; t = np.clip((y + 0.25) / 0.25, 0, 1); a, bz, zc = 0.205, 0.185, 0.022
    s = x / 0.282 * np.pi / 2; fr = pid < 2; sg = np.where(pid == 0, 1, -1); X[:, 0] = sg * ((a * np.sin(np.clip(s, -np.pi / 2, np.pi / 2))) * (1 - t) + x * t); X[:, 1] = Y0 + y + 0.012; X[:, 2] = zc * (1 - t) + 0.004 * t + sg * bz * np.cos(np.clip(s, -1.55, 1.55)) * np.sqrt(np.clip(1 - t ** 2, 0, 1))
    for k, side, q in ((2, 'Left', 1), (3, 'Right', -1)):
        A, E = J[side + 'Arm'], J[side + 'ForeArm']; ax = (E - A) / np.linalg.norm(E - A); up = np.array([0, 1.0, 0]); up -= ax * up.dot(ax); up /= np.linalg.norm(up); bk = np.array([0, 0, -1.0]) * q; on = pid == k; d = -y[on]; w = np.where(d > CAP, wm + (CUF - wm) * (d - CAP) / (SL - CAP), wm); ph = x[on] / w * np.pi; r = w / np.pi * 1.12
        X[on] = A + ax * (d - 0.012)[:, None] + up * (np.cos(ph) * r)[:, None] + bk * (np.sin(ph) * r)[:, None]
    Y = np.zeros((S['n'], 3)); c = np.zeros(S['n']); np.add.at(Y, S['inv'], X); np.add.at(c, S['inv'], 1); return Y / c[:, None]
def hang(d=0.0085, person=None, verbose=True, ch=CW, hw=HW, arms=(78, 26)):
    t0 = time.time(); pn, wm = pattern(ch, hw); parts = mesh(pn, d); S = sew(parts, pn, STITCH); base = mh.Base(BD.DATA); person = person or {}
    B = [BD.make(arms=a, base=base, **person) for a in np.linspace(arms[0], arms[1], 13)]; F = base.faces[base.face_group == 'body']; G_ = Body((-0.62, 0.70, -0.24), (0.62, 1.66, 0.30)); C = Cloth(S, wrap(S, B[0]['J'], wm)); print('points', S['n'], 'triangles', len(S['Tw']), 'cut', round(time.time() - t0, 1))
    for b_ in B:                                                                       # his trousers are under it
        nn = vnorm(b_['P'], tris(F)); yy = b_['P'][:, 1]; tor = 1 - sum(b_['W'][:, i] for i, n in enumerate(b_['order']) if 'Arm' in n or 'Hand' in n); b_['Q'] = b_['P'] + nn * (0.014 * np.clip((1.08 - yy) / 0.05, 0, 1) * np.clip(tor, 0, 1))[:, None]
    g = G_.grid(B[0]['Q'], F); C.run(G_, g, g, 0.25, damp=0.97, grav=2, selfr=0, thick=0.005); C.run(G_, g, g, 0.45, damp=0.992, selfr=0.006); print('sewn', round(time.time() - t0, 1), 'stretch', strain(C))
    for i in range(1, len(B)): h = G_.grid(B[i]['Q'], F); C.run(G_, g, h, 0.11, damp=0.996); g = h
    C.run(G_, g, g, 0.9, damp=0.996); C.run(G_, g, g, 0.5, damp=0.98); print('hung', round(time.time() - t0, 1), 'stretch', strain(C)); return S, C, B[-1], pn, parts
def strain(C): l = np.linalg.norm(C.x[C.e[:, 0]] - C.x[C.e[:, 1]], axis=1) / C.l0; return np.round(np.percentile(l, [1, 50, 99, 100]), 3).tolist()
if __name__ == '__main__':
    S, C, b, pn, parts = hang(float(OPT.get('d', 0.0085))); F = b['base'].faces[b['base'].face_group == 'body']
    np.savez(sys.argv[1], x=C.x, T=S['Tw'], flat=S['flat'], pid=S['pid'], inv=S['inv'], P=b['P'], faces=F)
    import stage
    stage.render('v_shirt.jpg', [dict(v=b['P'], f=F, color=(0.30, 0.15, 0.09), rough=0.5), dict(v=C.x, f=S['Tw'], color=(0.02, 0.16, 0.07), rough=0.85, sheen=0.2)], views='front,q,side,back', w=440, h=560, spp=20, at=(0, 1.2, 0), size=0.95)
