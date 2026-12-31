import sys; from z18 import *; import trace
def sheet(cs,out,size=440,px=960,L=None):
    o=Image.new('RGB',(px*len(cs),px))
    for k,c in enumerate(cs): o.paste(view(*c,size,px,[(L or trace.LINE,(230,0,180,150))]),(k*px,0))
    o.save(out)
if __name__=='__main__':
    a=sys.argv; cs=[tuple(map(int,c.split(','))) for c in a[2:]]; sheet(cs,a[1])
