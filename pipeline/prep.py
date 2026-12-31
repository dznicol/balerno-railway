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
import trace as TR
# ---- correct the elevation model to the map's surveyed heights
from scipy.interpolate import RBFInterpolator
SP = mos2w([p for p, _ in TR.SPOTS]); SR = hz(SP) - np.array([f for _, f in TR.SPOTS]) * 0.3048
yy, xx = np.mgrid[0:H, 0:W]
sub = 8
gx_, gy_ = np.meshgrid(np.arange(0, W, sub), np.arange(0, H, sub))
gp = np.stack([(gx_.ravel() - W / 2) * MPP, (gy_.ravel() - H / 2) * MPP], 1)
dn = cKDTree(SP).query(gp)[0]
rb = RBFInterpolator(SP, SR - np.median(SR), kernel='linear', smoothing=40, neighbors=20)(gp)
rb = np.clip(rb, -6, 9) * np.exp(-(dn / 700) ** 2) + np.median(SR)
corr = nd.zoom(rb.reshape(gx_.shape), sub, order=1)[:H, :W]
A -= corr
print('spot-height error after correction: sd', round(float((hz(SP) - np.array([f for _, f in TR.SPOTS]) * 0.3048).std()), 2), 'm')
from trace import MW as MWm
FT = 0.3048
rm = np.load('nls/river_mos.npy')[200:].astype(float)
R = mos2w(rm)
# width of the blue between the banks, from the map itself
blue = np.load('nls/blue2.npy'); bdt = nd.distance_transform_edt(blue)
rw0 = 2 * bdt[(rm[:, 1] // 2).astype(int), (rm[:, 0] // 2).astype(int)] * 2 * MPP / 4
R0 = R.copy()
R, rs = resample(R, 2.0); R = smooth(R, 4); R, rs = resample(R, 4.0); R = smooth(R, 1.5); R, rs = resample(R, 4.0)
rwidth = nd.gaussian_filter1d(np.clip(nd.median_filter(rw0, 41)[cKDTree(R0).query(R)[1]], 6, 24), 4)
rz = hz(R)
wl = np.minimum.accumulate(nd.gaussian_filter1d(rz, 6))
wl = nd.gaussian_filter1d(wl, 3) - 0.6
rtree = cKDTree(R)

# ---------------- railway (snapped to the printed rails, see nls/snap.py) ----------------
def nearest_idx(P, p):
    return int(np.argmin(np.linalg.norm(P - p, axis=1)))
T = mos2w(np.load('nls/line_snap.npy'))
T, ts = resample(T, 2.0); T = smooth(T, 6); T, ts = resample(T, 2.0)
rtan = np.gradient(R, axis=0); rtan /= np.linalg.norm(rtan, axis=1)[:, None]
def side_info(T):
    dR, ri = rtree.query(T)
    rt = rtan[ri]; v = T - R[ri]
    sd = rt[:, 0] * v[:, 1] - rt[:, 1] * v[:, 0]
    return dR, ri, sd, np.stack([-rt[:, 1], rt[:, 0]], 1)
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
A_orig = A.copy()
key = [(sm(*p), f * FT) for p, f in TR.LEVELS]
key = [(0.0, key[0][1] - key[0][0] / 71)] + key          # 1 in 71 down to Ravelrig (documented gradient)
prof = np.interp(ts, [k for k, _ in key], [v for _, v in key])
prof = nd.gaussian_filter1d(prof, 45, mode='nearest')
print('steepest 1 in', round(1 / np.abs(np.gradient(prof, 2)).max()), 'levels', [(round(k), round(v, 1)) for k, v in key])
sS = sm(5700, 2436); sM = sm(6456, 1728); sD = sm(6790, 1281); sLB = sm(1463, 5511)
# the river must run under the line: hold the water below rail level near it, then step it down at the weirs
dRT, ri = rtree.query(T)
cap = np.full(len(R), 1e9)
for d_, i_, p_ in zip(dRT, ri, prof):
    if d_ < 60: cap[i_] = min(cap[i_], p_ - (4.0 if d_ < 14 else 2.6))
wl = np.minimum.accumulate(np.minimum(wl, cap))
wl = nd.gaussian_filter1d(wl, 25)
wl = np.minimum(wl, cap + 0.5)
# deepen the valley floor to the river: the elevation model fills the gorge in
fillin = np.maximum(nd.gaussian_filter1d(rz, 6) - 0.6 - wl, 0)
gq = np.stack([(xx.ravel() - W / 2) * MPP, (yy.ravel() - H / 2) * MPP], 1)
d_, i_ = rtree.query(gq, distance_upper_bound=170); m_ = np.isfinite(d_)
dv = np.zeros(gq.shape[0]); dv[m_] = nd.gaussian_filter1d(fillin, 12)[i_[m_]] * np.exp(-(d_[m_] / 62) ** 2)
A -= nd.gaussian_filter(dv.reshape(H, W), 2)
print('valley fill removed, max m', round(float(fillin.max()), 1))
A_orig = A.copy()
wi = sorted(int(rtree.query(M(*w))[1]) for w in TR.WEIRS)
for k in wi:                                              # ponded water above each weir, a drop of 1.3 m at it
    n = min(60, k); wl[k - n:k] += 1.3 * np.linspace(0, 1, n) ** 0.7
weirs = [dict(x=float(R[k][0]), z=float(R[k][1]), w=float(rwidth[k]), top=float(wl[k - 1]), low=float(wl[k + 1]), dir=rtan[k].tolist()) for k in wi]
stations = [
    dict(name='Balerno', s=sLB - 12 - 50, len=100, side=1, kind='branch'),
    dict(name='Currie', s=sm(2662, 5011), len=100, side=-1, kind='branch'),
    dict(name='Juniper Green', s=sm(3885, 4354), len=100, side=-1, kind='branch'),
    dict(name='Colinton', s=sm(5012, 3942), len=100, side=-1, kind='branch'),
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
t1 = sm(5092, 3801)                                      # north portal on the map; 150 yards long
TUN = [t1 - 137.2, t1]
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
CL = 242.5 * FT                                          # canal water level: towpath benchmarks 241.7-243.7 ft
dd, ii = cKDTree(T).query(C)
near = np.linalg.norm(C - M(5145, 2930), axis=1) < 120
kx = int(np.argmin(np.where(near, dd, 1e9)))
print('canal x dist', dd[kx])
CANAL_X = None
if dd[kx] < 8:
    CANAL_X = float(ts[ii[kx]])
    # the Union Canal crosses OVER the branch on a small aqueduct: put the line in cutting beneath it
    target = CL - 7.0
    k0 = ii[kx]
    print('prof at canal crossing', prof[k0], 'target', target)
    dlt = 0 * (prof[k0] - target)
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
if CANAL_X is not None: aq |= np.abs(np.arange(len(C)) - kx) < 3.1
print('canal level', CL, 'aqueduct pts', aq.sum())

# ======================= carve (at twice the terrain resolution, 2.7 m cells) =======================
Y = catmull(mos2w(TR.YARD), 20); Y, ys_ = resample(Y, 2); Y = smooth(Y, 3); Y, ys_ = resample(Y, 2)
Y[0] = T[nearest_idx(T, Y[0])]; j0 = nearest_idx(T, Y[0])
yz = np.full(len(Y), prof[j0]) + np.clip(ys_ - 40, 0, 200) / 300        # goods yard, very slightly uphill
OT = []
for P_ in TR.OTHER:
    o = resample(smooth(catmull(mos2w(P_), 20), 8), 4)[0]; oz = nd.gaussian_filter1d(hz(o), 25)
    OT.append((o, oz))
S2 = 2; H2, W2, M2 = H * S2, W * S2, MPP / S2
Af = nd.zoom(A, S2, order=1, grid_mode=False, mode='nearest')
gyy, gxx = np.mgrid[0:H2, 0:W2]
Af = nd.map_coordinates(A, [gyy / S2, gxx / S2], order=1, mode='nearest').astype(np.float64).ravel()
rngn = np.random.default_rng(3)
G = np.stack([(gxx.ravel() - W2 / 2) * M2, (gyy.ravel() - H2 / 2) * M2], 1)
natural = Af.copy()
def bandq(P, r):
    t = cKDTree(P); lo_, hi_ = P.min(0) - r, P.max(0) + r
    c = np.where((G[:, 0] > lo_[0]) & (G[:, 0] < hi_[0]) & (G[:, 1] > lo_[1]) & (G[:, 1] < hi_[1]))[0]
    d, i = t.query(G[c], distance_upper_bound=r, workers=-1); m = np.isfinite(d)
    return c[m], d[m], i[m]
inT = lambda s: (s > TUN[0] + 4) & (s < TUN[1] - 4)
def in_bridge(s):
    m = np.zeros_like(s, bool)
    for b in bridges: m |= (s > b['s0'] + 3) & (s < b['s1'] - 3)
    return m
SL = 0.66                                                              # cutting and bank slope, about 1 in 1.5
def grade(c, d, z, hw, keep=None, nofill=None):
    ex = np.maximum(d - hw, 0); cur = Af[c]; v = np.clip(cur, z - ex * SL, z + ex * SL)
    if nofill is not None: v = np.where(nofill & (v > cur), cur, v)
    if keep is not None: v = np.where(keep, cur, v)
    Af[c] = v
for o, oz in OT:
    c, d, i = bandq(o, 50); grade(c, d, oz[i] - 0.9, 6.0)
c, d, i = bandq(MW, 60); grade(c, d, mwz[i] - 0.9, 8.5)
from skimage.draw import polygon2mask
land = np.zeros((H2, W2), bool)
for poly in TR.RAILLAND:
    q = mos2w(poly); land |= polygon2mask((H2, W2), np.stack([q[:, 1] / M2 + H2 / 2, q[:, 0] / M2 + W2 / 2], 1))
c = np.where(land.ravel())[0]; near = cKDTree(T).query(G[c], workers=-1)[1]; Af[c] = prof[near] - 0.12
dl = nd.distance_transform_edt(~land, return_indices=True); e_ = (dl[0].ravel() * M2); c = np.where((e_ > 0) & (e_ < 30))[0]
zz = (prof[cKDTree(T).query(G[c], workers=-1)[1]] - 0.12); Af[c] = np.clip(Af[c], zz - e_[c] * SL, zz + e_[c] * SL)
c, d, i = bandq(T, 70); s = ts[i]
hw = np.where(s > S_JUNC - 80, 6.2, 3.4)
sdv = (G[c] - T[i]); lat = sdv[:, 0] * -tan[i][:, 1] + sdv[:, 1] * tan[i][:, 0]     # + = right of travel
for st in stations:
    k = np.abs(s - st['s']) < st['len'] / 2 + 12
    if st['kind'] == 'branch': wside = np.where(lat * st['side'] > 0, 11.5, 3.4 if st['name'] != 'Currie' else 9.5)
    elif st['kind'] == 'main': wside = 11.0
    else: wside = 40.0
    hw = np.where(k, np.maximum(hw, wside), hw)
grade(c, d, prof[i] - 0.40, hw, keep=inT(s), nofill=in_bridge(s))
c, d, i = bandq(Y, 60); grade(c, d, yz[i] - 0.22, np.where(ys_[i] > 45, 15.0, 3.5))
# river channel
c, rd, rii = bandq(R, 34); ww = rwidth[rii] / 2; lvl = wl[rii]; cur = Af[c]
bank = (rd >= ww + 0.3) & (rd < ww + 9)
cur = np.where(bank, np.clip(cur, lvl - 0.55 + (rd - ww) * 0.42, lvl - 0.45 + (rd - ww) * 0.62), cur)
cur = np.where(rd < ww + 0.3, np.minimum(cur, lvl - 0.55 - 0.9 * (1 - np.clip(rd / ww, 0, 1) ** 2)), cur)
Af[c] = cur
# soften the banks so the 2.7 m grid does not show as steps
b_ = nd.gaussian_filter(Af.reshape(H2, W2), 1.5).ravel(); c, rd, rii = bandq(R, 40); ww = rwidth[rii] / 2; tt = cKDTree(T).query(G[c], workers=-1)[0]
k = np.clip((rd - ww + 1) / 2, 0, 1) * np.clip((ww + 24 - rd) / 8, 0, 1) * np.clip((tt - 8) / 5, 0, 1); Af[c] = Af[c] * (1 - k) + b_[c] * k
# canal: embanked or cut at one level; on the aqueducts the ground is left alone
c, cd, cii = bandq(C, 40); cur = Af[c]; aqm = aq[cii]; ex = np.maximum(cd - 9.5, 0)
v = np.clip(cur, CL + 0.6 - ex * 0.6, CL + 0.6 + ex * 0.6); v = np.where(cd < 6.3, np.minimum(v, CL - 1.3), v)
Af[c] = np.where(aqm & (v > cur), cur, v)
# roads climb to their bridges over the line
u_ = lambda p, q: (M(*q) - M(*p)) / np.linalg.norm(M(*q) - M(*p))
for s_, dv, wd in [(sLB, u_((1430, 5525), (1500, 5498)), 9), (sm(5139, 2962), u_((5060, 3040), (5213, 2905)), 10), (sm(4964, 3979), u_((4950, 3968), (4990, 3985)), 7)]:
    k = int(s_ / 2); o_ = T[k]; deck = prof[k] + 6.7; rel = G - o_; al = rel @ dv; la = np.abs(rel @ np.array([-dv[1], dv[0]])); c = np.where((np.abs(al) < 75) & (la < 16))[0]
    f = np.clip((np.abs(al[c]) - 11) / 58, 0, 1); tgt = deck * (1 - f) + Af[c] * f; ex = np.maximum(la[c] - wd / 2 - 0.6, 0); dt_ = cKDTree(T).query(G[c])[0]
    ok = (np.abs(al[c]) > 9.5) & (dt_ > 6.5); Af[c] = np.where(ok, np.maximum(Af[c], np.minimum(tgt - ex * 1.1, tgt)), Af[c])
c, d, i = bandq(T, 14); s = ts[i]; ok = ~in_bridge(s) & ~inT(s)       # keep the formation clear under the aqueduct
Af[c] = np.where(ok, np.minimum(Af[c], prof[i] - 0.40 + np.maximum(d - 3.4, 0) * SL), Af[c])
A2 = Af.reshape(H2, W2)
# gentle natural roughness away from engineered ground
ch = np.abs(Af - natural).reshape(H2, W2) > 0.05
nz_ = nd.gaussian_filter(rngn.standard_normal((H2, W2)), 3) * 3 * 0.10 + nd.gaussian_filter(rngn.standard_normal((H2, W2)), 9) * 9 * 0.22
A2 = A2 + np.where(nd.binary_dilation(ch, iterations=2), 0, nz_)
A = A2[::S2, ::S2]
np.save('A_final.npy', A); np.save('A2.npy', A2.astype(np.float32))
np.savez('stage2.npz', Y=Y, yz=yz, MW=MW, mwz=mwz, T=T, ts=ts, prof=prof, R=R, wl=wl, rwidth=rwidth, C=C, CL=CL, aq=aq)
LANARK_X = sm(5139, 2962)
u = lambda p, q: ((M(*q) - M(*p)) / np.linalg.norm(M(*q) - M(*p))).tolist()
rb = [dict(s=sLB, dir=u((1430, 5525), (1500, 5498)), w=9, name='Lanark Road, Balerno'), dict(s=LANARK_X, dir=u((5060, 3040), (5213, 2905)), w=10, name='Lanark Road, Redhall'),
      dict(s=sm(4964, 3979), dir=u((4950, 3968), (4990, 3985)), w=7, name='Bridge Road, Colinton'),
      dict(s=sm(6387, 1818), dir=u((6370, 1800), (6400, 1832)), w=8, name='Shandon Place'), dict(s=sm(6515, 1645), dir=u((6500, 1640), (6545, 1690)), w=12, name='Harrison Road'),
      dict(s=sm(6795, 1276), dir=u((6740, 1290), (6850, 1285)), w=12, name='Dundee Street'), dict(s=sm(7225, 880), dir=u((7205, 850), (7235, 925)), w=11, name='Grove Street'),
      dict(s=sm(7299, 797), dir=u((7265, 780), (7340, 805)), w=22, name='Morrison Street')]
sid = [[[round(float(a_), 1), round(float(b_), 1)] for a_, b_ in resample(smooth(catmull(mos2w(p), 12), 5), 6)[0]] for p in TR.SIDINGS]
others = [[[round(float(p[0]), 1), round(float(z_), 2), round(float(p[1]), 1)] for p, z_ in zip(o, oz)] for o, oz in OT]
json.dump(dict(weirs=weirs, road_bridges=rb, sidings=sid, others=others, stations=stations, bridges=bridges, TUN=TUN, CANAL_X=CANAL_X, S_JUNC=S_JUNC, L=L, MPP=MPP, W=W, H=H), open('stage2.json', 'w'))
print('done')
