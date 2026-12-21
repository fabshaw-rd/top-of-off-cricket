"""Packs the CC0 MakeHuman textures the player wears into a few small images.
   python3 -I tools/cook/cook_maps.py <system assets dir> <skins02 dir> <out dir>"""
import sys, os, glob
import numpy as np
from PIL import Image, ImageFilter
A, S2, OUT = sys.argv[1:4]
op = lambda p: Image.open(p)
def save(im, name, q=84, sub=2):
    p = os.path.join(OUT, name); im.save(p, quality=q, subsampling=sub, optimize=True); print(name, im.size, os.path.getsize(p) // 1024, 'KB')
# cloth: red and green the lie of the folds, blue how much light gets into them
n = np.asarray(op(A + '/clothes/male_casualsuit06/male_casualsuit06_normal.png').convert('RGB').resize((1024, 1024), Image.LANCZOS)).copy()
ao = np.asarray(op(A + '/clothes/male_casualsuit06/male_casualsuit06_ao.png').convert('L').resize((1024, 1024), Image.LANCZOS)).astype(float)
ao[int(1024 * 0.43):int(1024 * 0.545)] = np.maximum(ao[int(1024 * 0.43):int(1024 * 0.545)], 200)       # the waistband is under the shirt anyway: no black belt
nb = np.asarray(Image.fromarray(n).filter(ImageFilter.GaussianBlur(1.2))).astype(float); k = np.zeros((1024, 1024, 1)); k[int(1024 * 0.43):] = 0.75       # trousers: keep the folds, lose the denim's seams and pockets
n = n * (1 - k) + nb * k
save(Image.fromarray(np.dstack([n[..., 0], n[..., 1], ao]).clip(0, 255).astype(np.uint8)), 'cloth.jpg', 86, 0)
# hair, brows and lashes: brightness in red, coverage in green, eight tiles of 512
T = 512; at = np.zeros((T * 2, T * 4, 3), np.uint8)
def tile(i, im, size=T, dx=0, dy=0, gain=1.0):
    im = im.convert('RGBA'); a = np.asarray(im).astype(float); al = a[..., 3:] / 255; rgb = a[..., :3] * al
    # bleed the strands' colour out under the transparent parts so their edges do not go dark
    bl = np.asarray(Image.fromarray((np.dstack([rgb, al * 255])).clip(0, 255).astype(np.uint8), 'RGBA').filter(ImageFilter.GaussianBlur(6))).astype(float)
    fill = bl[..., :3] / np.maximum(bl[..., 3:] / 255, 0.02); L_ = [0.3, 0.59, 0.11]; la, lf = a[..., :3] @ L_, fill @ L_; w = np.clip((al[..., 0] - 0.35) / 0.4, 0, 1); m = np.average(la, weights=al[..., 0] ** 4 + 1e-6)
    lum = la * w + np.minimum(lf, m) * (1 - w); lum = (lum / max(m, 1) * 120 * gain).clip(0, 235)                      # everyone gets his own colour, so only light and dark is kept
    o = np.asarray(Image.fromarray(np.dstack([lum, al[..., 0] * 255, lum]).astype(np.uint8)).resize((size, size), Image.LANCZOS))
    y, x = (i // 4) * T + dy, (i % 4) * T + dx; at[y:y + size, x:x + size] = o
for i, h in enumerate(['short02', 'short04', 'short01', 'short03', 'afro01']): tile(i, op(glob.glob(f'{A}/hair/{h}/*diffuse.png')[0]))
for j, b in enumerate(['eyebrow010', 'eyebrow001', 'eyebrow009', 'eyebrow012']): tile(5, op(f'{A}/eyebrows/{b}/{b}.png'), 256, (j % 2) * 256, (j // 2) * 256)
tile(6, op(f'{A}/eyelashes/eyelashes01/eyelashes01.png'))
save(Image.fromarray(at), 'hairs.jpg', 70, 0)
save(op(A + '/eyes/materials/brown_eye.png').convert('RGB').resize((512, 512), Image.LANCZOS), 'eyes.jpg', 88)
sh = np.asarray(op(A + '/clothes/shoes05/shoes05_diffuse.png').convert('RGB').resize((512, 512), Image.LANCZOS)).astype(float)
g = sh @ [0.3, 0.59, 0.11]; lo, hi = np.percentile(g, 4), np.percentile(g, 97); k = np.clip((g - lo) / (hi - lo), 0, 1)          # white cricket shoes: grey soles and stitching, the panels off-white
sh = np.dstack([70 + 158 * k ** 0.7, 72 + 156 * k ** 0.7, 76 + 148 * k ** 0.7])
# the model's maker put another firm's stripes and badge on the picture: plain panels instead, and a flash of our own
def plain(x0, y0, x1, y1, lo=None):
    b = sh[y0:y1, x0:x1]; v = b.mean(2); fill = np.percentile(v, 88) if lo is None else np.percentile(v, lo); m = np.asarray(Image.fromarray(((np.abs(v - fill) > 12) * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(5)).filter(ImageFilter.GaussianBlur(2))).astype(float)[..., None] / 255
    e = np.zeros(v.shape, np.uint8); e[9:-9, 9:-9] = 255; m = m * np.asarray(Image.fromarray(e).filter(ImageFilter.GaussianBlur(5))).astype(float)[..., None] / 255
    sh[y0:y1, x0:x1] = b * (1 - m) + fill * np.array([1, 1, 0.985]) * m
plain(98, 262, 210, 382); plain(286, 262, 408, 382); plain(128, 68, 178, 118, 50)
from PIL import ImageDraw
fl = Image.new('L', (512, 512)); d = ImageDraw.Draw(fl); d.polygon([(118, 356), (190, 316), (196, 330), (126, 370)], fill=255); d.polygon([(386, 352), (312, 316), (306, 330), (378, 368)], fill=255)
fm = np.asarray(fl.filter(ImageFilter.GaussianBlur(1))).astype(float)[..., None] / 255; sh = sh * (1 - fm) + np.array([118, 122, 130]) * fm
save(Image.fromarray(sh.clip(0, 255).astype(np.uint8)), 'shoes.jpg', 84)
nr = op(S2 + '/skins/mindfront_aksel_skin/Aksel_Skin_NRM.png').convert('RGB').resize((1024, 1024), Image.LANCZOS)
save(nr, 'skinnrm.jpg', 80, 0)
