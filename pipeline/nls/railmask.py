import numpy as np, cv2; from ov import w2m,Z,J
def draw(x0,y0,x1,y1,k=4):
    """Railway tracks as a mask over a z16 box at k px per unit."""
    r=np.zeros((int((y1-y0)*k),int((x1-x0)*k)),np.uint8)
    def ln(P,w): cv2.polylines(r,[np.round((w2m(P)-[x0,y0])*k).astype(np.int32)],False,1,int(round(w*k/1.343)))
    ln(Z['T'],7); ln(Z['MW'],13); ln(Z['Y'],12); ln(Z['T'][4100:],14)
    for p in J['sidings']: ln(p,6)
    for p in J['others']: ln(np.array(p)[:,[0,2]],13)
    return r
