"""Height above ground from LiDAR for Scotland Phase 5 (50 cm surface and terrain models), read in z16 px map units.
lidar.py DIR : reads just the windows round the villages from the public tiles over HTTP into DIR/*.npz. Needs rasterio and pyproj."""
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
    d=sys.argv[1]; os.makedirs(d,exist_ok=True); os.environ.update(GDAL_DISABLE_READDIR_ON_OPEN='EMPTY_DIR')
    AREAS=dict(lanark=((2590,3960,4360,5090),('NT16NE','NT26NW')),balerno=((920,5050,2470,5950),('NT16NE',)),village=((1040,5880,1740,6260),('NT16NE',)),lodge=((930,5930,1060,6090),('NT16NE',)),colinton=((4580,3300,5320,4220),('NT26NW',)),slateford=((5040,2430,5720,3170),('NT27SW',)))
    for a,(q,tiles) in AREAS.items():
        c=[osgb(x,y) for x in q[::2] for y in q[1::2]]; b=(min(p[0] for p in c),min(p[1] for p in c),max(p[0] for p in c),max(p[1] for p in c))
        for tile in tiles:
            f=os.path.join(d,f'{a}-{tile}.npz'); o={}
            if os.path.exists(f): continue
            for k in('dsm','dtm'):
                with rasterio.open(URL%(k,tile,k.upper())) as s: w=from_bounds(*b,s.transform).intersection(Window(0,0,s.width,s.height)).round_offsets().round_lengths(); o[k]=s.read(1,window=w); o[k+'t']=np.array(s.window_transform(w))[:6]
            np.savez_compressed(f,**o); print(a,tile,o['dsm'].shape,float(np.max(o['dsm'])))
