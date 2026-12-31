"""Overlay the finished geometry on the map: ov.py out.png cx,cy ..."""
import sys,json,numpy as np; from z18 import *
Z=np.load('../stage2.npz'); J=json.load(open('../stage2.json')); MPP,W,H=J['MPP'],J['W'],J['H']
w2m=lambda P:np.stack([(np.asarray(P)[...,0]/MPP+W/2-192)*4,(np.asarray(P)[...,1]/MPP+H/2-128)*4],-1)
if __name__=='__main__':
    a=sys.argv; sz=300; cs=[c.split(',') for c in a[2:]]; o=Image.new('RGB',(2560,640*((len(cs)+3)//4)))
    ln=[(w2m(Z['T']),(255,0,0,200)),(w2m(Z['R']),(0,0,200,255)),(w2m(Z['C']),(0,160,160,255)),(w2m(Z['Y']),(200,0,200,255))]+[(w2m(p),(220,120,0,160)) for p in J['sidings']]+[(w2m(np.array(p)[:,[0,2]]),(120,0,120,200)) for p in J['others']]
    for k,c in enumerate(cs): o.paste(view(float(c[0]),float(c[1]),float(c[2]) if len(c)>2 else sz,640,ln,dots=False),((k%4)*640,(k//4)*640))
    o.save(a[1])
