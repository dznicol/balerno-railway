import sys
from crop import *
from trace import LINE
def chk(cx,cy,size,scale,out):
    x0,y0=cx-size//2,cy-size//2
    im=M.crop((x0,y0,x0+size,y0+size)).convert('RGB'); d=ImageDraw.Draw(im,'RGBA')
    P=[(x-x0,y-y0) for x,y in LINE]; d.line(P,fill=(255,0,200,170),width=3)
    for p in P: d.ellipse([p[0]-4,p[1]-4,p[0]+4,p[1]+4],outline=(255,0,200,255),width=2)
    g=100
    for v in range((x0//g+1)*g,x0+size,g): d.line([(v-x0,0),(v-x0,size)],fill=(0,140,0,70)); d.text((v-x0+2,2),str(v),fill=(0,100,0,255))
    for v in range((y0//g+1)*g,y0+size,g): d.line([(0,v-y0),(size,v-y0)],fill=(0,140,0,70)); d.text((2,v-y0+2),str(v),fill=(0,100,0,255))
    im.resize((int(size*scale),)*2,Image.LANCZOS).save(out)
a=sys.argv; chk(int(a[1]),int(a[2]),int(a[3]),float(a[4]),a[5])
