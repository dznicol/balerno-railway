"""Find buildings by the Ordnance Survey's diagonal hatching on the zoom-18 tiles; returns masks at 0.67 m/px."""
import numpy as np, cv2, sys; from z18 import *
def gabor(th,lam):
    s=lam*0.9; n=int(s*3)|1; r=n//2; y,x=np.mgrid[-r:r+1,-r:r+1]; u=x*np.cos(th)+y*np.sin(th); v=-x*np.sin(th)+y*np.cos(th)
    g=np.exp(-(u*u+v*v*0.35)/(2*s*s)); return g*np.cos(2*np.pi*u/lam)-g*((g*np.cos(2*np.pi*u/lam)).sum()/g.sum()),g*np.sin(2*np.pi*u/lam)
def energy(d,th,lams):
    best=None
    for l in lams:
        a,b=gabor(th,l); k=np.abs(a).sum(); e=np.hypot(cv2.filter2D(d,-1,(a/k).astype(np.float32)),cv2.filter2D(d,-1,(b/k).astype(np.float32)))
        best=e if best is None else np.maximum(best,e)
    return best
def detect(im,rail=None,lades=True):
    f=np.asarray(im).astype(np.float32); lum=f.mean(-1); blue=(f[...,2]-f[...,0])>4
    bg=cv2.blur(cv2.dilate(lum,np.ones((9,9))),(61,61)); d=np.clip((bg-lum-18)/90,0,1)
    L=(4.6,5.8,7.4)
    H=np.maximum.reduce([energy(d,np.radians(a),L) for a in (3,18,33,48,63)])      # strokes lean "/", 27 to 87 degrees
    O=np.maximum.reduce([energy(d,np.radians(a),L) for a in (93,108,123,138,153)])
    H=cv2.GaussianBlur(H,(0,0),3.5); O=cv2.GaussianBlur(O,(0,0),3.5)
    core=((np.maximum(H,O)>0.075)&((H>1.4*O)|(O>1.4*H))&~blue).astype(np.uint8)
    E=lambda n:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(n,n))
    ink=(d>0.17).astype(np.uint8)
    solid=cv2.morphologyEx(ink,cv2.MORPH_CLOSE,E(9)); solid=cv2.morphologyEx(solid,cv2.MORPH_OPEN,E(11))
    core=cv2.morphologyEx(core,cv2.MORPH_CLOSE,E(9)); core=cv2.morphologyEx(core,cv2.MORPH_OPEN,E(7))
    if rail is not None: solid[rail>0]=0
    if lades: solid[cv2.morphologyEx(blue.astype(np.uint8),cv2.MORPH_OPEN,E(5))>0]=0
    m=solid&cv2.dilate(core,E(11)); m=cv2.morphologyEx(m,cv2.MORPH_OPEN,E(13))
    n,lab,st,cen=cv2.connectedComponentsWithStats(m,connectivity=4)
    ar=st[:,4].astype(float); A=np.maximum(ar,1); f=lambda q:np.bincount(lab.ravel(),weights=q.ravel().astype(float),minlength=n)
    edge=cv2.morphologyEx(m,cv2.MORPH_GRADIENT,E(3)); ne=np.maximum(f(edge>0),1)
    hard=(d>0.5).astype(np.uint8); thick=cv2.erode(hard,np.ones((3,3),np.uint8)); vthick=cv2.erode(hard,np.ones((4,4),np.uint8))
    X=np.stack([np.log(A),f((edge>0)&(cv2.dilate(hard,E(3))>0))/ne,f((edge>0)&(cv2.dilate((d>0.3).astype(np.uint8),E(5))>0))/ne,
        f(hard)/A,f(thick)/A,f(vthick)/A,f(core)/A,f(H)/A,f(O)/A,np.maximum(f(H>O),A-f(H>O))/A,f(blue)/A,4*np.pi*A/(ne/2)**2,
        f(d)/A,f(d*d)/A-(f(d)/A)**2],1)
    F=np.zeros((n,3))
    cs,_=cv2.findContours(m,cv2.RETR_EXTERNAL,cv2.CHAIN_APPROX_NONE)
    for c in cs:
        k=lab[c[0,0,1],c[0,0,0]]; (cx,cy),(w,h),_a=cv2.minAreaRect(c); F[k]=[A[k]/max(w*h,1),max(w,h)/max(min(w,h),1),min(w,h)]
    return m,lab,np.c_[X,F],cen
CLF=None
def buildings(im,rail=None):
    global CLF
    if CLF is None:
        import pickle; CLF=pickle.load(open(HERE+'/bclf.pkl','rb'))
    m,lab,X,cen=detect(im,rail)
    if len(X)<2: return m*0
    pr=CLF.predict_proba(X[1:])[:,1]; k=np.r_[False,pr>np.where(X[1:,0]>np.log(6000),0.3,0.45)]; return k[lab].astype(np.uint8)
