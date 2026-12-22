"""Do the words come through once a line has been put together from its pieces? python3 hear2.py out.json"""
import sys, json, base64, re, difflib, numpy as np, soundfile as sf
from hear import heard, norm; from g2p import num
L = json.load(open(sys.argv[1])); bad = 0; say = lambda t: re.sub(r'\d+', lambda m: num(int(m[0])) if int(m[0]) < 700 else m[0], re.sub(r'(\d+)\.(\d)', lambda m: m[1] + ' point ' + m[2], t)); al = []
for x in L:
    a = np.frombuffer(base64.b64decode(x['a']), np.int16); al += [a, np.zeros(9000, np.int16)]; h = heard(a); w, g = ' '.join(norm(say(x['text']))), ' '.join(norm(say(h.replace('-', ' ')))); r = difflib.SequenceMatcher(None, w, g).ratio()
    if r < 0.85: bad += 1; print(f"{r:.2f} {x['k']:16s} {x['text']}  ->  {h}")
sf.write(sys.argv[1].replace('.json', '.wav'), np.concatenate(al), 24000); print(len(L), 'lines,', bad, 'unsure')
