import torch,torch.nn as nn,torch.nn.functional as F
from ultralytics import YOLO
class NailMask(nn.Module):
    """YOLOv8-seg with its box post-processing replaced by one nail probability map, using only
    operations a phone's graphics chip can run. Input NCHW 0..1 RGB, output N1HW at a quarter size."""
    def __init__(s,size,path='n.pt'):
        super().__init__();m=YOLO(path).model.float().eval().fuse();s.layers=m.model[:-1];s.head=m.model[-1];s.save=m.save
        s.register_buffer('ones',torch.ones(36,1,1,1))
        s.register_buffer('bins',torch.arange(16.).view(1,16,1,1))
        for n,st in(('0',8),('1',16),('p',4)):
            g=(torch.arange(size//st)+.5)*st;k=len(g)
            s.register_buffer(('gx'+n) if n!='p' else 'px',g.view(1,1,1,k).repeat(1,1,k,1));s.register_buffer(('gy'+n) if n!='p' else 'py',g.view(1,1,k,1).repeat(1,1,1,k))
    def forward(s,x):
        y=[];x0=x
        for l in s.layers:
            if l.f!=-1: x=y[l.f] if isinstance(l.f,int) else [x if j==-1 else y[j] for j in l.f]
            x=l(x);y.append(x if l.i in s.save else None)
        h=s.head;f=[x if j==-1 else y[j] for j in h.f];proto=h.proto(f[0])
        S=x0.shape[-1];num=0;den=.01;top=None
        for i,k in ((0,5),(1,3)):  # nails are small: the two finer grids are enough
            c=torch.sigmoid(h.cv3[i](f[i]));w=torch.relu(c-.15)*1.176;w=w*w*w*8;many=lambda q:F.conv2d(q,s.ones)  # the graphics chip multiplies one channel by many wrongly
            d=h.cv2[i](f[i]);st=8*2**i;n=S//st
            sides=[(torch.softmax(d[:,j*16:j*16+16],1)*s.bins).sum(1,keepdim=True)*st for j in range(4)]
            gx,gy=(s.gx0,s.gy0) if i==0 else (s.gx1,s.gy1)
            # carry each cell's answer in 1/64ths of the picture's pixels, to stay in half-float range
            v=torch.cat([h.cv4[i](f[i]),(gx-sides[0])/64,(gy-sides[1])/64,(gx+sides[2])/64,(gy+sides[3])/64],1)
            if i: c,w,v=[F.interpolate(q,scale_factor=2,mode='nearest') for q in(c,w,v)]
            num=num+F.avg_pool2d(many(w)*v,5,1,2)*25;den=den+F.avg_pool2d(w,5,1,2)*25
            t=F.max_pool2d(c,5,1,2);top=t if top is None else torch.maximum(top,t)
        v=F.interpolate(num/many(den),scale_factor=2,mode='nearest');t=F.interpolate(top,scale_factor=2,mode='nearest')
        px,py=s.px/64,s.py/64
        edge=lambda q:1-torch.relu(1-torch.relu(q*16+.5))  # 4 pixels wide
        box=edge(px-v[:,32:33])*edge(py-v[:,33:34])*edge(v[:,34:35]-px)*edge(v[:,35:36]-py)
        return torch.sigmoid((v[:,:32]*proto).sum(1,keepdim=True))*box*t
