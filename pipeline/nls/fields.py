"""Field boundaries, woods and roads from the OS linework. Works on the zoom-16 mosaic at half size (2.69 m cells)."""
import numpy as np, cv2; from PIL import Image; from scipy import ndimage as nd; from skimage.segmentation import watershed; from skimage.morphology import h_maxima
Image.MAX_IMAGE_PIXELS=None
im=np.asarray(Image.open('mosaic.png').convert('RGB')).astype(np.float32); lum=im.mean(-1); blu=im[...,2]-im[...,0]
bg=cv2.blur(cv2.dilate(lum,np.ones((7,7))),(41,41)); d=np.clip((bg-lum-12)/80,0,1); del im
ink=((d>0.22)&(blu<8)).astype(np.uint8)
# lines = connected ink that is long; lettering, numbers and tree symbols are short
n,lab,st,cen=cv2.connectedComponentsWithStats(ink,connectivity=8); ext=np.maximum(st[:,2],st[:,3]); long_=ext>70; long_[0]=False
line=long_[lab].astype(np.uint8)
sym=(ext>=6)&(ext<=17)&(st[:,4]>=22)&(st[:,2]/np.maximum(st[:,3],1)<2)&(st[:,3]/np.maximum(st[:,2],1)<2.2)
short=((ext<=26)&(ext>=4)); short[0]=False; sd=short[lab].astype(np.float32)
F=2; ds=lambda a:a[:a.shape[0]//F*F,:a.shape[1]//F*F].reshape(a.shape[0]//F,F,a.shape[1]//F,F)
L=ds(line).max((1,3)).astype(np.uint8); dens=cv2.GaussianBlur(ds(sd).mean((1,3)),(0,0),11)
bm=np.load('bmask.npy')[::4,::4][:L.shape[0],:L.shape[1]]            # z18-derived buildings
L=cv2.morphologyEx(L,cv2.MORPH_CLOSE,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))
dist=cv2.distanceTransform((L==0).astype(np.uint8),cv2.DIST_L2,5)
mk,_=nd.label(h_maxima(np.minimum(dist,60),4.5)>0); lab2=watershed(-dist,mk,mask=L==0)
wood=dens>0.105; wood=nd.binary_opening(wood,iterations=4); wood=nd.binary_closing(wood,iterations=4)
print('fields',mk.max(),'wood %',round(wood.mean()*100,1)); np.savez_compressed('fields.npz',lab=lab2.astype(np.int32),lines=L>0,wood=wood)
np.save('treesyms.npy',np.c_[cen[sym],st[sym,4]].astype(np.float32)); print('tree symbols',sym.sum())
rng=np.random.default_rng(0); pal=rng.integers(70,210,(mk.max()+1,3)); v=pal[lab2].astype(np.uint8); v[wood]=[20,80,20]; v[L>0]=255
Image.fromarray(v[1500:2900,300:3000]).resize((1350,700)).save('/private/tmp/claude-501/s/057973386329/scratchpad/fl.png')
