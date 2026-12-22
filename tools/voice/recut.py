"""Where the pieces of each recording begin and end, from the voice's own timing of its sounds (the part of the model that plans them is quick to run by itself)."""
import os, sys, json, numpy as np, onnx, onnxruntime as ort
from kokoro_onnx.config import DEFAULT_VOCAB as V
from g2p import sounds; from tts import voice, SR
from record import jobs, key, VOICES
if not os.path.exists('dur.onnx'): onnx.utils.extract_model('kokoro.onnx', 'dur.onnx', ['tokens', 'style', 'speed'], ['/encoder/Clip_output_0'], check_model=False)
S = ort.InferenceSession('dur.onnx', providers=['CPUExecutionProvider']); VC = [voice(v) for v in VOICES]; HUSH = set('szʃʒfvθðhʧʤ'); STOP = set('pbtdkɡʔ'); VOW = set('ˈˌɑɒɔəɐɛɜaeiɪuʊʌAIWYQO')
HANN = np.hanning(384).astype(np.float32)
def cuts(j, a):
    segs = [s.replace('…', '...') for s in j[2]]; ends = np.cumsum([len(s) for s in segs]); ids, own = [], []
    for w, ps, sp, at in sounds(''.join(segs)):
        k = int(np.searchsorted(ends, at, side='right'))
        for c in ps:
            if c in V: ids.append(V[c]); own.append((k, c))
        if sp: ids.append(V[' ']); own.append((-1, ' '))
    st = VC[j[1]][len(ids)].reshape(1, -1).astype(np.float32); d = S.run(None, {'tokens': np.array([[0, *ids, 0]], np.int64), 'style': st, 'speed': np.array([j[3]], np.float32)})[0].ravel().astype(float)
    off = np.concatenate([[0], np.cumsum(d)]); off *= len(a) / off[-1]; e = np.sqrt(np.convolve(a * a, np.ones(120) / 120, 'same') + 1e-12); out = [None] * len(segs); first = {}; last = {}
    for i, (o, c) in enumerate(own):
        if o >= 0 and c not in '.,!?;:…— ': first.setdefault(o, i); last[o] = i
    live = sorted(first); raw = {}
    for k in live: raw[k] = [off[first[k] + 1], off[last[k] + 2]]
    for p, q in zip(live, live[1:]):
        A, B = raw[p][1], raw[q][0]; pause = B - A > 2600
        if pause: continue                                                    # a breath between them: the trimming below finds it
        hush = own[first[q]][1] in HUSH or own[min(first[q] + 1, len(own) - 1)][1] in HUSH and own[first[q]][1] in 'ˈˌ'; lo, hi = int(A - 1200), int(B - 120)              # (the sound runs some 30 ms ahead of the plan)
        if hush:                                                              # an s, an f or an h: where the hiss begins, not the quiet after it
            o = max(0, int(A) - 2600); h = np.array([np.abs(np.fft.rfft(a[x:x + 384] * HANN))[64:].sum() for x in range(o, int(B) + 1500, 96)]); ok = np.where(h > 0.35 * h[(np.arange(len(h)) * 96 + o > A - 1500)].max())[0] * 96 + o + 150; ok = ok[ok > A - (850 if own[last[p]][1] in STOP else 1500)]; m = int(ok[0]) if len(ok) and ok[0] < B + 200 else int(A - 800)
        elif own[first[q]][1] in VOW: m = int(A - 480)
        else: m = lo + int(np.argmin(e[lo:hi])) if hi - lo > 100 else int(B - 700)
        raw[p][1] = raw[q][0] = m
    for i, k in enumerate(live):
        s, t = raw[k]; free0 = i == 0 or raw[live[i - 1]][1] < s - 1; free1 = i + 1 == len(live) or raw[live[i + 1]][0] > t + 1
        if free0:                                                             # nothing hard up against it: begin a breath before the sound does
            lo = raw[live[i - 1]][1] if i else 0; lo = int(lo); w = np.where(e[lo:int(s) + 2400] > 0.004)[0]; w = w[w >= max(0, s - 2600 - lo)] if i == 0 else w; s = max(lo, lo + (w[0] if len(w) else int(s) - lo) - 360)
        if free1:
            hi = int(raw[live[i + 1]][0]) if i + 1 < len(live) else len(a); fr = int(s); w = np.where(e[fr:hi] > 0.010)[0]; t = min(hi, fr + (w[-1] if len(w) else 0) + 600)
        out[k] = (int(s), int(t))
    return out, [(int(x), int(y)) for x, y in raw.values()]
if __name__ == '__main__':
    J = jobs(); C = {}
    for j in J:
        k = key(j); a = np.load(f'clips/{k}.npz')['a'].astype(np.float32) / 20000; c, _ = cuts(j, a); C[k] = [list(x) if x else [-1, -1] for x in c]
    json.dump(C, open('cuts.json', 'w')); print(len(C))
