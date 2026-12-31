import numpy as np
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
M = Image.open('mosaic.png')
from skimage.graph import route_through_array
from scipy import ndimage as nd
from scipy.spatial import cKDTree
F=2
Ms=np.asarray(M.convert('RGB').resize((8192//F,6656//F),Image.BOX)).astype(int)
r,g,b_=Ms[...,0],Ms[...,1],Ms[...,2]
b=((b_-r)>4)&(r<238)
dt=nd.distance_transform_edt(b)
cost=np.where(b,1.0/(1+0.6*dt),300.0)
rv=np.load('river_mos.npy')/F
yy,xx=np.mgrid[0:cost.shape[0],0:cost.shape[1]]
d,_=cKDTree(rv).query(np.stack([xx.ravel(),yy.ravel()],1),distance_upper_bound=12)
d=d.reshape(cost.shape)
aq=np.hypot(xx-5490/F,yy-2635/F)<40
cost[np.isfinite(d)&~aq]=2000
a=(3208//F,3600//F); z=(1016//F,7556//F)
path,c=route_through_array(cost,a,z,fully_connected=True,geometric=True)
p=np.array(path)[:,::-1]*F; np.save('canal_mos.npy',p); print(len(p),c)
