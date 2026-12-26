"""What a face does while its owner plays, from MakeHuman's own expressions (CC0): added to the shapes the cook wrote, or replacing those of the same name.
   python3 expressions.py targets/expression/units/caucasian tools/cooked/morphs.json     then   node tools/cook/pack_bin.js morphs"""
import sys, os, json, gzip, base64, numpy as np; sys.path[:0] = [os.path.join(os.path.dirname(os.path.abspath(__file__)), '../mhr')]
import gear_body as GB, glbread as G; from scipy.spatial import cKDTree
U, OUT = sys.argv[1:3]; _, at, prim = G.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../assets/player.glb')); P = at['POSITION']
def unit(n):
    d = np.zeros((20000, 3))
    for l in gzip.open(os.path.join(U, n + '.target.gz'), 'rt'):
        q = l.split()
        if len(q) == 4 and q[0] != '#': d[int(q[0])] = [float(x) for x in q[1:]]
    return d
def both(n): return [(n % 'left', 1), (n % 'right', 1)]
NEW = dict(squint=[(a, 1.35) for a, _ in both('eye-%s-slit')] + [(a, .75) for a, _ in both('eyebrows-%s-down')] + [('nose-compression', .25), ('mouth-upward-retraction', .12)],
           frown=[(a, 1.) for a, _ in both('eyebrows-%s-down')] + [(a, .55) for a, _ in both('eye-%s-slit')] + [('nose-compression', .5), ('mouth-compression', .7)],
           brow=[(a, 1.) for a, _ in both('eyebrows-%s-up')] + [(a, .5) for a, _ in both('eye-%s-opened-up')],
           sad=[(a, .9) for a, _ in both('eyebrows-%s-inner-up')] + [('mouth-depression', .9), ('mouth-depression-retraction', .3)] + [(a, .3) for a, _ in both('eye-%s-slit')],
           smile=[('mouth-corner-puller', .62), ('mouth-retraction', .35), ('mouth-elevation', .15)] + [(a, .35) for a, _ in both('eye-%s-slit')], shout=[('mouth-open', 1.), ('mouth-corner-puller', .35), ('mouth-elevation', .25)] + [(a, .35) for a, _ in both('eyebrows-%s-down')] + [(a, .35) for a, _ in both('eye-%s-slit')])
j = json.load(open(OUT)); own = np.ones(len(P), bool)
for a in j['alias']: ids = np.frombuffer(base64.b64decode(a['ids']), np.uint16); own[a['start']:a['start'] + a['n'] * len(ids)] = False
# our points on the head, and which of MakeHuman's each one is (the lashes and eyes were made apart: their nearest few)
hd = np.where(own & (P[:, 1] > 1.52) & (np.abs(P[:, 0]) < .13))[0]; skip = np.concatenate([np.unique(prim[k]) for k in ('shirt', 'sleeve', 'number', 'eyes') if k in prim]); hd = np.setdiff1d(hd, skip); body = np.arange(len(GB.BP)); dist, ix = cKDTree(GB.BP[body]).query(P[hd], k=4); w = 1 / (dist + 1e-6) ** 2; w /= w.sum(1, keepdims=True)
# the inside of the mouth: whatever stands behind the face in front of it. It was made for a wider jaw than ours, so as the mouth opens it is drawn in
tri = prim['skin'].reshape(-1, 3); D = np.full((400, 400), -9.); gx = lambda x: (x + .06) / .12 * 399; gy = lambda y: (y - 1.55) / .12 * 399
for t in tri[(P[tri][:, :, 1] > 1.55).all(1) & (np.abs(P[tri][:, :, 0]) < .06).all(1) & (P[tri][:, :, 2] > .03).all(1)]:
    q = P[t]; a, b = gx(q[:, 0]), gy(q[:, 1]); X, Y = np.meshgrid(np.arange(max(0, int(a.min())), min(399, int(a.max()) + 1) + 1), np.arange(max(0, int(b.min())), min(399, int(b.max()) + 1) + 1)); d = (b[1] - b[2]) * (a[0] - a[2]) + (a[2] - a[1]) * (b[0] - b[2])
    if abs(d) < 1e-9 or not X.size: continue
    w0 = ((b[1] - b[2]) * (X - a[2]) + (a[2] - a[1]) * (Y - b[2])) / d; w1 = ((b[2] - b[0]) * (X - a[2]) + (a[0] - a[2]) * (Y - b[2])) / d; k = (w0 >= -.01) & (w1 >= -.01) & (w0 + w1 <= 1.01); z = w0 * q[0, 2] + w1 * q[1, 2] + (1 - w0 - w1) * q[2, 2]; D[Y[k], X[k]] = np.maximum(D[Y[k], X[k]], z[k])
s = np.unique(prim['skin']); s = s[(np.abs(P[s, 0]) < .05) & (P[s, 1] > 1.566) & (P[s, 1] < 1.645) & (P[s, 2] > .05)]; bag = np.zeros(len(P)); bag[s] = np.clip((D[np.round(gy(P[s, 1])).astype(int), np.round(gx(P[s, 0])).astype(int)] - P[s, 2] - .004) / .008, 0, 1); MY = 1.6035
def put(name, idx, dv, sc):
    m = dict(name=name, scale=sc, n=int(len(idx)), idx=base64.b64encode(idx.astype(np.uint16).tobytes()).decode(), d=base64.b64encode(np.round(dv / sc).astype('<i2').tobytes()).decode()); k = [q['name'] for q in j['morphs']]
    if name in k: j['morphs'][k.index(name)] = m
    else: j['morphs'].append(m)
i = np.where(bag > .02)[0]; put('bag', i, np.repeat(bag[i, None], 3, 1), 1 / 32767); print('inside the mouth', len(i))
for name, mix in NEW.items():
    d = sum(unit(n) * k for n, k in mix) * .10208247; dv = np.einsum('ij,ijk->ik', w, d[body[ix]]); in_ = bag[hd][:, None]; dv = dv + in_ * (np.array([-.42, 0, -.62]) * (P[hd] - [0, 0, .075])) * (name == 'shout') + in_ * (np.array([-.15, 0, 0]) * P[hd] + [0, 0, -.004]) * (name == 'smile'); keep = np.abs(dv).max(1) > .0002; idx, dv = hd[keep], dv[keep]; sc = float(np.abs(dv).max()) / 32767
    put(name, idx, dv, sc); print('%-7s %5d points, up to %.1f mm' % (name, len(idx), sc * 32767e3))
json.dump(j, open(OUT, 'w'))
