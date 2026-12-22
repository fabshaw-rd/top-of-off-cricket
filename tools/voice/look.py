import sys, numpy as np, os
from record import jobs, key, SP
from PIL import Image, ImageDraw
want=sys.argv[1:]; J=jobs(); rows=[]
for j in J:
    t=j[0][1:].split('.',2); 
    if j[0][0]=='S' and t[0] in SP['vals']: nm=f"{j[1]}{t[0]}.{t[1]}.{SP['vals'][t[0]][int(t[2])]}"
    else: nm=j[0]
    if nm in want: rows.append((nm,j))
H=150; im=Image.new('RGB',(1500,H*len(rows)),(255,255,255)); d=ImageDraw.Draw(im)
for r,(nm,j) in enumerate(rows):
    z=np.load(f'clips/{key(j)}.npz'); a=z['a'].astype(float)/20000; import json; c=json.load(open('cuts.json'))[key(j)]; n=len(a); w=1500
    # spectrogram strip
    S=np.abs(np.lib.stride_tricks.sliding_window_view(np.pad(a,(256,256)),512)[::max(1,n//w)][:w]*np.hanning(512)); F=np.abs(np.fft.rfft(np.lib.stride_tricks.sliding_window_view(np.pad(a,(256,256)),512)[::max(1,n//w)][:w]*np.hanning(512),axis=1))[:, :180]; L=np.clip((np.log10(F+1e-3)+1.6)/3.2,0,1); g=(255-L.T[::-1]*255).astype(np.uint8); g=Image.fromarray(g).resize((min(w,L.shape[0]),H-16)); im.paste(g.convert('RGB'),(0,r*H+16)); k=min(w,L.shape[0])/n; d.text((4,r*H+2),nm+'  '+'|'.join(j[2]),fill=(0,0,0))
    for s,t in c:
        if s>=0: d.line((s*k,r*H+16,s*k,(r+1)*H),fill=(0,170,0),width=2); d.line((t*k,r*H+16,t*k,(r+1)*H),fill=(220,0,0),width=2)
im.save('look.png')
