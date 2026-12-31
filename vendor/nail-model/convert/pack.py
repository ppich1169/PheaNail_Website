# nail16m.tflite (half floats) -> nail.pack: same file with each big weight stored as 8-bit numbers and one scale per output channel
import sys,json,struct,numpy as np
from mediapipe.tasks.metadata import schema_py_generated as T
raw=open('nail16m.tflite','rb').read();t=T.ModelT.InitFromPackedBuf(raw,0);g=t.subgraphs[0];L=[];pos=0
for x in g.tensors:
    b=t.buffers[x.buffer].data
    if b is None or len(b)<2048 or x.type!=T.TensorType.FLOAT16:continue
    b=bytes(bytearray(b));at=raw.find(b);assert at>0 and raw.find(b,at+1)<0
    a=np.frombuffer(b,np.float16).astype(np.float32);n=int(x.shape[0]);a=a.reshape(n,-1);s=np.abs(a).max(1)/127;s[s==0]=1
    L.append((at,n,a.shape[1],s,np.clip(np.round(a/s[:,None]),-127,127).astype(np.int8)))
L.sort(key=lambda q:q[0]);rest=[];p=0
for at,n,m,_,_ in L:rest.append(raw[p:at]);p=at+n*m*2
rest.append(raw[p:]);rest=b''.join(rest)
h=json.dumps({'size':len(raw),'weights':[[a,n,m] for a,n,m,_,_ in L]}).encode();h+=b' '*(-(len(h)+4)%4)
o=struct.pack('<I',len(h))+h+b''.join(s.astype('<f4').tobytes() for *_,s,_ in L)+b''.join(q.tobytes() for *_,q in L)+rest
open('nail.pack','wb').write(o);print(len(raw),len(o),len(L))
