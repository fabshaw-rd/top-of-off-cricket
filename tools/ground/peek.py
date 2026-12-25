"""A quick look at the shapes, in plain colours:  python3 peek.py out_prefix ground [view,view]"""
import sys, numpy as np, math, bpy
from geo import *; import stand, pavilion, bl, grounds
SUN = [-0.66, 0.53, 0.36]
def look(m, views, out, spp=14, W=1120, H=630, sun=SUN):
    s = bl.fresh(spp); s.cycles.use_denoising = True; bg = s.world.node_tree.nodes.get('Background') or s.world.node_tree.nodes.new('ShaderNodeBackground'); bg.inputs[0].default_value = (0.50, 0.68, 1, 1); bg.inputs[1].default_value = 1.0
    ob = bl.mesh('m', m['P'], m['I'].reshape(-1, 3), cols=dict(alb=paint(m))); ob.data.materials.append(bl.material('paint')); g = bl.mesh('g', np.array([[-400, -0.02, -400], [400, -0.02, -400], [400, -0.02, 400], [-400, -0.02, 400]], float), np.array([[0, 2, 1], [0, 3, 2]]), cols=dict(alb=np.tile([0.06, 0.10, 0.02], (4, 1)))); g.data.materials.append(bl.material('grass'))
    l = bpy.data.lights.new('s', 'SUN'); l.energy = 4; l.angle = 0.02; l.color = (1, 0.94, 0.84); o = bpy.data.objects.new('s', l); s.collection.objects.link(o); from mathutils import Vector; o.rotation_euler = Vector(bl.turn(np.array(sun, float))).to_track_quat('Z', 'Y').to_euler()
    for i, (at, to, fov) in views.items(): bl.camera(at, to, fov, W, H); bl.shoot('%s_%s.jpg' % (out, i))
VIEWS = dict(near=((-22, 6, 44), (-16, 16, 100), 52), low=((1.6, 1.75, -16), (-3, 13, 90), 46), end=((10, 2.4, -6), (-43, 14, 80), 38), top=((-40, 95, -150), (0, 5, 20), 50), wide=((0, 24, -92), (-6, 8, 0), 48), east=((-8, 8, -10), (90, 14, 8), 48))
def gapview(L, k): th = L['gaps'][int(k[3:])][0]; a, b = stand.pt(th + 0.25, -70, 9), stand.pt(th, 22, 13); return tuple(a), tuple(b), 42        # gap0, gap1: into a gap, from the other side of the pitch
if __name__ == '__main__':
    out, key = sys.argv[1:3]
    if key in pavilion.HOUSES: M, _ = pavilion.HOUSES[key](); look(M.done(), dict(front=((-14, 9, 58), (0, 11.5, 0), 38), near=((12, 12, 20), (-6, 12.5, 0), 50)), out, sun=[0.3, 0.6, 0.7]); sys.exit()
    v = sys.argv[3].split(',') if len(sys.argv) > 3 else ['near', 'end']; L = grounds.G[key]; import bake; m, _, _, _ = bake.shape(L); print(key, len(m['P']), len(m['I']) // 3); look(m, {k: (VIEWS[k] if k in VIEWS else gapview(L, k)) for k in v}, out)
