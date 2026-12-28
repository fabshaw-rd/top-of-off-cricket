"""Everything a player wears or carries on him that is not cloth: modelled (gear_head.py, gear_body.py), given its shading, and packed for the game.
   python3 gear_export.py gear.json worn.npz : what is fixed to one bone goes to the page, what bends with hand and foot to the player's own mesh
   python3 gear_export.py gear.json helmet,cap : only those, put into the file as it is (then cook_gear_lod.js gear.json helmet,cap)"""
import numpy as np, sys, json, base64, time
import gear_head as GH, gear_body as GB
from sdf import join
from scipy.spatial import cKDTree
ID = dict(shell=0, cloth=0, white=0, dark=1, sole=1, palm=1, steel=2, accent=3, band=3, seam=4, roll=5, mark=6, badge=6)
def light(parts, extra=None):
    """how much sky each point sees, everything on him taken together"""
    import bpy
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.samples = 64; w = bpy.data.worlds.new('w'); sc.world = w; w.light_settings.distance = 0.07; obs = []
    for v, f in parts + (extra or []):
        me = bpy.data.meshes.new('m'); me.from_pydata(np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1).tolist(), [], np.asarray(f).tolist()); me.polygons.foreach_set('use_smooth', [True] * len(me.polygons)); ob = bpy.data.objects.new('o', me); sc.collection.objects.link(ob); me.materials.append(bpy.data.materials.new('m')); obs.append(ob)
    sc.render.bake.target = 'VERTEX_COLORS'; out = []
    for ob in obs[:len(parts)]:
        me = ob.data; ca = me.color_attributes.new('ao', 'FLOAT_COLOR', 'POINT'); me.color_attributes.active_color = ca; bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob; bpy.ops.object.bake(type='AO'); c = np.zeros(len(me.vertices) * 4, np.float32); me.color_attributes['ao'].data.foreach_get('color', c); out.append(np.clip(c.reshape(-1, 4)[:, 0], 0, 1))
    return out
def put(g, extra=None, over=('mark', 'badge')):
    # what is printed or stuck on takes the light of what is under it, and does not darken it
    names = list(g); base = [n for n in names if n not in over]; A_ = dict(zip(base, light([(g[n][0], g[n][2]) for n in base], extra))); bv, ba = np.vstack([g[n][0] for n in base]), np.concatenate([A_[n] for n in base])
    for n in names:
        if n in over: d, k = cKDTree(bv).query(g[n][0], k=4); A_[n] = ba[k].mean(1)
    ao = [A_[n] for n in names]; V, N, F, C, U, o = [], [], [], [], [], 0
    for n, a in zip(names, ao): p = g[n]; V.append(p[0]); N.append(p[1]); F.append(np.asarray(p[2]) + o); a = np.ones_like(a) if ID[n] == 6 else a; C.append(np.stack([a, np.full(len(a), ID[n] / 8)], 1)); U.append(p[3] if len(p) > 3 else np.zeros((len(a), 2))); o += len(a)
    return dict(v=np.vstack(V), n=np.vstack(N), f=np.vstack(F), c=np.vstack(C), uv=np.vstack(U))
b64 = lambda a: base64.b64encode(np.ascontiguousarray(a).tobytes()).decode()
def pack(m, org=(0, 0, 0)):
    v = m['v'] - np.array(org); s = np.abs(v).max() / 32767; return dict(n=len(v), s=float(s), p=b64(np.round(v / s).astype(np.int16)), nr=b64(np.round(m['n'] * 127).astype(np.int8)), c=b64(np.round(np.clip(m['c'], 0, 1) * 255).astype(np.uint8)), uv=b64(np.round(np.clip(m['uv'], 0, 1) * 255).astype(np.uint8)), i=b64(m['f'].astype(np.uint16)))
if __name__ == '__main__':
    t0 = time.time(); hd = [(GB.BP, np.load(GB.BODY)['faces'][:, :3])]; F4 = np.load(GB.BODY)['faces']; F4 = F4[(GB.BP[F4][:, :, 1] > 1.5).all(1)]; head = [(GB.BP, np.concatenate([F4[:, [0, 1, 2]], F4[:, [0, 2, 3]]]))]
    H = GB.J['Head']; out = {}; 
    if not sys.argv[2].endswith('.npz'):
        out = json.load(open(sys.argv[1]))
        for k in sys.argv[2].split(','): m = put(dict(helmet=GH.helmet, cap=GH.cap_, hat=GH.hat)[k](), head if k == 'helmet' else None); out[k] = pack(m, H); print(k, len(m['f']))
        json.dump(out, open(sys.argv[1], 'w')); sys.exit()
    for k, g, ex in (('helmet', GH.helmet(), head), ('cap', GH.cap_(), None), ('hat', GH.hat(), None)): m = put(g, ex); out[k] = pack(m, H); print(k, len(m['f']))
    for k, g in (('pad', GB.pads()), ('kpad', GB.pads(True))): m = put(g, None, ('mark', 'accent')); out[k] = pack(m); print(k, len(m['f']))
    json.dump(out, open(sys.argv[1], 'w')); import os; print('page', os.path.getsize(sys.argv[1]) // 1024, 'KB'); w = {}
    for k, g in (('bat', GB.batting()), ('keep', GB.keeping()), ('shoe', GB.shoe())): m = put(g, None, ('accent',) if k == 'shoe' else ()); w.update({k + '_' + q: m[q] for q in m}); print(k, len(m['f']), len(m['v']))
    np.savez(sys.argv[2], **w); print(round(time.time() - t0), 's')
