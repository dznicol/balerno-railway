"""Run the hatch detector over all fetched zoom-18 tiles, drop railway tracks, and write building polygons."""
import numpy as np, cv2, json, os; from concurrent.futures import ProcessPoolExecutor; from hatch import *; from railmask import draw; from ov import w2m,Z,J
GX,GY=8192,6656; B=256; PAD=96                                       # z16 px
have=set(tuple(int(v) for v in f[:-4].split('_')) for f in os.listdir('z18'))
def job(c):
    x,y=c; im=region(x-PAD,y-PAD,x+B+PAD,y+B+PAD); m=buildings(im,draw(x-PAD,y-PAD,x+B+PAD,y+B+PAD))[PAD*4:-PAD*4,PAD*4:-PAD*4]
    return c,cv2.resize(m,(B*2,B*2),interpolation=cv2.INTER_AREA) if False else (cv2.blur(m.astype(np.float32),(2,2))[::2,::2]>=0.5).astype(np.uint8)
if __name__=='__main__':
    cells=[(x,y) for x in range(0,GX,B) for y in range(0,GY,B) if any((X0+x//64+i,Y0+y//64+j) in have for i in range(4) for j in range(4))]
    M=np.zeros((GY*2,GX*2),np.uint8)                                   # 0.67 m cells
    with ProcessPoolExecutor(10) as ex:
        for (x,y),m in ex.map(job,cells): M[y*2:y*2+B*2,x*2:x*2+B*2]=m
    M=cv2.morphologyEx(M,cv2.MORPH_OPEN,cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5)))
    np.save('bmask.npy',M); cs,h=cv2.findContours(M,cv2.RETR_CCOMP,cv2.CHAIN_APPROX_NONE); out=[]
    for i,c in enumerate(cs):
        if h[0][i][3]>=0 or cv2.contourArea(c)<45: continue           # 45 cells = 20 m2
        pl=lambda q:(cv2.approxPolyDP(q,1.35,True)[:,0]/2.0+0.25).round(2).tolist()
        o=pl(c); hs=[]; j=h[0][i][2]
        while j>=0:
            if cv2.contourArea(cs[j])>50: q=pl(cs[j]); hs.append(q) if len(q)>=3 else None
            j=h[0][j][0]
        if len(o)>=3: out.append([o,hs])
    json.dump(out,open('bpoly.json','w')); print('buildings',len(out),'covering',int(M.sum()*0.449),'m2')
