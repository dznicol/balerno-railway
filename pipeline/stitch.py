import numpy as np, math
from PIL import Image
X0,X1,Y0,Y1=8038,8046,5105,5111
W=(X1-X0+1)*256;H=(Y1-Y0+1)*256
A=np.zeros((H,W),np.float32)
for x in range(X0,X1+1):
  for y in range(Y0,Y1+1):
    im=np.asarray(Image.open(f'tiles/{x}_{y}.png').convert('RGB')).astype(np.float32)
    A[(y-Y0)*256:(y-Y0+1)*256,(x-X0)*256:(x-X0+1)*256]=im[...,0]*256+im[...,1]+im[...,2]/256-32768
np.save('dem_full.npy',A)
print(A.min(),A.max(),A.shape)
# hillshade
gy,gx=np.gradient(A,5.4)
sh=np.clip(( -gx*0.7 + gy*0.7 + 1)/np.sqrt(gx**2+gy**2+1),0,1)
Image.fromarray((sh*255).astype(np.uint8)).save('hs.png')
