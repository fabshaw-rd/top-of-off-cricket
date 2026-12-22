"""Pictures of bodies in our own mesh, wearing our painted faces. put(name, points) then shoot([...])"""
import numpy as np, json, base64, subprocess, sys, os
sys.path.insert(0, '/home/claude/cricket/tools/cook'); import mh, body as BD
B = '/tmp/mhrshow/'; os.makedirs(B, exist_ok=True); base = mh.Base(BD.DATA); g = base.face_group == 'body'; q = base.faces[g]; uq = base.face_uv[g]
pr, inv = np.unique(np.stack([q.ravel(), uq.ravel()], 1), axis=0, return_inverse=True); inv = inv.reshape(-1, 4); uv = base.vt[pr[:, 1]].copy(); uv[:, 1] = 1 - uv[:, 1]; tri = np.concatenate([inv[:, [0, 1, 2]], inv[:, [0, 2, 3]]]); b64 = lambda a, t: base64.b64encode(np.ascontiguousarray(a, t).tobytes()).decode(); M = {}
def put(n, P, head=False):
    t = tri; 
    if head: t = t[(uv[t][:, :, 0] > 0.64).all(1) & (uv[t][:, :, 1] < 0.854).all(1)]
    M[n] = dict(v=b64(P[pr[:, 0]], np.float32), uv=b64(uv, np.float32), f=b64(t, np.uint32), w=b64(pr[:, 0], np.uint32))
def raw(n, V, F): M[n] = dict(v=b64(V, np.float32), f=b64(F, np.uint32))
def many(n, parts):
    V, F_, C, o = [], [], [], 0
    for v, f, c in parts: V.append(v); F_.append(np.asarray(f) + o); C.append(np.tile(c, (len(v), 1))); o += len(v)
    M[n] = dict(v=b64(np.vstack(V), np.float32), f=b64(np.vstack(F_), np.uint32), c=b64(np.vstack(C), np.float32))
def shoot(v): json.dump(M, open(B + 'tmesh.json', 'w')); json.dump(v, open(B + 'tviews.json', 'w')); print(subprocess.run(['node', os.path.join(os.path.dirname(os.path.abspath(__file__)), 'show.js')], cwd=B, capture_output=True, text=True).stdout[-400:])
