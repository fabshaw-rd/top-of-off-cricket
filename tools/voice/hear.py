"""Listens back to the recordings and says where the words heard differ from the words meant. python3 hear.py L|S [from] [to]"""
import sys, os, re, json, numpy as np, sherpa_onnx, difflib
from record import jobs, key
D = 'sherpa-onnx-whisper-base.en/'; R = sherpa_onnx.OfflineRecognizer.from_whisper(encoder=D + 'base.en-encoder.int8.onnx', decoder=D + 'base.en-decoder.int8.onnx', tokens=D + 'base.en-tokens.txt', num_threads=int(os.environ.get('TH', 1)))
from scipy.signal import resample_poly
def heard(a, sr=24000): s = R.create_stream(); a = resample_poly(a.astype(np.float32) / 32768, 2, 3); a = np.concatenate([np.zeros(6000), a, np.zeros(9000)]).astype(np.float32); s.accept_waveform(16000, a); R.decode_stream(s); return s.result.text
norm = lambda t: re.sub(r'[^a-z ]', '', re.sub(r'[-–]', ' ', t.lower())).split()
if __name__ == '__main__':
    J = [j for j in jobs() if j[0][0] == sys.argv[1]]; a, b = int(sys.argv[2]) if len(sys.argv) > 2 else 0, int(sys.argv[3]) if len(sys.argv) > 3 else 10 ** 9; n = bad = 0
    for j in J[a:b]:
        f = f'clips/{key(j)}.npz'
        if not os.path.exists(f): continue
        w = ''.join(j[2]); h = heard(np.load(f)['a']); n += 1; r = difflib.SequenceMatcher(None, ' '.join(norm(w)), ' '.join(norm(h))).ratio()
        if r < 0.86: bad += 1; print(f'{r:.2f} {j[0]:18s} {w}  ->  {h}', flush=True)
    print(n, 'heard,', bad, 'unsure')
