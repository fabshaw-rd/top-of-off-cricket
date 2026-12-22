"""Puts the recordings together: python3 pack.py outdir index.json [kbps=32]. One mp3 for each voice, made so that any stretch of it can be cut out and decoded by itself; the index says where each piece lies."""
import json, os, sys, subprocess, numpy as np
from record import jobs, key, SP, WK, num, VOICES
from tts import SR; from scipy.signal import butter, sosfilt
out, idx = sys.argv[1], sys.argv[2]; KB = int(sys.argv[3]) if len(sys.argv) > 3 else 32; FS = 576; FRAME = 72 * KB * 1000 // SR
SECOND = SP['second']; vals = {k: v for k, v in SP['vals'].items()}; PH = ['for ' + w for w in WK[1:10]] + ['without loss', 'all out', 'balls', 'ball', 'overs', 'over'] + ['point ' + num(i) for i in range(10)] + [w + ' for' for w in WK] + ['leading by', 'trailing by', 'level on runs', 'won by', 'won by an innings and', 'runs', 'run', 'wickets', 'wicket']
buf, pos = [[], []], [0, 0]; L, S, miss, secs = {}, [{}, {}], 0, [0, 0]
def put(v, x):
    """-> [first frame, milliseconds]"""
    x = x.astype(np.float32) / 32768; n = len(x); a, b = min(70, n // 4), min(150, n // 3); x[:a] *= np.linspace(0, 1, a); x[-b:] *= np.linspace(1, 0, b); fr = int(np.ceil(n / FS)) + 4; y = np.zeros(fr * FS, np.float32); y[FS:FS + n] = x; at = pos[v]; buf[v].append(y); pos[v] += fr; secs[v] += n / SR; return [at, round(n / SR * 1000)]
for v in (0, 1): t = np.zeros(200, np.int16); t[0:120] = 26000; put(v, np.tile([26000, -26000], 60).astype(np.int16))                     # a click at the front of each file: from it the player learns how late its decoder runs
CUT = json.load(open('cuts.json')); J = jobs()
for name, v, segs, sp, keep in J:
    f = f'clips/{key((name, v, segs, sp, keep))}.npz'
    if not os.path.exists(f): miss += 1; continue
    z = np.load(f); a = z['a']; c = CUT[key((name, v, segs, sp, keep))]
    if name[0] == 'L':
        k, i = name[1:].rsplit('.', 1); live = [j for j in range(len(segs)) if c[j][0] >= 0]; row = [0] * len(segs)
        for j in keep:
            if j not in live: continue
            s, t = c[j]; q = live.index(j); g0 = (s - c[live[q - 1]][1]) / SR * 1000 if q else 0; g1 = (c[live[q + 1]][0] - t) / SR * 1000 if q + 1 < len(live) else 0; row[j] = put(v, a[s:t]) + [int(max(0, min(420, g0))), int(max(0, min(420, g1)))]
        L.setdefault(k, {})[int(i)] = row
    else:
        t, c_, x = name[1:].split('.', 2); s, e = c[keep[0]]
        if s < 0: miss += 1; continue
        if t == 'mic': sos = butter(2, [380, 3000], 'band', fs=SR, output='sos'); a = np.clip(sosfilt(sos, a.astype(float)) * 0.9, -32767, 32767); v = 0
        r = put(v, a[s:e])
        if t == 'int' and int(x) >= 100: t, i = 'whole', int(x) // 100
        elif t == 'ph': i = PH.index(x)
        else: i = int(x)
        S[v].setdefault(t, {}).setdefault(c_, {})[i] = r
flat = lambda d: [q for i in range(max(d) + 1) for q in d.get(i, [0, 0])]
D = dict(files=['voice-1.mp3', 'voice-2.mp3'], frame=FRAME, frameMs=FS / SR * 1000, second=SECOND, vals=vals, ph=PH, L={k: [d.get(i, 0) for i in range(max(d) + 1)] for k, d in L.items()}, S=[{t: {c: flat(d) for c, d in q.items()} for t, q in s.items()} for s in S], bytes=[0, 0], H={})
for l in SP['lines']: D['H'].setdefault(l['k'], []).append(l['h'])                                  # the words as recorded: a line reworded since is left to the captions
FX = 'highpass=f=85,equalizer=f=240:t=q:w=1:g=-1.5,equalizer=f=3400:t=q:w=1.1:g=3,acompressor=threshold=0.09:ratio=3:attack=4:release=90:makeup=1.9,alimiter=limit=0.89:level=false'
for v in (0, 1):
    pcm = np.concatenate(buf[v] + [np.zeros(FS * 8, np.float32)]) if buf[v] else np.zeros(FS * 8, np.float32); p = os.path.join(out, D['files'][v])
    r = subprocess.run(['ffmpeg', '-v', 'error', '-y', '-f', 'f32le', '-ar', str(SR), '-ac', '1', '-i', '-', '-af', FX, '-ar', str(SR), '-c:a', 'libmp3lame', '-b:a', f'{KB}k', '-reservoir', '0', '-write_xing', '0', '-id3v2_version', '0', p], input=pcm.tobytes(), capture_output=True); print(r.stderr.decode()[:300], end='')
    b = open(p, 'rb').read(); D['bytes'][v] = len(b); ok = all(b[i * FRAME] == 0xFF and b[i * FRAME + 1] & 0xE0 == 0xE0 for i in range(0, len(b) // FRAME, 97)); print(D['files'][v], len(b) // 1024, 'KB', round(secs[v]), 's of talk', 'frames', len(b) / FRAME, 'laid down', len(pcm) / FS, 'even' if ok else 'UNEVEN')
json.dump(D, open(idx, 'w'), separators=(',', ':')); print('index', os.path.getsize(idx) // 1024, 'KB; missing', miss, 'of', len(J))
