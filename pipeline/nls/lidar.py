"""Height above ground from LiDAR for Scotland Phase 5 (50 cm surface and terrain models), read in z16 px map units.
lidar.py DIR : reads just the Currie - Juniper Green window of the two public tiles over HTTP into DIR/*.npz. Needs rasterio and pyproj."""
import sys,os,math,glob,numpy as np; from scipy import ndimage as nd; from pyproj import Transformer
T=Transformer.from_crs(4326,27700,always_xy=True); N_=65536*256; URL='/vsicurl/https://srsp-open-data.s3.eu-west-2.amazonaws.com/lidar/phase-5/%s/27700/gridded/%s_50CM_%s_PHASE5.tif'
def osgb(x,y): return T.transform((np.asarray(x)+32155*256)/N_*360-180,np.degrees(np.arctan(np.sinh(np.pi*(1-2*(np.asarray(y)+20422*256)/N_)))))
def load(d):
    L=[]
    for f in sorted(glob.glob(os.path.join(d,'*.npz'))): q=np.load(f); L.append((q['dsmt'],np.where(q['dsm']>0,q['dsm'],np.nan)-q['dtm'],np.where(q['dtm']>0,q['dtm'],np.nan)))
    return L
def sample(L,xs,ys,bare=False):                                            # height above ground, or the bare ground itself
    E,N=osgb(xs,ys); o=np.full(np.shape(xs),np.nan)
    for t,H,G in L:
        A=G if bare else H; c=(E-t[2])/t[0]-.5; r=(N-t[5])/t[4]-.5; ok=(c>0)&(r>0)&(c<A.shape[1]-1)&(r<A.shape[0]-1); h=nd.map_coordinates(A,[r,c],order=1,cval=np.nan); o=np.where(ok&np.isfinite(h),h,o)
    return o
if __name__=='__main__':
    import rasterio; from rasterio.windows import from_bounds,Window
    d=sys.argv[1]; os.makedirs(d,exist_ok=True); os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR'); c=[osgb(x,y) for x in(2590,4360) for y in(3960,5090)]; b=(min(p[0] for p in c),min(p[1] for p in c),max(p[0] for p in c),max(p[1] for p in c))
    for tile in('NT16NE','NT26NW'):
        o={}
        for k in('dsm','dtm'):
            with rasterio.open(URL%(k,tile,k.upper())) as s: w=from_bounds(*b,s.transform).intersection(Window(0,0,s.width,s.height)).round_offsets().round_lengths(); o[k]=s.read(1,window=w); o[k+'t']=np.array(s.window_transform(w))[:6]
        np.savez_compressed(os.path.join(d,tile+'.npz'),**o); print(tile,o['dsm'].shape)
