"""Records everything in spec.json. python3 record.py share of (run several side by side); finished pieces are kept, so it can be stopped and started."""
import json, os, sys, hashlib, numpy as np, time
from tts import say, voice, num, SR
SP = json.load(open('spec.json')); VOICES = ['bm_george', 'bf_emma', 'am_fenrir', 'bm_lewis']; MIC = ['Yes!', 'Yep, one!', 'Come on!', 'Run!', 'No! Get back!', 'Wait!', 'No!']; VER = 'v1'; os.makedirs('clips', exist_ok=True)
CAR = dict(name='Corbett', team='Pakistan', pos='point', shot='cover drive', Shot='Cut', verb='Cut', to='to point', where='past point', choice='bat', byes='two byes', mark='two hundred', runsw='two', int='twenty-eight', score='eighty for two', balls='twenty-eight balls', overs='ten overs', dec='ten point eight', figs='two for eight', gap='trailing by eight', result='Pakistan won by ten runs')
SAY = dict(  # how each thing is said at the start of a sentence, inside one, and at the end of one
    name=dict(s='{} goes after it.', m='And that is what {} can do.', f='That is great from {}.'), team=dict(s='{} take it to them.', m='And they put {} to bat.', f='That is not great for {}.'), int=dict(s='{} to get now.', m='They have got {} to play with.', f='So now they have got {}.'),
    pos=dict(m='Straight out to {} for one.', f='He is caught at {}.', s='{} to the left.'), shot=dict(m='What a great {} to start.', f='What a great {}.', s='{} to start.'), Shot=dict(s='{} past point.', m='{} past point.', f='{}. They take one.'), verb=dict(s='{} to point.', m='{} to point.', f='{}.'),
    to=dict(m='Just pushed it {} for one.', f='He has just tapped it {}.', s='{} for one.'), where=dict(m='That got away {} for four.', f='He has just put it {}.', s='{} for four.'), choice=dict(m='They will {} first.', f='They are going to {}.'), byes=dict(f='They take {}.', s='{} to the total.', m='They get {} to the total.'),
    mark=dict(m='That is the {} up for them.', f='That takes them past {}.', s='{} up.'), runsw=dict(m='They get {} to the total.', f='They get {}.', s='{} to the total.'), ph=dict(s='{} ten to start with.', m='So they are eighty {} to start with.', f='So they are eighty {}.'))
PHM = {'balls': 'They have got twenty-eight {} to play with.', 'ball': 'They have got one {} to play with.', 'overs': 'After twenty-eight {} they are on top.', 'over': 'After one {} they are on top.', 'leading by': 'They are {} ten.', 'trailing by': 'They are {} ten.', 'level on runs': 'They are {} tonight.', 'won by': 'Pakistan {} ten runs.', 'won by an innings and': 'Pakistan {} ten runs.'}
PHF = {'balls': 'They need it from twenty-eight {}.', 'ball': 'They need it from one {}.', 'overs': 'That is it after twenty-eight {}.', 'over': 'That is it after one {}.', 'level on runs': 'They are {}.', 'runs': 'Pakistan won by twenty-eight {}.', 'run': 'Pakistan won by one {}.', 'wickets': 'Pakistan won by eight {}.', 'wicket': 'Pakistan won by one {}.'}
WK = ['none'] + [num(i) for i in range(1, 11)]
def ph(ctx, t):
    if t.endswith(' for') and ctx == 'm': return 'He has got {} twenty.'
    if t.startswith('point '): return {'m': 'They need eight {} to the over.', 'f': 'They are going at eight {}.'}[ctx]
    return (PHF if ctx == 'f' else PHM).get(t) or SAY['ph'][ctx]
def jobs():
    J, need = [], set()                                                    # need: (voice, type, context)
    for l in SP['lines']:
        segs, slots = [], []; P = l['parts']
        for j, p in enumerate(P):
            if 'x' in p: segs.append(p['x']); continue
            prev, nxt = P[j - 1].get('x', '') if j else '', P[j + 1].get('x', '') if j + 1 < len(P) else '.'
            start = j == 0 or prev.rstrip()[-1:] in ('.', '!', '?'); end = nxt.lstrip()[:1] in ('.', '!', '?', ',', ''); t = p['t']; c = CAR[t]; segs.append(c[0].upper() + c[1:] if start else c); v = l['v']; one = 'f' if end else 's' if start else 'm'; a, z = 's' if start else 'm', 'f' if end else 'm'
            if t in ('score', 'balls', 'overs', 'dec', 'figs', 'gap', 'result'): need |= {(v, t + '.', a), (v, t, z)}
            else: need.add((v, t, one))
        J.append((f"L{l['k']}.{l['i']}", l['v'], segs, 1.07 + 0.10 * l['mood'], [j for j, p in enumerate(P) if 'x' in p]))
    want = set()
    ints = lambda v, c: [want.add((v, 'int', c, i)) for i in range(100)] + ([want.add((v, 'int', c, h * 100)) for h in range(1, 7)]) + [want.add((v, 'hund', 's' if c == 's' else 'm', h)) for h in range(1, 7)]
    for v, t, c in need:
        if t in SP['vals']: [want.add((v, t, c, i)) for i in range(len(SP['vals'][t]))]
        elif t == 'int': ints(v, c)
        elif t in ('score.', 'balls.', 'overs.', 'dec.'): ints(v, c)
        elif t == 'figs.': [want.add((v, 'ph', c, w + ' for')) for w in WK]
        elif t == 'gap.': [want.add((v, 'ph', 'm', w)) for w in ('leading by', 'trailing by')]
        elif t == 'result.': [want.add((v, 'team', c, i)) for i in range(len(SP['vals']['team']))]; [want.add((v, 'ph', 'm', w)) for w in ('won by', 'won by an innings and')]; ints(v, 'm')
        elif t == 'score': [want.add((v, 'ph', c, w)) for w in ['for ' + WK[i] for i in range(1, 10)] + ['without loss', 'all out']]
        elif t == 'balls': [want.add((v, 'ph', c, w)) for w in ('balls', 'ball')]
        elif t == 'overs': [want.add((v, 'ph', c, w)) for w in ('overs', 'over')]
        elif t == 'dec': [want.add((v, 'ph', c, 'point ' + num(i))) for i in range(10)]
        elif t == 'figs': ints(v, c)
        elif t == 'gap': ints(v, c); want.add((v, 'ph', c, 'level on runs'))
        elif t == 'result': [want.add((v, 'ph', c, w)) for w in ('runs', 'run', 'wickets', 'wicket')]
    want = {(v, t, 'm' if t in ('int', 'hund') and c == 's' else 's' if (v, t, c) == (1, 'name', 'm') else c, x) for v, t, c, x in want}         # (near enough the same to the ear)
    for v, t, c, x in sorted(want, key=str):
        if t == 'int': s, car = num(x), SAY['int'][c]
        elif t == 'hund': s, car = num(x * 100) + ' and', {'s': '{} eight to get now.', 'm': 'They have got {} eight to play with.'}[c]
        elif t == 'ph': s, car = x, ph(c, x)
        else: s = SP['vals'][t][x]; s = {'150': 'hundred and fifty', '200': 'two hundred', '250': 'two hundred and fifty', '300': 'three hundred', '350': 'three hundred and fifty', '400': 'four hundred', '450': 'four hundred and fifty', '500': 'five hundred'}.get(s, s) if t == 'mark' else ' '.join(num(int(q)) if q.isdigit() else q for q in s.split()); car = SAY[t][c]
        a, b = car.split('{}'); s = s[0].upper() + s[1:] if not a and t != 'team' else s; segs = [q for q in (a, s, b) if q]; J.append((f'S{t}.{c}.{x}', v, segs, 1.13, [1 if a else 0]))
    for i, t in enumerate(MIC): J += [(f'Smic.f.{i}', 2, [t], 1.2, [0]), (f'Smic.m.{i}', 3, [t], 1.2, [0])]                # the players, through the stump microphone
    return J
key = lambda j: hashlib.md5(json.dumps([VER, VOICES[j[1]], j[2], round(j[3], 3)]).encode()).hexdigest()[:14]
if __name__ == '__main__':
    J = jobs(); me, of = int(sys.argv[1]), int(sys.argv[2]); print(len(J), 'to record;', sum(j[0][0] == 'L' for j in J), 'lines'); VC = [voice(v) for v in VOICES]; t0 = time.time(); n = 0; sec = 0
    for k, j in enumerate(J):
        f = f'clips/{key(j)}.npz'
        if k % of != me or os.path.exists(f): continue
        a, c = say(j[2], VC[j[1]], j[3]); np.savez(f + '.tmp.npz', a=np.clip(a * 20000, -32767, 32767).astype(np.int16), c=np.array([x or (-1, -1) for x in c], int)); os.replace(f + '.tmp.npz', f); n += 1; sec += len(a) / SR
        if n % 100 == 0: print(me, n, k, round(sec), 's of talk in', round(time.time() - t0), 's', flush=True)
    print(me, 'done', n)
