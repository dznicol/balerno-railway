import sys; from strip import *; import numpy as np
L=np.load('line_snap.npy')[::6]
from z18 import view
a=sys.argv; cs=[tuple(map(int,c.split(','))) for c in a[2:]]
o=Image.new('RGB',(640*4,640*((len(cs)+3)//4)))
for k,c in enumerate(cs): o.paste(view(*c,300,640,[(L,(255,0,0,170))],dots=False),((k%4)*640,(k//4)*640))
o.save(a[1])
