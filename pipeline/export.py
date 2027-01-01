"""Build data/: height.png, albedo.jpg (ground colour), splat.png (ground type), trees.bin, far buildings and scene.json."""
import numpy as np, json, math, cv2, os; from scipy import ndimage as nd; from scipy.spatial import cKDTree; from PIL import Image, ImageDraw, ImageFilter; import sys; sys.path.insert(0,'nls'); import trace as TR; from geo import px as px_ll
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','data'); J=json.load(open('stage2.json')); Z=np.load('stage2.npz'); A2=np.load('A2.npy').astype(np.float64)
MPP,W,H=J['MPP'],J['W'],J['H']; AH,AW=A2.shape; M=MPP/2; rng=np.random.default_rng(1905); T,ts,R,C,MW,Y=[Z[k] for k in ('T','ts','R','C','MW','Y')]; S_J=J['S_JUNC']; TUN=J['TUN']
hd=np.clip(np.round(A2*50),0,65535).astype(np.uint16); rgb=np.zeros((AH,AW,3),np.uint8); rgb[...,0]=hd>>8; rgb[...,1]=hd&255; Image.fromarray(rgb).save(f'{OUT}/height.png',optimize=True)   # 2 cm steps
yy,xx=np.mgrid[0:AH,0:AW]; WX=(xx-AW/2)*M; WZ=(yy-AH/2)*M
def w(P): P=np.asarray(P,float); return np.stack([(P[:,0]/4+192-W/2)*MPP,(P[:,1]/4+128-H/2)*MPP],1)
def W_(lat,lon): x,y=px_ll(lat,lon); return np.array([(x-W/2)*MPP,(y-H/2)*MPP])
def topx(P): P=np.asarray(P); return np.stack([P[:,0]/M+AW/2,P[:,1]/M+AH/2],1)
def linemask(P,width):
    im=np.zeros((AH*2,AW*2),np.uint8); cv2.polylines(im,[np.round(topx(P)*2).astype(np.int32)],False,1,max(1,int(round(width/M*2)))); return cv2.resize(im,(AW,AH),interpolation=cv2.INTER_AREA)>0
def dto(P,ub):
    m=np.ones((AH,AW),np.uint8); cv2.polylines(m,[np.round(topx(P)).astype(np.int32)],False,0,1); return cv2.distanceTransform(m,cv2.DIST_L2,5)*M
def noise(scale,seed,o=3):
    r=np.random.default_rng(seed); out=np.zeros((AH,AW),np.float32); a=1
    for k in range(o): s=scale/2**k/M; g=r.standard_normal((int(AH/s)+3,int(AW/s)+3)).astype(np.float32); out+=a*cv2.resize(g,(AW,AH),interpolation=cv2.INTER_CUBIC); a*=.5
    return out/1.5
gy,gx=np.gradient(nd.gaussian_filter(A2,1),M); slope=np.degrees(np.arctan(np.hypot(gx,gy)))
dT,dR,dC,dM,dY=dto(T,0),dto(R,0),dto(C,0),dto(MW,0),dto(Y,0); tR=cKDTree(R); band=dR<60; ww=np.full((AH,AW),6.,np.float32); q=np.stack([WX[band],WZ[band]],1); ww[band]=Z['rwidth'][tR.query(q)[1]]/2
# ---- map layers: mosaic z16 px -> grid (cells are 4 z16 px / 2 = same as MPP/2 / (MPP/4) = 2 z16 px)
FL=np.load('nls/fields.npz'); lab=FL['lab']; ox,oy=192*2,128*2; hh,wm=lab.shape
def place(a,fill=0): o=np.full((AH,AW),fill,a.dtype); y1=min(AH,oy+hh); x1=min(AW,ox+wm); o[oy:y1,ox:x1]=a[:y1-oy,:x1-ox]; return o
inM=place(np.ones_like(lab,bool)); mlab=place(lab); lines=place(FL['lines']); mwood=place(FL['wood'])
have=np.zeros((104,128),bool)
for f in os.listdir('nls/z18'): X,Y_=f[:-4].split('_'); a,b=int(X)-32155*4,int(Y_)-20422*4; have[b,a]=1
z18=place(np.kron(have,np.ones((32,32),bool))[:hh,:wm])
bm=np.load('nls/bmask.npy'); bcov=place(cv2.resize(bm,(wm,hh),interpolation=cv2.INTER_AREA) if False else bm.reshape(bm.shape[0]//4,4,bm.shape[1]//4,4).mean((1,3)).astype(np.float32),0.0); bld=bcov>0.35
if os.path.exists('nls/bfinal.json'):                                         # the polygons actually built, not every hatched patch
    im=np.zeros((AH*2,AW*2),np.uint8)
    for o_,h_ in json.load(open('nls/bfinal.json')): cv2.fillPoly(im,[np.round((np.array(q)/M+[AW/2,AH/2])*2).astype(np.int32) for q in [o_,*h_]],1)
    bcov=np.where(z18,cv2.resize(im.astype(np.float32),(AW,AH),interpolation=cv2.INTER_AREA),bcov); bld=bcov>0.35
FP=np.load('nls/footprints.npy') if os.path.exists('nls/footprints.npy') else None
nz,nz2,nz3=noise(130,3),noise(45,4),noise(9,5,2)
# ---- field colours: a mixed Lothian summer: pasture, hay, oats, turnips, potatoes, a little fallow
n=int(mlab.max())+1; crops=np.array([[86,104,52],[98,112,58],[78,98,48],[112,118,66],[150,142,86],[168,150,92],[86,108,60],[104,88,66],[128,124,72]],float); cw=np.array([7,6,5,4,2,1.6,1.8,.7,1.6]); cid=rng.choice(9,n,p=cw/cw.sum()); fcol=crops[cid]*rng.uniform(.93,1.07,(n,1)); fang=rng.uniform(0,math.pi,n)
alb=fcol[mlab].astype(np.float32)
# outside the mosaic: anisotropic Voronoi fields
out=~inM; ang=math.radians(28); U=WX*math.cos(ang)+WZ*math.sin(ang); V_=-WX*math.sin(ang)+WZ*math.cos(ang); gu,gv=np.meshgrid(np.arange(U.min(),U.max(),260),np.arange(V_.min(),V_.max(),170)); sd=np.stack([gu.ravel()+rng.uniform(-90,90,gu.size),gv.ravel()+rng.uniform(-60,60,gu.size)],1)
vl=np.zeros((AH,AW),int); vl[out]=cKDTree(sd*[1,1.3]).query(np.stack([U[out],V_[out]*1.3],1),p=3,workers=-1)[1]; vc=crops[rng.choice(9,len(sd),p=cw/cw.sum())]*rng.uniform(.93,1.07,(len(sd),1)); alb[out]=vc[vl[out]]
hv=out&((vl!=np.roll(vl,1,0))|(vl!=np.roll(vl,1,1)))
a_=np.where(inM,fang[mlab],ang); wv=WX*np.cos(a_)+WZ*np.sin(a_); tilled=np.where(inM,np.isin(cid[mlab],[4,5,6,7]),False); alb*=(1+np.where(tilled,.055,.02)*np.sin(wv/1.45))[...,None]; alb*=(1+.07*nz2+.06*nz)[...,None]
# ---- urban masks
E=lambda k:cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(k,k))
far=np.zeros((AH,AW),np.float32)
if FP is not None:
    P=w(FP[:,:2]); q=topx(P).astype(int); ok=(q[:,0]>0)&(q[:,0]<AW)&(q[:,1]>0)&(q[:,1]<AH); np.add.at(far,(q[ok,1],q[ok,0]),(FP[ok,2]*FP[ok,3]*(MPP/4)**2/M/M).astype(np.float32))
cov=cv2.GaussianBlur(np.where(z18,bcov,np.minimum(far,3)).astype(np.float32),(0,0),34/M); city=cv2.morphologyEx(((cov>.20)&(WX>w([(6000,0)])[0][0])).astype(np.uint8),cv2.MORPH_CLOSE,E(15))>0; vill=(cov>.035)&~city&inM
free=(~cv2.morphologyEx(bld.astype(np.uint8),cv2.MORPH_CLOSE,E(5)).astype(bool)); cl,_n=nd.label(free); sz=np.bincount(cl.ravel()); court=free&(sz[cl]<9000/M/M)&(sz[cl]>25/M/M)&z18
gl,_n=nd.label(~lines&~bld); gs=np.bincount(gl.ravel()); court|=city&z18&~bld&~lines&(gs[gl]<1500/M/M)
pm=lambda P:(lambda im:(ImageDraw.Draw(im).polygon([tuple(p) for p in topx(np.array([W_(*q) for q in P]))],fill=1),np.asarray(im)>0)[1])(Image.new('L',(AW,AH)))
gardens=pm([(55.95130,-3.20600),(55.95170,-3.19600),(55.95060,-3.19550),(55.94990,-3.20180),(55.94975,-3.20600)]); meadows=pm([(55.9415,-3.1990),(55.9405,-3.1850),(55.9380,-3.1850),(55.9378,-3.1985)]); links=pm([(55.9395,-3.2085),(55.9380,-3.2010),(55.9360,-3.2030),(55.9370,-3.2100)])
pz=lambda P:(lambda im:(ImageDraw.Draw(im).polygon([tuple(p) for p in topx(w(P))],fill=1),np.asarray(im)>0)[1])(Image.new('L',(AW,AH)))
harrison=pz([(6560,1620),(6720,1420),(6700,1500),(6665,1600),(6660,1700),(6590,1660)]); dalrycem=pz([(6590,1310),(6680,1205),(6745,1285),(6700,1345),(6600,1345)]); ncem=pz([(6330,1560),(6400,1490),(6560,1440),(6560,1470),(6470,1580),(6420,1640)]); parks=gardens|meadows|links|harrison|dalrycem|ncem
cs=W_(55.94855,-3.2004); cd=np.hypot(WX-cs[0],WZ-cs[1]); castle=cd<235
# ---- roads: the paired lines of the map closed up into bands
way=np.zeros((AH,AW),bool)
for r_ in J['roads']: way|=linemask(np.array(r_['p'])[:,[0,2]],r_['w'])
dW=np.full((AH,AW),1e3)
for r_ in J['roads']: dW=np.minimum(dW,dto(np.array(r_['p'])[:,[0,2]],0))
main=dW<14; rd=cv2.morphologyEx((lines&~bld).astype(np.uint8),cv2.MORPH_OPEN,E(3))>0; rl,k=nd.label(rd); rs=np.bincount(rl.ravel()); road=rd&(rs[rl]>220)&(dT>9)&(dR>ww+4)&(dC>12)&(dM>12)&~city&~main&~vill; wide=cv2.dilate(cv2.morphologyEx(road.astype(np.uint8),cv2.MORPH_OPEN,E(7)),E(7))>0; road&=~wide; hedge=((lines&~cv2.dilate(road.astype(np.uint8),E(3)).astype(bool)&~main)|hv)&~city&~vill
rail=dT<np.where(True,3.6,0); land=np.zeros((AH,AW),bool)
for p in TR.RAILLAND: land|=pz(p)
s_near=ts[cKDTree(T).query(np.stack([WX[dT<60],WZ[dT<60]],1),workers=-1)[1]]; hw=np.zeros((AH,AW),np.float32); h=np.where(s_near>S_J-80,6.4,3.3)
for st in J['stations']: h=np.where(np.abs(s_near-st['s'])<st['len']/2+12,np.maximum(h,9 if st['kind']=='branch' else 11 if st['kind']=='main' else 38),h)
inTun=(s_near>TUN[0])&(s_near<TUN[1]); h=np.where(inTun,0,h); hw[dT<60]=h; cinder=(dT<hw)|land|(dM<7)|(dY<14.5)
for p in J['others']: cinder|=dto(np.array(p)[:,[0,2]],0)<5.5
bank=(dT<hw+16)&(slope>13)&~cinder&~city
lawn=np.zeros((AH,AW),bool)
for g_ in J['greens']: lawn|=np.hypot(WX-g_['x'],WZ-g_['z'])<30
TERR=json.load(open('nls/modern.json'))['terrace']; tq=w([np.mean(q,0) for q in TERR]); dTe=cKDTree(tq).query(np.stack([WX.ravel(),WZ.ravel()],1),distance_upper_bound=40,workers=-1)[0].reshape(AH,AW)
road=way&(dT>3.4); hedge&=~way&~lawn; mwood&=~way&~lawn
# ---- colour the ground
def put(m,c,k=1.,n_=0.08): c=np.array(c,np.float32); alb[m]=alb[m]*(1-k)+c*k*(1+n_*nz2[m]+n_*.6*nz3[m])[:,None]
moor=(A2>232+14*nz)&~mwood; put(moor,(104,92,66),.8); put(moor&(nz2>.5),(84,70,72),.55)
sidew=(slope>12)&(dR<230)&(dT>7)&(nz2>-.75)|((dR<ww+16)&(nz2>.0)); wood=((mwood|sidew)&~city&~bld&~road)|(gardens&(nz2>-.1)&(cd>240)); wood&=~cinder&(dR>ww+1.5)&(dC>9)&~castle
dB=cv2.distanceTransform((~bld).astype(np.uint8),cv2.DIST_L2,5)*M; streets=city&(dB<13)&~court&~parks; put(vill,(92,98,60),.75); put(city,(96,98,66),.8); put(city&(nz3>.7),(112,102,80),.5); put(streets,(98,92,83)); put(court&city,(76,84,50),.85); put(parks,(84,104,52)); put(wood,(62,62,38),.85); put(castle&(slope<30),(88,94,54)); put(castle&(slope>=30),(84,76,66)); put(hedge,(58,66,36),.75,.2); put(road,(150,138,114),.95,.05); put(bank,(108,106,58),.65,.15); put(cinder,(74,68,61),1,.12); put(land,(78,71,62),1,.14)
put(dR<ww+1.2,(66,60,46)); put((dR>=ww+1.2)&(dR<ww+3.5),(92,90,56),.6); put(dC<6.6,(50,50,40)); put((dC>=7)&(dC<9.4),(142,128,102))
Image.fromarray(np.clip(alb,0,255).astype(np.uint8)).save(f'{OUT}/albedo.jpg',quality=88)
sp=np.zeros((AH,AW,3),np.float32); sp[...,0]=cinder|road|((dC>=7)&(dC<9.4)); sp[...,1]=streets*1.; sp[...,2]=wood*1.; sp=cv2.GaussianBlur(sp,(0,0),.7); Image.fromarray((sp*255).astype(np.uint8)).save(f'{OUT}/splat.png',optimize=True)
# ---- trees: [x,z,height,species]; species 0-1 oak 2-4 ash/sycamore/beech 5 spruce 6 pine 7 shrub
bl=cv2.dilate(bld.astype(np.uint8),E(3))>0; okT=~bl&(dT>5.5)&(dR>ww+1)&(dC>8.5)&(dM>9)&~land&(dY>16)&~((dT<hw+4))&~way&(dW>6.6)&~lawn&(dTe>17)
tr=[]; add=lambda x,z,h,k:tr.append((x,z,h,k))
def at(x,z): return min(AH-1,max(0,int(z/M+AH/2))),min(AW-1,max(0,int(x/M+AW/2)))
def bro(): return int(rng.choice([0,1,2,3,4],p=[.2,.2,.22,.2,.18]))
sy=np.load('nls/treesyms.npy'); sw=w(sy[:,:2]); used=np.zeros((AH//2+1,AW//2+1),bool)
for (x,z) in sw:
    j,i=at(x,z)
    if okT[j,i] and not city[j,i] and not moor[j,i] and not used[j//2,i//2]: used[j//2,i//2]=1; add(x,z,rng.uniform(11,20),bro())
g=7.4; jj,ii=np.mgrid[0:AH:g/M,0:AW:g/M]; jj=(jj+rng.uniform(-1.2,1.2,jj.shape)).astype(int).clip(0,AH-1).ravel(); ii=(ii+rng.uniform(-1.2,1.2,ii.shape)).astype(int).clip(0,AW-1).ravel()
k=wood[jj,ii]&okT[jj,ii]&(rng.random(jj.size)<np.where(gardens[jj,ii],.35,.72))
for j,i in zip(jj[k],ii[k]): e=rng.random(); add(WX[j,i]+rng.uniform(-1,1),WZ[j,i]+rng.uniform(-1,1),rng.uniform(9,21),bro() if e<.84 else 5 if e<.93 else 6)
def scatter(m,p,lo,hi,kf):
    j,i=np.where(m&okT); s=rng.random(len(j))<p
    for a,b in zip(j[s],i[s]): add(WX[a,b]+rng.uniform(-1.3,1.3),WZ[a,b]+rng.uniform(-1.3,1.3),rng.uniform(lo,hi),kf())
near=(dT<900)|(dR<600)
scatter(hedge&near,.55,1.5,3.0,lambda:7); scatter(hedge&~near,.10,2,4,lambda:7); scatter(hedge,.006,9,16,bro); scatter((vill|court)&~road&~lines,.012,4,9,lambda:int(rng.choice([2,3,4,7]))); scatter((dalrycem|ncem|meadows|links|harrison),.012,8,15,bro); scatter(bank|((dR<ww+7)&~city),.10,1.0,2.6,lambda:7); scatter(wood&near,.10,1.2,3,lambda:7)
tr=np.array(tr); print('trees',len(tr),np.bincount(tr[:,3].astype(int)))
b=np.zeros(len(tr),dtype=[('x','<f4'),('z','<f4'),('h','<f4'),('k','<f4')]); b['x'],b['z'],b['h'],b['k']=tr.T; open(f'{OUT}/trees.bin','wb').write(b.tobytes())
# the places outside the sharp tiles where the map really has buildings; the coarse reading takes hedgerow trees and railway lines for houses
FARBOX=[(1165,5850,1440,6250),(955,6010,1030,6180),(2800,5765,2920,5880),(6470,3070,6650,3190)]
FARC=[(1382,4512,25),(1093,4733,25),(1895,4347,35),(1806,4690,35),(3360,5432,45),(3200,5480,30),(3070,5642,15),(3310,3585,35),(3635,3595,35),(4270,3558,35),(3325,3838,20),(4263,4765,30),(4780,4555,40),(5045,4455,45),(4965,4860,50),(5045,4545,12),(4735,2060,40),(5315,1900,25),(5420,1910,40),(5190,2130,35),(6020,3000,18),(6400,2710,30),(6520,2705,60),(6550,2825,12),(5960,3330,30)]
# ---- buildings beyond the sharp tiles: simple blocks from the coarser footprints
fb=[]
if FP is not None:
    P=w(FP[:,:2])
    for (x,z),f in zip(P,FP):
        j,i=at(x,z)
        if z18[j,i] or castle[j,i] or parks[j,i] or not (0<z/M+AH/2<AH): continue
        zx,zy=(x/MPP+W/2-192)*4,(z/MPP+H/2-128)*4
        if (zx<6300 or (zy>2400 and zx<6700)) and not (any(a0<zx<c0 and b0<zy<d0 for a0,b0,c0,d0 in FARBOX) or any((zx-a0)**2+(zy-b0)**2<r0*r0 for a0,b0,r0 in FARC)): continue
        ww_,dd=f[2]*MPP/4,f[3]*MPP/4; c_=city[j,i]; fb.append([round(float(x),1),round(float(z),1),round(max(float(ww_),4),1),round(max(float(dd),4),1),round(float(rng.uniform(12,16) if c_ else rng.uniform(4,7.5)),1),round(float(f[4]),3),0,int(rng.integers(6)),0,1 if c_ else 0])
# Old Town and New Town east of the map sheet
cx0=w([(8192,0)])[0][0]
for k_ in range(9000):
    x=rng.uniform(cx0+8,W/2*MPP-20); z=rng.uniform(-H/2*MPP+20,w([(0,1700)])[0][1]); j,i=at(x,z)
    if castle[j,i] or parks[j,i] or len(fb)>9e4: continue
    a=math.radians(-17 if z<cs[1]-120 else -12); u=x*math.cos(a)+z*math.sin(a); v=-x*math.sin(a)+z*math.cos(a)
    if (u%92)<13 or (v%58)<13 or 15<(v%58)-13+0<0: continue
    fb.append([round(x,1),round(z,1),round(rng.uniform(14,24),1),11,round(rng.uniform(13,19),1),round(a,3),0,int(rng.integers(6)),0,1])
json.dump(fb,open(f'{OUT}/far.json','w'),separators=(',',':')); print('far blocks',len(fb))
yz=Z['yz']; r2=lambda v:round(float(v),2)
# mill stacks only at the paper mills and works that needed steam
ch=[(3222,4800,85,3.3),(3128,4822,30,1.6),(3660,4500,32,1.7),(4365,4092,28,1.5),(4886,4160,33,1.7),(5128,3392,34,1.7),(5425,2570,36,1.8),(6170,1120,46,2.2),(6095,2020,34,1.8),(6975,1090,48,2.3),(7090,1100,42,2.1),(7180,1010,38,2.0),(6350,1590,36,1.9),(5225,3885,26,1.4)]
sc=dict(mpp=MPP,mpp_h=M,w=W,h=H,track=[[r2(p[0]),round(float(y),3),r2(p[1])] for p,y in zip(T[::2],Z['prof'][::2])],track_step=4.0,length=J['L'],river=[[round(float(p[0]),1),r2(l),round(float(p[1]),1),round(float(a),1)] for p,l,a in zip(R[::2],Z['wl'][::2],Z['rwidth'][::2])],
 canal=[[round(float(p[0]),1),round(float(p[1]),1)] for p in C[::2]],canal_level=r2(Z['CL']),mainwest=[[round(float(p[0]),1),r2(y),round(float(p[1]),1)] for p,y in zip(MW[::2],Z['mwz'][::2])],yard=[[r2(p[0]),r2(y),r2(p[1])] for p,y in zip(Y[::2],yz[::2])],
 stations=J['stations'],bridges=J['bridges'],road_bridges=J['road_bridges'],weirs=J['weirs'],sidings=J['sidings'],others=J['others'],tunnel=TUN,junction=S_J,canal_cross=J['CANAL_X'],castle=[r2(v) for v in cs],school=w([(2626.3,4918.8),(2610.4,4929.8),(2616.8,4939.0),(2632.7,4928.0)]).round(2).tolist(),westmill_siding=w([(4966,4003),(4950,4022),(4933,4047),(4917,4076),(4898,4098),(4882,4117),(4868,4136)]).round(2).tolist(),lanes=J['roads'],spans=J['spans'],greens=J['greens'],terrace=[w(q).round(2).tolist() for q in TERR],mills=[],
 chimneys=[[*[round(float(v),1) for v in w([(x,y)])[0]],h_,r_] for x,y,h_,r_ in ch],roads=dict(princes=w([(7462,448),(7590,397),(7900,262)]).tolist(),lothian=w([(7462,448),(7490,593),(7505,800),(7525,1010)]).tolist()),
 landmarks=dict(stmary=w([(7040,590)])[0].tolist(),stcuthbert=w([(7605,480)])[0].tolist(),stjohn=w([(7498,441)])[0].tolist(),currie_kirk=w([(2762,5018)])[0].tolist(),colinton_kirk=w([(5120,3868)])[0].tolist(),craiglockhart_hydro=W_(55.9190,-3.2385).tolist()))
json.dump(sc,open(f'{OUT}/scene.json','w'),separators=(',',':'))
Image.fromarray(np.clip(alb,0,255).astype(np.uint8)).resize((1152,896),Image.LANCZOS).save('/private/tmp/claude-501/s/057973386329/scratchpad/alb.png'); c=topx(w([(4950,3900)]))[0].astype(int); c2=topx(w([(7000,1000)]))[0].astype(int)
o=Image.new('RGB',(1600,800)); [o.paste(Image.fromarray(np.clip(alb[q[1]-250:q[1]+250,q[0]-250:q[0]+250],0,255).astype(np.uint8)).resize((800,800)),(k*800,0)) for k,q in enumerate((c,c2))]; o.save('/private/tmp/claude-501/s/057973386329/scratchpad/alb2.png')
