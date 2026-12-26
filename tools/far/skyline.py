"""What lies beyond the grounds: half a horizon for each kind of place, modelled to scale in Blender and photographed all the way along.
The other half is the same one the other way round (src/view/far.js); the seams are where the stands are high.
Two pictures one above the other: by day, cut out against the sky; and below it the lights of the night, with how much air lies before it.
    python3 tools/far/skyline.py city|sea|town|coast|mountain assets/far_x.webp [width] [samples]"""
import sys, os, math, numpy as np
sys.path[:0] = [os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'ground'), os.path.dirname(os.path.abspath(__file__))]; import bl, bpy
from PIL import Image
KIND, OUT, W, SPP = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 4096, int(sys.argv[4]) if len(sys.argv) > 4 else 40
LAT0, LAT1 = -1.3, {'city': 10.5, 'sea': 9.5, 'town': 9.5, 'coast': 9.5, 'mountain': 16.5}[KIND]; H = int(round(W * (LAT1 - LAT0) / 180 / 16) * 16); EYE = 9.0
A0, A1 = math.pi / 2, 3 * math.pi / 2                                              # from where to where, as the game counts its angles: from +x towards +z
r = np.random.default_rng({'city': 4, 'sea': 9, 'town': 21, 'coast': 14, 'mountain': 7}[KIND]); at = lambda a, d, y=0.0: np.array([math.cos(a) * d, y, math.sin(a) * d])
s = bl.fresh(SPP); s.render.film_transparent = True; s.cycles.max_bounces = 3; s.cycles.use_denoising = True; s.view_settings.view_transform = 'Raw'; s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'

# ---- noise
def lattice(n, k): g = np.random.default_rng(k).random((n, n)); return g
G = [lattice(64, k) for k in range(12)]
def val(x, y, k=0):
    g = G[k % 12]; i, j = np.floor(x).astype(int), np.floor(y).astype(int); fx, fy = x - i, y - j; fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy); a = lambda p, q: g[p % 64, q % 64]
    return (a(i, j) * (1 - fx) + a(i + 1, j) * fx) * (1 - fy) + (a(i, j + 1) * (1 - fx) + a(i + 1, j + 1) * fx) * fy
def fbm(x, y, n=5, k=0, ridge=False):
    o, w, t = 0, 0.5, 0
    for i in range(n): v = val(x * 2 ** i, y * 2 ** i, k + i); v = 1 - abs(2 * v - 1) if ridge else v; o = o + w * v; t += w; w *= 0.5
    return o / t
ss = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((x - a) / (b - a), 0, 1))

# ---- what things are made of
def nodes(m): m.use_nodes = True; nt = m.node_tree; nt.nodes.clear(); return nt, (lambda t, **k: nt.nodes.new('ShaderNode' + t)), nt.links.new
def painted(name): return bl.material(name)
def facade():
    """walls with windows in them: the place on the wall in metres (uv), the size of a bay (win), and the colour of the wall (alb)"""
    m = bpy.data.materials.new('facade'); nt, N, L = nodes(m); out = N('OutputMaterial'); uv = N('UVMap'); uv.uv_map = 'uv'; sx = N('SeparateXYZ'); L(uv.outputs[0], sx.inputs[0]); win = N('Attribute'); win.attribute_name = 'win'; w3 = N('SeparateXYZ'); L(win.outputs[1], w3.inputs[0]); alb = N('Attribute'); alb.attribute_name = 'alb'
    def M(op, a, b=None, c=None):
        q = N('Math'); q.operation = op
        for i, v in enumerate([a, b, c]):
            if v is None: continue
            if isinstance(v, (int, float)): q.inputs[i].default_value = v
            else: L(v, q.inputs[i])
        return q.outputs[0]
    u, v = M('DIVIDE', sx.outputs[0], w3.outputs[0]), M('DIVIDE', sx.outputs[1], w3.outputs[1]); fu, fv = M('FRACT', u), M('FRACT', v); fill = w3.outputs[2]
    inside = M('MULTIPLY', M('LESS_THAN', M('ABSOLUTE', M('SUBTRACT', fu, 0.5)), M('MULTIPLY', fill, 0.5)), M('LESS_THAN', M('ABSOLUTE', M('SUBTRACT', fv, 0.5)), M('MULTIPLY', M('ADD', fill, 0.08), 0.42))); inside = M('MULTIPLY', inside, M('GREATER_THAN', sx.outputs[1], 0.0))
    co = N('CombineXYZ'); L(M('FLOOR', u), co.inputs[0]); L(M('FLOOR', v), co.inputs[1]); L(win.outputs[2], co.inputs[2]); wn = N('TexWhiteNoise'); wn.noise_dimensions = '3D'; L(co.outputs[0], wn.inputs[0]); rnd = wn.outputs[0]
    glass = N('MixRGB'); glass.inputs[1].default_value = (0.035, 0.050, 0.065, 1); glass.inputs[2].default_value = (0.16, 0.21, 0.26, 1); L(M('POWER', rnd, 2.2), glass.inputs[0]); mix = N('MixRGB'); L(inside, mix.inputs[0]); L(alb.outputs[0], mix.inputs[1]); L(glass.outputs[0], mix.inputs[2]); d = N('BsdfDiffuse'); L(mix.outputs[0], d.inputs[0])
    gl = N('BsdfGlossy'); gl.inputs[1].default_value = 0.12; ms = N('MixShader'); L(M('MULTIPLY', inside, 0.22), ms.inputs[0]); L(d.outputs[0], ms.inputs[1]); L(gl.outputs[0], ms.inputs[2]); L(ms.outputs[0], out.inputs[0])
    # and of an evening: a room here and there with the light on
    e = bpy.data.materials.new('facade night'); nt2, N2, L2 = nodes(e); m2 = m.copy(); m2.name = 'facade night'; nt = m2.node_tree; f = lambda t: [n for n in nt.nodes if n.bl_idname == t]; out = f('ShaderNodeOutputMaterial')[0]; wn = f('ShaderNodeTexWhiteNoise')[0]; mixn = f('ShaderNodeMixShader')[0]; ins = mixn.inputs[0].links[0].from_node.inputs[0].links[0].from_socket
    N = lambda t: nt.nodes.new('ShaderNode' + t); L = nt.links.new; em = N('Emission'); on = M('MULTIPLY', ins, M('GREATER_THAN', wn.outputs[0], 0.62)); col = N('MixRGB'); col.inputs[1].default_value = (1.0, 0.62, 0.26, 1); col.inputs[2].default_value = (0.80, 0.90, 1.0, 1); sr = N('SeparateColor'); L(wn.outputs[1], sr.inputs[0]); L(M('GREATER_THAN', sr.outputs[1], 0.72), col.inputs[0]); L(col.outputs[0], em.inputs[0]); L(M('MULTIPLY', on, M('MULTIPLY', sr.outputs[2], 1.0)), em.inputs[1]); L(em.outputs[0], out.inputs[0])
    return m, m2
FAC, FACN = facade(); PAINT = painted('paint')
obs = []                                                                          # [object, what it is made of by day, and by night]
def put(ob, day, night=None): ob.data.materials.append(day); obs.append((ob, day, night)); return ob

# ---- buildings: boxes, all in one mesh
class Blocks:
    def __init__(b): b.V, b.T, b.UV, b.A, b.W, b.k = [], [], [], [], [], 0
    def quad(b, p, uv, alb, win): b.V += list(p); b.UV += list(uv); b.A += [alb] * 4; b.W += [win] * 4; b.T += [[b.k, b.k + 1, b.k + 2], [b.k, b.k + 2, b.k + 3]]; b.k += 4
    def box(b, c, yaw, w, d, h, alb, bay=3.4, floor=3.3, fill=0.55, y=0.0, roof=None, sill=0.0):
        X, Z = np.array([math.cos(yaw), 0, math.sin(yaw)]), np.array([-math.sin(yaw), 0, math.cos(yaw)]); U = np.array([0, 1.0, 0]); c = np.array([c[0], y, c[2]]); id_ = r.random() * 0.02
        for n, t, half, wide in ((Z, X, d / 2, w), (-Z, -X, d / 2, w), (X, -Z, w / 2, d), (-X, Z, w / 2, d)):
            a, e = c + n * half - t * wide / 2, c + n * half + t * wide / 2; nb = max(1, round(wide / bay)); b.quad([a, e, e + U * h, a + U * h], [[0, -sill], [nb * bay, -sill], [nb * bay, h - sill], [0, h - sill]], alb, [bay + id_, floor, fill])
        q = [c + X * w / 2 * i + Z * d / 2 * j + U * h for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; b.quad(q, [[0, -9]] * 4, roof or [x * 0.8 for x in alb], [3, 3, 0])
    def gable(b, c, yaw, w, d, h, rise, alb, roof, y=0.0):                          # a house: ridge along its width
        b.box(c, yaw, w, d, h, alb, 2.6, 2.9, 0.42, y); X, Z = np.array([math.cos(yaw), 0, math.sin(yaw)]), np.array([-math.sin(yaw), 0, math.cos(yaw)]); U = np.array([0, 1.0, 0]); c = np.array([c[0], y + h, c[2]]); R0, R1 = c - X * w / 2 + U * rise, c + X * w / 2 + U * rise; e = 0.4
        for q in (1, -1): b.quad([c - X * w / 2 + Z * q * (d / 2 + e) - U * 0.2, c + X * w / 2 + Z * q * (d / 2 + e) - U * 0.2, R1, R0], [[0, -9]] * 4, roof, [3, 3, 0])
        for q, R in ((-1, R0), (1, R1)): b.quad([c + X * q * w / 2 - Z * d / 2, c + X * q * w / 2 + Z * d / 2, R, R], [[0, -9]] * 4, alb, [3, 3, 0])
        if r.random() < 0.8: k = c + X * w * r.uniform(-0.45, 0.45) + U * (rise - 0.9); b.box(k, yaw, 1.1, 0.7, 2.4, [0.30, 0.16, 0.11], fill=0, y=k[1])
    def spire(b, c, w, h, y, alb): P = [np.array([c[0] + w * i, y, c[2] + w * j]) for i, j in ((-1, -1), (1, -1), (1, 1), (-1, 1))]; T = np.array([c[0], y + h, c[2]]); [b.quad([P[i], P[(i + 1) % 4], T, T], [[0, -9]] * 4, alb, [3, 3, 0]) for i in range(4)]
    def done(b, name='blocks'):
        ob = bl.mesh(name, np.array(b.V), np.array(b.T), cols={'alb': np.array(b.A)}, uv=np.array(b.UV, float)); a = ob.data.attributes.new('win', 'FLOAT_VECTOR', 'POINT'); a.data.foreach_set('vector', np.array(b.W, np.float32).ravel()); return put(ob, FAC, FACN)
B = Blocks()
CONC = [[0.46, 0.44, 0.40], [0.55, 0.53, 0.49], [0.38, 0.37, 0.36], [0.60, 0.56, 0.48], [0.50, 0.42, 0.34], [0.34, 0.24, 0.19]]; GLASS = [[0.10, 0.15, 0.20], [0.14, 0.20, 0.24], [0.09, 0.12, 0.15], [0.20, 0.25, 0.28]]; WARM = [[0.68, 0.62, 0.52], [0.72, 0.68, 0.60], [0.62, 0.50, 0.38], [0.70, 0.60, 0.44], [0.55, 0.58, 0.58]]
pick = lambda l: [x * r.uniform(0.86, 1.12) for x in l[r.integers(len(l))]]
def tower(a, d, h, w=None, modern=0.5, face=None):
    c = at(a, d); w = w or r.uniform(20, 38); dp = w * r.uniform(0.6, 1.0); yaw = (a if face is None else face) + math.pi / 2 + r.choice([0, 0.25, -0.35, 0.6]) * r.random(); g = r.random() < modern; alb = pick(GLASS if g else CONC); fill = 0.86 if g else r.uniform(0.45, 0.66); bay = r.uniform(1.6, 3.0) if g else r.uniform(2.8, 4.2); floor = 3.8 if g else 3.2
    B.box(at(a, d - dp * 0.1), yaw, w * r.uniform(1.2, 1.7), dp * 1.4, r.uniform(9, 18), pick(CONC), 4, 4, 0.6); q = r.random()
    if q < 0.35: y = h * r.uniform(0.55, 0.8); B.box(c, yaw, w, dp, y, alb, bay, floor, fill); B.box(c, yaw, w * 0.68, dp * 0.7, h - y, alb, bay, floor, fill, y=y)
    else: B.box(c, yaw, w, dp, h, alb, bay, floor, fill)
    B.box(c, yaw, w * 0.34, dp * 0.4, r.uniform(3, 7), pick(CONC), fill=0, y=h)
    if r.random() < 0.3: B.box(c, yaw, 0.9, 0.9, r.uniform(12, 30), [0.5, 0.5, 0.5], fill=0, y=h)
def lowrise(n, d0, d1, h0, h1, pal=CONC, w=(16, 46), a0=A0, a1=A1):
    for _ in range(n): d = r.uniform(d0, d1); a = r.uniform(a0, a1); ww = r.uniform(*w); B.box(at(a, d), a + math.pi / 2 + r.normal(0, 0.25), ww, ww * r.uniform(0.35, 0.8), r.uniform(h0, h1) , pick(pal), r.uniform(2.6, 3.8), 3.2, r.uniform(0.42, 0.62)); 

# ---- trees: the ones that stand nearer (trees.py), and thousands of them
def wood(kinds, places):                                                          # places: [angle, distance, height, which, ground]
    import re; src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'trees.py')).read().split('def shot')[0]; keep = sys.argv; sys.argv = ['x', 'x', '64']; g = {'__file__': os.path.abspath(__file__), '__name__': 'trees'}; exec(src, g); sys.argv = keep
    protos = []
    for k, seed, tint in kinds:
        V, T, _, WV, WT = g['grow'](k, seed); n = len(V) // 4; keepq = np.arange(n) % 5 == 0; V = V.reshape(-1, 4, 3)[keepq]; mid = V.mean(1, keepdims=True); V = (mid + (V - mid) * 2.3).reshape(-1, 3); i = np.arange(keepq.sum())[:, None] * 4; T = np.concatenate([i + [0, 1, 2], i + [0, 2, 3]]); sh = np.repeat(r.uniform(0.7, 1.25, (keepq.sum(), 1)), 4, 0)
        ob = bl.mesh('tree', np.concatenate([V, WV]), np.concatenate([T, WT + len(V)]), cols={'alb': np.concatenate([np.array([tint]) * 2.1 * sh, np.full_like(WV, 0.07)])}); ob.data.materials.append(PAINT); ob.hide_render = True; protos.append(ob)
    for a, d, h, k, y in places:
        o = bpy.data.objects.new('t', protos[k].data); p = bl.turn(at(a, d, y - h * 0.02)); o.location = p; w = h * r.uniform(0.9, 1.25); o.scale = (w, w, h); o.rotation_euler = (0, 0, r.uniform(0, 6.28)); s.collection.objects.link(o); obs.append((o, PAINT, None))
def flat(col, d1=30000, y=0.0, rough=None):
    ob = bl.mesh('ground', np.array([[-d1, y, -d1], [d1, y, -d1], [d1, y, d1], [-d1, y, d1]], float), np.array([[0, 2, 1], [0, 3, 2]]), cols={'alb': np.array([col] * 4)}); m = PAINT
    if rough is not None:
        m = bpy.data.materials.new('sea'); nt, N, L = nodes(m); o = N('OutputMaterial'); p = N('BsdfPrincipled'); p.inputs['Base Color'].default_value = (*col, 1); p.inputs['Roughness'].default_value = rough; p.inputs['IOR'].default_value = 1.33; g = N('NewGeometry'); mp = N('Mapping'); mp.inputs['Scale'].default_value = (0.05, 0.05, 0.05); L(g.outputs[0], mp.inputs[0]); n = N('TexNoise'); n.inputs['Scale'].default_value = 3.0; n.inputs['Detail'].default_value = 8; L(mp.outputs[0], n.inputs[0]); b = N('Bump'); b.inputs['Strength'].default_value = 0.6; b.inputs['Distance'].default_value = 4.0; L(n.outputs[0], b.inputs['Height']); L(b.outputs[0], p.inputs['Normal']); L(p.outputs[0], o.inputs[0])
    return put(ob, m)
def terrain(d0, d1, na, nd, height, colour, a0=A0 - 0.06, a1=A1 + 0.06, warp=1.6):
    a, t = np.linspace(a0, a1, na), np.linspace(0, 1, nd) ** warp; d = d0 + (d1 - d0) * t; Ag, Dg = np.meshgrid(a, d, indexing='ij'); X, Z = np.cos(Ag) * Dg, np.sin(Ag) * Dg; Y = height(Ag, Dg, X, Z); V = np.stack([X, Y, Z], -1)
    dx, dz = np.gradient(V, axis=0), np.gradient(V, axis=1); n = np.cross(dx, dz); n /= np.maximum(np.linalg.norm(n, axis=-1, keepdims=True), 1e-9); n *= np.sign(n[..., 1:2] + 1e-9); C = colour(Ag, Dg, X, Y, Z, n[..., 1])
    i = (np.arange(na - 1)[:, None] * nd + np.arange(nd - 1)[None]).ravel(); T = np.concatenate([np.stack([i, i + 1, i + nd], 1), np.stack([i + 1, i + nd + 1, i + nd], 1)]); return put(bl.mesh('land', V.reshape(-1, 3), T, cols={'alb': C.reshape(-1, 3)}), PAINT)
mixc = lambda a, b, k: np.array(a) * (1 - k[..., None]) + np.array(b) * k[..., None]
LAMPS = []                                                                       # street lamps for the night: points of light

GREEN, OLIVE, DARK = [0.085, 0.130, 0.034], [0.120, 0.138, 0.050], [0.055, 0.092, 0.028]
if KIND == 'city':
    flat([0.10, 0.12, 0.06]); lowrise(420, 420, 1500, 9, 26); lowrise(260, 1300, 3200, 14, 44)
    for c, wide, n, hi in ((2.42, 0.13, 26, 190), (2.75, 0.16, 18, 120), (3.6, 0.2, 22, 150), (1.95, 0.12, 12, 105)):
        for _ in range(n): q = r.normal(0, 1); tower(c + q * wide, r.uniform(1300, 2300), max(48, hi * math.exp(-q * q * 0.6) * r.uniform(0.55, 1.05)))
    for _ in range(34): tower(r.uniform(A0, A1), r.uniform(900, 2600), r.uniform(38, 84), modern=0.25)
    wood([('plane', 11, GREEN), ('lime', 12, OLIVE), ('plane', 13, DARK)], [(r.uniform(A0, A1), r.uniform(230, 900) if i < 700 else r.uniform(900, 1800), r.uniform(6, 18), r.integers(3), 0) for i in range(1200)])
if KIND == 'town':                                                                # an old quarter of London: terraces, plane trees, a church, and the towers a long way off
    flat([0.09, 0.12, 0.05])
    for ring in range(9):
        d = 250 + ring * 62 + r.uniform(-8, 8); a = A0 - 0.02
        while a < A1:
            n, w = r.integers(5, 12), r.uniform(5.5, 7.0); alb = pick([[0.34, 0.20, 0.14], [0.40, 0.25, 0.17], [0.62, 0.58, 0.48], [0.44, 0.34, 0.24]]); roof = pick([[0.13, 0.13, 0.15], [0.17, 0.16, 0.17], [0.24, 0.13, 0.09]]); h = r.uniform(7.5, 12.5); dd = d + r.uniform(-14, 14)
            for i in range(n): B.gable(at(a, dd), a + math.pi / 2, w, 9.5, h + r.normal(0, 0.12), 3.2, [x * r.uniform(0.92, 1.08) for x in alb], roof); a += w / dd
            a += r.uniform(9, 34) / dd
    lowrise(150, 800, 2600, 12, 30, [[0.40, 0.28, 0.20], [0.55, 0.52, 0.46], [0.46, 0.44, 0.42]])
    for a, d, h in ((2.42, 420, 24), (3.62, 560, 20)): c = at(a, d); B.box(c, a, 7.5, 7.5, h, [0.50, 0.47, 0.40], 3.7, 8, 0.35); B.spire(c, 4.2, h * 1.15, h, [0.20, 0.22, 0.22]); B.gable(at(a + 0.035, d + 4), a + math.pi / 2, 26, 13, 10, 8, [0.48, 0.45, 0.38], [0.17, 0.17, 0.19])
    for c, wide, n, hi in ((3.25, 0.075, 16, 260), (1.95, 0.05, 9, 200)):
        for _ in range(n): q = r.normal(0, 1); tower(c + q * wide, r.uniform(3600, 4600), max(70, hi * math.exp(-q * q * 0.5) * r.uniform(0.5, 1.05)), r.uniform(28, 50), 0.8)
    for _ in range(16): tower(r.uniform(A0, A1), r.uniform(1200, 2600), r.uniform(36, 66), 22, 0.05)
    wood([('plane', 11, GREEN), ('lime', 12, OLIVE), ('plane', 13, DARK)], [(r.uniform(A0, A1), r.uniform(215, 800) if i < 900 else r.uniform(800, 2400), r.uniform(7, 21), r.integers(3), 0) for i in range(1500)])
if KIND == 'sea':                                                                 # the bay: water to the horizon, and the far shore curving round behind it with its towers
    flat([0.018, 0.060, 0.072], rough=0.16); shore = lambda a: 1500 + 1500 * ss(0.0, 1.0, np.abs(np.asarray(a) - 3.05) / 1.1) * 1.0
    def land(a, d, x, z): k = d - shore(a); return np.where(k > 0, 3 + 26 * fbm(x / 700, z / 700, 4) * ss(150, 1400, k), -3.0) - 6 * (1 - ss(-30, 10, k))
    terrain(1300, 6500, 900, 160, land, lambda a, d, x, y, z, up: mixc([0.16, 0.14, 0.10], [0.055, 0.080, 0.028], ss(6, 14, y)))
    for i in range(330):
        a = r.uniform(A0, A1); d = float(shore(a)) + r.uniform(14, 900) ** 1.0; near = d - float(shore(a)) < 160
        if near and r.random() < 0.75: w = r.uniform(20, 42); B.box(at(a, d), a + math.pi / 2, w, 16, r.uniform(16, 26), pick(WARM), 3.6, 3.4, 0.5, y=3)
        else: tower(a, d, r.uniform(34, 95), r.uniform(18, 30), 0.12)
    for c, wide, n, hi in ((2.35, 0.10, 20, 250), (3.55, 0.12, 24, 270), (2.95, 0.08, 9, 170)):
        for _ in range(n): q = r.normal(0, 1); a = c + q * wide; tower(a, float(shore(a)) + r.uniform(350, 1500), max(80, hi * math.exp(-q * q * 0.5) * r.uniform(0.5, 1.05)), r.uniform(24, 40), 0.5)
    for i in range(380): a = A0 + (A1 - A0) * i / 380; LAMPS.append(at(a, float(shore(a)) + 6, 11))
if KIND == 'coast':                                                               # the south coast of Sri Lanka: green hills and palms on one hand, the sea on the other, and the old fort's rampart
    flat([0.022, 0.085, 0.090], rough=0.18); edge = lambda a: 2.62 + 0 * a
    def hill(a, d, x, z): k = ss(2.72, 2.40, a) + ss(3.55, 3.95, a); return -4 + k * (7 + ss(500, 3800, d) * (60 + 190 * fbm(x / 900 + 3, z / 900, 5, 2)) + 16 * ss(260, 700, d) * fbm(x / 240, z / 240, 3, 4))
    terrain(240, 5200, 1500, 260, hill, lambda a, d, x, y, z, up: mixc([0.30, 0.24, 0.15], mixc([0.050, 0.092, 0.024], [0.075, 0.110, 0.030], fbm(x / 60, z / 60, 4, 5)), ss(1.0, 4.5, y)))
    H_ = lambda a, d: float(hill(np.array(a), np.array(d), np.cos(a) * d, np.sin(a) * d))
    for i in range(60): a, d = 2.60 + i * 0.0052, 640 + 40 * math.sin(i * 0.35); B.box(at(a, d), a + math.pi / 2, 4.2, 9, 10 + (i % 15 == 0) * 6, [0.30, 0.26, 0.20], fill=0, y=-2)
    B.box(at(2.86, 610), 0, 7, 7, 24, [0.75, 0.73, 0.68], 3, 6, 0.2, y=0); B.box(at(2.86, 610), 0, 4.5, 4.5, 5, [0.2, 0.2, 0.2], 2, 4, 0.8, y=24)
    for _ in range(70): a = r.choice([r.uniform(A0, 2.55), r.uniform(3.85, A1)]); d = r.uniform(300, 1100); y = H_(a, d); B.gable(at(a, d), r.uniform(0, 3), r.uniform(8, 15), 8, r.uniform(3.4, 6.5), 3, pick(WARM), [0.36, 0.15, 0.08], y=y - 0.5)
    P = []
    for i in range(3000):
        a = r.choice([r.uniform(A0, 2.62), r.uniform(3.7, A1)]); d = 250 + 2300 * r.random() ** 1.7; y = H_(a, d)
        if y > 1.5: P.append((a, d, r.uniform(9, 19), r.integers(3), y))
    wood([('plane', 11, [0.070, 0.135, 0.030]), ('gum', 12, [0.095, 0.150, 0.042]), ('plane', 13, [0.050, 0.100, 0.026])], P)
if KIND == 'mountain':                                                            # a flat-topped mountain over the suburbs, a peak beside it, a lion's head at the far end
    flat([0.08, 0.10, 0.045]); C0, D0 = 2.78, 4300.0; fx, fz = np.array([math.cos(C0), math.sin(C0)]), np.array([-math.sin(C0), math.cos(C0)])
    def rise(a, d, x, z):
        u, v = x * fz[0] + z * fz[1], x * fx[0] + z * fx[1]                          # along the face, and away from us
        wob = 260 * (fbm(u / 900 + 5, v / 4000, 4, 1) - 0.5) + 170 * (fbm(u / 260, v / 1500, 4, 3, True) - 0.5) + 34 * (fbm(u / 60, v / 300, 3, 6, True) - 0.5); q = v - D0 - wob - 0.00006 * u * u
        end = ss(1720, 1330, np.abs(u + 60 + 420 * (fbm(v / 260, u / 260, 4, 2) - 0.5))); top = 985 + 26 * (fbm(u / 420, v / 420, 4, 7) - 0.5) + 10 * (fbm(u / 60, v / 60, 3, 8) - 0.5)
        tal = 590 * np.clip(1 + q / 1500, 0, 1) ** 1.9; gul = 1 - 0.18 * fbm(u / 230 + 9, v / 900, 4, 4, True) * ss(-1300, -100, q); n5, n6 = fbm(u / 330, v / 5000, 4, 9), fbm(u / 120 + 7, v / 5000, 4, 10); gorge = 210 * ss(0.10, 0.0, np.abs(u / 1500 + 0.12 + 0.05 * (n5 - 0.5))) + 90 * ss(0.05, 0.0, np.abs(u / 1500 - 0.42)); q2 = q - gorge + 120 * (n6 - 0.5); s1 = 0.30 + 0.16 * (n5 - 0.5); s2 = 0.40; step = ss(0, 70, q2) * s1 + ss(88 + 60 * n6, 165 + 60 * n6, q2) * s2 + ss(200 + 90 * n5, 300 + 90 * n5, q2) * (1 - s1 - s2); table = tal * gul + (top - tal * gul) * step
        table = table * end + (tal * gul * (0.35 + 0.65 * end)) * (1 - end)
        def peak(cu, cv, h, w, sharp): R = np.hypot((u - cu), (v - cv) * 0.8) / w; R = R * (1 + 0.34 * (fbm(u / 210 + cu, v / 210, 4, 5, True) - 0.5)); return h * np.clip(1 - R, 0, 1) ** sharp
        dev = np.maximum(peak(-2180, D0 + 150, 990, 1500, 1.25), peak(-1900, D0 - 80, 760, 1300, 1.1)); lion = np.maximum(peak(3250, D0 - 350, 660, 1150, 1.5), peak(3250, D0 - 350, 700, 330, 0.6) - 40)
        return 4 + np.maximum(np.maximum(table, dev), lion) + 26 * ss(700, 2300, d) * fbm(x / 500, z / 500, 4, 9)
    def rock(a, d, x, y, z, up):
        n1, n2 = fbm(x / 170 + 2, z / 170, 5, 2), fbm(x / 40, y / 22 + z / 40, 4, 6); strata = 0.5 + 0.5 * np.sin(y / 11 + 3 * n1); stone = mixc([0.20, 0.185, 0.165], [0.36, 0.32, 0.27], np.clip(n2 * 0.6 + strata * 0.42, 0, 1)); veg = mixc([0.085, 0.092, 0.042], [0.052, 0.074, 0.028], n1); steep = ss(0.80, 0.58, up + 0.14 * (n2 - 0.5)); low = ss(260, 60, y)
        return mixc(mixc(veg, [0.045, 0.070, 0.024], low), stone, np.clip(steep * ss(240, 420, y), 0, 1))
    terrain(330, 7600, 2600, 620, rise, rock, warp=1.15); H_ = lambda a, d: float(rise(np.array([a]), np.array([d]), np.cos([a]) * d, np.sin([a]) * d)[0])
    for _ in range(620): a, d = r.uniform(A0, A1), 340 + 1900 * r.random() ** 1.3; y = H_(a, d); B.gable(at(a, d), r.uniform(0, 3.1), r.uniform(9, 18), 9, r.uniform(3.5, 7), 2.8, pick([[0.72, 0.70, 0.64], [0.66, 0.60, 0.50], [0.58, 0.46, 0.36]]), pick([[0.32, 0.15, 0.09], [0.20, 0.19, 0.19], [0.26, 0.17, 0.13]]), y=y - 1)
    P = []
    for i in range(3600): a, d = r.uniform(A0, A1), 260 + 2500 * r.random() ** 1.5; P.append((a, d, r.uniform(9, 19), r.integers(4), H_(a, d)))
    wood([('pine', 11, [0.055, 0.090, 0.034]), ('plane', 12, GREEN), ('gum', 13, [0.105, 0.130, 0.066]), ('pine', 14, [0.046, 0.078, 0.030])], P)
if B.k: B.done()
if LAMPS:
    P = np.array(LAMPS); q = np.array([[0, 2.2, 0], [1.6, 0, 0], [0, 0, 1.6], [-1.6, 0, 0], [0, 0, -1.6]]); V = (P[:, None] + q).reshape(-1, 3); T = (np.arange(len(P))[:, None, None] * 5 + np.array([[0, 2, 1], [0, 3, 2], [0, 4, 3], [0, 1, 4]])).reshape(-1, 3); glow = bpy.data.materials.new('lamp'); nt, N, L = nodes(glow); o, e = N('OutputMaterial'), N('Emission'); e.inputs[0].default_value = (1, 0.68, 0.32, 1); e.inputs[1].default_value = 3; L(e.outputs[0], o.inputs[0]); put(bl.mesh('lamps', V, T, cols={'alb': np.full_like(V, 0.4)}), PAINT, glow)

# ---- the light of a clear day, as the ground has it, and the camera: a strip of the horizon
sun = bpy.data.lights.new('sun', 'SUN'); so = bpy.data.objects.new('sun', sun); s.collection.objects.link(so); sun.energy = 3.4; sun.color = (1, 0.94, 0.84); sun.angle = 0.01; from mathutils import Vector; so.rotation_euler = Vector(bl.turn(np.array([-0.35, 0.62, 0.55 if KIND == 'mountain' else -0.10])) if KIND != 'mountain' else bl.turn(np.array([0.42, 0.50, 0.76]))).to_track_quat('Z', 'Y').to_euler()
if KIND != 'mountain': so.rotation_euler = Vector(bl.turn(np.array([0.60, 0.60, 0.52]))).to_track_quat('Z', 'Y').to_euler()        # (from the side and behind us: the half of the horizon we have is the one at -x)
wt = s.world.node_tree; wt.nodes.clear(); bg = wt.nodes.new('ShaderNodeBackground'); wo = wt.nodes.new('ShaderNodeOutputWorld'); wt.links.new(bg.outputs[0], wo.inputs[0]); bg.inputs[0].default_value = (0.42, 0.62, 1.0, 1); bg.inputs[1].default_value = 0.62
c = bpy.data.cameras.new('c'); ob = bpy.data.objects.new('c', c); s.collection.objects.link(ob); s.camera = ob; c.type = 'PANO'; c.clip_end = 60000; T_ = c if hasattr(c, 'panorama_type') else c.cycles; T_.panorama_type = 'EQUIRECTANGULAR'; T_.latitude_min, T_.latitude_max, T_.longitude_min, T_.longitude_max = math.radians(LAT0), math.radians(LAT1), -math.pi / 2, math.pi / 2
ob.location = (0, 0, EYE); ob.rotation_euler = Vector((-1, 0, 0)).to_track_quat('-Z', 'Y').to_euler(); s.render.resolution_x, s.render.resolution_y, s.render.resolution_percentage = W, H, 100
def shoot(name): s.render.filepath = '/tmp/far_%s_%s.png' % (KIND, name); bpy.ops.render.render(write_still=True); return np.asarray(Image.open(s.render.filepath)).astype(np.float32) / 255
day = shoot('day'); al = day[..., 3]
# the same again: how far away everything is
dist = bpy.data.materials.new('dist'); nt, N, L = nodes(dist); o, e, cd, m = N('OutputMaterial'), N('Emission'), N('CameraData'), N('Math'); m.operation = 'DIVIDE'; m.inputs[1].default_value = 8000; L(cd.outputs['View Distance'], m.inputs[0]); L(m.outputs[0], e.inputs[0]); L(e.outputs[0], o.inputs[0]); s.cycles.samples = 8; s.cycles.use_denoising = False; wt.nodes['Background'].inputs[1].default_value = 0; so.hide_render = True
vl = s.view_layers[0]; vl.material_override = dist; far = shoot('far')[..., 0] * 8000; vl.material_override = None
s.cycles.samples = 24
black = bpy.data.materials.new('black'); nt, N, L = nodes(black); o, h = N('OutputMaterial'), N('BsdfDiffuse'); h.inputs[0].default_value = (0, 0, 0, 1); L(h.outputs[0], o.inputs[0])
seen = set()
for ob_, d_, n_ in obs:
    if ob_.data.name in seen: continue
    seen.add(ob_.data.name); ob_.data.materials.clear(); ob_.data.materials.append(n_ or black)
night = shoot('night')
air = 1 - np.exp(-(far / 9000) ** 1.05); air = np.where(al > 0.02, air, 1)
enc = lambda x: np.clip(np.sqrt(np.clip(x, 0, 1)), 0, 1)                           # (kept as square roots, which is near enough what a screen does)
import cv2
def bleed(c, a):
    k_ = a[..., None]; acc, w = c * k_, k_.copy()
    for k in (3, 9, 21): b, bw = cv2.blur(c * k_, (k, k)), cv2.blur(k_, (k, k))[..., None]; m = w < 0.05; acc, w = np.where(m, b, acc), np.where(m, bw, w)
    return np.where(w > 1e-3, acc / np.maximum(w, 1e-3), 0.4)
top = np.concatenate([bleed(enc(day[..., :3] / np.maximum(al, 0.02)[..., None] * 0.8), al), al[..., None]], -1) if False else np.concatenate([bleed(enc(day[..., :3] * 0.8), al), al[..., None]], -1); bot = np.concatenate([enc(night[..., :3]), 0.3 + 0.7 * cv2.GaussianBlur(air, (0, 0), 0.8)[..., None]], -1)                    # (never clear: a browser may forget the colour of what is)
im = Image.fromarray(np.clip(np.concatenate([top, bot]) * 255, 0, 255).astype(np.uint8), 'RGBA'); im.save(OUT, quality=80, alpha_quality=80, method=6, exact=True); print(OUT, im.size, os.path.getsize(OUT), 'lat', LAT0, LAT1)
bg_ = np.linspace(0.55, 0.85, H)[:, None, None] * np.array([0.72, 0.86, 1.0]); f = air[..., None] * 0.9; v = enc(day[..., :3] * 0.8) ** 2; v = v * (1 - f) + np.array([0.60, 0.72, 0.87]) * f; k = al[..., None]; Image.fromarray(np.clip((np.where(k > 0, v, 0) * k + bg_ ** 2.2 * (1 - k)) ** (1 / 2.2) * 255, 0, 255).astype(np.uint8)).save('/home/claude/scratch/far/%s.jpg' % KIND, quality=88)
