"""Only for the film of the square drive: kept as an example of what to do when a film has a bent lens, and shows no ball from two sides.

    FILM_WORK=work python3 square_cameras.py        -> work/net.npy: where its two cameras stood (A behind him, B from the side) and how their lenses bend, from what stands still in both: the
                                                       wicket, two cones, the edges and the seam of the mat, the posts of the net
    FILM_WORK=work python3 square_straight.py       work/square/%05d.jpg -> work/A, work/B: the pictures with the lens taken out of them and turned to look straight at him, and work/cams.json
    (track.js on those)
    FILM_WORK=work python3 square_pairs.py          which ball from behind and which from the side were played most alike: every pair, with the best timing for it. The third of one and the
                                                       second of the other, to some 3 cm. balls/square_drive.json is those two, and has cams.json in it"""
import os
WORK = os.environ.get('FILM_WORK', 'work')
import numpy as np, json, sys
from scipy.optimize import least_squares
from scipy.spatial.transform import Rotation as Rot
C0 = np.array([640., 360.])
def proj(c, X):
    X = np.asarray(X, float); p = Rot.from_euler('yxz', c[3:6]).apply(X.reshape(-1, 3) - c[:3]); z = np.maximum(p[:, 2], 1e-3); r = np.hypot(p[:, 0], p[:, 1]) + 1e-9; th = np.arctan2(r, p[:, 2]); d = th * (1 + c[7] * th ** 2 + c[8] * th ** 4) / r; return C0 + 1000 * np.exp(c[6]) * p[:, :2] * d[:, None], p[:, 2]
# posts: where their middle is in the picture, from the ground up
PA = dict(L1=[(392.5, 350), (391, 325), (389, 275), (387.7, 225), (387, 175), (387, 125), (387.5, 75), (387.7, 25)], L2=[(444, 319.5), (443.5, 300), (442.5, 250), (441.7, 200), (441.5, 150), (442, 100), (442.5, 75)], R1=[(778.7, 355.5), (781, 325), (784.5, 275), (786.7, 225), (788.5, 175), (790, 125), (791.5, 75), (793, 25)],
          R2=[(743, 321), (743.7, 300), (746.5, 250), (748.5, 200), (750, 150), (752, 100)], O1=[(109.5, 346), (107, 325), (102, 275), (97.5, 225), (95.7, 175), (94.2, 125), (94.7, 75)], O2=[(200.5, 318), (199.5, 300), (195.7, 250), (193.5, 200), (192.7, 150), (192.5, 100)],
          O3=[(1086, 362), (1088, 350), (1092, 325), (1095.5, 300), (1098.5, 275), (1101, 250), (1103.5, 225), (1106, 200), (1107, 175), (1108.2, 150), (1109, 125), (1110, 80)])
PB = dict(L1=[(954.7, 377), (956, 350), (958.2, 300), (961, 225), (962, 150), (960.2, 90)], L2=[(1087.5, 374), (1088.7, 350), (1091.5, 300), (1093.7, 250), (1095.5, 200), (1097, 150), (1097, 110)], R1=[(1240.5, 504), (1251, 450), (1260.7, 400), (1266.7, 350), (1271.7, 300), (1274.3, 250), (1275.7, 200), (1276, 150), (1275.3, 100), (1273, 50), (1270, 10)],
          W1=[(245.2, 384), (244, 375), (239.5, 325), (236, 275), (233.7, 225), (233.2, 175), (233, 125)], W2=[(359.5, 335), (357, 300), (354.5, 250), (353.2, 200), (353.2, 155)], W3=[(841.7, 330), (842.5, 300), (843, 250), (843.2, 200), (843, 150)])
OFF_A = [(661.7, 290), (674.2, 320), (688.6, 350), (703.1, 380), (718.5, 410), (733.8, 440), (746.3, 470), (762.3, 500), (776.1, 530), (799.3, 590), (812.7, 620), (828.0, 650), (841.4, 680), (858.1, 710)]
LEG_A = [(445.4, 375), (415.1, 405), (385.5, 435), (355.6, 465), (325.8, 495), (299.4, 525), (274.2, 555), (246.3, 585), (220.1, 615), (193.4, 645), (170.4, 675), (148.6, 705)]
OFF_B = [(292, 498.2), (352, 499.4), (412, 499.6), (472, 500.2), (532, 500.6), (592, 500), (652, 499.3), (712, 499.0), (772, 497), (832, 494.5), (892, 489.2), (952, 484.5), (1012, 479.9), (1072, 474), (1132, 467.4), (1192, 459.5)]
LEG_B = [(395, 407), (425, 406.6), (455, 407), (485, 406.9), (515, 406.4), (545, 405.7), (665, 403.2), (695, 400.9), (755, 400.4), (785, 399.8), (815, 399.3), (845, 398.4), (875, 397.1), (935, 394.5), (965, 393.4), (1025, 390.8), (1085, 389.4), (1145, 387.6), (1175, 386)]
SEAM_A = [(290, 543), (330, 546), (430, 551.5), (510, 556.5), (760, 559)]; SEAM_B = [(612.5, 443), (613.5, 470), (615, 498)]
CONE_A = [[(944, 591), (994.5, 599), (971.8, 581.8)], [(833.5, 462), (867, 464), (848.5, 453)]]; CONE_B = [[(559.5, 547), (600.5, 545), (579.7, 535.3)], [(882.5, 533.5), (921, 537.5), (902.7, 523.7)]]
ST_A = [[(398.5, 521), (414.3, 720)], [(444.5, 526), (458.2, 720)], [(499.6, 540), (504, 720)]]          # leg, middle, off stump
CAP_A = [(389, 511.5), (509, 527)]; CAP_B = [(430.5, 339), (440.5, 332.2)]; FOOT_B = [(440.5, 443.5), (446, 434.5)]       # the ends of the middle of the cap on top (leg end, off end; in B the off end is the near one)
hs = np.linspace(0, 5.5, 120); zs = np.concatenate([np.linspace(-16, -4, 60), np.linspace(-3.9, 3, 90)])
names = ['xo', 'xl', 'seam', 'c1xA', 'c1zA', 'c2xA', 'c2zA', 'c1xB', 'c1zB', 'c2xB', 'c2zB', 'capH', 'yawA', 'yawB', 'wBx', 'wBz', 'coneR', 'coneH', 'leanA', 'L1x', 'L1z', 'L2x', 'L2z', 'R1x', 'R1z']
def line(c, X):             # what of a line in the world the camera sees
    p = Rot.from_euler('yxz', c[3:6]).apply(np.asarray(X, float) - c[:3]); ok = p[:, 2] > .15; ok[ok] = np.hypot(p[ok, 0], p[ok, 1]) / p[ok, 2] < 1.7; return proj(c, np.asarray(X, float)[ok])[0]
def across(P, q, k):        # P: a line in the picture; how far q is from it, across (k: 0 -> compare x at the same y; 1 -> y at the same x)
    if len(P) < 3: return np.full(len(q), 300.)
    j = 1 - k; o = np.argsort(P[:, j]); return np.array([np.interp(a[j], P[o, j], P[o, k]) - a[k] for a in q])
def res(p, full=False):
    A, B, w = p[:9], p[9:18], p[18:]; g = dict(zip(names, w[:len(names)])); ex = w[len(names):]; R = {}
    R['offA'] = across(line(A, np.c_[0 * zs + g['xo'], 0 * zs, zs]), OFF_A, 0) / 1.5; R['legA'] = across(line(A, np.c_[0 * zs + g['xl'], 0 * zs, zs]), LEG_A, 0) / 1.5
    R['offB'] = across(line(B, np.c_[0 * zs + g['xo'], 0 * zs, zs]), OFF_B, 1) / 1.0; R['legB'] = across(line(B, np.c_[0 * zs + g['xl'], 0 * zs, zs]), LEG_B, 1) / 1.0
    xs = np.linspace(g['xl'], g['xo'], 60); S = np.c_[xs, 0 * xs, 0 * xs + g['seam']]; R['seamA'] = across(line(A, S), SEAM_A, 1) / 1.2; R['seamB'] = across(line(B, S), SEAM_B, 0) / 1.0
    for n, c, O in (('A', A, CONE_A), ('B', B, CONE_B)):
        for i in (0, 1):
            t = np.linspace(0, 2 * np.pi, 72, endpoint=False); o = np.array([g['c%dx%s' % (i + 1, n)], 0, g['c%dz%s' % (i + 1, n)]]); P = proj(c, o + g['coneR'] * np.c_[np.cos(t), 0 * t, np.sin(t)])[0]; l, r = P[P[:, 0].argmin()], P[P[:, 0].argmax()]; top = proj(c, (o + [0, g['coneH'], 0])[None])[0][0]
            R['cone%s%d' % (n, i + 1)] = np.r_[l - O[i][0], r - O[i][1], top - O[i][2]] / np.r_[.8, 2, .8, 2, .8, .8]
    u = np.array([np.cos(g['yawA']), 0, np.sin(g['yawA'])]); uB = np.array([np.cos(g['yawB']), 0, np.sin(g['yawB'])]); wB = np.array([g['wBx'], 0, g['wBz']]); y = np.linspace(.0, g['capH'], 50)
    for i, k in enumerate((-1, 0, 1)): R['stumpA%d' % i] = across(line(A, k * .097 * u + np.c_[g['leanA'] * y, y, 0 * y]), ST_A[i], 0) / 2.5
    top = lambda k: k * .119 * u + [g['leanA'] * g['capH'], g['capH'], 0]; R['capA'] = (proj(A, np.array([top(-1), top(1)]))[0] - CAP_A).ravel() / 2.5; R['capB'] = (proj(B, wB + np.array([.119 * uB, -.119 * uB]) + [0, g['capH'], 0])[0] - CAP_B).ravel() / .9; R['footB'] = (proj(B, wB + np.array([.097 * uB, -.097 * uB]) + [0, .02, 0])[0] - FOOT_B).ravel() / 1.2
    for k in ('L1', 'L2', 'R1'):
        S = np.c_[0 * hs + g[k + 'x'], hs, 0 * hs + g[k + 'z']]
        for n, c, O in (('A', A, PA), ('B', B, PB)): R[k + n] = np.r_[across(line(c, S), O[k], 0) / .8, (proj(c, S[:1])[0][0] - O[k][0])[1] / 1.2]
    e = 0
    for n, c, O, ks in (('A', A, PA, ('R2', 'O1', 'O2', 'O3')), ('B', B, PB, ('W1', 'W2', 'W3'))):
        for k in ks: S = np.c_[0 * hs + ex[e], hs, 0 * hs + ex[e + 1]]; e += 2; R[k + n] = np.r_[across(line(c, S), O[k], 0) / .8, (proj(c, S[:1])[0][0] - O[k][0])[1] / 1.2]
    R['prior'] = np.r_[(g['capH'] - .735) / .008, g['yawA'] / .15, g['yawB'] / .3, g['wBx'] / .5, g['wBz'] / .5, (g['coneR'] - .097) / .008, (g['coneH'] - .05) / .01, (A[6] - B[6]) / .06, (A[7:9] - B[7:9]) / .02, A[7:9] / .3, (A[5] - np.pi) / .1, (B[5] - np.pi) / .1, g['leanA'] / .02]
    return R if full else np.concatenate([np.nan_to_num(v, nan=50.) for v in R.values()])
if __name__ == '__main__':
    best = None; Lk = np.log(.68)
    for ca, pa in (((.3, 1.28, 1.2), .2),):
        for cb, fz in (((4.2, 1.35, -1.2), 0),):
            A0 = [*ca, .0, -pa, 0, Lk + fz, -.02, .0]; B0 = [*cb, np.pi / 2 * 1, -.12, 0, Lk + fz, -.02, .0]; best0 = None
            for ya in (np.pi, 0):          # (the camera looks along +z of its own; the bowler is at -z)
                for yb in (np.pi / 2, -np.pi / 2):
                    for sg in (1, -1):
                        a, b = list(A0), list(B0); a[3], b[3] = ya, yb; a[4] = sg * pa; b[4] = sg * .12
                        for rl in (0, np.pi):
                            a[5] = b[5] = rl or np.pi; w0 = [1.0, -1.0, -1.2, 1.5, -1, 1.5, -3, 1.5, -1, 1.5, -3, .735, 0, 0, 0, 0, .097, .05, 0, -2, -6, -2, -8, 2, -6] + [2, -8, -4, -6, -4, -8, 5, -6, -2, 1.5, -4, 1.5, -4, -6]; p = np.r_[a, b, w0]
                            if (proj(np.array(a), np.array([[0, .5, 0], [.5, 0, -1]]))[1] < 0).any() or (proj(np.array(b), np.array([[0, .5, 0], [.5, 0, -1]]))[1] < 0).any(): continue
                            u = proj(np.array(a), np.array([[0, 0, -2.], [0, 1, -2.], [.5, 0, -2]]))[0]; v = proj(np.array(b), np.array([[0, 0, -2.], [0, 1, -2.], [0, 0, -3]]))[0]
                            if not (u[1, 1] < u[0, 1] and u[2, 0] > u[0, 0] and v[1, 1] < v[0, 1] and v[2, 0] > v[0, 0]): continue
                            c = (np.minimum(np.abs(res(p)), 100) ** .5).sum()
                            if best0 is None or c < best0[0]: best0 = (c, p)
            if best0 is None: print('no start'); continue
            p = best0[1]
            for loss, sc in (('soft_l1', 20), ('soft_l1', 5), ('soft_l1', 2)): r = least_squares(res, p, loss=loss, f_scale=sc, x_scale='jac', max_nfev=150); p = r.x
            print('start', ca, cb, 'cost', round(r.cost, 1)); best = (r.cost, p) if best is None or r.cost < best[0] else best
    p = best[1]; np.save(WORK + '/net.npy', p); R = res(p, True)
    for k, v in R.items(): print('%7s rms %.2f' % (k, np.sqrt((v ** 2).mean())), np.round(v, 1).tolist() if np.abs(v).max() > 2.5 else '')
    for n, c in (('A', p[:9]), ('B', p[9:18])): print(n, 'at', np.round(c[:3], 2), 'yaw nod roll', np.round(np.degrees(c[3:6]), 1), 'lens %.0f k %.3f %.3f' % (1000 * np.exp(c[6]), *c[7:9]))
    print({k: round(float(v), 3) for k, v in zip(names, p[18:])}); print(np.round(p[18 + len(names):], 2))
