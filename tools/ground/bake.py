"""The light in the stands, worked out by Blender once and kept with the shapes: how much sky every corner sees, what the sunlit grass and walls throw
back at it, whether the sun reaches it, and what the lamps do at night. The same for every seat, for the people who will sit there.
python3 bake.py ground out.npz [samples [old.npz [near]]]      with the old file only what has changed since, and what stands near it (metres), is measured anew"""
import math, sys, time, numpy as np, bpy
from geo import *; import stand, pavilion, extras, grounds, bl
PAV = (21.5, 4.2)                                                                 # how far out a pavilion stands, and how high
SUNS = dict(sunny=[-0.66, 0.53, 0.36], hazy=[-0.55, 0.62, 0.36], golden=[-0.78, 0.43, 0.38]); GRASS = (0.075, 0.125, 0.030)
unit = lambda v: np.asarray(v, float) / np.linalg.norm(v)
SEATS = 360                                                                       # the light on the people: so many places round the ground, for each row

def shape(L):                                                                      # the stands, then (from corner n on) the pavilion and what else stands in the gaps
    a = stand.build(L).done(); parts, people, face, n = [a], np.zeros((0, 3)), 0.0, len(a['P'])
    if L['pav']: M, people = pavilion.HOUSES[L['pav'][0]](); M, people, face = pavilion.place(M, people, L['gaps'][L['pav'][1]][0], *PAV); parts.append(M.done())
    if L['more']: M = Mesh(); extras.add(M, L); parts.append(M.done())
    m, at = {k: [] for k in a}, 0
    for q in parts: [m[k].append(q[k] + (at if k == 'I' else 0)) for k in m]; at += len(q['P'])
    return {k: np.concatenate(v) for k, v in m.items()}, n, people, face
def seats():                                                                      # chest height, and the way they look
    P_, N_ = [], []; th = (np.arange(SEATS) + 0.5) / SEATS * TAU
    for T in (stand.LO, stand.HI):
        for r in range(T['rows']): d = T['d0'] + (T['d1'] - T['d0']) * (r + 0.36) / T['rows']; y = T['y0'] + (T['y1'] - T['y0']) * r / T['rows'] + 0.12; P_.append(P(th, d, y + 0.45)); N_.append(np.stack([-np.cos(th) * 0.86, 0 * th + 0.5, -np.sin(th) * 0.86], -1))
    return np.concatenate(P_), np.concatenate(N_)

def corners(m):                                                                   # where to measure: a little in from every corner, a finger's breadth off the wall
    I = m['I'].reshape(-1, 3); c = np.zeros_like(m['P']); k = np.zeros(len(c)); mid = m['P'][I].mean(1)
    for j in range(3): np.add.at(c, I[:, j], mid); np.add.at(k, I[:, j], 1)
    c = c / np.maximum(k, 1)[:, None]; d = c - m['P']; l = np.linalg.norm(d, axis=1, keepdims=True); return m['P'] + d * np.minimum(0.16, 0.30 / np.maximum(l, 1e-6)) + m['N'] * 0.02
def probes(p, n):                                                                 # a tiny triangle at each, looking the right way
    up = np.where(np.abs(n[:, 1:2]) < 0.9, [[0, 1.0, 0]], [[1.0, 0, 0]]); u = np.cross(n, up); u /= np.linalg.norm(u, axis=1, keepdims=True); v = np.cross(n, u); s = 0.004; q = np.stack([p + u * s, p - u * s * 0.5 + v * s * 0.87, p - u * s * 0.5 - v * s * 0.87], 1); t = np.arange(len(p) * 3).reshape(-1, 3)
    f = np.cross(q[:, 1] - q[:, 0], q[:, 2] - q[:, 0]); w = (f * n).sum(1) < 0; t[w] = t[w][:, [0, 2, 1]]; return q.reshape(-1, 3), t

def scene(m, spp):
    s = bl.fresh(spp); I = m['I'].reshape(-1, 3); solid = m['K'][I[:, 0]] % 4; alb = paint(m); glow = np.zeros_like(alb); kind = m['K'] // 4
    for name, st in (('stone', (1, 2)), ('sheet', (3,))):
        t = I[np.isin(solid, st)]; u, inv = np.unique(t, return_inverse=True); ob = bl.mesh(name, m['P'][u], inv.reshape(-1, 3), cols=dict(alb=alb[u] * (0.42 if name == 'sheet' else 1))); ob.data.materials.append(bl.material(name, clear=name == 'sheet'))
    n = 96; th = np.linspace(0, TAU, n + 1)[:-1]; v = np.concatenate([[[0, -0.02, 0]], P(th, 6.5, -0.02), P(th, 260, -0.02)]); t = [[0, 1 + (i + 1) % n, 1 + i] for i in range(n)] + [q for i in range(n) for q in ([1 + i, 1 + (i + 1) % n, 1 + n + i], [1 + (i + 1) % n, 1 + n + (i + 1) % n, 1 + n + i])]
    g = bl.mesh('grass', v, np.array(t), cols=dict(alb=np.tile(GRASS, (len(v), 1)))); g.data.materials.append(bl.material('grass')); return s
def world(s, f):                                                                  # f: how bright the sky is straight up and at its edge
    nt = s.world.node_tree; N, K = nt.nodes, nt.links; N.clear(); o = N.new('ShaderNodeOutputWorld'); b = N.new('ShaderNodeBackground'); g = N.new('ShaderNodeTexCoord'); x = N.new('ShaderNodeSeparateXYZ'); K.new(g.outputs['Generated'], x.inputs[0]); r = N.new('ShaderNodeValToRGB'); r.color_ramp.elements[0].position = 0; r.color_ramp.elements[1].position = 1
    for i, e in enumerate(r.color_ramp.elements): e.color = (f[1 - i],) * 3 + (1,)
    st = N.new('ShaderNodeMath'); st.operation = 'GREATER_THAN'; st.inputs[1].default_value = 0; K.new(x.outputs[2], st.inputs[0]); K.new(x.outputs[2], r.inputs[0]); m = N.new('ShaderNodeVectorMath'); m.operation = 'SCALE'; K.new(r.outputs[0], m.inputs[0]); K.new(st.outputs[0], m.inputs['Scale']); K.new(m.outputs[0], b.inputs[0]); b.inputs[1].default_value = 1; K.new(b.outputs[0], o.inputs[0])
def lamp(s, kind, at, to, power, col, **o):
    from mathutils import Vector
    l = bpy.data.lights.new('l', kind); l.energy = power; l.color = col; [setattr(l, k, v) for k, v in o.items()]; ob = bpy.data.objects.new('l', l); s.collection.objects.link(ob); a, b = Vector(bl.turn(np.asarray(at, float))), Vector(bl.turn(np.asarray(to, float))); ob.location = a; ob.rotation_euler = (b - a).to_track_quat('-Z', 'Y').to_euler(); return ob
def shine(name, quads, col, power):                                               # flat things that give light: quads [n,4,3] looking their own way
    q = np.asarray(quads, float).reshape(-1, 4, 3); t = np.arange(len(q))[:, None] * 4 + [[0, 1, 2, 0, 2, 3]]; ob = bl.mesh(name, q.reshape(-1, 3), t.reshape(-1, 3), cols=dict(alb=np.zeros((len(q) * 4, 3)), glow=np.repeat(np.broadcast_to(np.asarray(col, float), (len(q), 3)), 4, 0))); ob.data.materials.append(bl.material(name, glow='glow', power=power)); ob.visible_shadow = False; return ob      # (what hangs on a wall must not darken the wall behind it)
LAMPS = ('flood', 'house', 'rooms', 'pavilion')                                    # each lot by itself: how strong it is to be is settled in pack.py
def night(s, m, lot, n, L):
    kind, p = m['K'] // 4, m['P'] + m['N'] * 0.012; U = m['U']; ours = np.arange(len(p)) >= n; q = lambda sel: p[sel].reshape(-1, 4, 3); warm, cool = (1.0, 0.74, 0.46), (0.90, 0.95, 1.0); gap = lambda th: any(abs((th - g[0] + math.pi) % TAU - math.pi) < g[1] + 0.02 for g in L['gaps'])
    e = kind == KIND['plain']; c = np.clip((U[:, 0] * 16).astype(int), 0, 15); up = p[:, 1] > 38; bulb, lamp_ = e & (c == PLAIN.index('warm')), e & (c == PLAIN.index('lamp'))
    if lot == 'flood':                                                            # the four towers, and the rows along the edge of the roof
        for i in range(4 if L['towers'] else 0): th = TAU * (i + 0.5) / 4; lamp(s, 'SPOT', P(np.array(th), 52.0, 68.0).reshape(3), [0, 0, 0], 4.6e5, (0.95, 0.98, 1.0), spot_size=1.12, spot_blend=0.55, shadow_soft_size=2.5)
        shine('roof lamps', q(lamp_ & up & ~ours), cool, 40 if L['towers'] else 95)
    if lot == 'house':                                                            # under the roof: a pool of light for every bay of the upper deck, and a softer one on the wall behind
        for i in range(60):
            th = (i + 0.5) / 60 * TAU
            if gap(th): continue
            c_ = lambda d, y: P(np.array(th), np.array(float(d)), np.array(float(y))).reshape(3); lamp(s, 'SPOT', c_(33.5, 38.2), c_(32.5, 20), 1500, (1.0, 0.86, 0.66), spot_size=1.9, spot_blend=0.8, shadow_soft_size=0.3); lamp(s, 'SPOT', c_(40.2, 35.2), c_(42.8, 31), 260, warm, spot_size=2.2, spot_blend=1.0, shadow_soft_size=0.2)
        shine('small', q(bulb & ~ours), warm, 10); shine('tunnels', q(lamp_ & ~up), cool, 16)
        if L['roof'] in ('tents', 'vaults'):                                       # a roof worth looking at is lit from below as well
            for x in stand.bays(0, TAU)[:-1] + stand.BAY / 2:
                if not gap(x): c_ = lambda d, y: P(np.array(x), np.array(float(d)), np.array(float(y))).reshape(3); lamp(s, 'SPOT', c_(41.8, 32.6), c_(33.5, 41), 1500, (1.0, 0.84, 0.62), spot_size=1.7, spot_blend=1.0, shadow_soft_size=0.3)
    if lot == 'rooms':                                                            # the boxes: their windows, as one long lamp; the ribbon above them
        b = (kind == KIND['box']) & ~ours; f = np.abs(p[:, 1] - 13.7) < 1.5; shine('boxes', q(b & f), warm, 1.5); shine('floors', q(b & ~f), warm, 0.8)
        th = np.linspace(0, TAU, 181); th = [(a, b_) for a, b_ in zip(th[:-1], th[1:]) if not gap((a + b_) / 2)]; shine('ribbon', [[pt_(b_, 21.30, 14.9), pt_(a, 21.30, 14.9), pt_(a, 21.30, 16.0), pt_(b_, 21.30, 16.0)] for a, b_ in th], (0.85, 0.92, 1.0), 0.55)
    if lot == 'pavilion' and L['pav']:                                            # lit from below as such buildings are; and its own windows and lanterns
        shine('doors', q((kind == KIND['door']) & ours), (1.0, 0.68, 0.36), 1.6); shine('lanterns', q(bulb & ours), warm, 10)
        o = pt_(L['gaps'][L['pav'][1]][0], *PAV); z = -unit([o[0], 0, o[2]]); x = np.cross([0, 1, 0], z); w = lambda a, b_, c_: o + x * a + np.array([0, b_, 0]) + z * c_
        if L['pav'][0] == 'cape':                                                 # white walls under a pergola: small lamps along the wall, larger ones on the beam for the gables
            for a in np.arange(-25.07, 26, 3.857): lamp(s, 'SPOT', w(a, 5.9, 2.9), w(a, 8.2, 0), 60, (1.0, 0.76, 0.48), spot_size=2.0, spot_blend=1.0, shadow_soft_size=0.15)
            for a, h_, e_ in ((-17.4, 13.5, 260), (0, 14.8, 420), (17.4, 13.5, 260)): [lamp(s, 'SPOT', w(a + f * 2.4, 9.4, 4.3), w(a - f * 0.4, h_, 0.2), e_, (1.0, 0.80, 0.55), spot_size=1.5, spot_blend=1.0, shadow_soft_size=0.15) for f in (-1, 1)]
            for a in np.arange(-24, 25, 6): lamp(s, 'SPOT', w(a, 3.9, 7.5), w(a, 4.6, 3.8), 90, (1.0, 0.76, 0.48), spot_size=2.2, spot_blend=1.0, shadow_soft_size=0.3)
            return
        # both towers, the gable, and along the front
        for a in (-25.75, 25.75): [lamp(s, 'SPOT', w(a + e_, 3.6, 5.2), w(a + e_ * 0.6, 14, 0.5), 620, (1.0, 0.72, 0.42), spot_size=1.35, spot_blend=1.0, shadow_soft_size=0.15) for e_ in (-1.6, 1.6)]; lamp(s, 'SPOT', w(a, 13.6, 7.5), w(a, 19.5, 0), 260, (1.0, 0.78, 0.5), spot_size=1.1, spot_blend=1, shadow_soft_size=0.2)
        for a in (-3.4, 3.4): lamp(s, 'SPOT', w(a, 10.8, 5.4), w(a * 0.4, 18.5, 1.0), 520, (1.0, 0.76, 0.48), spot_size=1.3, spot_blend=1.0, shadow_soft_size=0.15)
        for a in list(np.arange(-20.75, -5, 3.5)) + list(np.arange(6.75, 22, 3.5)): lamp(s, 'SPOT', w(a, 4.7, 4.6), w(a, 14, 2.6), 110, (1.0, 0.72, 0.42), spot_size=1.2, spot_blend=1.0, shadow_soft_size=0.15)
pt_ = lambda th, d, y: P(np.array(float(th)), np.array(float(d)), np.array(float(y))).reshape(3)

def measure(s, p, n, parts):                                                      # light on each, as a white wall there would shine
    t0 = time.time(); q, t = probes(p, n); ob = bl.mesh('probes', q, t); mat = bpy.data.materials.new('probe'); mat.use_nodes = True; ob.data.materials.append(mat); nt = mat.node_tree; nt.nodes.clear(); o = nt.nodes.new('ShaderNodeOutputMaterial'); d = nt.nodes.new('ShaderNodeBsdfDiffuse'); d.inputs[0].default_value = (1, 1, 1, 1); nt.links.new(d.outputs[0], o.inputs[0])
    for k in ('visible_diffuse', 'visible_glossy', 'visible_transmission', 'visible_shadow', 'visible_volume_scatter'): setattr(ob, k, False)
    c = ob.data.color_attributes.new('light', 'FLOAT_COLOR', 'CORNER'); ob.data.color_attributes.active_color = c; ob.data.attributes.active_color = c; bpy.context.view_layer.objects.active = ob; ob.select_set(True); s.render.bake.target = 'VERTEX_COLORS'; s.render.bake.margin = 0
    bpy.ops.object.bake(type='DIFFUSE', pass_filter=set(parts), target='VERTEX_COLORS', use_clear=True); a = np.empty(len(t) * 3 * 4, np.float32); ob.data.color_attributes['light'].data.foreach_get('color', a); a = a.reshape(-1, 3, 4)[..., :3].mean(1); bpy.data.objects.remove(ob, do_unlink=True); print('  measured', len(p), 'in', round(time.time() - t0), 's, mean', a.mean(0).round(3), flush=True); return a
def sunned(m, n, p, nr):                                                          # does the sun reach it? (the roofs are left out: the game works their shade out itself, sharp and for any hour)
    from mathutils.bvhtree import BVHTree; from mathutils import Vector
    I = m['I'].reshape(-1, 3); c = m['P'][I].mean(1); k = m['K'][I[:, 0]] % 4; keep = np.isin(k, (1, 2)) & ((c[:, 1] < 35) | (I[:, 0] >= n)); t = BVHTree.FromPolygons(m['P'].tolist(), I[keep].tolist(), all_triangles=True); out = np.zeros((len(p), len(SUNS))); r = np.random.RandomState(3); t0 = time.time()
    for j, d in enumerate(SUNS.values()):
        d = unit(d); lit = np.nonzero((nr @ d) > 0.01)[0]
        for i in lit:
            o = Vector(p[i]); h = 0
            for q in range(3): e = r.normal(0, 0.006, 3); h += t.ray_cast(o, Vector(d + e), 400)[0] is None
            out[i, j] = h / 3
        print('  sun', list(SUNS)[j], round(time.time() - t0), 's', flush=True)
    return out
def weld(p, n, v):                                                                # corners that meet and look the same way agree with one another, about the light and about which way that is
    key = np.round(p * 200).astype(np.int64); _, inv = np.unique(key, axis=0, return_inverse=True); inv = inv.ravel(); o = np.argsort(inv, kind='stable'); cut = np.nonzero(np.diff(inv[o]))[0] + 1; v = v.copy(); n1 = n.copy()
    for g in np.split(o, cut):
        if len(g) < 2: continue
        left = list(g)
        while left:
            a = left[0]; near = [b for b in left if n[a] @ n[b] > 0.88]; v[near] = v[near].mean(0); t = n[near].sum(0); n1[near] = t / np.linalg.norm(t); left = [b for b in left if b not in near]
    return v, n1
def kept(m, sp, pp, old, near=7.0):                                               # for every place to measure: where it stands in the old file, or -1 if it has to be measured
    from scipy.spatial import cKDTree
    key = lambda q: np.concatenate([np.round(q['P'] * 500), q['K'][:, None], np.round(q['U'] * 500)], 1).astype(np.int64)
    def nth(k):                                                                   # corners alike in all of that are told apart by which comes first
        _, i = np.unique(k, axis=0, return_inverse=True); i = i.ravel(); o = np.argsort(i, kind='stable'); st = np.r_[0, np.nonzero(np.diff(i[o]))[0] + 1]; c = np.arange(len(o)) - np.repeat(st, np.diff(np.r_[st, len(o)])); r = np.empty(len(o), int); r[o] = c; return np.c_[k, r]
    a, b = nth(key(m)), nth(key(old)); _, i = np.unique(np.concatenate([b, a]), axis=0, return_inverse=True); i = i.ravel(); at = np.full(i.max() + 1, -1); at[i[:len(b)]] = np.arange(len(b)); mine = at[i[len(b):]]; gone = np.ones(len(b), bool); gone[mine[mine >= 0]] = False
    far = len(old['seats']) == len(sp) and len(old['members']) == len(pp); own = np.concatenate([mine, np.arange(len(sp) + len(pp)) + len(b) if far else np.full(len(sp) + len(pp), -1)]); new = np.concatenate([m['P'][mine < 0], old['P'][gone]])
    if len(new): own[cKDTree(new).query(np.concatenate([m['P'], sp, pp]), distance_upper_bound=near)[0] < near] = -1
    return own
if __name__ == '__main__':
    key, out, spp = sys.argv[1], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 40; L = grounds.G[key]; m, n, people, face = shape(L); p, nr = corners(m), m['N']; sp, sn = seats(); pp = people + [0, 0.75, 0]; pn = np.tile(unit([math.sin(face), 0.55, math.cos(face)]), (len(pp), 1)); allp, alln = np.concatenate([p, sp, pp]), np.concatenate([nr, sn, pn]); print(key, len(p), 'corners,', len(m['I']) // 3, 'triangles,', len(pp), 'members', flush=True)
    if len(sys.argv) > 4:
        old = dict(np.load(sys.argv[4])); own = kept(m, sp, pp, old, float(sys.argv[5]) if len(sys.argv) > 5 else 7.0); todo = np.nonzero(own < 0)[0]; was = np.concatenate([old['light'], old['seats'], old['members']]); whole = measure; print('  only', len(todo), 'of', len(allp), 'to measure', flush=True); turn_ = iter((0, 3) + tuple(range(9, was.shape[1], 3)))
        def measure(s, p, nr, parts): a = whole(s, p[todo], nr[todo], parts); i = next(turn_); r = was[np.maximum(own, 0), i:i + 3].copy(); r[todo] = a + (0.03 if i == 0 else 0); return r - (0.03 if i == 0 else 0)
    R = dict(split=n, people=people, face=face, **{k: m[k] for k in m})
    s = scene(m, spp); s.cycles.max_bounces = 5; s.cycles.diffuse_bounces = 4; world(s, (0.62, 1.55)); S = measure(s, allp, alln, ('DIRECT', 'INDIRECT')) + 0.03
    s = scene(m, spp); s.cycles.max_bounces = 5; s.cycles.diffuse_bounces = 4; s.world.node_tree.nodes.clear(); lamp(s, 'SUN', unit(SUNS['sunny']) * 100, [0, 0, 0], math.pi, (1, 1, 1), angle=0.01); Bn = measure(s, allp, alln, ('INDIRECT',))
    N = []
    for lot in LAMPS:
        if lot == 'pavilion' and not L['pav']: N.append(np.zeros_like(S)); continue
        s = scene(m, spp); s.cycles.max_bounces = 4; s.cycles.diffuse_bounces = 3; s.world.node_tree.nodes.clear(); night(s, m, lot, n, L); N.append(measure(s, allp, alln, ('DIRECT', 'INDIRECT'))); print('  ', lot, np.percentile(N[-1].mean(1), [50, 95, 99.5]).round(3), flush=True)
    V = sunned(m, n, allp, alln); A_ = np.concatenate([S, Bn, V] + N, 1); k = len(p); w, R['N'] = weld(m['P'], m['N'], A_[:k]); R.update(light=w.astype(np.float32), seats=A_[k:k + len(sp)].astype(np.float32), members=A_[k + len(sp):].astype(np.float32)); np.savez_compressed(out, **R); print('written', out)
