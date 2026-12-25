"""Only the helmet and the pads again, into a gear.json that is already there:   python3 gear_fine.py gear.json   (then cook_gear_lod.js)"""
import sys, json, numpy as np, gear_head as GH, gear_body as GB, gear_export as GE
G = json.load(open(sys.argv[1])); F4 = np.load(GB.BODY)['faces']; F4 = F4[(GB.BP[F4][:, :, 1] > 1.5).all(1)]; head = [(GB.BP, np.concatenate([F4[:, [0, 1, 2]], F4[:, [0, 2, 3]]]))]
for k, g, ex, org in (('helmet', GH.helmet(), head, GB.J['Head']), ('pad', GB.pads(), None, (0, 0, 0)), ('kpad', GB.pads(True), None, (0, 0, 0))): m = GE.put(g, ex); G[k] = GE.pack(m, org); print(k, len(m['f']))
json.dump(G, open(sys.argv[1], 'w'))
