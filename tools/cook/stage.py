"""A photographer's studio: draws meshes with Blender so they can be judged properly. render(out, [layer...], views)
   layer: dict(v, f (tris or quads), color (r,g,b) or image path with uv, rough, smooth=True, uv=, nmap=, ao=)"""
import bpy, numpy as np, math
from mathutils import Vector
def reset(w, h, spp):
    bpy.ops.wm.read_factory_settings(use_empty=True); sc = bpy.context.scene; sc.render.engine = 'CYCLES'; sc.cycles.device = 'CPU'; sc.cycles.samples = spp; sc.cycles.use_denoising = True
    try: sc.cycles.denoiser = 'OPENIMAGEDENOISE'
    except Exception: pass
    sc.render.resolution_x, sc.render.resolution_y = w, h; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 90; sc.view_settings.view_transform = 'AgX'; sc.cycles.max_bounces = 4
    wd = bpy.data.worlds.new('w'); sc.world = wd; wd.use_nodes = True; bg = wd.node_tree.nodes.get('Background') or wd.node_tree.nodes.new('ShaderNodeBackground'); bg.inputs[0].default_value = (0.55, 0.68, 0.85, 1); bg.inputs[1].default_value = 0.7
    if not bg.outputs[0].links: 
        o = wd.node_tree.nodes.get('World Output') or wd.node_tree.nodes.new('ShaderNodeOutputWorld'); wd.node_tree.links.new(bg.outputs[0], o.inputs[0])
    l = bpy.data.lights.new('sun', 'SUN'); l.energy = 3.6; l.angle = 0.03; l.color = (1, 0.95, 0.86); o = bpy.data.objects.new('sun', l); o.rotation_euler = (math.radians(48), math.radians(14), math.radians(38)); sc.collection.objects.link(o)
    return sc
def add(layer):
    v, f = np.asarray(layer['v'], float), np.asarray(layer['f']); me = bpy.data.meshes.new('m')
    # game space (y up, facing +z) to Blender (z up, facing -y)
    vv = np.stack([v[:, 0], -v[:, 2], v[:, 1]], 1); fl = [tuple(dict.fromkeys(int(i) for i in q)) for q in f]; fl = [q for q in fl if len(q) > 2]; me.from_pydata(vv.tolist(), [], fl); me.update()
    if layer.get('smooth', True): me.polygons.foreach_set('use_smooth', [True] * len(me.polygons))
    ob = bpy.data.objects.new('o', me); bpy.context.scene.collection.objects.link(ob)
    m = bpy.data.materials.new('mat'); m.use_nodes = True; nt = m.node_tree; b = nt.nodes.get('Principled BSDF') or nt.nodes.new('ShaderNodeBsdfPrincipled')
    out = nt.nodes.get('Material Output') or nt.nodes.new('ShaderNodeOutputMaterial'); nt.links.new(b.outputs[0], out.inputs[0])
    c = layer.get('color', (0.6, 0.6, 0.6)); b.inputs['Roughness'].default_value = layer.get('rough', 0.7)
    if layer.get('sheen') and 'Sheen Weight' in b.inputs: b.inputs['Sheen Weight'].default_value = layer['sheen']
    if layer.get('uv') is not None:
        uvl = me.uv_layers.new(name='uv'); uv = np.asarray(layer['uv']); li = np.zeros(len(me.loops), int); me.loops.foreach_get('vertex_index', li); uvl.data.foreach_set('uv', np.stack([uv[li, 0], 1 - uv[li, 1]], 1).ravel())
    if isinstance(c, str):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(c); nt.links.new(t.outputs[0], b.inputs['Base Color'])
        if layer.get('alpha'): nt.links.new(t.outputs[1], b.inputs['Alpha'])
    else: b.inputs['Base Color'].default_value = (*c, 1)
    if layer.get('nmap'):
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = bpy.data.images.load(layer['nmap']); t.image.colorspace_settings.name = 'Non-Color'; n = nt.nodes.new('ShaderNodeNormalMap'); n.inputs[0].default_value = layer.get('nk', 1); nt.links.new(t.outputs[0], n.inputs[1]); nt.links.new(n.outputs[0], b.inputs['Normal'])
    me.materials.append(m); return ob
VIEWS = {'front': (0, 0.02), 'q': (35, 0.05), 'side': (90, 0.02), 'back': (180, 0.05), 'bq': (145, 0.05), 'low': (25, -0.15), 'l': (-35, 0.05)}
def render(out, layers, views='front,q,side,back', w=420, h=840, spp=24, at=(0, 0.92, 0), size=1.95, ground=True):
    sc = reset(w, h, spp)
    for l in layers: add(l)
    if ground: add(dict(v=[[-6, 0, -6], [6, 0, -6], [6, 0, 6], [-6, 0, 6]], f=[[3, 2, 1, 0]], color=(0.16, 0.24, 0.09), rough=0.95, smooth=False))
    cam = bpy.data.cameras.new('c'); co = bpy.data.objects.new('c', cam); sc.collection.objects.link(co); sc.camera = co; cam.lens = 85; cam.sensor_fit = 'VERTICAL'; cam.sensor_height = 24
    dist = size / (24 / 85); files = []; tgt = Vector((at[0], -at[2], at[1]))
    for i, vw in enumerate(views.split(',')):
        a, el = VIEWS[vw]; a = math.radians(a); d = Vector((math.sin(a) * math.cos(el), -math.cos(a) * math.cos(el), math.sin(el))) * dist; co.location = tgt + d; co.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
        f = f'/tmp/_v{i}.jpg'; sc.render.filepath = f; bpy.ops.render.render(write_still=True); files.append(f)
    from PIL import Image
    ims = [Image.open(f) for f in files]; o = Image.new('RGB', (sum(i.width for i in ims), ims[0].height)); x = 0
    for i in ims: o.paste(i, (x, 0)); x += i.width
    o.save(out, quality=88); print('drew', out, o.size)
