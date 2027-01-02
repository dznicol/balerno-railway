// How fast does the live page draw? Steps through the journey and times frames with the GPU made to finish each one.
//   node tools/perf.js [--root .] [--query "q=low"] [--w 1470] [--h 830] [--dpr 2] [--shots DIR] [--n 24]
const { chromium } = require('playwright'), http = require('http'), fs = require('fs'), path = require('path');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const ROOT = path.resolve(arg('root', path.join(__dirname, '..'))), N = +arg('n', 24), DIR = arg('shots', '');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
let sent = 0; const server = http.createServer((q, s) => { const p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]).replace(/^\/+/, '') || 'index.html'); if (!p.startsWith(ROOT) || !fs.existsSync(p)) { console.log('missing', q.url); s.writeHead(404); return s.end(); } sent += fs.statSync(p).size; s.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(s); });
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const b = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
  const p = await b.newPage({ viewport: { width: +arg('w', 1470), height: +arg('h', 830) }, deviceScaleFactor: +arg('dpr', 2), hasTouch: process.argv.includes('--touch') });
  p.on('pageerror', e => console.log('page error:', e.message)); p.on('console', m => { if (m.type() === 'error') console.log('console:', m.text().slice(0, 300)); });
  const TD = path.join(__dirname, '..', 'node_modules', 'three'); await p.route('https://cdn.jsdelivr.net/npm/three@0.160.0/**', r => r.fulfill({ path: path.join(TD, r.request().url().split('three@0.160.0/')[1]), contentType: 'application/javascript' }));
  const t0 = Date.now(); await p.goto(`http://127.0.0.1:${server.address().port}/index.html?${arg('query', '')}`); await p.waitForFunction(() => window.__balerno?.perf || /^Could/.test(document.getElementById('status').textContent), null, { timeout: 60000 }); if (!await p.evaluate(() => !!window.__balerno)) { await b.close(); process.exit(1); }
  console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s, ${(sent / 1e6).toFixed(1)} MB`);
  const names = await p.evaluate(() => __balerno.perf.hold()); const all = [];
  for (const [i, c] of names.entries()) { const r = await p.evaluate(([t, n]) => __balerno.perf.at(t, n), [c.t, N]); all.push(r.ms); console.log(`${c.name.padEnd(28)} ${r.ms.toFixed(1).padStart(6)} ms  ${(1000 / r.ms).toFixed(0).padStart(4)} fps  worst ${r.worst.toFixed(0).padStart(4)}  ${r.calls} draws ${(r.tris / 1e6).toFixed(1)}M tris  ${r.w}x${r.h}`); if (DIR) await p.screenshot({ path: path.join(DIR, `p${String(i).padStart(2, '0')}.png`) }); }
  const s = [...all].sort((a, b) => a - b); console.log(`median ${s[s.length >> 1].toFixed(1)} ms, slowest ${s.at(-1).toFixed(1)} ms`); await b.close(); server.close();
})().catch(e => { console.error(e); process.exit(1); });
