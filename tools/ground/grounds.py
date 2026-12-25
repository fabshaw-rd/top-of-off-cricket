"""The seven grounds: what each is built of. Where the gaps are, how high the seats rise and what the stands are called is as src/view/stadium.js has it (test/stands.test.js compares the two)."""
from geo import lin
W = '#ffffff'
def ground(**k):
    d = dict(gaps=[], seat='#3f6f9e', seat2='#e8e6dc', roof='lattice', steel=W, trim=W, conc='#d9d6cc', back=('clad', '#5d6f86'), pad='#33435a', board='#24344c', deck=('deck', '#dfe3e4'), clear='#f4fbff', skin='#e9ecee', tower='#e8d6b4', rail='rail', valance=False, pav=None, more=(), towers=True, ring=2)
    d.update(k); return d
G = dict(
    # the main ground: white steel, a brick pavilion
    standard=ground(gaps=[[2.55, 0.52]], pav=('brick', 0)),
    # Melbourne: a full bowl, the largest. Dark steel, and a crown of white masts that the roof hangs from
    bowl=ground(gaps=[], seat='#27496b', seat2='#c9a640', roof='masts', steel='#8d969e', conc='#cfcfcb', back=('clad', '#363d47'), pad='#1f2833', board='#171d26', deck=('deck', '#a9b1b8'), clear='#eef4f8', skin='#c9d0d6', towers=False, ring=4),
    # Mumbai: white shells lined with teak, open to the sea on two sides, where the lighthouse stands
    harbour=ground(gaps=[[0.35, 0.62], [3.6, 0.42]], seat='#1f7f8c', seat2='#eef0ec', roof='vaults', conc='#dcdcd6', back=('clad', '#2f6f78'), pad='#1d4f58', board='#143b42', deck=('soffit', '#bf8e60'), skin='#f6f7f6', tower='#d7e6e6', more=('lighthouse', 'boats', 'palms')),
    # London: green ironwork, brick, and a terracotta pavilion with copper domes
    mound=ground(gaps=[[2.9, 0.85], [0.1, 0.8]], seat='#8c2f34', seat2='#e9e2d0', steel='#4f7a62', trim='#f3ead2', conc='#d8d0bf', back=('brick', W), pad='#2c4436', board='#23382c', deck=('soffit', '#e9e0c8'), clear='#f2f6ec', skin='#7f9a8c', tower='#c98f73', rail='iron', valance=True, pav=('terracotta', 0), more=('hut',)),
    # Galle: sandstone and ochre behind the ramparts of the old fort
    fort=ground(gaps=[[2.3, 0.45]], seat='#c8742f', seat2='#e9dcc0', steel='#d9b98a', trim='#f1e2c2', conc='#e0cda8', back=('ashlar', '#e2c18e'), pad='#6d4526', board='#4a2c18', deck=('deck', '#dcc7a0'), clear='#fbf1dc', skin='#d8c3a0', tower='#e0a95a', pav=('colonial', 0), more=('ramparts', 'palms')),
    # Karachi: a full bowl under white tents
    national=ground(gaps=[], seat='#2d6b45', seat2='#efeee6', roof='tents', conc='#dcdad0', back=('clad', '#2f6a49'), pad='#16402a', board='#0f3421', deck=('fabric', W), skin='#ffffff', towers=False, ring=4),
    # Cape Town: whitewash, a gabled pavilion with green shutters, timber under the roof, and the mountain behind
    mountain=ground(gaps=[[2.75, 0.75], [5.6, 0.4]], seat='#5a4b86', seat2='#e7e5ee', steel='#dfe6ec', conc='#dddbd4', back=('plaster', '#f0efe9'), pad='#3a3357', board='#2b2645', deck=('soffit', '#dcc09a'), skin='#b9c3c2', tower='#dfe3ee', pav=('cape', 0), more=('bellarch',)),
)
