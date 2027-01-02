"""Eaves and ridge of each house in houses.py from the LiDAR surface less bare ground: fits height = eaves + pitch x distance in from the long walls.
heights.py DIR, with the survey windows that lidar.py puts in DIR. Writes houses.json."""
import sys,json,numpy as np; from houses import houses; from lidar import load,sample; LD=load(sys.argv[1]); nd_=lambda x,y,bare=False: sample(LD,x,y,bare)
M=1.339; out=[]
for i,h in enumerate(houses()):
    r=h['r']; e0,e1=r[1]-r[0],r[3]-r[0]; best=None
    for dx in np.arange(-1.5,1.51,.5):                       # the two surveys can differ by a metre or two: slide to the best fit
        for dy in np.arange(-1.5,1.51,.5):
            U,V=np.meshgrid(np.linspace(.08,.92,24),np.linspace(.08,.92,16)); P=r[0]+np.array([dx,dy])+U[...,None]*e0+V[...,None]*e1; z=nd_(P[...,0],P[...,1])
            if np.isnan(z).mean()>.2: continue
            z=np.nan_to_num(z); s=(z>2.2).mean()-.06*np.std(z-np.median(z,1)[:,None])
            if best is None or s>best[0]: best=(s,z,U,V,dx,dy)
    L0,L1=np.hypot(*e0)*M,np.hypot(*e1)*M; rec=dict(r=r.round(2).tolist(),t=h['t'],f=h['f'],n=h['n'])
    if best:
        s,z,U,V,dx,dy=best; P0=r[0]+U[...,None]*e0+V[...,None]*e1; cov=(z>2.2).mean(); D=np.minimum(V,1-V)*L1 if L0>=L1 else np.minimum(U,1-U)*L0; half=min(L0,L1)/2
        m=(D>.5)&(D<half*.85)&(z>2); ridge=float(np.percentile(z,93)); k,e=(np.polyfit(D[m],z[m],1) if m.sum()>20 else (0,0)); res=float(np.median(abs(z[m]-e-k*D[m]))) if m.any() else 9
        k=float(k); e=float(np.clip(np.median(z[m]-np.clip(k,.45,1.1)*D[m]),2.1,8)) if m.any() else 0
        rec.update(cov=round(float(cov),2),eave=round(e,2),ridge=round(ridge,2),res=round(res,2),k=round(k,2),sh=[float(dx),float(dy)])
        o=(r[0]-r[3])/np.hypot(*(r[0]-r[3])); fr=r[0]+np.linspace(.1,.9,9)[:,None]*e0+o*(2.5/M); rec['gf']=round(float(np.nanmedian(nd_(fr[:,0],fr[:,1],True))-np.nanmean(nd_(P0[...,0],P0[...,1],True))),2)   # ground at the front door against ground under the house
        rec['ok']=bool('x' not in h['f'] and cov>.86 and res<.75 and ridge<11 and ridge>e+.6 and .15<k<1.6)
    out.append(rec); c=r.mean(0); print(i,f'{c[0]:.0f},{c[1]:.0f}',h['t'],f'{L0:.0f}x{L1:.0f}',*(rec.get(q) for q in('ok','cov','eave','ridge','res','k')),h['n'][:30],sep='\t')
json.dump(out,open('houses.json','w'))
