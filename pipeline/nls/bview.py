import sys,json; from z18 import *
B=json.load(open('bpoly.json')); a=sys.argv; cs=[tuple(map(float,c.split(','))) for c in a[2:]]; o=Image.new('RGB',(2400,800*((len(cs)+2)//3)))
for k,(x,y,z) in enumerate(cs):
    im=view(x,y,z,800,grid=1000); d=ImageDraw.Draw(im,'RGBA'); f=lambda P:[((a-x+z/2)*800/z,(b-y+z/2)*800/z) for a,b in P]
    for p,h in B:
        q=f(p)
        if max(a for a,_ in q)<0 or min(a for a,_ in q)>800 or max(b for _,b in q)<0 or min(b for _,b in q)>800: continue
        d.polygon(q,fill=(255,0,0,95),outline=(170,0,0,255)); [d.polygon(f(g),fill=(255,255,255,130),outline=(0,0,200,255)) for g in h]
    o.paste(im,((k%3)*800,(k//3)*800))
o.save(a[1])
