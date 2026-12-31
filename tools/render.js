// Frame-by-frame film render of the Balerno branch fly-over.
//   node tools/render.js [--fps 30] [--width 1920] [--height 1080] [--out balerno.mp4] [--from 0] [--to END] [--headed]
// Needs: Node 18+, Playwright (npm i playwright; npx playwright install chromium), ffmpeg on PATH.
// Serves this folder locally, opens index.html?render, steps the film one frame at a time, pipes JPEG frames
// to ffmpeg, renders the synthesised soundtrack offline and muxes it in.
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');

const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; };
const FPS = +arg('fps', 30), W = +arg('width', 1920), H = +arg('height', 1080);
const OUT = path.resolve(arg('out', 'balerno.mp4')), HEADED = process.argv.includes('--headed');
const ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };

const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
  fs.createReadStream(p).pipe(res);
});

(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const url = `http://127.0.0.1:${server.address().port}/index.html?render`;
  const browser = await chromium.launch({ headless: !HEADED, args: process.platform === 'darwin' ? ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', '--use-angle=metal'] : ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', e => console.error('page error:', e.message));
  // serve three.js from node_modules when installed (offline / faster); otherwise the page uses the CDN
  const THREE_DIR = process.env.THREE_DIR || path.join(ROOT, 'node_modules', 'three');
  if (fs.existsSync(THREE_DIR)) await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/**', r => {
    const f = path.join(THREE_DIR, r.request().url().replace('https://cdn.jsdelivr.net/npm/three@0.160.0/', ''));
    fs.existsSync(f) ? r.fulfill({ path: f, contentType: 'application/javascript' }) : r.continue();
  });
  await page.route('https://fonts.googleapis.com/**', r => process.env.NO_FONTS ? r.fulfill({ body: '', contentType: 'text/css' }) : r.continue());
  console.log('loading', url);
  await page.goto(url);
  await page.waitForFunction(() => window.__render, null, { timeout: 300000 });
  const gl = await page.evaluate(() => { const g = document.querySelector('canvas').getContext('webgl2'); const e = g && g.getExtension('WEBGL_debug_renderer_info'); return e ? g.getParameter(e.UNMASKED_RENDERER_WEBGL) : 'unknown'; });
  console.log('GPU:', gl);
  const END = await page.evaluate(() => window.__render.END);
  const from = +arg('from', 0), to = Math.min(END, +arg('to', END));
  const f0 = Math.round(from * FPS), f1 = Math.round(to * FPS);
  const tmpV = OUT.replace(/\.mp4$/, '') + '.video.mp4', tmpA = OUT.replace(/\.mp4$/, '') + '.wav';
  const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '17', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmpV], { stdio: ['pipe', 'inherit', 'inherit'] });
  // warm-up: settle terrain LOD, trees and smoke before the first frame
  for (let k = 0; k < 20; k++) await page.evaluate(([i, fps]) => window.__render.frame(i, fps), [f0, FPS]);
  const t0 = Date.now();
  for (let i = f0; i <= f1; i++) {
    await page.evaluate(([i, fps]) => window.__render.frame(i, fps), [i, FPS]);
    const jpg = await page.screenshot({ type: 'jpeg', quality: 93 });
    if (!ff.stdin.write(jpg)) await new Promise(r => ff.stdin.once('drain', r));
    if ((i - f0) % 150 === 0) {
      const done = i - f0 + 1, rate = done / ((Date.now() - t0) / 1000), left = (f1 - i) / rate;
      console.log(`frame ${i}/${f1}  ${rate.toFixed(1)} fps  ~${Math.round(left / 60)} min left`);
    }
  }
  ff.stdin.end(); await new Promise(r => ff.on('close', r));
  console.log('rendering soundtrack…');
  const n = await page.evaluate(() => window.__render.audio());
  const parts = []; for (let k = 0; k < n; k++) parts.push(Buffer.from(await page.evaluate(k => window.__wav[k], k), 'base64'));
  fs.writeFileSync(tmpA, Buffer.concat(parts));
  await browser.close(); server.close();
  await new Promise((res, rej) => spawn('ffmpeg', ['-y', '-loglevel', 'error', '-i', tmpV, '-ss', String(from), '-t', String(to - from + 1 / FPS), '-i', tmpA,
    '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-shortest', OUT], { stdio: 'inherit' }).on('close', c => c ? rej(new Error('mux failed')) : res()));
  fs.unlinkSync(tmpV); fs.unlinkSync(tmpA);
  console.log('wrote', OUT);
})().catch(e => { console.error(e); process.exit(1); });
