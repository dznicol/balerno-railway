"""List the zoom-18 (0.33 m/px) OS 25-inch tiles needed: a corridor along the line plus the visible city."""
import numpy as np
from trace import LINE
L=np.array(LINE,float); need=set()
P=np.concatenate([np.linspace(a,b,max(2,int(np.hypot(*(b-a))/20))) for a,b in zip(L[:-1],L[1:])])
R=340                                     # z16 px either side (~455 m)
for x,y in P:
    for tx in range(int((x-R)//64),int((x+R)//64)+1):
        for ty in range(int((y-R)//64),int((y+R)//64)+1): need.add((tx,ty))
for tx in range(6100//64,8192//64):
    for ty in range(0,2050//64): need.add((tx,ty))
for tx,ty in sorted(t for t in need if 0<=t[0]<128 and 0<=t[1]<104):
    X,Y=32155*4+tx,20422*4+ty
    print(f"-o z18/{X}_{Y}.png https://mapseries-tilesets.s3.amazonaws.com/25_inch/scotland_1/18/{X}/{Y}.png")
