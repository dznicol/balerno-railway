"""Make web/, a light copy of the page to put on a web host: smaller pictures, packed data, three.js included.
   python3 tools/web.py   (needs numpy, Pillow with WebP, opencv)   Nothing in the project itself is changed."""
import gzip, json, os, re, shutil
from concurrent.futures import ThreadPoolExecutor
import numpy as np, cv2
from PIL import Image
Image.MAX_IMAGE_PIXELS = None
R = os.path.abspath(os.path.join(os.path.dirname(__file__), '..')); O = os.path.join(R, 'web'); r = lambda *p: os.path.join(R, *p); o = lambda *p: os.path.join(O, *p)
for d in ('js', 'data', 'assets/tex', 'assets/trees', 'assets/small', 'three'): os.makedirs(o(d), exist_ok=True)
def gz(src, raw=None): open(o(src), 'wb').write(gzip.compress(raw if raw is not None else open(r(src), 'rb').read(), 9, mtime=0))
jobs = []
def sky():
    """the shader never looks below the horizon or above 7.0: keep the upper half, as a square-rooted 8-bit picture"""
    h = cv2.imread(r('assets/sky.hdr'), cv2.IMREAD_UNCHANGED)[:, :, ::-1]; H = h.shape[0]; h = h[:H // 2 + 8]
    e = np.sqrt(np.clip(h, 0, 7) / 7) * 255; e = np.clip(e + np.random.default_rng(1).uniform(-.5, .5, e.shape), 0, 255).round().astype(np.uint8); Image.fromarray(e).save(o('assets/sky.webp'), quality=90, method=6)
def tree(f):
    m = Image.open(r('assets/trees', f)); m.save(o('assets/trees', f), quality=72, alpha_quality=80, method=6); m.resize((m.width // 2, m.height // 2), Image.LANCZOS).save(o('assets/small', f), quality=72, alpha_quality=80, method=6)
def tex(f): Image.open(r('assets/tex', f)).save(o('assets/tex', f[:-4] + '.webp'), quality=84 if '_n' in f else 80, method=6)
jobs.append(sky)
for f in os.listdir(r('assets/trees')): jobs.append(lambda f=f: tree(f)) if f.endswith('.webp') else shutil.copy(r('assets/trees', f), o('assets/trees', f))
for f in os.listdir(r('assets/tex')): jobs.append(lambda f=f: tex(f)) if f.endswith('.jpg') else shutil.copy(r('assets/tex', f), o('assets/tex', f))
jobs.append(lambda: Image.open(r('data/albedo.jpg')).save(o('data/albedo.webp'), quality=82, method=6))
jobs.append(lambda: Image.open(r('data/splat.png')).convert('RGB').save(o('data/splat.webp'), quality=88, method=6))
def height():
    """heights step by step from the pixel to the left, high and low bytes apart: exact, and packs far better than a picture"""
    a = np.asarray(Image.open(r('data/height.png')).convert('RGB')).astype(np.int32); v = a[:, :, 0] * 256 + a[:, :, 1]
    d = v.copy(); d[:, 1:] -= v[:, :-1]; d[1:, 1:] -= (v[:-1, 1:] - v[:-1, :-1]); z = (((d + 32768) & 65535) - 32768); z = ((z << 1) ^ (z >> 31)).astype(np.uint16)
    gz('data/height.bin', np.array([v.shape[1], v.shape[0]], np.uint32).tobytes() + (z >> 8).astype(np.uint8).tobytes() + (z & 255).astype(np.uint8).tobytes())
def trees():
    """x, z to 12 cm, height to 10 cm, kind"""
    t = np.fromfile(r('data/trees.bin'), np.float32).reshape(-1, 4); t = t[np.lexsort((t[:, 1], np.floor(t[:, 0] / 64), t[:, 3]))]; lo = t[:, :2].min(0); q = np.round((t[:, :2] - lo) * 8).astype(np.uint32); assert q.max() < 1 << 17
    hi = (q >> 8).astype(np.uint16); print(len(t), 'trees'); gz('data/trees.bin', np.array([0x54524531, len(t)], np.uint32).tobytes() + lo.astype(np.float32).tobytes() + b''.join((hi[:, k] & 255).astype(np.uint8).tobytes() + (hi[:, k] >> 8).astype(np.uint8).tobytes() + (q[:, k] & 255).astype(np.uint8).tobytes() for k in (0, 1)) + np.clip(np.round(t[:, 2] * 10), 0, 255).astype(np.uint8).tobytes() + t[:, 3].astype(np.uint8).tobytes())
jobs += [height, trees]
for f in ('data/buildings.bin', 'data/hills.bin', 'data/scene.json', 'data/far.json'): jobs.append(lambda f=f: gz(f))
with ThreadPoolExecutor(6) as ex: [j.result() for j in [ex.submit(j) for j in jobs]]
for f in os.listdir(r('js')): shutil.copy(r('js', f), o('js', f))
T = r('node_modules/three'); shutil.copy(T + '/build/three.module.min.js', o('three/three.js')); need = ['loaders/RGBELoader.js', 'controls/OrbitControls.js', 'utils/BufferGeometryUtils.js']
for d in os.listdir(r('js')):
    for a in re.findall(r"three/addons/([\w/.]+)", open(r('js', d)).read()): need += [a] if a not in need else []
done = set()
while need:
    a = need.pop()
    if a in done: continue
    done.add(a); t = open(f'{T}/examples/jsm/{a}').read(); p = o('three/addons', a); os.makedirs(os.path.dirname(p), exist_ok=True); open(p, 'w').write(t)
    need += [os.path.normpath(os.path.join(os.path.dirname(a), b)) for b in re.findall(r"from '(\.[^']+)'", t)]
h = open(r('index.html')).read(); h = re.sub(r'<script type="importmap">.*?</script>', '<script type="importmap">{"imports":{"three":"./three/three.js","three/addons/":"./three/addons/"}}</script>\n<script>window.LIGHT = true;</script>', h, flags=re.S); h = h.replace('<title>', '<meta name="robots" content="noindex">\n<title>', 1); open(o('index.html'), 'w').write(h)
open(o('_headers'), 'w').write('/assets/*\n  Cache-Control: public, max-age=604800\n/three/*\n  Cache-Control: public, max-age=604800\n')
n = 0; big = []
for d, _, fs in os.walk(O):
    for f in fs: s = os.path.getsize(os.path.join(d, f)); n += s; big.append((s, os.path.relpath(os.path.join(d, f), O)))
print(f'{n/1e6:.1f} MB in {len(big)} files; small tree pictures (phones only) {sum(s for s, f in big if "small" in f)/1e6:.1f} MB'); print(*[f'{s/1e6:.2f} {f}' for s, f in sorted(big)[::-1][:16]], sep='\n')
