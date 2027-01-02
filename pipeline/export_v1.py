import numpy as np, json, math, os
from scipy import ndimage as nd
from scipy.spatial import cKDTree
from PIL import Image, ImageDraw, ImageFilter
from geo import px as px_ll

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
os.makedirs(OUT, exist_ok=True)
A = np.load('A_final.npy')
Z = np.load('stage2.npz')
J = json.load(open('stage2.json'))
MPP, W, H = J['MPP'], J['W'], J['H']
T, ts, prof, R, wl, rwidth, C, CL, MW, mwz = [Z[k] for k in ['T', 'ts', 'prof', 'R', 'wl', 'rwidth', 'C', 'CL', 'MW', 'mwz']]
CL = float(CL)
rng = np.random.default_rng(1905)
stations, bridges, TUN, S_JUNC, L = J['stations'], J['bridges'], J['TUN'], J['S_JUNC'], J['L']

def W_(lat, lon):
    x, y = px_ll(lat, lon)
    return np.array([(x - W / 2) * MPP, (y - H / 2) * MPP])
def hz(P):
    P = np.atleast_2d(P)
    return nd.map_coordinates(A, [P[:, 1] / MPP + H / 2, P[:, 0] / MPP + W / 2], order=1, mode='nearest')
def resample(P, step):
    P = np.asarray(P, float)
    s = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(P, axis=0), axis=1))])
    t = np.arange(0, s[-1], step)
    return np.stack([np.interp(t, s, P[:, i]) for i in range(P.shape[1])], 1)

# ---------------- heightmap PNG (decimetres in R,G) ----------------
hd = np.clip(np.round(A * 10), 0, 65535).astype(np.uint16)
rgb = np.zeros((H, W, 3), np.uint8); rgb[..., 0] = hd >> 8; rgb[..., 1] = hd & 255
Image.fromarray(rgb).save(f'{OUT}/height.png', optimize=True)

# ---------------- masks at albedo resolution ----------------
F = 1.5
AW, AH = int(W * F), int(H * F)
AMPP = MPP / F
yy, xx = np.mgrid[0:AH, 0:AW]
WX = (xx + 0.5) / F * MPP - W / 2 * MPP
WZ = (yy + 0.5) / F * MPP - H / 2 * MPP
G = np.stack([WX.ravel(), WZ.ravel()], 1)
Ah = nd.zoom(A, F, order=1)[:AH, :AW]
gy, gx = np.gradient(Ah, AMPP)
slope = np.degrees(np.arctan(np.hypot(gx, gy)))

def dist_to(P, ub=400):
    d, i = cKDTree(P).query(G, distance_upper_bound=ub)
    d[~np.isfinite(d)] = ub
    i[i >= len(P)] = len(P) - 1
    return d.reshape(AH, AW), i.reshape(AH, AW)

dT, iT = dist_to(T); dR, iR = dist_to(R, 800); dYd, _ = dist_to(Z['Y']); dC, _ = dist_to(C); dM, _ = dist_to(MW)
def noise(scale, seed, octaves=3):
    r = np.random.default_rng(seed); out = np.zeros((AH, AW))
    amp = 1
    for o in range(octaves):
        s = scale / 2 ** o
        g = r.standard_normal((int(AH / s) + 3, int(AW / s) + 3))
        out += amp * nd.zoom(g, (AH / g.shape[0] + 1e-3, AW / g.shape[1] + 1e-3), order=3)[:AH, :AW]
        amp *= 0.5
    return out / 1.6

def poly_mask(ll_pts):
    im = Image.new('L', (AW, AH), 0)
    pts = []
    for a, b in ll_pts:
        x, y = px_ll(a, b); pts.append((x * F, y * F))
    ImageDraw.Draw(im).polygon(pts, fill=255)
    return np.asarray(im) > 0

# Edinburgh built-up area c.1905 (approximate)
city = poly_mask([(55.9585, -3.2330), (55.9520, -3.2290), (55.9465, -3.2330), (55.9430, -3.2410), (55.9395, -3.2425), (55.9370, -3.2340),
                  (55.9345, -3.2265), (55.9320, -3.2170), (55.9270, -3.2110), (55.9250, -3.1980), (55.9250, -3.1850), (55.9585, -3.1850)])
villa = poly_mask([(55.9385, -3.2290), (55.9330, -3.2240), (55.9290, -3.2120), (55.9255, -3.2000), (55.9250, -3.1850), (55.9345, -3.1850), (55.9390, -3.2060), (55.9400, -3.2190)])
villa |= poly_mask([(55.9475, -3.2420), (55.9520, -3.2420), (55.9520, -3.2300), (55.9470, -3.2330)])  # Murrayfield/Coltbridge villas
gardens = poly_mask([(55.95130, -3.20900), (55.95170, -3.19600), (55.95060, -3.19550), (55.94990, -3.20180), (55.94960, -3.20750)])  # West Princes St Gardens
castle_c = W_(55.94855, -3.2004)
castle = np.hypot(WX - castle_c[0], WZ - castle_c[1]) < 210
meadows = poly_mask([(55.9415, -3.1990), (55.9405, -3.1850), (55.9380, -3.1850), (55.9378, -3.1985)])
links = poly_mask([(55.9395, -3.2085), (55.9380, -3.2010), (55.9360, -3.2030), (55.9370, -3.2100)])
parks = gardens | meadows | links

# roads (period main roads)
roads = {
    'lanark': [(55.8858, -3.3470), (55.8880, -3.3330), (55.8935, -3.3200), (55.8980, -3.3070), (55.9025, -3.2940), (55.9068, -3.2825), (55.9112, -3.2700),
               (55.9150, -3.2600), (55.9190, -3.2530), (55.9240, -3.2470), (55.9270, -3.2420), (55.9330, -3.2330), (55.9390, -3.2250), (55.9430, -3.2190), (55.9462, -3.2140), (55.9490, -3.2080)],
    'colinton': [(55.9085, -3.2590), (55.9120, -3.2490), (55.9180, -3.2350), (55.9250, -3.2250), (55.9320, -3.2160), (55.9380, -3.2090), (55.9430, -3.2050), (55.9480, -3.2060)],
    'balerno': [(55.8800, -3.3420), (55.8858, -3.3400), (55.8880, -3.3330)],
    'currie_s': [(55.8980, -3.3070), (55.8950, -3.3085), (55.8890, -3.3120)],
    'jg_s': [(55.9068, -3.2825), (55.9030, -3.2820), (55.8970, -3.2800)],
    'calder': [(55.9270, -3.2420), (55.9300, -3.2600), (55.9330, -3.2900), (55.9350, -3.3300)],
    'glasgow': [(55.9462, -3.2140), (55.9450, -3.2400), (55.9440, -3.2700), (55.9420, -3.3200)],
    'lanark_balerno': [(55.8886, -3.34585), (55.88868, -3.34199), (55.88859, -3.33806), (55.88892, -3.33663), (55.88914, -3.33583), (55.88922, -3.33384), (55.88949, -3.3319)],
    'lanark_redhall': [(55.91533, -3.2626), (55.91794, -3.25931), (55.91968, -3.25708), (55.9205, -3.25545), (55.92156, -3.25294)],
    'princes': [(55.94997, -3.20719), (55.95058, -3.20445), (55.9522, -3.19779)],
    'lothian': [(55.94997, -3.20719), (55.94823, -3.20659), (55.94574, -3.20627), (55.94322, -3.20584)],
    'queensferry': [(55.94997, -3.20719), (55.95079, -3.20895), (55.95235, -3.21174)],
}
road_img = Image.new('L', (AW, AH), 0); rd = ImageDraw.Draw(road_img)
road_world = {}
for k, pts in roads.items():
    P = [px_ll(a, b) for a, b in pts]
    rd.line([(x * F, y * F) for x, y in P], fill=255, width=int(7 / AMPP) if k != 'princes' else int(14 / AMPP), joint='curve')
    road_world[k] = [W_(a, b).tolist() for a, b in pts]
road = np.asarray(road_img.filter(ImageFilter.GaussianBlur(0.8))) > 100
dRoad = nd.distance_transform_edt(~road) * AMPP

# villages
villages = {'Balerno': ((55.8848, -3.3385), 260), 'Currie': ((55.8975, -3.3060), 280), 'Juniper Green': ((55.9060, -3.2830), 330),
            'Colinton': ((55.9092, -3.2585), 230), 'Slateford': ((55.9268, -3.2445), 200), 'Gorgie': ((55.9385, -3.2340), 230)}
vill = np.zeros((AH, AW), bool)
for k, (c, r) in villages.items():
    p = W_(*c)
    vill |= (np.hypot(WX - p[0], WZ - p[1]) < r * (1 + 0.25 * noise(30, hash(k) % 1000, 2)))
# ---- OS 25-inch building footprints (traced from the map)
FP = np.load('nls/footprints.npy')
def m2w(mx, my): return (mx / 4 + 192 - W / 2) * MPP, (my / 4 + 128 - H / 2) * MPP
fpx, fpz = m2w(FP[:, 0], FP[:, 1])
fpw, fpd = FP[:, 2] * MPP / 4, FP[:, 3] * MPP / 4
fprot, fparea = FP[:, 4], FP[:, 5] * (MPP / 4) ** 2
fp_img = Image.new('L', (AW, AH), 0); fdr = ImageDraw.Draw(fp_img)
for x, z, w_, d_, r_ in zip(fpx, fpz, fpw, fpd, fprot):
    c_, s_ = math.cos(r_), math.sin(r_)
    fdr.polygon([(((x + u * c_ - v * s_) / MPP + W / 2) * F, ((z + u * s_ + v * c_) / MPP + H / 2) * F) for u, v in [(-w_ / 2, -d_ / 2), (w_ / 2, -d_ / 2), (w_ / 2, d_ / 2), (-w_ / 2, d_ / 2)]], fill=255)
fpm = np.asarray(fp_img) > 0
dens = nd.gaussian_filter(fpm.astype(np.float32), 28 / AMPP)
inMos = np.zeros((AH, AW), bool); inMos[int(128 * F) + 4:, int(192 * F) + 4:int((192 + 2048) * F) - 4] = True
city = (city & ~inMos) | (inMos & (nd.gaussian_filter(fpm.astype(np.float32), 45 / AMPP) > 0.30))
city = nd.binary_closing(city, iterations=3)
e0 = int((192 + 2048) * F) - 6
city[:, e0:] = city[:, e0 - 1:e0]
t0 = int(128 * F) + 6
city[:t0, :] |= city[t0:t0 + 1, :]
vill = inMos & (dens > 0.07) & ~city
villa = villa & ~city
urban = city | vill

# woodland: valley sides, riparian strips, estate policies
nz = noise(120, 3); nz2 = noise(40, 4)
wood = ((slope > 9) & (dR < 450) & (nz2 > -0.6)) | ((dR < 30) & (nz2 > 0.1)) | ((nz > 1.15) & (Ah < 230)) | ((slope > 16) & (nz2 > 0))
dell = poly_mask([(55.9065, -3.2620), (55.9080, -3.2500), (55.9230, -3.2440), (55.9230, -3.2500), (55.9150, -3.2570), (55.9090, -3.2650)])
gorge = poly_mask([(55.8840, -3.3420), (55.9100, -3.2600), (55.9120, -3.2580), (55.8860, -3.3440)])
wood |= (dell & (dR < 140) & (nz2 > -0.9)) | (gorge & (dR < 55) & (nz2 > -0.3))
# woodland & field pattern from the OS map (mosaic sampled at 2x down = 2.68 m)
FL = np.load('nls/fields.npz')
mx_ = ((xx + 0.5) / F - 192) * 4 / 2; my_ = ((yy + 0.5) / F - 128) * 4 / 2
mxi = np.clip(mx_.astype(int), 0, FL['lab'].shape[1] - 1); myi = np.clip(my_.astype(int), 0, FL['lab'].shape[0] - 1)
mapwood = FL['wood'][myi, mxi]; maplines = FL['lines'][myi, mxi]; maplab = FL['lab'][myi, mxi]
wood = np.where(inMos, mapwood | ((dR < 25) & (nz2 > 0.4)), wood)
wood &= ~urban | parks
wood &= ~castle
wood = nd.binary_opening(wood, iterations=1)
moor = (Ah > 235 + 15 * nz) & ~wood

# fields: anisotropic Voronoi
ang = math.radians(28)
ca, sa = math.cos(ang), math.sin(ang)
U = WX * ca + WZ * sa; V = -WX * sa + WZ * ca
su, sv = 300, 190
gu = np.arange(U.min() - su, U.max() + su, su); gv = np.arange(V.min() - sv, V.max() + sv, sv)
SU, SV = np.meshgrid(gu, gv)
seeds = np.stack([SU.ravel() + rng.uniform(-0.35, 0.35, SU.size) * su, SV.ravel() + rng.uniform(-0.35, 0.35, SV.size) * sv], 1)
_, lab = cKDTree(seeds * [1, 1.25]).query(np.stack([U.ravel(), V.ravel() * 1.25], 1), p=3)
lab = lab.reshape(AH, AW)
crops = np.array([[84, 110, 54], [76, 102, 50], [92, 116, 58], [104, 118, 62], [138, 132, 78], [158, 142, 88], [112, 94, 70], [96, 106, 62], [122, 126, 72]], float)
cw = np.array([6, 6, 5, 3, 1.2, 1.0, 1.0, 3, 1.5]); cw /= cw.sum()
fcol = crops[rng.choice(len(crops), size=len(seeds), p=cw)] * rng.uniform(0.92, 1.08, (len(seeds), 1))
alb = fcol[lab]
# subtle furrow/strip texture inside fields
strip = np.sin(U / 3.2 + lab * 1.3) * 0.04
alb *= (1 + strip)[..., None]
nf = int(maplab.max()) + 1
fcolM = crops[rng.choice(len(crops), size=nf, p=cw)] * rng.uniform(0.92, 1.08, (nf, 1))
alb[inMos] = fcolM[maplab[inMos]] * (1 + np.sin(U / 3.2 + maplab * 1.3) * 0.04)[inMos][:, None]
hedge = (lab != np.roll(lab, 1, 0)) | (lab != np.roll(lab, 1, 1))
hedge = np.where(inMos, maplines & ~nd.binary_erosion(maplines, iterations=1), hedge)
hedge |= inMos & (maplab == 0) & ~maplines & False
alb[hedge] = alb[hedge] * 0.35 + np.array([46, 62, 34]) * 0.65
# rough grazing / moor
mc = np.array([98, 92, 70]) + nz2[..., None] * np.array([10, 6, 8])
alb[moor] = alb[moor] * 0.3 + mc[moor] * 0.7
# woodland
wc = np.array([38, 58, 30]) * (1 + 0.18 * nz2[..., None])
alb[wood] = wc[wood]
# villages: gardens, yards
vc = np.array([92, 104, 66]) * (1 + 0.15 * noise(8, 9, 1))[..., None]
alb[vill] = vc[vill]
# city: setts, back greens added after buildings
cc = np.array([104, 99, 90]) * (1 + 0.08 * noise(6, 10, 1))[..., None]
alb[city] = cc[city]
pc = np.array([72, 104, 52]) * (1 + 0.1 * noise(10, 12, 1))[..., None]
alb[parks] = pc[parks]
# castle rock: dark dolerite and rough grass
rk = castle & (slope > 22 + 8 * nz2)
alb[castle & ~rk] = np.array([78, 92, 56])
alb[rk] = np.array([70, 66, 60]) * (1 + 0.15 * nz2[rk])[..., None]
# roads
rc = np.array([150, 138, 112])
alb[road] = np.where(city[road][:, None], np.array([96, 92, 86]), rc)
# railway corridor: cinders + grassy cutting sides
s_at = ts[iT]
hw = np.where(s_at > S_JUNC - 80, 6.5, 3.6)
for st in stations:
    hw = np.where(np.abs(s_at - st['s']) < st['len'] / 2 + 10, np.maximum(hw, 11 if st['kind'] != 'terminus' else 44), hw)

cinder = (dT < hw + 1.5)
alb[cinder] = np.array([74, 68, 60])
bank = (dT >= hw + 1.5) & (dT < hw + 12) & ~urban
alb[bank] = alb[bank] * 0.5 + np.array([104, 112, 62]) * 0.5
alb[dM < 7.5] = np.array([74, 68, 60])
alb[dYd < 13] = np.array([70, 64, 56])
# river channel & banks
ww = rwidth[iR] / 2
alb[dR < ww + 3] = np.array([60, 58, 46])
mud = (dR >= ww + 3) & (dR < ww + 6)
alb[mud] = alb[mud] * 0.5 + np.array([90, 86, 64]) * 0.5
alb[dC < 7] = np.array([48, 50, 40])
tow = (dC >= 7) & (dC < 10)
alb[tow] = np.array([140, 128, 100])
# overall variation
alb *= (1 + 0.06 * noise(25, 20, 2))[..., None]

# ---------------- buildings ----------------
occ = np.zeros((AH, AW), bool)  # occupied by building footprints
hc = W_(*(55.94997, -3.20719))
blocked = (np.hypot(WX - hc[0], WZ - hc[1]) < 75) | (dYd < 17) | (dT < np.maximum(hw + 10, 14)) | (dR < ww + 8) | (dC < 13) | (dM < 13) | (dRoad < 5) | castle | parks
blocked[:20] = blocked[-20:] = True; blocked[:, :20] = blocked[:, -20:] = True
def to_px(x, z): return int((x + W / 2 * MPP) / AMPP), int((z + H / 2 * MPP) / AMPP)
blds = []   # x,z,w,d,h,rot,roof,col,roofcol
def footprint_ok(x, z, w, d, rot, pad=1.0):
    if pad < 0: w, d, pad = w + 2 * pad, d + 2 * pad, 0
    c, s = math.cos(rot), math.sin(rot)
    for u in (-w / 2 - pad, 0, w / 2 + pad):
        for v in (-d / 2 - pad, 0, d / 2 + pad):
            X, Zz = x + u * c - v * s, z + u * s + v * c
            i, j = to_px(X, Zz)
            if not (0 <= j < AH and 0 <= i < AW) or blocked[j, i] or occ[j, i]: return False
    return True
def mark(x, z, w, d, rot):
    c, s = math.cos(rot), math.sin(rot)
    for u in np.arange(-w / 2, w / 2 + 0.1, AMPP * 0.8):
        for v in np.arange(-d / 2, d / 2 + 0.1, AMPP * 0.8):
            i, j = to_px(x + u * c - v * s, z + u * s + v * c)
            if 0 <= j < AH and 0 <= i < AW: occ[j, i] = True
STONE = [(0.62, 0.56, 0.45), (0.55, 0.51, 0.44), (0.47, 0.43, 0.37), (0.40, 0.37, 0.33), (0.66, 0.58, 0.46), (0.52, 0.46, 0.40)]
def add(x, z, w, d, h, rot, roof=0, col=None, rc=0, force=False, pad=1.0, kind=0, mask=None):
    global blocked
    if mask is not None: bsave, blocked = blocked, mask
    ok = force or footprint_ok(x, z, w, d, rot, pad)
    if mask is not None: blocked = bsave
    if not ok: return False
    mark(x, z, w, d, rot)
    col = col if col is not None else int(rng.integers(len(STONE)))
    blds.append([round(float(x), 1), round(float(z), 1), round(float(w), 1), round(float(d), 1), round(float(h), 1), round(float(rot), 3), int(roof), int(col), int(rc), int(kind)])
    return True

# city blocks
def district(lat, lon, size_u, size_v, ang_deg, bu, bv, kind):
    c0 = W_(lat, lon); a = math.radians(ang_deg); ca, sa = math.cos(a), math.sin(a)
    for u in np.arange(-size_u / 2, size_u / 2, bu + 14):
        for v in np.arange(-size_v / 2, size_v / 2, bv + 14):
            cx, cz = c0[0] + u * ca - v * sa, c0[1] + u * sa + v * ca
            i, j = to_px(cx, cz)
            if not (0 <= j < AH and 0 <= i < AW) or not city[j, i] or parks[j, i] or castle[j, i]: continue
            isv = villa[j, i]
            if kind == 'villa' or isv:
                for du in (-bu / 4, bu / 4):
                    for dv in (-bv / 4, bv / 4):
                        if rng.random() < 0.85:
                            add(cx + du * ca - dv * sa, cz + du * sa + dv * ca, rng.uniform(12, 17), rng.uniform(10, 14), rng.uniform(8, 11), a + rng.choice([0, math.pi / 2]), 2, int(rng.integers(len(STONE))), 1)
                continue
            dep = 12 if kind != 'newtown' else 14
            hgt = (15, 20) if kind != 'newtown' else (14, 17)
            # perimeter: four sides
            for side in range(4):
                if side < 2:
                    length, off, rr = bu, (bv / 2 - dep / 2) * (1 if side == 0 else -1), a
                    seg_n = max(1, int(length / rng.uniform(16, 24)))
                    for k in range(seg_n):
                        t = -length / 2 + (k + 0.5) * length / seg_n
                        if rng.random() < 0.07: continue
                        x = cx + t * ca - off * sa; z = cz + t * sa + off * ca
                        add(x, z, length / seg_n - 0.4, dep, rng.uniform(*hgt), rr, 0, int(rng.integers(len(STONE))), 0, pad=-2.5)
                else:
                    length, off = bv - 2 * dep, (bu / 2 - dep / 2) * (1 if side == 2 else -1)
                    if length < 10: continue
                    seg_n = max(1, int(length / 20))
                    for k in range(seg_n):
                        t = -length / 2 + (k + 0.5) * length / seg_n
                        x = cx + off * ca - t * sa; z = cz + off * sa + t * ca
                        add(x, z, length / seg_n - 0.4, dep, rng.uniform(*hgt), a + math.pi / 2, 0, int(rng.integers(len(STONE))), 0, pad=-2.5)
            # back green
            i0, j0 = to_px(cx, cz)
            r = int((min(bu, bv) / 2 - dep) / AMPP)
            if r > 2: alb[max(0, j0 - r):j0 + r, max(0, i0 - r):i0 + r] = np.array([70, 92, 52])

# map buildings: heights from local density, big footprints are works / sheds
# mills on the Water of Leith (approximate sites)
mill_m = [('Newmills (corn)', 1640, 5500, 0.8), ('Balerno Mill', 2180, 5200, 0.9), ('Kinleith Mill (paper)', 3170, 4775, 2.2),
          ('East Mills (corn)', 3430, 4630, 0.8), ('East Mill (snuff)', 3500, 4600, 0.7), ('Woodhall Mill (paper)', 3720, 4470, 1.2),
          ('Woodhall Mill (barley)', 4180, 4200, 0.8), ('Mossy Mill (paper)', 4380, 4100, 0.9), ('West Mills (corn & paper)', 4750, 4120, 1.0),
          ('Spylaw Mill', 5225, 3892, 0.8), ('Katesmill (paper)', 5150, 3400, 0.9), ("Bog's Mill (spice)", 5240, 3090, 0.7),
          ('Slateford Mill (paper)', 5250, 2500, 0.8)]
MS = np.array([m2w(x, y) for _, x, y, _ in mill_m]); MR = np.array([120 + 60 * sc for *_, sc in mill_m])
ftree = cKDTree(np.stack([fpx, fpz], 1))
nb = np.array([len(q) for q in ftree.query_ball_point(np.stack([fpx, fpz], 1), 70)])
fplt = FP[:, 6]
# buildings straight off the map may stand right at the water's edge or beside the line (mills, cottages):
# only the channel itself, the formation and the canal are off limits
bmap = (np.hypot(WX - hc[0], WZ - hc[1]) < 75) | (dYd < 10) | (dT < hw + 3.5) | (dR < ww + 1.0) | (dC < 8) | (dM < 8) | castle | parks
bmap[:20] = bmap[-20:] = True; bmap[:, :20] = bmap[:, -20:] = True
nmap = nmill = 0
for x, z, w_, d_, r_, ar, n_, lt, cl_, cw_, cth_ in zip(fpx, fpz, fpw, fpd, fprot, fparea, nb, fplt, FP[:, 7], FP[:, 8], FP[:, 9]):
    i, j = to_px(x, z)
    if not (0 <= j < AH and 0 <= i < AW): continue
    atmill = bool((np.hypot(MS[:, 0] - x, MS[:, 1] - z) < MR).any())
    nearR = dR[j, i] < rwidth[iR[j, i]] / 2 + 9
    nearT = dT[j, i] < 24 and ts[iT[j, i]] < S_JUNC
    if (nearR or nearT) and not atmill and lt >= 0.22: continue   # bank / cutting hachures, not solid buildings
    if nearT and atmill and lt >= 0.28: continue
    if dT[j, i] < 40 and cl_ > 3.0 * cw_:                          # long thin band hugging the line = cutting hachure
        k_ = iT[j, i]; tv = T[min(k_ + 3, len(T) - 1)] - T[max(k_ - 3, 0)]
        ax_ = cth_
        if abs(math.cos(ax_) * tv[0] + math.sin(ax_) * tv[1]) / (np.linalg.norm(tv) + 1e-9) > 0.8: continue
    kind = 0
    if atmill and dR[j, i] < rwidth[iR[j, i]] / 2 + 45 and ar > 150:
        kind = 4; h = rng.uniform(11, 15) if ar > 900 else rng.uniform(7, 10); roof, col = 0, int(rng.choice([2, 3, 5]))
    elif ar > 2500: h, roof, col, kind = rng.uniform(10, 14), 1, 3, 3
    elif n_ > 45: h, roof, col, kind = rng.uniform(14, 19), 0, int(rng.integers(len(STONE))), 1
    elif n_ > 18: h, roof, col = rng.uniform(8, 12), 0, int(rng.integers(len(STONE)))
    else: h, roof, col = rng.uniform(5.5, 8.5), int(rng.choice([0, 0, 2])), int(rng.integers(len(STONE)))
    if villa[j, i] and n_ <= 45: h, roof, kind = rng.uniform(8, 11), 2, 2
    if kind not in (3, 4) and not city[j, i] and h > 10: h = rng.uniform(7.5, 10)   # no tenement towers out in the valley
    if kind == 0 and n_ <= 18 and not city[j, i] and rng.random() < 0.35: kind = 5    # harled cottage
    if add(x, z, max(w_ - 0.6, 4), max(d_ - 0.6, 4), h, r_, roof, col, 1 if roof == 2 else 0, pad=-0.3, kind=kind, mask=bmap):
        nmap += 1; nmill += kind == 4
print('map buildings', nmap, 'of', len(fpx), 'mill buildings', nmill)

mill_sites = [(n, *m2w(x, y), sc) for n, x, y, sc in mill_m]
rtree = cKDTree(R); ttree = cKDTree(T)
mills = []; chimneys = []
for name, mx_, mz_, sc in mill_sites:
    p = np.array([mx_, mz_])
    _, k = rtree.query(p)
    rp = R[k]; t = R[min(k + 3, len(R) - 1)] - R[max(k - 3, 0)]; t /= np.linalg.norm(t); n = np.array([-t[1], t[0]])
    # choose bank away from track
    side = 1 if np.linalg.norm(rp + n * 30 - T[ttree.query(rp + n * 30)[1]]) > np.linalg.norm(rp - n * 30 - T[ttree.query(rp - n * 30)[1]]) else -1
    rot = math.atan2(t[1], t[0])
    wd = rwidth[k] / 2
    c = rp + n * side * (wd + 14 + 8 * sc)
    if not any(np.hypot(*(np.array([b_[0], b_[1]]) - p)) < 60 for b_ in blds[-4000:]):
        add(c[0], c[1], 30 * sc, 14 + 3 * sc, 11 + 3 * sc, rot, 0, 3, 0, force=True, kind=4)
    ch = p + n * side * 4 * 0 + t * 0
    chimneys.append([round(ch[0], 1), round(ch[1], 1), round(24 + 14 * sc, 1), round(1.6 + 0.6 * sc, 2)])
    mills.append(dict(name=name, x=round(c[0], 1), z=round(c[1], 1), weir=[round(v, 1) for v in (rp - t * 30).tolist()], rot=round(rot, 3)))
# city chimneys: North British Rubber Works & breweries at Fountainbridge, Caledonian distillery at Haymarket
for la, lo, hgt in [(55.9432, -3.2110, 55), (55.9425, -3.2090, 48), (55.9440, -3.2150, 45), (55.9452, -3.2210, 50), (55.9405, -3.2260, 40)]:
    p = W_(la, lo); chimneys.append([round(p[0], 1), round(p[1], 1), hgt, 2.4])


# farms
farms = []
for _ in range(900):
    x = rng.uniform(-W / 2 * MPP + 200, W / 2 * MPP - 200); z = rng.uniform(-H / 2 * MPP + 200, H / 2 * MPP - 200)
    i, j = to_px(x, z)
    if inMos[j, i] or urban[j, i] or wood[j, i] or moor[j, i] or slope[j, i] > 8 or dT[j, i] < 60 or dR[j, i] < 40: continue
    if any(np.hypot(x - f[0], z - f[1]) < 650 for f in farms): continue
    rot = rng.uniform(0, math.pi)
    c, s = math.cos(rot), math.sin(rot)
    ok = add(x, z, 34, 8, 6.5, rot, 0, 1, 0)
    if not ok: continue
    farms.append((x, z))
    for sgn in (-1, 1):
        add(x + sgn * 13 * c - 12 * s, z + sgn * 13 * s + 12 * c, 7, 18, 6, rot, 0, 1, 0, force=True)
    add(x - 0 * c + 30 * s, z + 0 * s - 30 * c, 12, 8, 8, rot, 0, 0, 1, force=True)  # farmhouse
print('buildings', len(blds), 'farms', len(farms))

# ---------------- trees ----------------
trees = []
sp = 7.5 / AMPP
gj, gi = np.mgrid[0:AH:sp, 0:AW:sp]
gj = (gj + rng.uniform(-0.45, 0.45, gj.shape) * sp).astype(int).clip(0, AH - 1)
gi = (gi + rng.uniform(-0.45, 0.45, gi.shape) * sp).astype(int).clip(0, AW - 1)
gj, gi = gj.ravel(), gi.ravel()
wmask = wood[gj, gi] & ~occ[gj, gi] & (dT[gj, gi] > 9) & (dR[gj, gi] > rwidth[iR[gj, gi]] / 2 + 2) & (dC[gj, gi] > 9) & (dM[gj, gi] > 9)
keep = wmask & (rng.random(gj.size) < 0.6)
for j, i in zip(gj[keep], gi[keep]):
    trees.append([WX[j, i], WZ[j, i], rng.uniform(0.8, 1.35), 1 if rng.random() < 0.12 else 0])
# hedgerow trees
hj, hi_ = np.where(hedge & ~urban & ~wood & (dT > 10) & (dR > 12))
sel = rng.random(hj.size) < 0.004
for j, i in zip(hj[sel], hi_[sel]):
    trees.append([WX[j, i], WZ[j, i], rng.uniform(0.9, 1.4), 0])
# gardens, parks, villa gardens
pj, pi = np.where((parks | villa | vill) & ~occ & (dT > 12) & ~road)
sel = rng.random(pj.size) < (0.0035)
for j, i in zip(pj[sel], pi[sel]):
    trees.append([WX[j, i], WZ[j, i], rng.uniform(0.7, 1.2), 2 if rng.random() < 0.15 else 0])
trees = np.array(trees)
print('trees', len(trees))
alb_img = Image.fromarray(np.clip(alb, 0, 255).astype(np.uint8))
alb_img.save(f'{OUT}/albedo.jpg', quality=86)

with open(f'{OUT}/trees.json', 'w') as f:
    f.write('[\n' + ',\n'.join(f'[{x:.1f},{z:.1f},{s:.2f},{int(t)}]' for x, z, s, t in trees) + '\n]')
with open(f'{OUT}/buildings.json', 'w') as f:
    f.write('[\n' + ',\n'.join(json.dumps(b) for b in blds) + '\n]')

# ---------------- scene ----------------
Tn = T[::2]; pr = prof[::2]
scene = dict(
    mpp=MPP, w=W, h=H, origin_lat=55.915,
    track=[[round(p[0], 2), round(y, 2), round(p[1], 2)] for p, y in zip(Tn, pr)],
    track_step=4.0, length=L,
    river=[[round(p[0], 1), round(float(l), 2), round(p[1], 1), round(float(w_), 1)] for p, l, w_ in zip(R[::2], wl[::2], rwidth[::2])],
    canal=[[round(p[0], 1), round(p[1], 1)] for p in C[::2]], canal_level=round(CL, 2),
    mainwest=[[round(p[0], 1), round(float(y), 2), round(p[1], 1)] for p, y in zip(MW[::2], mwz[::2])],
    road_bridges=J['road_bridges'], streets=J['streets'], stations=stations, bridges=bridges, tunnel=TUN, junction=S_JUNC, canal_cross=J['CANAL_X'],
    yard=[[round(p[0], 2), round(float(y), 2), round(p[1], 2)] for p, y in zip(Z['Y'][::2], Z['yz'][::2])],
    mills=mills, chimneys=chimneys, roads=road_world,
    castle=[round(v, 1) for v in castle_c.tolist()],
    landmarks=dict(stmary=W_(55.9483, -3.2163).tolist(), stcuthbert=W_(55.9503, -3.2030).tolist(), stjohn=W_(55.9500, -3.2062).tolist(),
                   currie_kirk=W_(55.8944, -3.3085).tolist(), colinton_kirk=W_(55.9096, -3.2560).tolist(), craiglockhart_hydro=W_(55.9255, -3.2380).tolist()),
)
json.dump(scene, open(f'{OUT}/scene.json', 'w'), separators=(',', ':'))
for fn in os.listdir(OUT): print(fn, os.path.getsize(f'{OUT}/{fn}') // 1024, 'KB')
