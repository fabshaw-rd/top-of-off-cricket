"""Turns a MakeHuman photographic skin (CC0) into a tint map for the game.

    python3 -I cook_skin.py <diffuse.png> <out.jpg> [size=2048] [q=80]

The game gives every player his own skin tone, so the photograph is stored as how much lighter or darker (and
redder, bluer) each point is than the skin's average: half grey means "the player's own tone", and the shader
multiplies by twice the map.
"""
import sys
import numpy as np
from PIL import Image
src, out = sys.argv[1], sys.argv[2]
opt = dict(a.split('=') for a in sys.argv[3:])
size, q = int(opt.get('size', 2048)), int(opt.get('q', 80))
im = np.asarray(Image.open(src).convert('RGB').resize((size, size), Image.LANCZOS), dtype=np.float64) / 255
lin = np.where(im <= 0.04045, im / 12.92, ((im + 0.055) / 1.055) ** 2.4)
h, w, _ = lin.shape
ref = lin[int(h * 0.08):int(h * 0.40), int(w * 0.18):int(w * 0.52)].reshape(-1, 3)      # chest and shoulders
mean = np.median(ref, axis=0)
r = np.clip(lin / mean * 0.5, 0, 1)
enc = np.where(r <= 0.0031308, r * 12.92, 1.055 * r ** (1 / 2.4) - 0.055)
Image.fromarray(np.round(enc * 255).astype(np.uint8)).save(out, quality=q, subsampling=1)
print(out, 'mean skin', [round(float(x), 3) for x in mean])
