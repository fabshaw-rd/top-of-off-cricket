"""Text to the sounds Kokoro was taught on (misaki's British dictionary), without the heavy language tagger it usually wants."""
import sys, types, re
sys.modules.setdefault('spacy', types.ModuleType('spacy'))
from misaki.en import Lexicon, TokenContext, apply_stress, VOWELS, CONSONANTS, NON_QUOTE_PUNCTS
L = Lexicon(True)
# how names are really said (Kokoro's British symbols: A eɪ, I aɪ, W aʊ, Y ɔɪ, Q əʊ)
NAMES = dict(Qureshi='kʊɹˈAʃi', Farooqi='fəɹˈuːki', Baloch='bəlˈQʧ', Mirza='mˈɪəzɑː', Sheikh='ʃˈAk', Durrani='dʊɹˈɑːni', Lodhi='lˈQdi', Chaudhry='ʧˈWdɹi', Bhatti='bˈʌti', Siddiqui='sɪdˈiːki', Tareen='təɹˈiːn',
    Deshmukh='dˈAʃmʊk', Bhatnagar='bˈʌtnəɡə', Kulkarni='kʊlkˈɑːni', Rathore='ɹətˈɔː', Menon='mˈAnən', Chauhan='ʧWhˈɑːn', Nambiar='nˈʌmbiɑː', Sandhu='sˈʌnduː', Solanki='səlˈʌŋki', Reddy='ɹˈɛdi', Dhillon='dˈɪlən',
    Whitlock='wˈɪtlɒk', Harrow='hˈæɹQ', Calloway='kˈæləwA', Brennan='bɹˈɛnən', Fenwick='fˈɛnɪk', Dalby='dˈɔːlbi', Ashcroft='ˈæʃkɹɒft', Mackay='məkˈI', Thorne='θˈɔːn', Kellaway='kˈɛləwA', Garrity='ɡˈæɹəti', Pemberton='pˈɛmbətən', Hartley='hˈɑːtli', Ashdown='ˈæʃdWn', Fairbrook='fˈɛːbɹʊk', Lockwood='lˈɒkwʊd', Radcliffe='ɹˈædklɪf', Winslow='wˈɪnzlQ', Mercer='mˈɜːsə', Holloway='hˈɒləwA', Draycott='dɹˈAkɒt', Thackeray='θˈækəɹi',
    Venter='fˈɛntə', Mokoena='mɒkwˈAnə', Naidoo='nˈIduː', Dlamini='dləmˈiːni', Steenkamp='stˈɪənkæmp', Khumalo='kuːmˈɑːlQ', Erasmus='ɪɹˈæzməs', Mabuza='məbˈuːzə', Fourie='fʊɹˈiː', Zulu='zˈuːluː', **{'van Rooyen': 'fæn ɹˈYən'},
    Tane='tˈɑːnA', Whitaker='wˈɪtəkə', Parata='pəɹˈɑːtə', Redmond='ɹˈɛdmənd', Aitken='ˈAtkən', Tipene='tˈɪpɛnA', Hadleigh='hˈædli', Corbett='kˈɔːbɪt', Ngata='nˈɑːtə', Lindsay='lˈɪndzi', Forsyth='fˈɔːsIθ',
    Wickramage='wˈɪkɹəmɑːɡA', Gunasekara='ɡuːnəsˈAkəɹə', Ranatunge='ɹɑːnətˈʊŋɡA', Abeysinghe='ˈAbA sˈɪŋɡə', Liyanage='lˈiːjənɑːɡA', Senanayake='sɛnənˈIəkə', Rajapura='ɹˈɑːʤəpʊɹə', Dissanayaka='dɪsənˈIəkə', Hettige='hˈɛtiɡA', Weerakoon='wˈɪəɹəkuːn', Jayakody='ʤˈIəkQdi',
    Baptiste='bætˈiːst', Greaves='ɡɹˈiːvz', Alleyne='əlˈAn', Lashley='lˈæʃli', Maynard='mˈAnɑːd', Springer='spɹˈɪŋə', Phillip='fˈɪlɪp', Daley='dˈAli', Fontaine='fɒntˈAn', Cumberbatch='kˈʌmbəbæʧ', Prescod='pɹˈɛskɒd',
    Wardak='wˈɔːdæk', Safi='sˈɑːfi', Mangal='mˈʌŋɡəl', Hotak='hˈQtæk', Ahmadzai='ˈɑːmədzI', Noorzai='nˈʊəzI', Popal='pˈQpɑːl', Jalali='ʤəlˈɑːli', Sahak='səhˈɑːk', Barakzai='bˈæɹəkzI', Niazi='niˈɑːzi',
    Chowdhury='ʧˈWdəɹi', Talukdar='təlˈuːkdɑː', Biswas='bˈɪʃwɑːs', Mridha='mɹˈiːdɑː', Howlader='hWlˈɑːdə', Molla='mˈɒlə', Sikder='sˈɪkdə', Bhuiyan='bˈuːjən', Akand='ˈɑːkʌnd', Majumder='mˈʌʤuːmdə', Pramanik='pɹəmˈɑːnɪk',
    Gallagher='ɡˈæləhə', Donnelly='dˈɒnəli', Kavanagh='kˈævənə', Quigley='kwˈɪɡli', Hanlon='hˈænlən', Foley='fˈQli', Keane='kˈiːn', Tierney='tˈɪəni', Carroll='kˈæɹəl', Lynch='lˈɪnʧ', Dempsey='dˈɛmpsi',
    Moyo='mˈYQ', Ncube='nˈuːbA', Sibanda='sɪbˈændə', Dube='dˈuːbA', Mhlanga='məlˈæŋɡə', Nyathi='njˈɑːti', Gumbo='ɡˈʊmbQ', Tshuma='ʧˈuːmə', Marufu='mæɹˈuːfuː', Chikowore='ʧɪkQwˈɔːɹA', Zhou='ʒˈuː',
    Visser='fˈɪsə', Bakker='bˈækə', Mulder='mˈʌldə', Hendriks='hˈɛndɹɪks', Smits='smˈɪts', Jansen='jˈænsən', Vermeer='vəmˈɪə', Kuiper='kˈIpə', **{'de Groot': 'də ɡɹˈuːt', 'van Dijk': 'væn dˈIk', 'de Wit': 'də wˈɪt'},
    Drummond='dɹˈʌmənd', Mackenzie='məkˈɛnzi', Lennox='lˈɛnəks', Kerr='kˈɜː', Baxter='bˈækstə', Sinclair='sˈɪŋklɛː', Rennie='ɹˈɛni', Carmichael='kɑːmˈIkəl', Dunlop='dˈʌnlɒp', Abernethy='æbənˈɛθi', Guthrie='ɡˈʌθɹi',
    Pakistan='pˌɑːkɪstˈɑːn', India='ˈɪndiə', Bangladesh='bˌæŋɡlədˈɛʃ', Afghanistan='æfɡˈænɪstɑːn', Zimbabwe='zɪmbˈɑːbwA', Karachi='kəɹˈɑːʧi', Lahore='ləhˈɔː', Mumbai='mʊmbˈI', Delhi='dˈɛli', Auckland='ˈɔːklənd', Albatross='ˈælbətɹɒs', Comets='kˈɒmɪts', Lancers='lˈɑːnsəz', Monsoons='mɒnsˈuːnz', Dynamos='dˈInəmQz', Cobras='kˈQbɹəz')
NAMES = {k: v.replace('æ', 'a') for k, v in NAMES.items()}
WORDS = {'tapped': 'tˈapt', 'midwicket': 'mˌɪdwˈɪkɪt', 'yorker': 'jˈɔːkə', 'seamer': 'sˈiːmə', 'googly': 'ɡˈuːɡli', 'LBW': 'ˌɛlbiːdˈʌbəljuː', 'pavilion': 'pəvˈɪljən', 'leggie': 'lˈɛɡi', 'umpire': 'ˈʌmpIə', "umpire's": 'ˈʌmpIəz', 'mistimed': 'mɪstˈImd', 'miscued': 'mɪskjˈuːd', 'overpitched': 'ˌQvəpˈɪʧt', 'overstepped': 'ˌQvəstˈɛpt', 'innings': 'ˈɪnɪŋz', 'live': 'lˈɪv', 'leading': 'lˈiːdɪŋ'}
VERBISH = {'close': 'ADJ', 'use': 'VERB'}
missing = set()
def word(w, ctx, tag=None):
    if w in NAMES: return NAMES[w]
    for k in (w, w.lower()):
        if k in WORDS: return WORDS[k]
    if "'s" in w and w[:-2] in NAMES: b = NAMES[w[:-2]]; return b + ('s' if b[-1] in 'ptkf' else 'z')
    st = None if w == w.lower() else L.cap_stresses[int(w == w.upper() and len(w) > 1)]
    tag = tag or VERBISH.get(w.lower(), 'NN')
    if w in ('I',): tag = 'PRP'
    for k in ((w, st), (w.lower(), None)):
        ps, r = L.get_word(k[0], tag, None if k[0] == k[0].lower() else st, ctx)
        if ps: return ps
    if '-' in w: return ''.join(word(x, ctx) if i == 0 else apply_stress(word(x, ctx), None) for i, x in enumerate(w.split('-')))
    missing.add(w)
    from kokoro_onnx.tokenizer import Tokenizer
    global _t; _t = globals().get('_t') or Tokenizer(); p = _t.phonemize(w, 'en-gb')
    for a, b in (('eɪ', 'A'), ('aɪ', 'I'), ('aʊ', 'W'), ('ɔɪ', 'Y'), ('əʊ', 'Q'), ('tʃ', 'ʧ'), ('dʒ', 'ʤ'), ('eə', 'ɛː'), ('ɐ', 'ə'), ('e', 'ɛ'), ('r', 'ɹ'), ('̃', '')): p = p.replace(a, b)
    return p
MULTI = [k for k in NAMES if ' ' in k]
def sounds(text):
    """-> list of (written piece, sounds, space after)"""
    text = text.replace('…', '...').replace('’', "'"); hold = {}
    for i, k in enumerate(MULTI): text = text.replace(k, k.replace(' ', '_'))
    T = re.findall(r"[A-Za-z_][A-Za-z_'\-]*|\.\.\.|[.,!?;:\-]|\S", text); out = []; ctx = TokenContext(); pos = len(text)
    for t in reversed(T):
        i = text.rfind(t, 0, pos); sp = i + len(t) < len(text) and text[i + len(t)] == ' '; pos = i
        if re.match(r"[A-Za-z_]", t): ps = word(t.replace('_', ' '), ctx)
        else: ps = '…' if t == '...' else t if t in '.,!?;:' else ''
        v = next((None if c in NON_QUOTE_PUNCTS else (c in VOWELS) for c in ps if any(c in s for s in (VOWELS, CONSONANTS, NON_QUOTE_PUNCTS))), ctx.future_vowel) if ps else ctx.future_vowel
        ctx = TokenContext(future_vowel=v, future_to=t.lower() == 'to'); out.append((t.replace('_', ' '), ps, ' ' if sp else '', i))
    return out[::-1]
ONES = 'zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen'.split(); TENS = 'x x twenty thirty forty fifty sixty seventy eighty ninety'.split()
def num(n):
    if n < 20: return ONES[n]
    if n < 100: return TENS[n // 10] + ('' if n % 10 == 0 else '-' + ONES[n % 10])
    return ONES[n // 100] + ' hundred' + ('' if n % 100 == 0 else ' and ' + num(n % 100))
if __name__ == '__main__':
    print(L.golds.get('go'), L.golds.get('cheese'), L.golds.get('judge'), L.golds.get('car'), L.golds.get('near'), L.golds.get('square'), L.golds.get('tour'), L.golds.get('catch'), L.golds.get('ground'))
    import json, subprocess
    B = json.loads(subprocess.check_output(['node', '-e', "require('/home/claude/cricket/src/core/util.js');require('/home/claude/cricket/src/core/physics.js');require('/home/claude/cricket/src/core/talk.js');console.log(JSON.stringify({b:globalThis.CK.talk.BANK,t:globalThis.CK.talk.TONE}))"]))
    ws = set()
    for k in B['b']:
        for t in B['b'][k]:
            for w in re.sub(r'\{\w+\}', 'Hartley', t).split(): sounds(w)
    print('not in the dictionary:', sorted(missing))
    for t in ("Four! That is a beautiful cover drive, all along the ground.", "Qureshi plays it to mid-wicket, and they take the single.", "The equation: thirty-two needed from twenty-four balls.", "Bowled him! Through the gate."): print(''.join(p + s for _, p, s, _i in sounds(t)))
    from kokoro_onnx.config import DEFAULT_VOCAB as V
    bad = {n: [c for c in p if c not in V] for n, p in NAMES.items()}; print({k: v for k, v in bad.items() if v})
