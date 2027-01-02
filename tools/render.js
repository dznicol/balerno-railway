// Frame-by-frame film render.
//   node tools/render.js [--fps 30] [--scale 2] [--sub 8] [--out balerno.mp4] [--from 0] [--to END] [--audio-only] [--no-audio]
// The page is 1920x1080 times --scale (2 = 4K). Each frame is the average of --sub renders spread over half the frame
// time, which gives anti-aliasing and motion blur together. Frames go to ffmpeg over a local socket as 4:2:0; the soundtrack is
// synthesised for the whole film in a separate pass and added at the end. Needs Node 18+, `npm install`,
// `npx playwright install chromium` and ffmpeg.
const { chromium } = require('playwright'), { WebSocketServer } = require('ws'), http = require('http'), fs = require('fs'), path = require('path'), { spawn } = require('child_process');
const arg = (k, d) => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : d; }, has = k => process.argv.includes('--' + k);
const FPS = +arg('fps', 30), SCALE = +arg('scale', 2), SUB = +arg('sub', 8), OUT = path.resolve(arg('out', 'balerno.mp4')), ROOT = path.resolve(__dirname, '..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
let ff = null, waiting = null;
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]).replace(/^\/+/, '') || 'index.html');
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); return res.end(); }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});
let bytes = 0; new WebSocketServer({ server, maxPayload: 1 << 28, perMessageDeflate: false }).on('connection', c => c.on('message', m => { bytes += m.length; if (ff.stdin.write(m)) c.send('k'); else ff.stdin.once('drain', () => c.send('k')); }));
const run = (a) => new Promise((ok, no) => spawn('ffmpeg', ['-y', '-loglevel', 'error', ...a], { stdio: 'inherit' }).on('close', c => c ? no(new Error('ffmpeg ' + c)) : ok()));
(async () => {
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ args: ['--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : [])] });
  const open = async (scale) => {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } }); page.on('pageerror', e => console.error('page error:', e.message)); page.on('crash', () => { console.error('PAGE CRASHED'); process.exit(2); });
    const TD = path.join(ROOT, 'node_modules', 'three'); if (fs.existsSync(TD)) await page.route('https://cdn.jsdelivr.net/npm/three@0.160.0/**', r => r.fulfill({ path: path.join(TD, r.request().url().split('three@0.160.0/')[1]), contentType: 'application/javascript' }));
    await page.goto(`http://127.0.0.1:${server.address().port}/index.html?render&scale=${scale}&sub=${SUB}`); await page.waitForFunction(() => window.__render, null, { timeout: 180000 }); return page;
  };
  const base = OUT.replace(/\.mp4$/, ''), V = base + '.video.mp4', A = base + '.wav'; let from = 0, to = 0;
  if (!has('audio-only')) {
    const page = await open(SCALE), { W, H, END, gpu } = await page.evaluate(() => { const g = document.querySelector('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); return { W: __render.W, H: __render.H, END: __render.END, gpu: e && g.getParameter(e.UNMASKED_RENDERER_WEBGL) }; });
    from = +arg('from', 0); to = Math.min(END, +arg('to', END)); const f0 = Math.round(from * FPS), f1 = Math.round(to * FPS) - 1;
    console.log(`GPU ${gpu}; ${W}x${H}, ${SUB} exposures a frame, frames ${f0}-${f1}`);
    ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-s', `${W}x${H}`, '-framerate', String(FPS), '-i', '-', '-c:v', 'libx264', '-preset', arg('preset', 'medium'), '-crf', arg('crf', '18'), '-pix_fmt', 'yuv420p', '-color_range', 'tv', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-g', String(FPS), '-movflags', '+faststart', V], { stdio: ['pipe', 'inherit', 'inherit'] });
    ff.on('close', c => { if (waiting) waiting(c); else if (c) { console.error('ffmpeg stopped early', c); process.exit(3); } });
    // run the world for 16 s before the first frame so smoke and camera are already in motion
    if (f0 > 0) await page.evaluate(([a, fps]) => { for (let i = Math.max(0, a - 16 * fps); i < a; i++) __render.sim(i, fps); }, [f0, FPS]);
    await page.evaluate(u => __render.open(u), `ws://127.0.0.1:${server.address().port}`);
    const t0 = Date.now(); let last = t0;
    for (let i = f0; i <= f1; i += 10) {
      await page.evaluate(async ([a, b, fps]) => { for (let i = a; i <= b; i++) { __render.frame(i, fps); if (document.querySelector('canvas').getContext('webgl2').isContextLost()) throw new Error('graphics context lost at frame ' + i); await __render.send(); } }, [i, Math.min(f1, i + 9), FPS]);
      if (Date.now() - last > 20000 || i + 9 >= f1) { last = Date.now(); const n = Math.min(f1, i + 9) - f0 + 1, r = n / ((last - t0) / 1000); console.log(`progress ${(100 * n / (f1 - f0 + 1)).toFixed(1)}%  frame ${i + 9}/${f1}  ${r.toFixed(2)} fps  ${Math.round((f1 - f0 + 1 - n) / r / 60)} min left`); }
    }
    const want = (f1 - f0 + 1) * W * H * 1.5; while (bytes < want) await new Promise(r => setTimeout(r, 50));
    ff.stdin.end(); const c = await new Promise(r => { waiting = r; if (ff.exitCode !== null) r(ff.exitCode); }); if (c) throw new Error('video encode failed'); await page.close();
  }
  if (!has('no-audio')) {
    const page = await open(0.1); console.log('soundtrack…');
    const END = await page.evaluate(() => __render.END); if (!to) to = END;
    for (let i = 0; i <= END * 30; i += 900) await page.evaluate(([a, b]) => { for (let i = a; i < b; i++) __render.sim(i, 30); }, [i, Math.min(END * 30, i + 900)]);
    const n = await page.evaluate(() => __render.audio()), parts = []; for (let k = 0; k < n; k++) parts.push(Buffer.from(await page.evaluate(k => __wav[k], k), 'base64')); fs.writeFileSync(A, Buffer.concat(parts));
  }
  await browser.close(); server.close();
  if (!has('audio-only') && !has('no-audio')) { await run(['-i', V, '-ss', String(from), '-t', String(to - from), '-i', A, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '256k', '-movflags', '+faststart', OUT]); fs.unlinkSync(V); fs.unlinkSync(A); console.log('wrote', OUT); }
  else console.log('wrote', has('audio-only') ? A : V);
})().catch(e => { console.error('render error:', e); process.exit(1); });
