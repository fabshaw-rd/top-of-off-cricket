"""What is sewn into and printed on a batting pad, on the pad laid flat (across: round the shin; down: from the instep to the thigh). Left half: red and green which way it leans, blue the light that
gets in. Right half: red what is in the side's colour, green ink, blue where it is marked by the ball and the ground.   python3 gear_paint.py out.png"""
import sys, numpy as np, cv2; from scipy.ndimage import gaussian_filter as gf; from PIL import Image, ImageDraw, ImageFont
W, H = 512, 1024; bot, top = -0.408, 0.205; rng = np.random.default_rng(7); v, u = np.mgrid[0:H, 0:W]; u = (u + .5) / W; y = bot + (top - bot) * (v + .5) / H
leg = np.interp(y, [bot, -.33, -.18, 0, .08, .21], [.060, .060, .074, .078, .084, .096]); half = np.radians(np.interp(y, [bot, -.36, -.2, -.02, .05, .21], [62, 84, 92, 96, 98, 90])); th = (u * 2 - 1) * half; s = th * (leg + .02); DX = 2 * half * (leg + .02) / W; DY = (top - bot) / H   # s: metres round the shin
def n(a, b): q = gf(rng.standard_normal((H, W)), (a, b)); return q / q.std()
h = np.zeros((H, W)); lit = np.ones((H, W))
def seam(d, along, deep=.0016, wide=.0022, on=1.0):                                     # a stitched channel; d metres to it, along metres down it
    global h, lit
    st = np.clip(np.sin(along * 2 * np.pi / .0062) * 1.6 + .5, 0, 1); pk = .5 + .5 * np.sin(along * 2 * np.pi / .0135 + 2.4 * soft)
    h += on * (-deep * np.exp(-(d / wide) ** 2) + .0006 * st * np.exp(-(d / .0009) ** 2) + .0007 * (pk - .5) * np.exp(-((np.abs(d) - .005) / .0045) ** 2)); lit *= 1 - on * .50 * np.exp(-(d / (wide * 1.1)) ** 2) * (1 - .5 * st)
soft = n(14, 14); shin = 1 / (1 + np.exp((y + .062) / .0015)); R = leg + .02
for a in (-1.309, -.436, .436, 1.309): seam((th - a) * R, y, on=shin * (y > bot + .012))
for y0, k in ((-.0605, 1), (-.0120, 1), (.0320, 1), (.0800, 1)): seam(y - y0, s, .0016, .0026, k * (np.abs(th) < 1.62))
seam(y + .235, s, .0009, .0016, np.abs(th) < 1.309); seam(y - .196, s, .0008, .0014, (np.abs(th) < 1.3)); 
for sd in (-1, 1): seam((th - sd * 1.30) * R, y, .0010, .0016, (y > .084) * (y < .196))
# the leather: fine grain, and creases that run across where the pad bends
grain = np.abs(n(1.3, 1.3)); grain = gf(grain, .6); h += .00005 * (grain - grain.mean()) / grain.std() + .00011 * n(5, 22) + .00020 * n(3, 9) * np.exp(-((y + .002) / .06) ** 2) * (np.abs(th) < 1.6) + .0004 * soft
# printed: panels down the outer canes, a band with a notch at the thigh, the maker's name
acc = np.zeros((H, W)); ink = np.zeros((H, W)); sm = lambda d: np.clip(d / .0010 + .5, 0, 1)
for sd in (-1, 1):
    x = sd * s; c = .118 + 0 * y; acc = np.maximum(acc, sm(.0085 - np.abs(x - .088 - .10 * (y + .25) * 0)) * sm(-.085 - y) * sm(y + .335 - (x - .08) * 1.2)); acc = np.maximum(acc, sm(.0016 - np.abs(x - .1015)) * sm(-.085 - y) * sm(y + .335))
b = np.abs(s) * .42; acc = np.maximum(acc, sm(.0125 - np.abs(y - .160 - .022 + b)) * (np.abs(th) < 1.28) * (y < .195)); acc = np.maximum(acc, sm(.0018 - np.abs(y - .160 + b)) * (np.abs(th) < 1.28))
def words(t, cx, cy, w, box, bold=True):
    f = ImageFont.truetype('/usr/share/fonts/truetype/google-fonts/ofl/firasans/FiraSans-BlackItalic.ttf', 160); im = Image.new('L', (1600, 260)); ImageDraw.Draw(im).text((800, 130), t, 255, f, 'mm'); bb = im.getbbox(); a = np.asarray(im.crop(bb), np.float32) / 255; hh = w * a.shape[0] / a.shape[1]
    X = ((s - cx) / w + .5) * a.shape[1]; Y = (.5 - (y - cy) / hh) * a.shape[0]; return cv2.remap(cv2.GaussianBlur(a, (0, 0), 2.2), X.astype(np.float32), Y.astype(np.float32), cv2.INTER_LINEAR, borderValue=0)
ink = np.maximum(ink, words('TOP OF OFF', 0, .110, .118, None)); acc = np.maximum(acc, words('SERIES 41', 0, -.236 - .012, .052, None))
# marks: red off the ball on the shin and knee, brown at the foot
red = np.zeros((H, W)); 
for _ in range(11): cx, cy, r, q = rng.uniform(-.05, .05), rng.uniform(-.30, .05), rng.uniform(.006, .013), rng.uniform(.4, 1); a = rng.uniform(-.6, .6); dx, dy = s - cx, y - cy; p = dx * np.cos(a) + dy * np.sin(a); t = -dx * np.sin(a) + dy * np.cos(a); red = np.maximum(red, q * np.exp(-(p / r) ** 2 - (t / (r * 2.2)) ** 2) * np.clip(.55 + .5 * n(1.5, 1.5), 0, 1))
mud = np.clip(np.exp(-(y - bot) / .035) * (.55 + .35 * n(4, 4)), 0, 1); mk = np.where(red > mud, .5 - .5 * red, .5 + .5 * mud)              # below a half ball, above it ground
gy, gx = np.gradient(gf(h, .7)); lean = np.dstack([-gx / DX, gy / DY]); l = np.linalg.norm(lean, axis=2, keepdims=True); lean *= np.minimum(1, .7 / np.maximum(l, 1e-6)); print('lean', np.percentile(l, [50, 90, 99]).round(3))
A = np.dstack([lean[..., 0] * .5 + .5, lean[..., 1] * .5 + .5, lit]); B = np.dstack([acc, ink, mk]); o = np.clip(np.hstack([A, B]) * 255, 0, 255).astype(np.uint8); cv2.imwrite(sys.argv[1], o[..., ::-1]); import os; print(os.path.getsize(sys.argv[1]) // 1024, 'KB')
