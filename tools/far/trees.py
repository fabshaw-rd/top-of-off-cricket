"""Trees for behind the low stands: grown leaf by leaf in Blender, then photographed from the side. What is kept is not a picture but what
the game needs to light one: how much sky each leaf sees (red), which way it faces (green, blue) and where the tree is (alpha).
    python3 tools/far/trees.py assets/trees.webp [size of one tree]"""
import sys, os, math, numpy as np
sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'ground')); import bl, bpy
from PIL import Image
OUT, S = sys.argv[1], int(sys.argv[2]) if len(sys.argv) > 2 else 512
unit = lambda v: v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)
def tube(P, R, n=7):
    V, T = [], []
    for i, (p, r) in enumerate(zip(P, R)):
        d = unit(P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]); a = unit(np.cross(d, [0.3, 0.1, 1.0])); b = np.cross(d, a)
        for k in range(n): t = k / n * 6.2832; V.append(p + r * (a * math.cos(t) + b * math.sin(t)))
    for i in range(len(P) - 1):
        for k in range(n): a, b = i * n + k, i * n + (k + 1) % n; T += [[a, b, a + n], [b, b + n, a + n]]
    return np.array(V), np.array(T)
def grow(kind, seed):
    """a tree one unit tall: trunk, limbs that reach for the edge of the crown, twigs, and leaves about the twigs"""
    r = np.random.default_rng(seed); wood, tips = [], []
    # how wide the crown is at each height (0 the lowest leaves, 1 the top)
    shape = {'plane': (0.20, 0.44, lambda t: np.sin(np.pi * (0.10 + 0.86 * t)) ** 0.62), 'lime': (0.16, 0.30, lambda t: np.sin(np.pi * (0.14 + 0.84 * t ** 0.85)) ** 0.75), 'gum': (0.36, 0.40, lambda t: np.sin(np.pi * (0.08 + 0.84 * t)) ** 0.55), 'pine': (0.60, 0.46, lambda t: np.sqrt(np.clip(1 - (t * 0.97) ** 2, 0, 1)) * (0.55 + 0.45 * np.clip(t * 5, 0, 1)))}[kind]
    lo, wide, f = shape; bend = np.stack([np.interp(np.arange(12), [0, 4, 8, 11], np.r_[0, np.cumsum(r.normal(0, 0.016, 3))]) for _ in range(2)], 1); H = 0.94 if kind != 'pine' else 0.84
    trunk = np.array([[bend[i][0], H * i / 11, bend[i][1]] for i in range(12)]); wood.append(tube(trunk, np.linspace(0.026 if kind != 'plane' else 0.032, 0.004, 12)))
    limbs = {'plane': 84, 'lime': 90, 'gum': 58, 'pine': 70}[kind]
    for i in range(limbs):
        t = (i + r.random()) / limbs; a = i * 2.39996 + r.normal(0, 0.35); y = lo + (1 - lo) * t * 0.97; R = wide * f(t) * r.uniform(0.62, 1.0)
        end = np.array([math.cos(a) * R, y, math.sin(a) * R]); y0 = max(lo * 0.75, y - R * r.uniform(0.7, 1.2)); y0 = min(y0, H * 0.95); k = y0 / H * 11; j = min(10, int(k)); s0 = trunk[j] + (trunk[j + 1] - trunk[j]) * (k - j)
        mid = (s0 + end) / 2 + np.array([0, -0.02 * r.random() + 0.03, 0]) + r.normal(0, 0.015, 3); u = np.linspace(0, 1, 7)[:, None]; P = (1 - u) ** 2 * s0 + 2 * u * (1 - u) * mid + u * u * end; wood.append(tube(P[:6], np.linspace(0.008, 0.0015, 6), 5)); tips += [end, P[5]]
        for q in range({'plane': 9, 'lime': 8, 'gum': 8, 'pine': 9}[kind]):
            v = r.uniform(0.45, 1.0); c = s0 * (1 - v) ** 2 + 2 * v * (1 - v) * mid + v * v * end; o = unit(r.normal(0, 1, 3)) * r.uniform(0.02, 0.085) * (1.2 if kind == 'plane' else 1.0); o[1] = abs(o[1]) * 0.7; tips.append(c + o)
    tips = np.array(tips); n = {'plane': 90, 'lime': 90, 'gum': 85, 'pine': 90}[kind]; C = np.repeat(tips, n, 0)
    o = r.normal(0, 1, C.shape); o = unit(o) * (r.random((len(C), 1)) ** 0.45) * r.uniform(0.7, 1.25, (len(tips), 1)).repeat(n, 0) * np.array([1, 0.62, 1]) * {'plane': 0.044, 'lime': 0.036, 'gum': 0.044, 'pine': 0.036}[kind]
    if kind == 'gum': o[:, 1] -= 0.012
    P = C + o; mid = np.array([0, lo + (1 - lo) * 0.45, 0]); N = unit(unit(o) * 0.8 + unit(P - mid) * 0.7 + np.array([0, 0.45, 0]) + r.normal(0, 0.55, P.shape))
    A = unit(np.cross(N, r.normal(0, 1, P.shape))); B = np.cross(N, A); sz = {'plane': 0.0105, 'lime': 0.0080, 'gum': 0.0085, 'pine': 0.0085}[kind] * r.uniform(0.7, 1.3, (len(P), 1)); w = {'plane': 0.72, 'lime': 0.75, 'gum': 0.30, 'pine': 0.20}[kind]
    if kind == 'pine': A = unit(A * 0.5 + unit(o) + np.array([0, 0.5, 0])); B = unit(np.cross(N, A)); sz *= 1.35
    V = np.stack([P - A * sz, P + B * sz * w, P + A * sz, P - B * sz * w], 1).reshape(-1, 3); i = np.arange(len(P))[:, None] * 4; T = np.concatenate([i + [0, 1, 2], i + [0, 2, 3]])
    G = np.repeat(unit(unit(o) * 0.55 + unit(P - mid) * 0.8 + np.array([0, 0.25, 0]) + N * 0.45), 4, 0)
    WV, WT, k = [], [], 0
    for v, t in wood: WV.append(v); WT.append(t + k); k += len(v)
    return V, T, G, np.concatenate(WV), np.concatenate(WT)
def shot(kind, seed, S):
    s = bl.fresh(96); s.render.film_transparent = True; s.cycles.max_bounces = 3; s.cycles.diffuse_bounces = 3; bg = s.world.node_tree.nodes.get('Background') or s.world.node_tree.nodes.new('ShaderNodeBackground')
    if not s.world.node_tree.nodes.get('World Output'): o = s.world.node_tree.nodes.new('ShaderNodeOutputWorld'); s.world.node_tree.links.new(bg.outputs[0], o.inputs[0])
    V, T, G, WV, WT = grow(kind, seed); wide = 1.04; m = max(np.abs(V[:, 0]).max() * 2.02, V[:, 1].max() * 1.01, wide * 0.8)
    leaf = bl.mesh('leaf', V, T, cols={'alb': np.full_like(V, 0.42), 'nrm': np.stack([G[:, 0] * 0.5 + 0.5, G[:, 1] * 0.5 + 0.5, np.zeros(len(G))], 1)}); wd = bl.mesh('wood', WV, WT, cols={'alb': np.full_like(WV, 0.30), 'nrm': np.concatenate([np.full((len(WV), 1), 0.5), np.full((len(WV), 1), 0.5), np.ones((len(WV), 1))], 1)})
    lit = bl.material('lit'); leaf.data.materials.append(lit); wd.data.materials.append(lit)
    c = bpy.data.cameras.new('c'); ob = bpy.data.objects.new('c', c); s.collection.objects.link(ob); s.camera = ob; c.type = 'ORTHO'; c.ortho_scale = m; ob.location = (0, -5, m / 2 - 0.004); ob.rotation_euler = (math.pi / 2, 0, 0); s.render.resolution_x = s.render.resolution_y = S; s.render.resolution_percentage = 100
    s.render.image_settings.file_format = 'PNG'; s.render.image_settings.color_mode = 'RGBA'; s.view_settings.view_transform = 'Raw'
    s.render.filepath = '/tmp/t_a.png'; bpy.ops.render.render(write_still=True); a = np.asarray(Image.open('/tmp/t_a.png')).astype(float)
    em = bpy.data.materials.new('n'); em.use_nodes = True; nt = em.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); e = nt.nodes.new('ShaderNodeEmission'); at = nt.nodes.new('ShaderNodeAttribute'); at.attribute_name = 'nrm'; nt.links.new(at.outputs[0], e.inputs[0]); nt.links.new(e.outputs[0], o.inputs[0])
    for x in (leaf, wd): x.data.materials.clear(); x.data.materials.append(em)
    s.render.filepath = '/tmp/t_n.png'; bpy.ops.render.render(write_still=True); n = np.asarray(Image.open('/tmp/t_n.png')).astype(float)
    al = a[..., 3]; bark = n[..., 2] > 128; sky = a[..., 0]; sky = np.clip(sky / np.percentile(sky[al > 128], 99.3), 0, 1) * 255; out = np.stack([sky, n[..., 0], n[..., 1], al], -1)
    return out, bark, m
def bleed(im):                                                                   # colour carried out past the edge, so that smaller copies do not go dark there
    import cv2
    c, a = im[..., :3].astype(np.float32), (im[..., 3:4] / 255).astype(np.float32); acc, w = c * a, a.copy()
    for k in (3, 7, 15, 31): b, bw = cv2.blur(c * a, (k, k)), cv2.blur(a, (k, k))[..., None]; m = w < 0.02; acc = np.where(m, b, acc); w = np.where(m, bw, w)
    return np.concatenate([np.where(w > 1e-4, acc / np.maximum(w, 1e-4), [128, 128, 160]), im[..., 3:4]], -1)
if __name__ == '__main__':
    sheet = np.zeros((S * 2, S * 2, 4)); info = {}
    for i, (kind, seed) in enumerate([('plane', 3), ('lime', 8), ('gum', 5), ('pine', 2)]):
        im, bark, m = shot(kind, seed, S); x, y = (i % 2) * S, (i // 2) * S; sheet[y:y + S, x:x + S] = bleed(im); info[kind] = round(m, 3); print(kind, 'width of the picture', m, 'covered', (im[..., 3] > 128).mean())
    Image.fromarray(np.clip(sheet, 0, 255).astype(np.uint8), 'RGBA').save(OUT, quality=82, alpha_quality=90, method=6, exact=True); print(OUT, os.path.getsize(OUT), info)
