// Procedural canvas textures: everything is drawn here so the page needs no image assets besides the terrain.
import * as THREE from 'three';

const cv = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
function rnd(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

export function tex(canvas, { srgb = true, repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(canvas);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = aniso;
  return t;
}

// tileable value noise (grayscale) used for terrain micro detail and water
export function noiseCanvas(size = 512, seed = 1, cells = [8, 16, 32, 64], amps = [0.5, 0.25, 0.15, 0.1]) {
  const c = cv(size, size), g = c.getContext('2d'), img = g.createImageData(size, size), r = rnd(seed);
  const acc = new Float32Array(size * size);
  cells.forEach((n, k) => {
    const grid = Array.from({ length: n * n }, r);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const fx = x / size * n, fy = y / size * n, x0 = Math.floor(fx), y0 = Math.floor(fy);
      const tx = fx - x0, ty = fy - y0, sx = tx * tx * (3 - 2 * tx), sy = ty * ty * (3 - 2 * ty);
      const v = (i, j) => grid[((j + n) % n) * n + ((i + n) % n)];
      const a = v(x0, y0) * (1 - sx) + v(x0 + 1, y0) * sx, b = v(x0, y0 + 1) * (1 - sx) + v(x0 + 1, y0 + 1) * sx;
      acc[y * size + x] += amps[k] * (a * (1 - sy) + b * sy);
    }
  });
  for (let i = 0; i < acc.length; i++) { const v = Math.max(0, Math.min(255, acc[i] * 255)); img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 255; }
  g.putImageData(img, 0, 0);
  return c;
}

// normal map from a height canvas
export function normalFromHeight(src, strength = 2) {
  const s = src.width, g = src.getContext('2d'), d = g.getImageData(0, 0, s, s).data;
  const c = cv(s, s), o = c.getContext('2d'), img = o.createImageData(s, s);
  const h = (x, y) => d[(((y + s) % s) * s + ((x + s) % s)) * 4] / 255;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) {
    const dx = (h(x + 1, y) - h(x - 1, y)) * strength, dy = (h(x, y + 1) - h(x, y - 1)) * strength;
    const l = Math.hypot(dx, dy, 1), i = (y * s + x) * 4;
    img.data[i] = (-dx / l * 0.5 + 0.5) * 255; img.data[i + 1] = (-dy / l * 0.5 + 0.5) * 255; img.data[i + 2] = (1 / l * 0.5 + 0.5) * 255; img.data[i + 3] = 255;
  }
  o.putImageData(img, 0, 0);
  return c;
}

// coursed ashlar / rubble stone, tinted
export function stoneCanvas({ base = [128, 118, 100], course = 32, seed = 3, soot = 0, rubble = false, size = 512 } = {}) {
  const c = cv(size, size), g = c.getContext('2d'), r = rnd(seed);
  g.fillStyle = `rgb(${base.map(v => v * 0.55 | 0)})`; g.fillRect(0, 0, size, size);
  for (let y = 0; y < size; y += course) {
    let x = -(r() * 60 | 0);
    while (x < size) {
      const w = rubble ? 18 + r() * 40 : 40 + r() * 50;
      const hh = rubble ? course - 2 - r() * 8 : course - 3;
      const k = 0.78 + r() * 0.32 - soot * r() * 0.5;
      g.fillStyle = `rgb(${base.map(v => Math.min(255, v * k) | 0)})`;
      const yy = y + 1.5 + (rubble ? r() * 4 : 0);
      g.fillRect(x + 1.5, yy, w - 3, hh);
      // weathering speckle
      for (let i = 0; i < 10; i++) { g.fillStyle = `rgba(0,0,0,${r() * 0.08})`; g.fillRect(x + r() * w, yy + r() * hh, 2 + r() * 6, 2 + r() * 4); }
      x += w;
    }
  }
  if (soot) { const gr = g.createLinearGradient(0, 0, 0, size); gr.addColorStop(0, `rgba(10,10,10,${soot * 0.5})`); gr.addColorStop(1, `rgba(10,10,10,${soot * 0.15})`); g.fillStyle = gr; g.fillRect(0, 0, size, size); }
  return c;
}

export function ballastCanvas(seed = 5) {
  const s = 256, c = cv(s, s), g = c.getContext('2d'), r = rnd(seed);
  g.fillStyle = '#5a5248'; g.fillRect(0, 0, s, s);
  for (let i = 0; i < 2600; i++) {
    const v = 60 + r() * 70, t = r();
    g.fillStyle = `rgb(${v + 8 * t | 0},${v | 0},${v - 8 | 0})`;
    g.beginPath(); g.ellipse(r() * s, r() * s, 1 + r() * 3, 1 + r() * 2.4, r() * 3, 0, 7); g.fill();
  }
  return c;
}

export function smokeSprite() {
  const s = 128, c = cv(s, s), g = c.getContext('2d'), r = rnd(11);
  for (let i = 0; i < 26; i++) {
    const x = s / 2 + (r() - 0.5) * s * 0.42, y = s / 2 + (r() - 0.5) * s * 0.42, rad = s * (0.12 + r() * 0.2);
    const gr = g.createRadialGradient(x, y, 0, x, y, rad);
    gr.addColorStop(0, 'rgba(255,255,255,0.22)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = gr; g.fillRect(0, 0, s, s);
  }
  const t = new THREE.CanvasTexture(c); return t;
}

// station nameboard
export function nameboard(text) {
  const c = cv(1024, 160), g = c.getContext('2d');
  g.fillStyle = '#1b1d22'; g.fillRect(0, 0, 1024, 160);
  g.strokeStyle = '#e9e1cf'; g.lineWidth = 8; g.strokeRect(10, 10, 1004, 140);
  g.fillStyle = '#f2ead8'; g.font = 'bold 92px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText(text.toUpperCase(), 512, 86, 960);
  return tex(c, { repeat: false });
}

// Caledonian loco side tank panel: blue with black/white lining, company initials, number
export function tankSide(num = 'No 1') {
  const c = cv(512, 256), g = c.getContext('2d');
  g.fillStyle = '#2a5a9c'; g.fillRect(0, 0, 512, 256);
  const grad = g.createLinearGradient(0, 0, 0, 256); grad.addColorStop(0, 'rgba(255,255,255,0.08)'); grad.addColorStop(1, 'rgba(0,0,0,0.18)');
  g.fillStyle = grad; g.fillRect(0, 0, 512, 256);
  g.strokeStyle = '#111'; g.lineWidth = 14; g.strokeRect(14, 14, 484, 228);
  g.strokeStyle = '#f2f0ea'; g.lineWidth = 3; g.strokeRect(26, 26, 460, 204);
  g.strokeStyle = '#b8262b'; g.lineWidth = 2; g.strokeRect(8, 8, 496, 240);
  g.fillStyle = '#e8c766'; g.font = 'bold 62px Georgia, serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
  g.fillText('C', 150, 128); g.fillText('R', 362, 128);
  // crest
  g.beginPath(); g.arc(256, 128, 46, 0, 7); g.fillStyle = '#c9a54a'; g.fill(); g.beginPath(); g.arc(256, 128, 38, 0, 7); g.fillStyle = '#8b1c22'; g.fill();
  g.fillStyle = '#e8c766'; g.font = 'bold 22px Georgia'; g.fillText('✠', 256, 130);
  return tex(c, { repeat: false });
}
export function cabSide(num) {
  const c = cv(256, 256), g = c.getContext('2d');
  g.fillStyle = '#2a5a9c'; g.fillRect(0, 0, 256, 256);
  g.strokeStyle = '#111'; g.lineWidth = 12; g.strokeRect(12, 12, 232, 232);
  g.strokeStyle = '#f2f0ea'; g.lineWidth = 3; g.strokeRect(22, 22, 212, 212);
  // brass numberplate
  g.fillStyle = '#c8a24a'; g.beginPath(); g.ellipse(128, 160, 70, 34, 0, 0, 7); g.fill();
  g.fillStyle = '#2a1a10'; g.font = 'bold 34px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(num, 128, 162);
  return tex(c, { repeat: false });
}

// short four-wheeled carriage side: purple-brown lower, white upper, gilt lining, compartment doors
export function coachSide({ comps = 5, cls = ['3', '3', '1', '1', '3'], brake = false, seed = 1 } = {}) {
  const W = 1024, H = 320, c = cv(W, H), g = c.getContext('2d');
  const lower = '#5a1f25', upper = '#efe9da', gold = '#c9a04c';
  g.fillStyle = lower; g.fillRect(0, 0, W, H);
  g.fillStyle = upper; g.fillRect(0, 18, W, 128);
  g.fillStyle = lower; g.fillRect(0, 0, W, 18); // cornice
  g.fillStyle = '#3d1418'; g.fillRect(0, H - 20, W, 20);
  const n = brake ? comps + 1 : comps, cw = W / n;
  for (let i = 0; i < n; i++) {
    const x = i * cw;
    const isBrake = brake && i === n - 1;
    // door outline
    g.strokeStyle = 'rgba(30,10,10,0.8)'; g.lineWidth = 3; g.strokeRect(x + cw * 0.3, 22, cw * 0.4, H - 50);
    // windows: droplight in door + quarter lights
    g.fillStyle = '#2b3138';
    if (!isBrake) {
      g.fillRect(x + cw * 0.34, 34, cw * 0.32, 86);
      g.fillRect(x + cw * 0.06, 34, cw * 0.18, 70); g.fillRect(x + cw * 0.76, 34, cw * 0.18, 70);
      // reflections
      g.fillStyle = 'rgba(200,215,230,0.25)'; g.fillRect(x + cw * 0.34, 34, cw * 0.08, 86);
      // class numeral on lower door panel
      g.fillStyle = gold; g.font = 'bold 40px Georgia'; g.textAlign = 'center'; g.fillText(cls[i % cls.length], x + cw * 0.5, 200);
    } else {
      g.fillRect(x + cw * 0.2, 40, cw * 0.18, 50); g.fillRect(x + cw * 0.62, 40, cw * 0.18, 50);
      g.fillStyle = gold; g.font = 'bold 26px Georgia'; g.textAlign = 'center'; g.fillText('GUARD', x + cw * 0.5, 200);
    }
    // panel beading in gold
    g.strokeStyle = gold; g.lineWidth = 2;
    g.strokeRect(x + cw * 0.05, 160, cw * 0.2, 120); g.strokeRect(x + cw * 0.75, 160, cw * 0.2, 120);
    g.strokeRect(x + cw * 0.33, 150, cw * 0.34, 130);
    // handles
    g.fillStyle = '#d8c07a'; g.fillRect(x + cw * 0.66, 150, 8, 4);
  }
  g.fillStyle = gold; g.font = 'bold 30px Georgia'; g.textAlign = 'center'; g.fillText('C. R.', W * 0.5, 255);
  return tex(c, { repeat: false });
}

// wagon side: private-owner open wagon
export function wagonSide(label, col) {
  const c = cv(512, 160), g = c.getContext('2d');
  g.fillStyle = col; g.fillRect(0, 0, 512, 160);
  g.strokeStyle = 'rgba(0,0,0,0.35)'; g.lineWidth = 2;
  for (let y = 32; y < 160; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(512, y); g.stroke(); }
  g.fillStyle = '#1b1b1b'; g.fillRect(0, 0, 512, 8); g.fillRect(0, 152, 512, 8); g.fillRect(250, 0, 12, 160);
  [[40, 0], [470, 0]].forEach(([x]) => g.fillRect(x, 0, 10, 160));
  g.fillStyle = '#f2ead8'; g.font = 'bold 44px Georgia'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillText(label, 256, 84, 470);
  return tex(c, { repeat: false });
}

// tunnel lining: blackened brick / stone
export function tunnelCanvas() {
  const c = stoneCanvas({ base: [78, 70, 62], course: 20, seed: 21, soot: 1, size: 512 });
  const g = c.getContext('2d'), r = rnd(4);
  for (let i = 0; i < 160; i++) { g.fillStyle = `rgba(255,255,255,${r() * 0.04})`; g.fillRect(r() * 512, r() * 512, 1 + r() * 2, 20 + r() * 80); }
  return c;
}
