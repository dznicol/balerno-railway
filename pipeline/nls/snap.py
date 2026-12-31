"""Snap the hand trace to the printed double rail line (dynamic programming on perpendicular darkness profiles)."""
import numpy as np; from scipy import ndimage as nd; from z18 import *; import trace
L=np.array(trace.LINE,float)
def dens(P,st):
    s=np.r_[0,np.cumsum(np.hypot(*np.diff(P,axis=0).T))]; t=np.arange(0,s[-1],st)
    return np.stack([np.interp(t,s,P[:,k]) for k in (0,1)],1)
P=dens(L,1.0); P=nd.gaussian_filter1d(P,4,axis=0,mode='nearest'); 
T=np.gradient(P,axis=0); T/=np.hypot(*T.T)[:,None]; N=np.stack([-T[:,1],T[:,0]],1)
off=np.arange(-7,7.01,0.25); prof=np.zeros((len(P),len(off)))
B=250
for a in range(0,len(P),B):
    Q=P[a:a+B]; x0,y0=Q.min(0)-12; x1,y1=Q.max(0)+12; x0,y0=np.floor([x0,y0])
    im=np.asarray(region(x0,y0,x1,y1)).astype(float); dark=np.clip((215-im.mean(-1))/140,0,1)
    pts=Q[:,None]+N[a:a+B][:,None]*off[None,:,None]
    prof[a:a+B]=nd.map_coordinates(dark,[(pts[...,1]-y0)*4-.5,(pts[...,0]-x0)*4-.5],order=1)
prof=nd.gaussian_filter1d(prof,5,axis=0)                          # average along the line
best=None
for g in (3,4,5,6):                                               # half spacing in 0.25px steps
    r=np.minimum(np.roll(prof,g,1),np.roll(prof,-g,1))-0.6*prof; r[:,:g]=r[:,-g:]=0
    if best is None or np.percentile(r.max(1),60)>best[0]: best=(np.percentile(r.max(1),60),g,r)
print('gauge half-gap z16px',best[1]*.25,'score',best[0]); R=best[2]-0.004*np.abs(off)
# trust the eye-read line in yards and where the river bank mimics a rail
for (x0,x1,lim) in ((1600,1715,1.0),(5000,5062,1.5),(5800,6300,1.0),(7300,7500,1.0)):
    m=(P[:,0]>x0)&(P[:,0]<x1); R[np.ix_(m,np.abs(off)>lim)]=-9
C=R[0].copy(); bk=np.zeros(R.shape,int); pen=0.25*np.abs(np.arange(len(off))[:,None]-np.arange(len(off))[None])
for i in range(1,len(R)):
    m=C[None]-pen; bk[i]=m.argmax(1); C=m.max(1)+R[i]
k=[C.argmax()]
for i in range(len(R)-1,0,-1): k.append(bk[i][k[-1]])
k=np.array(k[::-1]); o=nd.gaussian_filter1d(off[k],8)
s=np.arange(len(P)); w=np.ones(len(P)); fin=P+N*(o*w)[:,None]; fin=nd.gaussian_filter1d(fin,5,axis=0,mode='nearest')
np.save('line_snap.npy',fin); print('mean |shift|',np.abs(o).mean(),'max',np.abs(o).max(),'len m',len(fin)*1.34)
