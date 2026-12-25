"""From what bake.py worked out to the file the game reads, one for each ground (src/view/stands.js reads it):  python3 pack.py ground light.npz out.bin
And the two pictures all of them share:  python3 pack.py sheetdir assetsdir"""
import json, os, struct, sys, numpy as np
from geo import *; import grounds, stand
UMAX, SECT = 9.0, (6, 1, 1, 1)
TOP = dict(sky=1.6, bounce=0.35, night=2.5)                                       # brighter than this is cut off
# the lamps against one another: floodlights, under the roof, rooms and ribbon, the pavilion's own
MIX = lambda G: (0.8, 4.5, 2.8, 3.2) if G['towers'] else (1.6, 1.8, 2.8, 0)     # (a full bowl has no towers: all of it comes from the roof)
root = lambda x, top: np.clip(np.sqrt(np.clip(x / top, 0, 1)) * 255 + 0.5, 0, 255).astype(np.uint8)
grey = lambda c: c @ np.array([0.27, 0.58, 0.15])
def lamps(n):                                                                     # how bright, and how warm: from white to (1, 0.58, 0.25)
    l = n.max(-1); r = np.maximum(n[..., 0], 1e-4); return root(l, TOP['night']), np.clip((1 - n[..., 2] / r) / 0.75 * 255, 0, 255).astype(np.uint8)
def pictures(sheet, out):
    import cv2
    for f, g, q in (('stand.jpg', 'day.png', 80), ('stand_n.jpg', 'glow.png', 78)): cv2.imwrite(out + '/' + f, cv2.imread(sheet + '/' + g), [cv2.IMWRITE_JPEG_QUALITY, q, cv2.IMWRITE_JPEG_PROGRESSIVE, 0, cv2.IMWRITE_JPEG_OPTIMIZE, 1]); print(f, os.path.getsize(out + '/' + f) // 1024, 'KB')
def pack(key, light, out):
    G = grounds.G[key]; mix = MIX(G); tier = lambda T: [T[k] for k in ('d0', 'y0', 'd1', 'y1', 'rows')]; D = dict(np.load(light)); n = len(D['P']); kind, solid = D['K'] // 4, D['K'] % 4; name = np.array(list(STRIP)); mixed = lambda a: np.concatenate([a[..., :9], sum(k * a[..., 9 + 3 * i:12 + 3 * i] for i, k in enumerate(mix))], -1)
    L = mixed(D['light'].astype(float)); S, B_, V, N_ = grey(L[:, 0:3]), grey(L[:, 3:6]), L[:, 6:9], L[:, 9:12]; BOUND = np.ceil(np.abs(D['P']).max(0) + 0.01)
    # what a corner is, apart from its picture: 1 glass with a room behind it, 2 a small warm lamp, 3 a floodlight, 4 clear roof sheet, 5 plain glass, 6 to 9 the flags of the two sides
    U = D['U'].copy(); patch = np.clip((U[:, 0] * 16).astype(int), 0, 15); pl = kind == KIND['plain']; code = D['C'].astype(np.uint8).copy(); code[np.isin(name[kind], ['box', 'door'])] = 1; code[pl & (patch == PLAIN.index('warm'))] = 2; code[pl & (patch == PLAIN.index('lamp'))] = 3; code[solid == 3] = 4; code[pl & (patch == PLAIN.index('glass'))] = 5
    U[:, 1] = 1 - U[:, 1]; I0 = D['I'].reshape(-1, 3)
    # along the sheet: counted in whole sheets from the nearest eighth one, the same for the three corners of a face
    u0, u1 = U[I0, 0].min(1), U[I0, 0].max(1); base = np.floor(u0 / 8 + 1e-6) * 8; far = u1 - base > UMAX - 0.001; base[far] = np.floor(u0[far] + 1e-6)      # (a long one that starts near the end of an eight: from the nearest whole one)
    lo = np.full(n, 1e9); [np.minimum.at(lo, I0[:, j], base) for j in range(3)]
    while np.ptp(lo[I0], axis=1).any(): base = lo[I0].min(1); [np.minimum.at(lo, I0[:, j], base) for j in range(3)]                    # (and for faces that share a corner)
    U[:, 0] -= lo; assert U[:, 0].max() < UMAX and U[:, 0].min() > -1e-3, (U[:, 0].min(), U[:, 0].max())
    rows = np.zeros(n, [('p', '<i2', 4), ('n', 'i1', 4), ('u', '<u2', 2), ('t', 'u1', 4), ('l', 'u1', 4)]); v = np.round(np.clip(V, 0, 1) * 3).astype(int)
    rows['p'][:, :3] = np.round(D['P'] / BOUND * 32767); rows['n'][:, :3] = np.round(D['N'] * 127); rows['n'][:, 3] = v[:, 0] + 4 * v[:, 1] + 16 * v[:, 2]; rows['u'][:, 0] = np.round(np.clip(U[:, 0] / UMAX, 0, 1) * 65535); rows['u'][:, 1] = np.round(U[:, 1] * 65535)
    rows['t'][:, :3] = root(D['T'], 1); rows['t'][:, 3] = code; rows['l'] = np.stack([root(S, TOP['sky']), root(B_, TOP['bounce']), *lamps(N_)], -1); step = np.array([2, 4, 2, 15]); rows['l'] = np.minimum(np.round(rows['l'] / step), 255 // step) * step      # (finer steps than these are only grain, and grain does not squeeze)
    raw = np.frombuffer(rows.tobytes(), np.uint8).reshape(n, -1); void = np.ascontiguousarray(raw).view(np.dtype((np.void, raw.shape[1]))).ravel(); _, first, inv = np.unique(void, return_index=True, return_inverse=True); order = np.argsort(first); rank = np.empty_like(order); rank[order] = np.arange(len(order)); rows = rows[first[order]]; I = rank[inv.ravel()][I0]; rows = np.concatenate([rows, rows[-1:]]) if len(rows) % 2 else rows      # (an even number: the light is written two corners at a time, the lower and the upper edge of a run)
    # four lots (solid things, seats, what one can see through, and what shines or mirrors), the first in six parts of the ground, so that what is behind the camera is left out; the others are too few to be worth it
    lot = np.where(np.isin(name[kind], ['iron', 'rail', 'fins']), 2, np.where(name[kind] == 'seat', 1, np.where((code > 0) & (code < 4) | (code == 5), 3, 0)))[I0[:, 0]]; T = D['P'][I0]; c = T.mean(1); th = np.arctan2(c[:, 2] / B, c[:, 0] / A) % TAU; bad = (I[:, 0] == I[:, 1]) | (I[:, 1] == I[:, 2]) | (I[:, 0] == I[:, 2]); parts, idx, at = [], [], 0
    for l in range(4):
        for s in range(SECT[l]):
            w = np.nonzero((lot == l) & ((th / TAU * SECT[l]).astype(int) % SECT[l] == s) & ~bad)[0]
            if not len(w): continue
            q = T[w].reshape(-1, 3); m = (q.min(0) + q.max(0)) / 2; parts.append([l, at, len(w) * 3, *m.round(2).tolist(), round(float(np.linalg.norm(q - m, axis=1).max()), 2)]); idx.append(I[w].ravel()); at += len(w) * 3
    idx = np.concatenate(idx).astype(np.uint32); u32 = lambda a: np.frombuffer(np.ascontiguousarray(a).tobytes(), '<u4'); eight = [1, 1, [8, 8, 8, 8]]
    def seat(a): a = mixed(a.astype(float)); l, w = lamps(a[..., 9:12]); return np.stack([root(grey(a[..., 0:3]), TOP['sky']), l, w, 0 * l], -1)
    st = seat(D['seats']).reshape(41, -1, 4); people = D['people']
    arrays = dict(pos=(rows['p'].reshape(-1), 'i16', [4, 1]), nrm=(u32(rows['n']), 'u32', eight), uv=(rows['u'].reshape(-1), 'u16', [2, 1]), tint=(u32(rows['t']), 'u32', eight), light=(u32(rows['l']), 'u32', [1, 1, [8, 8, 8, 8]]), index=(idx, 'u32', [3, 1]), seats=(u32(st), 'u32', eight))
    if len(people): arrays['members'] = (u32(seat(D['members'])), 'u32', eight)
    meta = dict(ground=key, gaps=G['gaps'], seat=[G['seat'], G['seat2']], tiers=[tier(stand.LO), tier(stand.HI), stand.LOWROWS], bound=BOUND.tolist(), umax=UMAX, top=TOP, parts=parts, seats=[41, st.shape[1]], people=people.round(2).tolist(), face=round(float(D['face']), 4)); lst, size = {}, 0
    for k, (a, t, f) in arrays.items(): lst[k] = [t, size, len(a), f]; size += (a.nbytes + 3) & ~3
    text = json.dumps(dict(meta, arrays=lst), separators=(',', ':')).encode(); room = (len(text) + 3) & ~3; o = bytearray(12 + room + size); struct.pack_into('<4sII', o, 0, b'CKB1', 1, room); o[12:12 + room] = text.ljust(room)
    for k, (a, t, f) in arrays.items(): b = a.tobytes(); s = 12 + room + lst[k][1]; o[s:s + len(b)] = b
    open(out, 'wb').write(o); print(os.path.basename(out), n, '->', len(rows), 'corners,', len(idx) // 3, 'triangles,', len(parts), 'parts,', len(o) // 1024, 'KB;  sky', np.percentile(S, [50, 95]).round(2), 'bounce', np.percentile(B_, [50, 95]).round(3), 'night', np.percentile(N_, [50, 95, 99]).round(2))
if __name__ == '__main__': (pictures if os.path.isdir(sys.argv[1]) else pack)(*sys.argv[1:])
