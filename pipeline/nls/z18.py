"""Access the zoom-18 tiles (0.33 m/px) using zoom-16 mosaic pixels as the working unit (z18 = 4 x z16)."""
import numpy as np, os
from PIL import Image, ImageDraw
X0,Y0=32155*4,20422*4; HERE=os.path.dirname(os.path.abspath(__file__))
def region(x0,y0,x1,y1):
    """RGB image of z16-pixel box at z18 resolution; missing tiles are paper-coloured."""
    a,b,c,d=[int(round(v*4)) for v in (x0,y0,x1,y1)]
    out=Image.new('RGB',(c-a,d-b),(252,248,222))
    for tx in range(a//256,(c-1)//256+1):
        for ty in range(b//256,(d-1)//256+1):
            f=f'{HERE}/z18/{X0+tx}_{Y0+ty}.png'
            if os.path.exists(f): out.paste(Image.open(f).convert('RGB'),(tx*256-a,ty*256-b))
    return out
def view(cx,cy,size,px,lines=(),grid=50,dots=True):
    im=region(cx-size/2,cy-size/2,cx+size/2,cy+size/2).resize((px,px),Image.LANCZOS); d=ImageDraw.Draw(im,'RGBA')
    k=px/size; x0,y0=cx-size/2,cy-size/2
    for v in range(int(x0//grid+1)*grid,int(x0+size)+1,grid):
        d.line([((v-x0)*k,0),((v-x0)*k,px)],fill=(0,130,0,60)); d.text(((v-x0)*k+2,2),str(v),fill=(0,90,0,255))
    for v in range(int(y0//grid+1)*grid,int(y0+size)+1,grid):
        d.line([(0,(v-y0)*k),(px,(v-y0)*k)],fill=(0,130,0,60)); d.text((2,(v-y0)*k+2),str(v),fill=(0,90,0,255))
    for P,col in lines:
        Q=[((x-x0)*k,(y-y0)*k) for x,y in P]; d.line(Q,fill=col,width=2)
        if dots:
            for q in Q: d.ellipse([q[0]-3,q[1]-3,q[0]+3,q[1]+3],outline=col)
    return im
