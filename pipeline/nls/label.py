import sys; from hatch import *; from railmask import draw
# numbered candidates for labelling
def cand(x,y,z): return region(x-z/2,y-z/2,x+z/2,y+z/2),draw(x-z/2,y-z/2,x+z/2,y+z/2)
R=[(3800,4350,260),(5450,2650,240),(6900,1250,260),(2720,4950,240),(5130,3400,200),(3200,4790,220)]
if __name__=='__main__':
    from PIL import ImageFont; ft=ImageFont.load_default(15)
    for q,(x,y,z) in enumerate(R):
        im,r=cand(x,y,z); m,lab,X,cen=detect(im,r); a=np.asarray(im).copy(); a[m>0]=(a[m>0]*0.6+np.array([255,60,60])*0.4).astype(np.uint8)
        im=Image.fromarray(a); d=ImageDraw.Draw(im)
        for k in range(1,len(cen)): d.text(tuple(cen[k]-[6,8]),str(k),fill=(0,0,255),font=ft,stroke_width=2,stroke_fill=(255,255,255))
        im.save(f'{sys.argv[1]}/lab{q}.png'); print(q,len(cen)-1)
