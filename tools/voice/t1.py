import time, soundfile as sf, numpy as np
from kokoro_onnx import Kokoro
k=Kokoro('kokoro.onnx','voices.bin'); print([v for v in k.get_voices() if v[0] in 'ab' and v[1]=='m'])
L=["Four! That is a beautiful cover drive, all along the ground.","Bowled him! Through the gate, and the middle stump is out of the ground.","Qureshi, plays it to mid wicket, and they will take the single."]
for v in ('bm_george','bm_lewis','bm_daniel','bm_fable','am_michael'):
    t=time.time(); a=[k.create(x,voice=v,speed=1.05,lang='en-gb') for x in L]; s=sum(len(x[0])/x[1] for x in a); print(v,round(time.time()-t,1),'s for',round(s,1),'s of talk',[round(float(np.abs(x[0]).max()),2) for x in a]); sf.write(f'{v}.wav',np.concatenate([np.concatenate([x[0],np.zeros(8000)]) for x in a]),24000)
