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
# waypoints keep the path in the river proper where a mill lade runs alongside
WP=[(12,6536),(1440,5545),(1522,5553),(1565,5561),(1616,5539),(1635,5526),(1653,5510),(1670,5493),(1690,5478),(1900,5420),(2010,5402),(2064,5385),(2600,4990),(3000,4895),(3180,4695),(3420,4602),(3700,4505),(4110,4262),(4150,4285),(4262,4170),(4350,4075),(4700,4048),(4980,4050),(5190,3850),(5020,3600),(5160,3370),(5328,3125),(5262,3040),(5540,2800),(5512,2610),(7274,16)]
path=[]
for u,v in zip(WP[:-1],WP[1:]):
    q,c=route_through_array(cost,(u[1]//F,u[0]//F),(v[1]//F,v[0]//F),fully_connected=True,geometric=True); path+=q[:-1]
p=np.array(path)[:,::-1]*F
np.save('river_mos.npy',p); print(len(p))
