# grid.py out.jpg view x0 y0 x1 y1 scale cols n,n,... : crops with a ruler, to read positions off
import os, sys, cv2, numpy as np
WORK = os.environ.get('FILM_WORK', 'work')
out, v = sys.argv[1:3]; x0, y0, x1, y1 = [int(x) for x in sys.argv[3:7]]; k = float(sys.argv[7]); cols = int(sys.argv[8]); ns = [int(x) for x in sys.argv[9].split(',')]; im = []
for n in ns:
    f = cv2.imread('%s/%s/%05d.jpg' % (WORK, v, n)); w, h = int((x1 - x0) * k), int((y1 - y0) * k); g = cv2.warpAffine(f, np.float32([[k, 0, -x0 * k], [0, k, -y0 * k]]), (w, h), flags=cv2.INTER_CUBIC); o = g.copy()
    for x in range((x0 // 50 + 1) * 50, x1, 50): cv2.line(o, (int((x - x0) * k), 0), (int((x - x0) * k), h), (255, 255, 255), 1)
    for y in range((y0 // 50 + 1) * 50, y1, 50): cv2.line(o, (0, int((y - y0) * k)), (w, int((y - y0) * k)), (255, 255, 255), 1)
    g = cv2.addWeighted(o, 0.38, g, 0.62, 0)
    for x in range((x0 // 10 + 1) * 10, x1, 10): cv2.line(g, (int((x - x0) * k), 0), (int((x - x0) * k), 4 if x % 50 else 0), (0, 255, 255), 1)
    for x in range((x0 // 50 + 1) * 50, x1, 50): cv2.putText(g, str(x), (int((x - x0) * k) + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1, cv2.LINE_AA)
    for y in range((y0 // 50 + 1) * 50, y1, 50): cv2.putText(g, str(y), (1, int((y - y0) * k) - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1, cv2.LINE_AA)
    cv2.putText(g, '%s%d' % (v, n), (w - 84, h - 8), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2, cv2.LINE_AA); g[:, -1] = 0; g[-1] = 0; im.append(g)
while len(im) % cols: im.append(np.zeros_like(im[0]))
cv2.imwrite(out, np.vstack([np.hstack(im[i:i + cols]) for i in range(0, len(im), cols)]), [cv2.IMWRITE_JPEG_QUALITY, 90]); print(out, im[0].shape)
