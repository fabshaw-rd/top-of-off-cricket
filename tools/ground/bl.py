"""Into Blender and out again."""
import bpy, numpy as np, math
turn = lambda v: np.stack([v[..., 0], -v[..., 2], v[..., 1]], -1)                 # the game has y up, Blender z
def fresh(samples=32):
    bpy.ops.wm.read_factory_settings(use_empty=True); s = bpy.context.scene; s.render.engine = 'CYCLES'; s.cycles.device = 'CPU'; s.cycles.samples = samples; s.cycles.use_denoising = False; s.view_settings.view_transform = 'Standard'; s.render.threads_mode = 'AUTO'; w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True; return s
def mesh(name, v, tri, normal=None, cols=None, uv=None, smooth=False):
    me = bpy.data.meshes.new(name); n, t = len(v), len(tri); me.vertices.add(n); me.vertices.foreach_set('co', turn(v).astype(np.float32).ravel()); me.loops.add(t * 3); me.loops.foreach_set('vertex_index', tri.astype(np.int32).ravel()); me.polygons.add(t); me.polygons.foreach_set('loop_start', np.arange(0, t * 3, 3, dtype=np.int32)); me.update(calc_edges=True)
    for k, c in (cols or {}).items(): a = me.color_attributes.new(k, 'FLOAT_COLOR', 'POINT'); a.data.foreach_set('color', np.concatenate([c, np.ones((n, 1))], 1).astype(np.float32).ravel())
    if uv is not None: l = me.uv_layers.new(name='uv'); l.data.foreach_set('uv', uv[tri.ravel()].astype(np.float32).ravel())
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob); return ob
def material(name, colour='alb', glow=None, power=1.0, clear=False):              # painted by an attribute of the mesh; glowing by another
    m = bpy.data.materials.new(name); m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfTranslucent' if clear else 'ShaderNodeBsdfDiffuse'); a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = colour; nt.links.new(a.outputs[0], d.inputs[0]); out = d.outputs[0]
    if glow: e = nt.nodes.new('ShaderNodeEmission'); g = nt.nodes.new('ShaderNodeAttribute'); g.attribute_name = glow; e.inputs[1].default_value = power; nt.links.new(g.outputs[0], e.inputs[0]); b = nt.nodes.new('ShaderNodeNewGeometry'); x = nt.nodes.new('ShaderNodeMath'); x.operation = 'MULTIPLY_ADD'; x.inputs[1].default_value = -power; x.inputs[2].default_value = power; nt.links.new(b.outputs['Backfacing'], x.inputs[0]); nt.links.new(x.outputs[0], e.inputs[1]); s = nt.nodes.new('ShaderNodeAddShader'); nt.links.new(out, s.inputs[0]); nt.links.new(e.outputs[0], s.inputs[1]); out = s.outputs[0]
    nt.links.new(out, o.inputs[0]); return m
def camera(at, to, fov, W, H):
    s = bpy.context.scene; c = bpy.data.cameras.new('c'); o = bpy.data.objects.new('c', c); s.collection.objects.link(o); s.camera = o; c.sensor_fit = 'VERTICAL'; c.angle = math.radians(fov); c.clip_end = 2000; from mathutils import Vector
    a, b = Vector(turn(np.array(at, float))), Vector(turn(np.array(to, float))); o.location = a; o.rotation_euler = (b - a).to_track_quat('-Z', 'Y').to_euler(); s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100
def shoot(path): s = bpy.context.scene; s.render.image_settings.file_format = 'JPEG'; s.render.image_settings.quality = 90; s.render.filepath = path; bpy.ops.render.render(write_still=True)
