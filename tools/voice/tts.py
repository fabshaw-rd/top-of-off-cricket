"""Kokoro, opened up so that it also says how long it spent on each sound."""
import numpy as np, onnx, onnxruntime as ort, os
from kokoro_onnx.config import DEFAULT_VOCAB as V
from g2p import sounds, num
if not os.path.exists('kd.onnx'):
    m = onnx.load('kokoro.onnx'); m.graph.output.append(onnx.helper.make_empty_tensor_value_info('/encoder/Clip_output_0')); onnx.save(m, 'kd.onnx')
so = ort.SessionOptions(); so.intra_op_num_threads = int(os.environ.get('TH', 2)); S = ort.InferenceSession('kd.onnx', so, providers=['CPUExecutionProvider']); VO = np.load('voices.bin')
def voice(spec):
    """'bm_george' or a blend such as 'bm_george:0.7+bm_fable:0.3'"""
    out = 0
    for p in spec.split('+'): n, _, w = p.partition(':'); out = out + VO[n] * float(w or 1)
    return out
SR = 24000
def say(segs, vc, speed):
    """segs: pieces of one sentence. Returns the sound of the whole, and for each piece where it starts and stops (samples), cut in the quietest place"""
    segs = [s.replace('…', '...') for s in segs]; text = ''.join(segs); ends = np.cumsum([len(s) for s in segs]); W = sounds(text); ids, own = [], []
    for w, ps, sp, at in W:
        k = int(np.searchsorted(ends, at, side='right'))
        for c in ps:
            if c in V: ids.append(V[c]); own.append((k, c))
        if sp: ids.append(V[' ']); own.append((-1, ' '))
    st = vc[len(ids)]; st = st.reshape(1, -1).astype(np.float32); a, d = S.run(['audio', '/encoder/Clip_output_0'], {'tokens': np.array([[0, *ids, 0]], np.int64), 'style': st, 'speed': np.array([speed], np.float32)})
    a = a.ravel(); d = d.ravel().astype(float); off = np.concatenate([[0], np.cumsum(d)]); off = off * len(a) / off[-1]; e = np.sqrt(np.convolve(a * a, np.ones(240) / 240, 'same') + 1e-12)
    cuts = [None] * len(segs)
    for k in range(len(segs)):
        t = [i for i, (o, c) in enumerate(own) if o == k and c not in '.,!?;:…—']
        if t: cuts[k] = [off[t[0] + 1], off[t[-1] + 2]]
    live = [k for k in range(len(segs)) if cuts[k]]
    for a_, b_ in zip(live, live[1:]):                                       # between two pieces: the quietest moment
        lo, hi = int(cuts[a_][1] - 700), int(cuts[b_][0] + 500); lo = max(lo, int((cuts[a_][0] + cuts[a_][1]) / 2)); hi = min(hi, int((cuts[b_][0] + cuts[b_][1]) / 2)); m = lo + int(np.argmin(e[lo:hi])) if hi > lo else int(cuts[b_][0]); cuts[a_][1] = m; cuts[b_][0] = m
    if live: cuts[live[0]][0] = 0; cuts[live[-1]][1] = len(a)
    on = e > 0.012; lev = np.sqrt((a[on[:len(a)]] ** 2).mean()) if on.any() else 0.1; g = 0.12 / lev; out = []
    for k in range(len(segs)):
        if not cuts[k]: out.append(None); continue
        s, t = int(cuts[k][0]), int(cuts[k][1]); w = np.where(e[s:t] > 0.0075)[0]
        if not len(w): out.append(None); continue
        s2, t2 = s + w[0], s + w[-1]; s2 = max(s, s2 - 240); t2 = min(t, t2 + 480); out.append((s2, t2))
    return a * g, out
if __name__ == '__main__':
    import soundfile as sf, time; vc = voice('bm_george'); t0 = time.time()
    a, c = say(['Qureshi', ' finds the gap ', 'through the covers', '. Four.'], vc, 1.12); print(len(a) / SR, [(round(x[0] / SR, 3), round(x[1] / SR, 3)) for x in c], round(time.time() - t0, 1)); sf.write('x.wav', a, SR)
