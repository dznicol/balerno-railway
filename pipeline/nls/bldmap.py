import numpy as np, math
from PIL import Image
from scipy import ndimage as nd
Image.MAX_IMAGE_PIXELS=None
im=np.asarray(Image.open('mosaic.png').convert('RGB')).astype(np.float32)
lum=im.mean(-1); blu=im[...,2]-im[...,0]
del im
dark=np.clip((235-lum)/120,0,1)
bl=nd.gaussian_filter(dark,2.0)
mask=(bl>0.33)&(blu<8)
mask=nd.binary_opening(mask,iterations=2)
lab,n=nd.label(mask)
print('components',n)
objs=nd.find_objects(lab)
out=[]; trees=[]
lightA=nd.mean(lum>215,lab,np.arange(1,n+1))
CELL=6.0  # px (~8 m)
for k,sl in enumerate(objs):
    if sl is None: continue
    sub=(lab[sl]==k+1)
    area=sub.sum()
    if area<20: continue
    ml=lum[sl][sub].mean()
    if ml<95: continue           # solid black = lettering
    ys,xs=np.nonzero(sub); ys=ys+sl[0].start; xs=xs+sl[1].start
    cx,cy=xs.mean(),ys.mean()
    C=np.cov(np.stack([xs-cx,ys-cy]))
    w,v=np.linalg.eigh(C); ax=v[:,1]; th=math.atan2(ax[1],ax[0])
    # snap orientation to the dominant edge direction: use PCA
    ca,sa=math.cos(th),math.sin(th)
    u=(xs-cx)*ca+(ys-cy)*sa; vv=-(xs-cx)*sa+(ys-cy)*ca
    u0,u1,v0,v1=u.min(),u.max()+1,vv.min(),vv.max()+1
    rect=(u1-u0)*(v1-v0)
    asp=max(u1-u0,v1-v0)/max(1,min(u1-u0,v1-v0))
    if area<95 and asp<1.4 and area>=20:      # round blobs = tree symbols
        trees.append([cx,cy,area]); continue
    if area<45: continue
    lt=lightA[k]
    if lt>=0.42 or (lt>=0.25 and asp>=3): continue   # lettering, slope hachures
    if area/rect>0.72 and max(u1-u0,v1-v0)<45:
        out.append([cx+((u0+u1)/2)*ca-((v0+v1)/2)*sa, cy+((u0+u1)/2)*sa+((v0+v1)/2)*ca, u1-u0, v1-v0, th, area, lt, u1-u0, v1-v0, th])
        continue
    # grid decomposition
    nu=int(math.ceil((u1-u0)/CELL)); nv=int(math.ceil((v1-v0)/CELL))
    iu=((u-u0)/CELL).astype(int); iv=((vv-v0)/CELL).astype(int)
    cnt=np.zeros((nu,nv)); np.add.at(cnt,(iu,iv),1)
    occ=cnt>0.5*CELL*CELL
    for b in range(nv):
        a=0
        while a<nu:
            if not occ[a,b]: a+=1; continue
            e=a
            while e+1<nu and occ[e+1,b] and (e+1-a)*CELL<40: e+=1
            uc=u0+(a+e+1)/2*CELL; vc=v0+(b+0.5)*CELL
            out.append([cx+uc*ca-vc*sa, cy+uc*sa+vc*ca, (e-a+1)*CELL, CELL, th, area, lt, u1-u0, v1-v0, th])
            a=e+1
out=np.array(out,np.float32)
np.save('footprints.npy',out); np.save('treesyms.npy',np.array(trees,np.float32)); print(len(out), len(trees))
