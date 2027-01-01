"""Turn the map's building outlines into 3D: walls with facade coordinates, hipped/gabled roofs, chimney stacks. Writes data/buildings.bin."""
import numpy as np, json, math, cv2, os; import triangle as tri; from scipy import ndimage as nd; from skimage.morphology import medial_axis
from shapely.geometry import Polygon, Point
J=json.load(open('stage2.json')); Z=np.load('stage2.npz'); A2=np.load('A2.npy'); MPP,W,H=J['MPP'],J['W'],J['H']; H2,W2=A2.shape; M2=MPP/2; K=MPP/4
def hz(P): P=np.atleast_2d(P); return nd.map_coordinates(A2,[P[:,1]/M2+H2/2,P[:,0]/M2+W2/2],order=1,mode='nearest')
def w(P): P=np.asarray(P,float); return np.stack([(P[:,0]/4+192-W/2)*MPP,(P[:,1]/4+128-H/2)*MPP],1)
from scipy.spatial import cKDTree
tR,tC,tT=cKDTree(Z['R']),cKDTree(Z['C']),cKDTree(Z['T']); rw=Z['rwidth']; ts=Z['ts']
import sys; sys.path.insert(0,'nls'); import trace as TR
LAND=[Polygon(w(p)) for p in TR.RAILLAND]; tO=cKDTree(np.vstack([np.array(p)[:,[0,2]] for p in J['others']]+[Z['MW']])); city0=lambda c:c[0]>w([(5560,0)])[0][0]
REJ=w([(3155,4697),(3112,4774),(3180,4823),(3203,4820),(3157,4847),(3225,4815),(3250,4887),(5058,3356),(5015,3404),(5053,3417),(5167,3413),(5150,3428),(5042,3512),(2721,4819),(2764,4819),(2788,4819),(3806,4179),(3629,4192),(3868,4474),(3734,4487),(3635,4488),(5432,2690),(5420,2736),(5527,2613),(5553,2627)])
MILL=[(3830,5,0),(3640,4500,45),(2036,5355,20),(1605,5500,30),(3935,4283,16),(3428,4620,30),(5207,3893,30),(3180,4775,150),(1615,5500,40),(2190,5215,70),(3450,4610,50),(3500,4585,30),(3680,4500,75),(3915,4300,70),(4205,4180,45),(4390,4095,80),(4820,4140,95),(5200,3890,60),(5110,3400,80),(5040,3440,50),(5235,3090,50),(5400,2570,130),(6120,2010,60),(6180,1130,150),(6920,1120,60),(7000,1100,80),(6950,1210,60)]
MW_=w([m[:2] for m in MILL]); MWr=np.array([m[2]*1.343 for m in MILL])
SKIP=[w(p) for p in [[(7385,680),(7420,560),(7440,520),(7440,440),(7470,440),(7500,560),(7478,640),(7440,700),(7340,790),(7290,790)],[(7474,440),(7512,424),(7516,436),(7484,456)],[(7404,438),(7437,426),(7512,404),(7560,389),(7566,402),(7532,416),(7477,434),(7472,442),(7480,470),(7466,466),(7462,462),(7441,461),(7438,444),(7420,441)],[(7464,466),(7477,452),(7500,540),(7508,600),(7496,610)]]]   # station shed and hotel are modelled by hand
SKIP=[Polygon(p).buffer(4) for p in SKIP]
GOODS=w([(1364,5690),(1410,5495),(1422,5500)])
castle=w([(7768,470)])[0] if False else None
FIX=json.load(open('nls/bfix.json')); REJ2=w(FIX['reject']+[(5025,3100),(4840,3535),(4850,3521),(5052,3222),(5035,3215),(5090,3130)]); ADD=[Point(p) for p in w(FIX['add']+[(3668,4500),(3935,4285)])];
ONLY=[(965,5525,1020,5592),(1120,5558,1168,5582),(1228,5470,1264,5540),(1036,5578,1052,5594),(1374,5546,1394,5566),(1548,5415,1678,5532),(1000,5680,1095,5722),(1205,5740,1315,5800),(1390,5812,1448,5892),(1500,5732,1520,5752),(1255,5840,1310,5885),(2025,5340,2050,5372),(2036,5478,2070,5528),(2136,5175,2228,5285),(2360,5110,2386,5132),(2532,5002,2552,5024),(2600,4770,3105,5066),(2788,5100,2848,5166),(2800,5160,2845,5240),(2960,5290,2990,5315),(1430,5128,1602,5174),(3050,5018,3072,5042),(3154,5160,3245,5182),(3100,4690,3400,4910)]
STRAY=[(3690,4015,3750,4070),(4280,3645,4335,3690),(3975,4455,4025,4472),(4735,4155,4820,4180),(4250,4204,4290,4220),(4950,4205,4995,4220),(4722,4240,4764,4260),(4695,4325,4720,4355),(4940,4325,4970,4355),(5190,4325,5220,4355),(4950,4380,5012,4400),(3745,4555,3768,4572),(5036,2350,5112,2475),(5225,2188,5290,2205),(5340,2070,5385,2090),(5108,2544,5150,2560),(6110,2420,6180,2480),(6280,2235,6435,2430),(6240,2005,6435,2210),(6445,2225,6515,2300),(5915,1900,6032,1952),(6228,1815,6288,1957),(6070,2035,6100,2085),(4830,2985,4915,3005),(5636,2890,5690,2904),(5984,2912,6000,2924),(5436,3066,5474,3082),(5386,3130,5410,3185),(5460,3335,5495,3355),(5510,3240,5560,3315),(5580,3280,5620,3315),(5898,2146,5935,2158),(5905,2050,5930,2064),(6590,2174,6620,2186),(5735,2260,5750,2275),(5030,3078,5072,3186)]
def real(c):
    x,y=wi(np.array([c]))[0]; hit=lambda R:any(a<=x<=c_ and b<=y<=d for a,b,c_,d in R); return hit(ONLY) if x<3400 else not hit(STRAY)
HAND=[Point(p) for p in w([(3854.4,4282),(3994,4176.7),(2762.9,5021.7),(5183.2,3861.2),(6515,1564)])]   # churches are modelled by hand
B=json.load(open('nls/bpoly.json')); rng=np.random.default_rng(11)
V=[];A=[];C=[];I=[]; RV=[];RA=[];RI=[]; CH=[]; nv=nr=0; stats={}
def wall(p,q,y0,hw,base,kind,seed,col):
    global nv; L=math.hypot(q[0]-p[0],q[1]-p[1])
    if L<0.25: return
    V.extend([[p[0],y0,p[1]],[q[0],y0,q[1]],[q[0],base+hw,q[1]],[p[0],base+hw,p[1]]])
    A.extend([[0,L,y0-base,hw],[L,L,y0-base,hw],[L,L,hw,hw],[0,L,hw,hw]]); C.extend([[kind,seed,col,0]]*4); I.extend([nv,nv+1,nv+2,nv,nv+2,nv+3]); nv+=4
def roofmesh(P,T,y,kind,rc,seed,dirs):
    global nr
    P=np.asarray(P)
    for p,h_ in zip(P,y): RV.append([p[0],h_,p[1]]); RA.append([rc,seed])
    for t in T:
        a,b,c=[np.array([P[i][0],y[i],P[i][1]]) for i in t]; RI.extend([nr+t[0],nr+t[1],nr+t[2]] if np.cross(b-a,c-a)[1]>=0 else [nr+t[0],nr+t[2],nr+t[1]])
    nr+=len(P)
def chimney(x,z,y,ang,wd,dp,h,pots,col): CH.append([x,y,z,ang,wd,dp,h,pots,col])
def clean(P):
    P=[p for i,p in enumerate(P) if np.hypot(*(p-P[i-1]))>0.35]; ch=True
    while ch and len(P)>4:
        ch=False
        for i in range(len(P)):
            a,b,c=P[i-1],P[i],P[(i+1)%len(P)]; u,v=b-a,c-b; s=abs(u[0]*v[1]-u[1]*v[0])/(np.hypot(*u)*np.hypot(*v)+1e-9)
            if s<0.10 and u@v>0: P.pop(i); ch=True; break
    return np.array(P)
n=0; FIN=[]
from shapely.geometry import LineString; from shapely.ops import unary_union
ROAD=unary_union([LineString(np.array(r['p'])[:,[0,2]]).buffer(r['w']/2+0.4) for r in J['roads']]); CUT=unary_union([LineString(Z['T'][4075:][::6]).buffer(17),*[LineString(np.array(p)[::3][:,[0,2]]).buffer(9) for p in J['others']],*LAND]); wi=lambda P:np.stack([((P[:,0]/MPP+W/2)-192)*4,((P[:,1]/MPP+H/2)-128)*4],1)
def pieces(B):                                                             # take the railway out of anything the hatching joined on to it
    for o,hs in B:
        P=w(o); pg=Polygon(P)
        if P[:,0].max()<w([(5560,0)])[0][0] or not pg.is_valid or not pg.intersects(CUT): yield o,hs; continue
        full=Polygon(P,[w(h) for h in hs if len(h)>2]); full=full if full.is_valid else full.buffer(0); q=full.difference(CUT)
        if q.area>0.97*full.area: yield o,hs; continue
        if q.area<0.3*full.area and full.area<4000: continue
        q=q.buffer(-2.4,join_style=2).buffer(2.4,join_style=2)
        for g in (q.geoms if q.geom_type=='MultiPolygon' else [q]):
            if g.is_empty or g.area<40: continue
            g=g.simplify(0.8); mr=g.minimum_rotated_rectangle.exterior.coords; l=sorted([math.dist(mr[0],mr[1]),math.dist(mr[1],mr[2])])
            if l[1]/max(l[0],.1)>6 and l[0]<16: continue
            yield wi(np.array(g.exterior.coords)[:-1]).tolist(),[wi(np.array(i.coords)[:-1]).tolist() for i in g.interiors]
def offroad(B):                                                            # nothing stands in the road
    for o,hs in B:
        pg=Polygon(w(o)); pg=pg if pg.is_valid else pg.buffer(0); q=pg.intersection(ROAD).area if pg.intersects(ROAD) else 0
        if q<1: yield o,hs; continue
        full=Polygon(w(o),[w(h) for h in hs if len(h)>2]); full=full if full.is_valid else full.buffer(0); d=full.difference(ROAD).buffer(-1.2,join_style=2).buffer(1.2,join_style=2)
        for g in (d.geoms if d.geom_type=='MultiPolygon' else [d]):
            if g.is_empty or g.area<36 or g.area<0.12*full.area: continue
            g=g.simplify(0.5); yield wi(np.array(g.exterior.coords)[:-1]).tolist(),[wi(np.array(i.coords)[:-1]).tolist() for i in g.interiors]
B=[b for b in B if not (Polygon(b[0]).buffer(0).distance(Point(2640,4946))<1 and Polygon(b[0]).buffer(0).area>200)]+[[[[2631.5,4947],[2642.5,4936.5],[2646,4941],[2635.5,4951.5]],[]]]
for o,hs in offroad(pieces(B)):
    P=w(o); c=P.mean(0); pg=Polygon(P)
    if not pg.is_valid: pg=pg.buffer(0)
    keepit=(not pg.is_empty) and any(pg.distance(a_)<8 for a_ in ADD)
    if not pg.is_empty and not real(c): continue
    if any(pg.distance(h_)<2 for h_ in HAND): continue
    if pg.is_empty or pg.geom_type!='Polygon': continue
    ar=pg.area; per=pg.length
    if ar<20 or (not keepit and (np.hypot(*(REJ-c).T).min()<14 or np.hypot(*(REJ2-c).T).min()<7)): continue
    if any(s.contains(Point(c)) for s in SKIP): continue
    s_=np.array(pg.exterior.interpolate(np.linspace(0,1,24,endpoint=False),normalized=True).__class__ is None) if False else np.array([pg.exterior.interpolate(t,normalized=True).coords[0] for t in np.linspace(0,1,24,endpoint=False)])
    dr,ir=tR.query(s_); dc=tC.query(s_)[0]; dt,it=tT.query(s_)
    if not keepit and ((dr<rw[ir]/2+0.3).mean()>0.2 or (dc<7.5).mean()>0.25): continue
    if (dt<(3.2 if ts[it[0]]<8200 else 7)).any(): continue
    fill=ar/pg.minimum_rotated_rectangle.area; thin=ar/(per/2)               # mean width-ish
    near=dt.mean()<34 and ts[it].mean()<8200
    if not keepit and near and ts[it].mean()<8150:                                            # shapes beside the branch: slope marks run along the line
        mr=np.array(pg.minimum_rotated_rectangle.exterior.coords)[:3]; e=[mr[1]-mr[0],mr[2]-mr[1]]; l=[np.hypot(*v) for v in e]; k_=int(l[1]>l[0]); ax=e[k_]/l[k_]; asp=max(l)/max(min(l),.1)
        kk=it[dt.argmin()]; tv=Z['T'][min(kk+4,len(ts)-1)]-Z['T'][max(kk-4,0)]; al=abs(ax@tv)/np.hypot(*tv)
        if (asp>3.2 and al>0.86 and dt.min()<20) or (asp>5 and al>0.9 and dt.min()<48) or dt.min()<5.2: continue
        if any(abs(ts[it[dt.argmin()]]-st['s'])<st['len']/2+30 and dt.min()<17 for st in J['stations'] if st['kind']=='branch'): continue   # station buildings are modelled separately
    if ts[it].mean()>=8150 or city0(c):                                          # tracks in yards and along the main lines are not terraces
        inl=np.mean([any(p.contains(Point(q)) for p in LAND) for q in s_]); do=tO.query(s_)[0]; mr=np.array(pg.minimum_rotated_rectangle.exterior.coords)[:3]; l=sorted([np.hypot(*(mr[1]-mr[0])),np.hypot(*(mr[2]-mr[1]))]); asp=l[1]/max(l[0],.1)
        if inl>0.3 and not (300<ar<3500 and fill>0.62 and asp<4.5 and dt.min()>15): continue
        if (do<9).mean()>0.12 or (dt<13).mean()>0.22 or (dt.min()<11 and asp>5): continue
    if any(np.hypot(c[0]-q[0],c[1]-q[1])<18 for q in GOODS): continue
    if not keepit and (thin<2.0 or (near and thin<3.6 and fill<0.62)): continue               # hachures, road edges
    city=c[0]>w([(6240,0)])[0][0] and c[1]<w([(0,2050)])[0][1]
    mill=(np.hypot(*(MW_-c).T)<MWr).any() and ar>60
    seed=int(rng.integers(256)); g=hz(np.vstack([P,[c]])); base=float(g.min()); top=float(g.max())
    small=ar<330 and fill>0.70 and not hs
    if small:                                                                  # square up simple buildings
        P=np.array(pg.minimum_rotated_rectangle.exterior.coords)[:4]; c=P.mean(0); k=math.sqrt(fill); P=c+(P-c)*min(1,k*1.02)
    else: P=clean(np.array(pg.exterior.coords)[:-1])
    if len(P)<3: continue
    dmax=0
    if city:
        if mill or ar>3500 and fill>0.75 and thin>14: kind,hw=3,rng.uniform(9,13)
        elif ar<140: kind,hw=0,rng.uniform(4.5,7)
        elif ar<420 and thin<9: kind,hw=0,rng.uniform(6,9)
        else: kind,hw=1,(14.2 if c[1]<w([(0,760)])[0][1] else 15.6)+rng.uniform(-1,1.4)
    elif mill: kind,hw=4,(rng.uniform(9.3,12.6) if ar>500 else rng.uniform(5.5,8.5))
    elif ar>650: kind,hw=0,rng.uniform(6,8.2)
    elif ar>120: kind,hw=2 if rng.random()<.75 else 0,rng.uniform(6.1,7.4)
    else: kind,hw=(5 if rng.random()<.4 else 0),(rng.uniform(2.6,3.4) if ar<60 else rng.uniform(3.4,5.8))
    col=int(rng.integers(6)); rc=0 if (city or mill or rng.random()<.86) else 2
    hw+=min(top-base,3)*0.5
    y0=min(base-1.2,float(hz(P).min())-1.0)
    def ring(Q,ccw):
        sa=((Q[:,0]*np.roll(Q[:,1],-1))-(np.roll(Q[:,0],-1)*Q[:,1])).sum()
        if (sa>0)!=ccw: Q=Q[::-1]
        for i in range(len(Q)): wall(Q[i],Q[(i+1)%len(Q)],y0,hw,base,kind,(seed+i//2*7)%256 if not small else seed,col)
        return Q
    holes=[]
    if not small:
        for h_ in hs:
            q=clean(w(h_))
            if len(q)>=3 and Polygon(q).is_valid and Polygon(q).area>14: holes.append(q)
    if not small:
        pv=Polygon(P)
        if not pv.is_valid: continue
        ok=[]
        for q in holes:
            hq=Polygon(q)
            if pv.buffer(-0.4).contains(hq) and all(hq.distance(Polygon(z))>0.4 for z in ok): ok.append(q)
        holes=ok
    ring(P,False); [ring(q,True) for q in holes]
    yT=base+hw
    if small:
        e0,e1=P[1]-P[0],P[2]-P[1]; L0,L1=np.hypot(*e0),np.hypot(*e1)
        if L0<L1: P=np.roll(P,-1,0); e0,e1=P[1]-P[0],P[2]-P[1]; L0,L1=np.hypot(*e0),np.hypot(*e1)
        ux,uz=e0/L0,e1/L1; rh=min(L1/2,5.5)*(0.84 if kind!=5 else 0.95); m0,m1=(P[0]+P[3])/2,(P[1]+P[2])/2; hip=kind==2 and rng.random()<.5
        if hip: m0r,m1r=m0+ux*L1*.42,m1-ux*L1*.42
        else: m0r,m1r=m0,m1
        ov=0.28; E=[P[0]-uz*ov-ux*(ov if hip else 0.12),P[1]-uz*ov+ux*(ov if hip else 0.12),P[2]+uz*ov+ux*(ov if hip else 0.12),P[3]+uz*ov-ux*(ov if hip else 0.12)]
        Q=[*E,m0r-(0 if hip else ux*0.12),m1r+(0 if hip else ux*0.12)]; d=ov*2*rh/L1; Y=[yT-d]*4+[yT+rh]*2
        roofmesh(Q,[(0,1,5),(0,5,4),(2,3,4),(2,4,5)]+([(3,0,4),(1,2,5)] if hip else []),Y,kind,rc,seed,None)
        if not hip:
            for a_,b_,m_ in ((P[3],P[0],m0),(P[1],P[2],m1)):                      # stone gables
                V.extend([[a_[0],yT,a_[1]],[b_[0],yT,b_[1]],[m_[0],yT+rh,m_[1]]]); A.extend([[0,-L1,hw,hw],[L1,-L1,hw,hw],[L1/2,-L1,hw+rh,hw]]); C.extend([[kind,seed,col,0]]*3); I.extend([nv,nv+1,nv+2]); nv+=3
        if hw>2.9 and kind not in (3,) and ar>28 and not (kind==4 and ar<150):
            an=math.atan2(ux[1],ux[0])
            for m_,sg in ((m0r,1),(m1r,-1)):
                if L0<8 and sg<0: continue
                q=m_+ux*sg*0.42; chimney(q[0],q[1],yT+rh-0.7,an+math.pi/2,1.5 if L1>5.5 else 1.0,0.62,1.9,3 if L1>5.5 else 2,col)
    else:
        n0=np.vstack([P,*holes]); seg=[];k0=0
        for q in [P,*holes]: seg+= [[k0+i,k0+(i+1)%len(q)] for i in range(len(q))]; k0+=len(q)
        mn=n0.min(0)-2; r=0.67 if ar<12000 else 1.0; sz=np.ceil((n0.max(0)+2-mn)/r).astype(int); im=np.zeros((sz[1],sz[0]),np.uint8)
        cv2.fillPoly(im,[np.round((q-mn)/r).astype(np.int32) for q in [P,*holes]],1); sk,dist=medial_axis(im>0,return_distance=True); dist=nd.gaussian_filter(dist,0.8)*r
        ys,xs=np.nonzero(sk&(dist>1.3)); pts=[];used=set()
        bay=None
        works=(kind in (3,4) and dist.max()>7.5) or (kind==1 and dist.max()>10.5 and pg.area/(pg.length/2)>15 and not holes)
        if works:                                                               # ridge-and-furrow works roof
            bay=rng.uniform(7.5,9.5); rect=cv2.minAreaRect(P.astype(np.float32)); th=math.radians(rect[2]); th+= math.pi/2 if rect[1][0]<rect[1][1] else 0; ax=np.array([math.cos(th),math.sin(th)]); nx=np.array([-ax[1],ax[0]])
            c0=n0.mean(0); uu,vv=(n0-c0)@ax,(n0-c0)@nx; pgq=Polygon(P,[q for q in holes]).buffer(-0.35)
            for v_ in np.arange(math.floor(vv.min()/(bay/2)),math.ceil(vv.max()/(bay/2))+1)*(bay/2):
                for u_ in np.arange(uu.min(),uu.max(),3.0):
                    p=c0+ax*u_+nx*v_
                    if pgq.contains(Point(p)): pts.append(p)
        else:
            for x_,y_ in zip(xs,ys):
                kk=(int(x_*r/2.8),int(y_*r/2.8))
                if kk in used: continue
                used.add(kk); pts.append(mn+np.array([x_,y_])*r)
            if dist.max()>6.6:                                                    # the lead flat in deep plans
                yy,xx=np.nonzero(np.abs(dist-6.0)<r*0.6)
                for x_,y_ in zip(xx[::6],yy[::6]): pts.append(mn+np.array([x_,y_])*r)
        inner=Polygon(P,holes).buffer(-0.45); seen=set(); q_=[]
        for p in pts:
            kk=(round(p[0]/0.8),round(p[1]/0.8))
            if kk in seen or not inner.contains(Point(p)): continue
            seen.add(kk); q_.append(p)
        pts=q_
        D=dict(vertices=np.vstack([n0]+([np.array(pts)] if pts else [])),segments=np.array(seg))
        if holes: D['holes']=np.array([list(Polygon(q).representative_point().coords[0]) for q in holes])
        try: t=tri.triangulate(D,'p')
        except Exception: continue
        vt=t['vertices']; T=t.get('triangles',[])
        dv=nd.map_coordinates(dist,[(vt[:,1]-mn[1])/r,(vt[:,0]-mn[0])/r],order=1); dv[:len(n0)]=0
        if works:
            vv=(vt-c0)@nx; y=yT+np.where(np.arange(len(vt))<len(n0),0,np.abs(((vv/bay+0.5)%1)-0.5)*-2*0.0+ (0.5-np.abs((vv/bay)%1-0.5))*2*bay*0.32)
        else: y=yT+np.minimum(dv,6.0)*(0.78 if kind!=1 else 0.72)
        if T is not None and len(T): roofmesh(vt,T,y,kind,rc if not works else (3 if rng.random()<.35 else 0),seed,None)
        if not works:                                                           # stacks on party walls along the ridge
            step=9.5 if kind==1 else 8.0; got=[]
            gy,gx=np.gradient(nd.gaussian_filter(dist,2.0))
            for x_,y_ in sorted(zip(xs,ys),key=lambda q:-dist[q[1],q[0]]):
                if dist[y_,x_]<(3.2 if kind==1 else 2.4): break
                p=mn+np.array([x_,y_])*r
                if any((p[0]-g_[0])**2+(p[1]-g_[1])**2<step*step for g_ in got): continue
                got.append(p); win=sk[max(0,y_-7):y_+8,max(0,x_-7):x_+8]; yy,xx=np.nonzero(win)
                if len(xx)<4: continue
                q=np.stack([xx-xx.mean(),yy-yy.mean()]); ev,ec=np.linalg.eigh(q@q.T); an=math.atan2(ec[1,1],ec[0,1])
                chimney(p[0],p[1],yT+min(dist[y_,x_],6.0)*0.72-0.9,an+math.pi/2,min(3.4,dist[y_,x_]*0.75) if kind==1 else 1.5,0.8,2.6 if kind==1 else 1.9,7 if kind==1 else 3,col)
    FIN.append([P.tolist(),[q.tolist() for q in holes]]); n+=1; stats[kind]=stats.get(kind,0)+1
V=np.array(V,np.float32);A=np.array(A,np.float32);C=np.array(C,np.uint8);I=np.array(I,np.uint32);RV=np.array(RV,np.float32);RA=np.array(RA,np.uint8);RI=np.array(RI,np.uint32);CH=np.array(CH,np.float32)
json.dump(FIN,open('nls/bfinal.json','w'))
parts=dict(V=V,A=A,C=C,I=I,RV=RV,RA=RA,RI=RI,CH=CH); hd={};off=0;bl=b''
for k,a in parts.items(): b=a.tobytes(); b+=b'\0'*((4-len(b)%4)%4); hd[k]=[off,a.size,str(a.dtype),a.shape[-1] if a.ndim>1 else 1]; off+=len(b); bl+=b
h=json.dumps(hd).encode(); h+=b' '*((4-len(h)%4)%4); open('../data/buildings.bin','wb').write(np.uint32(len(h)).tobytes()+h+bl)
print('buildings',n,'by kind',stats,'wall tris',len(I)//3,'roof tris',len(RI)//3,'chimneys',len(CH),'MB',round(len(bl)/1e6,1))
