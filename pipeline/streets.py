"""Streets carried over the main line in Edinburgh, traced from the 25-inch map (mosaic pixels), and where each crosses the railway.
   Run on its own to update data/scene.json; prep.py calls cross() so that a full rebuild gives the same."""
import json, sys
import numpy as np
STREETS = {
    'Shandon Place': (8, [(6316, 1733), (6352, 1774), (6372, 1796), (6386, 1811), (6405, 1827), (6427, 1845)]),
    'Harrison Road': (12, [(6562, 1528), (6544, 1552), (6526, 1576), (6513, 1596), (6512, 1615), (6523, 1632), (6537, 1645), (6554, 1663), (6587, 1698), (6613, 1725), (6648, 1761)]),
    'Dundee Street': (12, [(6575, 1343), (6627, 1350), (6693, 1348), (6722, 1326), (6747, 1299), (6775, 1293), (6850, 1293), (6890, 1277), (6987, 1230), (7043, 1197)]),
    'Grove Street': (11, [(7192, 777), (7204, 821), (7217, 866), (7221, 878), (7233, 912), (7249, 960)]),
    'Morrison Street': (18, [(7201, 771), (7255, 770), (7282, 776), (7306, 788), (7331, 796), (7369, 802), (7395, 805)])}
def curve(p, n=24):
    p = np.array([p[0], *p, p[-1]], float); out = []
    for i in range(1, len(p) - 2):
        for t in np.linspace(0, 1, n, endpoint=False):
            a, b, c, d = p[i - 1:i + 3]; out.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    return np.array(out + [p[-1]])
def cross(track, to_world, step=4.0):
    """track: world x,z every `step` m. Returns [dict(name, w, p (world, every 4 m), s, dir)]"""
    res = []
    for name, (w, px) in STREETS.items():
        q = np.array([to_world(*v) for v in curve(px)]); l = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]; u = np.arange(0, l[-1], 4.0); p = np.c_[np.interp(u, l, q[:, 0]), np.interp(u, l, q[:, 1])]
        d = np.hypot(track[:, None, 0] - p[None, :, 0], track[:, None, 1] - p[None, :, 1]); i, j = np.unravel_index(d.argmin(), d.shape); v = p[min(j + 3, len(p) - 1)] - p[max(j - 3, 0)]
        res.append(dict(name=name, w=w, p=np.round(p, 2).tolist(), s=float(i * step), dir=(v / np.hypot(*v)).tolist()))
    return res
if __name__ == '__main__':
    f = sys.argv[1] if len(sys.argv) > 1 else 'data/scene.json'; D = json.load(open(f)); T = np.array([[t[0], t[2]] for t in D['track']])
    S = cross(T, lambda x, y: ((x / 4 + 192 - D['w'] / 2) * D['mpp'], (y / 4 + 128 - D['h'] / 2) * D['mpp']))
    for s in S:
        b = next(b for b in D['road_bridges'] if b['name'] == s['name']); print(s['name'], b['s'], '->', s['s']); b.update(s=s['s'], dir=s['dir'], w=s['w'])
    D['streets'] = [dict(name=s['name'], w=s['w'], p=s['p']) for s in S]; D['stations'] = [q for q in D['stations'] if q['name'] != 'Dalry Road']; json.dump(D, open(f, 'w'), separators=(',', ':'))
