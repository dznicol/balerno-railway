import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
M = Image.open('mosaic.png')
from scipy import ndimage as nd
from skimage.graph import route_through_array
F=2
Ms=np.asarray(M.convert('RGB').resize((8192//F,6656//F),Image.BOX)).astype(int)
r,g,b=Ms[...,0],Ms[...,1],Ms[...,2]
blue=((b-r)>7)&(r<236)
blue=nd.binary_closing(blue,iterations=1)
dt=nd.distance_transform_edt(blue)
np.save('blue2.npy',blue)
cost=np.where(blue,1.0/(1+0.6*dt),400.0)
# upstream of Balerno to the Dean, in mosaic pixels
a=(np.array([12,6536])//F); z=(np.array([7274,16])//F)
path,c=route_through_array(cost,(a[1],a[0]),(z[1],z[0]),fully_connected=True,geometric=True)
p=np.array(path)[:,::-1]*F
np.save('river_mos.npy',p); print(len(p),c)
