"""The films of the square drive with their lenses taken out: see square_cameras.py"""
import os
WORK = os.environ.get('FILM_WORK', 'work')
import cv2, json, sys, numpy as np
from scipy.spatial.transform import Rotation as Rot
p = np.load(WORK + '/net.npy'); C = {'A': p[:9], 'B': p[9:18]}; LOOK = {'A': ((.25, .83, -1.25), 760.), 'B': ((.25, .845, -1.5), 1560.)}
def look(eye, at): z = np.array(at) - eye; z /= np.linalg.norm(z); x = np.cross(z, [0, 1, 0]); x /= np.linalg.norm(x); return np.stack([x, np.cross(z, x), z])
MAP, OUT = {}, {}
for v, c in C.items():
    at, f = LOOK[v]; R = look(c[:3], at); uu, vv = np.meshgrid(np.arange(1280), np.arange(720)); d = np.stack([(uu - 640) / f, (vv - 360) / f, np.ones(uu.shape)], -1) @ R; q = d.reshape(-1, 3) @ Rot.from_euler('yxz', c[3:6]).as_matrix().T
    r = np.hypot(q[:, 0], q[:, 1]) + 1e-9; th = np.arctan2(r, q[:, 2]); k = 1000 * np.exp(c[6]) * th * (1 + c[7] * th ** 2 + c[8] * th ** 4) / r; m = np.c_[640 + q[:, 0] * k, 360 + q[:, 1] * k].reshape(720, 1280, 2).astype(np.float32); MAP[v] = m; OUT[v] = [*Rot.from_matrix(R).as_rotvec(), *(-R @ c[:3]), np.log(f / 1000)]
json.dump(OUT, open(WORK + '/cams.json', 'w'))
HIT = {'A': [3461.7, 3559.2, 3657.3, 3871.5, 3954.6], 'B': [4256.2, 4343.7, 4435.6, 4532.5, 4630.5]}
if __name__ == '__main__':
    for v, L in HIT.items():
        for h in L:
            for n in range(int(h) - 40, int(h) + 42):
                im = cv2.imread(WORK + '/square/%05d.jpg' % n); cv2.imwrite(WORK + '/%s/%05d.jpg' % (v, n), cv2.remap(im, MAP[v], None, cv2.INTER_CUBIC, borderMode=cv2.BORDER_REPLICATE), [cv2.IMWRITE_JPEG_QUALITY, 95])
    print('ok')
