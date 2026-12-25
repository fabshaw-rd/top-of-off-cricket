"""One sheet for the player's shader, so that phones with sixteen picture slots can still draw him: the creases standing, waiting and driving, and below them the batting pad and the fine relief of a face.
   python3 cloth_sheet.py creasesdir pads.png face.png out.jpg     (creases_bake.py and tools/cook/gear_paint.py, face_fine.py make the parts)"""
import sys, os, numpy as np, cv2
d, pad, face, out = sys.argv[1:]; o = np.full((4096, 2048, 3), 128, np.uint8); o[..., 0] = 255
for i, k in enumerate('abc'): o[i * 1024:(i + 1) * 1024] = cv2.imread(f'{d}/crease_{k}.png')
o[3072:, :1024] = cv2.imread(pad); o[3072:, 1024:] = cv2.imread(face); cv2.imwrite(out, o, [1, 85, cv2.IMWRITE_JPEG_SAMPLING_FACTOR, cv2.IMWRITE_JPEG_SAMPLING_FACTOR_444]); print(os.path.getsize(out) // 1024, 'KB')
