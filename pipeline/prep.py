import numpy as np, json, math
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from PIL import Image
from geo import *

A0 = np.load('dem_full.npy').astype(np.float64)
H, W = A0.shape
LAT0 = 55.915
MPP = 156543.03392 * math.cos(math.radians(LAT0)) / 2**14
rng = np.random.default_rng(7)

# gentle denoise of DEM (terrarium has some blockiness)
A = nd.gaussian_filter(A0, 1.0)
# Castle Rock is under-represented in the DEM: add the volcanic plug (~130m AOD summit)
cx, cy = px(55.94855, -3.2004)
yy, xx = np.mgrid[0:H, 0:W]
d = np.hypot((xx - cx) * 1.0, (yy - cy) * 1.35) * MPP
A += 42 * np.exp(-(d / 95) ** 4) * (1 + 0.12 * np.sin(xx * 0.31) * np.cos(yy * 0.27))
# steep north/west/south faces, gentle tail to the east (crag and tail)
tail = np.clip(((xx - cx) * MPP) / 700, 0, 1) * (np.abs((yy - cy) * MPP) < 70)
A += 25 * tail * np.exp(-(((yy - cy) * MPP) / 60) ** 2) * (xx > cx) * (1 - np.clip(((xx - cx) * MPP - 100) / 900, 0, 1))

def to_world(lat, lon):
    x, y = px(lat, lon)
    return np.array([(x - W / 2) * MPP, (y - H / 2) * MPP])

def from_world(p):
    return p[..., 0] / MPP + W / 2, p[..., 1] / MPP + H / 2

def hz(P, G=None):
    G = A if G is None else G
    x, y = from_world(np.asarray(P))
    return nd.map_coordinates(G, [np.atleast_1d(y), np.atleast_1d(x)], order=1, mode='nearest')

def resample(P, step):
    P = np.asarray(P, float)
    seg = np.linalg.norm(np.diff(P, axis=0), axis=1)
    s = np.concatenate([[0], np.cumsum(seg)])
    t = np.arange(0, s[-1], step)
    return np.stack([np.interp(t, s, P[:, i]) for i in range(P.shape[1])], 1), t

def smooth(P, sig):
    return np.stack([nd.gaussian_filter1d(P[:, i], sig, mode='nearest') for i in range(P.shape[1])], 1)

def catmull(ctrl, n=40):
    P = np.asarray(ctrl, float)
    P = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(P) - 2):
        p0, p1, p2, p3 = P[i - 1], P[i], P[i + 1], P[i + 2]
        for t in np.linspace(0, 1, n, endpoint=False):
            t2, t3 = t * t, t * t * t
            out.append(0.5 * ((2 * p1) + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (-p0 + 3 * p1 - 3 * p2 + p3) * t3))
    out.append(P[-2])
    return np.array(out)

# ---------------- river (traced from OS 25-inch map blue) ----------------
def mos2w(P):
    P = np.asarray(P, float)
    return np.stack([(P[:, 0] / 4 + 192 - W / 2) * MPP, (P[:, 1] / 4 + 128 - H / 2) * MPP], 1)
import sys; sys.path.insert(0, 'nls')
from trace import LINE, MW as MWm
rm = np.load('nls/river_mos.npy')[200:]
R = mos2w(rm)
R, rs = resample(R, 2.0); R = smooth(R, 4); R, rs = resample(R, 4.0); R = smooth(R, 1.5); R, rs = resample(R, 4.0)
rz = hz(R)
# water level: monotonic downstream
wl = np.minimum.accumulate(nd.gaussian_filter1d(rz, 6))
wl = nd.gaussian_filter1d(wl, 3) - 0.6
# the smoothed DEM sits high in the narrow valley at Balerno: drop the water a little there so the
# railway can run in cutting under Lanark Road beside the river, as the OS map shows
kb_ = int(np.argmin(np.linalg.norm(R - mos2w([(1520, 5530)])[0], axis=1)))
dip = 3.5 * np.exp(-((np.arange(len(R)) - kb_) * 4.0 / 450) ** 2)
wl = np.minimum.accumulate(wl - dip)
rwidth = np.interp(rs, [0, 1500, 4000, rs[-1]], [6, 9, 12, 15])
rtree = cKDTree(R)

# ---------------- railway (traced) ----------------
def nearest_idx(P, p):
    return int(np.argmin(np.linalg.norm(P - p, axis=1)))
T = catmull(mos2w(LINE), 30)
T, ts = resample(T, 2.0)
T = smooth(T, 7)
T, ts = resample(T, 2.0)
rtan = np.gradient(R, axis=0); rtan /= np.linalg.norm(rtan, axis=1)[:, None]
def side_info(T):
    dR, ri = rtree.query(T)
    rt = rtan[ri]; v = T - R[ri]
    sd = rt[:, 0] * v[:, 1] - rt[:, 1] * v[:, 0]
    return dR, ri, sd, np.stack([-rt[:, 1], rt[:, 0]], 1)
S_J0 = float(ts[nearest_idx(T, mos2w([(5235, 2840)])[0])])
for it in range(25):
    dR, ri, sd, rn = side_info(T)
    sg = np.sign(nd.gaussian_filter1d(sd, 30)); sg[sg == 0] = 1
    flips = np.where(np.diff(sg) != 0)[0]
    nf = np.zeros(len(T), bool)
    for f in flips: nf[max(0, f - 14):f + 14] = True
    need = rwidth[ri] / 2 + 7
    m = (dR < need) & ~nf & (ts < S_J0 - 60) & (ts > 40)
    if not m.any(): break
    push = np.zeros(len(T)); push[m] = np.minimum(need[m] - dR[m], 1.5)
    push = nd.gaussian_filter1d(push, 6) * 2.2
    T = T + rn * (sg * push)[:, None]
    T = smooth(T, 2)
print('push iters', it)
T, ts = resample(T, 2.0)
L = ts[-1]
def s_of(lat, lon):
    return float(ts[nearest_idx(T, to_world(lat, lon))])

M = lambda x, y: mos2w([(x, y)])[0]
def sm(x, y): return float(ts[nearest_idx(T, M(x, y))])
S_JUNC = sm(5235, 2840)
# tangent / normal
tan = np.gradient(T, axis=0); tan /= np.linalg.norm(tan, axis=1)[:, None]
nor = np.stack([-tan[:, 1], tan[:, 0]], 1)  # left-hand normal (x,z): rotate


# ======================= vertical profile =======================
_, ri = rtree.query(T)
A_orig = A.copy()
tz_ground = hz(T)
branch = wl[ri] + 4.0
branch = np.maximum(branch, nd.minimum_filter1d(tz_ground, 40) - 2.5)
gs = nd.gaussian_filter1d(tz_ground, 40)
def gat(s): return float(gs[min(int(s / 2), len(gs) - 1)])
sV = sm(5520, 2650); sS = sm(5730, 2435); sM = sm(6483, 1717)
sD = sm(6768, 1326); sP = L
bj = float(nd.gaussian_filter1d(branch, 30)[int(S_JUNC / 2)])
mk = [(S_JUNC, bj + 2), (sV, bj + 3), (sS + 60, bj + 2.5), (sM, gat(sM) - 3), (sD, gat(sD) - 2), (sP - 300, gat(sP - 300) - 1), (L, gat(sP - 300) - 1)]
main = np.interp(ts, [k for k, _ in mk], [v for _, v in mk])
w = np.clip((ts - (S_JUNC - 400)) / 400, 0, 1)
prof = nd.gaussian_filter1d(branch, 30) * (1 - w) + main * w
prof = nd.gaussian_filter1d(prof, 40)
for it in range(4):
    for i in range(1, len(prof)):
        prof[i] = np.clip(prof[i], prof[i - 1] - 2 / 55, prof[i - 1] + 2 / 55)
    for i in range(len(prof) - 2, -1, -1):
        prof[i] = np.clip(prof[i], prof[i + 1] - 2 / 55, prof[i + 1] + 2 / 55)
    prof = nd.gaussian_filter1d(prof, 15)

# Balerno: the OS map shows the line in cutting through the station, passing under Lanark Road at the
# platform's east end, with the ground falling away north-west towards Ravelrig. Follow the ground there.
sBal = sm(1455, 5492); sLB = sm(1467, 5507)
gsm = nd.gaussian_filter1d(tz_ground, 50)
stn = float(np.interp(sLB, ts, tz_ground)) - 5.0          # rail ~5 m below the road (road raised over the bridge)
west = np.minimum(gsm - 1.0, stn)
newp = np.where(ts < sBal - 120, west, stn)
wE = np.clip((ts - (sBal + 150)) / 1400, 0, 1)            # ease back into the valley profile by Currie
prof = np.where(ts < sBal + 150, newp, stn * (1 - wE) + prof * wE)
wW = np.clip((ts - (sBal - 260)) / 140, 0, 1)
prof = np.where(ts < sBal + 150, west * (1 - wW) + stn * wW, prof)
for it in range(3):
    for i in range(1, len(prof)):
        prof[i] = np.clip(prof[i], prof[i - 1] - 2 / 50, prof[i - 1] + 2 / 50)
    for i in range(len(prof) - 2, -1, -1):
        prof[i] = np.clip(prof[i], prof[i + 1] - 2 / 50, prof[i + 1] + 2 / 50)
    prof = nd.gaussian_filter1d(prof, 8)
stations = [
    dict(name='Balerno', s=sLB - 14 - 50, len=100, side=1, kind='branch'),
    dict(name='Currie', s=sm(2632, 5011), len=100, side=-1, kind='branch'),
    dict(name='Juniper Green', s=sm(3905, 4330), len=100, side=1, kind='branch'),
    dict(name='Colinton', s=sm(4983, 3935), len=100, side=-1, kind='branch'),
    dict(name='Slateford', s=sS, len=150, side=0, kind='main'),
    dict(name='Merchiston', s=sM, len=150, side=0, kind='main'),
    dict(name='Dalry Road', s=sD, len=150, side=0, kind='main'),
    dict(name='Princes Street', s=L - 170, len=300, side=0, kind='terminus'),
]
# level the line through platforms
for st in stations:
    a, b = int((st['s'] - st['len'] / 2 - 40) / 2), int((st['s'] + st['len'] / 2 + 40) / 2)
    a, b = max(a, 0), min(b, len(prof) - 1)
    prof[a:b] = np.linspace(prof[a], prof[b], b - a)
prof = nd.gaussian_filter1d(prof, 4)

# Colinton tunnel (~140 m) just beyond Colinton station
sC = [st['s'] for st in stations if st['name'] == 'Colinton'][0]
t0, t1 = sm(5050, 3862), sm(5068, 3800)
TUN = [(t0 + t1) / 2 - max(70, (t1 - t0) / 2), (t0 + t1) / 2 + max(70, (t1 - t0) / 2)]
# make sure there is real cover over the bore: raise the spur where the DEM is too smooth
iT = (ts >= TUN[0] - 20) & (ts <= TUN[1] + 20)
need = prof[iT] + 13 - hz(T[iT])
yy, xx = np.mgrid[0:H, 0:W]
bump = np.zeros_like(A)
for p, nz in zip(T[iT][::3], need[::3]):
    if nz <= 0: continue
    x, y = from_world(p)
    x0, x1, y0, y1 = int(x - 30), int(x + 30), int(y - 30), int(y + 30)
    dd = np.hypot(xx[y0:y1, x0:x1] - x, yy[y0:y1, x0:x1] - y) * MPP
    bump[y0:y1, x0:x1] = np.maximum(bump[y0:y1, x0:x1], nz * np.exp(-(dd / 70) ** 2))
A += bump
print('tunnel', TUN, 'need max', need.max())

# ======================= bridges =======================
dR, ri, sd, _ = side_info(T)
gtrack = hz(T)
cross = np.where((np.sign(sd[:-1]) != np.sign(sd[1:])) & (dR[:-1] < 30))[0]
bridges = []
for c in cross:
    if TUN[0] - 40 < ts[c] < TUN[1] + 40: continue
    cap = 80 if ts[c] > S_JUNC - 100 else 14
    a = c
    while a > 0 and (dR[a] < rwidth[ri[a]] / 2 + 4 or (prof[a] - gtrack[a] > 4 and c - a < cap)) and c - a < cap + 8: a -= 1
    b = c
    while b < len(ts) - 1 and (dR[b] < rwidth[ri[b]] / 2 + 4 or (prof[b] - gtrack[b] > 4 and b - c < cap)) and b - c < cap + 8: b += 1
    a -= 2; b += 2
    hgt = float((prof[a:b + 1] - gtrack[a:b + 1]).max())
    bridges.append(dict(s0=float(ts[a]), s1=float(ts[b]), h=round(hgt, 1)))
bridges.sort(key=lambda b: b['s0'])
mb = []
for bb in bridges:
    if mb and bb['s0'] <= mb[-1]['s1'] + 6:
        mb[-1]['s1'] = max(mb[-1]['s1'], bb['s1']); mb[-1]['h'] = max(mb[-1]['h'], bb['h'])
    else: mb.append(bb)
bridges = mb
for bb in bridges:
    bb['type'] = 'viaduct' if (bb['s1'] - bb['s0'] > 60) else ('girder' if bb['h'] < 5 else 'arch')
print('bridges', [(round(bb['s0']), round(bb['s1'] - bb['s0']), bb['h'], bb['type']) for bb in bridges])

# ======================= canal =======================
C = mos2w(np.load('nls/canal_mos.npy'))
C, cs = resample(C, 4)
C = smooth(C, 3); C, cs = resample(C, 4); C = smooth(C, 2); C, cs = resample(C, 4)
cg = hz(C, A_orig)
CL = float(np.percentile(cg, 55))
dd, ii = cKDTree(T).query(C)
near = np.linalg.norm(C - M(5145, 2930), axis=1) < 120
kx = int(np.argmin(np.where(near, dd, 1e9)))
print('canal x dist', dd[kx])
CANAL_X = None
if dd[kx] < 8:
    CANAL_X = float(ts[ii[kx]])
    # the Union Canal crosses OVER the branch on a small aqueduct: put the line in cutting beneath it
    target = CL - 8.0
    k0 = ii[kx]
    print('prof at canal crossing', prof[k0], 'target', target)
    dlt = prof[k0] - target
    if dlt > 0:
        taper = np.clip(1 - np.abs(ts - CANAL_X - 0) / (dlt * 70 + 30), 0, 1)
        taper = np.clip(taper * 1.6, 0, 1)
        prof = prof - dlt * taper
        prof = nd.gaussian_filter1d(prof, 6)
    print('prof now', prof[k0])
print('canal crosses branch at', CANAL_X, 'level', CL)
# main line west towards Kingsknowe (static double track)
MW = catmull([T[int(S_JUNC / 2)]] + list(mos2w(MWm)[1:]), 20)
MW, mws = resample(MW, 2); MW = smooth(MW, 6); MW, mws = resample(MW, 2)
iJ = int(S_JUNC / 2)
mwz = nd.gaussian_filter1d(hz(MW, A_orig), 60)
mwz = mwz - mwz[0] + prof[iJ]
mwz = nd.gaussian_filter1d(np.maximum(mwz, nd.gaussian_filter1d(hz(MW, A_orig), 60) - 4), 30)
mwz[:60] = np.linspace(prof[iJ], mwz[60], 60)
# keep canal and railway apart: nudge canal points closer than 25m to the track away from it
ttree = cKDTree(T)
kx0 = kx
for it in range(30):
    dd, ii = ttree.query(C)
    m = (dd < 13) & (np.abs(np.arange(len(C)) - kx0) > 12)
    if not m.any(): break
    v = C[m] - T[ii[m]]; v /= np.linalg.norm(v, axis=1)[:, None] + 1e-6
    C[m] += v * 2
    C = smooth(C, 2)
dRc, _ = rtree.query(C)
aq = dRc < 45
if CANAL_X is not None: aq |= np.abs(np.arange(len(C)) - kx) < 6
print('canal level', CL, 'aqueduct pts', aq.sum())

# ======================= carve =======================
ys, xs = np.mgrid[0:H, 0:W]
G = np.stack([(xs.ravel() - W / 2) * MPP, (ys.ravel() - H / 2) * MPP], 1)
Af = A.ravel()
inT = lambda s: (s > TUN[0] + 6) & (s < TUN[1] - 6)
def in_bridge(s):
    m = np.zeros_like(s, bool)
    for b in bridges: m |= (s > b['s0'] + 4) & (s < b['s1'] - 4)
    return m
d, i = ttree.query(G, distance_upper_bound=70)
m = np.isfinite(d)
d, i = d[m], i[m]
s = ts[i]
hw = np.where(s > S_JUNC - 80, 8.5, 4.8)
for st in stations:
    near = np.abs(s - st['s']) < st['len'] / 2 + 15
    hw = np.where(near, np.maximum(hw, 13 if st['kind'] != 'terminus' else 46), hw)
hw = np.where(s < 260, np.maximum(hw, 22), hw)  # Balerno yard
base = prof[i] - 0.9
ex = np.maximum(d - hw, 0)
lo = base - ex * 0.62; hi = base + ex * 0.62
cur = Af[m]
newv = np.clip(cur, lo, hi)
# no fill under bridges, no cut in tunnel
newv = np.where(in_bridge(s) & (newv > cur), cur, newv)
newv = np.where(inT(s), cur, newv)
Af[m] = newv
# river
rd, rii = rtree.query(G, distance_upper_bound=40)
m = np.isfinite(rd); rd, rii = rd[m], rii[m]
ww = rwidth[rii] / 2
cur = Af[m]
lvl = wl[rii]
bank = (rd > ww - 0.5) & (rd < ww + 7)
cur = np.where(bank, np.clip(cur, lvl + 0.35, lvl + 0.35 + (rd - ww) * 0.9), cur)
inch = rd < ww + 1.5
cur = np.where(inch, np.minimum(cur, lvl - 1.4 + np.clip(rd / ww, 0, 1) ** 2 * 1.1), cur)
Af[m] = cur
# canal
ctree = cKDTree(C)
cd, cii = ctree.query(G, distance_upper_bound=40)
m = np.isfinite(cd); cd, cii = cd[m], cii[m]
cur = Af[m]
aqm = aq[cii]
ex = np.maximum(cd - 10, 0)
v = np.clip(cur, CL + 0.7 - ex * 0.6, CL + 0.7 + ex * 0.6)
v = np.where(cd < 6.5, np.minimum(v, CL - 1.4), v)
v = np.where(aqm & (v > cur), cur, v)
Af[m] = v
A = Af.reshape(H, W)
# re-carve track formation on top (canal may have touched it) except bridges
d, i = ttree.query(G, distance_upper_bound=12)
m = np.isfinite(d); s = ts[i[m]]
ok = ~in_bridge(s) & ~inT(s)
v = Af[m]
v = np.where(ok, np.minimum(v, prof[i[m]] - 0.9 + np.maximum(d[m] - 4.5, 0) * 0.62), v)
Af[m] = v
A = Af.reshape(H, W)

mtree = cKDTree(MW)
d, i = mtree.query(G, distance_upper_bound=60)
m = np.isfinite(d); d, i = d[m], i[m]
base = mwz[i] - 0.9; ex = np.maximum(d - 8.5, 0)
Af[m] = np.clip(Af[m], base - ex * 0.62, base + ex * 0.62)
A = Af.reshape(H, W)
# ---- Balerno goods yard: trailing spur running SW from the station
YD = [(1530, 5513), (1497, 5509), (1468, 5516), (1442, 5532), (1416, 5566), (1386, 5610), (1352, 5660), (1312, 5718)]
Y = catmull(mos2w(YD), 20); Y, ys_ = resample(Y, 2); Y = smooth(Y, 3); Y, ys_ = resample(Y, 2)
Y[0] = T[nearest_idx(T, Y[0])]
j0 = nearest_idx(T, Y[0])
yz = np.full(len(Y), prof[j0]); yz = yz - np.clip(ys_ - 60, 0, None) / 400  # nearly level, slight fall
dY, iY = cKDTree(Y).query(G, distance_upper_bound=60)
m = np.isfinite(dY); d, i = dY[m], iY[m]
hwY = np.where(ys_[i] > 50, 14.0, 5.0)
base = yz[i] - 0.9; ex = np.maximum(d - hwY, 0)
Af[m] = np.clip(Af[m], base - ex * 0.6, base + ex * 0.6)
A = Af.reshape(H, W)
np.save('A_final.npy', A)
np.savez('stage2.npz', Y=Y, yz=yz, MW=MW, mwz=mwz, T=T, ts=ts, prof=prof, R=R, wl=wl, rwidth=rwidth, C=C, CL=CL, aq=aq)
LANARK_X = sm(5137, 2968)
lbB = (M(1500, 5492) - M(1430, 5525)); lbB = (lbB / np.linalg.norm(lbB)).tolist()
lb_dir = (M(5213, 2900) - M(5033, 3113)); lb_dir = (lb_dir / np.linalg.norm(lb_dir)).tolist()
json.dump(dict(road_bridges=[dict(s=sLB, dir=lbB, name='Lanark Road, Balerno'), dict(s=LANARK_X, dir=lb_dir, name='Lanark Road, Redhall')], stations=stations, bridges=bridges, TUN=TUN, CANAL_X=CANAL_X, S_JUNC=S_JUNC, L=L, MPP=MPP, W=W, H=H), open('stage2.json', 'w'))
