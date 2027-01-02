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

# the 1980s City Bypass cutting is in the modern elevation model: fill it from the ground on either side
import cv2
_bp = json.load(open('nls/modern.json'))['bypass']; import sys as _s; _s.path.insert(0, 'nls'); import trace as _TR
_m = np.zeros((H, W), np.uint8); _k = np.zeros((H, W), np.uint8); _q = lambda P: [np.round(np.array(P) / 4 + [192, 128]).astype(np.int32)]
for _p in _bp: cv2.polylines(_m, _q(_p), False, 1, int(95 / MPP))
cv2.polylines(_k, _q(_TR.LINE), False, 1, int(130 / MPP)); _hole = (_m > 0) & (_k == 0)
_B = A.copy(); _idx = nd.distance_transform_edt(_hole, return_distances=False, return_indices=True); _B[_hole] = A[tuple(_idx)][_hole]
for _ in range(900): _g = (np.roll(_B, 1, 0) + np.roll(_B, -1, 0) + np.roll(_B, 1, 1) + np.roll(_B, -1, 1)) / 4; _B[_hole] = _g[_hole]
print('bypass filled: cells', int(_hole.sum()), 'deepest change', round(float((_B - A).max()), 1), 'm'); A = _B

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
# Redhall to Slateford: the old bank (now a path) and the main line both survive, so their levels come from the LiDAR survey, in metres
SURV = [(sm(*p), v) for p, v in TR.SURVEYED]; key = sorted([k for k in key if not SURV[0][0] - 60 < k[0] < SURV[-1][0] + 60] + SURV)
prof = np.interp(ts, [k for k, _ in key], [v for _, v in key])
fine = np.clip((ts - SURV[0][0]) / 200, 0, 1) * np.clip((SURV[-1][0] - ts) / 200, 0, 1)
prof = nd.gaussian_filter1d(prof, 45, mode='nearest') * (1 - fine) + nd.gaussian_filter1d(prof, 9, mode='nearest') * fine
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
# the water has to pass under the old road bridges, whose road heights are printed on the map (453 ft at Currie, 199 ft at Slateford)
_rs = np.concatenate([[0], np.cumsum(np.hypot(*np.diff(R, axis=0).T))])
for p_, ft_, dr_ in [((1279, 5761), 525.1, 2.2), ((2738, 4947), 453.4, 4.2), ((5545, 2683), 199, 4.0)]:
    k_ = int(np.hypot(*(R - mos2w([p_])[0]).T).argmin()); up = np.maximum(_rs[k_] - _rs, 0); wl = np.minimum(wl, ft_ * 0.3048 - dr_ + np.maximum(up - 25, 0) * 0.018)
wl = np.minimum.accumulate(wl); print('river at Currie Bridge', round(float(wl[int(np.hypot(*(R - mos2w([(2738, 4947)])[0]).T).argmin())]), 1), 'm')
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
_kg = ts[cKDTree(T).query(mos2w([(2740.5, 4966.0)])[0])[1]]; bridges.append(dict(s0=float(_kg - 8), s1=float(_kg + 8), h=3.5, road='Kirkgate')); bridges.sort(key=lambda b: b['s0'])
# iron bridges on the skew that carry the branch over Lanark Road and the Union Canal at Redhall; `n` is square to the road or water below
for q_ in TR.UNDER:
    a_, b_ = mos2w(q_['along']); v_ = (b_ - a_) / np.hypot(*(b_ - a_)); n_ = np.array([-v_[1], v_[0]]); c_ = M(*q_['at']); u_ = (T - c_) @ n_; k_ = np.where((np.abs(u_) < q_['half']) & (np.hypot(*(T - c_).T) < 60))[0]
    bridges.append(dict(s0=float(ts[k_[0]]), s1=float(ts[k_[-1]]), h=5.0, type='skew', name=q_['name'], c=[round(float(v), 2) for v in c_], n=[round(float(v), 5) for v in n_], half=q_['half']))
bridges.sort(key=lambda b: b['s0'])
def opening(P, pad=0.0, reach=45):                                         # ground inside one of those openings, and ground near one
    o_, r_ = np.zeros(len(P), bool), np.zeros(len(P), bool)
    for b in bridges:
        if b.get('type') != 'skew': continue
        d_ = P - np.array(b['c']); near_ = np.hypot(*d_.T) < reach; r_ |= near_; o_ |= near_ & (np.abs(d_ @ np.array(b['n'])) < b['half'] + pad)
    return o_, r_
for bb in bridges:
    if bb.get('type') == 'skew': continue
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
    k0 = ii[kx]; print('rail over the canal by', round(float(prof[k0] - CL), 2), 'm'); dlt = 0
    if dlt > 0:
        taper = np.clip(1 - np.abs(ts - CANAL_X - 0) / (dlt * 70 + 30), 0, 1)
        taper = np.clip(taper * 1.6, 0, 1)
        prof = prof - dlt * taper
        prof = nd.gaussian_filter1d(prof, 6)
    print('prof now', prof[k0])
print('branch crosses the canal at', CANAL_X, 'level', CL)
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
    if st['kind'] == 'branch': wside = np.where(lat * st['side'] > 0, 11.5, 9.5 if st['name'] in ('Currie', 'Balerno') else 3.4)
    elif st['kind'] == 'main': wside = 11.0
    else: wside = 12.0
    hw = np.where(k, np.maximum(hw, wside), hw)
op_, by_ = opening(G[c]); grade(c, d, prof[i] - 0.40, hw, keep=inT(s), nofill=(in_bridge(s) & ~by_) | op_)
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
tT0 = cKDTree(T)
# canal: embanked or cut at one level; on the aqueducts the ground is left alone
c, cd, cii = bandq(C, 40); cur = Af[c]; aqm = aq[cii]; ex = np.maximum(cd - 9.5, 0)
v = np.clip(cur, CL + 0.6 - ex * 0.6, CL + 0.6 + ex * 0.6); v = np.where(cd < 6.3, np.minimum(v, CL - 1.3), v)
op_, by_ = opening(G[c]); Af[c] = np.where((aqm & (v > cur)) | (by_ & ~op_ & (tT0.query(G[c])[0] < 16)), cur, v)
# ---- roads: graded to the heights printed on them, over and under the railway
RD = json.load(open('nls/roads.json'))
FTS = dict(
 lanark=[((974.5,5617),583),((1085,5573),579),((1195,5549),562),((1286,5530),546),((1357,5550),540),((1422,5529),526),((1463,5508),520),((1496,5508),516),((1592,5503),509),((1679,5462),514),((1765,5420),512),((1820,5390),518),((1902,5346),518),((1985,5311),514),((2061,5277),509),((2139,5231),503),((2202,5182),499),((2299,5151),497),((2378,5109),498),((2455,5062),494),((2529,5012),491),((2640,4936),480),((2658,4924),475),((2735,4897),476),((2806,4887),478),((2886,4856),474),((2971,4821),466),((3041,4772),468),((3110,4718),468),((3190,4679),462),((3269,4638),458),((3349,4596),455),((3427,4555),452),((3494,4522),450),((3573,4486),448),((3656,4439),442),((3741,4387),437),((3839,4314),421),((3873,4288),418),((3941,4239),417),((4019,4185),415),((4101,4142),417),((4134,4116),426),((4204,4062),425),((4283,4006),424),((4375,3966),419),((4443,3935),416),((4496,3903),413),((4528,3880),414),((4585,3807),398),((4606,3762),384),((4622,3724),374),((4659,3692),359),((4733,3628),340),((4779,3588),331),((4850,3526),329),((4908,3444),332),((4935,3375),328),((4954,3331),318),((4979,3289),309),((5008,3197),289),((5053,3061),262),((5087,3026),252),((5140,2970),242),((5215,2908),248),((5286,2858),241),((5363,2796),230),((5405,2765),220),((5478,2731),206),((5535,2690),200),((5590,2658),201)],
 kirkgate=[((2747,4899),476),((2736,4935),457),((2739,4953),453.5),((2741,4970),452),((2742.5,4984),453),((2721,5020),476),((2741,5062),485),((2767,5093),501),((2818,5160),530),((2836,5178),539),((2865,5237),563),((2893,5300),594)],
 mainstreet=[((1289,5730),522),((1283,5747),524.5),((1279,5761),526),((1277,5775),523.5),((1274,5795),519),((1257.5,5876),526),((1299,5906.5),531),((1328,5937.5),538),((1333.3,5949.5),542),((1332.3,5987),554),((1329,6009),559),((1302,6121),577)],
 gillespie=[((4443,3936),416),((4937,3984),338),((4964,3971),335),((5013,3994),333),((5060,4003),331),((5110,4005),328),((5175,4001),322)])
def near_s(P, p): return float(np.hypot(*(P - p).T).argmin())
roads = []; lanz = None; road_cells = np.zeros(len(Af), bool); tT = cKDTree(T); tRv = cKDTree(R)
for n_ in RD:
    P = mos2w(RD[n_]['p']); P, rs_ = resample(P, 4); P = smooth(P, 1); nat = nd.map_coordinates(Af.reshape(H2, W2), [P[:, 1] / M2 + H2 / 2, P[:, 0] / M2 + W2 / 2], order=1)
    nat = np.where(tT.query(P)[0] < 22, np.nan, nat); ok_ = np.isfinite(nat); nat = np.interp(rs_, rs_[ok_], nat[ok_]); zr = nd.gaussian_filter1d(nat, 9, mode='nearest')
    if n_ in FTS:
        k_ = np.array([near_s(P, mos2w([p])[0]) for p, _ in FTS[n_]]) * 4; f_ = np.array([f for _, f in FTS[n_]]) * 0.3048; o_ = np.argsort(k_); k_, f_ = k_[o_], f_[o_]
        from scipy.interpolate import PchipInterpolator; zi = PchipInterpolator(k_, f_)(np.clip(rs_, k_[0], k_[-1])); zr = np.where((rs_ >= k_[0]) & (rs_ <= k_[-1]), zi, zr + np.where(rs_ < k_[0], zi[0] - np.interp(k_[0], rs_, zr), zi[-1] - np.interp(k_[-1], rs_, zr)))
    for r_ in roads:                                                     # side roads start level with the road they leave
        d_, i_ = cKDTree(r_['P']).query(P[0]); d2, i2 = cKDTree(r_['P']).query(P[-1])
        if d_ < 14: zr = zr + (r_['z'][i_] - zr[0]) * np.exp(-rs_ / 35)
        elif d2 < 14: zr = zr + (r_['z'][i2] - zr[-1]) * np.exp(-(rs_[-1] - rs_) / 35)
    roads.append(dict(n=n_, P=P, z=zr, w=min(RD[n_]['w'], 11.5)))
def meet(r_, end):                                                        # smoothing draws the ends in: run each lane on, in 4 m steps, until it reaches the road it joins
    P, z = (r_['P'][::-1], r_['z'][::-1]) if end else (r_['P'], r_['z']); best = None
    for q in roads:
        if q is r_: continue
        d = np.hypot(*(q['P'] - P[0]).T); i = int(d.argmin())
        if best is None or d[i] < best[0]: best = (float(d[i]), q, i)
    d, q, i = best
    if not 1.0 < d < 19: return
    tip = i in (0, len(q['P']) - 1); goal = q['P'][i]; u = P[0] - P[min(3, len(P) - 1)]; u = u / np.hypot(*u); stop = 0 if tip else (3.75 if q['n'] == 'lanark' else min(3.1, q['w'] / 2 - 1.1)) - 0.5
    if not tip:                                                           # straight on if that reaches the other road soon, otherwise by the shortest way
        ray = P[0] + u * np.arange(0, 22, .5)[:, None]; dr = cKDTree(q['P']).query(ray)[0]; k = int(dr.argmin())
        if dr[k] < 2.5: goal = ray[k]
    v = goal - P[0]; l = float(np.hypot(*v)); n = max(1, int(np.ceil((l - stop) / 4))) if l > stop else 0
    if not n: return
    st = l / n if tip else 4.0; add = P[0] + v / l * (np.arange(1, n + 1) * min(st, 4.0) if not tip else np.arange(1, n + 1) * st)[:, None]; zq = float(q['z'][i]); za = z[0] + (zq - 0.04 - z[0]) * np.minimum(1, np.arange(1, n + 1) * 4 / max(4, l - stop))
    P2, z2 = np.concatenate([add[::-1], P]), np.concatenate([za[::-1], z]); r_['P'], r_['z'] = (P2[::-1], z2[::-1]) if end else (P2, z2); JOINS.append(dict(a=r_['n'], b=q['n'], at=[float(x) for x in add[-1]])); print('joined', r_['n'], 'to', q['n'], 'by', n * 4, 'm')
JOINS = []
for r_ in roads:
    if r_['n'] != 'lanark': meet(r_, 0); meet(r_, 1)
for r_ in roads[::-1]:
    c, d, i = bandq(r_['P'], 34); hw_ = r_['w'] / 2 + 0.9; z_ = r_['z'][i]; ex = np.maximum(d - hw_, 0); dt_, it_ = tT.query(G[c]); rd_, ri_ = tRv.query(G[c]); cur = Af[c]
    v = np.clip(cur, z_ - 0.07 - ex * 0.55, z_ - 0.07 + ex * 0.55); op_, by_ = opening(G[c]); br_ = (in_bridge(ts[it_]) & ~by_) | op_
    keep = (by_ & ~op_ & (dt_ < 16)) | ((dt_ < 7.0) & ~br_) | (rd_ < rwidth[ri_] / 2 + 1.5) | ((dt_ < 16) & (np.abs(z_ - prof[it_]) > 3) & ~br_ & (ex > 3)); v = np.where(keep, cur, v); Af[c] = v; road_cells[c[ex <= 0]] = True
spans = []                                                                # where a road crosses the river
for r_ in roads:
    dq, iq = tRv.query(r_['P']); w_ = dq < rwidth[iq] / 2 + 2.0; l_, k_ = nd.label(w_)
    for q_ in range(1, k_ + 1):
        ix = np.where(l_ == q_)[0]
        if dq[ix].min() < 2.6: spans.append(dict(road=r_['n'], s0=float(ix[0] * 4), s1=float(ix[-1] * 4), water=float(wl[iq[ix[0]]]))); print('road over river', r_['n'], ix[0] * 4, ix[-1] * 4)
# the Bavelaw Burn at Balerno: a narrow bed cut in, always falling towards the river
BURN = resample(smooth(catmull(mos2w([(1434,6205),(1430,6175),(1425,6145),(1422,6125),(1417,6110),(1409,6094),(1403,6082),(1395,6070),(1382,6056),(1372,6040),(1364,6025),(1360,6013),(1363,6006),(1375,6000),(1395,5991),(1412,5982),(1427,5972),(1433,5960),(1434,5945),(1434.5,5925),(1431,5908),(1422,5892),(1410,5886),(1399,5880),(1394.8,5873),(1394.8,5862),(1396,5848),(1393.2,5833.5),(1389,5819.7),(1388.3,5806),(1386.3,5787),(1385,5775),(1384,5765)]), 10), 3), 4)[0]
bz = nd.gaussian_filter1d(nd.minimum_filter1d(nd.map_coordinates(Af.reshape(H2, W2), [BURN[:, 1] / M2 + H2 / 2, BURN[:, 0] / M2 + W2 / 2], order=1), 9), 5); rw_ = float(wl[tRv.query(BURN[-1])[1]]); bz = np.maximum(np.minimum.accumulate(bz) - 0.5, rw_ + 0.05); k_ = len(bz); bz = bz + (rw_ + 0.1 - bz[-1]) * np.clip((np.arange(k_) - k_ + 30) / 30, 0, 1); bz = np.minimum.accumulate(bz)
c, d, i = bandq(BURN, 16); z_ = bz[i]; ex = np.maximum(d - 2.6, 0); Af[c] = np.where(road_cells[c] & (d > 3), Af[c], np.where(d < 2.6, np.minimum(Af[c], z_ - 0.6), np.minimum(Af[c], z_ - 0.3 + ex * 0.6)))
r_ = next(q for q in roads if q['n'] == 'mallenydrive'); dq, iq = cKDTree(BURN).query(r_['P']); j_ = int(dq.argmin()); spans.append(dict(road='mallenydrive', s0=float(j_ * 4 - 4), s1=float(j_ * 4 + 4), water=float(bz[iq[j_]]))); print('burn', round(float(bz[0]), 1), round(float(bz[-1]), 1), 'bridge at', j_ * 4, 'deck', round(float(r_['z'][j_]), 1))
# bowling greens: level lawns
GREENS = [dict(name='Juniper Green', p=(4226, 4019), a=-19.5, size=36, ft=427), dict(name='Currie', p=(2434.5, 5164.5), a=7, size=36, ft=None), dict(name='Slateford', p=(5515, 2658), a=-38, size=35, ft=None), dict(name='Balerno', p=(1328, 5861), a=-11, size=36, ft=None)]
for g_ in GREENS:
    q = mos2w([g_['p']])[0]; d = np.hypot(*(G - q).T); c = np.where(d < 60)[0]; z_ = g_['ft'] * 0.3048 if g_['ft'] else float(np.median(Af[c][d[c] < 18])); a_ = math.radians(g_['a']); rel = G[c] - q
    e_ = np.maximum(np.abs(rel[:, 0] * math.cos(a_) + rel[:, 1] * math.sin(a_)), np.abs(-rel[:, 0] * math.sin(a_) + rel[:, 1] * math.cos(a_))) - g_['size'] / 2 - 2; ex = np.maximum(e_, 0)
    Af[c] = np.where(road_cells[c], Af[c], np.clip(Af[c], z_ - ex * 0.5, z_ + ex * 0.5)); g_.update(x=float(q[0]), z=float(q[1]), y=float(z_)); print('green', g_['name'], round(z_ / .3048), 'ft')
c, d, i = bandq(T, 14); s = ts[i]; op_, by_ = opening(G[c]); ok = ~in_bridge(s) & ~inT(s) & ~op_       # keep the formation clear under the aqueduct
Af[c] = np.where(ok, np.minimum(Af[c], prof[i] - 0.40 + np.maximum(d - 3.4, 0) * SL), Af[c])
A2 = Af.reshape(H2, W2)
# gentle natural roughness away from engineered ground
ch = np.abs(Af - natural).reshape(H2, W2) > 0.05
nz_ = nd.gaussian_filter(rngn.standard_normal((H2, W2)), 3) * 3 * 0.10 + nd.gaussian_filter(rngn.standard_normal((H2, W2)), 9) * 9 * 0.22
A2 = A2 + np.where(nd.binary_dilation(ch, iterations=2), 0, nz_)
A = A2[::S2, ::S2]
np.save('A_final.npy', A); np.save('A2.npy', A2.astype(np.float32))
np.savez('stage2.npz', Y=Y, yz=yz, MW=MW, mwz=mwz, T=T, ts=ts, prof=prof, R=R, wl=wl, rwidth=rwidth, C=C, CL=CL, aq=aq)
u = lambda p, q: ((M(*q) - M(*p)) / np.linalg.norm(M(*q) - M(*p))).tolist()
def deck(nm, s_): r_ = next(q for q in roads if q['n'] == nm); return float(r_['z'][int(near_s(r_['P'], T[int(s_ / 2)]))])
def rdir(nm, s_):
    r_ = next(q for q in roads if q['n'] == nm); k = int(near_s(r_['P'], T[int(s_ / 2)])); v = r_['P'][min(k + 2, len(r_['P']) - 1)] - r_['P'][max(k - 2, 0)]; return (v / np.hypot(*v)).tolist()
rb = [dict(s=sLB, dir=u((1430, 5525), (1500, 5498)), w=9, name='Lanark Road, Balerno'),
      dict(s=sm(4964, 3979), dir=u((4950, 3968), (4990, 3985)), w=7, name='Bridge Road, Colinton'),
      dict(s=sm(6387, 1818), dir=u((6370, 1800), (6400, 1832)), w=8, name='Shandon Place'), dict(s=sm(6515, 1645), dir=u((6500, 1640), (6545, 1690)), w=12, name='Harrison Road'),
      dict(s=sm(6795, 1276), dir=u((6740, 1290), (6850, 1285)), w=12, name='Dundee Street'), dict(s=sm(7225, 880), dir=u((7205, 850), (7235, 925)), w=11, name='Grove Street'),
      dict(s=sm(7299, 797), dir=u((7265, 780), (7340, 805)), w=22, name='Morrison Street')]
from streets import cross
STREETS = cross(T, lambda x, y: mos2w(np.array([[x, y]], float))[0], 2.0)
for q_ in STREETS: next(b_ for b_ in rb if b_['name'] == q_['name']).update(s=q_['s'], dir=q_['dir'], w=q_['w'])
for b_, nm in zip(rb[:2], ('lanark', 'gillespie')): b_.update(road=nm, deck=deck(nm, b_['s']), dir=rdir(nm, b_['s'])); print('over', b_['name'], 'clear', round(b_['deck'] - float(prof[int(b_['s'] / 2)]), 2), 'm')
sid = [[[round(float(a_), 1), round(float(b_), 1)] for a_, b_ in resample(smooth(catmull(mos2w(p), 12), 5), 6)[0]] for p in TR.SIDINGS]
# every siding starts on the line it leaves: a tangent lead-in on that line, then the traced points
def leadin(at, off, pts, rev=0):
    i = nearest_idx(T, M(*at)); q = [T[j] + nor[j] * off for j in ((i + 12, i + 6, i) if rev else (i - 12, i - 6, i))]
    r = resample(smooth(catmull(np.r_[q, mos2w(pts)], 14), 5), 2)[0]; return r
on_track = cKDTree(T)
def lifted(P): return [[round(float(a), 2), round(float(prof[i]), 3), round(float(b), 2)] for (a, b), i in zip(P, on_track.query(P)[1])]
depot = [dict(kind=q['kind'], p=lifted(leadin(q['at'], q['off'], q['p'], q.get('rev', 0)) if 'at' in q else resample(smooth(catmull(mos2w(q['p']), 14), 5), 2)[0])) for q in TR.DEPOT + TR.GOODS]
# wagons stand only where a siding is clear of its neighbours and of the running lines
for q in depot:
    P = np.array(q['p'])[:, [0, 2]]; oth = cKDTree(np.concatenate([np.array(r['p'])[:, [0, 2]] for r in depot if r is not q])); bad = np.where((oth.query(P)[0] < 3.1) | (on_track.query(P)[0] < 9))[0]; q['park'] = int(bad[-1] * 2 + 6) if len(bad) else 6
def table(at, off, pts):      # a station road as metres right of the running line, every 4 m along it
    P = leadin(at, off, pts); i = on_track.query(P)[1]; lat = ((P - T[i]) * nor[i]).sum(1); s_ = ts[i]; o = np.argsort(s_, kind='stable'); s_, lat = s_[o], lat[o]
    g = np.arange(np.ceil(s_[0] / 4) * 4, s_[-1], 4); return [[round(float(a), 1), round(float(b), 2)] for a, b in zip(g, np.interp(g, s_, lat))]
terminus = dict(roads={k: table(*v) for k, v in TR.STATION.items()}, carriage=[table(*v) for v in TR.CARRIAGE])
others = [[[round(float(p[0]), 1), round(float(z_), 2), round(float(p[1]), 1)] for p, z_ in zip(o, oz)] for o, oz in OT]
json.dump(dict(streets=[dict(name=q_['name'], w=q_['w'], p=q_['p']) for q_ in STREETS], weirs=weirs, road_bridges=rb, sidings=sid, depot=depot, terminus=terminus, others=others, stations=stations, bridges=bridges, greens=GREENS, spans=spans, joins=JOINS, burn=[[round(float(a), 2), round(float(h), 2), round(float(b), 2)] for (a, b), h in zip(BURN, bz)], roads=[dict(n=r_['n'], w=r_['w'], p=[[round(float(a), 2), round(float(h), 2), round(float(b), 2)] for (a, b), h in zip(r_['P'], r_['z'])]) for r_ in roads], TUN=TUN, CANAL_X=CANAL_X, S_JUNC=S_JUNC, L=L, MPP=MPP, W=W, H=H), open('stage2.json', 'w'))
print('done')
