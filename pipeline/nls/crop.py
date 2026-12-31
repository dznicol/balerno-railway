import numpy as np, json, sys
from PIL import Image, ImageDraw, ImageFont
Image.MAX_IMAGE_PIXELS=None
M=Image.open('mosaic.png')
Z=np.load('../stage2.npz'); J=json.load(open('../stage2.json'))
MPP,W,H=J['MPP'],J['W'],J['H']
def w2m(P):
    P=np.asarray(P); x=(P[...,0]/MPP+W/2); y=(P[...,1]/MPP+H/2)
    return np.stack([(8038*256+x)*4-32155*256,(5105*256+y)*4-20422*256],-1)
def run(cx,cy,size,scale,out,overlay=True):
    x0,y0=cx-size//2,cy-size//2
    im=M.crop((x0,y0,x0+size,y0+size)).convert('RGB')
    d=ImageDraw.Draw(im,'RGBA')
    if overlay:
        for key,col in [('T',(220,0,0,150)),('R',(0,90,255,110)),('C',(0,180,180,110)),('MW',(255,120,0,140))]:
            P=w2m(Z[key])-[x0,y0]; d.line([tuple(p) for p in P],fill=col,width=3)
        T=Z['T']
        for st in J['stations']:
            p=w2m(T[int(st['s']/2)])-[x0,y0]; d.ellipse([p[0]-8,p[1]-8,p[0]+8,p[1]+8],outline=(200,0,0,255),width=3)
    g=100 if size<=1600 else 250
    for v in range((x0//g+1)*g,x0+size,g):
        d.line([(v-x0,0),(v-x0,size)],fill=(0,140,0,70),width=1); d.text((v-x0+2,2),str(v),fill=(0,100,0,255))
    for v in range((y0//g+1)*g,y0+size,g):
        d.line([(0,v-y0),(size,v-y0)],fill=(0,140,0,70),width=1); d.text((2,v-y0+2),str(v),fill=(0,100,0,255))
    im.resize((int(size*scale),int(size*scale)),Image.LANCZOS).save(out)
if __name__=='__main__':
    a=sys.argv; run(int(a[1]),int(a[2]),int(a[3]),float(a[4]),a[5],len(a)<7)
