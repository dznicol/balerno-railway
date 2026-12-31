import numpy as np
from PIL import Image
from scipy import ndimage as nd
Image.MAX_IMAGE_PIXELS=None
M=Image.open('mosaic.png').convert('RGB')
im=np.asarray(M).astype(np.float32)
lum=im.mean(-1); blu=im[...,2]-im[...,0]
del im
dark=(lum<205)&(blu<8)
bl=nd.gaussian_filter(np.clip((235-lum)/120,0,1),2.0)
bmask=nd.binary_opening(bl>0.33,iterations=2)
bmd=nd.binary_dilation(bmask,iterations=4)
d=(dark&~bmd).astype(np.float32)
del lum, blu, bl
# 2x down (2.68 m)
F=2
dd=d.reshape(d.shape[0]//F,F,d.shape[1]//F,F).mean((1,3))
dens=nd.gaussian_filter(dd,7)
wd=nd.gaussian_filter(dens,6); print('wd pct',np.percentile(wd,[50,80,90,95,97,99]))
wood=wd>0.085
wood=nd.binary_opening(wood,iterations=3)
lines=dd>0.15
lines=nd.binary_dilation(lines,iterations=1)
from skimage.segmentation import watershed
from skimage.feature import peak_local_max
dist=nd.distance_transform_edt(~lines)
pk=peak_local_max(nd.gaussian_filter(dist,2),min_distance=18,threshold_abs=5,labels=(~lines).astype(int))
mk=np.zeros(dist.shape,np.int32); mk[pk[:,0],pk[:,1]]=np.arange(1,len(pk)+1)
lab=watershed(-dist,mk,mask=~lines)
n=len(pk)
print('fields',n)
np.savez_compressed('fields.npz',lab=lab.astype(np.int32),lines=lines,wood=wood,bm=bmask[::F,::F])
v=np.zeros(lab.shape+(3,),np.uint8)
rng=np.random.default_rng(0); pal=rng.integers(60,200,(n+1,3)); pal[0]=0
v[:]=pal[lab]; v[wood]=[20,90,20]; v[lines]=[255,255,255]
Image.fromarray(v).resize((1024,832)).save('fl.png')
