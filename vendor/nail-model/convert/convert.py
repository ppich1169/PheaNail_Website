import torch,litert_torch,numpy as np
from network import NailMask
n=NailMask(320).eval()
m=litert_torch.to_channel_last_io(n,args=[0],outputs=[0])
x=torch.rand(1,320,320,3)
e=litert_torch.convert(m,(x,));e.export('nail32.tflite')
with torch.no_grad():a=m(x).numpy()
b=e(x);print('diff',np.abs(a-b).max(),a.shape)
