"""The bare man everything else is fitted to: an athlete's body, standing easy with his arms hanging a little away from him.
   python3 -I body.py out.npz [muscle= weight= prop= arms=]"""
import os, sys, json
import numpy as np
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import mh
DATA = os.environ.get('MPFB_DATA', '/home/claude/makehumancommunity/mpfb2/src/mpfb/data')
OPT = dict(a.split('=') for a in sys.argv[2:] if '=' in a)
norm = lambda v: v / max(1e-12, np.linalg.norm(v))
def ss(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t)
LEG, SOLE = 0.875, 0.022; REAL = os.environ.get('TOC_REAL', '/home/claude/model/mhr.npz')
def make(muscle=0.62, weight=0.46, prop=0.62, arms=26, extra=(), bones_only=False, base=None, plain=False):
    base = base or mh.Base(DATA)
    v = base.morph(mh.macro_recipe(muscle=muscle, proportions=prop, weight=weight))
    for rel, w in extra:
        idx, off = base.target(rel); v[idx] += off * w
    P = v * 0.1; P[:, 1] -= P[:mh.N_BODY, 1].min()
    bones, wj = base.rig('mixamo'); short = lambda n: n.replace('mixamorig:', '')
    jp = lambda key: {short(n): base.joint_pos(b[key], P) for n, b in bones.items()}
    h = jp('head'); S = LEG / (np.linalg.norm(h['LeftUpLeg'] - h['LeftLeg']) + np.linalg.norm(h['LeftLeg'] - h['LeftFoot']))
    P *= S; P[:, 1] += SOLE; J, T = jp('head'), jp('tail'); parent = {short(n): short(b['parent']) for n, b in bones.items()}
    for n in list(J):
        if n.startswith('Left'):
            r = 'Right' + n[4:]
            for D in (J, T):
                m = (D[n] + D[r] * [-1, 1, 1]) / 2; D[n] = m; D[r] = m * [-1, 1, 1]
        elif not n.startswith('Right'): J[n][0] = 0; T[n][0] = 0
    order = []
    def visit(n):
        order.append(n)
        for c in sorted(k for k, p in parent.items() if p == n): visit(c)
    visit('Hips'); bi = {n: i for i, n in enumerate(order)}
    W = np.zeros((len(P), len(order)))
    for n, l in wj.items():
        if l: a = np.array(l); W[a[:, 0].astype(int), bi[short(n)]] = a[:, 1]
    W /= np.maximum(W.sum(1, keepdims=True), 1e-9)
    if not plain and os.path.exists(REAL): R_ = np.load(REAL); P = P + R_['D0']; W1 = R_['W']; assert list(R_['order']) == order                      # the shape of a real man, from Meta's MHR body (tools/mhr), on the same bones
    rest = np.degrees(np.arcsin(-norm(J['LeftForeArm'] - J['LeftArm'])[1]))
    turn = np.zeros(len(P))
    if arms is not None: P, J, T, turn = pose(P, J, T, W, order, parent, bi, {'LeftArm': arms, 'RightArm': arms})
    if not plain and os.path.exists(REAL): W = W1                                                      # and how his skin goes with his bones, once he stands easy
    return dict(P=P, J=J, T=T, W=W, order=order, parent=parent, bi=bi, S=S, base=base, rest=rest, turn=turn)
def rot(axis, a):
    x, y, z = axis; c, s = np.cos(a), np.sin(a); C = 1 - c
    return np.array([[c + x * x * C, x * y * C - z * s, x * z * C + y * s], [y * x * C + z * s, c + y * y * C, y * z * C - x * s], [z * x * C - y * s, z * y * C + x * s, c + z * z * C]])
def pose(P, J, T, W, order, parent, bi, arms, clav=0.0):
    """Lower the arms until they hang `arms` degrees out from straight down: bones turn, the skin follows, in small steps so the shoulder rounds instead of folding."""
    J, T = {k: v.copy() for k, v in J.items()}, {k: v.copy() for k, v in T.items()}; P = P.copy()
    for _ in range(1):
        M = {}
        for side, sg in (('Left', 1), ('Right', -1)):
            d = norm(J[side + 'ForeArm'] - J[side + 'Arm']); want = np.radians(arms[side + 'Arm']); now = np.arctan2(sg * d[0], -d[1]); a = (now - want) * -sg   # about z
            M[side] = (rot((0, 0, 1), a), J[side + 'Arm'].copy())
        def under(n, side):
            while n: 
                if n == side + 'Arm': return True
                n = parent.get(n)
            return False
        # rotation shared: skin near the joint turns part of the way about a ball (not a straight blend, which pinches)
        out = P.copy(); turn = np.zeros(len(P))
        for side in ('Left', 'Right'):
            R, c = M[side]; w = sum(W[:, bi[n]] for n in order if under(n, side)); ang = np.arctan2(R[1, 0], R[0, 0]); on = w > 1e-4
            q = P[on] - c; t = w[on] * ang; turn[on] = t; cs, sn = np.cos(t), np.sin(t)
            out[on] = c + np.stack([q[:, 0] * cs - q[:, 1] * sn, q[:, 0] * sn + q[:, 1] * cs, q[:, 2]], 1)
            for n in order:
                if under(n, side):
                    if n != side + 'Arm': J[n] = c + R @ (J[n] - c)
                    T[n] = c + R @ (T[n] - c)
        P = out
    return P, J, T, turn
if __name__ == '__main__':
    kw = {k: float(OPT[k]) for k in ('muscle', 'weight', 'prop') if k in OPT}
    b = make(arms=float(OPT.get('arms', 26)), plain='plain' in OPT, **kw); print('source arms were', round(b['rest'], 1), 'deg below level; height', b['P'][:mh.N_BODY, 1].max())
    f = b['base'].faces[b['base'].face_group == 'body']
    np.savez(sys.argv[1], P=b['P'], faces=f, W=b['W'], order=np.array(b['order']), J=np.array([b['J'][n] for n in b['order']]), T=np.array([b['T'][n] for n in b['order']]))
    print({n: np.round(b['J'][n], 3).tolist() for n in ('Neck', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'Hips', 'LeftUpLeg', 'LeftLeg', 'LeftFoot')})
