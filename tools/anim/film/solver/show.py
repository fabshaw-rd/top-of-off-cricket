# show.py fit.npz out.jpg width cols view:frame ... : the fitted man of bones on the films
import os, sys, numpy as np, cv2, json
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__))); from marks import WORK, VIEWS, V, tick
f = np.load(sys.argv[1]); out = sys.argv[2]; w = int(sys.argv[3]); cols = int(sys.argv[4]); 
BOX = {v: V[v].get('box', (320, 40, 1000, 700)) for v in VIEWS}; BOX.update({x.split('=')[0]: tuple(int(q) for q in x.split('=')[1].split(',')) for x in os.environ.get('BOX', '').split() if x}); im = []
def proj(iv, X): Y = X @ f['CR'][iv].T + f['CT'][iv]; return np.stack([640 + f['CF'][iv] * Y[..., 0] / Y[..., 2], 360 + f['CF'][iv] * Y[..., 1] / Y[..., 2]], -1)
L = [('shoL', 'elbL'), ('elbL', 'wriL'), ('hipL', 'kneL'), ('kneL', 'ankL'), ('ankL', 'heeL'), ('heeL', 'toeL'), ('ankL', 'toeL')]; M = [('shoL', 'shoR'), ('hipL', 'hipR'), ('neck', 'head'), ('head', 'nose'), ('earL', 'earR')]
for a in sys.argv[5:]:
    v, n = a.split(':'); n = int(n); iv = VIEWS.index(v); t = tick(v, n) + f['dts'][iv]; i = int(np.clip(np.floor(t), 0, len(f['P_nose']) - 2)); u = t - i; at = lambda k: f['P_' + k][i] * (1 - u) + f['P_' + k][i + 1] * u
    x0, y0, x1, y1 = BOX[v]; s = max(x1 - x0, y1 - y0); k = w / s; cx, cy = (x0 + x1) / 2, (y0 + y1) / 2; g = cv2.warpAffine(cv2.imread('%s/%s/%05d.jpg' % (WORK, v, n)), np.float32([[k, 0, w / 2 - cx * k], [0, k, w / 2 - cy * k]]), (w, w), flags=cv2.INTER_AREA if k < 1 else cv2.INTER_CUBIC)
    p = lambda X: tuple(int(round(c * 8)) for c in ((proj(iv, X) - [cx, cy]) * k + w / 2)); line = lambda A, B, c, th=2: cv2.line(g, p(A), p(B), c, th, cv2.LINE_AA, 3)
    line(at('neck'), f['P_neck'][i] * 0 + (at('hipL') + at('hipR')) / 2, (90, 255, 90))
    for A, B in M: line(at(A), at(B), (90, 255, 90))
    for A, B in L: line(at(A), at(B), (0, 220, 255)); line(at(A.replace('L', 'R') if A[-1] == 'L' else A), at(B.replace('L', 'R')), (255, 190, 0))
    line(at('top'), at('btoe'), (255, 0, 255)); Rb = f['F_Bat'][i]; h = at('top') - Rb[:, 1] * .28; line(at('top'), h, (200, 120, 255)); mid = (at('top') + at('btoe')) / 2; line(mid, mid + Rb[:, 2] * .15, (60, 60, 255))
    cv2.putText(g, '%s %d t%.0f' % (v, n, t), (5, 16), cv2.FONT_HERSHEY_SIMPLEX, .5, (255, 255, 255), 1, cv2.LINE_AA); im.append(g)
while len(im) % cols: im.append(np.zeros_like(im[0]))
cv2.imwrite(out, np.vstack([np.hstack(im[i:i + cols]) for i in range(0, len(im), cols)]), [cv2.IMWRITE_JPEG_QUALITY, 88])
