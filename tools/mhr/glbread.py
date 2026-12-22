import numpy as np, json, struct
def load(fn):
    b=open(fn,'rb').read(); n=struct.unpack('<I',b[12:16])[0]; doc=json.loads(b[20:20+n]); bin=b[20+n+8:]
    T={5120:np.int8,5121:np.uint8,5122:np.int16,5123:np.uint16,5125:np.uint32,5126:np.float32}; S={'SCALAR':1,'VEC2':2,'VEC3':3,'VEC4':4,'MAT4':16}
    def acc(i): a=doc['accessors'][i]; v=doc['bufferViews'][a['bufferView']]; o=v.get('byteOffset',0)+a.get('byteOffset',0); t=T[a['componentType']]; k=S[a['type']]; return np.frombuffer(bin,t,a['count']*k,o).reshape(-1,k)
    pr=doc['meshes'][0]['primitives']; at={k:acc(v) for k,v in pr[0]['attributes'].items()}; return doc, at, {doc['materials'][p['material']]['name']:acc(p['indices']).reshape(-1,3) for p in pr}
