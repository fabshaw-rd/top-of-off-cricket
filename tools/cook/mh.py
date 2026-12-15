"""Reads the open MakeHuman body data (base mesh, shape targets, rigs, skin weights).

All of that data is CC0 (see LICENSE.ASSETS.md in the MPFB2 repository). This module only
parses data files; nothing from the repository is executed.
"""
import gzip, json, os
import numpy as np

N_BODY = 13380            # vertices 0..13379 are the body itself; the rest are helpers and joint cubes


class Base:
    def __init__(self, data_dir):
        self.dir = data_dir
        self.v, self.vt, self.faces, self.face_uv, self.face_group = self._read_obj(os.path.join(data_dir, '3dobjs', 'base.obj'))
        groups = json.load(open(os.path.join(data_dir, 'mesh_metadata', 'basemesh_vertex_groups.json')))
        self.groups = {}
        for name, ranges in groups.items():
            idx = []
            for a, b in ranges:
                idx.extend(range(a, b + 1))
            self.groups[name] = np.array(idx, dtype=np.int64)

    @staticmethod
    def _read_obj(path):
        v, vt, faces, fuv, fg = [], [], [], [], []
        group = ''
        with open(path) as f:
            for line in f:
                if line.startswith('v '):
                    p = line.split(); v.append((float(p[1]), float(p[2]), float(p[3])))
                elif line.startswith('vt '):
                    p = line.split(); vt.append((float(p[1]), float(p[2])))
                elif line.startswith('g '):
                    group = line.split()[1]
                elif line.startswith('f '):
                    p = line.split()[1:]
                    vi = [int(x.split('/')[0]) - 1 for x in p]
                    ti = [int(x.split('/')[1]) - 1 if '/' in x and x.split('/')[1] else -1 for x in p]
                    if len(vi) == 3:
                        vi.append(vi[2]); ti.append(ti[2])
                    faces.append(vi[:4]); fuv.append(ti[:4]); fg.append(group)
        return (np.array(v, dtype=np.float64), np.array(vt, dtype=np.float64), np.array(faces, dtype=np.int64),
                np.array(fuv, dtype=np.int64), np.array(fg))

    def target(self, rel):
        """A shape target as (indices, offsets)."""
        path = os.path.join(self.dir, 'targets', rel + '.target.gz')
        idx, off = [], []
        with gzip.open(path, 'rt') as f:
            for line in f:
                p = line.split()
                if len(p) == 4 and not line.startswith('#'):
                    idx.append(int(p[0])); off.append((float(p[1]), float(p[2]), float(p[3])))
        return np.array(idx, dtype=np.int64), np.array(off, dtype=np.float64).reshape(-1, 3)

    def morph(self, recipe):
        """recipe: list of (target path, weight). Returns morphed vertex positions (decimetres)."""
        v = self.v.copy()
        for rel, w in recipe:
            if abs(w) < 1e-9:
                continue
            idx, off = self.target(rel)
            if len(idx):
                v[idx] += off * w
        return v

    def rig(self, name):
        d = json.load(open(os.path.join(self.dir, 'rigs', 'standard', 'rig.%s.json' % name)))
        bones = d['bones'] if 'bones' in d else d
        w = json.load(open(os.path.join(self.dir, 'rigs', 'standard', 'weights.%s.json' % name)))['weights']
        return bones, w

    def joint_pos(self, spec, v):
        if spec['strategy'] == 'CUBE':
            return v[self.groups[spec['cube_name']]].mean(axis=0)
        if spec['strategy'] == 'MEAN':
            return v[np.array(spec['vertex_indices'])].mean(axis=0)
        if spec['strategy'] == 'VERTEX':
            return v[spec['vertex_index']].copy()
        return np.array(spec['default_position'], dtype=np.float64)


def macro_recipe(muscle=0.5, weight=0.5, proportions=0.5, height=0.5, race=(1 / 3, 1 / 3, 1 / 3)):
    """Target weights for an adult (25 year old) man, following MakeHuman's macro rules."""
    def tri(x):                                   # (min, average, max) factors for a 0..1 slider
        return max(0.0, 1 - 2 * x), 1 - abs(2 * x - 1), max(0.0, 2 * x - 1)
    mus = dict(zip(('minmuscle', 'averagemuscle', 'maxmuscle'), tri(muscle)))
    wei = dict(zip(('minweight', 'averageweight', 'maxweight'), tri(weight)))
    out = []
    for r, rw in zip(('caucasian', 'asian', 'african'), race):
        out.append(('macrodetails/%s-male-young' % r, rw))
    for m, mw in mus.items():
        for w, ww in wei.items():
            k = mw * ww
            if k <= 0:
                continue
            out.append(('macrodetails/universal-male-young-%s-%s' % (m, w), k))
            if proportions > 0.5:
                out.append(('macrodetails/proportions/male-young-%s-%s-idealproportions' % (m, w), k * (2 * proportions - 1)))
            elif proportions < 0.5:
                out.append(('macrodetails/proportions/male-young-%s-%s-uncommonproportions' % (m, w), k * (1 - 2 * proportions)))
            if height > 0.5:
                out.append(('macrodetails/height/male-young-%s-%s-maxheight' % (m, w), k * (2 * height - 1)))
            elif height < 0.5:
                out.append(('macrodetails/height/male-young-%s-%s-minheight' % (m, w), k * (1 - 2 * height)))
    return out
