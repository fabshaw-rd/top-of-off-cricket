"""Cricket trousers: a front and a back to each leg, sewn at the outside, the inside and the seat. python3 trousers.py out.npz [d=]"""
import numpy as np, sys, time
from garment import *
OPT = dict(a.split('=') for a in sys.argv[2:] if '=' in a)
# measures: y = 0 at the waist (1.045 off the ground), crotch depth, inside leg, half widths
Y0 = 1.050
def pattern(waist=0.405, hip=0.505, thigh=0.300, knee=0.215, ankle=0.178, rise=0.262, leg=0.985):
    # one leg's front and back, laid with the outside seam to one side and the seat curve to the other. x is out from the middle of the body
    wq, hq = waist / 2, hip / 2 + 0.004
    def piece(name, seat, out, ins, sgn, seatin, extra):
        # points going round from the outside of the hem; x>0 is the outside of the leg
        c = 0.115 if False else 0
        o = [(knee / 2 * 0 + ankle / 2 + 0.098, -leg), (knee / 2 + 0.106, -0.52), (hq - 0.004, -0.20), (hq * 0.985, -0.12), (wq + 0.004, 0)]
        s = [(0, extra), (seatin * 0.1, -0.09), (-seatin * 0.12, -0.175), (-seatin, -rise)]
        i = [(-seatin, -rise), (0.098 - knee / 2 - 0.002, -0.52), (0.098 - ankle / 2, -leg)]
        return o, s, i
    out = []
    for side, sg in (('L', 1), ('R', -1)):
        for fb, seatin, extra in (('F', 0.040, 0.0), ('B', 0.075, 0.018)):
            o, s, i = piece(fb, None, 'out' + side, 'ins' + side, sg, seatin, extra)
            # seen from outside: a front of the left leg has the wearer's left (out) to the viewer's right
            right = (sg > 0) == (fb == 'F'); hem = [i[-1], o[0]]
            E_ = [('hem' + side + fb, hem), ('out' + side, o), ('w' + side + fb, [o[-1], s[0]]), ('seat' + fb + ':r', s), ('ins' + side + ':r', i)]
            if not right:
                f = lambda p: [(-x, y) for x, y in p][::-1]; E_ = [('hem' + side + fb, f(hem)), ('ins' + side, f(i)), ('seat' + fb, f(s)), ('w' + side + fb, f(E_[2][1])), ('out' + side + ':r', f(o))]
            out.append(Panel(side + fb, E_))
    return out
STITCH = {'outL', 'outR', 'insL', 'insR', 'seatF', 'seatB'}
def wrap(S, J, pn):
    f, pid = S['flat'], S['pid']; X = np.zeros((len(f), 3))
    for k, p in enumerate(pn):
        side, fb = p.name; sg = 1 if side == 'L' else -1; on = pid == k; right = (sg > 0) == (fb == 'F'); x = f[on, 0] * (1 if right else -1); y = f[on, 1]; leg = np.clip((-y - 0.20) / 0.10, 0, 1); Y = Y0 + y
        hipj, kn, an = J['LeftUpLeg'], J['LeftLeg'], J['LeftFoot']; cx = np.interp(Y, [an[1], kn[1], hipj[1]], [an[0], kn[0], hipj[0]]); cz = np.interp(Y, [an[1], kn[1], hipj[1], 1.05], [an[2] + 0.004, kn[2], hipj[2] + 0.02, 0.03])
        # above the fork: round the hips; below: a tube round each leg
        a = np.clip(x / 0.256, -0.3, 1) * np.pi / 2; q = 1 if fb == 'F' else -1; U = np.stack([0.205 * np.sin(a), 0 * a, q * 0.155 * np.cos(a)], 1)
        lo, hi = np.interp(-y, [0.262, 0.52, 0.985], [-0.04 if fb == 'F' else -0.075, 0.098 - 0.1095, 0.098 - 0.089]), np.interp(-y, [0.20, 0.52, 0.985], [0.2525, 0.2135, 0.187]); t = np.clip((x - lo) / (hi - lo), 0, 1); r = (hi - lo) / np.pi * 1.12; ph = (t - 0.5) * np.pi
        V = np.stack([cx + r * np.sin(ph), 0 * ph, q * r * np.cos(ph)], 1); P_ = U * (1 - leg)[:, None] + V * leg[:, None]; X[on] = np.stack([sg * P_[:, 0], Y, P_[:, 2] + cz], 1)
    Z = np.zeros((S['n'], 3)); c = np.zeros(S['n']); np.add.at(Z, S['inv'], X); np.add.at(c, S['inv'], 1); return Z / c[:, None]
def hang(d=0.0095, person=None, shoes=True):
    t0 = time.time(); pn = pattern(); parts = mesh(pn, d); S = sew(parts, pn, STITCH); base = mh.Base(BD.DATA); B = BD.make(arms=26, base=base, **(person or {})); F = base.faces[base.face_group == 'body']; P = B['P'].copy(); W = B['W']; o = B['order']
    arm = sum(W[:, i] for i, n in enumerate(o) if 'Arm' in n or 'Hand' in n); P0 = P.copy(); keep = (arm[F] < 0.3).all(1); F2 = F[keep]
    # the shoe under the hem: push the foot out to a trainer's size
    G_ = Body((-0.38, -0.02, -0.26), (0.38, 1.12, 0.34)); foot = sum(W[:, i] for i, n in enumerate(o) if 'Foot' in n or 'Toe' in n); N = vnorm(P, tris(F2)); P += N * (0.013 * np.clip(foot, 0, 1))[:, None]
    x0 = wrap(S, B['J'], pn); wt = np.ones(S['n']); C = Cloth(S, x0, wt, bend=2e-4)
    fy = np.zeros(S['n']); fy[S['inv']] = S['flat'][:, 1]; near = np.clip(1 - (-(fy[C.e].mean(1)) - 0.035) / 0.05, 0, 1); C.l0 *= (1 - 0.15 * near).astype(np.float32); C.bl *= (1 - 0.15 * np.clip(1 - (-(fy[C.b].mean(1)) - 0.035) / 0.05, 0, 1)).astype(np.float32)          # elastic
    g = G_.grid(P, F2)
    # the waistband sits at the waist
    top = np.zeros(S['n'], bool); top[S['inv'][S['flat'][:, 1] > -0.022]] = True
    C.run(G_, g, g, 0.3, damp=0.96, grav=1, selfr=0, thick=0.006); q = C.x.copy(); yy = q[:, 1]; C.goal = np.ascontiguousarray(C.x.copy()); C.goal[:, 1] = x0[:, 1]; C.gk = np.where(top, 0.06, 0).astype(np.float32)
    C.run(G_, g, g, 0.8, damp=0.993, selfr=0.0065); C.goal = np.ascontiguousarray(C.x.copy()); C.goal[:, 1] = x0[:, 1]; C.run(G_, g, g, 1.4, damp=0.997); C.run(G_, g, g, 0.5, damp=0.98)
    l = np.linalg.norm(C.x[C.e[:, 0]] - C.x[C.e[:, 1]], axis=1) / C.l0; print('points', S['n'], 'hung', round(time.time() - t0, 1), 'stretch', np.round(np.percentile(l, [1, 50, 99, 100]), 3)); return S, C, B, pn, F
if __name__ == '__main__':
    S, C, b, pn, F = hang(float(OPT.get('d', 0.0095))); np.savez(sys.argv[1], x=C.x, T=S['Tw'], flat=S['flat'], pid=S['pid'], inv=S['inv'])
    import stage
    s = np.load('shirt_hi.npz'); stage.render('v_trousers.jpg', [dict(v=b['P'], f=F, color=(0.30, 0.15, 0.09), rough=0.5), dict(v=C.x, f=S['Tw'], color=(0.02, 0.16, 0.07), rough=0.85, sheen=0.2)] + ([dict(v=s['x'], f=s['T'], color=(0.02, 0.16, 0.07), rough=0.85, sheen=0.2)] if OPT.get('shirt', '1') == '1' else []), views='front,q,side,back', w=400, h=800, spp=20, at=(0, 0.92, 0), size=1.9)
