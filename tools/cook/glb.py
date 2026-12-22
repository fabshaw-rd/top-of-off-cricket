"""A small writer for binary glTF 2.0 (.glb) files with one skinned mesh."""
import json, struct
import numpy as np

FLOAT, UBYTE, USHORT, UINT, BYTE = 5126, 5121, 5123, 5125, 5120


class Glb:
    def __init__(self):
        self.bin = bytearray()
        self.views, self.accessors = [], []

    def _view(self, data, target=None):
        while len(self.bin) % 4:
            self.bin.append(0)
        v = {'buffer': 0, 'byteOffset': len(self.bin), 'byteLength': len(data)}
        if target:
            v['target'] = target
        self.bin.extend(data)
        self.views.append(v)
        return len(self.views) - 1

    def accessor(self, arr, ctype, kind, normalized=False, target=None, minmax=False):
        dt = {FLOAT: '<f4', UBYTE: 'u1', USHORT: '<u2', UINT: '<u4', BYTE: 'i1'}[ctype]
        a = np.ascontiguousarray(arr, dtype=dt)
        acc = {'bufferView': self._view(a.tobytes(), target), 'componentType': ctype, 'count': int(a.shape[0]), 'type': kind}
        if normalized:
            acc['normalized'] = True
        if minmax:
            acc['min'] = [float(x) for x in a.min(axis=0)]
            acc['max'] = [float(x) for x in a.max(axis=0)]
        self.accessors.append(acc)
        return len(self.accessors) - 1

    def image(self, data):
        return self._view(data)

    def write(self, path, doc):
        doc = dict(doc)
        while len(self.bin) % 4:
            self.bin.append(0)
        doc['bufferViews'] = self.views
        doc['accessors'] = self.accessors
        doc['buffers'] = [{'byteLength': len(self.bin)}]
        js = json.dumps(doc, separators=(',', ':')).encode('utf8')
        while len(js) % 4:
            js += b' '
        total = 12 + 8 + len(js) + 8 + len(self.bin)
        with open(path, 'wb') as f:
            f.write(struct.pack('<4sII', b'glTF', 2, total))
            f.write(struct.pack('<I4s', len(js), b'JSON'))
            f.write(js)
            f.write(struct.pack('<I4s', len(self.bin), b'BIN\x00'))
            f.write(bytes(self.bin))
        return total
